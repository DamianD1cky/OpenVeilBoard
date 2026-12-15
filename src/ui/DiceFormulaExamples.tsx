import {
  DICE_FORMULA_EXAMPLES,
  DICE_RESULT_HELP,
  DICE_SELECTION_HELP,
} from "../features/dice/formulaExamples";

export function DiceFormulaExamples({
  notation,
  onSelect,
}: {
  notation: string;
  onSelect: (notation: string) => void;
}) {
  return (
    <details className="dice-formula-examples">
      <summary>取高 / 取低 · 跑团公式示例</summary>
      <p>{DICE_SELECTION_HELP}</p>
      <div className="dice-preset-grid dice-selection-grid">
        {DICE_FORMULA_EXAMPLES.map((example) => (
          <button
            key={example.notation}
            type="button"
            className="tray-chip"
            aria-pressed={notation === example.notation}
            onClick={() => onSelect(example.notation)}
          >
            <code>{example.notation}</code>
            <span>{example.label}</span>
          </button>
        ))}
      </div>
      <p>{DICE_RESULT_HELP}</p>
    </details>
  );
}
