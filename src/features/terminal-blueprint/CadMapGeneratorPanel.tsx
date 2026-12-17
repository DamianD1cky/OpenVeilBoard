import { useState } from "react";
import {
  PROCEDURAL_TEMPLATES,
  generateProceduralFloors,
  randomSeedCode,
  type GeneratedFloorResult,
  type ProceduralDensity,
  type ProceduralRevealMode,
  type ProceduralTemplateId,
} from "./proceduralGenerator.ts";

export interface CadMapGeneratorPanelProps {
  gridW: number;
  gridH: number;
  busy: boolean;
  onClose: () => void;
  onApplySingleFloor: (result: GeneratedFloorResult) => Promise<void>;
  onApplyMultiFloor: (results: GeneratedFloorResult[]) => Promise<void>;
}

export function CadMapGeneratorPanel({
  gridW,
  gridH,
  busy,
  onClose,
  onApplySingleFloor,
  onApplyMultiFloor,
}: CadMapGeneratorPanelProps) {
  const [template, setTemplate] = useState<ProceduralTemplateId>("bunker");
  const [density, setDensity] = useState<ProceduralDensity>("medium");
  const [symmetric, setSymmetric] = useState(false);
  const [seed, setSeed] = useState(() => randomSeedCode("BKR"));
  const [includeDoors, setIncludeDoors] = useState(true);
  const [includeStamps, setIncludeStamps] = useState(true);
  const [includeLabels, setIncludeLabels] = useState(true);
  const [revealMode, setRevealMode] = useState<ProceduralRevealMode>("all");

  const activeMeta =
    PROCEDURAL_TEMPLATES.find((t) => t.id === template) ??
    PROCEDURAL_TEMPLATES[0]!;

  const handleSelectTemplate = (id: ProceduralTemplateId) => {
    setTemplate(id);
    const meta = PROCEDURAL_TEMPLATES.find((t) => t.id === id);
    if (meta) {
      setSymmetric(meta.defaultSymmetric);
      setSeed(randomSeedCode(meta.code));
    }
  };

  const runGenerate = async (nextSeed?: string) => {
    const useSeed = nextSeed ?? seed;
    const floors = generateProceduralFloors({
      template,
      gridW,
      gridH,
      seed: useSeed,
      density,
      symmetric,
      includeDoors,
      includeStamps,
      includeLabels,
      revealMode,
    });
    if (activeMeta.multiFloor && floors.length > 1) {
      await onApplyMultiFloor(floors);
    } else if (floors[0]) {
      await onApplySingleFloor(floors[0]);
    }
  };

  return (
    <aside className="cad-map-generator" aria-label="随机工程蓝图生成器">
      <div className="cad-map-inspector-head">
        <strong>PROC-GEN // 随机蓝图生成</strong>
        <button type="button" className="cad-map-btn" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="cad-map-gen-grid" role="radiogroup" aria-label="选择工程模板">
        {PROCEDURAL_TEMPLATES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={template === item.id}
            className={`cad-map-gen-card ${template === item.id ? "active" : ""}`}
            disabled={busy}
            onClick={() => handleSelectTemplate(item.id)}
          >
            <div className="cad-map-gen-card-head">
              <span className="cad-map-gen-code">[{item.code}]</span>
              <strong>{item.label}</strong>
            </div>
            <span className="cad-map-gen-summary">{item.summary}</span>
          </button>
        ))}
      </div>

      <div className="cad-map-gen-row">
        <label className="cad-map-field">
          <span>随机种子 (SEED)</span>
          <div className="cad-map-gen-seed-wrap">
            <input
              type="text"
              className="cad-map-input"
              value={seed}
              disabled={busy}
              onChange={(e) => setSeed(e.target.value)}
            />
            <button
              type="button"
              className="cad-map-btn"
              disabled={busy}
              title="随机新种子并立即生成"
              onClick={() => {
                const next = randomSeedCode(activeMeta.code);
                setSeed(next);
                void runGenerate(next);
              }}
            >
              重抽
            </button>
          </div>
        </label>
      </div>

      <div className="cad-map-gen-row cad-map-gen-split">
        <label className="cad-map-field">
          <span>隔间密度</span>
          <select
            className="cad-map-select"
            value={density}
            disabled={busy}
            onChange={(e) => setDensity(e.target.value as ProceduralDensity)}
          >
            <option value="low">稀疏 · 大厅为主</option>
            <option value="medium">标准 · 均衡结构</option>
            <option value="high">密集 · 多隔间迂回</option>
          </select>
        </label>

        <label className="cad-map-field">
          <span>初始战争迷雾</span>
          <select
            className="cad-map-select"
            value={revealMode}
            disabled={busy}
            onChange={(e) => setRevealMode(e.target.value as ProceduralRevealMode)}
          >
            <option value="all">全亮（方便预览/修改）</option>
            <option value="entry">仅揭示入口扇区</option>
            <option value="none">全暗（跑团逐步开雾）</option>
          </select>
        </label>
      </div>

      <div className="cad-map-gen-toggles">
        <label className="cad-map-check">
          <input
            type="checkbox"
            checked={symmetric}
            disabled={busy}
            onChange={(e) => setSymmetric(e.target.checked)}
          />
          <span>轴对称构型</span>
        </label>
        <label className="cad-map-check">
          <input
            type="checkbox"
            checked={includeDoors}
            disabled={busy}
            onChange={(e) => setIncludeDoors(e.target.checked)}
          />
          <span>自动防爆门</span>
        </label>
        <label className="cad-map-check">
          <input
            type="checkbox"
            checked={includeStamps}
            disabled={busy}
            onChange={(e) => setIncludeStamps(e.target.checked)}
          />
          <span>设施图章</span>
        </label>
        <label className="cad-map-check">
          <input
            type="checkbox"
            checked={includeLabels}
            disabled={busy}
            onChange={(e) => setIncludeLabels(e.target.checked)}
          />
          <span>区域编号</span>
        </label>
      </div>

      <div className="cad-map-gen-footer">
        <span className="cad-map-inspector-meta">
          {activeMeta.multiFloor
            ? `将在当前蓝图生成 B1–B3（${gridW}×${gridH}），上下井道垂直对齐`
            : `写入当前楼层（${gridW}×${gridH}），支持 Ctrl+Z 撤销`}
        </span>
        <button
          type="button"
          className="cad-map-btn active"
          disabled={busy}
          onClick={() => void runGenerate()}
        >
          {busy
            ? "生成中…"
            : activeMeta.multiFloor
              ? "生成 3 层联动设施"
              : "生成并覆盖当前楼层"}
        </button>
      </div>
    </aside>
  );
}
