import { useEffect, useRef } from "react";
import * as CANNON from "cannon-es";
import { Quaternion, Vector3 } from "../../engine/index.js";
import {
  faceCorrection,
  getDieShape,
  readDieFace,
  type DieShape,
} from "../dice/diceShapes.ts";
import { playSound } from "../audio/audioEngine.js";
import type { TheaterDiceRollPayload } from "./theaterDiceRoll.ts";

interface DieMaterialStyle {
  base: [number, number, number];
  edge: string;
  ink: string;
  specStrength: number;
}

const DIE_STYLES: Record<TheaterDiceRollPayload["preset"], DieMaterialStyle> = {
  ivory: {
    base: [238, 227, 203],
    edge: "rgba(92, 76, 52, 0.32)",
    ink: "#261f16",
    specStrength: 0.24,
  },
  brass: {
    base: [204, 162, 86],
    edge: "rgba(74, 52, 18, 0.42)",
    ink: "#231a0d",
    specStrength: 0.42,
  },
  jade: {
    base: [74, 128, 106],
    edge: "rgba(22, 46, 36, 0.42)",
    ink: "#f6ecd2",
    specStrength: 0.28,
  },
  obsidian: {
    base: [60, 62, 58],
    edge: "rgba(218, 186, 118, 0.36)",
    ink: "#e4c47a",
    specStrength: 0.34,
  },
};

const D6_PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-0.42, -0.42],
    [0.42, 0.42],
  ],
  3: [
    [-0.44, -0.44],
    [0, 0],
    [0.44, 0.44],
  ],
  4: [
    [-0.42, -0.42],
    [0.42, -0.42],
    [-0.42, 0.42],
    [0.42, 0.42],
  ],
  5: [
    [-0.42, -0.42],
    [0.42, -0.42],
    [0, 0],
    [-0.42, 0.42],
    [0.42, 0.42],
  ],
  6: [
    [-0.42, -0.46],
    [-0.42, 0],
    [-0.42, 0.46],
    [0.42, -0.46],
    [0.42, 0],
    [0.42, 0.46],
  ],
};

interface SimDie {
  shape: DieShape;
  sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 | "F";
  targetValue: number;
  scale: number;
  body: CANNON.Body;
  correction: Quaternion;
}

interface RecordedRoll {
  dice: Array<{
    shape: DieShape;
    sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 | "F";
    scale: number;
  }>;
  /** frames[frameIdx] = Float32Array(diceCount * 7): px, py, pz, qx, qy, qz, qw */
  frames: Float32Array[];
  duration: number;
  sounds: Array<{ time: number; volume: number; rate: number; pan: number }>;
}

const SIM_DT = 1 / 120;
const SAMPLE_STRIDE = 2;
const SAMPLE_DT = SIM_DT * SAMPLE_STRIDE;
const MAX_SIM_TIME = 3.2;

function resolveTargetFaceValue(
  sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 | "F",
  value: number,
  landedValue: number,
): number {
  if (sides === "F") {
    if (value < 0) return landedValue === 2 ? 2 : 1;
    if (value > 0) return landedValue === 6 ? 6 : 5;
    return landedValue === 4 ? 4 : 3;
  }
  return value;
}

function formatFaceLabel(
  sides: 4 | 6 | 8 | 10 | 12 | 20 | 100 | "F",
  value: number,
): string {
  if (sides === 100) {
    return String((value - 1) * 10).padStart(2, "0");
  }
  if (sides === "F") {
    if (value <= 2) return "−";
    if (value >= 5) return "+";
    return "·";
  }
  if (sides === 10 && value === 10) return "0";
  return String(value);
}

function simulateTheaterDiceRoll(
  payload: TheaterDiceRollPayload,
  arenaW: number,
  arenaH: number,
): RecordedRoll {
  let seed =
    [...payload.id].reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0), 1) >>>
    0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const expanded = payload.result.dice
    .flatMap((d) =>
      d.sides === 100
        ? [
            {
              sides: 100 as const,
              value: Math.floor((d.value % 100) / 10) + 1,
            },
            {
              sides: 10 as const,
              value: d.value % 10 || 10,
            },
          ]
        : [d],
    )
    .slice(0, 12);

  // Arena occupies the clean upper-center band strictly above the result card & dialogue strip
  const halfW = arenaW * 0.36;
  const minZ = -arenaH * 0.4;
  const maxZ = -arenaH * 0.06;
  const centerZ = (minZ + maxZ) * 0.5;
  const halfZ = (maxZ - minZ) * 0.5;

  const world = new CANNON.World({
    gravity: new CANNON.Vec3(0, -11.5, 0),
    allowSleep: true,
  });
  world.defaultContactMaterial.friction = 0.38;
  world.defaultContactMaterial.restitution = 0.34;

  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);

  for (const [x, z, w, h] of [
    [-halfW, centerZ, 0.08, halfZ + 0.2],
    [halfW, centerZ, 0.08, halfZ + 0.2],
    [0, minZ, halfW + 0.2, 0.08],
    [0, maxZ, halfW + 0.2, 0.08],
  ]) {
    world.addBody(
      new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(w, 0.8, h)),
        position: new CANNON.Vec3(x, 0.4, z),
      }),
    );
  }

  const scale = Math.min(0.21, arenaW * 0.076);
  const sounds: Array<{
    time: number;
    volume: number;
    rate: number;
    pan: number;
  }> = [];
  let simTime = 0;

  const simDice: SimDie[] = expanded.map((spec, i) => {
    const shape = getDieShape(spec.sides);
    const hull = new CANNON.ConvexPolyhedron({
      vertices: shape.vertices.map(
        (p) => new CANNON.Vec3(p.x * scale, p.y * scale, p.z * scale),
      ),
      faces: shape.faces.map((f) => f.vertices),
    });
    const body = new CANNON.Body({
      mass: 0.025,
      shape: hull,
      linearDamping: 0.22,
      angularDamping: 0.3,
      sleepSpeedLimit: 0.14,
      sleepTimeLimit: 0.32,
    });

    let lastSound = -1;
    body.addEventListener("collide", (event: { contact?: { getImpactVelocityAlongNormal?: () => number } }) => {
      const impulse = Math.abs(
        event.contact?.getImpactVelocityAlongNormal?.() ?? 0,
      );
      if (impulse > 0.16 && sounds.length < 36 && simTime - lastSound >= 0.03) {
        lastSound = simTime;
        sounds.push({
          time: simTime,
          volume: Math.min(0.75, impulse / 5.2),
          rate: 1.28 + rand() * 0.35,
          pan: Math.max(-0.85, Math.min(0.85, body.position.x / Math.max(0.4, halfW))),
        });
      }
    });

    // Toss from left side across the upper-center arena so dice tumble clearly above characters
    const laneOffset = (i - (expanded.length - 1) * 0.5) * (scale * 1.65);
    body.position.set(
      -halfW * 0.72 + (rand() - 0.5) * 0.14,
      0.46 + i * 0.04,
      Math.max(minZ + 0.18, Math.min(maxZ - 0.18, centerZ + laneOffset)),
    );
    body.velocity.set(
      1.35 + rand() * 1.15,
      0.24 + rand() * 0.55,
      (rand() - 0.5) * 0.95,
    );
    body.angularVelocity.set(
      (rand() - 0.5) * 22,
      (rand() - 0.5) * 22,
      (rand() - 0.5) * 22,
    );
    body.quaternion.setFromEuler(rand() * 6.28, rand() * 6.28, rand() * 6.28);
    world.addBody(body);

    return {
      shape,
      sides: spec.sides,
      targetValue: spec.value,
      scale,
      body,
      correction: new Quaternion(),
    };
  });

  const rawFrames: Float32Array[] = [];
  const totalSteps = Math.ceil(MAX_SIM_TIME / SIM_DT);
  let settledSteps = 0;

  for (let step = 0; step < totalSteps; step += 1) {
    world.step(SIM_DT);
    simTime += SIM_DT;

    if (step % SAMPLE_STRIDE === 0) {
      const buf = new Float32Array(simDice.length * 7);
      for (let i = 0; i < simDice.length; i += 1) {
        const b = simDice[i].body;
        const off = i * 7;
        buf[off] = b.position.x;
        buf[off + 1] = b.position.y;
        buf[off + 2] = b.position.z;
        buf[off + 3] = b.quaternion.x;
        buf[off + 4] = b.quaternion.y;
        buf[off + 5] = b.quaternion.z;
        buf[off + 6] = b.quaternion.w;
      }
      rawFrames.push(buf);
    }

    const allQuiet = simDice.every(({ body }) => {
      if (body.sleepState === CANNON.Body.SLEEPING) return true;
      return (
        body.velocity.lengthSquared() < 0.004 &&
        body.angularVelocity.lengthSquared() < 0.02 &&
        body.position.y < scale * 1.65
      );
    });
    if (allQuiet) {
      settledSteps += 1;
      if (settledSteps >= 24 && step > 65) break;
    } else {
      settledSteps = 0;
    }
  }

  // Apply exact faceCorrection so every physical die lands face-up on its exact target value
  const qRest = new Quaternion();
  const qTmp = new Quaternion();
  for (let i = 0; i < simDice.length; i += 1) {
    const d = simDice[i];
    const last = rawFrames[rawFrames.length - 1];
    const off = i * 7;
    qRest.set(last[off + 3], last[off + 4], last[off + 5], last[off + 6]);
    const landed = readDieFace(d.shape, qRest);
    const targetFace = resolveTargetFaceValue(
      d.sides,
      d.targetValue,
      landed.value,
    );
    d.correction = faceCorrection(d.shape, qRest, targetFace);
  }

  // Bake corrected quaternions into frames
  const frames = rawFrames.map((src) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < simDice.length; i += 1) {
      const off = i * 7;
      out[off] = src[off];
      out[off + 1] = src[off + 1];
      out[off + 2] = src[off + 2];
      qTmp
        .set(src[off + 3], src[off + 4], src[off + 5], src[off + 6])
        .multiply(simDice[i].correction)
        .normalize();
      out[off + 3] = qTmp.x;
      out[off + 4] = qTmp.y;
      out[off + 5] = qTmp.z;
      out[off + 6] = qTmp.w;
    }
    return out;
  });

  return {
    dice: simDice.map((d) => ({
      shape: d.shape,
      sides: d.sides,
      scale: d.scale,
    })),
    frames,
    duration: Math.max(0.6, (frames.length - 1) * SAMPLE_DT),
    sounds,
  };
}

function shadeColor(
  base: [number, number, number],
  diffuse: number,
  spec: number,
): string {
  const ambient = 0.42;
  const lum = ambient + diffuse * 0.68;
  const r = Math.min(255, Math.round(base[0] * lum + spec * 255));
  const g = Math.min(255, Math.round(base[1] * lum + spec * 248));
  const b = Math.min(255, Math.round(base[2] * lum + spec * 234));
  return `rgb(${r},${g},${b})`;
}

export function TheaterDiceOverlay3D({
  payload,
  width,
  height,
  lightAzimuthDeg = -32,
  muted = false,
  onSettled,
}: {
  payload: TheaterDiceRollPayload | null;
  width: number;
  height: number;
  lightAzimuthDeg?: number;
  muted?: boolean;
  onSettled?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const lightAzRef = useRef(lightAzimuthDeg);
  lightAzRef.current = lightAzimuthDeg;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cssW = Math.max(200, Math.round(width));
    const cssH = Math.max(140, Math.round(height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    if (!payload) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const aspect = cssW / cssH;
    const camHeight = 3.6;
    const fovRad = (32 * Math.PI) / 180;
    const worldH = 2 * camHeight * Math.tan(fovRad * 0.5);
    const worldW = worldH * aspect;
    const focalPx = cssH / (2 * Math.tan(fovRad * 0.5));

    const recorded = simulateTheaterDiceRoll(payload, worldW, worldH);
    const style = DIE_STYLES[payload.preset] ?? DIE_STYLES.ivory;

    const project = (wx: number, wy: number, wz: number) => {
      const dz = Math.max(0.35, camHeight - wy);
      const k = focalPx / dz;
      return {
        x: cssW * 0.5 + wx * k,
        y: cssH * 0.5 + wz * k,
        k,
      };
    };

    const q0 = new Quaternion();
    const q1 = new Quaternion();
    const qCur = new Quaternion();
    const vTmp = new Vector3();
    const nWorld = new Vector3();
    const viewDir = new Vector3(0, 1, 0);

    const drawFrame = (framePos: number) => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const azRad = (lightAzRef.current * Math.PI) / 180;
      const lightDir = new Vector3(
        Math.sin(azRad) * 0.55,
        0.78,
        -Math.cos(azRad) * 0.55,
      ).normalize();
      const halfVec = lightDir.clone().add(viewDir).normalize();

      const maxIdx = recorded.frames.length - 1;
      const clamped = Math.max(0, Math.min(maxIdx, framePos));
      const i0 = Math.floor(clamped);
      const i1 = Math.min(maxIdx, i0 + 1);
      const alpha = clamped - i0;
      const f0 = recorded.frames[i0];
      const f1 = recorded.frames[i1];

      // Build current die states and sort back-to-front by height (lower y drawn first)
      const active = recorded.dice.map((die, idx) => {
        const off = idx * 7;
        const px = f0[off] + (f1[off] - f0[off]) * alpha;
        const py = f0[off + 1] + (f1[off + 1] - f0[off + 1]) * alpha;
        const pz = f0[off + 2] + (f1[off + 2] - f0[off + 2]) * alpha;
        q0.set(f0[off + 3], f0[off + 4], f0[off + 5], f0[off + 6]);
        q1.set(f1[off + 3], f1[off + 4], f1[off + 5], f1[off + 6]);
        qCur.slerpQuaternions(q0, q1, alpha);
        return {
          die,
          px,
          py,
          pz,
          quat: qCur.clone(),
        };
      });

      active.sort((a, b) => a.py - b.py);

      // Pass 1: Soft directional cast shadows onto the characters / props / felt beneath!
      for (const item of active) {
        const shadowOffsetX = -lightDir.x * (item.py + item.die.scale * 0.45) * 0.72;
        const shadowOffsetZ = -lightDir.z * (item.py + item.die.scale * 0.45) * 0.72;
        const pCenter = project(
          item.px + shadowOffsetX,
          0,
          item.pz + shadowOffsetZ,
        );
        const rad =
          item.die.scale *
          pCenter.k *
          (1.16 + Math.min(0.45, item.py * 0.45));
        const shadowAlpha = Math.max(0.18, 0.56 - item.py * 0.42);
        const grad = ctx.createRadialGradient(
          pCenter.x,
          pCenter.y,
          rad * 0.18,
          pCenter.x,
          pCenter.y,
          rad * 1.15,
        );
        grad.addColorStop(0, `rgba(6, 10, 8, ${shadowAlpha.toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(6, 10, 8, ${(shadowAlpha * 0.48).toFixed(3)})`);
        grad.addColorStop(1, "rgba(6, 10, 8, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(
          pCenter.x,
          pCenter.y,
          rad * 1.15,
          rad * 1.02,
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }

      // Pass 2: Shaded 3D convex polyhedra with affine-projected face numerals & pips
      for (const item of active) {
        const { die, px, py, pz, quat } = item;
        const sc = die.scale;
        const worldVerts = die.shape.vertices.map((v) => {
          vTmp.copy(v).multiplyScalar(sc).applyQuaternion(quat);
          return new Vector3(vTmp.x + px, vTmp.y + py, vTmp.z + pz);
        });
        const projVerts = worldVerts.map((v) => project(v.x, v.y, v.z));

        for (const face of die.shape.faces) {
          nWorld.copy(face.normal).applyQuaternion(quat).normalize();
          const cLocal = face.center.clone().multiplyScalar(sc).applyQuaternion(quat);
          const cx = cLocal.x + px;
          const cy = cLocal.y + py;
          const cz = cLocal.z + pz;
          // Perspective view vector from face center to overhead camera (0, camHeight, 0)
          const vx = -cx;
          const vy = camHeight - cy;
          const vz = -cz;
          const vLen = Math.hypot(vx, vy, vz) || 1;
          const facing =
            (nWorld.x * vx + nWorld.y * vy + nWorld.z * vz) / vLen;
          if (facing <= 0.02) continue;

          const diffuse = Math.max(0, nWorld.dot(lightDir));
          const spec =
            Math.pow(Math.max(0, nWorld.dot(halfVec)), 18) * style.specStrength;

          ctx.beginPath();
          face.vertices.forEach((vi, k) => {
            const p = projVerts[vi];
            if (k === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.closePath();
          ctx.fillStyle = shadeColor(style.base, diffuse, spec);
          ctx.fill();
          ctx.strokeStyle = style.edge;
          ctx.lineWidth = 1.1;
          ctx.lineJoin = "round";
          ctx.stroke();

          // Project face local basis (right, up) to draw perspective-correct numerals or pips
          if (facing > 0.18) {
            const upWorld = face.up.clone().applyQuaternion(quat).normalize();
            const rightWorld = upWorld.clone().cross(nWorld).normalize();
            const halfExtent = face.size * sc * 0.72;
            const pC = project(cx, cy, cz);
            const pR = project(
              cx + rightWorld.x * halfExtent,
              cy + rightWorld.y * halfExtent,
              cz + rightWorld.z * halfExtent,
            );
            const pU = project(
              cx + upWorld.x * halfExtent,
              cy + upWorld.y * halfExtent,
              cz + upWorld.z * halfExtent,
            );

            const ux = pR.x - pC.x;
            const uy = pR.y - pC.y;
            const vx2 = -(pU.x - pC.x);
            const vy2 = -(pU.y - pC.y);

            ctx.save();
            ctx.transform(ux, uy, vx2, vy2, pC.x, pC.y);
            ctx.globalAlpha = Math.min(1, (facing - 0.12) * 2.2);
            ctx.fillStyle = style.ink;

            if (die.sides === 6) {
              const pips = D6_PIPS[face.value] ?? [];
              for (const [pxDot, pyDot] of pips) {
                ctx.beginPath();
                ctx.arc(pxDot, pyDot, 0.145, 0, Math.PI * 2);
                ctx.fill();
              }
            } else {
              const label = formatFaceLabel(die.sides, face.value);
              const fontSize = label.length >= 2 ? 0.72 : 0.86;
              ctx.font = `700 ${fontSize}px Georgia, "Noto Serif SC", serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillText(label, 0, 0.04);
              if (
                (die.sides === 10 || die.sides === 12 || die.sides === 20) &&
                (label === "6" || label === "9")
              ) {
                ctx.fillRect(-0.18, 0.44, 0.36, 0.07);
              }
            }
            ctx.restore();
          }
        }
      }

      ctx.restore();
    };

    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      drawFrame(recorded.frames.length - 1);
      onSettledRef.current?.();
      return;
    }

    let rafId = 0;
    let soundCursor = 0;
    let settledFired = false;
    const startTs = performance.now();

    const tick = (now: number) => {
      const elapsed = (now - startTs) / 1000;
      while (
        soundCursor < recorded.sounds.length &&
        recorded.sounds[soundCursor].time <= elapsed
      ) {
        const ev = recorded.sounds[soundCursor++];
        if (!mutedRef.current) {
          playSound("polaroid.dock", {
            volume: ev.volume,
            rate: ev.rate,
            pan: ev.pan,
          });
        }
      }

      if (elapsed >= recorded.duration) {
        drawFrame(recorded.frames.length - 1);
        if (!settledFired) {
          settledFired = true;
          onSettledRef.current?.();
        }
        return;
      }

      drawFrame(elapsed / SAMPLE_DT);
      rafId = window.requestAnimationFrame(tick);
    };

    drawFrame(0);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [payload, width, height]);

  if (!payload) return null;

  return (
    <canvas
      ref={canvasRef}
      className="vt-dice-3d-overlay"
      aria-hidden="true"
    />
  );
}
