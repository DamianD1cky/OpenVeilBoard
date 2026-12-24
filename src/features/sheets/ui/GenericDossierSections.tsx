import { useState } from "react";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import { RichMarkdownView } from "../../../ui/RichMarkdownView";
import { ID_CARD_KINDS } from "../domain/idCard";
import type { SheetRollPayload } from "../domain/pluginRegistry";
import type {
  GenericAttributeItem,
  ModulePatchOp,
  SheetEnvelope,
} from "../domain/types";
import {
  GENERIC_MODULE_KEY,
  composeGenericRoll,
  type GenericNormalizeResult,
  validateAttributeFormula,
} from "../plugins/genericPluginCore";
import type { DossierBookItem } from "./DossierBookSpread";
import type { SheetMemberOption } from "./SheetDetailPanel";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";

function sortAttributes(
  items: Record<string, GenericAttributeItem> | undefined,
): GenericAttributeItem[] {
  if (!items) return [];
  return Object.values(items).sort(
    (left, right) =>
      left.sortOrder - right.sortOrder || left.id.localeCompare(right.id),
  );
}

function applySecretOps(
  rawModules: Record<string, unknown>,
  ops: ModulePatchOp[],
): Record<string, unknown> {
  const currentMod =
    rawModules[GENERIC_MODULE_KEY] &&
    typeof rawModules[GENERIC_MODULE_KEY] === "object" &&
    !Array.isArray(rawModules[GENERIC_MODULE_KEY])
      ? (rawModules[GENERIC_MODULE_KEY] as Record<string, unknown>)
      : {};
  const currentItems =
    currentMod.items &&
    typeof currentMod.items === "object" &&
    !Array.isArray(currentMod.items)
      ? { ...(currentMod.items as Record<string, Record<string, unknown>>) }
      : {};
  for (const op of ops) {
    const existing = currentItems[op.itemId];
    if (op.op === "upsert_item") {
      const prevV = typeof existing?.v === "number" ? existing.v : 0;
      currentItems[op.itemId] = {
        ...(existing ?? {}),
        ...op.fields,
        v: prevV + 1,
      };
    } else if (op.op === "remove_item") {
      delete currentItems[op.itemId];
    } else if (op.op === "delta_value" && existing) {
      const prevVal = typeof existing.value === "number" ? existing.value : 0;
      const prevV = typeof existing.v === "number" ? existing.v : 0;
      currentItems[op.itemId] = {
        ...existing,
        value: prevVal + op.delta,
        v: prevV + 1,
      };
    }
  }
  return {
    ...rawModules,
    [GENERIC_MODULE_KEY]: {
      ...currentMod,
      items: currentItems,
    },
  };
}

function makeAttrId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  return `attr_${slug || "item"}_${Date.now().toString(36).slice(-4)}`;
}

function resolveKindFilingMeta(sheet: SheetEnvelope): {
  stampCode: string;
  bureauTitle: string;
  subjectHeading: string;
  endorseStamp: string;
  isHazard: boolean;
} {
  if (sheet.kind === "danger") {
    return {
      stampCode: "RISK-04",
      bureauTitle: "ARCHIVE REGISTRY // HAZARD FILE",
      subjectHeading: "01 // CLASSIFIED THREAT RECORD",
      endorseStamp:
        sheet.visibility === "gm_only"
          ? "SEALED // 绝密风险"
          : "HAZARD // 警戒建档",
      isHazard: true,
    };
  }
  if (sheet.kind === "crew") {
    return {
      stampCode: "TEAM-02",
      bureauTitle: "ARCHIVE REGISTRY // SQUAD CHARTER",
      subjectHeading: "01 // REGISTERED CREW RECORD",
      endorseStamp: "ACTIVE // 团队共管",
      isHazard: false,
    };
  }
  if (sheet.kind === "npc") {
    return {
      stampCode: "NPC-03",
      bureauTitle: "ARCHIVE REGISTRY // CONTACT DOSSIER",
      subjectHeading: "01 // PERSON OF INTEREST",
      endorseStamp:
        sheet.visibility === "gm_only"
          ? "SEALED // 绝密封存"
          : "FILED // 关系建档",
      isHazard: false,
    };
  }
  return {
    stampCode: "PC-01",
    bureauTitle: "ARCHIVE REGISTRY // PERSONNEL FILE",
    subjectHeading: "01 // REGISTERED AGENT RECORD",
    endorseStamp:
      sheet.visibility === "gm_only"
        ? "SEALED // 绝密封存"
        : "FILED // 正式建档",
    isHazard: false,
  };
}

interface GenericAttributeLedgerProps {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  canEdit: boolean;
  isSecretMode: boolean;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
  onRoll: (payload: SheetRollPayload) => void;
}

function GenericPaperAttributeLedger({
  sheet,
  normalized,
  canEdit,
  isSecretMode,
  onPatchModule,
  onSaveSecretModules,
  onRoll,
}: GenericAttributeLedgerProps) {
  const [rollError, setRollError] = useState("");
  const isQuarantined =
    normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const editable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes?.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!editable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as
          | Record<string, unknown>
          | undefined) ?? {};
      void onSaveSecretModules(applySecretOps(secretModules, ops));
      return;
    }
    void onPatchModule(GENERIC_MODULE_KEY, ops);
  }

  function setItemValue(item: GenericAttributeItem, nextValue: number) {
    const clamped =
      typeof item.max === "number"
        ? Math.max(0, Math.min(item.max, nextValue))
        : nextValue;
    const delta = clamped - item.value;
    if (delta === 0) return;
    emitOps([{ op: "delta_value", itemId: item.id, delta }]);
  }

  function triggerRoll(item: GenericAttributeItem) {
    try {
      setRollError("");
      const virtualSheet = isSecretMode
        ? { ...sheet, modules: normalized.modules }
        : sheet;
      onRoll(composeGenericRoll(virtualSheet, { itemId: item.id }));
    } catch (cause) {
      setRollError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const trackItems = items.filter(
    (item) => typeof item.max === "number" && item.max > 0 && item.max <= 10,
  );
  const plaqueItems = items.filter(
    (item) => !(typeof item.max === "number" && item.max > 0 && item.max <= 10),
  );

  return (
    <section className="gen-form-section" aria-label="属性与掷骰">
      <div className="gen-form-bar">
        <span>SEC.02 // ATTRIBUTES &amp; DICE · 属性与掷骰</span>
        <em>点属性牌掷骰 · 点方格划记</em>
      </div>
      {rollError && (
        <p className="gen-form-inline-error" role="alert">
          {rollError}
        </p>
      )}
      <div className="gen-attr-ledger">
        {plaqueItems.length > 0 && (
          <div className="gen-stat-plaque-grid">
            {plaqueItems.map((item) => {
              const signed =
                typeof item.max === "number"
                  ? `${item.value}/${item.max}`
                  : item.value > 0
                    ? `+${item.value}`
                    : `${item.value}`;
              return (
                <div key={item.id} className="gen-stat-plaque">
                  <button
                    type="button"
                    className="gen-stat-plaque-roll"
                    title={`点击掷骰：${item.name}${item.diceFormula ? ` (${item.diceFormula})` : ""}`}
                    onClick={() => triggerRoll(item)}
                  >
                    <span className="gen-stat-plaque-name">{item.name}</span>
                    <strong className="gen-stat-plaque-val">{signed}</strong>
                    <span className="gen-stat-plaque-formula">
                      {item.diceFormula || "2d6+值"}
                    </span>
                  </button>
                  {editable && (
                    <div
                      className="gen-stat-plaque-adj"
                      aria-label={`微调 ${item.name}`}
                    >
                      <button
                        type="button"
                        className="gen-ink-step"
                        aria-label={`减少 ${item.name}`}
                        onClick={() => setItemValue(item, item.value - 1)}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="gen-ink-step"
                        aria-label={`增加 ${item.name}`}
                        onClick={() => setItemValue(item, item.value + 1)}
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {trackItems.length > 0 && (
          <div className="gen-track-list">
            {trackItems.map((item) => {
              const slots = Math.max(1, Math.min(10, item.max ?? 6));
              const val = Math.max(0, Math.min(slots, item.value));
              return (
                <div key={item.id} className="gen-track-row">
                  <button
                    type="button"
                    className="gen-track-roll-head"
                    title={`点击掷骰：${item.name}${item.diceFormula ? ` (${item.diceFormula})` : ""}`}
                    onClick={() => triggerRoll(item)}
                  >
                    <span className="gen-track-name">{item.name}</span>
                    <span className="gen-track-dice-hint" aria-hidden="true">
                      [ROLL]
                    </span>
                  </button>
                  <div
                    className="gen-track-boxes"
                    role="group"
                    aria-label={`${item.name} 刻度`}
                  >
                    {Array.from({ length: slots }, (_, idx) => {
                      const boxIndex = idx + 1;
                      const checked = val >= boxIndex;
                      return (
                        <button
                          key={boxIndex}
                          type="button"
                          className={`gen-ink-box${checked ? " is-marked" : ""}`}
                          disabled={!editable}
                          aria-pressed={checked}
                          aria-label={`${item.name} 第 ${boxIndex} 格`}
                          onClick={() => {
                            const nextVal =
                              val === boxIndex ? boxIndex - 1 : boxIndex;
                            setItemValue(item, nextVal);
                          }}
                        >
                          {checked && (
                            <svg viewBox="0 0 18 18" aria-hidden="true">
                              <path
                                d="M3 3.5L15 14.5M14.5 3L3.5 15"
                                stroke="currentColor"
                                strokeWidth="2.1"
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <span className="gen-track-readout">
                    {val}/{slots}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {items.length === 0 && (
          <p className="gen-form-empty">
            — 暂无属性条目，进入编辑页可新增数值牌或划记刻度轨 —
          </p>
        )}
      </div>
    </section>
  );
}

function GenericEditAttributesTable({
  sheet,
  normalized,
  canEdit,
  isSecretMode,
  onPatchModule,
  onSaveSecretModules,
}: Omit<GenericAttributeLedgerProps, "onRoll">) {
  const [newName, setNewName] = useState("");
  const [newValue, setNewValue] = useState("0");
  const [newMax, setNewMax] = useState("");
  const [newFormula, setNewFormula] = useState("");
  const [formError, setFormError] = useState("");

  const isQuarantined =
    normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const editable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes?.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!editable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as
          | Record<string, unknown>
          | undefined) ?? {};
      void onSaveSecretModules(applySecretOps(secretModules, ops));
      return;
    }
    void onPatchModule(GENERIC_MODULE_KEY, ops);
  }

  function handleAdd() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    let validatedFormula = "";
    try {
      validatedFormula = validateAttributeFormula(newFormula);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    setFormError("");
    const parsedVal = Number.parseInt(newValue.trim(), 10);
    const parsedMax = Number.parseInt(newMax.trim(), 10);
    const itemId = makeAttrId(trimmed);
    const fields: Record<string, unknown> = {
      id: itemId,
      name: trimmed,
      value: Number.isFinite(parsedVal) ? parsedVal : 0,
      sortOrder: items.length,
    };
    if (Number.isFinite(parsedMax) && parsedMax > 0) {
      fields.max = Math.min(20, parsedMax);
    }
    if (validatedFormula) {
      fields.diceFormula = validatedFormula;
    }
    emitOps([
      {
        op: "upsert_item",
        itemId,
        fields,
        expectedItemVersion: null,
      },
    ]);
    setNewName("");
    setNewValue("0");
    setNewMax("");
    setNewFormula("");
  }

  return (
    <section className="gen-form-section" aria-label="属性与掷骰修订">
      <div className="gen-form-bar">
        <span>SEC.02 // ATTRIBUTES · 属性与掷骰条目</span>
        <em>数值 / 上限 / 掷骰公式</em>
      </div>
      <div className="gen-edit-attr-list">
        {items.map((item) => (
          <div key={item.id} className="gen-edit-attr-row">
            <span className="gen-edit-attr-name">{item.name}</span>
            <input
              type="number"
              className="gen-line-input is-mini is-num"
              aria-label={`${item.name} 当前值`}
              defaultValue={item.value}
              disabled={!editable}
              onBlur={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (!Number.isFinite(parsed) || parsed === item.value) return;
                const clamped =
                  typeof item.max === "number"
                    ? Math.max(0, Math.min(item.max, parsed))
                    : parsed;
                if (clamped === item.value) return;
                emitOps([
                  {
                    op: "upsert_item",
                    itemId: item.id,
                    fields: { ...item, value: clamped },
                    expectedItemVersion: item.v,
                  },
                ]);
              }}
            />
            <span className="gen-edit-attr-cap">
              {typeof item.max === "number" ? `/${item.max}` : "无上限"}
            </span>
            <input
              type="text"
              className="gen-line-input is-mini"
              aria-label={`${item.name} 掷骰公式`}
              defaultValue={item.diceFormula ?? ""}
              placeholder="默认 2d6+值"
              disabled={!editable}
              onBlur={(event) => {
                const nextFormula = event.target.value.trim();
                if (nextFormula === (item.diceFormula ?? "")) return;
                let validatedFormula = "";
                try {
                  validatedFormula = validateAttributeFormula(nextFormula);
                } catch (cause) {
                  setFormError(
                    cause instanceof Error ? cause.message : String(cause),
                  );
                  return;
                }
                setFormError("");
                emitOps([
                  {
                    op: "upsert_item",
                    itemId: item.id,
                    fields: {
                      ...item,
                      diceFormula: validatedFormula || undefined,
                    },
                    expectedItemVersion: item.v,
                  },
                ]);
              }}
            />
            {editable && (
              <button
                type="button"
                className="gen-edit-attr-del"
                aria-label={`移除 ${item.name}`}
                onClick={() =>
                  emitOps([
                    {
                      op: "remove_item",
                      itemId: item.id,
                      expectedItemVersion: item.v,
                    },
                  ])
                }
              >
                ×
              </button>
            )}
          </div>
        ))}

        {editable && (
          <div className="gen-edit-attr-add">
            <input
              type="text"
              className="gen-line-input is-mini"
              placeholder="新增属性名"
              value={newName}
              maxLength={24}
              onChange={(event) => setNewName(event.target.value)}
            />
            <input
              type="number"
              className="gen-line-input is-mini is-num"
              placeholder="初值"
              aria-label="新增属性初值"
              value={newValue}
              onChange={(event) => setNewValue(event.target.value)}
            />
            <input
              type="text"
              className="gen-line-input is-mini is-cap"
              placeholder="上限"
              aria-label="新增属性上限"
              value={newMax}
              maxLength={2}
              onChange={(event) => setNewMax(event.target.value)}
            />
            <input
              type="text"
              className="gen-line-input is-mini"
              placeholder="公式(可选)"
              value={newFormula}
              maxLength={32}
              onChange={(event) => setNewFormula(event.target.value)}
            />
            <button
              type="button"
              className="gen-edit-attr-add-btn"
              disabled={!newName.trim()}
              onClick={handleAdd}
            >
              + 添加
            </button>
          </div>
        )}
        {formError && (
          <p className="gen-form-inline-error" role="alert">
            {formError}
          </p>
        )}
      </div>
    </section>
  );
}

export interface BuildGenericReadBookItemsOptions {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  systemLabel: string;
  characterName: string;
  subtitle: string;
  threatTag: string;
  serial: string;
  portraitUrl: string | null;
  intro: string;
  ownerName: string;
  canEdit: boolean;
  effectiveRole: string;
  readOnly: boolean;
  isSecretMode: boolean;
  gmNotes: string;
  issuedCardCount: number;
  onRequestEdit: () => void;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
  onRoll: (payload: SheetRollPayload) => void;
}

export function buildGenericReadBookItems(
  options: BuildGenericReadBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    normalized,
    systemLabel,
    characterName,
    subtitle,
    threatTag,
    serial,
    portraitUrl,
    intro,
    ownerName,
    canEdit,
    effectiveRole,
    readOnly,
    isSecretMode,
    gmNotes,
    issuedCardCount,
    onRequestEdit,
    onPatchModule,
    onSaveSecretModules,
    onRoll,
  } = options;

  const kindMeta = ID_CARD_KINDS[sheet.kind];
  const filing = resolveKindFilingMeta(sheet);
  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";

  return [
    {
      id: "gen-form-p1-identity",
      chapter: "档案登记 · 主表",
      node: (
        <article
          className={`gen-form-sheet is-left-page${filing.isHazard ? " is-hazard" : ""}`}
          aria-label="通用角色档案主表"
        >
          <div className="phys-dossier-page1-clip-clearance gen-form-masthead">
            <div className="gen-form-top-rule">
              <span className="gen-form-bureau">{filing.bureauTitle}</span>
              <span className="gen-form-docref">FORM {filing.stampCode}</span>
            </div>

            <div className="gen-form-subject-block">
              <div className="gen-form-subject-label">
                <span>{filing.subjectHeading}</span>
                <span className="gen-form-serial-box">FILE {serial}</span>
              </div>
              <h2
                className="phys-dossier-brief-name gen-form-subject-name"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                <span>{characterName}</span>
                {sheet.kind === "danger" && threatTag.trim() && (
                  <span className="gen-form-threat-badge">{threatTag}</span>
                )}
              </h2>
            </div>
          </div>

          <div className="gen-form-hero-grid">
            <div className="gen-form-photo-well">
              <div className="gen-form-photo-mount">
                <span className="gen-form-tape is-tl" aria-hidden="true" />
                <span className="gen-form-tape is-br" aria-hidden="true" />
                <div
                  className={`gen-form-photo-frame${portraitUrl ? "" : " is-empty"}`}
                >
                  {portraitUrl ? (
                    <img
                      src={portraitUrl}
                      alt={`${characterName} 档案证照`}
                      decoding="async"
                      draggable={false}
                    />
                  ) : (
                    <span className="gen-form-photo-empty">
                      AFFIX PHOTO
                      <br />
                      暂无立绘
                    </span>
                  )}
                  <TabletopCardLightLayer surface="light" />
                </div>
              </div>
              <span className="gen-form-photo-note">
                IDENTIFICATION PLATE // {filing.stampCode}
              </span>
            </div>

            <dl className="gen-form-ledger-grid">
              <div className="gen-ledger-cell is-full">
                <dt>DESIGNATION / 身份头衔</dt>
                <dd>{subtitle || kindMeta.label}</dd>
              </div>
              <div className="gen-ledger-cell">
                <dt>CLASS / 档案分类</dt>
                <dd>{kindMeta.label}</dd>
              </div>
              <div className="gen-ledger-cell">
                <dt>SYSTEM / 体系</dt>
                <dd>{systemLabel}</dd>
              </div>
              {sheet.kind === "danger" && (
                <div className="gen-ledger-cell is-full is-hazard-cell">
                  <dt>HAZARD TAG / 威胁等级</dt>
                  <dd>{threatTag.trim() || "— 未标定风险等级 —"}</dd>
                </div>
              )}
              <div className="gen-ledger-cell">
                <dt>CLEARANCE / 权限</dt>
                <dd>
                  {sheet.visibility === "gm_only" ? "GM 绝密" : "全队公开"}
                </dd>
              </div>
              <div className="gen-ledger-cell">
                <dt>CUSTODIAN / 归属</dt>
                <dd className={ownerName ? "" : "is-muted"}>
                  {ownerName ||
                    (sheet.kind === "crew" ? "团队共管" : "未分配")}
                </dd>
              </div>
              <div className="gen-ledger-cell is-full is-footnote">
                <dt>CARD SYNC</dt>
                <dd>自动同步至证件卡面 · 已签发 {issuedCardCount} 张</dd>
              </div>
            </dl>
          </div>

          <section
            className="gen-form-section is-grow"
            aria-label="档案正文与背景记录"
          >
            <div className="gen-form-bar">
              <span>SEC.01 // CASE SYNOPSIS · 档案正文与简介</span>
              {canEdit && <em>双击纸面批注</em>}
            </div>
            <div
              className="gen-ruled-paper is-grow"
              title={canEdit ? "双击进入编辑页" : undefined}
              onDoubleClick={() => {
                if (canEdit) onRequestEdit();
              }}
            >
              {intro.trim() ? (
                <RichMarkdownView text={intro} className="gen-typewriter-md" />
              ) : (
                <p className="gen-form-empty">
                  暂无档案正文说明，点击右上角「批注编辑」补充人物背景、线索或行动备注。
                </p>
              )}
            </div>
          </section>

          <section
            className="gen-form-endorsement"
            aria-label="档案室建档核准栏"
          >
            <div className="gen-endorse-cell">
              <span className="gen-endorse-k">ARCHIVE DESK / 建档室</span>
              <span className="gen-endorse-v">VEILBOARD · REGISTRY</span>
            </div>
            <div className="gen-endorse-cell">
              <span className="gen-endorse-k">FILING CODE / 条码</span>
              <span className="gen-endorse-barcode" aria-hidden="true">
                <i style={{ width: 2 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 3 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 2 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 3 }} />
                <i style={{ width: 2 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 2 }} />
                <i style={{ width: 3 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 2 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 2 }} />
              </span>
            </div>
            <div className="gen-endorse-cell is-sign">
              <span className="gen-endorse-k">STATUS / 核准印</span>
              <span
                className={`gen-endorse-stamp${filing.isHazard ? " is-hazard" : ""}`}
              >
                {filing.endorseStamp}
              </span>
            </div>
          </section>
        </article>
      ),
    },
    {
      id: "gen-form-p2-ledger",
      chapter: "属性掷骰 · 附页",
      pageBreakBefore: true,
      node: (
        <article
          className={`gen-form-sheet is-right-page${filing.isHazard ? " is-hazard" : ""}`}
          aria-label="通用档案属性与机密附页"
        >
          <GenericPaperAttributeLedger
            sheet={sheet}
            normalized={normalized}
            canEdit={canEdit}
            isSecretMode={isSecretMode}
            onPatchModule={onPatchModule}
            onSaveSecretModules={onSaveSecretModules}
            onRoll={onRoll}
          />

          {showGmAudit ? (
            <section
              className="gen-form-audit-slip is-grow"
              aria-label="GM 机密备注附页"
            >
              <div className="gen-form-audit-head">
                <span>SEC.03 // EYES ONLY · GM 机密备注</span>
                <em>CLASSIFIED · GM INTERNAL</em>
              </div>
              <div
                className="gen-ruled-paper is-audit is-grow"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                {gmNotes.trim() ? (
                  <RichMarkdownView
                    text={gmNotes}
                    className="gen-typewriter-md"
                  />
                ) : (
                  <p className="gen-form-empty">
                    暂无 GM 机密备注（仅主持人可见，进入编辑页可补录暗线弱点与幕后提示）。
                  </p>
                )}
              </div>
            </section>
          ) : (
            <section
              className="gen-form-section is-grow"
              aria-label="档案流转与外勤附记"
            >
              <div className="gen-form-bar">
                <span>SEC.03 // FIELD ADDENDUM · 档案流转记录</span>
                <em>{kindMeta.label}</em>
              </div>
              <div
                className="gen-ruled-paper is-grow"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                <p className="gen-form-addendum-line">
                  ▸ 归档编号：FILE {serial} · 体系：{systemLabel}
                </p>
                <p className="gen-form-addendum-line">
                  ▸ 签发证件：共 {issuedCardCount} 张（点击首页别针证件可直接进入 360° 观察）
                </p>
                <p className="gen-form-addendum-line">
                  ▸ 操作提示：点击上方属性牌立即投骰，点击刻度方格直接划记并同步全房。
                </p>
              </div>
            </section>
          )}

          <footer className="gen-form-colophon" aria-hidden="true">
            <span>VEILBOARD ARCHIVE BUREAU // FORM {filing.stampCode}</span>
            <span>FILE {serial}</span>
          </footer>
        </article>
      ),
    },
  ];
}

export interface BuildGenericEditBookItemsOptions {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  serial: string;
  draftName: string;
  draftSubtitle: string;
  draftThreatTag: string;
  draftIntro: string;
  draftGmNotes: string;
  gmNotesDirty: boolean;
  savingGmNotes: boolean;
  effectiveRole: string;
  readOnly: boolean;
  canEdit: boolean;
  isSecretMode: boolean;
  members: readonly SheetMemberOption[];
  onChangeName: (value: string) => void;
  onChangeSubtitle: (value: string) => void;
  onChangeThreatTag: (value: string) => void;
  onChangeIntro: (value: string) => void;
  onChangeGmNotes: (value: string) => void;
  onSaveCore: () => void;
  onSaveGmNotes: () => void;
  onAssignOwner: (userId: string | null) => void;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
}

export function buildGenericEditBookItems(
  options: BuildGenericEditBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    normalized,
    serial,
    draftName,
    draftSubtitle,
    draftThreatTag,
    draftIntro,
    draftGmNotes,
    gmNotesDirty,
    savingGmNotes,
    effectiveRole,
    readOnly,
    canEdit,
    isSecretMode,
    members,
    onChangeName,
    onChangeSubtitle,
    onChangeThreatTag,
    onChangeIntro,
    onChangeGmNotes,
    onSaveCore,
    onSaveGmNotes,
    onAssignOwner,
    onPatchModule,
    onSaveSecretModules,
  } = options;

  const filing = resolveKindFilingMeta(sheet);
  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";
  const canAssignOwner =
    effectiveRole === "gm" && !readOnly && sheet.kind === "pc";

  return [
    {
      id: "gen-edit-p1-identity",
      chapter: "修订 · 基础档案",
      node: (
        <article
          className={`gen-form-sheet is-left-page is-editing${filing.isHazard ? " is-hazard" : ""}`}
          aria-label="编辑通用档案基础信息"
        >
          <div className="phys-dossier-page1-clip-clearance gen-form-masthead">
            <div className="gen-form-top-rule">
              <span className="gen-form-bureau">
                ARCHIVE REVISION // {filing.stampCode}
              </span>
              <span className="gen-form-docref">自动同步至证件卡面</span>
            </div>
          </div>

          <section className="gen-form-section" aria-label="身份与归档字段">
            <div className="gen-form-bar">
              <span>01 // IDENTITY FIELDS · 身份与归档</span>
              <em>FILE {serial}</em>
            </div>
            <div className="gen-edit-grid">
              <label className="gen-edit-field">
                <span>档案名称</span>
                <input
                  type="text"
                  className="gen-line-input"
                  value={draftName}
                  maxLength={64}
                  onChange={(event) => onChangeName(event.target.value)}
                />
              </label>
              <label className="gen-edit-field">
                <span>身份 / 头衔</span>
                <input
                  type="text"
                  className="gen-line-input"
                  value={draftSubtitle}
                  maxLength={48}
                  placeholder="外勤调查员 / 关键线人 / 团队名称"
                  onChange={(event) => onChangeSubtitle(event.target.value)}
                />
              </label>
              {sheet.kind === "danger" && (
                <label className="gen-edit-field is-full">
                  <span>威胁标签</span>
                  <input
                    type="text"
                    className="gen-line-input"
                    value={draftThreatTag}
                    maxLength={48}
                    placeholder="高危 / 异常体 / 仪式源"
                    onChange={(event) => onChangeThreatTag(event.target.value)}
                  />
                </label>
              )}
              {canAssignOwner && (
                <label className="gen-edit-field is-full">
                  <span>归属成员</span>
                  <select
                    className="gen-line-input"
                    aria-label="归属成员"
                    value={sheet.ownerUserId ?? ""}
                    onChange={(event) =>
                      onAssignOwner(event.target.value || null)
                    }
                  >
                    <option value="">未分配（仅 GM 可编辑）</option>
                    {members.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </section>

          <section
            className="gen-form-section is-grow"
            aria-label="编辑档案正文"
          >
            <div className="gen-form-bar">
              <span>SEC.01 // CASE SYNOPSIS · 档案正文与简介</span>
              <em>输入 / 呼出排版命令</em>
            </div>
            <div className="gen-ruled-editor-wrap is-grow">
              <NotionNoteEditor
                className="phys-dossier-notion-editor gen-notion-editor"
                ariaLabel="档案正文与简介"
                role={effectiveRole === "gm" ? "gm" : "player"}
                value={draftIntro}
                maxLength={1200}
                fixedFloatingMenus
                placeholder="记录人物背景、线索关系、外勤经历… 输入 / 呼出标题、待办、列表与引用"
                onChange={onChangeIntro}
                onSave={onSaveCore}
              />
            </div>
          </section>
        </article>
      ),
    },
    {
      id: "gen-edit-p2-ledger",
      chapter: "修订 · 属性与机密",
      pageBreakBefore: true,
      node: (
        <article
          className={`gen-form-sheet is-right-page is-editing${filing.isHazard ? " is-hazard" : ""}`}
          aria-label="编辑通用档案属性与 GM 机密"
        >
          <GenericEditAttributesTable
            sheet={sheet}
            normalized={normalized}
            canEdit={canEdit}
            isSecretMode={isSecretMode}
            onPatchModule={onPatchModule}
            onSaveSecretModules={onSaveSecretModules}
          />

          {showGmAudit ? (
            <section
              className="gen-form-audit-slip is-grow"
              aria-label="编辑 GM 机密备注"
            >
              <div className="gen-form-audit-head">
                <span>
                  SEC.03 // EYES ONLY · GM 机密备注
                  {gmNotesDirty && (
                    <em className="gen-dirty-tag"> · 未保存</em>
                  )}
                </span>
                <button
                  type="button"
                  className={`gen-audit-save-btn${gmNotesDirty ? " is-dirty" : ""}`}
                  disabled={savingGmNotes}
                  onClick={onSaveGmNotes}
                >
                  {savingGmNotes ? "保存中…" : "保存机密"}
                </button>
              </div>
              <div className="gen-ruled-editor-wrap is-audit is-grow">
                <NotionNoteEditor
                  className="phys-dossier-notion-editor gen-notion-editor"
                  ariaLabel="GM 机密备注"
                  role="gm"
                  value={draftGmNotes}
                  maxLength={800}
                  fixedFloatingMenus
                  placeholder="暗线弱点、幕后动机或未公开提示… 输入 / 呼出命令"
                  onChange={onChangeGmNotes}
                  onSave={onSaveGmNotes}
                />
              </div>
            </section>
          ) : (
            <section
              className="gen-form-section is-grow"
              aria-label="修订说明"
            >
              <div className="gen-form-bar">
                <span>SEC.03 // FILING NOTES · 修订说明</span>
                <em>{filing.stampCode}</em>
              </div>
              <div className="gen-ruled-paper is-grow">
                <p className="gen-form-addendum-line">
                  ▸ 设置「上限（1–10）」的属性会自动排版为可划记刻度轨；留空上限则排版为点击投骰数值牌。
                </p>
                <p className="gen-form-addendum-line">
                  ▸ 名称、身份头衔与简介保存后会实时同步至本档案签发的所有证件卡面。
                </p>
              </div>
            </section>
          )}

          <footer className="gen-form-colophon" aria-hidden="true">
            <span>VEILBOARD ARCHIVE BUREAU // REVISION</span>
            <span>FILE {serial}</span>
          </footer>
        </article>
      ),
    },
  ];
}
