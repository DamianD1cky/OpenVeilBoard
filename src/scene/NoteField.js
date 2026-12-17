import { Raycaster, Plane, Vector2, Vector3, Group } from "../engine/index.js";
import { NoteCard } from "./NoteCard.js";
import { wellSeatOffsetZ } from "./ArchiveWell.js";
import {
  createDropMagnet,
  updateDropMagnet,
} from "../features/polaroids/dropMagnet.js";
import { settlePosition, findFreePosition } from "../domain/geometry.js";
import { computeAvoidanceOffsets } from "../domain/avoidance.ts";
import { cardAspect } from "../features/polaroids/noteTexture.js";
import { playSound, panForClientX } from "../features/audio/audioEngine.js";
import { PinchZoomTracker } from "../lib/input/pinchZoomTracker.ts";

export function archiveItemWidthFor(note, baseWidth, maxColW = Infinity) {
  if (note?.cardStyle === "polaroid") return baseWidth * 0.72;
  if (note?.cardStyle === "id_card") {
    return Math.min(maxColW, baseWidth * 1.12);
  }
  return baseWidth;
}

export class NoteField {
  constructor(ctx, callbacks) {
    this.ctx = ctx;
    this.callbacks = callbacks;
    this.object = new Group();
    this.cards = new Map();
    this.raycaster = new Raycaster();
    this.plane = new Plane(new Vector3(0, 1, 0), 0);
    this.hitPoint = new Vector3();
    this.pointer = new Vector2();
    this.enabled = false;
    this.avoidZone = null;
    this.diceHovered = false;
    this.linkStartId = null;
    this.hoveredPinCard = null;
    this.lastPointerPoint = null;
    this.archiveMode = false;
    this.archiveCards = new Map();
    this.exitingArchiveCards = new Set();
    this.archiveVisibleIds = null;
    this.canDragNotes = true;
    this.pinchTracker = new PinchZoomTracker({
      onPinchStart: () => {
        this.cancelSingleDrag();
      },
    });
    this.canvas = ctx.app.canvas;
    this.handlers = {
      pointerdown: (e) => this.down(e),
      pointermove: (e) => this.move(e),
      pointerup: (e) => this.up(e),
      pointercancel: (e) => this.onPointerCancel(e),
      contextmenu: (e) => this.contextMenu(e),
      wheel: (e) => this.wheel(e),
      dblclick: (e) => this.dblClick(e),
      pointerleave: () => {
        if (!this.downState) {
          this.setHoveredPin(null);
          this.setHoveredDiceBtn(null);
          this.setHoveredClockBtn(null);
          this.hover(null);
        }
      },
    };
    Object.entries(this.handlers).forEach(([key, handler]) =>
      this.canvas.addEventListener(
        key,
        handler,
        key === "wheel" ? { passive: false } : undefined,
      ),
    );
    this.off = ctx.counter.subscribe(() => {
      for (const card of this.cards.values())
        card.update(card.note, this.cardWidthFor(card.note));
      if (this.avoidZone) this.applyAvoidance(false);
      if (this.activeFloorClock?.noteId) {
        for (const [id, card] of this.cards) {
          card.setClockProjected(
            id === this.activeFloorClock.noteId
              ? this.activeFloorClock.capId
              : null,
          );
        }
      }
    if (this.archiveMode) this.syncArchiveCards(false);
    });
  }
  cardWidth() {
    const { layout } = this.ctx.counter.get();
    return Math.min(0.94, layout.indentWidth * 0.3, layout.indentHeight * 0.3);
  }
  cardWidthFor(styleOrNote) {
    const base = this.cardWidth();
    const style =
      typeof styleOrNote === "string"
        ? styleOrNote
        : styleOrNote?.cardStyle ?? "note";
    // Polaroids are tall (0.8 aspect); ID cards are landscape PVC (1.586 aspect)
    if (style === "polaroid") return base * 0.72;
    if (style === "id_card") return base * 1.12;
    return base;
  }
  freePosition(style, preferred = { x: 0, y: 0 }) {
    const { layout, zone } = this.ctx.counter.get(),
      width = this.cardWidthFor(style),
      height = width / cardAspect(style);
    const others = [...this.cards.values()].map((c) => ({
      id: c.note.id,
      x: c.aim.x,
      y: c.aim.z,
      width: c.width,
      height: c.height,
      rotation: c.note.rotation,
    }));
    const reserved = [
      {
        id: "archive",
        x: zone.x,
        y: zone.z,
        width: zone.width,
        height: zone.height,
        rotation: 0,
      },
      {
        id: "clock",
        x: 0,
        y: -layout.indentHeight / 2 + 0.19,
        width: layout.indentWidth * 0.94,
        height: 0.36,
        rotation: 0,
      },
    ];
    const p = findFreePosition(
      { id: "new", width: width + 0.03, height: height + 0.03, rotation: 0 },
      others,
      {
        x: layout.indentWidth / 2 - width / 2 - 0.03,
        y: layout.indentHeight / 2 - height / 2 - 0.03,
      },
      reserved,
      {
        x: preferred.x * layout.indentWidth,
        y: preferred.y * layout.indentHeight,
      },
    );
    return { x: p.x / layout.indentWidth, y: p.y / layout.indentHeight };
  }
  sync(notes) {
    this.notes = notes;
    const active = notes.filter((n) => !n.archivedAt),
      ids = new Set(active.map((n) => n.id));
    for (const [id, card] of this.cards)
      if (!ids.has(id) && !card.archiving && !card.burningAway) {
        card.dispose();
        this.cards.delete(id);
      }
    const added = [];
    for (const note of active) {
      let card = this.cards.get(note.id);
      const targetWidth = this.cardWidthFor(note);
      if (!card) {
        card = new NoteCard(this.ctx, note, targetWidth);
        this.cards.set(note.id, card);
        this.object.add(card.object);
        added.push(card);
      } else card.update(note, targetWidth);
    }
    if (this.avoidZone) this.applyAvoidance(false);
    if (added.length) {
      const { layout, zone } = this.ctx.counter.get();
      const exitX = layout
        ? -layout.indentWidth * 0.5 - this.cardWidth() * 1.5
        : -2.8;
      if (this.swept) {
        for (const card of added) {
          card.swept = true;
          card.object.position.set(exitX, card.floor + 0.35, card.aim.z);
        }
      } else {
        added.sort((a, b) => b.aim.x - a.aim.x);
        playSound("polaroid.shuffle", { pan: -0.35 });
        added.forEach((card, i) => {
          const jitter = zone ? (card.aim.z - zone.z) * 0.06 : 0;
          card.enterFromLeft(
            exitX,
            card.aim.z + jitter,
            0.28 + Math.min(i, 6) * 0.045,
            Math.min(i, 8) * 0.055,
          );
        });
      }
    }
    if (this.activeFloorClock?.noteId) {
      for (const [id, card] of this.cards) {
        card.setClockProjected(
          id === this.activeFloorClock.noteId
            ? this.activeFloorClock.capId
            : null,
        );
      }
    }
    if (this.archiveMode) this.syncArchiveCards(false);
  }
  refreshFonts() {
    for (const card of this.cards.values()) {
      card.textureKey = "";
      card.update(card.note, card.width);
    }
    for (const card of this.archiveCards.values()) {
      card.textureKey = "";
      card.update(card.note, card.width);
    }
  }
  refreshSurfaceTheme() {
    this.refreshFonts();
    this.ctx.app.invalidate?.();
  }
  resolveArchiveAnchor(anchor, fallbackToWell = true) {
    const { layout, zone } = this.ctx.counter.get();
    const wellX = zone?.x ?? (layout ? layout.indentWidth * 0.36 : 1.1);
    const wellZ = zone
      ? zone.z + wellSeatOffsetZ(zone)
      : layout
        ? layout.indentHeight * 0.36
        : 0.7;
    if (anchor) {
      if (Number.isFinite(anchor.x) && Number.isFinite(anchor.z)) {
        return { x: anchor.x, z: anchor.z, fromPile: Boolean(anchor.fromPile) };
      }
      if (
        Number.isFinite(anchor.clientX) &&
        Number.isFinite(anchor.clientY) &&
        this.canvas &&
        this.ctx?.app?.camera
      ) {
        const hit = this.point({
          clientX: anchor.clientX,
          clientY: anchor.clientY,
        });
        if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) {
          return { x: hit.x, z: hit.z, fromPile: true };
        }
      }
      if (anchor.fromPile && layout) {
        return {
          x: -layout.indentWidth * 0.24,
          z: -layout.indentHeight * 0.02,
          fromPile: true,
        };
      }
    }
    return fallbackToWell
      ? { x: wellX, z: wellZ, fromPile: false }
      : {
          x: layout ? -layout.indentWidth * 0.24 : -0.6,
          z: 0,
          fromPile: true,
        };
  }
  tuckArchiveCardsToWell(onAllLanded, targetAnchor = null) {
    if (this.hovered && this.archiveCards.has(this.hovered.note?.id)) {
      this.hovered.setHover(false);
      this.hovered = null;
      this.callbacks.onHover?.(null);
    }
    this.callbacks.onArchivePull?.(null);
    const closing = [...this.archiveCards.values()];
    this.archiveCards.clear();
    if (!closing.length) {
      onAllLanded?.();
      return;
    }
    const target = this.resolveArchiveAnchor(targetAnchor, true);
    const wellX = target.x;
    const wellZ = target.z;
    const isPileGather = Boolean(target.fromPile);
    closing.sort(
      (cardA, cardB) =>
        Math.hypot(cardB.object.position.x - wellX, cardB.object.position.z - wellZ) -
        Math.hypot(cardA.object.position.x - wellX, cardA.object.position.z - wellZ),
    );
    playSound("polaroid.shuffle", {
      volume: 0.22,
      pan: isPileGather ? -0.25 : 0.25,
    });
    let remaining = closing.length;
    const pileExitPoses = [
      { dx: -0.05, dz: 0.025, yaw: -0.24 },
      { dx: 0.048, dz: -0.02, yaw: 0.2 },
      { dx: -0.028, dz: -0.028, yaw: 0.09 },
      { dx: 0.032, dz: 0.022, yaw: -0.14 },
      { dx: -0.008, dz: -0.004, yaw: 0.04 },
    ];
    closing.forEach((card, index) => {
      this.exitingArchiveCards.add(card);
      const pilePose = pileExitPoses[index % pileExitPoses.length];
      const destX = isPileGather ? wellX + pilePose.dx : wellX;
      const destZ = isPileGather ? wellZ + pilePose.dz : wellZ;
      const exitOpts = isPileGather
        ? {
            endScale: 0.88,
            endYaw: pilePose.yaw,
            duration: 0.32,
            arcHeight: 0.036,
            ease: "power3.inOut",
            targetYOffset: 0.012 + Math.min(index, 5) * 0.004,
          }
        : undefined;
      card.exitToWell(
        destX,
        destZ,
        Math.min(index, 7) * (isPileGather ? 0.018 : 0.03),
        () => {
          this.exitingArchiveCards.delete(card);
          card.dispose();
          remaining -= 1;
          if (remaining <= 0) {
            onAllLanded?.();
          }
        },
        exitOpts,
      );
    });
  }
  setArchiveView(active, visibleIds = null, options = {}) {
    const next = Boolean(active);
    const wasActive = this.archiveMode;
    const hadVisibleCards = this.archiveCards.size > 0;
    this.archiveMode = next;
    this.archiveVisibleIds = Array.isArray(visibleIds) ? visibleIds : null;
    const well = this.ctx.counterObject.well;
    if (!next) {
      if (!wasActive && !hadVisibleCards) return;
      if (hadVisibleCards) {
        well?.setArchiveMode?.(false, { waitForLanding: true });
        this.tuckArchiveCardsToWell(() => {
          if (!this.archiveMode) {
            this.ctx.counterObject.well?.revealPreview?.();
          }
        });
      } else {
        well?.setArchiveMode?.(false, {
          delayPreviewMs: Math.max(0, Number(options?.delayPreviewMs) || 0),
        });
      }
      return;
    }
    well?.setArchiveMode?.(true);
    if (Array.isArray(visibleIds) && visibleIds.length === 0) {
      this.tuckArchiveCardsToWell(options?.onLanded, options?.target ?? null);
      return;
    }
    if (this.exitingArchiveCards.size) {
      for (const card of this.exitingArchiveCards) card.dispose();
      this.exitingArchiveCards.clear();
    }
    this.setHoveredPin(null);
    this.setLinkStart(null);
    this.syncArchiveCards(!wasActive || !hadVisibleCards, options?.origin ?? null);
  }
  syncArchiveCards(animateFromOrigin = false, originAnchor = null) {
    const { layout, zone } = this.ctx.counter.get();
    if (!layout) return;
    const allArchived = (this.notes ?? []).filter((n) => n.archivedAt);
    const byId = new Map(allArchived.map((n) => [n.id, n]));
    let list;
    if (this.archiveVisibleIds) {
      list = this.archiveVisibleIds.map((id) => byId.get(id)).filter(Boolean);
    } else {
      list = [...allArchived]
        .sort(
          (a, b) =>
            new Date(b.archivedAt || 0).getTime() -
            new Date(a.archivedAt || 0).getTime(),
        )
        .slice(0, 8);
    }
    const keepIds = new Set(list.map((n) => n.id));
    for (const [id, card] of this.archiveCards) {
      if (!keepIds.has(id) && !card.archiving) {
        if (this.hovered === card) {
          this.hovered = null;
          this.callbacks.onHover?.(null);
        }
        card.dispose();
        this.archiveCards.delete(id);
      }
    }
    if (!list.length) return;

    const compact = layout.indentWidth < 1.35;
    const maxCols = compact ? 2 : 4;
    const cols = Math.min(maxCols, Math.max(1, list.length));
    const rows = Math.ceil(list.length / cols);
    const availW = layout.indentWidth * 0.86;
    const topBound = -layout.indentHeight * 0.5 + Math.max(0.22, layout.indentHeight * 0.16);
    const bottomBound = Math.min(
      layout.indentHeight * 0.5 - 0.14,
      zone ? zone.z - zone.height * 0.5 - 0.045 : layout.indentHeight * 0.5 - 0.14,
    );
    const availH = Math.max(0.38, bottomBound - topBound);
    const maxColW = (availW / cols) * 0.84;
    const minAspect = list.reduce(
      (acc, n) => Math.min(acc, cardAspect(n)),
      1.2,
    );
    const maxRowW = ((availH / rows) * 0.84) * minAspect;
    const width = Math.max(
      0.16,
      Math.min(this.cardWidth() * 0.88, maxColW, maxRowW),
    );

    const added = [];
    const colSpacing = Math.min(availW / cols, width * 1.24);
    const rowSpacing = rows > 1 ? availH / rows : 0;
    const centerZ = (topBound + bottomBound) * 0.5;

    list.forEach((note, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const itemsInRow =
        row === rows - 1 ? list.length - row * cols : cols;
      const rowStartX = -((itemsInRow - 1) * colSpacing) * 0.5;
      const x = rowStartX + col * colSpacing;
      const z =
        rows === 1
          ? centerZ
          : topBound + rowSpacing * (row + 0.5);
      const yaw =
        (((idx % 2 === 0 ? 1 : -1) * (0.55 + (idx % 3) * 0.35)) * Math.PI) /
        180;

      const itemWidth = archiveItemWidthFor(note, width, maxColW);
      let card = this.archiveCards.get(note.id);
      if (!card) {
        card = new NoteCard(this.ctx, note, itemWidth);
        this.archiveCards.set(note.id, card);
        this.object.add(card.object);
        added.push(card);
      } else {
        card.update(note, itemWidth);
      }
      card.setOverridePose({ x, z, yaw });
    });

    if (added.length) {
      const origin = this.resolveArchiveAnchor(originAnchor, true);
      const fromPile = Boolean(origin.fromPile);
      if (animateFromOrigin) {
        playSound("polaroid.shuffle", { pan: fromPile ? -0.25 : 0.25 });
      }
      const pileStartYaws = [0.04, -0.14, 0.09, 0.2, -0.24];
      added.forEach((card, i) => {
        const enterOpts = fromPile
          ? {
              startScale: 0.86,
              startYOffset: 0.012 + Math.min(i, 5) * 0.005,
              startYaw: pileStartYaws[i % pileStartYaws.length],
              duration: 0.48,
            }
          : undefined;
        card.enterFromWell(
          origin.x,
          origin.z,
          animateFromOrigin ? Math.min(i, 7) * (fromPile ? 0.036 : 0.045) : 0,
          enterOpts,
        );
      });
    }
  }
  restoreArchiveCard(card) {
    if (!card || card.archiving) return;
    if (!this.callbacks.canEdit?.(card.note)) return;
    const { layout } = this.ctx.counter.get();
    const exitX = layout
      ? -layout.indentWidth * 0.5 - card.width * 1.4
      : -2.4;
    if (this.hovered === card) {
      this.hovered = null;
      this.callbacks.onHover?.(null);
    }
    this.callbacks.onArchivePull?.(null);
    playSound("polaroid.shuffle", { pan: -0.3 });
    card.returnToDesk(exitX, () => {
      card.dispose();
      this.archiveCards.delete(card.note.id);
      this.callbacks.onRestore?.(card.note.id);
    });
  }
  setAvoidanceZone(zones) {
    const normalized = Array.isArray(zones)
      ? zones.filter(Boolean)
      : zones
        ? [zones]
        : [];
    const prev = Array.isArray(this.avoidZone)
      ? this.avoidZone
      : this.avoidZone
        ? [this.avoidZone]
        : [];
    if (
      prev.length === normalized.length &&
      prev.every((item, idx) => {
        const nextItem = normalized[idx];
        return (
          item.left === nextItem.left &&
          item.right === nextItem.right &&
          item.top === nextItem.top &&
          item.bottom === nextItem.bottom &&
          item.preferDir === nextItem.preferDir
        );
      })
    ) {
      return false;
    }
    this.avoidZone = normalized.length ? normalized : null;
    this.applyAvoidance(true);
    return true;
  }
  applyAvoidance(withSound = false) {
    const { layout, zone: well } = this.ctx.counter.get();
    if (!layout) return;
    if (!this.avoidZone) {
      let moved = false;
      for (const card of this.cards.values()) {
        if (card.setAvoidance(0, 0, 0)) moved = true;
      }
      if (moved && withSound) {
        playSound("polaroid.shuffle", { volume: 0.16, pan: 0 });
      }
      return;
    }
    const iw = Math.max(layout.indentWidth, 0.1);
    const ih = Math.max(layout.indentHeight, 0.1);
    const inputs = [...this.cards.values()].map((c) => {
      const ang = (c.note.rotation * Math.PI) / 180;
      const hw =
        (Math.abs(Math.cos(ang)) * c.width + Math.abs(Math.sin(ang)) * c.height) *
        0.5;
      const hh =
        (Math.abs(Math.sin(ang)) * c.width + Math.abs(Math.cos(ang)) * c.height) *
        0.5;
      return {
        id: c.note.id,
        x: c.aim.x / iw,
        y: c.aim.z / ih,
        halfW: hw / iw,
        halfH: hh / ih,
      };
    });
    const wellRect = well
      ? {
          left: (well.x - well.width * 0.5) / iw,
          right: (well.x + well.width * 0.5) / iw,
          top: (well.z - well.height * 0.5) / ih,
          bottom: (well.z + well.height * 0.5) / ih,
        }
      : null;
    const offsets = computeAvoidanceOffsets(inputs, this.avoidZone, wellRect);
    let anyMoved = false;
    for (const card of this.cards.values()) {
      const off = offsets.get(card.note.id);
      const changed = off
        ? card.setAvoidance(
            off.dx * iw,
            off.dy * ih,
            (-off.yawDeg * Math.PI) / 180,
          )
        : card.setAvoidance(0, 0, 0);
      if (changed) anyMoved = true;
    }
    if (anyMoved && withSound) {
      playSound("polaroid.shuffle", { volume: 0.18, pan: -0.2 });
    }
  }
  burnAndRemove(id, done) {
    const card = this.cards.get(id);
    if (!card) {
      done?.();
      return;
    }
    card.burnAway(() => {
      card.dispose();
      this.cards.delete(id);
      done?.();
    });
  }
  setSwept(swept) {
    if (this.swept === swept) return;
    this.swept = swept;
    const { layout, zone } = this.ctx.counter.get();
    if (!layout) return;
    const cards = [...this.cards.values()].sort((a, b) => a.aim.z - b.aim.z);
    if (!cards.length) return;
    playSound("polaroid.shuffle", { pan: -0.35 });
    if (swept) {
      const exitX = -layout.indentWidth * 0.5 - this.cardWidth() * 1.5;
      cards.forEach((card, i) => {
        const jitter = zone ? (card.aim.z - zone.z) * 0.08 : 0;
        card.sweepOut(exitX, card.aim.z + jitter, 0.32 + i * 0.06, i * 0.045);
      });
    } else {
      const baseDelay = this.exitingArchiveCards.size > 0 ? 0.08 : 0;
      cards.forEach((card, i) => {
        card.sweepIn(baseDelay + i * 0.045);
      });
    }
  }
  point(e) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      (-(e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.ctx.app.camera);
    this.plane.constant = -this.ctx.counter.get().floorY;
    return this.raycaster.ray.intersectPlane(this.plane, this.hitPoint);
  }
  at(point) {
    if (!point) return null;
    const pool = this.archiveMode ? this.archiveCards : this.cards;
    return (
      [...pool.values()]
        .sort((a, b) => b.note.layer - a.note.layer)
        .find((c) => {
          if (c.archiving || c.burningAway) return false;
          const dx = point.x - c.object.position.x,
            dz = point.z - c.object.position.z,
            yaw = c.object.rotation.y;
          return (
            Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < c.width / 2 &&
            Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < c.height / 2
          );
        }) ?? null
    );
  }
  pinAt(point) {
    if (!point) return null;
    return (
      [...this.cards.values()]
        .sort((a, b) => b.note.layer - a.note.layer)
        .find((c) => c.pinHitTest(point)) ?? null
    );
  }
  diceAt(point) {
    if (!point || this.archiveMode) return null;
    return (
      [...this.cards.values()]
        .sort((a, b) => b.note.layer - a.note.layer)
        .find((c) => c.diceHitTest(point)) ?? null
    );
  }
  setHoveredDiceBtn(card) {
    if (this.hoveredDiceBtnCard === card) return;
    this.hoveredDiceBtnCard = card;
    this.callbacks.onDiceButtonHover?.(card ? card.note.id : null);
  }
  setActiveFloorClock(clock) {
    this.activeFloorClock =
      clock?.noteId && clock?.capId
        ? { noteId: clock.noteId, capId: clock.capId }
        : null;
    for (const [id, card] of this.cards) {
      card.setClockProjected(
        this.activeFloorClock && id === this.activeFloorClock.noteId
          ? this.activeFloorClock.capId
          : null,
      );
    }
  }
  clockAt(point) {
    if (!point || this.archiveMode) return null;
    for (const card of [...this.cards.values()].sort(
      (a, b) => b.note.layer - a.note.layer,
    )) {
      const hit = card.clockHitTest(point);
      if (!hit) continue;
      if (hit.action === "toggle") {
        return { card, capId: hit.capId, action: "toggle", delta: 0 };
      }
      if (this.callbacks.canEdit && !this.callbacks.canEdit(card.note)) {
        return null;
      }
      return {
        card,
        capId: hit.capId,
        action: hit.action,
        delta: hit.action === "plus" ? 1 : -1,
      };
    }
    return null;
  }
  setHoveredClockBtn(hit) {
    const prev = this.hoveredClockBtnHit;
    if (
      prev?.card === hit?.card &&
      prev?.capId === hit?.capId &&
      prev?.action === hit?.action
    )
      return;
    this.hoveredClockBtnHit = hit ?? null;
    this.callbacks.onClockButtonHover?.(
      hit
        ? {
            noteId: hit.card.note.id,
            capId: hit.capId,
            action: hit.action,
            delta: hit.delta,
          }
        : null,
    );
  }
  setHoveredPin(card) {
    if (this.hoveredPinCard === card) return;
    if (this.hoveredPinCard) {
      this.hoveredPinCard.setPinState({ hovered: false });
    }
    this.hoveredPinCard = card;
    if (card) {
      card.setPinState({ hovered: true });
    }
    this.callbacks.onPinHover?.(card ? card.note.id : null);
  }
  setLinkStart(id) {
    const next = id || null;
    if (this.linkStartId === next) return;
    this.linkStartId = next;
    for (const card of this.cards.values()) {
      card.setPinState({ selected: Boolean(next && card.note.id === next) });
    }
    if (next) {
      this.ctx.rope?.highlight(next);
      this.ctx.rope?.beginPreview(next, this.lastPointerPoint);
    } else {
      this.ctx.rope?.clearPreview();
      this.ctx.rope?.highlight(null);
    }
  }
  hover(card, point = null) {
    const menuHit =
      !card && !this.archiveMode && point
        ? this.ctx.surfaceMenu?.itemAt(point)
        : null;
    const hoverTarget = card
      ? null
      : point && this.ctx.counterObject.well?.contains(point)
        ? { kind: "well", point }
        : this.archiveMode
          ? null
          : menuHit
            ? { kind: "menu", hit: menuHit }
            : point && this.ctx.clock?.hitAt?.(point)
              ? { kind: this.ctx.clock.hitAt(point) }
              : point && this.ctx.dice?.containsDocked?.(point)
                ? { kind: "dice" }
                : point
                  ? (() => {
                      const edge = this.ctx.rope?.at(point);
                      return edge ? { kind: "edge", edge } : null;
                    })()
                  : null;
    this.ctx.surfaceMenu?.setHover?.(
      hoverTarget?.kind === "menu" ? hoverTarget.hit.id : null,
    );
    this.ctx.clock?.setHoverPart?.(
      hoverTarget?.kind === "clock" || hoverTarget?.kind === "music"
        ? hoverTarget.kind
        : null,
    );
    const nextDiceHover =
      hoverTarget?.kind === "dice" && (this.callbacks.canRoll?.() ?? true);
    if (nextDiceHover !== this.diceHovered) {
      this.diceHovered = nextDiceHover;
      this.ctx.dice?.setDockedHover?.(nextDiceHover);
      this.callbacks.onDiceHover?.(
        nextDiceHover ? this.ctx.dice?.getLastRollInfo?.() : null,
      );
    }
    if (!this.downState) {
      this.ctx.counterObject.well?.highlight(
        hoverTarget?.kind === "well",
        hoverTarget?.point,
        true,
      );
    }
    if (hoverTarget?.kind === "edge") {
      this.ctx.rope?.highlightEdge(hoverTarget.edge.id);
    } else if (!card) {
      this.ctx.rope?.highlightEdge(null);
    }
    this.canvas.style.cursor = card
      ? "grab"
      : hoverTarget
        ? "pointer"
        : "default";
    if (this.hovered === card) return;
    clearTimeout(this.hoverTimer);
    this.hovered?.setHover(false);
    this.hovered = card;
    if (card) {
      this.callbacks.onHover?.(card.note.id);
      this.hoverTimer = setTimeout(() => {
        if (this.hovered !== card || this.downState) return;
        card.setHover(true);
        this.ctx.rope?.highlight(card.note.id);
      }, 90);
    } else {
      this.callbacks.onHover?.(null);
      if (hoverTarget?.kind !== "edge") this.ctx.rope?.highlight(null);
    }
  }
  wheel(e) {
    if (!this.enabled || this.archiveMode) return;
    const scene = this.ctx.scene;
    if (!scene?.setViewZoom) return;
    e.preventDefault();
    const anchor = this.point(e);
    const factor = e.ctrlKey ? 0.0085 : 0.0014;
    const currentZoom = scene.viewCam?.targetZoom ?? 1;
    const nextZoom = currentZoom * Math.exp(-e.deltaY * factor);
    scene.setViewZoom(nextZoom, anchor);
  }
  dblClick(e) {
    if (!this.enabled || this.archiveMode) return;
    const scene = this.ctx.scene;
    if (!scene?.resetView || (scene.viewCam?.targetZoom ?? 1) <= 1.02) return;
    const point = this.point(e);
    if (!point) return;
    if (
      this.at(point) ||
      this.pinAt(point) ||
      this.clockAt(point) ||
      this.diceAt(point) ||
      this.ctx.surfaceMenu?.itemAt(point) ||
      this.ctx.clock?.contains(point)
    ) {
      return;
    }
    scene.resetView();
  }
  setCanDragNotes(canDrag) {
    this.canDragNotes = Boolean(canDrag);
  }
  isDragAllowed() {
    if (!this.canDragNotes) return false;
    return this.callbacks.canDragNotes ? Boolean(this.callbacks.canDragNotes()) : true;
  }
  cancelSingleDrag() {
    if (this.downState) {
      this.downState.card?.release();
      this.downState.card?.place();
      this.downState = null;
    }
    this.ctx.counterObject.well?.highlight(false);
    this.canvas.style.cursor = "default";
    this.releaseCapture();
  }
  onPointerCancel(e) {
    if (e && typeof e.pointerId === "number") {
      this.pinchTracker.onPointerCancel(e.pointerId);
    } else {
      this.pinchTracker.reset();
    }
    this.cancel();
  }
  down(e) {
    if (!this.enabled || (e.button !== 0 && e.button !== 1 && e.pointerType !== "touch")) return;
    if (e.pointerType === "touch") {
      const pinchState = this.pinchTracker.onPointerDown(
        e.pointerId,
        e.clientX,
        e.clientY,
      );
      if (pinchState.active || pinchState.ignored) {
        return;
      }
    }
    const point = this.point(e);
    if (!point) return;
    this.lastPointerPoint = point.clone();
    const zoom = this.ctx.scene?.viewCam?.targetZoom ?? 1;
    if (e.button === 1) {
      if (zoom <= 1.01) return;
      e.preventDefault();
      this.downState = {
        card: null,
        pinCard: null,
        clockHit: null,
        diceCard: null,
        x: e.clientX,
        y: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        time: performance.now(),
        offsetX: 0,
        offsetZ: 0,
        moved: false,
        canPan: true,
        panning: true,
        wasDocked: false,
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.pointerId = e.pointerId;
      this.canvas.style.cursor = "grabbing";
      return;
    }
    const dragAllowed = this.isDragAllowed();
    const canLink = dragAllowed && !this.archiveMode && (this.callbacks.canLink?.() ?? true);
    const canRoll = !this.archiveMode && (this.callbacks.canRoll?.() ?? true);
    const pinCard = canLink ? this.pinAt(point) : null;
    const clockHit = !pinCard ? this.clockAt(point) : null;
    const diceCard = !pinCard && !clockHit && canRoll ? this.diceAt(point) : null;
    const card = pinCard ?? clockHit?.card ?? diceCard ?? this.at(point);
    this.setHoveredDiceBtn(null);
    this.setHoveredClockBtn(null);
    this.callbacks.onPointerDown?.();
    clearTimeout(this.hoverTimer);
    this.hovered?.setHover(false);
    this.hovered = null;
    this.ctx.surfaceMenu?.setHover?.(null);
    this.ctx.clock?.setHover?.(false);
    this.ctx.counterObject.well?.highlight(false);
    const menuHit =
      !card && !this.archiveMode ? this.ctx.surfaceMenu?.itemAt(point) : null;
    if (this.diceHovered) {
      this.diceHovered = false;
      this.ctx.dice?.setDockedHover?.(false);
      this.callbacks.onDiceHover?.(null);
    }
    const wasDocked = this.ctx.dice?.state === "docked";
    this.ctx.dice?.tidyToCorner();
    this.downState = {
      card,
      pinCard,
      clockHit,
      diceCard,
      x: e.clientX,
      y: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      time: performance.now(),
      offsetX: card ? card.object.position.x - point.x : 0,
      offsetZ: card ? card.object.position.z - point.z : 0,
      moved: false,
      canPan:
        (!card || !dragAllowed) &&
        !menuHit &&
        !this.archiveMode &&
        !this.linkStartId &&
        zoom > 1.02,
      panning: false,
      wasDocked,
      pointerType: e.pointerType ?? "mouse",
    };
    this.canvas.setPointerCapture(e.pointerId);
    this.pointerId = e.pointerId;
    this.magnet = createDropMagnet(point.x, point.z);
  }
  move(e) {
    if (!this.enabled) return;
    if (e.pointerType === "touch" && this.pinchTracker.hasPointer(e.pointerId)) {
      const pinchMove = this.pinchTracker.onPointerMove(
        e.pointerId,
        e.clientX,
        e.clientY,
      );
      if (pinchMove) {
        const scene = this.ctx.scene;
        const { layout } = this.ctx.counter.get();
        if (scene?.setViewZoom) {
          const anchor = this.point({
            clientX: pinchMove.midX,
            clientY: pinchMove.midY,
          });
          const currentZoom = scene.viewCam?.targetZoom ?? 1;
          scene.setViewZoom(currentZoom * pinchMove.scaleDelta, anchor);
        }
        if (layout && scene?.panViewBy) {
          const rect = this.canvas.getBoundingClientRect();
          const z = Math.max(1, scene.viewCam?.targetZoom ?? 1);
          const worldPerPx = layout.view.height / z / Math.max(rect.height, 1);
          scene.panViewBy(-pinchMove.panDx * worldPerPx, -pinchMove.panDy * worldPerPx);
        }
        return;
      }
    }
    if (this.pinchTracker.isPinching()) return;
    const point = this.point(e);
    if (!point) return;
    this.lastPointerPoint = point.clone();
    const down = this.downState;
    if (!down) {
      const canLink = this.isDragAllowed() && !this.archiveMode && (this.callbacks.canLink?.() ?? true);
      if (this.linkStartId && canLink) {
        const pinCard = this.pinAt(point);
        const card = this.at(point);
        const target =
          pinCard && pinCard.note.id !== this.linkStartId
            ? pinCard
            : card && card.note.id !== this.linkStartId
              ? card
              : null;
        this.hovered?.setHover(false);
        this.hovered = null;
        this.callbacks.onHover?.(null);
        this.setHoveredPin(target);
        if (target) {
          const snap = target.anchor();
          this.ctx.rope?.movePreview({
            x: snap.x,
            y: snap.y,
            z: snap.z,
            snapped: true,
          });
          this.canvas.style.cursor = "pointer";
        } else {
          this.ctx.rope?.movePreview(point);
          this.canvas.style.cursor = "crosshair";
        }
        return;
      }
      const pinCard = canLink ? this.pinAt(point) : null;
      if (pinCard) {
        clearTimeout(this.hoverTimer);
        this.hovered?.setHover(false);
        this.hovered = null;
        this.callbacks.onHover?.(null);
        this.setHoveredDiceBtn(null);
        this.setHoveredClockBtn(null);
        this.setHoveredPin(pinCard);
        this.ctx.rope?.highlight(pinCard.note.id);
        this.canvas.style.cursor = "pointer";
        return;
      }
      this.setHoveredPin(null);
      const clockHit = this.clockAt(point);
      this.setHoveredClockBtn(clockHit);
      const canRoll = !this.archiveMode && (this.callbacks.canRoll?.() ?? true);
      const diceCard = !clockHit && canRoll ? this.diceAt(point) : null;
      this.setHoveredDiceBtn(diceCard);
      this.hover(this.at(point), point);
      if (clockHit || diceCard) {
        this.canvas.style.cursor = "pointer";
      }
      return;
    }
    const tapThreshold = down.pointerType === "touch" || !this.isDragAllowed() ? 8 : 6;
    down.moved ||= Math.hypot(e.clientX - down.x, e.clientY - down.y) >= tapThreshold;
    if (down.panning || (down.canPan && down.moved)) {
      down.panning = true;
      const { layout } = this.ctx.counter.get();
      const scene = this.ctx.scene;
      if (layout && scene?.panViewBy) {
        const rect = this.canvas.getBoundingClientRect();
        const z = Math.max(1, scene.viewCam?.zoom ?? 1);
        const worldPerPx = layout.view.height / z / Math.max(rect.height, 1);
        const dx = -(e.clientX - down.lastX) * worldPerPx;
        const dz = -(e.clientY - down.lastY) * worldPerPx;
        down.lastX = e.clientX;
        down.lastY = e.clientY;
        scene.panViewBy(dx, dz);
        this.canvas.style.cursor = "grabbing";
      }
      return;
    }
    if (!down.card || !down.moved) return;
    if (!this.isDragAllowed()) return;
    if (!this.callbacks.canEdit?.(down.card.note)) return;
    const { layout, zone } = this.ctx.counter.get();
    const x = Math.max(
      -layout.indentWidth / 2 + down.card.width / 2,
      Math.min(
        layout.indentWidth / 2 - down.card.width / 2,
        point.x + down.offsetX,
      ),
    );
    const z = Math.max(
      -layout.indentHeight / 2 + down.card.height / 2,
      Math.min(
        layout.indentHeight / 2 - down.card.height / 2,
        point.z + down.offsetZ,
      ),
    );
    if (this.archiveMode) {
      down.card.dragTo(x, z, { latched: false, zone: null });
      const pose = down.card.overridePose;
      const pulledOut = pose
        ? Math.hypot(x - pose.x, z - pose.z) > 0.18
        : false;
      down.archivePulled = pulledOut;
      this.callbacks.onArchivePull?.(pulledOut ? down.card.note.id : null);
      this.canvas.style.cursor = "grabbing";
      return;
    }
    updateDropMagnet(this.magnet, x, z, zone);
    down.card.dragTo(this.magnet.x, this.magnet.z, {
      latched: this.magnet.latched,
      zone,
    });
    this.ctx.counterObject.well?.highlight(this.magnet.latched, point);
    this.canvas.style.cursor = "grabbing";
  }
  up(e) {
    if (e && e.pointerType === "touch" && this.pinchTracker.hasPointer(e.pointerId)) {
      const pinchRelease = this.pinchTracker.onPointerUp(e.pointerId);
      if (pinchRelease.ended || this.pinchTracker.isPinching()) {
        this.cancelSingleDrag();
        return;
      }
    }
    const down = this.downState;
    if (!down) return;
    this.downState = null;
    const point = this.point(e),
      card = down.card;
    if (point) this.lastPointerPoint = point.clone();
    this.ctx.counterObject.well?.highlight(false);
    if (down.panning) {
      this.canvas.style.cursor = "default";
      this.releaseCapture();
      return;
    }
    if (card && down.moved && card.dragging) {
      if (this.archiveMode) {
        this.callbacks.onArchivePull?.(null);
        if (down.archivePulled) {
          card.release();
          this.restoreArchiveCard(card);
        } else {
          card.release();
          card.place();
          playSound("polaroid.drop", { pan: panForClientX(e.clientX) });
        }
        this.releaseCapture();
        return;
      }
      const { layout, zone } = this.ctx.counter.get();
      if (this.magnet.latched) {
        this.ctx.rope?.snapNote?.(card.note.id, { ember: false });
        card.release();
        card.archive(zone, () => {
          this.callbacks.onArchive?.(card.note.id);
          if (this.notes && !this.notes.some((n) => n.id === card.note.id && !n.archivedAt)) {
            card.dispose();
            this.cards.delete(card.note.id);
          }
        });
        playSound("polaroid.drop", { pan: panForClientX(e.clientX) });
      } else {
        const world = (c) => ({
          id: c.note.id,
          x: c.object.position.x,
          y: c.object.position.z,
          rotation: c.note.rotation,
          width: c.width,
          height: c.height,
        });
        const current = world(card);
        current.x = card.aim.x;
        current.y = card.aim.z;
        const next = settlePosition(
          current,
          [...this.cards.values()].map(world),
          {
            x: layout.indentWidth / 2 - current.width / 2,
            y: layout.indentHeight / 2 - current.height / 2,
          },
        );
        card.release();
        this.callbacks.onMove?.(card.note.id, {
          x: next.x / layout.indentWidth,
          y: next.y / layout.indentHeight,
        });
        playSound("polaroid.drop", { pan: panForClientX(e.clientX) });
      }
    } else if (!down.moved) {
      if (this.archiveMode) {
        if (card) this.callbacks.onSelect?.(card.note.id);
        else if (point && this.ctx.counterObject.well?.contains(point))
          this.callbacks.onCloseArchive?.();
      } else if (this.linkStartId) {
        const target = down.pinCard ?? card;
        if (target && target.note.id !== this.linkStartId) {
          this.callbacks.onPinClick?.(target.note.id);
        } else {
          this.callbacks.onLinkEnd?.(null);
        }
      } else if (down.pinCard) {
        this.callbacks.onPinClick?.(down.pinCard.note.id);
      } else if (down.clockHit) {
        down.clockHit.card.pulse();
        if (down.clockHit.action === "toggle") {
          this.callbacks.onCardToggleClockBackdrop?.(
            down.clockHit.card.note.id,
            down.clockHit.capId,
          );
        } else {
          this.callbacks.onCardStepClock?.(
            down.clockHit.card.note.id,
            down.clockHit.delta,
            down.clockHit.capId,
          );
        }
      } else if (down.diceCard) {
        down.diceCard.pulse();
        this.callbacks.onCardRoll?.(down.diceCard.note.id);
      } else if (card) {
        this.callbacks.onSelect?.(card.note.id);
      } else if (point && this.ctx.counterObject.well?.contains(point))
        this.callbacks.onOpenArchive?.();
      else if (point && this.ctx.surfaceMenu?.itemAt(point))
        this.callbacks.onSurfaceMenu?.(this.ctx.surfaceMenu.itemAt(point).id);
      else if (point && this.ctx.clock?.hitAt?.(point) === "music")
        this.callbacks.onMusic?.();
      else if (point && this.ctx.clock?.hitAt?.(point) === "clock")
        this.callbacks.onClock?.();
      else if (
        down.wasDocked &&
        point &&
        this.ctx.dice?.containsDocked?.(point) &&
        (this.callbacks.canRoll?.() ?? true)
      )
        this.callbacks.onDiceReroll?.();
      else {
        const edge = point ? this.ctx.rope?.at(point) : null;
        if (edge) this.callbacks.onEdge?.(edge);
        else this.callbacks.onBlank?.();
      }
    }
    this.releaseCapture();
  }
  contextMenu(e) {
    if (!this.enabled) return;
    const point = this.point(e);
    if (this.archiveMode) {
      const card = point ? this.at(point) : null;
      if (card && (this.callbacks.canEdit?.(card.note) ?? false)) {
        e.preventDefault();
        this.restoreArchiveCard(card);
      }
      return;
    }
    if (
      point &&
      !this.at(point) &&
      this.ctx.dice?.containsDocked?.(point) &&
      (this.callbacks.canRoll?.() ?? true)
    ) {
      e.preventDefault();
      this.callbacks.onDiceMenu?.();
    }
  }
  releaseCapture() {
    if (this.canvas.hasPointerCapture(this.pointerId))
      this.canvas.releasePointerCapture(this.pointerId);
  }
  cancel() {
    this.downState?.card?.release();
    this.downState?.card?.place();
    this.downState = null;
    this.setHoveredPin(null);
    this.setLinkStart(null);
    this.ctx.counterObject.well?.highlight(false);
    this.callbacks.onLinkEnd?.(null);
    this.releaseCapture();
  }
  dispose() {
    this.pinchTracker.reset();
    this.cancel();
    clearTimeout(this.hoverTimer);
    this.off();
    Object.entries(this.handlers).forEach(([key, handler]) =>
      this.canvas.removeEventListener(key, handler),
    );
    this.cards.forEach((c) => c.dispose());
    this.archiveCards.forEach((c) => c.dispose());
    this.archiveCards.clear();
    this.exitingArchiveCards.forEach((c) => c.dispose());
    this.exitingArchiveCards.clear();
    this.object.removeFromParent();
  }
}
