import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { DiceRoll, DieResult } from "../dice/types";
import type { IndentRect } from "../../ui/PaperDialog";
import { prefersReducedMotion } from "../../ui/usePresence";
import { playSound } from "../audio/audioEngine.js";
import { renderAsciiBar } from "./dosCommands";

function randomFaceValue(sides: number | "F"): string {
  if (sides === "F") {
    const opts = ["-", "0", "+"];
    return opts[Math.floor(Math.random() * opts.length)];
  }
  const max = Math.max(2, Number(sides) || 6);
  return String(1 + Math.floor(Math.random() * max));
}

function formatDieValue(die: DieResult): string {
  if (die.sides === "F") {
    return die.value > 0 ? "+" : die.value < 0 ? "-" : "0";
  }
  return String(die.value);
}

function classifyDieTone(die: DieResult): "crit" | "fumble" | "dropped" | "normal" {
  if (!die.kept) return "dropped";
  if (die.sides === "F") {
    if (die.value > 0) return "crit";
    if (die.value < 0) return "fumble";
    return "normal";
  }
  const s = Number(die.sides);
  if (s === 20) {
    if (die.value === 20) return "crit";
    if (die.value === 1) return "fumble";
  } else if (s === 100) {
    if (die.value <= 5) return "crit";
    if (die.value >= 96) return "fumble";
  } else if (s >= 4 && die.value === s) {
    return "crit";
  }
  return "normal";
}

function DieWireframeSvg({
  sides,
  spinning,
}: {
  sides: number | "F";
  spinning: boolean;
}) {
  const s = sides === "F" ? 6 : Number(sides) || 6;
  return (
    <svg
      className={`term-die-svg ${spinning ? "spinning" : "locked"}`}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      {s === 4 ? (
        <>
          <polygon points="32,6 58,54 6,54" className="term-die-outer" />
          <line x1="32" y1="6" x2="32" y2="54" className="term-die-facet" />
          <line x1="19" y1="30" x2="45" y2="30" className="term-die-facet" />
        </>
      ) : s === 6 ? (
        <>
          <rect x="10" y="10" width="44" height="44" className="term-die-outer" />
          <rect x="16" y="16" width="32" height="32" className="term-die-facet" />
          <line x1="10" y1="10" x2="16" y2="16" className="term-die-facet" />
          <line x1="54" y1="10" x2="48" y2="16" className="term-die-facet" />
          <line x1="10" y1="54" x2="16" y2="48" className="term-die-facet" />
          <line x1="54" y1="54" x2="48" y2="48" className="term-die-facet" />
        </>
      ) : s === 8 ? (
        <>
          <polygon points="32,5 58,32 32,59 6,32" className="term-die-outer" />
          <line x1="6" y1="32" x2="58" y2="32" className="term-die-facet" />
          <polygon points="32,14 48,32 32,50 16,32" className="term-die-facet" />
        </>
      ) : s === 10 || s === 100 ? (
        <>
          <polygon points="32,5 56,26 48,54 16,54 8,26" className="term-die-outer" />
          <line x1="32" y1="5" x2="16" y2="54" className="term-die-facet" />
          <line x1="32" y1="5" x2="48" y2="54" className="term-die-facet" />
          <line x1="8" y1="26" x2="56" y2="26" className="term-die-facet" />
        </>
      ) : s === 12 ? (
        <>
          <polygon
            points="32,5 51,12 59,30 53,49 36,59 17,55 6,39 9,19 23,7"
            className="term-die-outer"
          />
          <polygon
            points="32,15 47,26 41,45 23,45 17,26"
            className="term-die-facet"
          />
        </>
      ) : (
        <>
          {/* d20 icosahedron wireframe */}
          <polygon
            points="32,4 56,18 56,46 32,60 8,46 8,18"
            className="term-die-outer"
          />
          <polygon points="32,14 49,44 15,44" className="term-die-facet" />
          <line x1="32" y1="4" x2="32" y2="14" className="term-die-facet" />
          <line x1="56" y1="18" x2="49" y2="44" className="term-die-facet" />
          <line x1="8" y1="18" x2="15" y2="44" className="term-die-facet" />
          <line x1="32" y1="60" x2="49" y2="44" className="term-die-facet" />
          <line x1="32" y1="60" x2="15" y2="44" className="term-die-facet" />
        </>
      )}
    </svg>
  );
}

export function TerminalDiceSimulator({
  roll,
  indentRect,
  canSave,
  saving,
  exiting = false,
  onReroll,
  onSaveNote,
  onClose,
}: {
  roll: DiceRoll;
  indentRect: IndentRect | null;
  canSave: boolean;
  saving: boolean;
  exiting?: boolean;
  onReroll: (notation: string, label: string) => void;
  onSaveNote: (roll: DiceRoll) => void;
  onClose: () => void;
}) {
  const diceList = useMemo<DieResult[]>(
    () => (roll.result?.dice ?? []).slice(0, 12),
    [roll.result?.dice],
  );
  const reduced = prefersReducedMotion();
  const [lockedCount, setLockedCount] = useState(() =>
    reduced ? diceList.length : 0,
  );
  const [tick, setTick] = useState(0);
  const [seedHex, setSeedHex] = useState("0x7F3A");

  useEffect(() => {
    if (reduced) {
      setLockedCount(diceList.length);
      return;
    }
    setLockedCount(0);
    setTick(0);
    const totalDice = Math.max(1, diceList.length);
    const baseDelay = 420;
    const stagger = Math.min(110, Math.max(55, Math.round(360 / totalDice)));
    const timers: number[] = [];

    const interval = window.setInterval(() => {
      setTick((v) => v + 1);
      setSeedHex(
        `0x${Math.floor(0x1000 + Math.random() * 0xefff)
          .toString(16)
          .toUpperCase()}`,
      );
    }, 55);

    for (let i = 0; i < totalDice; i += 1) {
      const t = window.setTimeout(() => {
        setLockedCount(i + 1);
        playSound("polaroid.dock", {
          volume: 0.14,
          rate: 1.35 + Math.min(0.45, i * 0.08),
        });
        if (i === totalDice - 1) {
          window.clearInterval(interval);
        }
      }, baseDelay + i * stagger);
      timers.push(t);
    }

    return () => {
      window.clearInterval(interval);
      for (const t of timers) window.clearTimeout(t);
    };
  }, [roll.id, diceList.length, reduced]);

  useEffect(() => {
    if (exiting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exiting, onClose]);

  const allLocked = lockedCount >= Math.max(1, diceList.length);
  const progressSegs = 10;
  const progressVal = allLocked
    ? progressSegs
    : Math.min(
        progressSegs - 1,
        Math.max(1, Math.round(((tick % 9) + lockedCount * 2) % progressSegs)),
      );

  const displayFaces = useMemo(
    () =>
      diceList.map((die, idx) =>
        idx < lockedCount ? formatDieValue(die) : randomFaceValue(die.sides),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [diceList, lockedCount, tick],
  );

  const total = roll.result?.total ?? 0;
  const posStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left + Math.round(indentRect.width * 0.5)}px`,
        bottom: `${Math.max(18, window.innerHeight - (indentRect.top + indentRect.height) + 18)}px`,
        maxWidth: `${Math.min(540, Math.max(300, indentRect.width - 36))}px`,
      }
    : undefined;

  return (
    <section
      className={`term-dice-sim ${exiting ? "exiting" : ""} ${allLocked ? "settled" : "rolling"}`}
      role="status"
      aria-live="polite"
      aria-label="终端模拟骰子结果"
      style={posStyle}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <header className="term-dice-sim-head">
        <span className="term-dice-sim-title">
          RNG_SIM.EXE // {roll.label ? roll.label : "终端模拟骰子"}
        </span>
        <span className={`term-dice-sim-status ${allLocked ? "locked" : "busy"}`}>
          {allLocked ? "LOCKED" : "SAMPLING..."}
        </span>
        <button
          type="button"
          className="term-dice-sim-close"
          aria-label="关闭模拟骰子"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div className="term-dice-sim-telemetry">
        <span>FORMULA: {roll.notation}</span>
        <span>
          SEED:{seedHex} {renderAsciiBar(progressVal, progressSegs)}
        </span>
      </div>

      <div className="term-dice-stage">
        {diceList.length > 0 ? (
          diceList.map((die, idx) => {
            const locked = idx < lockedCount;
            const tone = locked ? classifyDieTone(die) : "normal";
            const sideTag = die.sides === "F" ? "dF" : `d${die.sides}`;
            return (
              <div
                key={`${roll.id}-${idx}`}
                className={`term-die-cell tone-${tone} ${locked ? "locked" : "spinning"}`}
              >
                <div className="term-die-visual">
                  <DieWireframeSvg sides={die.sides} spinning={!locked} />
                  <span className="term-die-val">{displayFaces[idx]}</span>
                </div>
                <span className="term-die-meta">
                  {sideTag}
                  {locked && tone === "crit" && " · CRIT"}
                  {locked && tone === "fumble" && " · MIN"}
                  {locked && tone === "dropped" && " · DROP"}
                </span>
              </div>
            );
          })
        ) : (
          <div className={`term-die-cell locked`}>
            <div className="term-die-visual">
              <DieWireframeSvg sides={20} spinning={!allLocked} />
              <span className="term-die-val">
                {allLocked ? total : randomFaceValue(20)}
              </span>
            </div>
            <span className="term-die-meta">CALC</span>
          </div>
        )}
      </div>

      <div className="term-dice-summary">
        <div className="term-dice-total">
          <span>TOTAL</span>
          <strong>{allLocked ? total : "--"}</strong>
        </div>
        <div className="term-dice-output" title={roll.result?.output ?? ""}>
          {allLocked
            ? roll.result?.output || `${roll.notation} = ${total}`
            : "COMPUTING PSEUDO-RANDOM VECTOR..."}
        </div>
      </div>

      <footer className="term-dice-sim-actions">
        <button
          type="button"
          onClick={() => onReroll(roll.notation, roll.label || "")}
        >
          [ 重投 REROLL ]
        </button>
        {canSave && (
          <button
            type="button"
            disabled={!allLocked || saving}
            onClick={() => onSaveNote(roll)}
          >
            {saving ? "[ 写入中… ]" : "[ 写入桌面档案 ]"}
          </button>
        )}
        <button type="button" onClick={onClose}>
          [ 关闭 ]
        </button>
      </footer>
    </section>
  );
}
