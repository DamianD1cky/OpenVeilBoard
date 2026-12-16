import { useEffect, useState, type CSSProperties } from "react";
import type { DiceRoll, DieResult } from "../features/dice/types";
import type { IndentRect } from "./PaperDialog";
import { prefersReducedMotion } from "../shared/motion.js";
import { playSound } from "../features/audio/audioEngine.js";

function formatDieFace(die: DieResult, value: number): string {
  if (die.sides === "F") {
    if (value > 0) return "+";
    if (value < 0) return "-";
    return "0";
  }
  return String(value);
}

function randomScrambleFace(die: DieResult): string {
  if (die.sides === "F") {
    const faces = ["-", "0", "+"];
    return faces[Math.floor(Math.random() * faces.length)];
  }
  const maxSides = Math.max(2, die.sides);
  return String(1 + Math.floor(Math.random() * maxSides));
}

function dieToneClass(die: DieResult): string {
  if (!die.kept) return "is-dropped";
  if (die.sides === "F") {
    if (die.value > 0) return "is-crit";
    if (die.value < 0) return "is-fumble";
    return "";
  }
  if (die.sides >= 6 && die.value === die.sides) return "is-crit";
  if (die.sides >= 6 && die.value === 1) return "is-fumble";
  return "";
}

export function ArchivePhysicalDiceBar({
  roll,
  canSave,
  saving,
  rolling,
  indentRect,
  exiting,
  onReroll,
  onSaveNote,
  onClose,
}: {
  roll: DiceRoll;
  canSave: boolean;
  saving: boolean;
  rolling: boolean;
  indentRect: IndentRect | null;
  exiting: boolean;
  onReroll: (notation: string, label: string) => void;
  onSaveNote: (roll: DiceRoll) => void;
  onClose: () => void;
}) {
  const outcome = roll.result;
  const [settled, setSettled] = useState(() => prefersReducedMotion());
  const [scrambledFaces, setScrambledFaces] = useState<string[]>([]);

  useEffect(() => {
    if (!outcome) return;
    if (prefersReducedMotion()) {
      setSettled(true);
      setScrambledFaces([]);
      return;
    }
    setSettled(false);
    const visibleDice = outcome.dice.slice(0, 12);
    setScrambledFaces(visibleDice.map((die) => randomScrambleFace(die)));
    playSound("polaroid.dock", { volume: 0.2, rate: 1.0 });

    const tickTimer = window.setInterval(() => {
      setScrambledFaces(visibleDice.map((die) => randomScrambleFace(die)));
    }, 55);
    const settleTimer = window.setTimeout(() => {
      window.clearInterval(tickTimer);
      setSettled(true);
      playSound("polaroid.dock", { volume: 0.22, rate: 1.24 });
    }, 420);

    return () => {
      window.clearInterval(tickTimer);
      window.clearTimeout(settleTimer);
    };
  }, [roll.id, outcome]);

  if (!outcome) return null;

  const visibleDice = outcome.dice.slice(0, 12);
  const hiddenCount = Math.max(0, outcome.dice.length - visibleDice.length);

  const style: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left + Math.round(indentRect.width * 0.5)}px`,
        bottom: `${Math.max(20, window.innerHeight - (indentRect.top + indentRect.height) + 22)}px`,
      }
    : undefined;

  return (
    <div
      className={`dice-result over-archive${settled ? " settled" : " rolling"}${exiting ? " exiting" : ""}`}
      role="status"
      aria-live="polite"
      style={style}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => {
        if (!settled) setSettled(true);
      }}
    >
      <div className="archive-dice-summary">
        <span className="dice-result-readout">
          {roll.label && <em className="archive-dice-label">{roll.label}</em>}
          <span>{roll.notation}</span>
          <span>=</span>
          <strong>{settled ? outcome.total : "…"}</strong>
        </span>
        {visibleDice.length > 0 && (
          <div className="archive-dice-chips" aria-label="各枚骰子点数">
            {visibleDice.map((die, index) => (
              <span
                key={`${roll.id}-${index}`}
                className={`archive-die-chip${settled ? ` ${dieToneClass(die)}` : " is-rolling"}`}
                title={die.sides === "F" ? "dF" : `d${die.sides}`}
              >
                <small>{die.sides === "F" ? "dF" : `d${die.sides}`}</small>
                <b>
                  {settled
                    ? formatDieFace(die, die.value)
                    : (scrambledFaces[index] ?? formatDieFace(die, die.value))}
                </b>
              </span>
            ))}
            {hiddenCount > 0 && (
              <span className="archive-die-more">+{hiddenCount}</span>
            )}
          </div>
        )}
      </div>
      <i className="dice-result-sep" aria-hidden="true" />
      <div className="archive-dice-actions">
        <button
          type="button"
          disabled={rolling}
          onClick={(event) => {
            event.stopPropagation();
            onReroll(roll.notation, roll.label || "");
          }}
        >
          重投
        </button>
        {canSave && (
          <button
            type="button"
            disabled={saving}
            onClick={(event) => {
              event.stopPropagation();
              onSaveNote(roll);
            }}
          >
            {saving ? "保存中…" : "贴成便签"}
          </button>
        )}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
        >
          收起
        </button>
      </div>
    </div>
  );
}
