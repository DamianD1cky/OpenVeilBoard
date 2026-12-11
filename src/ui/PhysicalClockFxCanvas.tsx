import { useEffect, useRef } from "react";
import type {
  PhysicalClockPhase,
  PhysicalClockPresetId,
} from "../scene/physicalClockFx";

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  width: number;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  phase: number;
  hot: boolean;
}

interface VoidMote {
  x: number;
  y: number;
  radius: number;
  speed: number;
  driftPhase: number;
  hue: number;
  alpha: number;
}

interface VoidRing {
  radius: number;
  maxRadius: number;
  alpha: number;
  speed: number;
  lineWidth: number;
}

interface QuakeDebris {
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  rot: number;
  vrot: number;
  alpha: number;
  kind: "dust" | "pebble";
}

interface QuakeDustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  life: number;
  maxLife: number;
}

interface LightningBolt {
  segments: Array<[number, number, number, number, number]>;
  life: number;
  maxLife: number;
}

interface CrackBranch {
  points: Array<[number, number]>;
  depth: number;
  threshold: number;
  width: number;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function buildQuakeCracks(): CrackBranch[] {
  const rand = seededRandom(20261212);
  const roots: Array<{ x: number; y: number; angle: number; threshold: number }> = [
    { x: 0.0, y: 0.14, angle: 0.32, threshold: 0.12 },
    { x: 1.0, y: 0.18, angle: Math.PI - 0.36, threshold: 0.16 },
    { x: 0.0, y: 0.84, angle: -0.35, threshold: 0.24 },
    { x: 1.0, y: 0.8, angle: Math.PI + 0.32, threshold: 0.28 },
    { x: 0.22, y: 0.0, angle: Math.PI * 0.45, threshold: 0.38 },
    { x: 0.78, y: 0.0, angle: Math.PI * 0.56, threshold: 0.44 },
    { x: 0.32, y: 1.0, angle: -Math.PI * 0.46, threshold: 0.56 },
    { x: 0.72, y: 1.0, angle: -Math.PI * 0.54, threshold: 0.62 },
    { x: 0.0, y: 0.5, angle: 0.08, threshold: 0.72 },
    { x: 1.0, y: 0.52, angle: Math.PI - 0.06, threshold: 0.78 },
  ];

  const branches: CrackBranch[] = [];

  const grow = (
    startX: number,
    startY: number,
    angle: number,
    steps: number,
    stepLen: number,
    depth: number,
    threshold: number,
    width: number,
  ) => {
    const pts: Array<[number, number]> = [[startX, startY]];
    let curX = startX;
    let curY = startY;
    let curAngle = angle;
    for (let idx = 0; idx < steps; idx += 1) {
      curAngle += (rand() - 0.5) * 0.58;
      const len = stepLen * (0.72 + rand() * 0.56);
      curX += Math.cos(curAngle) * len;
      curY += Math.sin(curAngle) * len;
      pts.push([curX, curY]);
      if (depth < 2 && idx >= 1 && idx < steps - 1 && rand() < 0.42) {
        const forkDir = rand() < 0.5 ? -1 : 1;
        grow(
          curX,
          curY,
          curAngle + forkDir * (0.45 + rand() * 0.45),
          Math.max(2, steps - idx - 1),
          stepLen * 0.74,
          depth + 1,
          Math.min(0.95, threshold + 0.14 + depth * 0.08),
          width * 0.62,
        );
      }
    }
    branches.push({ points: pts, depth, threshold, width });
  };

  for (const root of roots) {
    grow(root.x, root.y, root.angle, 7, 0.044, 0, root.threshold, 2.3);
  }
  return branches;
}

const QUAKE_CRACKS = buildQuakeCracks();

function createLightningBolt(width: number, height: number): LightningBolt {
  const segments: Array<[number, number, number, number, number]> = [];
  const fromLeft = Math.random() < 0.5;
  let x = fromLeft
    ? width * (0.06 + Math.random() * 0.28)
    : width * (0.66 + Math.random() * 0.28);
  let y = 0;
  const targetY = height * (0.42 + Math.random() * 0.36);
  const steps = 9 + Math.floor(Math.random() * 5);
  const dy = targetY / steps;

  for (let idx = 0; idx < steps; idx += 1) {
    const nx = x + (Math.random() - 0.5) * (width * 0.065) + (fromLeft ? 10 : -10);
    const ny = y + dy * (0.85 + Math.random() * 0.3);
    segments.push([x, y, nx, ny, 2.4 - (idx / steps) * 1.1]);
    if (idx > 1 && idx < steps - 1 && Math.random() < 0.45) {
      let bx = nx;
      let by = ny;
      const dir = Math.random() < 0.5 ? -1 : 1;
      for (let sub = 0; sub < 3; sub += 1) {
        const bnx = bx + dir * (16 + Math.random() * 34);
        const bny = by + 18 + Math.random() * 28;
        segments.push([bx, by, bnx, bny, 1.1 - sub * 0.25]);
        bx = bnx;
        by = bny;
      }
    }
    x = nx;
    y = ny;
  }

  return { segments, life: 0.26, maxLife: 0.26 };
}

export function PhysicalClockFxCanvas({
  presetId,
  level,
  phase,
  impulseNonce,
}: {
  presetId: PhysicalClockPresetId;
  level: number;
  phase: PhysicalClockPhase;
  impulseNonce: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    presetId,
    level,
    phase,
    impulseNonce,
    appliedImpulseNonce: impulseNonce,
  });

  stateRef.current.presetId = presetId;
  stateRef.current.level = level;
  stateRef.current.phase = phase;
  stateRef.current.impulseNonce = impulseNonce;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 1;
    let height = 1;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    window.addEventListener("resize", resize);

    const rain: RainDrop[] = [];
    const sparks: SparkParticle[] = [];
    const voidMotes: VoidMote[] = [];
    const voidRings: VoidRing[] = [];
    const debris: QuakeDebris[] = [];
    const bolts: LightningBolt[] = [];
    const quakeDustPuffs: QuakeDustPuff[] = [];

    let activePreset: PhysicalClockPresetId = stateRef.current.presetId;
    let smoothedLevel = stateRef.current.level;
    let impulseEnergy = 0;
    let stormBoltTimer = 1.4;
    let voidRingTimer = 0.6;
    let quakeTremorTimer = 1.8;
    let timeSec = 0;
    let lastTs = performance.now();
    let rafId = 0;

    const resetPools = () => {
      rain.length = 0;
      sparks.length = 0;
      voidMotes.length = 0;
      voidRings.length = 0;
      debris.length = 0;
      bolts.length = 0;
      quakeDustPuffs.length = 0;
    };

    const spawnDustPuff = (burst = false): QuakeDustPuff => {
      const edgeRoll = Math.random();
      let originX = Math.random() * width;
      let originY = Math.random() * height * 0.14;
      let driftX = (Math.random() - 0.5) * 34;
      let driftY = 18 + Math.random() * 28;
      if (edgeRoll > 0.52 && edgeRoll <= 0.76) {
        originX = Math.random() * width * 0.12;
        originY = Math.random() * height;
        driftX = 20 + Math.random() * 28;
        driftY = 8 + Math.random() * 18;
      } else if (edgeRoll > 0.76) {
        originX = width * (0.88 + Math.random() * 0.12);
        originY = Math.random() * height;
        driftX = -(20 + Math.random() * 28);
        driftY = 8 + Math.random() * 18;
      }
      const maxLife = 1.2 + Math.random() * 1.4;
      return {
        x: originX,
        y: originY,
        vx: driftX,
        vy: driftY,
        radius: 24 + Math.random() * 28,
        maxRadius: (burst ? 135 : 100) + Math.random() * 85,
        alpha: (burst ? 0.24 : 0.15) + Math.random() * 0.12,
        life: maxLife,
        maxLife,
      };
    };

    const spawnSpark = (burst = false): SparkParticle => {
      const fromCorner = Math.random() < 0.55;
      const x = fromCorner
        ? Math.random() < 0.5
          ? Math.random() * width * 0.34
          : width * (0.66 + Math.random() * 0.34)
        : Math.random() * width;
      const maxLife = 1.6 + Math.random() * 2.4;
      return {
        x,
        y: height + Math.random() * 24 - (burst ? Math.random() * height * 0.16 : 0),
        vx: (Math.random() - 0.5) * (burst ? 48 : 22),
        vy: -(52 + Math.random() * (burst ? 130 : 92)),
        size: 1.5 + Math.random() * 3.1,
        life: maxLife,
        maxLife,
        phase: Math.random() * Math.PI * 2,
        hot: Math.random() < 0.42,
      };
    };

    const spawnDebris = (burst = false): QuakeDebris => {
      const isPebble = Math.random() < 0.28;
      return {
        x: Math.random() * width,
        y: -8 - Math.random() * (burst ? height * 0.14 : 40),
        vy: isPebble
          ? 160 + Math.random() * 220
          : 75 + Math.random() * 125,
        vx: (Math.random() - 0.5) * (burst ? 42 : 16),
        size: isPebble ? 2.2 + Math.random() * 2.8 : 1.4 + Math.random() * 2.2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        alpha: isPebble ? 0.5 + Math.random() * 0.35 : 0.26 + Math.random() * 0.3,
        kind: isPebble ? "pebble" : "dust",
      };
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      timeSec += dt;

      const current = stateRef.current;
      if (current.presetId !== activePreset) {
        activePreset = current.presetId;
        resetPools();
        stormBoltTimer = 0.8;
        voidRingTimer = 0.25;
        quakeTremorTimer = 0.9;
      }

      if (current.impulseNonce !== current.appliedImpulseNonce) {
        current.appliedImpulseNonce = current.impulseNonce;
        impulseEnergy = 1;
        if (activePreset === "storm") {
          bolts.push(createLightningBolt(width, height));
        } else if (activePreset === "ember") {
          for (let i = 0; i < 18; i += 1) sparks.push(spawnSpark(true));
        } else if (activePreset === "void") {
          voidRings.push({
            radius: Math.min(width, height) * 0.08,
            maxRadius: Math.hypot(width, height) * 0.62,
            alpha: 0.62,
            speed: Math.min(width, height) * 0.42,
            lineWidth: 2.2,
          });
        } else if (activePreset === "quake") {
          for (let i = 0; i < 24; i += 1) debris.push(spawnDebris(true));
          for (let puffIdx = 0; puffIdx < 6; puffIdx += 1) {
            quakeDustPuffs.push(spawnDustPuff(true));
          }
        }
      }

      const targetLevel =
        current.phase === "panicking"
          ? Math.max(1, current.level)
          : current.phase === "calming"
            ? current.level * 0.55
            : current.level;
      smoothedLevel += (targetLevel - smoothedLevel) * (1 - Math.exp(-5 * dt));
      impulseEnergy *= Math.exp(-2.6 * dt);
      if (impulseEnergy < 0.005) impulseEnergy = 0;

      ctx.clearRect(0, 0, width, height);

      const intensity = Math.max(0, Math.min(1.25, smoothedLevel));
      if (intensity > 0.01 || impulseEnergy > 0.01) {
        if (activePreset === "storm") {
          const targetCount = Math.round(34 + intensity * 125 + impulseEnergy * 45);
          while (rain.length < targetCount) {
            rain.push({
              x: Math.random() * (width + height * 0.45) - height * 0.2,
              y: Math.random() * height,
              len: 20 + Math.random() * (30 + intensity * 26),
              speed: 560 + Math.random() * (460 + intensity * 420),
              alpha: 0.14 + Math.random() * (0.22 + intensity * 0.24),
              width: 0.8 + Math.random() * 0.85,
            });
          }
          if (rain.length > targetCount) rain.length = targetCount;

          const windSlope = 0.34 + intensity * 0.12;
          ctx.save();
          ctx.lineCap = "round";
          for (const drop of rain) {
            drop.x += drop.speed * windSlope * dt;
            drop.y += drop.speed * dt;
            if (drop.y - drop.len > height || drop.x - drop.len > width + 80) {
              drop.x = Math.random() * (width + height * 0.45) - height * 0.32;
              drop.y = -20 - Math.random() * 140;
            }
            const tailX = drop.x - drop.len * windSlope;
            const tailY = drop.y - drop.len;
            ctx.strokeStyle = `rgba(196, 224, 255, ${drop.alpha.toFixed(3)})`;
            ctx.lineWidth = drop.width;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(drop.x, drop.y);
            ctx.stroke();
          }

          stormBoltTimer -= dt;
          if (stormBoltTimer <= 0 && intensity >= 0.32) {
            bolts.push(createLightningBolt(width, height));
            stormBoltTimer =
              current.phase === "panicking"
                ? 0.9 + Math.random() * 1.4
                : Math.max(1.4, 4.6 - intensity * 2.6) + Math.random() * 1.8;
          }

          for (let i = bolts.length - 1; i >= 0; i -= 1) {
            const bolt = bolts[i];
            bolt.life -= dt;
            if (bolt.life <= 0) {
              bolts.splice(i, 1);
              continue;
            }
            const alpha = Math.pow(bolt.life / bolt.maxLife, 0.7);
            ctx.fillStyle = `rgba(205, 230, 255, ${(alpha * 0.18).toFixed(3)})`;
            ctx.fillRect(0, 0, width, height);

            ctx.shadowColor = "rgba(140, 200, 255, 0.95)";
            ctx.shadowBlur = 16;
            for (const [x1, y1, x2, y2, lw] of bolt.segments) {
              ctx.strokeStyle = `rgba(235, 246, 255, ${(alpha * 0.92).toFixed(3)})`;
              ctx.lineWidth = lw;
              ctx.beginPath();
              ctx.moveTo(x1, y1);
              ctx.lineTo(x2, y2);
              ctx.stroke();
            }
            ctx.shadowBlur = 0;
          }
          ctx.restore();
        } else if (activePreset === "ember") {
          const glowStrength =
            (0.18 + intensity * 0.36 + impulseEnergy * 0.18) *
            (0.86 + Math.sin(timeSec * 6.8) * 0.08 + Math.sin(timeSec * 13.4) * 0.06);
          const hearth = ctx.createLinearGradient(0, height, 0, height * 0.42);
          hearth.addColorStop(0, `rgba(255, 92, 22, ${glowStrength.toFixed(3)})`);
          hearth.addColorStop(0.45, `rgba(218, 62, 16, ${(glowStrength * 0.38).toFixed(3)})`);
          hearth.addColorStop(1, "rgba(218, 62, 16, 0)");
          ctx.fillStyle = hearth;
          ctx.fillRect(0, height * 0.4, width, height * 0.6);

          const targetSparks = Math.round(24 + intensity * 92 + impulseEnergy * 28);
          while (sparks.length < targetSparks) {
            const seeded = spawnSpark(false);
            seeded.y = height * (0.2 + Math.random() * 0.85);
            sparks.push(seeded);
          }

          ctx.save();
          for (let i = sparks.length - 1; i >= 0; i -= 1) {
            const p = sparks[i];
            p.life -= dt;
            const curl = Math.sin(timeSec * 3.4 + p.phase) * (28 + intensity * 38);
            p.x += (p.vx + curl) * dt;
            p.y += p.vy * (0.75 + intensity * 0.45) * dt;
            if (p.life <= 0 || p.y < -20) {
              if (sparks.length <= targetSparks) {
                sparks[i] = spawnSpark(false);
              } else {
                sparks.splice(i, 1);
              }
              continue;
            }
            const ratio = p.life / p.maxLife;
            const flicker = 0.65 + 0.35 * Math.sin(timeSec * 16 + p.phase);
            const alpha = Math.min(1, ratio * 1.4) * flicker * (0.45 + intensity * 0.5);

            ctx.strokeStyle = `rgba(255, 118, 34, ${(alpha * 0.55).toFixed(3)})`;
            ctx.lineWidth = p.size * 0.75;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - (p.vx + curl) * 0.045, p.y - p.vy * 0.045);
            ctx.stroke();

            ctx.fillStyle = p.hot
              ? `rgba(255, 232, 168, ${alpha.toFixed(3)})`
              : `rgba(255, 134, 48, ${alpha.toFixed(3)})`;
            ctx.shadowColor = "rgba(255, 102, 24, 0.85)";
            ctx.shadowBlur = p.hot ? 10 : 6;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.shadowBlur = 0;
          ctx.restore();
        } else if (activePreset === "void") {
          const cx = width * 0.5;
          const cy = height * 0.5;
          voidRingTimer -= dt;
          const ringInterval =
            current.phase === "panicking"
              ? 0.95
              : Math.max(1.3, 3.1 - intensity * 1.5);
          if (voidRingTimer <= 0) {
            voidRings.push({
              radius: Math.min(width, height) * 0.06,
              maxRadius: Math.hypot(width, height) * 0.6,
              alpha: 0.28 + intensity * 0.3,
              speed: Math.min(width, height) * (0.14 + intensity * 0.1),
              lineWidth: 1.4 + intensity * 0.8,
            });
            voidRingTimer = ringInterval;
          }

          ctx.save();
          for (let i = voidRings.length - 1; i >= 0; i -= 1) {
            const ring = voidRings[i];
            ring.radius += ring.speed * dt;
            const progress = ring.radius / ring.maxRadius;
            if (progress >= 1) {
              voidRings.splice(i, 1);
              continue;
            }
            const alpha = ring.alpha * Math.sin(progress * Math.PI);
            ctx.strokeStyle = `rgba(138, 206, 255, ${alpha.toFixed(3)})`;
            ctx.lineWidth = ring.lineWidth;
            ctx.beginPath();
            ctx.ellipse(
              cx,
              cy,
              ring.radius * 1.15,
              ring.radius * 0.72,
              Math.sin(timeSec * 0.25) * 0.08,
              0,
              Math.PI * 2,
            );
            ctx.stroke();
          }

          const targetMotes = Math.round(24 + intensity * 68);
          while (voidMotes.length < targetMotes) {
            voidMotes.push({
              x: Math.random() * width,
              y: Math.random() * height,
              radius: 1.2 + Math.random() * 2.8,
              speed: 10 + Math.random() * 26,
              driftPhase: Math.random() * Math.PI * 2,
              hue: 196 + Math.random() * 58,
              alpha: 0.24 + Math.random() * 0.48,
            });
          }
          if (voidMotes.length > targetMotes) voidMotes.length = targetMotes;

          for (const m of voidMotes) {
            m.y -= m.speed * (0.65 + intensity * 0.7) * dt;
            m.x += Math.sin(timeSec * 0.9 + m.driftPhase) * 14 * dt;
            if (m.y < -12) {
              m.y = height + 12;
              m.x = Math.random() * width;
            }
            const pulse = 0.65 + 0.35 * Math.sin(timeSec * 2.2 + m.driftPhase);
            const alpha = m.alpha * pulse * Math.min(1, 0.45 + intensity * 0.65);
            ctx.strokeStyle = `hsla(${m.hue}, 92%, 78%, ${(alpha * 0.28).toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(m.x, m.y);
            ctx.lineTo(m.x, m.y + 16 + intensity * 18);
            ctx.stroke();

            ctx.fillStyle = `hsla(${m.hue}, 96%, 84%, ${alpha.toFixed(3)})`;
            ctx.shadowColor = `hsla(${m.hue}, 95%, 70%, 0.85)`;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.shadowBlur = 0;
          ctx.restore();
        } else {
          const crackProgress = Math.min(1, intensity * 0.92 + impulseEnergy * 0.14);
          ctx.save();
          const ceilingDustAlpha = Math.min(
            0.28,
            0.05 + intensity * 0.14 + impulseEnergy * 0.12,
          );
          const dustVeil = ctx.createLinearGradient(0, 0, 0, height * 0.28);
          dustVeil.addColorStop(0, `rgba(196, 174, 138, ${ceilingDustAlpha.toFixed(3)})`);
          dustVeil.addColorStop(
            0.55,
            `rgba(164, 142, 108, ${(ceilingDustAlpha * 0.35).toFixed(3)})`,
          );
          dustVeil.addColorStop(1, "rgba(164, 142, 108, 0)");
          ctx.fillStyle = dustVeil;
          ctx.fillRect(0, 0, width, height * 0.28);

          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          for (const branch of QUAKE_CRACKS) {
            if (crackProgress < branch.threshold) continue;
            const reveal = Math.min(
              1,
              (crackProgress - branch.threshold) / Math.max(0.18, 0.55 - branch.threshold * 0.3),
            );
            const totalSegs = branch.points.length - 1;
            const segFloat = reveal * totalSegs;
            const fullSegs = Math.floor(segFloat);
            const frac = segFloat - fullSegs;

            const tracePath = () => {
              ctx.beginPath();
              ctx.moveTo(branch.points[0][0] * width, branch.points[0][1] * height);
              for (let s = 1; s <= fullSegs && s < branch.points.length; s += 1) {
                ctx.lineTo(branch.points[s][0] * width, branch.points[s][1] * height);
              }
              if (fullSegs < totalSegs) {
                const [ax, ay] = branch.points[fullSegs];
                const [bx, by] = branch.points[fullSegs + 1];
                ctx.lineTo(
                  (ax + (bx - ax) * frac) * width,
                  (ay + (by - ay) * frac) * height,
                );
              }
            };

            if (intensity > 0.55 || impulseEnergy > 0.15) {
              tracePath();
              ctx.strokeStyle = `rgba(218, 148, 68, ${(Math.min(0.42, (intensity - 0.38) * 0.42 + impulseEnergy * 0.28)).toFixed(3)})`;
              ctx.lineWidth = branch.width + 3.2;
              ctx.stroke();
            }
            tracePath();
            ctx.strokeStyle = `rgba(216, 192, 152, ${(0.18 + intensity * 0.22).toFixed(3)})`;
            ctx.lineWidth = branch.width + 1.2;
            ctx.stroke();

            tracePath();
            ctx.strokeStyle = `rgba(16, 11, 7, ${(0.58 + intensity * 0.34).toFixed(3)})`;
            ctx.lineWidth = branch.width + 0.35;
            ctx.stroke();
          }

          quakeTremorTimer -= dt;
          const tremorInterval =
            current.phase === "panicking"
              ? 0.95
              : Math.max(1.4, 3.2 - intensity * 1.5);
          if (quakeTremorTimer <= 0 && intensity >= 0.2) {
            const puffCount = Math.round(2 + intensity * 3);
            for (let puffIdx = 0; puffIdx < puffCount; puffIdx += 1) {
              quakeDustPuffs.push(spawnDustPuff(false));
            }
            for (let dropIdx = 0; dropIdx < Math.round(8 + intensity * 14); dropIdx += 1) {
              debris.push(spawnDebris(false));
            }
            quakeTremorTimer = tremorInterval;
          }

          for (let puffIdx = quakeDustPuffs.length - 1; puffIdx >= 0; puffIdx -= 1) {
            const puff = quakeDustPuffs[puffIdx];
            puff.life -= dt;
            if (puff.life <= 0) {
              quakeDustPuffs.splice(puffIdx, 1);
              continue;
            }
            const lifeProgress = 1 - puff.life / puff.maxLife;
            puff.x += puff.vx * dt;
            puff.y += puff.vy * dt;
            const currentRadius =
              puff.radius + (puff.maxRadius - puff.radius) * Math.sqrt(lifeProgress);
            const alpha =
              puff.alpha *
              Math.sin(lifeProgress * Math.PI) *
              Math.min(1, 0.55 + intensity * 0.55);
            const cloud = ctx.createRadialGradient(
              puff.x,
              puff.y,
              0,
              puff.x,
              puff.y,
              currentRadius,
            );
            cloud.addColorStop(0, `rgba(206, 184, 146, ${alpha.toFixed(3)})`);
            cloud.addColorStop(0.55, `rgba(176, 152, 114, ${(alpha * 0.42).toFixed(3)})`);
            cloud.addColorStop(1, "rgba(176, 152, 114, 0)");
            ctx.fillStyle = cloud;
            ctx.beginPath();
            ctx.arc(puff.x, puff.y, currentRadius, 0, Math.PI * 2);
            ctx.fill();
          }

          const minDebris = Math.round(16 + intensity * 56);
          while (debris.length < minDebris) {
            const d = spawnDebris(false);
            d.y = Math.random() * height;
            debris.push(d);
          }

          for (let i = debris.length - 1; i >= 0; i -= 1) {
            const d = debris[i];
            d.y += d.vy * (0.75 + intensity * 0.65) * dt;
            d.x += d.vx * dt;
            d.rot += d.vrot * dt;
            if (d.y > height + 16) {
              if (debris.length <= minDebris) {
                debris[i] = spawnDebris(false);
              } else {
                debris.splice(i, 1);
              }
              continue;
            }
            const alpha = d.alpha * Math.min(1, 0.5 + intensity * 0.55);
            if (d.kind === "pebble") {
              ctx.save();
              ctx.translate(d.x, d.y);
              ctx.rotate(d.rot);
              ctx.fillStyle = `rgba(212, 192, 158, ${alpha.toFixed(3)})`;
              ctx.fillRect(-d.size * 0.6, -d.size * 0.45, d.size * 1.2, d.size * 0.9);
              ctx.restore();
            } else {
              ctx.strokeStyle = `rgba(226, 212, 186, ${(alpha * 0.72).toFixed(3)})`;
              ctx.lineWidth = d.size * 0.55;
              ctx.beginPath();
              ctx.moveTo(d.x, d.y);
              ctx.lineTo(d.x - d.vx * 0.04, d.y - 12 - intensity * 10);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="phys-clock-canvas" aria-hidden="true" />;
}
