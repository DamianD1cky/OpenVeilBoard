import {
  Group,
  MeshPhysicalMaterial,
  SkinnedMesh,
  DoubleSide,
  FrontSide,
  Vector2,
  Vector3,
} from "../engine/index.js";
import { createPolaroidRig } from "../features/polaroids/polaroidRig.js";
import { WiggleRig } from "../features/polaroids/wiggle.js";
import {
  configurePolaroidWiggle,
  createPolaroidWiggleUpdater,
} from "../features/polaroids/polaroidWiggle.js";
import {
  createNoteTexture,
  cardAspect,
  noteRoughnessMap,
  notePaperNormalMap,
  getDiceButtonUvRect,
  getClockStepUvRectsList,
} from "../features/polaroids/noteTexture.js";
import { createNoteBurnHooks } from "../features/polaroids/noteBurnHooks.js";
import { resolveNoteCoverImageUrl } from "../domain/geometry.js";
import { fitScaleInWell, wellSeatOffsetZ } from "./ArchiveWell.js";
import { gsap, whenMotion } from "../shared/motion.js";
export class NoteCard {
  constructor(ctx, note, width) {
    this.ctx = ctx;
    this.object = new Group();
    this.paper = new Group();
    this.paper.rotation.x = -Math.PI / 2;
    this.object.add(this.paper);
    this.burnHooks = createNoteBurnHooks(note, cardAspect(note));
    this.burnActive = 0;
    this.burningAway = false;
    this.material = new MeshPhysicalMaterial({
      roughness: 0.68,
      metalness: 0.03,
      clearcoat: 0.14,
      clearcoatRoughness: 0.34,
      envMapIntensity: 1.65,
      normalMap: notePaperNormalMap(),
      normalScale: new Vector2(0.18, 0.18),
      side: DoubleSide,
      shadowSide: FrontSide,
    });
    this.material.hooks = this.burnHooks.hooks;
    this.mesh = new SkinnedMesh(undefined, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.paper.add(this.mesh);
    this.pin = new Group();
    this.object.add(this.pin);
    this.pinHovered = false;
    this.pinSelected = false;
    this.pinSuppressed = false;
    this.glideAnim = null;
    this.activeClockCapId = null;
    this._pinWorld = new Vector3();
    this.aim = { x: 0, z: 0, lift: 0, tilt: 0, scale: 1, yaw: 0 };
    this.avoid = { x: 0, z: 0, yaw: 0 };
    this._crisisMotion = {
      active: false,
      dx: 0,
      dy: 0,
      dz: 0,
      tiltX: 0,
      tiltZ: 0,
      dyaw: 0,
    };
    this.overridePose = null;
    this.pulseUntil = 0;
    this.archiving = false;
    this.swept = false;
    this.off = null;
    this.update(note, width);
    ctx.pinBatch.add(this);
    this.ensureFrameLoop();
  }
  ensureFrameLoop() {
    if (this.disposed || this.off) return;
    this.off = this.ctx.app.onFrame((_, dt) => this.frame(dt), -0.6);
  }
  detachFrameLoop() {
    if (!this.off) return;
    const off = this.off;
    this.off = null;
    off();
  }
  update(note, width = this.width) {
    const aspect = cardAspect(note);
    const geometryChanged =
      this.width !== width || Math.abs((this.aspect ?? 0) - aspect) > 0.004;
    if (geometryChanged) {
      this.wiggle?.dispose();
      this.mesh.geometry?.dispose();
      if (this.rig) this.mesh.remove(this.rig.root);
      this.width = width;
      this.height = width / aspect;
      this.aspect = aspect;
      this.rig = createPolaroidRig(this.width, this.height, {
        segmentsX: 4,
        segmentsY: 5,
      });
      this.mesh.geometry = this.rig.geometry;
      this.mesh.add(this.rig.root);
      this.object.updateMatrixWorld(true);
      this.mesh.bind(this.rig.skeleton);
      this.wiggle = new WiggleRig(this.rig.skeleton);
      const isIdCardGeom = note.cardStyle === "id_card";
      configurePolaroidWiggle(
        this.wiggle,
        isIdCardGeom ? 0.08 : 0.24,
        isIdCardGeom ? 0.08 : 0.24,
      );
      this.simulation = {
        matrix: new Float64Array(16),
        quietTime: 0,
        sleeping: false,
        update: createPolaroidWiggleUpdater(this.wiggle, this.rig.root),
      };
      this.pin.position.set(0, 0.02, -this.height * 0.45);
    }
    const isIdCard = note.cardStyle === "id_card";
    const terminalMode = this.ctx.surfaceInk?.terminalMode ?? null;
    const terminalPalette = this.ctx.surfaceInk?.terminalPalette ?? null;
    const coverImageUrl = resolveNoteCoverImageUrl(note);
    this.pin.visible = !isIdCard && !terminalMode && !this.pinSuppressed;
    const key = JSON.stringify([
      note.title,
      note.body,
      note.cardStyle,
      note.color,
      note.capabilities,
      coverImageUrl,
      this.activeClockCapId,
      terminalMode,
    ]);
    if (key !== this.textureKey) {
      this.textureKey = key;
      const texOpts = {
        activeClockCapId: this.activeClockCapId,
        terminalMode,
        terminalPalette,
      };
      const prevTexture = this.texture;
      this.texture = createNoteTexture(note, null, texOpts, prevTexture);
      if (prevTexture && prevTexture !== this.texture) {
        prevTexture.dispose();
      }
      this.material.map = this.texture;
      this.material.roughnessMap = terminalMode ? null : noteRoughnessMap(note, false);
      const isPolaroid = note.cardStyle === "polaroid";
      if (terminalMode) {
        this.material.emissiveMap = this.texture;
        this.material.emissive.set("#ffffff");
        this.material.emissiveIntensity = 0.58;
        this.material.roughness = 0.34;
        this.material.clearcoat = 0.48;
        this.material.clearcoatRoughness = 0.16;
        this.material.envMapIntensity = 1.1;
        this.material.normalScale.set(0.015, 0.015);
      } else {
        this.material.emissiveMap = null;
        this.material.emissive.set("#000000");
        this.material.emissiveIntensity = 1;
        this.material.roughness = isIdCard ? 0.28 : isPolaroid ? 0.54 : 0.72;
        this.material.clearcoat = isIdCard ? 0.76 : isPolaroid ? 0.32 : 0.10;
        this.material.clearcoatRoughness = isIdCard ? 0.14 : 0.34;
        this.material.envMapIntensity = isIdCard ? 2.2 : isPolaroid ? 2.1 : 1.5;
        this.material.normalScale.set(
          isIdCard ? 0.025 : 0.18,
          isIdCard ? 0.025 : 0.18,
        );
      }
      this.material.needsUpdate = true;
      const token = (this.imageToken = {});
      if (coverImageUrl) {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onload = () => {
          if (this.disposed || token !== this.imageToken) return;
          const prevImgTex = this.texture;
          this.texture = createNoteTexture(note, image, texOpts, prevImgTex);
          if (prevImgTex && prevImgTex !== this.texture) {
            prevImgTex.dispose();
          }
          this.material.map = this.texture;
          if (terminalMode) {
            this.material.emissiveMap = this.texture;
          } else {
            this.material.roughnessMap = noteRoughnessMap(note, true);
            this.material.roughness = isIdCard ? 0.26 : isPolaroid ? 0.44 : 0.64;
            this.material.clearcoat = isIdCard ? 0.8 : isPolaroid ? 0.42 : 0.18;
          }
          this.material.needsUpdate = true;
          this.ctx.app.invalidate();
        };
        image.src = coverImageUrl;
      }
    }
    if (!this.burningAway) {
      this.burnActive = this.burnHooks.update(note, aspect);
      if (this.burnActive === 2) {
        this.ensureFrameLoop();
      }
    }
    this.material.alphaTest = this.burnActive || this.burningAway || isIdCard ? 0.08 : 0;
    this.note = note;
    if (!this.dragging) this.place();
    if (geometryChanged) this.wakeLinks();
  }
  wakeLinks() {
    this.ctx.rope?.wakeNote(this.note.id);
  }
  setOverridePose(pose) {
    this.overridePose = pose ?? null;
    if (!this.dragging) this.place();
  }
  place() {
    const previousX = this.aim.x,
      previousZ = this.aim.z;
    const previousY = this.floor,
      previousYaw = this.object.rotation.y;
    const { layout, floorY } = this.ctx.counter.get();
    if (this.overridePose) {
      this.aim.x = this.overridePose.x;
      this.aim.z = this.overridePose.z;
    } else {
      const angle = (this.note.rotation * Math.PI) / 180;
      const halfX =
        (Math.abs(Math.cos(angle)) * this.width) / 2 +
        (Math.abs(Math.sin(angle)) * this.height) / 2;
      const halfZ =
        (Math.abs(Math.sin(angle)) * this.width) / 2 +
        (Math.abs(Math.cos(angle)) * this.height) / 2;
      const boundX = layout.indentWidth / 2 - halfX - 0.015,
        boundZ = layout.indentHeight / 2 - halfZ - 0.015;
      this.aim.x = Math.max(
        -boundX,
        Math.min(boundX, this.note.x * layout.indentWidth),
      );
      this.aim.z = Math.max(
        -boundZ,
        Math.min(boundZ, this.note.y * layout.indentHeight),
      );
    }
    const baseYaw = this.overridePose
      ? this.overridePose.yaw
      : (-this.note.rotation * Math.PI) / 180;
    const baseScale =
      Number.isFinite(this.overridePose?.scale) && this.overridePose.scale > 0
        ? this.overridePose.scale
        : 1;
    this.aim.yaw = this.hovered ? baseYaw * 0.65 : baseYaw;
    this.aim.scale = this.hovered ? baseScale * 1.055 : baseScale;
    this.floor = Number.isFinite(this.overridePose?.y)
      ? this.overridePose.y
      : floorY + 0.012 + Math.min(this.note.layer, 100) * 0.0002;
    if (
      this.aim.x !== previousX ||
      this.aim.z !== previousZ ||
      this.floor !== previousY ||
      this.aim.yaw !== previousYaw
    )
      this.wakeLinks();
    if (!this.placed) {
      this.object.position.set(this.aim.x, this.floor, this.aim.z);
      this.object.rotation.y = this.aim.yaw;
      this.object.scale.setScalar(this.aim.scale);
      this.placed = true;
      this.resetWiggle();
    }
    this.wakeWiggle();
  }
  wakeWiggle() {
    if (!this.simulation) return;
    this.simulation.sleeping = false;
    this.simulation.quietTime = 0;
    this.ensureFrameLoop();
  }
  resetWiggle() {
    this.object.updateMatrixWorld(true);
    this.wiggle?.reset();
    if (this.simulation) {
      this.mesh.updateWorldMatrix(true, false);
      this.simulation.matrix.set(this.mesh.matrixWorld.elements);
      this.simulation.quietTime = 0;
      this.simulation.sleeping = false;
    }
    this.ensureFrameLoop();
  }
  setHover(on) {
    if (this.hovered === on) return;
    this.hovered = on;
    this.wakeLinks();
    this.aim.lift = on ? 0.014 : 0;
    const baseScale =
      Number.isFinite(this.overridePose?.scale) && this.overridePose.scale > 0
        ? this.overridePose.scale
        : 1;
    this.aim.scale = on ? baseScale * 1.055 : baseScale;
    const baseYaw = this.overridePose
      ? this.overridePose.yaw
      : (-this.note.rotation * Math.PI) / 180;
    this.aim.yaw = on ? baseYaw * 0.65 : baseYaw;
    this.wakeWiggle();
  }
  setPinSuppressed(suppressed) {
    const next = Boolean(suppressed);
    if (this.pinSuppressed === next) return;
    this.pinSuppressed = next;
    const isIdCard = this.note?.cardStyle === "id_card";
    const terminalMode = this.ctx.surfaceInk?.terminalMode ?? null;
    this.pin.visible = !isIdCard && !terminalMode && !next;
    this.ctx?.app?.invalidate?.();
  }
  setPinState({ hovered = this.pinHovered, selected = this.pinSelected } = {}) {
    if (this.pinHovered === hovered && this.pinSelected === selected) return;
    this.pinHovered = hovered;
    this.pinSelected = selected;
    this.ensureFrameLoop();
    this.wakeLinks();
  }
  pinHitTest(point, radius = 0.045) {
    const canHitTerminalPort =
      Boolean(this.ctx.surfaceInk?.terminalMode) &&
      this.note?.cardStyle !== "id_card";
    if (
      !point ||
      this.swept ||
      this.burningAway ||
      (!this.pin.visible && !canHitTerminalPort)
    ) {
      return false;
    }
    this.pin.getWorldPosition(this._pinWorld);
    const dx = point.x - this._pinWorld.x;
    const dz = point.z - this._pinWorld.z;
    return dx * dx + dz * dz <= radius * radius;
  }
  diceHitTest(point) {
    if (!point || this.swept || this.burningAway || this.archiving || !this.note) {
      return false;
    }
    const rect = getDiceButtonUvRect(this.note);
    if (!rect) return false;
    const dx = point.x - this.object.position.x;
    const dz = point.z - this.object.position.z;
    const yaw = this.object.rotation.y;
    const scale = Math.max(0.1, this.object.scale.x || 1);
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    const u = lx / (this.width * scale) + 0.5;
    const v = lz / (this.height * scale) + 0.5;
    const pad = 0.028;
    return (
      u >= rect.u0 - pad &&
      u <= rect.u1 + pad &&
      v >= rect.v0 - pad &&
      v <= rect.v1 + pad
    );
  }
  diceButtonWorldPosition(target = new Vector3()) {
    const rect = getDiceButtonUvRect(this.note);
    if (!rect) return null;
    const scale = Math.max(0.1, this.object.scale.x || 1);
    const lx = ((rect.u0 + rect.u1) * 0.5 - 0.5) * this.width * scale;
    const lz = ((rect.v0 + rect.v1) * 0.5 - 0.5) * this.height * scale;
    const yaw = this.object.rotation.y;
    const wx = this.object.position.x + lx * Math.cos(yaw) + lz * Math.sin(yaw);
    const wz = this.object.position.z - lx * Math.sin(yaw) + lz * Math.cos(yaw);
    return target.set(wx, this.object.position.y + 0.005, wz);
  }
  setClockProjected(capIdOrBool) {
    const next =
      typeof capIdOrBool === "string" && capIdOrBool
        ? capIdOrBool
        : capIdOrBool === true
          ? (this.note?.capabilities?.find(
              (c) => c.enabled && c.type === "event_clock",
            )?.id ?? null)
          : null;
    if (this.activeClockCapId === next) return;
    this.activeClockCapId = next;
    if (this.note) {
      this.update(this.note, this.width);
    }
  }
  clockHitTest(point) {
    if (!point || this.swept || this.burningAway || this.archiving || !this.note) {
      return null;
    }
    const list = getClockStepUvRectsList(this.note);
    if (!list.items.length) return null;
    const dx = point.x - this.object.position.x;
    const dz = point.z - this.object.position.z;
    const yaw = this.object.rotation.y;
    const scale = Math.max(0.1, this.object.scale.x || 1);
    const lx = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const lz = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    const u = lx / (this.width * scale) + 0.5;
    const v = lz / (this.height * scale) + 0.5;
    const btnPad = list.items.length >= 2 ? 0.016 : 0.024;
    const inRect = (r, pad = btnPad) =>
      u >= r.u0 - pad && u <= r.u1 + pad && v >= r.v0 - pad && v <= r.v1 + pad;
    for (const layout of list.items) {
      if (inRect(layout.plus)) return { capId: layout.cap.id, action: "plus" };
      if (inRect(layout.minus)) return { capId: layout.cap.id, action: "minus" };
      if (inRect(layout.gauge, 0.01)) {
        return { capId: layout.cap.id, action: "toggle" };
      }
    }
    return null;
  }
  clockButtonWorldPositions() {
    const list = getClockStepUvRectsList(this.note);
    if (!list.items.length) return null;
    const scale = Math.max(0.1, this.object.scale.x || 1);
    const yaw = this.object.rotation.y;
    const toWorld = (r) => {
      const lx = ((r.u0 + r.u1) * 0.5 - 0.5) * this.width * scale;
      const lz = ((r.v0 + r.v1) * 0.5 - 0.5) * this.height * scale;
      return new Vector3(
        this.object.position.x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
        this.object.position.y + 0.005,
        this.object.position.z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
      );
    };
    const clocks = list.items.map((layout) => ({
      capId: layout.cap.id,
      minus: toWorld(layout.minus),
      gauge: toWorld(layout.gauge),
      plus: toWorld(layout.plus),
    }));
    return {
      ...clocks[0],
      clocks,
    };
  }
  dragTo(x, z, { latched = false, zone = null } = {}) {
    this.dragging = true;
    this.wakeLinks();
    if (latched && zone) {
      this.aim.x = zone.x;
      this.aim.z = zone.z + wellSeatOffsetZ(zone);
      this.aim.lift = 0.024;
      this.aim.tilt = 0;
      this.aim.scale = fitScaleInWell(zone, this.width, this.height);
      this.aim.yaw = 0;
    } else {
      this.aim.x = x;
      this.aim.z = z;
      // Slide cleanly just above the tray surface so moving paper NEVER floats above & covers red strings
      this.aim.lift = 0.022;
      this.aim.tilt = -0.022;
      this.aim.scale = 1.03;
      this.aim.yaw = this.overridePose
        ? this.overridePose.yaw
        : (-this.note.rotation * Math.PI) / 180;
    }
    this.wakeWiggle();
  }
  release() {
    this.dragging = false;
    this.wakeLinks();
    this.aim.lift = 0;
    this.aim.tilt = 0;
    const baseScale =
      Number.isFinite(this.overridePose?.scale) && this.overridePose.scale > 0
        ? this.overridePose.scale
        : 1;
    this.aim.scale = baseScale;
    this.aim.yaw = this.overridePose
      ? this.overridePose.yaw
      : (-this.note.rotation * Math.PI) / 180;
    this.wakeWiggle();
  }
  pulse() {
    this.wakeLinks();
    this.pulseUntil = performance.now() + 450;
    this.wakeWiggle();
  }
  setAvoidance(dx = 0, dz = 0, yawRad = 0) {
    if (
      Math.abs(this.avoid.x - dx) < 1e-4 &&
      Math.abs(this.avoid.z - dz) < 1e-4 &&
      Math.abs(this.avoid.yaw - yawRad) < 1e-4
    ) {
      return false;
    }
    this.avoid.x = dx;
    this.avoid.z = dz;
    this.avoid.yaw = yawRad;
    this.wakeWiggle();
    this.wakeLinks();
    return true;
  }
  frame(dt) {
    if (this.disposed) return;
    const stepDt = Math.min(dt || 0.016, 0.05);
    if (this.burnActive === 2 || this.burningAway) {
      this.burnHooks.uniforms.uBurnTime.value += stepDt;
    }
    const k = 1 - Math.exp(-15 * stepDt),
      now = performance.now();
    let settling = false;
    const approach = (current, target, blend) => {
      if (Math.abs(target - current) <= 1e-6) return target;
      settling = true;
      return current + (target - current) * blend;
    };
    if (!this.printing && !this.swept) {
      const allowCrisis =
        !this.dragging &&
        !this.archiving &&
        !this.burningAway &&
        !this.overridePose;
      const crisis = allowCrisis
        ? this.ctx.clockAtmosphere?.sampleCardMotion?.(this, this._crisisMotion)
        : null;
      const crisisActive = Boolean(crisis?.active);
      const targetX =
        this.aim.x +
        (this.dragging ? 0 : this.avoid.x) +
        (crisisActive ? crisis.dx : 0);
      const targetZ =
        this.aim.z +
        (this.dragging ? 0 : this.avoid.z) +
        (crisisActive ? crisis.dz : 0);
      const targetYaw =
        this.aim.yaw +
        (this.dragging ? 0 : this.avoid.yaw) +
        (crisisActive ? crisis.dyaw : 0);
      const targetTiltX = this.aim.tilt + (crisisActive ? crisis.tiltX : 0);
      const targetTiltZ = crisisActive ? crisis.tiltZ : 0;
      const movedX = Math.abs(targetX - this.object.position.x);
      const movedZ = Math.abs(targetZ - this.object.position.z);
      this.object.position.x = approach(this.object.position.x, targetX, k);
      this.object.position.z = approach(this.object.position.z, targetZ, k);
      this.object.rotation.x = approach(this.object.rotation.x, targetTiltX, k);
      this.object.rotation.z = approach(this.object.rotation.z, targetTiltZ, k);
      this.object.rotation.y = approach(this.object.rotation.y, targetYaw, k);
      if (movedX + movedZ > 0.002 || (crisisActive && crisis.dy > 0.004)) {
        this.wakeLinks();
      }
      const nextScale = approach(this.object.scale.x, this.aim.scale, k);
      this.object.scale.setScalar(nextScale);
      const tiltClearance =
        Math.abs(Math.sin(this.object.rotation.x)) * this.height * 0.52 +
        Math.abs(Math.sin(this.object.rotation.z)) * this.width * 0.52;
      const lift =
        Math.max(this.aim.lift + (crisisActive ? crisis.dy : 0), tiltClearance) +
        (now < this.pulseUntil
          ? Math.sin((this.pulseUntil - now) * 0.03) * 0.0025
          : 0);
      this.object.position.y = approach(this.object.position.y, this.floor + lift, k);
      if (crisisActive) {
        settling = true;
      }
    }
    const targetPinY = this.pinSelected
      ? 0.036
      : this.pinHovered
        ? 0.028
        : 0.02;
    const targetPinScale = this.pinSelected
      ? 1.3 + Math.sin(now * 0.008) * 0.08
      : this.pinHovered
        ? 1.26
        : 1;
    const pinK = 1 - Math.exp(-18 * stepDt);
    const prevPinY = this.pin.position.y;
    this.pin.position.y = approach(this.pin.position.y, targetPinY, pinK);
    const nextPinScale = approach(this.pin.scale.x, targetPinScale, pinK);
    this.pin.scale.setScalar(nextPinScale);
    if (Math.abs(this.pin.position.y - prevPinY) > 0.0002 || this.pinSelected) {
      this.wakeLinks();
    }
    const simulation = this.simulation;
    if (this.wiggle && simulation) {
      this.mesh.updateWorldMatrix(true, false);
      const elements = this.mesh.matrixWorld.elements;
      let moved = false;
      for (let i = 0; i < 16; i += 1) {
        if (Math.abs(elements[i] - simulation.matrix[i]) > 1e-10) {
          moved = true;
        }
        simulation.matrix[i] = elements[i];
      }
      if (moved || this.dragging || this.printing) {
        simulation.sleeping = false;
        simulation.quietTime = 0;
      }
      if (!simulation.sleeping) {
        const boneMoved = simulation.update(stepDt);
        simulation.quietTime =
          moved || boneMoved || this.dragging || this.printing
            ? 0
            : simulation.quietTime + stepDt;
        simulation.sleeping = simulation.quietTime > 0.25;
      }
    }
    this.hasMotion = settling || this.burnActive === 2 || this.burningAway ||
      this.printing || this.dragging || (this.pinSelected && this.pin.visible) ||
      now < this.pulseUntil || Boolean(simulation && !simulation.sleeping);
    if (!this.hasMotion && !this.ctx.clockAtmosphere?.frameState?.active) {
      this.detachFrameLoop();
    }
  }
  anchor() {
    const pos = this.pin.getWorldPosition(new Vector3());
    pos.y += 0.028;
    return pos;
  }
  sweepOut(exitX, targetZ, lift, delaySec = 0) {
    this.swept = true;
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.rotation);
    this.wakeWiggle();
    gsap.to(this.object.position, {
      x: exitX,
      z: targetZ,
      y: this.floor + lift,
      duration: whenMotion(0.62),
      delay: whenMotion(delaySec),
      ease: "power3.in",
    });
  }
  sweepIn(delaySec = 0) {
    if (!this.swept) return;
    gsap.killTweensOf(this.object.position);
    this.wakeWiggle();
    gsap.to(this.object.position, {
      x: this.aim.x + this.avoid.x,
      z: this.aim.z + this.avoid.z,
      y: this.floor,
      duration: whenMotion(0.68),
      delay: whenMotion(delaySec),
      ease: "power3.out",
      onUpdate: () => {
        this.wakeLinks();
      },
      onComplete: () => {
        this.swept = false;
        this.wakeWiggle();
        this.wakeLinks();
      },
    });
  }
  enterFromWell(wellX, wellZ, delaySec = 0, options = {}) {
    const startScale =
      Number.isFinite(options?.startScale) && options.startScale > 0
        ? options.startScale
        : 0.32;
    const startYOffset = Number.isFinite(options?.startYOffset)
      ? options.startYOffset
      : 0.04;
    const startY = Number.isFinite(options?.startY)
      ? options.startY
      : this.floor + startYOffset;
    const startYaw = Number.isFinite(options?.startYaw) ? options.startYaw : 0;
    const duration =
      Number.isFinite(options?.duration) && options.duration > 0
        ? options.duration
        : 0.56;
    const targetScale = this.aim.scale || 1;
    this.printing = true;
    this.swept = false;
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.killTweensOf(this.object.rotation);
    if (this.glideAnim) gsap.killTweensOf(this.glideAnim);
    if (this.exitWellAnim) gsap.killTweensOf(this.exitWellAnim);
    this.object.position.set(wellX, startY, wellZ);
    this.object.scale.setScalar(startScale);
    this.object.rotation.set(0, startYaw, 0);
    this.resetWiggle();
    gsap.to(this.object.position, {
      x: this.aim.x,
      z: this.aim.z,
      y: this.floor,
      duration: whenMotion(duration),
      delay: whenMotion(delaySec),
      ease: "power3.out",
      onComplete: () => {
        this.printing = false;
        this.wakeWiggle();
      },
    });
    gsap.to(this.object.scale, {
      x: targetScale,
      y: targetScale,
      z: targetScale,
      duration: whenMotion(Math.max(0.32, duration - 0.04)),
      delay: whenMotion(delaySec),
      ease: "power3.out",
    });
    gsap.to(this.object.rotation, {
      y: this.aim.yaw,
      duration: whenMotion(Math.max(0.32, duration - 0.04)),
      delay: whenMotion(delaySec),
      ease: "power3.out",
    });
  }
  glideToOverride({
    delaySec = 0,
    duration = 0.42,
    arcHeight = 0.028,
    ease = "power3.inOut",
    onComplete,
  } = {}) {
    const dur = whenMotion(duration);
    const delay = whenMotion(delaySec);
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.killTweensOf(this.object.rotation);
    if (this.glideAnim) gsap.killTweensOf(this.glideAnim);
    if (this.exitWellAnim) gsap.killTweensOf(this.exitWellAnim);
    this.swept = false;
    this.archiving = false;
    if (dur <= 0) {
      this.printing = false;
      this.object.position.set(this.aim.x, this.floor, this.aim.z);
      this.object.rotation.set(0, this.aim.yaw, 0);
      this.object.scale.setScalar(this.aim.scale);
      this.wakeWiggle();
      onComplete?.();
      return;
    }
    this.printing = true;
    this.wakeWiggle();
    const startX = this.object.position.x;
    const startY = this.object.position.y;
    const startZ = this.object.position.z;
    const startScale = this.object.scale.x || 1;
    const startYaw = this.object.rotation.y;
    const startRotX = this.object.rotation.x;
    const startRotZ = this.object.rotation.z;
    const travel = { t: 0 };
    this.glideAnim = travel;
    gsap.to(travel, {
      t: 1,
      duration: dur,
      delay,
      ease,
      onUpdate: () => {
        const t = travel.t;
        const targetX = this.aim.x;
        const targetY = this.floor;
        const targetZ = this.aim.z;
        const targetScale = this.aim.scale;
        const targetYaw = this.aim.yaw;
        const arc = Math.sin(t * Math.PI) * arcHeight;
        this.object.position.set(
          startX + (targetX - startX) * t,
          startY + (targetY - startY) * t + arc,
          startZ + (targetZ - startZ) * t,
        );
        this.object.scale.setScalar(
          startScale + (targetScale - startScale) * t,
        );
        this.object.rotation.set(
          startRotX * (1 - t),
          startYaw + (targetYaw - startYaw) * t,
          startRotZ * (1 - t),
        );
      },
      onComplete: () => {
        if (this.glideAnim === travel) this.glideAnim = null;
        this.printing = false;
        this.wakeWiggle();
        onComplete?.();
      },
    });
  }
  exitToWell(wellX, wellZ, delaySec = 0, done, options = {}) {
    const endScale =
      Number.isFinite(options?.endScale) && options.endScale > 0
        ? options.endScale
        : 0.28;
    const endYaw = Number.isFinite(options?.endYaw) ? options.endYaw : 0;
    const duration =
      Number.isFinite(options?.duration) && options.duration > 0
        ? options.duration
        : 0.36;
    const arcHeight = Number.isFinite(options?.arcHeight)
      ? options.arcHeight
      : 0.055;
    const ease =
      typeof options?.ease === "string" && options.ease
        ? options.ease
        : "power3.in";
    const targetYOffset = Number.isFinite(options?.targetYOffset)
      ? options.targetYOffset
      : 0.025;
    const targetY = Number.isFinite(options?.targetY)
      ? options.targetY
      : this.floor + targetYOffset;
    this.printing = true;
    this.archiving = true;
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.killTweensOf(this.object.rotation);
    if (this.exitWellAnim) gsap.killTweensOf(this.exitWellAnim);
    if (this.glideAnim) gsap.killTweensOf(this.glideAnim);
    this.wakeWiggle();
    const startX = this.object.position.x;
    const startY = this.object.position.y;
    const startZ = this.object.position.z;
    const travel = { t: 0 };
    this.exitWellAnim = travel;
    gsap.to(travel, {
      t: 1,
      duration: whenMotion(duration),
      delay: whenMotion(delaySec),
      ease,
      onUpdate: () => {
        const t = travel.t;
        const arc = Math.sin(t * Math.PI) * arcHeight;
        this.object.position.set(
          startX + (wellX - startX) * t,
          startY + (targetY - startY) * t + arc,
          startZ + (wellZ - startZ) * t,
        );
      },
      onComplete: () => {
        this.archiving = false;
        done?.();
      },
    });
    gsap.to(this.object.scale, {
      x: endScale,
      y: endScale,
      z: endScale,
      duration: whenMotion(Math.max(0.2, duration - 0.02)),
      delay: whenMotion(delaySec),
      ease,
    });
    gsap.to(this.object.rotation, {
      x: 0,
      y: endYaw,
      z: 0,
      duration: whenMotion(Math.max(0.2, duration - 0.04)),
      delay: whenMotion(delaySec),
      ease,
    });
  }
  returnToDesk(exitX, done) {
    this.printing = true;
    this.archiving = true;
    this.ensureFrameLoop();
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.to(this.object.position, {
      x: exitX,
      y: this.floor + 0.14,
      duration: whenMotion(0.42),
      ease: "power2.in",
      onComplete: () => {
        this.archiving = false;
        done?.();
      },
    });
  }
  enterFromLeft(exitX, startZ, lift = 0.3, delaySec = 0) {
    this.printing = true;
    this.swept = false;
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.rotation);
    this.object.position.set(exitX, this.floor + lift, startZ);
    this.object.scale.setScalar(1);
    this.resetWiggle();
    this.wakeLinks();
    gsap.to(this.object.position, {
      x: this.aim.x + this.avoid.x,
      z: this.aim.z + this.avoid.z,
      y: this.floor,
      duration: whenMotion(0.68),
      delay: whenMotion(delaySec),
      ease: "power3.out",
      onUpdate: () => {
        this.wakeLinks();
      },
      onComplete: () => {
        this.printing = false;
        this.wakeWiggle();
        this.wakeLinks();
      },
    });
  }
  print() {
    this.wakeLinks();
    this.ctx.counterObject.slotModule?.open();
    this.printing = true;
    const start = this.ctx.counter.get().slot;
    this.object.position.set(start.x, this.floor + 0.28, start.z);
    this.object.scale.setScalar(1);
    this.resetWiggle();
    gsap.to(this.object.position, {
      x: this.aim.x,
      z: this.aim.z,
      y: this.floor,
      duration: whenMotion(0.85),
      ease: "power2.out",
      onComplete: () => {
        this.printing = false;
        this.wakeWiggle();
      },
    });
  }
  archive(zone, done) {
    this.wakeLinks();
    this.printing = true;
    this.archiving = true;
    this.ensureFrameLoop();
    const fit = fitScaleInWell(zone, this.width, this.height);
    const { floorY } = this.ctx.counter.get();
    const targetZ = zone.z + wellSeatOffsetZ(zone);
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.killTweensOf(this.object.rotation);
    gsap
      .timeline({
        onComplete: () => {
          this.archiving = false;
          done?.();
        },
      })
      .to(this.object.position, {
        x: zone.x,
        z: targetZ,
        y: floorY + 0.025,
        duration: whenMotion(0.24),
        ease: "power2.out",
      })
      .to(this.object.position, {
        y: floorY - 0.084,
        duration: whenMotion(0.26),
        ease: "power2.inOut",
      });
    gsap.to(this.object.scale, {
      x: fit,
      y: fit,
      z: fit,
      duration: whenMotion(0.45),
      ease: "power2.out",
    });
    gsap.to(this.object.rotation, {
      x: 0,
      y: 0,
      duration: whenMotion(0.32),
      ease: "power2.out",
    });
  }
  burnAway(done) {
    if (this.burningAway) return;
    this.burningAway = true;
    this.printing = true;
    this.wakeLinks();
    this.wakeWiggle();
    const u = this.burnHooks.uniforms;
    u.uBurnActive.value = 2;
    this.material.alphaTest = 0.08;
    u.uBurnTopo.value = 0; // corner radial burn
    u.uBurnOrigin.value.set(0.86, 0.14);
    u.uBurnGlow.value = 2.8;
    const startP = Math.max(0.02, u.uBurnProgress.value);
    const anim = { p: startP };
    let snappedLinks = false;
    this.burnAnim = anim;
    gsap.to(anim, {
      p: 1.05,
      duration: whenMotion(0.95),
      ease: "power1.in",
      onUpdate: () => {
        u.uBurnProgress.value = anim.p;
        if (anim.p >= 0.42 && !snappedLinks) {
          snappedLinks = true;
          this.ctx.rope?.snapNote?.(this.note.id);
        }
        if (anim.p > 0.56 && this.pin.visible) {
          this.pin.visible = false;
        }
      },
      onComplete: () => {
        if (!snappedLinks) {
          snappedLinks = true;
          this.ctx.rope?.snapNote?.(this.note.id);
        }
        done?.();
      },
    });
  }
  dispose() {
    this.disposed = true;
    this.detachFrameLoop();
    if (this.burnAnim) gsap.killTweensOf(this.burnAnim);
    if (this.exitWellAnim) gsap.killTweensOf(this.exitWellAnim);
    if (this.glideAnim) gsap.killTweensOf(this.glideAnim);
    gsap.killTweensOf(this.object.position);
    gsap.killTweensOf(this.object.scale);
    gsap.killTweensOf(this.object.rotation);
    this.wiggle.dispose();
    this.mesh.geometry.dispose();
    this.texture?.dispose();
    this.material.dispose();
    this.ctx.pinBatch.remove(this);
    this.object.removeFromParent();
  }
}
