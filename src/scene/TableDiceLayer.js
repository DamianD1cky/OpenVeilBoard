import * as CANNON from "cannon-es";
import {
  CanvasTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "../engine/index.js";
import { buildDieGeometry } from "../features/dice/proceduralGeometry.ts";
import {
  faceCorrection,
  getDieShape,
  readDieFace,
} from "../features/dice/diceShapes.ts";
import { gsap, whenMotion } from "../shared/motion.js";
import { panForClientX, playSound } from "../features/audio/audioEngine.js";

const materialPresets = {
  ivory: { color: "#eee3cb", ink: "#322a1f", metalness: 0.04, roughness: 0.35 },
  obsidian: {
    color: "#22231f",
    ink: "#d2ae66",
    metalness: 0.25,
    roughness: 0.22,
  },
  brass: { color: "#af8742", ink: "#282418", metalness: 0.78, roughness: 0.3 },
  jade: { color: "#365c4d", ink: "#f0e1b9", metalness: 0.08, roughness: 0.26 },
};

const UP = new Vector3(0, 1, 0);
const IDENTITY_QUAT = new Quaternion();
const SIM_DT = 1 / 120;
const SAMPLE_STRIDE = 2;
const SAMPLE_DT = SIM_DT * SAMPLE_STRIDE; // 60Hz recorded trajectory, interpolated smoothly at any display Hz
const MAX_SIM_TIME = 5.5;
const STRIDE_FLOATS = 8; // px, py, pz, qx, qy, qz, qw, speed
export const SCROLL_DICE_SURFACE_OFFSET = 0.003;

export function resolveDiceRollSurface({
  counterState = null,
  mapProjectionState = null,
  mapPlaneBounds = null,
  mapMounted = true,
} = {}) {
  const layout = counterState?.layout ?? null;
  if (!layout) return null;
  const counterFloorY = Number.isFinite(counterState.floorY)
    ? counterState.floorY
    : -(layout.indentDepth ?? 0.059) + 0.0016;
  const useScroll = Boolean(
    mapMounted &&
      mapProjectionState?.active &&
      !mapProjectionState?.peek &&
      mapPlaneBounds &&
      Number.isFinite(mapPlaneBounds.floorY) &&
      Number.isFinite(mapPlaneBounds.width) &&
      Number.isFinite(mapPlaneBounds.height) &&
      mapPlaneBounds.width > 0.1 &&
      mapPlaneBounds.height > 0.1,
  );
  if (useScroll) {
    return {
      layer: "scroll",
      floorY: mapPlaneBounds.floorY + SCROLL_DICE_SURFACE_OFFSET,
      width: mapPlaneBounds.width,
      height: mapPlaneBounds.height,
      centerX: Number.isFinite(mapPlaneBounds.centerX) ? mapPlaneBounds.centerX : 0,
      centerZ: Number.isFinite(mapPlaneBounds.centerZ) ? mapPlaneBounds.centerZ : 0,
      zone: null,
      rimLift: 0.02,
      pulseCards: false,
    };
  }
  return {
    layer: "tabletop",
    floorY: counterFloorY,
    width: layout.indentWidth,
    height: layout.indentHeight,
    centerX: 0,
    centerZ: 0,
    zone: counterState.zone ?? null,
    rimLift: layout.indentDepth ?? 0.059,
    pulseCards: true,
  };
}

function resolveTargetFaceValue(die, landedValue) {
  if (die.result.sides === "F") {
    if (die.result.value < 0) return landedValue === 2 ? 2 : 1;
    if (die.result.value > 0) return landedValue === 6 ? 6 : 5;
    return landedValue === 4 ? 4 : 3;
  }
  return die.result.value;
}

function releaseDie(d) {
  gsap.killTweensOf(d.group.position);
  gsap.killTweensOf(d.group.scale);
  gsap.killTweensOf(d.group.quaternion);
  if (d.tweenObj) gsap.killTweensOf(d.tweenObj);
  d.geometry.body.dispose();
  d.geometry.marks.dispose();
  d.bodyMaterial.dispose();
  d.marksMaterial.dispose();
  d.group.removeFromParent();
}

export class TableDiceLayer {
  constructor(ctx, field, onSettled) {
    this.ctx = ctx;
    this.field = field;
    this.onSettled = onSettled;
    this.object = new Group();
    this.dice = [];
    this.exiting = new Set();
    this.state = "idle"; // "idle" | "rolling" | "settled" | "docked"
    this.currentPreset = "ivory";
    this.throwToken = 0;
    this.launchTimer = null;
    this.swept = false;
    this.surfaceLayer = "tabletop";
    this.activeSurface = null;
    this.dockBounds = null;
    this.dockHovered = false;
    this.disposed = false;
    this.off = ctx.app.onFrame((_, dt) => this.frame(dt), -0.3);
    this.offCounter = ctx.counter.subscribe(() => {
      if (this.state === "docked" && !this.swept && this.dice.length) {
        this.layoutDocked(true);
      }
    });
    this.stats = { stepping: false, bodies: 0, state: "idle" };
    this.playback = null;
    this._q0 = new Quaternion();
    this._q1 = new Quaternion();
    this._tmpQuat = new Quaternion();
    this._tmpVec = new Vector3();
  }

  setState(next) {
    this.state = next;
    this.stats.state = next;
    this.ctx.onDiceState?.(next);
    this.ctx.app.invalidate();
  }

  resolveTargetSurface() {
    const surface = resolveDiceRollSurface({
      counterState: this.ctx.counter.get(),
      mapProjectionState: this.ctx.getMapProjectionState?.() ?? null,
      mapPlaneBounds: this.ctx.mapProjection?.getPlaneBounds?.() ?? null,
      mapMounted: this.ctx.mapProjection?.mounted !== false,
    });
    if (surface && this.ctx.scene?.shouldHideWell?.()) {
      return { ...surface, zone: null, pulseCards: false };
    }
    return surface;
  }

  resolveSurfaceForLayer(layer = this.surfaceLayer) {
    const counterState = this.ctx.counter.get();
    const mapPlaneBounds = this.ctx.mapProjection?.getPlaneBounds?.() ?? null;
    if (layer === "scroll") {
      return (
        resolveDiceRollSurface({
          counterState,
          mapProjectionState: { active: true, peek: false },
          mapPlaneBounds,
          mapMounted: true,
        }) ?? this.activeSurface
      );
    }
    return resolveDiceRollSurface({
      counterState,
      mapProjectionState: { active: false, peek: false },
      mapPlaneBounds: null,
      mapMounted: false,
    });
  }

  createWorld(surface) {
    const { floorY, width, height, centerX, centerZ, zone } = surface;
    const world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -9.81, 0),
      allowSleep: true,
    });
    world.defaultContactMaterial.friction = 0.36;
    world.defaultContactMaterial.restitution = 0.35;
    const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    ground.position.y = floorY;
    world.addBody(ground);
    const halfWidth = Math.max(0.18, width / 2 - 0.03),
      halfHeight = Math.max(0.18, height / 2 - 0.03);
    for (const [x, z, w, h] of [
      [centerX - halfWidth, centerZ, 0.06, halfHeight],
      [centerX + halfWidth, centerZ, 0.06, halfHeight],
      [centerX, centerZ - halfHeight, halfWidth, 0.06],
      [centerX, centerZ + halfHeight, halfWidth, 0.06],
    ]) {
      world.addBody(
        new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(new CANNON.Vec3(w, 0.6, h)),
          position: new CANNON.Vec3(x, floorY + 0.4, z),
        }),
      );
    }
    if (zone) {
      world.addBody(
        new CANNON.Body({
          mass: 0,
          shape: new CANNON.Box(
            new CANNON.Vec3(zone.width / 2 + 0.02, 0.5, zone.height / 2 + 0.02),
          ),
          position: new CANNON.Vec3(zone.x, floorY + 0.25, zone.z),
        }),
      );
    }
    world.addBody(
      new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(halfWidth, 0.03, halfHeight)),
        position: new CANNON.Vec3(centerX, floorY + 1.2, centerZ),
      }),
    );
    return { world, halfWidth, halfHeight };
  }

  createDieBody(shape, scale, surface, random, onImpact = null) {
    const hull = new CANNON.ConvexPolyhedron({
      vertices: shape.vertices.map(
        (p) => new CANNON.Vec3(p.x * scale, p.y * scale, p.z * scale),
      ),
      faces: shape.faces.map((f) => f.vertices),
    });
    const body = new CANNON.Body({
      mass: 0.025,
      shape: hull,
      linearDamping: 0.2,
      angularDamping: 0.28,
      sleepSpeedLimit: 0.11,
      sleepTimeLimit: 0.4,
    });
    body.addEventListener("collide", (event) => {
      const impulse = Math.abs(
        event.contact?.getImpactVelocityAlongNormal?.() ?? 0,
      );
      if (impulse > 0.15) {
        const sound = {
          volume: Math.min(0.8, impulse / 5),
          rate: 1.3 + random() * 0.35,
          pan: panForClientX(
            ((body.position.x - surface.centerX) / Math.max(surface.width, 0.1) + 0.5) *
              this.ctx.app.size.width,
          ),
        };
        if (onImpact) {
          onImpact(sound);
        } else {
          playSound("polaroid.dock", sound);
        }
      }
    });
    return body;
  }

  /**
   * Run the cannon-es roll synchronously offscreen, record 60Hz keyframes &
   * impact sounds, then bake each die's exact polyhedral symmetry remap
   * (`q_render = q_body * faceCorrection`) into every frame so the die lands
   * naturally on its predetermined target value with zero post-settle spin.
   */
  simulateRoll(world, dice, random, soundEvents, simTimeRef) {
    const n = dice.length;
    const frames = [];
    const recordFrame = () => {
      const buf = new Float32Array(n * STRIDE_FLOATS);
      for (let i = 0; i < n; i++) {
        const b = dice[i].body;
        const off = i * STRIDE_FLOATS;
        buf[off] = b.position.x;
        buf[off + 1] = b.position.y;
        buf[off + 2] = b.position.z;
        buf[off + 3] = b.quaternion.x;
        buf[off + 4] = b.quaternion.y;
        buf[off + 5] = b.quaternion.z;
        buf[off + 6] = b.quaternion.w;
        buf[off + 7] = b.velocity.length();
      }
      frames.push(buf);
    };

    const isCocked = (die) => {
      const b = die.body;
      const q = new Quaternion(
        b.quaternion.x,
        b.quaternion.y,
        b.quaternion.z,
        b.quaternion.w,
      ).normalize();
      const landed = readDieFace(die.shape, q);
      const worldUp = landed.readNormal.clone().applyQuaternion(q);
      return worldUp.dot(UP) < 0.985;
    };

    recordFrame();
    let step = 0;
    let simTime = 0;
    let nudges = 0;
    let maxTime = MAX_SIM_TIME;

    while (simTime < maxTime) {
      world.step(SIM_DT);
      step++;
      simTime = step * SIM_DT;
      simTimeRef.value = simTime;
      if (step % SAMPLE_STRIDE === 0) {
        recordFrame();
      }
      if (
        simTime > 0.6 &&
        dice.every((d) => !d.body || d.body.sleepState === CANNON.Body.SLEEPING)
      ) {
        const cocked = dice.filter((d) => d.body && isCocked(d));
        if (cocked.length > 0 && nudges < 2) {
          nudges++;
          maxTime = Math.min(MAX_SIM_TIME + 2.4, simTime + 1.8);
          for (const d of cocked) {
            d.body.wakeUp();
            d.body.velocity.set(
              (random() - 0.5) * 0.55,
              0.24 + random() * 0.12,
              (random() - 0.5) * 0.55,
            );
            d.body.angularVelocity.set(
              (random() - 0.5) * 6,
              (random() - 0.5) * 6,
              (random() - 0.5) * 6,
            );
          }
          continue;
        }
        break;
      }
    }

    if (step % SAMPLE_STRIDE !== 0) {
      recordFrame();
    }

    const numFrames = frames.length;
    const lastBuf = frames[numFrames - 1];
    const qBody = new Quaternion();
    const qRender = new Quaternion();
    const qLevel = new Quaternion();
    const qLevelStep = new Quaternion();
    const startVisualQuats = [];

    // Bake exact symmetry remap & any tiny residual floor-leveling into recorded keyframes
    for (let i = 0; i < n; i++) {
      const die = dice[i];
      const off = i * STRIDE_FLOATS;
      const finalBodyQuat = new Quaternion(
        lastBuf[off + 3],
        lastBuf[off + 4],
        lastBuf[off + 5],
        lastBuf[off + 6],
      ).normalize();
      const landed = readDieFace(die.shape, finalBodyQuat);
      const targetVal = resolveTargetFaceValue(die, landed.value);
      const corr = faceCorrection(die.shape, finalBodyQuat, targetVal);

      // Pure tilt leveling (zero yaw twist) if sleep stopped slightly off-level
      const targetFace =
        die.shape.faces.find((f) => f.value === targetVal) ??
        die.shape.faces[0];
      const finalVisualQuat = finalBodyQuat.clone().multiply(corr).normalize();
      const actualUp = targetFace.readNormal
        .clone()
        .applyQuaternion(finalVisualQuat)
        .normalize();
      const needsLevel = actualUp.dot(UP) < 0.9999;
      if (needsLevel) {
        qLevel.setFromUnitVectors(actualUp, UP);
      }

      const levelWindow = Math.min(8, Math.max(1, numFrames - 1));
      const levelStart = numFrames - 1 - levelWindow;

      for (let f = 0; f < numFrames; f++) {
        const buf = frames[f];
        qBody.set(buf[off + 3], buf[off + 4], buf[off + 5], buf[off + 6]);
        qRender.copy(qBody).multiply(corr).normalize();
        if (needsLevel && f > levelStart) {
          const blend = (f - levelStart) / levelWindow;
          const eased = blend * blend * (3 - 2 * blend);
          qLevelStep.slerpQuaternions(IDENTITY_QUAT, qLevel, eased);
          qRender.premultiply(qLevelStep).normalize();
        }
        buf[off + 3] = qRender.x;
        buf[off + 4] = qRender.y;
        buf[off + 5] = qRender.z;
        buf[off + 6] = qRender.w;
      }

      startVisualQuats.push(
        new Quaternion(
          frames[0][off + 3],
          frames[0][off + 4],
          frames[0][off + 5],
          frames[0][off + 6],
        ),
      );
      die.body = null;
    }

    soundEvents.sort((a, b) => a.time - b.time);

    return {
      frames,
      duration: Math.max(SAMPLE_DT, (numFrames - 1) * SAMPLE_DT),
      soundEvents,
      soundCursor: 0,
      startVisualQuats,
    };
  }

  applyPlaybackSample(playback, sampleFloat, pulseCards = false) {
    const { frames } = playback;
    const maxIdx = frames.length - 1;
    const clamped = Math.max(0, Math.min(maxIdx, sampleFloat));
    const i0 = Math.floor(clamped);
    const i1 = Math.min(maxIdx, i0 + 1);
    const alpha = clamped - i0;
    const f0 = frames[i0];
    const f1 = frames[i1];
    const q0 = this._q0;
    const q1 = this._q1;
    const shouldPulseCards = pulseCards && (this.activeSurface?.pulseCards ?? true);

    for (let i = 0; i < this.dice.length; i++) {
      const die = this.dice[i];
      const off = i * STRIDE_FLOATS;
      const px = f0[off] + (f1[off] - f0[off]) * alpha;
      const py = f0[off + 1] + (f1[off + 1] - f0[off + 1]) * alpha;
      const pz = f0[off + 2] + (f1[off + 2] - f0[off + 2]) * alpha;
      die.group.position.set(px, py, pz);
      q0.set(f0[off + 3], f0[off + 4], f0[off + 5], f0[off + 6]);
      if (i0 === i1 || alpha <= 1e-4) {
        die.group.quaternion.copy(q0);
      } else {
        q1.set(f1[off + 3], f1[off + 4], f1[off + 5], f1[off + 6]);
        die.group.quaternion.slerpQuaternions(q0, q1, alpha);
      }
      if (shouldPulseCards) {
        const speed = f0[off + 7] + (f1[off + 7] - f0[off + 7]) * alpha;
        if (speed > 0.9) {
          for (const card of this.field.cards.values()) {
            if (
              Math.hypot(
                card.object.position.x - px,
                card.object.position.z - pz,
              ) < 0.35
            ) {
              card.pulse();
            }
          }
        }
      }
    }
  }

  finishPlayback(playback) {
    this.applyPlaybackSample(playback, playback.frames.length - 1, false);
    this.settled = true;
    this.stats.stepping = false;
    this.playback = null;
    this.world = null;
    for (const die of this.dice) {
      die.restY = die.group.position.y;
      die.settledPos.copy(die.group.position);
      die.readQuaternion.copy(die.group.quaternion);
    }
    this.setState("settled");
    this.resultTimer = setTimeout(() => this.onSettled(this.roll), 60);
  }

  createDieEntry(result, config, scale, floorY, random) {
    const shape = getDieShape(result.sides);
    const geometry = buildDieGeometry(result.sides);
    const group = new Group();
    group.scale.setScalar(scale);
    const bodyMaterial = new MeshStandardMaterial(config);
    const marksTexture = geometry.recessed ? null : atlas(config.ink);
    const marksMaterial = new MeshStandardMaterial({
      color: geometry.recessed ? config.ink : "#ffffff",
      map: marksTexture,
      transparent: !geometry.recessed,
      roughness: 0.8,
      depthWrite: false,
    });
    const solid = new Mesh(geometry.body, bodyMaterial),
      marks = new Mesh(geometry.marks, marksMaterial);
    solid.castShadow = true;
    solid.receiveShadow = true;
    group.add(solid, marks);
    this.object.add(group);
    return {
      body: null,
      group,
      shape,
      result,
      geometry,
      bodyMaterial,
      marksMaterial,
      marksTexture,
      baseScale: scale,
      restY: floorY + scale * 0.8,
      randomYaw: random() * 6.28,
      readQuaternion: new Quaternion(),
      settledPos: new Vector3(),
      dockPos: new Vector3(),
      dockScale: scale * 0.76,
    };
  }

  throw(roll, preset = "ivory", { fromCorner = false } = {}) {
    if (!roll.result || roll.id === this.lastId) return;
    clearTimeout(this.launchTimer);
    clearTimeout(this.resultTimer);
    const token = ++this.throwToken;
    this.lastId = roll.id;
    this.roll = roll;
    const prevState = this.state;
    const prevPreset = this.currentPreset;
    const wasSwept = this.swept;
    this.swept = false;
    this.dockBounds = null;
    this.dockHovered = false;

    const surface = this.resolveTargetSurface();
    if (!surface) return;
    const { floorY, width, height, centerX, centerZ } = surface;
    const prevLayer = this.surfaceLayer;
    const prevSurface = this.activeSurface;
    const sameLayer = prevLayer === surface.layer;

    let seed =
      [...roll.id].reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0), 1) >>>
      0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const results = roll.result.dice
      .flatMap((d) =>
        d.sides === 100
          ? [
              { ...d, sides: 100, value: Math.floor((d.value % 100) / 10) + 1 },
              { ...d, sides: 10, value: d.value % 10 || 10 },
            ]
          : d.sides === 3
            ? [{ ...d, sides: 6, value: Math.max(1, Math.min(3, d.value)) }]
            : [d],
      )
      .filter((d) => [4, 6, 8, 10, 12, 20, 100, "F"].includes(d.sides))
      .slice(0, 40);

    if (!results.length) {
      if (this.dice.length) this.sweepOut(false);
      this.settled = true;
      this.setState("idle");
      this.onSettled(roll);
      return;
    }

    const scale = Math.min(0.245, width * 0.104);
    const config = materialPresets[preset] ?? materialPresets.ivory;

    // Match existing on-table dice of the same material & sides for tactile in-place reuse
    const canReuse =
      this.dice.length > 0 && !wasSwept && prevPreset === preset && sameLayer;
    const pool = canReuse ? [...this.dice] : [];
    const matched = [];
    const unmatchedNew = [];
    for (const result of results) {
      const idx = pool.findIndex((d) => d.result.sides === result.sides);
      if (idx >= 0) {
        const [reused] = pool.splice(idx, 1);
        matched.push({ die: reused, result });
      } else {
        unmatchedNew.push(result);
      }
    }
    const unmatchedOld = canReuse ? pool : this.dice;
    this.currentPreset = preset;

    // Case A: Reuse existing dice in-place via a tactile scoop-up & launch!
    if (matched.length > 0) {
      if (unmatchedOld.length) {
        this.sweepBatchOut(unmatchedOld, false, prevSurface);
      }
      this.surfaceLayer = surface.layer;
      this.activeSurface = surface;
      this.world = null;
      this.playback = null;
      this.settled = false;
      this.stats.stepping = false;
      this.setState("rolling");

      const halfWidth = Math.max(0.18, width / 2 - 0.03);
      const halfHeight = Math.max(0.18, height / 2 - 0.03);
      const fromDocked = fromCorner || prevState === "docked";

      let anchorX, anchorZ;
      if (fromDocked) {
        anchorX = centerX - halfWidth * 0.62;
        anchorZ = centerZ + halfHeight * 0.52;
      } else {
        let sumX = 0,
          sumZ = 0;
        for (const { die } of matched) {
          sumX += die.group.position.x;
          sumZ += die.group.position.z;
        }
        anchorX = Math.max(
          centerX - halfWidth * 0.65,
          Math.min(centerX + halfWidth * 0.65, sumX / matched.length),
        );
        anchorZ = Math.max(
          centerZ - halfHeight * 0.58,
          Math.min(centerZ + halfHeight * 0.58, sumZ / matched.length),
        );
      }

      const scoopDur = whenMotion(0.18);
      playSound("polaroid.dock", {
        volume: 0.24,
        rate: 1.5,
        pan: fromDocked ? -0.45 : 0,
      });

      // Compute scoop targets deterministically first so we can pre-simulate
      // the full physics roll right away and hand off seamlessly into the
      // symmetry-remapped start pose with zero visual pop.
      const cols = Math.max(2, Math.ceil(Math.sqrt(matched.length)));
      const scoopPlans = matched.map(({ die, result }, i) => {
        gsap.killTweensOf(die.group.position);
        gsap.killTweensOf(die.group.scale);
        gsap.killTweensOf(die.group.quaternion);
        if (die.tweenObj) gsap.killTweensOf(die.tweenObj);

        const startPos = die.group.position.clone();
        const startScale = die.group.scale.x;
        const startQuat = die.group.quaternion.clone();
        const spinAxis = new Vector3(
          random() - 0.5,
          0.35 + random() * 0.5,
          random() - 0.5,
        ).normalize();
        const spinAngle = 1.6 + random() * 1.4;
        const endBodyQuat = new Quaternion()
          .setFromAxisAngle(spinAxis, spinAngle)
          .multiply(startQuat)
          .normalize();

        const col = i % cols;
        const row = Math.floor(i / cols);
        const spacing = scale * 1.85;
        const tx = Math.max(
          centerX - halfWidth * 0.76,
          Math.min(
            centerX + halfWidth * 0.76,
            anchorX + (col - (cols - 1) / 2) * spacing,
          ),
        );
        const tz = Math.max(
          centerZ - halfHeight * 0.68,
          Math.min(
            centerZ + halfHeight * 0.68,
            anchorZ + (row - Math.floor((matched.length - 1) / cols) / 2) * spacing,
          ),
        );
        const ty = floorY + 0.34 + i * 0.018;

        die.result = result;
        die.baseScale = scale;
        die.randomYaw = random() * 6.28;

        return {
          die,
          startPos,
          startScale,
          startQuat,
          tx,
          ty,
          tz,
          endBodyQuat,
        };
      });

      // Build and run offline physics simulation from exact post-scoop poses
      const {
        world,
        halfWidth: hw,
        halfHeight: hh,
      } = this.createWorld(surface);
      const soundEvents = [];
      const simTimeRef = { value: 0 };
      const allDice = [];
      const newDice = [];

      scoopPlans.forEach(({ die, tx, ty, tz, endBodyQuat }) => {
        let lastSound = -1;
        const body = this.createDieBody(die.shape, scale, surface, random, (s) => {
          if (soundEvents.length < 48 && simTimeRef.value - lastSound >= 0.025) {
            lastSound = simTimeRef.value;
            soundEvents.push({ time: simTimeRef.value, ...s });
          }
        });
        body.position.set(tx, ty, tz);
        body.quaternion.set(
          endBodyQuat.x,
          endBodyQuat.y,
          endBodyQuat.z,
          endBodyQuat.w,
        );
        if (fromDocked) {
          body.velocity.set(
            1.45 + random() * 1.15,
            0.42 + random() * 0.5,
            -1.15 - random() * 0.85,
          );
        } else {
          // Toss briskly toward the opposite side of center so dice tumble cleanly
          const relAnchorX = anchorX - centerX;
          const relAnchorZ = anchorZ - centerZ;
          const dirX =
            relAnchorX > 0.15
              ? -(0.9 + random() * 1.1)
              : relAnchorX < -0.15
                ? 0.9 + random() * 1.1
                : (random() - 0.5) * 2.1;
          const dirZ =
            relAnchorZ > 0.15
              ? -(0.75 + random() * 0.95)
              : relAnchorZ < -0.15
                ? 0.75 + random() * 0.95
                : (random() - 0.5) * 1.8;
          body.velocity.set(dirX, 0.55 + random() * 0.55, dirZ);
        }
        body.angularVelocity.set(
          (random() - 0.5) * 22,
          (random() - 0.5) * 22,
          (random() - 0.5) * 22,
        );
        world.addBody(body);
        die.body = body;
        allDice.push(die);
      });

      unmatchedNew.forEach((result, idx) => {
        const die = this.createDieEntry(result, config, scale, floorY, random);
        if (scoopDur > 0.005) die.group.visible = false;
        let lastSound = -1;
        const body = this.createDieBody(die.shape, scale, surface, random, (s) => {
          if (soundEvents.length < 48 && simTimeRef.value - lastSound >= 0.025) {
            lastSound = simTimeRef.value;
            soundEvents.push({ time: simTimeRef.value, ...s });
          }
        });
        body.position.set(
          centerX - hw * 0.72 + random() * 0.14,
          floorY + 0.42 + idx * 0.015,
          centerZ + (fromDocked ? hh * 0.45 : (random() - 0.5) * hh * 0.65) +
            (random() - 0.5) * 0.12,
        );
        body.velocity.set(
          1.25 + random() * 1.2,
          0.3 + random() * 0.6,
          fromDocked ? -0.95 - random() * 0.7 : (random() - 0.5) * 1.2,
        );
        body.angularVelocity.set(
          random() * 20 - 10,
          random() * 20 - 10,
          random() * 20 - 10,
        );
        body.quaternion.setFromEuler(random() * 6, random() * 6, random() * 6);
        world.addBody(body);
        die.body = body;
        allDice.push(die);
        newDice.push(die);
      });

      const playback = this.simulateRoll(
        world,
        allDice,
        random,
        soundEvents,
        simTimeRef,
      );
      this.dice = allDice;
      this.stats.bodies = this.dice.length;

      let launched = false;
      const startPlayback = () => {
        if (launched || this.disposed || token !== this.throwToken) return;
        launched = true;
        for (const d of newDice) d.group.visible = true;
        for (const d of allDice) d.group.scale.setScalar(scale);
        if (whenMotion(1) <= 0.005) {
          this.finishPlayback(playback);
          return;
        }
        this.playback = playback;
        this.elapsed = 0;
        this.settled = false;
        this.stats.stepping = this.dice.length > 0;
        this.applyPlaybackSample(playback, 0, false);
      };

      if (scoopDur <= 0.005) {
        startPlayback();
        return;
      }

      // Scoop animation smoothly tumbles each reused die directly into its
      // exact symmetry-remapped frame-0 pose (`playback.startVisualQuats[i]`)
      scoopPlans.forEach(({ die, startPos, startScale, startQuat, tx, ty, tz }, i) => {
        const targetQuat = playback.startVisualQuats[i];
        const travel = { t: 0 };
        die.tweenObj = travel;
        gsap.to(travel, {
          t: 1,
          duration: scoopDur,
          ease: "power2.in",
          onUpdate: () => {
            const t = travel.t;
            die.group.position.set(
              startPos.x + (tx - startPos.x) * t,
              startPos.y + (ty - startPos.y) * t,
              startPos.z + (tz - startPos.z) * t,
            );
            die.group.scale.setScalar(startScale + (scale - startScale) * t);
            die.group.quaternion.slerpQuaternions(startQuat, targetQuat, t);
          },
          onComplete: () => {
            if (i === scoopPlans.length - 1) startPlayback();
          },
        });
      });
      return;
    }

    // Case B: Empty table, switched material, or completely different dice set
    const hadOld = this.dice.length > 0;
    if (hadOld) {
      this.sweepOut(!sameLayer);
    }
    this.surfaceLayer = surface.layer;
    this.activeSurface = surface;

    const launchFresh = () => {
      if (this.disposed || token !== this.throwToken) return;
      const {
        world,
        halfWidth,
        halfHeight,
      } = this.createWorld(surface);
      const soundEvents = [];
      const simTimeRef = { value: 0 };
      this.world = null;
      this.playback = null;
      this.dice = [];
      for (const [i, result] of results.entries()) {
        const die = this.createDieEntry(result, config, scale, floorY, random);
        let lastSound = -1;
        const body = this.createDieBody(die.shape, scale, surface, random, (s) => {
          if (soundEvents.length < 48 && simTimeRef.value - lastSound >= 0.025) {
            lastSound = simTimeRef.value;
            soundEvents.push({ time: simTimeRef.value, ...s });
          }
        });
        if (fromCorner) {
          body.position.set(
            centerX - halfWidth * 0.72 + (i % 4) * 0.06 + random() * 0.05,
            floorY + 0.3 + i * 0.015,
            centerZ + halfHeight * 0.62 - Math.floor(i / 4) * 0.07 + (random() - 0.5) * 0.06,
          );
          body.velocity.set(
            1.35 + random() * 1.15,
            0.38 + random() * 0.55,
            -1.05 - random() * 0.85,
          );
        } else {
          body.position.set(
            centerX - halfWidth * 0.7 + random() * 0.15,
            floorY + 0.45 + i * 0.008,
            centerZ + (random() - 0.5) * halfHeight * 0.8,
          );
          body.velocity.set(
            1.1 + random() * 1.3,
            0.2 + random(),
            (random() - 0.5) * 1.3,
          );
        }
        body.angularVelocity.set(
          random() * 20 - 10,
          random() * 20 - 10,
          random() * 20 - 10,
        );
        body.quaternion.setFromEuler(random() * 6, random() * 6, random() * 6);
        world.addBody(body);
        die.body = body;
        this.dice.push(die);
      }

      const playback = this.simulateRoll(
        world,
        this.dice,
        random,
        soundEvents,
        simTimeRef,
      );
      this.stats.bodies = this.dice.length;
      if (whenMotion(1) <= 0.005) {
        this.finishPlayback(playback);
        return;
      }
      this.playback = playback;
      this.elapsed = 0;
      this.settled = false;
      this.stats.stepping = this.dice.length > 0;
      this.applyPlaybackSample(playback, 0, false);
      this.setState("rolling");
    };

    if (hadOld && sameLayer && whenMotion(0.22) > 0.01) {
      this.setState("rolling");
      this.launchTimer = setTimeout(launchFresh, Math.round(whenMotion(0.22) * 1000));
    } else {
      launchFresh();
    }
  }

  frame(dt) {
    const playback = this.playback;
    if (!playback || this.settled || !this.dice.length) return;
    this.elapsed += Math.min(dt, 0.05);

    while (
      playback.soundCursor < playback.soundEvents.length &&
      playback.soundEvents[playback.soundCursor].time <= this.elapsed
    ) {
      const ev = playback.soundEvents[playback.soundCursor++];
      playSound("polaroid.dock", {
        volume: ev.volume,
        rate: ev.rate,
        pan: ev.pan,
      });
    }

    if (this.elapsed >= playback.duration) {
      this.finishPlayback(playback);
      return;
    }

    this.applyPlaybackSample(playback, this.elapsed / SAMPLE_DT, true);
  }

  /**
   * Compute 3D world-space bounds of the active dice cluster for macro close-up snapshot camera.
   */
  getWorldBounds() {
    if (!this.dice.length) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity,
      sumY = 0,
      maxScale = 0;
    for (const die of this.dice) {
      const p = die.group.position;
      const s = Math.max(die.group.scale.x, die.baseScale || 0.15);
      const r = s * 1.12;
      minX = Math.min(minX, p.x - r);
      maxX = Math.max(maxX, p.x + r);
      minZ = Math.min(minZ, p.z - r);
      maxZ = Math.max(maxZ, p.z + r);
      sumY += p.y;
      maxScale = Math.max(maxScale, s);
    }
    if (!Number.isFinite(minX)) return null;
    return {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX: (minX + maxX) * 0.5,
      centerY: sumY / this.dice.length,
      centerZ: (minZ + maxZ) * 0.5,
      spanX: Math.max(0.08, maxX - minX),
      spanZ: Math.max(0.08, maxZ - minZ),
      maxScale,
      count: this.dice.length,
    };
  }

  /**
   * Project active tabletop dice into canvas pixel bounds for Polaroid snapshot framing.
   */
  getScreenBounds(camera, canvasW, canvasH) {
    if (!this.dice.length || !camera || !canvasW || !canvasH) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    const corner = new Vector3();
    for (const die of this.dice) {
      const p = die.group.position;
      const r = Math.max(die.group.scale.x, die.baseScale) * 1.35;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          corner.set(p.x + sx * r, p.y, p.z + sz * r).project(camera);
          const px = ((corner.x + 1) * canvasW) / 2;
          const py = ((1 - corner.y) * canvasH) / 2;
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
      }
    }
    if (!Number.isFinite(minX) || minX >= maxX || minY >= maxY) return null;
    return { minX, maxX, minY, maxY, count: this.dice.length };
  }

  /**
   * Push settled tabletop dice smoothly into a neat row in the bottom-left
   * corner of the recessed tray, preserving readable top faces.
   */
  tidyToCorner() {
    if (this.state !== "settled" || !this.dice.length || this.swept) return;
    clearTimeout(this.resultTimer);
    this.setState("docked");
    this.layoutDocked(false);
  }

  layoutDocked(immediate = false) {
    const surface = this.resolveSurfaceForLayer(this.surfaceLayer);
    if (!surface || !this.dice.length) return;
    this.activeSurface = surface;
    const { floorY, width, height, centerX, centerZ } = surface;
    const sorted = [...this.dice].sort(
      (a, b) => a.group.position.x - b.group.position.x,
    );
    this.dice = sorted;
    const baseScale = sorted[0].baseScale;
    const dockScale = Math.min(baseScale * 0.72, width * 0.056, 0.155);
    const stepX = dockScale * 2.25;
    const stepZ = dockScale * 2.25;
    const maxCols = Math.max(
      4,
      Math.min(12, Math.floor((width * 0.62) / stepX)),
    );
    const leftEdge = centerX - width / 2 + dockScale * 1.45 + 0.045;
    const bottomEdge = centerZ + height / 2 - dockScale * 1.45 - 0.045;
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    this.dockHovered = false;

    sorted.forEach((die, i) => {
      const col = i % maxCols;
      const row = Math.floor(i / maxCols);
      const tx = leftEdge + col * stepX;
      const tz = bottomEdge - row * stepZ;
      minX = Math.min(minX, tx - dockScale * 1.25);
      maxX = Math.max(maxX, tx + dockScale * 1.25);
      minZ = Math.min(minZ, tz - dockScale * 1.25);
      maxZ = Math.max(maxZ, tz + dockScale * 1.25);
      const heightRatio = dockScale / Math.max(die.baseScale, 0.001);
      const ty = floorY + Math.max(0.015, (die.restY - floorY) * heightRatio);
      die.dockPos.set(tx, ty, tz);
      die.dockScale = dockScale;

      gsap.killTweensOf(die.group.position);
      gsap.killTweensOf(die.group.scale);
      if (die.tweenObj) gsap.killTweensOf(die.tweenObj);

      const faceVal =
        die.result.sides === "F"
          ? die.result.value < 0
            ? 1
            : die.result.value > 0
              ? 5
              : 3
          : die.result.value;
      const face =
        die.shape.faces.find((f) => f.value === faceVal) ?? die.shape.faces[0];
      const dockQuat = new Quaternion().setFromUnitVectors(face.readNormal, UP);
      dockQuat.premultiply(
        new Quaternion().setFromAxisAngle(UP, ((i % 3) - 1) * 0.08),
      );
      die.readQuaternion.copy(dockQuat);

      if (immediate) {
        die.group.position.set(tx, ty, tz);
        die.group.scale.setScalar(dockScale);
        die.group.quaternion.copy(dockQuat);
        return;
      }

      const startPos = die.group.position.clone();
      const startScale = die.group.scale.x;
      const startQuat = die.group.quaternion.clone();
      const travel = { t: 0 };
      die.tweenObj = travel;
      const delay = whenMotion(Math.min(0.28, i * 0.022));
      const dur = whenMotion(0.46);
      gsap.to(travel, {
        t: 1,
        duration: dur,
        delay,
        ease: "power2.out",
        onStart: () => {
          if (i < 6) {
            playSound("polaroid.dock", {
              volume: 0.16,
              rate: 1.55 + (i % 4) * 0.08,
              pan: -0.45,
            });
          }
        },
        onUpdate: () => {
          const t = travel.t;
          const lift = Math.sin(t * Math.PI) * 0.022;
          die.group.position.set(
            startPos.x + (tx - startPos.x) * t,
            startPos.y + (ty - startPos.y) * t + lift,
            startPos.z + (tz - startPos.z) * t,
          );
          die.group.scale.setScalar(startScale + (dockScale - startScale) * t);
          die.group.quaternion.slerpQuaternions(startQuat, dockQuat, t);
        },
      });
    });
    this.dockBounds =
      minX <= maxX && minZ <= maxZ ? { minX, maxX, minZ, maxZ } : null;
  }

  containsDocked(point) {
    if (
      !point ||
      this.state !== "docked" ||
      this.swept ||
      !this.dice.length ||
      !this.dockBounds
    ) {
      return false;
    }
    const pad = 0.055;
    return (
      point.x >= this.dockBounds.minX - pad &&
      point.x <= this.dockBounds.maxX + pad &&
      point.z >= this.dockBounds.minZ - pad &&
      point.z <= this.dockBounds.maxZ + pad
    );
  }

  setDockedHover(on) {
    const next = Boolean(on) && this.state === "docked" && !this.swept;
    if (this.dockHovered === next) return;
    this.dockHovered = next;
    if (!this.dice.length || this.state !== "docked" || this.swept) return;
    this.dice.forEach((die, i) => {
      gsap.to(die.group.position, {
        y: die.dockPos.y + (next ? 0.022 : 0),
        duration: whenMotion(next ? 0.22 : 0.26),
        delay: whenMotion(Math.min(0.08, i * 0.012)),
        ease: "power2.out",
        overwrite: "auto",
      });
    });
  }

  getLastRollInfo() {
    if (!this.roll || !this.dice.length) return null;
    return {
      notation: this.roll.notation,
      label: this.roll.label || "",
      count: this.dice.length,
    };
  }

  /**
   * Sweep dice temporarily off the left rim while viewing a note/archive route,
   * then glide them back on return.
   */
  setSwept(swept) {
    if (this.swept === swept) return;
    this.swept = swept;
    if (!this.dice.length || this.state === "rolling") return;
    const surface = this.resolveSurfaceForLayer(this.surfaceLayer);
    if (!surface) return;
    const { floorY, width, centerX, rimLift } = surface;
    const exitX = centerX - width * 0.5 - 0.45;
    this.dice.forEach((die, i) => {
      gsap.killTweensOf(die.group.position);
      if (die.tweenObj) gsap.killTweensOf(die.tweenObj);
      const target =
        this.state === "docked" ? die.dockPos : die.settledPos;
      gsap.to(die.group.position, {
        x: swept ? exitX : target.x,
        y: swept ? floorY + rimLift + die.group.scale.x * 1.2 : target.y,
        z: target.z,
        duration: whenMotion(swept ? 0.36 : 0.44),
        delay: whenMotion(i * 0.015),
        ease: swept ? "power3.in" : "power3.out",
        onUpdate: () => this.ctx.app.invalidate(),
      });
    });
  }

  /**
   * Gather dice into the top CounterSlot shutter (retained for compatibility).
   */
  collectIntoSlot(onArrived) {
    clearTimeout(this.launchTimer);
    clearTimeout(this.resultTimer);
    this.throwToken++;
    if (!this.dice.length) {
      onArrived?.();
      return;
    }
    const { slot, floorY } = this.ctx.counter.get();
    if (!slot || this.surfaceLayer === "scroll") {
      this.sweepOut(false);
      onArrived?.();
      return;
    }
    this.ctx.counterObject.slotModule?.open();
    const batch = this.dice;
    this.dice = [];
    this.world = null;
    this.playback = null;
    this.settled = true;
    this.stats.stepping = false;
    this.stats.bodies = 0;
    this.dockBounds = null;
    this.dockHovered = false;
    this.setState("idle");

    let fired = false;
    const triggerArrival = () => {
      if (fired) return;
      fired = true;
      onArrived?.();
    };

    batch.forEach((d, i) => {
      this.exiting.add(d);
      gsap.killTweensOf(d.group.position);
      gsap.killTweensOf(d.group.scale);
      if (d.tweenObj) gsap.killTweensOf(d.tweenObj);
      const startPos = d.group.position.clone();
      const startScale = d.group.scale.x;
      const targetX = slot.x + ((i % 5) - 2) * 0.035;
      const targetZ = slot.z;
      const travel = { t: 0 };
      d.tweenObj = travel;
      gsap.to(travel, {
        t: 1,
        duration: whenMotion(0.34),
        delay: whenMotion(Math.min(0.12, i * 0.014)),
        ease: "power2.in",
        onUpdate: () => {
          const t = travel.t;
          const arc = Math.sin(t * Math.PI) * 0.06;
          d.group.position.set(
            startPos.x + (targetX - startPos.x) * t,
            startPos.y + (floorY - 0.015 - startPos.y) * t + arc,
            startPos.z + (targetZ - startPos.z) * t,
          );
          d.group.scale.setScalar(startScale * (1 - t * 0.65));
        },
        onComplete: () => {
          this.exiting.delete(d);
          releaseDie(d);
          if (i === batch.length - 1) triggerArrival();
        },
      });
    });
    setTimeout(triggerArrival, 460);
  }

  /**
   * Sweep a specific batch of dice smoothly off the left rim.
   */
  sweepBatchOut(dice, immediate = false, surface = null) {
    if (!dice?.length) return;
    const resolved = surface ?? this.activeSurface ?? this.resolveSurfaceForLayer(this.surfaceLayer);
    const floorY = resolved?.floorY ?? 0;
    const exitX = resolved ? resolved.centerX - resolved.width * 0.5 - 0.5 : -2.5;
    const rimY = resolved ? floorY + resolved.rimLift : floorY + 0.02;

    const sorted = [...dice].sort(
      (a, b) => a.group.position.x - b.group.position.x,
    );
    sorted.forEach((d, i) => {
      if (immediate || !d.group.visible) {
        releaseDie(d);
        return;
      }
      this.exiting.add(d);
      gsap.killTweensOf(d.group.position);
      gsap.killTweensOf(d.group.scale);
      if (d.tweenObj) gsap.killTweensOf(d.tweenObj);

      const startPos = d.group.position.clone();
      const startQuat = d.group.quaternion.clone();
      const targetY = rimY + d.group.scale.x * 1.15;
      const targetZ = startPos.z + (i % 2 === 0 ? -0.05 : 0.05);
      const dx = exitX - startPos.x;
      const dz = targetZ - startPos.z;
      const dist = Math.hypot(dx, dz);
      const rollAxis = new Vector3(dz, 0, -dx).normalize();
      if (rollAxis.lengthSq() < 0.001) rollAxis.set(0, 0, 1);
      const totalAngle = dist / Math.max(d.group.scale.x * 0.7, 0.04);
      const spin = new Quaternion();
      const travel = { t: 0 };
      d.tweenObj = travel;

      gsap.to(travel, {
        t: 1,
        duration: whenMotion(0.32),
        delay: whenMotion(Math.min(0.14, i * 0.015)),
        ease: "power3.in",
        onUpdate: () => {
          const t = travel.t;
          const liftCurve = Math.min(1, t * 2.4);
          d.group.position.set(
            startPos.x + dx * t,
            startPos.y + (targetY - startPos.y) * liftCurve,
            startPos.z + dz * t,
          );
          spin.setFromAxisAngle(rollAxis, totalAngle * t);
          d.group.quaternion.copy(startQuat).premultiply(spin);
        },
        onComplete: () => {
          this.exiting.delete(d);
          releaseDie(d);
        },
      });
    });
  }

  /**
   * Sweep all active dice smoothly over the left rim with physical roll rotation.
   */
  sweepOut(immediate = false) {
    clearTimeout(this.launchTimer);
    clearTimeout(this.resultTimer);
    this.settled = true;
    this.stats.stepping = false;
    const dice = this.dice;
    const batchSurface = this.activeSurface;
    this.dice = [];
    this.world = null;
    this.playback = null;
    this.stats.bodies = 0;
    this.dockBounds = null;
    this.dockHovered = false;
    this.setState("idle");
    this.sweepBatchOut(dice, immediate, batchSurface);
  }

  clearLayer(layer, immediate = false) {
    if (this.surfaceLayer !== layer) return;
    if (!this.dice.length && this.state === "idle") return;
    this.clear(immediate);
    this.surfaceLayer = "tabletop";
    this.activeSurface = null;
  }

  clear(immediate = false) {
    this.throwToken++;
    if (immediate) {
      this.sweepOut(true);
      for (const d of this.exiting) releaseDie(d);
      this.exiting.clear();
    } else {
      this.sweepOut(false);
    }
  }

  dispose() {
    this.disposed = true;
    this.throwToken++;
    clearTimeout(this.launchTimer);
    clearTimeout(this.resultTimer);
    this.off();
    this.offCounter?.();
    this.clear(true);
    this.object.removeFromParent();
  }
}

const atlasCache = new Map();
function atlas(color) {
  if (atlasCache.has(color)) return atlasCache.get(color);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 74px Georgia, serif";
  for (let i = 0; i < 35; i++)
    ctx.fillText(
      i <= 20
        ? String(i)
        : i < 31
          ? String((i - 21) * 10).padStart(2, "0")
          : ["?", "−", "·", "+"][i - 31],
      ((i % 8) + 0.5) * 128,
      (Math.floor(i / 8) + 0.5) * 128,
    );
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  atlasCache.set(color, texture);
  return texture;
}
