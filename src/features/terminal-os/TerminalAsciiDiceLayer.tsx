import {
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { DiceRoll } from "../dice/types";
import { prefersReducedMotion } from "../../ui/usePresence";
import { playSound } from "../audio/audioEngine.js";
import {
  formatAsciiDieValue,
  rotatePoint3D,
  settleAsciiDiceBodiesNow,
  spawnAsciiDiceBodies,
  stepAsciiDiceBodies,
  type AsciiDieBody,
} from "./asciiDiceEngine";

const SHADE_RAMP = " .:-=+*#%@";
const GLITCH_CHARS = "01#$%*+/:;=~";
const LIGHT_DIR = { x: -0.4, y: -0.58, z: 0.71 };

interface Projected2D {
  x: number;
  y: number;
  z: number;
}

function pointInPoly2D(px: number, py: number, pts: Projected2D[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi || 0.0001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function edgeCharForDelta(dx: number, dy: number): string {
  const angle = Math.atan2(dy, dx);
  const abs = Math.abs(angle);
  if (abs < 0.36 || abs > Math.PI - 0.36) return "-";
  if (abs > Math.PI * 0.5 - 0.36 && abs < Math.PI * 0.5 + 0.36) return "|";
  return (dx > 0 && dy > 0) || (dx < 0 && dy < 0) ? "\\" : "/";
}

function drawAsciiPolyhedron(
  ctx: CanvasRenderingContext2D,
  body: AsciiDieBody,
  inkColor: string,
  bgColor: string,
  nowSec: number,
  cellW: number,
  cellH: number,
  dissolveAlpha: number,
) {
  const scaleHeight = 1 + body.z / 320;
  const r = body.radius * scaleHeight;
  const dieColor = body.tone === "fumble" ? "#ff6b57" : inkColor;

  // High-frequency CRT phosphor flicker (stronger while tumbling, subtle pulse when settled)
  const rawWave =
    0.5 +
    0.3 * Math.sin(nowSec * 52 + body.flickerPhase) +
    0.2 * Math.sin(nowSec * 127 + body.flickerPhase * 1.7);
  const flicker = body.settled
    ? 0.86 + 0.14 * rawWave
    : 0.66 + 0.34 * rawWave + body.impactFlash * 0.25;
  const baseAlpha =
    Math.min(1, flicker) *
    dissolveAlpha *
    (body.tone === "dropped" ? 0.45 : 1);

  // Horizontal CRT glitch jitter during intense bounce/tumble
  const glitchOffsetX =
    !body.settled && (body.impactFlash > 0.35 || rawWave > 0.92)
      ? Math.round((Math.sin(nowSec * 190 + body.flickerPhase) * 2.4))
      : 0;

  // 1. Decaying ASCII motion trails behind flying dice
  for (const t of body.trail) {
    const tr = body.radius * (0.75 + t.z / 420);
    ctx.save();
    ctx.globalAlpha = Math.max(0, t.alpha * 0.45 * dissolveAlpha);
    ctx.fillStyle = dieColor;
    const rings = 8;
    for (let k = 0; k < rings; k += 1) {
      const ang = (k / rings) * Math.PI * 2 + nowSec * 4;
      const tx = Math.round((t.x + Math.cos(ang) * tr * 0.72) / cellW) * cellW;
      const ty = Math.round((t.y + Math.sin(ang) * tr * 0.72) / cellH) * cellH;
      ctx.fillText(k % 2 === 0 ? ":" : ".", tx, ty);
    }
    ctx.restore();
  }

  // 2. Cast ASCII floor shadow offset by bounce height z
  const shX = body.x + 8 + body.z * 0.24;
  const shY = body.y + 12 + body.z * 0.36;
  const shRx = body.radius * Math.max(0.55, 1.0 - body.z / 460);
  const shRy = shRx * 0.62;
  ctx.save();
  ctx.globalAlpha = 0.26 * dissolveAlpha * Math.max(0.35, 1 - body.z / 380);
  ctx.fillStyle = dieColor;
  for (
    let gy = Math.floor((shY - shRy) / cellH) * cellH;
    gy <= shY + shRy;
    gy += cellH
  ) {
    for (
      let gx = Math.floor((shX - shRx) / cellW) * cellW;
      gx <= shX + shRx;
      gx += cellW
    ) {
      const nx = (gx - shX) / shRx;
      const ny = (gy - shY) / shRy;
      const d2 = nx * nx + ny * ny;
      if (d2 <= 1) {
        ctx.fillText(d2 < 0.42 ? ":" : ".", gx, gy);
      }
    }
  }
  ctx.restore();

  // 3. Expanding ASCII shockwave ring on floor/wall impact
  if (body.impactFlash > 0.08) {
    const waveR = body.radius * (1.1 + (1 - body.impactFlash) * 1.15);
    ctx.save();
    ctx.globalAlpha = body.impactFlash * 0.72 * dissolveAlpha;
    ctx.fillStyle = dieColor;
    const pts = 18;
    for (let i = 0; i < pts; i += 1) {
      const a = (i / pts) * Math.PI * 2;
      const wx = Math.round((body.x + Math.cos(a) * waveR) / cellW) * cellW;
      const wy = Math.round((body.y + Math.sin(a) * waveR * 0.78) / cellH) * cellH;
      ctx.fillText(body.impactFlash > 0.5 ? "*" : "+", wx, wy);
    }
    ctx.restore();
  }

  // 4. Rotate 3D polyhedron vertices & project to screen
  const rotated = body.mesh.vertices.map((v) =>
    rotatePoint3D(v, body.rx, body.ry, body.rz),
  );
  const cx = body.x + glitchOffsetX;
  const cy = body.y - body.z * 0.45;
  const projected: Projected2D[] = rotated.map((v) => {
    const persp = 3.4 / (3.4 - v.z * 0.65);
    return {
      x: cx + v.x * r * persp,
      y: cy + v.y * r * persp,
      z: v.z,
    };
  });

  // Rasterize into a local ASCII cell buffer with depth so faces & edges stay super crisp
  const minCol = Math.floor((cx - r * 1.35) / cellW);
  const maxCol = Math.ceil((cx + r * 1.35) / cellW);
  const minRow = Math.floor((cy - r * 1.35) / cellH);
  const maxRow = Math.ceil((cy + r * 1.35) / cellH);

  const cellMap = new Map<
    string,
    { ch: string; z: number; alpha: number; bright: boolean }
  >();

  // Back-face culled shaded faces
  for (const face of body.mesh.faces) {
    const p0 = projected[face[0]];
    const p1 = projected[face[1]];
    const p2 = projected[face[2]];
    // 2D signed area (facing camera when > 0 or < 0 depending on y-down)
    const r0 = rotated[face[0]];
    const r1 = rotated[face[1]];
    const r2 = rotated[face[2]];
    const ux = r1.x - r0.x;
    const uy = r1.y - r0.y;
    const uz = r1.z - r0.z;
    const vx = r2.x - r0.x;
    const vy = r2.y - r0.y;
    const vz = r2.z - r0.z;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nz <= 0.02) continue;

    const nLen = Math.hypot(nx, ny, nz) || 1;
    const dot =
      (nx / nLen) * LIGHT_DIR.x +
      (ny / nLen) * LIGHT_DIR.y +
      (nz / nLen) * LIGHT_DIR.z;
    const lum = Math.max(0.14, Math.min(1, 0.28 + dot * 0.76));
    const rampIdx = Math.min(
      SHADE_RAMP.length - 1,
      Math.max(1, Math.floor(lum * (SHADE_RAMP.length - 1))),
    );
    const faceChar = SHADE_RAMP[rampIdx];
    const facePts = face.map((idx) => projected[idx]);
    const avgZ =
      face.reduce((sum, idx) => sum + rotated[idx].z, 0) / face.length;

    let fMinX = Infinity;
    let fMaxX = -Infinity;
    let fMinY = Infinity;
    let fMaxY = -Infinity;
    for (const pt of facePts) {
      if (pt.x < fMinX) fMinX = pt.x;
      if (pt.x > fMaxX) fMaxX = pt.x;
      if (pt.y < fMinY) fMinY = pt.y;
      if (pt.y > fMaxY) fMaxY = pt.y;
    }

    const c0 = Math.max(minCol, Math.floor(fMinX / cellW));
    const c1 = Math.min(maxCol, Math.ceil(fMaxX / cellW));
    const r0i = Math.max(minRow, Math.floor(fMinY / cellH));
    const r1i = Math.min(maxRow, Math.ceil(fMaxY / cellH));

    for (let row = r0i; row <= r1i; row += 1) {
      const py = row * cellH;
      for (let col = c0; col <= c1; col += 1) {
        const px = col * cellW;
        if (!pointInPoly2D(px, py, facePts)) continue;
        const key = `${col},${row}`;
        const prev = cellMap.get(key);
        if (!prev || avgZ > prev.z) {
          // Occasional phosphor flicker glitch character while tumbling
          const isGlitch =
            !body.settled &&
            ((col * 17 + row * 31 + Math.floor(nowSec * 30)) % 29 === 0);
          cellMap.set(key, {
            ch: isGlitch
              ? GLITCH_CHARS[(col + row + Math.floor(nowSec * 40)) % GLITCH_CHARS.length]
              : faceChar,
            z: avgZ,
            alpha: (0.42 + lum * 0.44) * baseAlpha,
            bright: false,
          });
        }
      }
    }
  }

  // Crisp ASCII wireframe edges on top
  for (const [ia, ib] of body.mesh.edges) {
    const ra = rotated[ia];
    const rb = rotated[ib];
    if (ra.z < -0.55 && rb.z < -0.55) continue;
    const pa = projected[ia];
    const pb = projected[ib];
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const steps = Math.max(
      2,
      Math.ceil(Math.max(Math.abs(dx) / cellW, Math.abs(dy) / cellH) * 1.4),
    );
    const ch = edgeCharForDelta(dx, dy);
    const edgeZ = (ra.z + rb.z) * 0.5 + 0.35;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const col = Math.round((pa.x + dx * t) / cellW);
      const row = Math.round((pa.y + dy * t) / cellH);
      const key = `${col},${row}`;
      const isCorner = s === 0 || s === steps;
      cellMap.set(key, {
        ch: isCorner ? "+" : ch,
        z: edgeZ + (isCorner ? 0.1 : 0),
        alpha: Math.min(1, baseAlpha * (isCorner ? 1 : 0.94)),
        bright: true,
      });
    }
  }

  // Paint dark backing disc behind die so ASCII shading pops cleanly over desktop file cards
  ctx.save();
  ctx.globalAlpha = 0.84 * dissolveAlpha;
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Render ASCII grid cells
  ctx.save();
  ctx.fillStyle = dieColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, cell] of cellMap.entries()) {
    const sep = key.indexOf(",");
    const col = Number(key.slice(0, sep));
    const row = Number(key.slice(sep + 1));
    // Subtle CRT scanline alternating brightness
    const scanFactor = row % 2 === 0 ? 1 : 0.82;
    ctx.globalAlpha = Math.max(0.08, Math.min(1, cell.alpha * scanFactor));
    if (cell.bright && body.impactFlash > 0.15) {
      ctx.shadowColor = dieColor;
      ctx.shadowBlur = 8;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fillText(cell.ch, col * cellW, row * cellH);
  }
  ctx.restore();

  // 5. Center digital face value readout (flickers rapidly while rolling, locks crisply when settled)
  const faceText = body.settled
    ? formatAsciiDieValue(body.sides, body.value)
    : body.scrambleVal;
  const plateW = Math.max(30, faceText.length * 13 + 14);
  const plateH = 24;

  ctx.save();
  ctx.globalAlpha = Math.min(1, (body.settled ? 0.98 : 0.88) * dissolveAlpha);
  ctx.fillStyle =
    body.settled && body.tone === "crit" ? dieColor : bgColor;
  ctx.fillRect(cx - plateW / 2, cy - plateH / 2, plateW, plateH);
  ctx.strokeStyle = dieColor;
  ctx.lineWidth = body.settled ? 1.5 : 1;
  ctx.strokeRect(cx - plateW / 2, cy - plateH / 2, plateW, plateH);

  ctx.font =
    "700 16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle =
    body.settled && body.tone === "crit" ? bgColor : dieColor;
  if (body.settled && body.tone !== "crit") {
    ctx.shadowColor = dieColor;
    ctx.shadowBlur = 8;
  }
  ctx.fillText(faceText, cx, cy + 0.5);
  ctx.restore();

  // 6. Settled die ASCII tag underneath ([d20], [d6], [d20·CRIT], [d20·MIN])
  if (body.settled) {
    const sideStr = body.sides === "F" ? "dF" : `d${body.sides}`;
    const suffix =
      body.tone === "crit"
        ? "·CRIT"
        : body.tone === "fumble"
          ? "·MIN"
          : body.tone === "dropped"
            ? "·DROP"
            : "";
    const tag = `[${sideStr}${suffix}]`;
    const tagY = cy + r + 14;
    ctx.save();
    ctx.globalAlpha = 0.92 * dissolveAlpha;
    ctx.font =
      "700 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(tag).width + 10;
    ctx.fillStyle = bgColor;
    ctx.fillRect(cx - tw / 2, tagY - 8, tw, 16);
    ctx.fillStyle = dieColor;
    ctx.fillText(tag, cx, tagY);
    ctx.restore();
  }
}

export function TerminalAsciiDiceLayer({
  roll,
  canSave,
  saving,
  interactive = true,
  hidden = false,
  barPortalTarget = null,
  onReroll,
  onSaveNote,
  onClear,
}: {
  roll: DiceRoll | null;
  canSave: boolean;
  saving: boolean;
  interactive?: boolean;
  hidden?: boolean;
  barPortalTarget?: HTMLElement | null;
  onReroll: (notation: string, label: string) => void;
  onSaveNote: (roll: DiceRoll) => void;
  onClear: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bodiesRef = useRef<AsciiDieBody[]>([]);
  const activeRollIdRef = useRef<string | null>(null);
  const onClearRef = useRef(onClear);
  onClearRef.current = onClear;
  const dissolveRef = useRef<{ active: boolean; alpha: number }>({
    active: false,
    alpha: 1,
  });
  const [settled, setSettled] = useState(false);
  const [hitTargets, setHitTargets] = useState<
    Array<{ id: string; x: number; y: number; r: number }>
  >([]);

  // Spawn fresh 3D ASCII dice bodies whenever a new roll arrives
  useEffect(() => {
    if (!roll?.result) {
      bodiesRef.current = [];
      activeRollIdRef.current = null;
      setSettled(false);
      setHitTargets([]);
      return;
    }
    if (roll.id === activeRollIdRef.current) return;
    activeRollIdRef.current = roll.id;
    dissolveRef.current = { active: false, alpha: 1 };

    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const w = rect?.width || window.innerWidth * 0.9;
    const h = rect?.height || window.innerHeight * 0.65;
    const bodies = spawnAsciiDiceBodies(
      roll.result.dice ?? [],
      w,
      h,
      roll.id,
      roll.result.total,
    );
    if (prefersReducedMotion()) {
      settleAsciiDiceBodiesNow(bodies, w, h);
      setSettled(true);
      setHitTargets(bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.radius })));
    } else {
      setSettled(false);
      setHitTargets([]);
      playSound("polaroid.dock", { volume: 0.22, rate: 0.95 });
    }
    bodiesRef.current = bodies;
  }, [roll]);

  // When temporarily hidden (e.g. Find/Search modal opens), preserve activeRollIdRef
  // and settle any in-flight bodies so closing the modal never re-throws the same roll.
  useEffect(() => {
    if (!hidden || !roll?.result) return;
    if (dissolveRef.current.active) {
      dissolveRef.current = { active: false, alpha: 1 };
      bodiesRef.current = [];
      onClearRef.current();
      return;
    }
    const bodies = bodiesRef.current;
    if (bodies.length > 0 && !bodies.every((b) => b.settled)) {
      const rect = canvasRef.current?.getBoundingClientRect();
      const w = rect?.width || window.innerWidth * 0.9;
      const h = rect?.height || window.innerHeight * 0.65;
      settleAsciiDiceBodiesNow(bodies, w, h);
      setSettled(true);
      setHitTargets(
        bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.radius })),
      );
    }
  }, [hidden, roll]);

  // Animation loop for live 3D ASCII physics & CRT phosphor flicker
  useEffect(() => {
    if (!roll?.result || hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();
    let settledReported = false;
    let lastBounceSoundTs = 0;

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(300, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const bodies = bodiesRef.current;
      const { allSettled } = stepAsciiDiceBodies(bodies, dt, w, h, (intensity) => {
        if (ts - lastBounceSoundTs > 55) {
          lastBounceSoundTs = ts;
          playSound("polaroid.dock", {
            volume: Math.max(0.08, intensity * 0.22),
            rate: 1.15 + Math.random() * 0.45,
          });
        }
      });

      if (allSettled && !settledReported) {
        settledReported = true;
        setSettled(true);
        setHitTargets(
          bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.radius })),
        );
      }

      if (dissolveRef.current.active) {
        dissolveRef.current.alpha = Math.max(
          0,
          dissolveRef.current.alpha - dt * 5.5,
        );
        if (dissolveRef.current.alpha <= 0.01) {
          bodiesRef.current = [];
          onClearRef.current();
          return;
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const rootStyle = getComputedStyle(document.documentElement);
      const inkColor =
        rootStyle.getPropertyValue("--term-ink").trim() || "#3dff7f";
      const bgColor =
        rootStyle.getPropertyValue("--term-bg").trim() || "#030a05";

      ctx.font =
        "700 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      const cellW = 7;
      const cellH = 10;
      const nowSec = ts / 1000;

      // Sort back-to-front by Y so overlapping dice stack naturally
      const ordered = [...bodies].sort((a, b) => a.y - b.y);
      for (const body of ordered) {
        drawAsciiPolyhedron(
          ctx,
          body,
          inkColor,
          bgColor,
          nowSec,
          cellW,
          cellH,
          dissolveRef.current.alpha,
        );
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [roll, hidden]);

  const triggerClear = () => {
    if (prefersReducedMotion()) {
      onClearRef.current();
      return;
    }
    setHitTargets([]);
    dissolveRef.current.active = true;
  };

  const skipAnimation = () => {
    const bodies = bodiesRef.current;
    if (!bodies.length || settled) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    const w = rect?.width || window.innerWidth * 0.9;
    const h = rect?.height || window.innerHeight * 0.65;
    settleAsciiDiceBodiesNow(bodies, w, h);
    setSettled(true);
    setHitTargets(bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, r: b.radius })));
  };

  useEffect(() => {
    if (!interactive || hidden || !roll?.result || settled) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        skipAnimation();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [interactive, hidden, roll, settled]);

  if (!roll?.result) return null;

  const isDocked = Boolean(barPortalTarget);
  const diceBar = !hidden ? (
    <div
      className={`term-ascii-dice-bar ${settled ? "settled" : "rolling"}${isDocked ? " docked" : ""}`}
      role="status"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="term-ascii-dice-readout">
        <em>{roll.label ? `[${roll.label}] ` : ""}</em>
        <span>{roll.notation}</span>
        <span> = </span>
        <strong>{roll.result.total}</strong>
        <small> ({roll.result.output})</small>
      </span>
      <div className="term-ascii-dice-actions">
        {!settled && (
          <button type="button" onClick={skipAnimation}>
            [ 跳过动画 ]
          </button>
        )}
        <button
          type="button"
          onClick={() => onReroll(roll.notation, roll.label || "")}
        >
          [ 重投 ]
        </button>
        {canSave && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveNote(roll)}
          >
            {saving ? "[ 写入中… ]" : "[ 贴成档案 ]"}
          </button>
        )}
        <button type="button" onClick={triggerClear}>
          [ 清除 ]
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      <div
        className={`term-ascii-dice-overlay${interactive ? "" : " non-interactive"}${hidden ? " hidden" : ""}`}
        aria-live="polite"
        aria-hidden={hidden || undefined}
      >
        <canvas
          ref={canvasRef}
          className={`term-ascii-dice-canvas ${settled ? "settled" : "rolling"}`}
          onClick={interactive && !hidden && !settled ? skipAnimation : undefined}
        />

        {interactive && !hidden && settled &&
          hitTargets.map((t) => (
            <button
              key={t.id}
              type="button"
              className="term-ascii-die-hit"
              style={{
                left: `${t.x}px`,
                top: `${t.y}px`,
                width: `${t.r * 2}px`,
                height: `${t.r * 2}px`,
              }}
              title="点击 ASCII 实体骰子直接重投"
              aria-label="点击重投 ASCII 骰子"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onReroll(roll.notation, roll.label || "");
              }}
            />
          ))}

        {!isDocked && diceBar}
      </div>
      {isDocked && barPortalTarget && diceBar
        ? createPortal(diceBar, barPortalTarget)
        : null}
    </>
  );
}
