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
import {
  DEFAULT_NOTE_SCALE,
  normalizeNoteScale,
} from "./noteScalePrefs.js";

const FALLBACK_NOTE_PILE_POSES = [
  { dx: -0.05, dz: 0.025, rotDeg: -14.2 },
  { dx: 0.048, dz: -0.02, rotDeg: 11.6 },
  { dx: -0.028, dz: -0.028, rotDeg: 5.3 },
  { dx: 0.032, dz: 0.022, rotDeg: -8.1 },
  { dx: -0.008, dz: -0.004, rotDeg: 2.6 },
];

export function archiveItemWidthFor(note, baseWidth, maxColW = Infinity) {
  if (note?.cardStyle === "polaroid") return baseWidth * 0.72;
  if (note?.cardStyle === "id_card") {
    return Math.min(maxColW, baseWidth * 1.12);
  }
  return baseWidth;
}

function isPointInsideCardObb(px, pz, pose, width, height, margin = 0.032) {
  const dx = px - pose.x;
  const dz = pz - pose.z;
  const yaw = pose.yaw || 0;
  const scale = pose.scale || 1;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return (
    Math.abs(lx) <= width * scale * 0.5 + margin &&
    Math.abs(lz) <= height * scale * 0.5 + margin
  );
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
    this.noteScale = DEFAULT_NOTE_SCALE;
    this.avoidZone = null;
    this.diceHovered = false;
    this.linkStartId = null;
    this.hoveredPinCard = null;
    this.lastPointerPoint = null;
    this.archiveMode = false;
    this.archiveLayout = "grid";
    this.archivePileCards = null;
    this.archiveCards = new Map();
    this.exitingArchiveCards = new Set();
    this.archiveVisibleIds = null;
    this.canvas = ctx.app.canvas;
    this.pointerId = -1;
    this.magnet = createDropMagnet(0, 0);
    this.handlers = {
      pointerdown: (e) => this.down(e),
      pointermove: (e) => this.move(e),
      pointerup: (e) => this.up(e),
      pointercancel: () => this.cancel(),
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
    this.windowHandlers = {
      pointermove: (e) => {
        if (!this.downState || e.target === this.canvas) return;
        this.move(e);
      },
      pointerup: (e) => {
        if (!this.downState || e.target === this.canvas) return;
        this.up(e);
      },
      pointercancel: (e) => {
        if (!this.downState || e.target === this.canvas) return;
        this.cancel();
      },
    };
    if (typeof window !== "undefined") {
      Object.entries(this.windowHandlers).forEach(([key, handler]) =>
        window.addEventListener(key, handler),
      );
    }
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
      if (this.archiveMode) {
        if (this.archiveLayout === "pile") {
          this.syncArchivePileCards(
            { enterFrom: "pile", animate: false },
            "pile",
            true,
            this.archiveCards.size > 0,
          );
        } else {
          this.syncArchiveCards(false);
        }
      }
    });
  }
  baseCardWidth() {
    const { layout } = this.ctx.counter.get();
    return Math.min(0.94, layout.indentWidth * 0.3, layout.indentHeight * 0.3);
  }
  cardWidth() {
    return this.baseCardWidth() * (this.noteScale || DEFAULT_NOTE_SCALE);
  }
  setNoteScale(scale) {
    const next = normalizeNoteScale(scale);
    if (Math.abs(next - this.noteScale) < 0.001) return;
    this.noteScale = next;
    for (const card of this.cards.values()) {
      card.update(card.note, this.cardWidthFor(card.note));
    }
    if (this.avoidZone) this.applyAvoidance(false);
    this.ctx.app?.invalidate?.();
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
    if (this.archiveMode) {
      if (this.archiveLayout === "pile") {
        this.syncArchivePileCards(
          { enterFrom: "pile", animate: false },
          "pile",
          true,
          this.archiveCards.size > 0,
        );
      } else {
        this.syncArchiveCards(false);
      }
    }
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
  pointAtY(clientX, clientY, planeY = null) {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    if (
      typeof this.canvas?.getBoundingClientRect === "function" &&
      this.ctx?.app?.camera &&
      this.pointer &&
      this.raycaster &&
      this.plane &&
      this.hitPoint
    ) {
      const rect = this.canvas.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) return null;
      const targetY = Number.isFinite(planeY)
        ? planeY
        : this.ctx.counter.get().floorY ?? 0;
      this.pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        (-(clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(this.pointer, this.ctx.app.camera);
      this.plane.constant = -targetY;
      const hit = this.raycaster.ray.intersectPlane(this.plane, this.hitPoint);
      if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) {
        return { x: hit.x, z: hit.z };
      }
      return null;
    }
    if (typeof this.point === "function") {
      const hit = this.point({ clientX, clientY });
      if (hit && Number.isFinite(hit.x) && Number.isFinite(hit.z)) {
        return { x: hit.x, z: hit.z };
      }
    }
    return null;
  }
  projectPileCardPose(card, cardTarget, planeY, fallbackScale = 0.88) {
    if (!cardTarget) return null;
    const center = this.pointAtY(cardTarget.clientX, cardTarget.clientY, planeY);
    if (!center) return null;
    const rotDeg = Number.isFinite(cardTarget.rotDeg) ? cardTarget.rotDeg : 0;
    let scale = fallbackScale;
    const cardWidth = Number(card?.width);
    if (
      Number.isFinite(cardTarget.width) &&
      cardTarget.width > 0 &&
      Number.isFinite(cardWidth) &&
      cardWidth > 0
    ) {
      const rad = (rotDeg * Math.PI) / 180;
      const halfW = cardTarget.width * 0.5;
      const dxPx = Math.cos(rad) * halfW;
      const dyPx = Math.sin(rad) * halfW;
      const leftHit = this.pointAtY(
        cardTarget.clientX - dxPx,
        cardTarget.clientY - dyPx,
        planeY,
      );
      const rightHit = this.pointAtY(
        cardTarget.clientX + dxPx,
        cardTarget.clientY + dyPx,
        planeY,
      );
      if (leftHit && rightHit) {
        const worldWidth = Math.hypot(
          rightHit.x - leftHit.x,
          rightHit.z - leftHit.z,
        );
        if (Number.isFinite(worldWidth) && worldWidth > 0) {
          scale = Math.max(0.25, Math.min(1.5, worldWidth / cardWidth));
        }
      }
    }
    return {
      x: center.x,
      y: planeY,
      z: center.z,
      scale,
      yaw: (-rotDeg * Math.PI) / 180,
    };
  }
  clearExitingArchiveCards() {
    if (!this.exitingArchiveCards?.size) return;
    for (const card of this.exitingArchiveCards) card.dispose();
    this.exitingArchiveCards.clear();
    this.ctx?.app?.invalidate?.();
  }
  computeArchiveGridMetrics(list) {
    const { layout, zone } = this.ctx.counter.get();
    const compact = layout.indentWidth < 1.35;
    const maxCols = compact ? 2 : 4;
    const count = Math.max(1, list.length);
    const cols = Math.min(maxCols, count);
    const rows = Math.ceil(count / cols);
    const availW = layout.indentWidth * 0.86;
    const topBound =
      -layout.indentHeight * 0.5 + Math.max(0.22, layout.indentHeight * 0.16);
    const bottomBound = Math.min(
      layout.indentHeight * 0.5 - 0.14,
      zone
        ? zone.z - zone.height * 0.5 - 0.045
        : layout.indentHeight * 0.5 - 0.14,
    );
    const availH = Math.max(0.38, bottomBound - topBound);
    const maxColW = (availW / cols) * 0.84;
    const minAspect = list.reduce(
      (acc, n) => Math.min(acc, cardAspect(n)),
      1.2,
    );
    const maxRowW = (availH / rows) * 0.84 * minAspect;
    const width = Math.max(
      0.16,
      Math.min(this.baseCardWidth() * 0.88, maxColW, maxRowW),
    );
    return {
      layout,
      zone,
      cols,
      rows,
      availW,
      topBound,
      bottomBound,
      availH,
      maxColW,
      width,
    };
  }
  resolvePilePoseForCard(
    card,
    noteId,
    depthIndex,
    totalCount,
    cardTargets,
    baseFloorY,
    fallbackAnchor,
  ) {
    const targetY = baseFloorY + 0.012 + depthIndex * 0.0045;
    const explicit =
      cardTargets && noteId && typeof cardTargets === "object"
        ? cardTargets[noteId] ?? null
        : null;
    if (explicit) {
      const projected = this.projectPileCardPose(card, explicit, targetY, 0.88);
      if (projected) {
        return projected;
      }
      const fallbackPose =
        FALLBACK_NOTE_PILE_POSES[
          Math.min(FALLBACK_NOTE_PILE_POSES.length - 1, depthIndex)
        ];
      return {
        x: fallbackAnchor.x + fallbackPose.dx,
        y: targetY,
        z: fallbackAnchor.z + fallbackPose.dz,
        scale: 0.88,
        yaw: (-((explicit.rotDeg ?? fallbackPose.rotDeg) * Math.PI)) / 180,
      };
    }
    const clampedCount = Math.min(totalCount, FALLBACK_NOTE_PILE_POSES.length);
    const poseIndex =
      FALLBACK_NOTE_PILE_POSES.length - clampedCount + depthIndex;
    const fallbackPose =
      FALLBACK_NOTE_PILE_POSES[
        Math.max(0, Math.min(FALLBACK_NOTE_PILE_POSES.length - 1, poseIndex))
      ] ?? FALLBACK_NOTE_PILE_POSES[0];
    return {
      x: fallbackAnchor.x + fallbackPose.dx,
      y: targetY,
      z: fallbackAnchor.z + fallbackPose.dz,
      scale: 0.88,
      yaw: (-fallbackPose.rotDeg * Math.PI) / 180,
    };
  }
  updateArchivePilePins(entries) {
    for (let i = 0; i < entries.length; i += 1) {
      const { card, pose } = entries[i];
      if (!card?.setPinSuppressed) continue;
      const scale = pose.scale || 1;
      const localPinZ = -card.height * 0.45 * scale;
      const yaw = pose.yaw || 0;
      const pinX = pose.x + localPinZ * Math.sin(yaw);
      const pinZ = pose.z + localPinZ * Math.cos(yaw);
      let buried = false;
      for (let j = i + 1; j < entries.length; j += 1) {
        const upper = entries[j];
        if (
          isPointInsideCardObb(
            pinX,
            pinZ,
            upper.pose,
            upper.card.width,
            upper.card.height,
          )
        ) {
          buried = true;
          break;
        }
      }
      card.setPinSuppressed(buried);
    }
  }
  tuckArchiveCardsOffLeft(animate = true) {
    if (this.hovered && this.archiveCards.has(this.hovered.note?.id)) {
      this.hovered.setHover(false);
      this.hovered = null;
      this.callbacks.onHover?.(null);
    }
    this.callbacks.onArchivePull?.(null);
    this.clearExitingArchiveCards();
    const closing = [...this.archiveCards.values()];
    this.archiveCards.clear();
    if (!closing.length) return;
    if (!animate) {
      for (const card of closing) card.dispose();
      this.ctx?.app?.invalidate?.();
      return;
    }
    const { layout, floorY } = this.ctx.counter.get();
    const exitX = layout
      ? -layout.indentWidth * 0.5 - this.cardWidth() * 1.15
      : -2.6;
    const baseFloorY = floorY ?? 0;
    closing.forEach((card, idx) => {
      this.exitingArchiveCards.add(card);
      const currentZ = card.object?.position?.z ?? 0;
      const currentYaw = card.object?.rotation?.y ?? 0;
      const currentScale = card.object?.scale?.x || 0.85;
      card.exitToWell(
        exitX,
        currentZ + (idx - closing.length * 0.5) * 0.03,
        idx * 0.015,
        () => {
          if (this.exitingArchiveCards.delete(card)) {
            card.dispose();
          }
          this.ctx?.app?.invalidate?.();
        },
        {
          endScale: currentScale * 0.86,
          endYaw: currentYaw + 0.14,
          duration: 0.24,
          arcHeight: 0.02,
          ease: "power2.in",
          targetY: baseFloorY + 0.02 + idx * 0.002,
        },
      );
    });
  }
  tuckArchiveCardsToWell(onAllLanded, targetAnchor = null) {
    if (this.hovered && this.archiveCards.has(this.hovered.note?.id)) {
      this.hovered.setHover(false);
      this.hovered = null;
      this.callbacks.onHover?.(null);
    }
    this.callbacks.onArchivePull?.(null);
    this.clearExitingArchiveCards();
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
    if (!isPileGather) {
      closing.sort(
        (cardA, cardB) =>
          Math.hypot(cardB.object.position.x - wellX, cardB.object.position.z - wellZ) -
          Math.hypot(cardA.object.position.x - wellX, cardA.object.position.z - wellZ),
      );
    }
    playSound("polaroid.shuffle", {
      volume: 0.22,
      pan: isPileGather ? -0.25 : 0.25,
    });
    let remaining = closing.length;
    const baseFloorY = this.ctx?.counter?.get?.()?.floorY ?? 0;
    const cardTargets =
      isPileGather && targetAnchor?.cards && typeof targetAnchor.cards === "object"
        ? targetAnchor.cards
        : null;
    const hasExplicitTargets = Boolean(
      cardTargets && Object.keys(cardTargets).length > 0,
    );
    let bottomCardTarget = null;
    if (hasExplicitTargets) {
      for (const entry of Object.values(cardTargets)) {
        if (
          entry &&
          (!bottomCardTarget ||
            (entry.depthIndex ?? 0) < (bottomCardTarget.depthIndex ?? 0))
        ) {
          bottomCardTarget = entry;
        }
      }
    }
    const fallbackPileCount = Math.min(
      closing.length,
      FALLBACK_NOTE_PILE_POSES.length,
    );
    let overflowRank = 0;
    closing.forEach((card, index) => {
      this.exitingArchiveCards.add(card);
      let destX = wellX;
      let destZ = wellZ;
      let delaySec = Math.min(index, 7) * 0.03;
      let exitOpts;
      if (isPileGather) {
        const noteId = card.note?.id;
        const explicit =
          hasExplicitTargets && noteId ? cardTargets[noteId] ?? null : null;
        if (explicit) {
          const depthIndex = Math.max(0, Number(explicit.depthIndex) || 0);
          const targetY = baseFloorY + 0.012 + depthIndex * 0.0025;
          const projected = this.projectPileCardPose(card, explicit, targetY, 0.88);
          if (projected) {
            destX = projected.x;
            destZ = projected.z;
            exitOpts = {
              endScale: projected.scale,
              endYaw: projected.yaw,
              duration: 0.32,
              arcHeight: 0.026 + depthIndex * 0.006,
              ease: "power3.inOut",
              targetY,
            };
          } else {
            const fallbackPose =
              FALLBACK_NOTE_PILE_POSES[
                Math.min(FALLBACK_NOTE_PILE_POSES.length - 1, depthIndex)
              ];
            destX = wellX + fallbackPose.dx;
            destZ = wellZ + fallbackPose.dz;
            exitOpts = {
              endScale: 0.88,
              endYaw: (-((explicit.rotDeg ?? fallbackPose.rotDeg) * Math.PI)) / 180,
              duration: 0.32,
              arcHeight: 0.026 + depthIndex * 0.006,
              ease: "power3.inOut",
              targetY,
            };
          }
          delaySec = depthIndex * 0.014;
        } else if (hasExplicitTargets) {
          const targetY = baseFloorY + 0.004 + Math.min(overflowRank, 10) * 0.0004;
          overflowRank += 1;
          const underPose = bottomCardTarget
            ? this.projectPileCardPose(card, bottomCardTarget, targetY, 0.78)
            : null;
          destX = underPose ? underPose.x : wellX;
          destZ = underPose ? underPose.z : wellZ;
          exitOpts = {
            endScale: underPose ? underPose.scale * 0.9 : 0.78,
            endYaw: underPose ? underPose.yaw : 0,
            duration: 0.3,
            arcHeight: 0.018,
            ease: "power3.inOut",
            targetY,
          };
          delaySec = 0;
        } else if (index < fallbackPileCount) {
          const depthIndex = fallbackPileCount - 1 - index;
          const poseIndex =
            FALLBACK_NOTE_PILE_POSES.length - fallbackPileCount + depthIndex;
          const fallbackPose =
            FALLBACK_NOTE_PILE_POSES[Math.max(0, poseIndex)] ??
            FALLBACK_NOTE_PILE_POSES[0];
          const targetY = baseFloorY + 0.012 + depthIndex * 0.0025;
          destX = wellX + fallbackPose.dx;
          destZ = wellZ + fallbackPose.dz;
          exitOpts = {
            endScale: 0.88,
            endYaw: (-fallbackPose.rotDeg * Math.PI) / 180,
            duration: 0.32,
            arcHeight: 0.026 + depthIndex * 0.006,
            ease: "power3.inOut",
            targetY,
          };
          delaySec = depthIndex * 0.014;
        } else {
          const targetY = baseFloorY + 0.004 + Math.min(overflowRank, 10) * 0.0004;
          overflowRank += 1;
          const bottomPose = FALLBACK_NOTE_PILE_POSES[0];
          destX = wellX + bottomPose.dx;
          destZ = wellZ + bottomPose.dz;
          exitOpts = {
            endScale: 0.78,
            endYaw: (-bottomPose.rotDeg * Math.PI) / 180,
            duration: 0.3,
            arcHeight: 0.018,
            ease: "power3.inOut",
            targetY,
          };
          delaySec = 0;
        }
      }
      card.exitToWell(
        destX,
        destZ,
        delaySec,
        () => {
          if (isPileGather) {
            remaining -= 1;
            if (remaining <= 0) {
              onAllLanded?.();
              for (const item of closing) {
                if (this.exitingArchiveCards.delete(item)) {
                  item.dispose();
                }
              }
              this.ctx?.app?.invalidate?.();
            }
          } else {
            if (this.exitingArchiveCards.delete(card)) {
              card.dispose();
            }
            remaining -= 1;
            if (remaining <= 0) {
              onAllLanded?.();
            }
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
    const prevLayout = this.archiveLayout;
    this.archiveMode = next;
    this.archiveVisibleIds = Array.isArray(visibleIds) ? visibleIds : null;
    const well = this.ctx.counterObject.well;
    if (!next) {
      this.archiveLayout = "grid";
      this.archivePileCards = null;
      if (!wasActive && !hadVisibleCards) return;
      if (hadVisibleCards) {
        well?.setArchiveMode?.(false, { waitForLanding: true });
        this.tuckArchiveCardsToWell(() => {
          if (!this.archiveMode) {
            this.ctx.counterObject.well?.revealPreview?.();
          }
        });
      } else {
        this.clearExitingArchiveCards();
        well?.setArchiveMode?.(false, {
          delayPreviewMs: Math.max(0, Number(options?.delayPreviewMs) || 0),
        });
      }
      return;
    }
    well?.setArchiveMode?.(true);
    if (Array.isArray(visibleIds) && visibleIds.length === 0) {
      this.archiveLayout = options?.layout === "pile" ? "pile" : "grid";
      this.archivePileCards = null;
      if (options?.exitTo === "left") {
        this.tuckArchiveCardsOffLeft(options?.animate !== false);
      } else if (options?.immediate) {
        this.clearExitingArchiveCards();
        for (const card of this.archiveCards.values()) card.dispose();
        this.archiveCards.clear();
        this.ctx?.app?.invalidate?.();
      } else {
        this.tuckArchiveCardsToWell(options?.onLanded, options?.target ?? null);
      }
      return;
    }
    const nextLayout = options?.layout === "pile" ? "pile" : "grid";
    this.archiveLayout = nextLayout;
    this.setHoveredPin(null);
    this.setLinkStart(null);
    if (nextLayout === "pile") {
      if (options?.cards && typeof options.cards === "object") {
        this.archivePileCards = options.cards;
      }
      this.syncArchivePileCards(options, prevLayout, wasActive, hadVisibleCards);
      return;
    }
    this.archivePileCards = null;
    this.clearExitingArchiveCards();
    this.syncArchiveCards(
      !wasActive || !hadVisibleCards,
      options?.origin ?? null,
      prevLayout === "pile" && hadVisibleCards,
    );
  }
  setArchivePileTargets(cards) {
    if (!this.archiveMode || this.archiveLayout !== "pile") return;
    if (!cards || typeof cards !== "object") return;
    this.archivePileCards = cards;
    if (!this.archiveCards.size) return;
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const baseFloorY = floorY ?? 0;
    const fallbackAnchor = this.resolveArchiveAnchor({ fromPile: true }, false);
    const orderedIds = Array.isArray(this.archiveVisibleIds)
      ? this.archiveVisibleIds
      : [...this.archiveCards.keys()];
    const entries = [];
    orderedIds.forEach((id, depthIndex) => {
      const card = this.archiveCards.get(id);
      if (!card) return;
      const pose = this.resolvePilePoseForCard(
        card,
        id,
        depthIndex,
        orderedIds.length,
        this.archivePileCards,
        baseFloorY,
        fallbackAnchor,
      );
      card.setOverridePose(pose);
      entries.push({ card, pose });
    });
    this.updateArchivePilePins(entries);
    this.ctx?.app?.invalidate?.();
  }
  syncArchivePileCards(
    options = {},
    prevLayout = "grid",
    wasActive = false,
    hadVisibleCards = false,
  ) {
    const { layout, zone, floorY } = this.ctx.counter.get();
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
        .slice(0, FALLBACK_NOTE_PILE_POSES.length)
        .reverse();
    }
    if (this.hovered && this.archiveCards.has(this.hovered.note?.id)) {
      this.hovered.setHover(false);
      this.hovered = null;
      this.callbacks.onHover?.(null);
    }
    this.callbacks.onArchivePull?.(null);
    this.clearExitingArchiveCards();

    const enterFrom =
      options?.enterFrom ??
      (prevLayout === "grid" && hadVisibleCards
        ? "grid"
        : !wasActive || !hadVisibleCards
          ? "well"
          : "pile");
    const animate = options?.animate !== false;
    const baseFloorY = floorY ?? 0;
    const fallbackAnchor = this.resolveArchiveAnchor({ fromPile: true }, false);
    const keepIds = new Set(list.map((n) => n.id));
    const removed = [];
    for (const [id, card] of this.archiveCards) {
      if (!keepIds.has(id) && !card.archiving) {
        removed.push(card);
        this.archiveCards.delete(id);
      }
    }
    if (!list.length) {
      for (const card of removed) card.dispose();
      this.ctx?.app?.invalidate?.();
      return;
    }

    const gridSample = [...allArchived]
      .sort(
        (a, b) =>
          new Date(b.archivedAt || 0).getTime() -
          new Date(a.archivedAt || 0).getTime(),
      )
      .slice(0, 8);
    const metrics = this.computeArchiveGridMetrics(
      gridSample.length ? gridSample : list,
    );
    const entries = [];
    const added = [];
    const reused = [];

    list.forEach((note, depthIndex) => {
      const itemWidth = archiveItemWidthFor(
        note,
        metrics.width,
        metrics.maxColW,
      );
      let card = this.archiveCards.get(note.id);
      const isNew = !card;
      if (!card) {
        card = new NoteCard(this.ctx, note, itemWidth);
        this.archiveCards.set(note.id, card);
        this.object.add(card.object);
      } else {
        card.update(note, itemWidth);
      }
      const pose = this.resolvePilePoseForCard(
        card,
        note.id,
        depthIndex,
        list.length,
        this.archivePileCards,
        baseFloorY,
        fallbackAnchor,
      );
      card.setOverridePose(pose);
      const entry = { card, pose, depthIndex };
      entries.push(entry);
      if (isNew) added.push(entry);
      else reused.push(entry);
    });

    this.updateArchivePilePins(entries);
    const bottomEntry = entries[0] ?? null;

    if (removed.length) {
      if (animate && enterFrom === "grid" && bottomEntry) {
        removed.forEach((card, overflowIdx) => {
          this.exitingArchiveCards.add(card);
          card.setPinSuppressed?.(true);
          const underY =
            baseFloorY + 0.004 + Math.min(overflowIdx, 10) * 0.0004;
          card.exitToWell(
            bottomEntry.pose.x,
            bottomEntry.pose.z,
            0,
            () => {
              if (this.exitingArchiveCards.delete(card)) {
                card.dispose();
              }
              this.ctx?.app?.invalidate?.();
            },
            {
              endScale: bottomEntry.pose.scale * 0.9,
              endYaw: bottomEntry.pose.yaw,
              duration: 0.3,
              arcHeight: 0.018,
              ease: "power3.inOut",
              targetY: underY,
            },
          );
        });
      } else {
        for (const card of removed) card.dispose();
      }
    }

    if (!animate) {
      for (const { card, pose } of entries) {
        card.object.position.set(pose.x, pose.y, pose.z);
        card.object.rotation.set(0, pose.yaw, 0);
        card.object.scale.setScalar(pose.scale);
        card.printing = false;
        card.resetWiggle?.();
      }
      this.ctx?.app?.invalidate?.();
      return;
    }

    if (enterFrom === "well" && added.length) {
      const wellOrigin = this.resolveArchiveAnchor(null, true);
      added.forEach(({ card, depthIndex }) => {
        const startScale = zone
          ? Math.max(
              0.28,
              Math.min(0.68, (zone.width * 0.72) / Math.max(card.width, 0.1)),
            )
          : 0.36;
        const delaySec = (list.length - 1 - depthIndex) * 0.036;
        card.enterFromWell(wellOrigin.x, wellOrigin.z, delaySec, {
          startScale,
          startY: baseFloorY - 0.04,
          startYaw: 0,
          duration: 0.5,
        });
      });
    } else if (enterFrom === "grid") {
      playSound("polaroid.shuffle", { volume: 0.22, pan: -0.25 });
      reused.forEach(({ card, depthIndex }) => {
        card.glideToOverride({
          delaySec: depthIndex * 0.016,
          duration: 0.34,
          arcHeight: 0.024 + depthIndex * 0.006,
          ease: "power3.inOut",
        });
      });
      added.forEach(({ card, depthIndex }) => {
        const anchorPose = bottomEntry?.pose ?? {
          x: fallbackAnchor.x,
          z: fallbackAnchor.z,
          scale: 0.8,
          yaw: 0,
        };
        card.enterFromWell(
          anchorPose.x,
          anchorPose.z,
          depthIndex * 0.018,
          {
            startScale: anchorPose.scale * 0.9,
            startY: baseFloorY + 0.005,
            startYaw: anchorPose.yaw,
            duration: 0.34,
          },
        );
      });
    } else if (enterFrom === "left" && added.length) {
      const startX = -layout.indentWidth * 0.5 - this.cardWidth() * 0.95;
      added.forEach(({ card, depthIndex, pose }) => {
        card.enterFromWell(
          startX,
          pose.z,
          (list.length - 1 - depthIndex) * 0.022,
          {
            startScale: pose.scale * 0.94,
            startY: pose.y + 0.026,
            startYaw: pose.yaw + 0.12,
            duration: 0.32,
          },
        );
      });
    } else if (added.length && bottomEntry) {
      added.forEach(({ card, depthIndex }) => {
        card.enterFromWell(
          bottomEntry.pose.x,
          bottomEntry.pose.z,
          depthIndex * 0.02,
          {
            startScale: bottomEntry.pose.scale * 0.92,
            startY: baseFloorY + 0.005,
            startYaw: bottomEntry.pose.yaw,
            duration: 0.32,
          },
        );
      });
    }
    this.ctx?.app?.invalidate?.();
  }
  syncArchiveCards(
    animateFromOrigin = false,
    originAnchor = null,
    from3dPile = false,
  ) {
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

    const {
      cols,
      rows,
      availW,
      topBound,
      bottomBound,
      availH,
      maxColW,
      width,
    } = this.computeArchiveGridMetrics(list);

    const added = [];
    const reused = [];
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
        reused.push({ card, idx });
      }
      card.setPinSuppressed?.(false);
      card.setOverridePose({ x, z, yaw });
    });

    if (from3dPile && reused.length) {
      playSound("polaroid.shuffle", { pan: -0.25 });
      reused.forEach(({ card, idx }) => {
        card.glideToOverride({
          delaySec: Math.min(idx, 5) * 0.026,
          duration: 0.46,
          arcHeight: 0.032,
          ease: "power3.out",
        });
      });
    }

    if (added.length) {
      const origin = this.resolveArchiveAnchor(originAnchor, true);
      const fromPile = Boolean(origin.fromPile);
      if (animateFromOrigin && !(from3dPile && reused.length)) {
        playSound("polaroid.shuffle", { pan: fromPile ? -0.25 : 0.25 });
      }
      const baseFloorY = this.ctx?.counter?.get?.()?.floorY ?? 0;
      const originCards =
        fromPile && originAnchor?.cards && typeof originAnchor.cards === "object"
          ? originAnchor.cards
          : null;
      let maxDepth = 0;
      let bottomOriginTarget = null;
      if (originCards) {
        for (const entry of Object.values(originCards)) {
          if (!entry) continue;
          maxDepth = Math.max(maxDepth, Number(entry.depthIndex) || 0);
          if (
            !bottomOriginTarget ||
            (entry.depthIndex ?? 0) < (bottomOriginTarget.depthIndex ?? 0)
          ) {
            bottomOriginTarget = entry;
          }
        }
      }
      added.forEach((card, i) => {
        let startX = origin.x;
        let startZ = origin.z;
        let delaySec = animateFromOrigin
          ? Math.min(i, 7) * (fromPile ? 0.032 : 0.045)
          : 0;
        let enterOpts;
        if (fromPile) {
          const noteId = card.note?.id;
          const explicit = originCards && noteId ? originCards[noteId] ?? null : null;
          if (explicit) {
            const depthIndex = Math.max(0, Number(explicit.depthIndex) || 0);
            const startY = baseFloorY + 0.012 + depthIndex * 0.0025;
            const projected = this.projectPileCardPose(card, explicit, startY, 0.86);
            if (projected) {
              startX = projected.x;
              startZ = projected.z;
              enterOpts = {
                startScale: projected.scale,
                startY,
                startYaw: projected.yaw,
                duration: 0.46,
              };
            } else {
              enterOpts = {
                startScale: 0.86,
                startY,
                startYaw: (-((explicit.rotDeg ?? 0) * Math.PI)) / 180,
                duration: 0.46,
              };
            }
            delaySec = animateFromOrigin
              ? Math.max(0, maxDepth - depthIndex) * 0.028
              : 0;
          } else if (bottomOriginTarget) {
            const startY = baseFloorY + 0.006;
            const underPose = this.projectPileCardPose(
              card,
              bottomOriginTarget,
              startY,
              0.8,
            );
            if (underPose) {
              startX = underPose.x;
              startZ = underPose.z;
            }
            enterOpts = {
              startScale: underPose ? underPose.scale * 0.92 : 0.8,
              startY,
              startYaw: underPose ? underPose.yaw : 0,
              duration: 0.46,
            };
            delaySec = animateFromOrigin ? (maxDepth + 1) * 0.028 : 0;
          } else {
            const fallbackPose =
              FALLBACK_NOTE_PILE_POSES[
                Math.max(
                  0,
                  FALLBACK_NOTE_PILE_POSES.length -
                    1 -
                    (i % FALLBACK_NOTE_PILE_POSES.length),
                )
              ];
            enterOpts = {
              startScale: 0.86,
              startYOffset: 0.012 + Math.min(i, 5) * 0.004,
              startYaw: (-fallbackPose.rotDeg * Math.PI) / 180,
              duration: 0.46,
            };
          }
        }
        card.enterFromWell(
          startX,
          startZ,
          delaySec,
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
    if (this.archiveMode && this.archiveLayout === "pile") return null;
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
  down(e) {
    if (!this.enabled || (e.button !== 0 && e.button !== 1)) return;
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
      this.pointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
      this.canvas.style.cursor = "grabbing";
      return;
    }
    const canLink = !this.archiveMode && (this.callbacks.canLink?.() ?? true);
    const canRoll = !this.archiveMode && (this.callbacks.canRoll?.() ?? true);
    const pinCard = canLink ? this.pinAt(point) : null;
    const clockHit = !pinCard ? this.clockAt(point) : null;
    const diceCard = !pinCard && !clockHit && canRoll ? this.diceAt(point) : null;
    const card = pinCard ?? clockHit?.card ?? diceCard ?? this.at(point);
    if (card || e.pointerType === "touch") {
      e.preventDefault();
    }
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
        !card &&
        !menuHit &&
        !this.archiveMode &&
        !this.linkStartId &&
        zoom > 1.02,
      panning: false,
      wasDocked,
    };
    this.pointerId = e.pointerId;
    this.magnet = createDropMagnet(point.x, point.z);
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {}
  }
  move(e) {
    if (!this.enabled) return;
    const point = this.point(e);
    if (!point) return;
    this.lastPointerPoint = point.clone();
    const down = this.downState;
    if (!down) {
      const canLink = !this.archiveMode && (this.callbacks.canLink?.() ?? true);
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
    down.moved ||= Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 6;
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
      this.canvas.style.cursor = "grab";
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
    try {
      if (
        this.pointerId >= 0 &&
        this.canvas.hasPointerCapture?.(this.pointerId)
      ) {
        this.canvas.releasePointerCapture(this.pointerId);
      }
    } catch {}
    this.pointerId = -1;
  }
  cancel() {
    this.downState?.card?.release();
    this.downState?.card?.place();
    this.downState = null;
    this.releaseCapture();
    this.canvas.style.cursor = "default";
    this.setHoveredPin(null);
    this.setLinkStart(null);
    this.ctx.counterObject.well?.highlight(false);
    this.callbacks.onLinkEnd?.(null);
  }
  dispose() {
    this.cancel();
    clearTimeout(this.hoverTimer);
    this.off();
    Object.entries(this.handlers).forEach(([key, handler]) =>
      this.canvas.removeEventListener(key, handler),
    );
    if (typeof window !== "undefined") {
      Object.entries(this.windowHandlers).forEach(([key, handler]) =>
        window.removeEventListener(key, handler),
      );
    }
    this.cards.forEach((c) => c.dispose());
    this.archiveCards.forEach((c) => c.dispose());
    this.archiveCards.clear();
    this.exitingArchiveCards.forEach((c) => c.dispose());
    this.exitingArchiveCards.clear();
    this.object.removeFromParent();
  }
}
