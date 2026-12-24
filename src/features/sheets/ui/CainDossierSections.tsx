import { useState, type CSSProperties } from "react";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import { RichMarkdownView } from "../../../ui/RichMarkdownView";
import {
  CAIN_AGENDA_MAX_LENGTH,
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  getCainBlasphemy,
  getCainCategoryTitle,
  type CainCategory,
  type CainIdCardDraft,
} from "../domain/cainIdCard";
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
import { preloadCainBlasphemyArt } from "./cainAssetPreload";
import {
  CAIN_DOSSIER_RED_NOTCHED_SEAL_URL,
  CAIN_DOSSIER_TEMERITY_STAMP_URL,
} from "./cainDossierAssets";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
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

function CainCastleStampMark() {
  return (
    <span className="cain-form-castle-mark" aria-hidden="true">
      <span className="cain-form-castle-box">c</span>
      <span className="cain-form-castle-word">CASTLE</span>
    </span>
  );
}

function CainCategoryScaleRow({
  category,
  interactive = false,
  onSelect,
}: {
  category: CainCategory;
  interactive?: boolean;
  onSelect?: (cat: CainCategory) => void;
}) {
  if (interactive && onSelect) {
    return (
      <div
        className="phys-cain-cat-grid cain-form-cat-grid"
        role="group"
        aria-label="选择能级 CAT I-VII"
      >
        {CAIN_CATEGORIES.map((cat) => {
          const active = cat === category;
          return (
            <button
              key={cat}
              type="button"
              className={`phys-cain-cat-btn cain-form-cat-btn${active ? " is-active" : ""}`}
              aria-pressed={active}
              title={`CAT ${cat} · ${getCainCategoryTitle(cat)}`}
              onClick={() => onSelect(cat)}
            >
              <svg
                className="phys-cain-cat-btn-tri cain-form-cat-tri"
                viewBox="0 0 28 24"
                aria-hidden="true"
              >
                <polygon points="14,1.5 26.5,22.5 1.5,22.5" strokeWidth="1.7" />
              </svg>
              <span className="phys-cain-cat-btn-num cain-form-cat-num">
                {cat}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="cain-form-cat-grid is-readonly"
      aria-label={`能级 CAT ${category}`}
    >
      {CAIN_CATEGORIES.map((cat) => {
        const active = cat === category;
        return (
          <span
            key={cat}
            className={`cain-form-cat-cell${active ? " is-active" : ""}`}
            title={`CAT ${cat} · ${getCainCategoryTitle(cat)}`}
          >
            <svg
              className="cain-form-cat-tri"
              viewBox="0 0 28 24"
              aria-hidden="true"
            >
              <polygon points="14,1.5 26.5,22.5 1.5,22.5" strokeWidth="1.65" />
            </svg>
            <span className="cain-form-cat-num">{cat}</span>
          </span>
        );
      })}
    </div>
  );
}

interface CainTelemetryTrackProps {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  canEdit: boolean;
  isSecretMode: boolean;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
  onRoll: (payload: SheetRollPayload) => void;
}

function CainTelemetryLedger({
  sheet,
  normalized,
  canEdit,
  isSecretMode,
  onPatchModule,
  onSaveSecretModules,
  onRoll,
}: CainTelemetryTrackProps) {
  const [rollError, setRollError] = useState("");
  const isQuarantined = normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const editable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes?.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!editable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as Record<string, unknown> | undefined) ??
        {};
      void onSaveSecretModules(applySecretOps(secretModules, ops));
      return;
    }
    void onPatchModule(GENERIC_MODULE_KEY, ops);
  }

  function setItemValue(item: GenericAttributeItem, nextValue: number) {
    const clamped =
      typeof item.max === "number"
        ? Math.max(0, Math.min(item.max, nextValue))
        : Math.max(0, nextValue);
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

  const stressItem = items.find((item) => item.id === "stress");
  const harmItem = items.find((item) => item.id === "harm");
  const afflictionItems = items.filter((item) =>
    item.id.startsWith("affliction_"),
  );
  const extraItems = items.filter(
    (item) =>
      item.id !== "stress" &&
      item.id !== "harm" &&
      !item.id.startsWith("affliction_"),
  );

  function renderBoxTrack(
    item: GenericAttributeItem,
    codeLabel: string,
    fallbackSlots = 6,
  ) {
    const slots =
      typeof item.max === "number" && item.max > 0 && item.max <= 10
        ? item.max
        : fallbackSlots;
    const isUncapped = typeof item.max !== "number";
    const val = Math.max(0, item.value);

    return (
      <div key={item.id} className="cain-track-row">
        <button
          type="button"
          className="cain-track-roll-head"
          title={`点击掷骰：${item.name}${item.diceFormula ? ` (${item.diceFormula})` : ""}`}
          onClick={() => triggerRoll(item)}
        >
          <span className="cain-track-code">{codeLabel}</span>
          <span className="cain-track-name">{item.name}</span>
          <span className="cain-track-dice-hint" aria-hidden="true">
            [ROLL]
          </span>
        </button>

        <div className="cain-track-boxes" role="group" aria-label={`${item.name} 刻度`}>
          {Array.from({ length: slots }, (_, idx) => {
            const boxIndex = idx + 1;
            const checked = val >= boxIndex;
            return (
              <button
                key={boxIndex}
                type="button"
                className={`cain-ink-box${checked ? " is-marked" : ""}${item.id === "stress" && boxIndex === slots ? " is-critical" : ""}`}
                disabled={!editable}
                aria-pressed={checked}
                aria-label={`${item.name} 第 ${boxIndex} 格`}
                onClick={() => {
                  const nextVal = val === boxIndex ? boxIndex - 1 : boxIndex;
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
          {isUncapped && editable && (
            <span className="cain-track-tally-adj">
              <button
                type="button"
                className="cain-tally-step"
                aria-label={`减少${item.name}`}
                disabled={val <= 0}
                onClick={() => setItemValue(item, val - 1)}
              >
                −
              </button>
              <button
                type="button"
                className="cain-tally-step"
                aria-label={`增加${item.name}`}
                onClick={() => setItemValue(item, val + 1)}
              >
                +
              </button>
            </span>
          )}
        </div>

        <span className="cain-track-readout">
          {typeof item.max === "number" ? `${val}/${item.max}` : `${val}`}
        </span>
      </div>
    );
  }

  return (
    <section className="cain-form-section" aria-label="属性与掷骰">
      <div className="cain-form-bar">
        <span>SEC.04 // FIELD TELEMETRY · 属性与掷骰</span>
        <em>点击方格划记 · 点项名掷骰</em>
      </div>
      {rollError && (
        <p className="cain-form-inline-error" role="alert">
          {rollError}
        </p>
      )}
      <div className="cain-telemetry-ledger">
        {stressItem && renderBoxTrack(stressItem, "STRESS", 6)}
        {harmItem && renderBoxTrack(harmItem, "HARM", 5)}

        {afflictionItems.length > 0 && (
          <div className="cain-afflictions-grid">
            {afflictionItems.map((item, index) => (
              <div key={item.id} className="cain-affliction-cell">
                <button
                  type="button"
                  className="cain-affliction-head"
                  title={`点击掷骰：${item.name}`}
                  onClick={() => triggerRoll(item)}
                >
                  <span className="cain-track-code">
                    AFF.0{index + 1}
                  </span>
                  <span className="cain-track-name">{item.name}</span>
                </button>
                <div
                  className="cain-affliction-boxes"
                  role="group"
                  aria-label={`${item.name} 刻度`}
                >
                  {Array.from(
                    {
                      length:
                        typeof item.max === "number" && item.max > 0
                          ? Math.min(6, item.max)
                          : 3,
                    },
                    (_, idx) => {
                      const boxIndex = idx + 1;
                      const checked = item.value >= boxIndex;
                      return (
                        <button
                          key={boxIndex}
                          type="button"
                          className={`cain-ink-box is-sm${checked ? " is-marked" : ""}`}
                          disabled={!editable}
                          aria-pressed={checked}
                          aria-label={`${item.name} 第 ${boxIndex} 格`}
                          onClick={() => {
                            const nextVal =
                              item.value === boxIndex ? boxIndex - 1 : boxIndex;
                            setItemValue(item, nextVal);
                          }}
                        >
                          {checked && (
                            <svg viewBox="0 0 18 18" aria-hidden="true">
                              <path
                                d="M3 3.5L15 14.5M14.5 3L3.5 15"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                        </button>
                      );
                    },
                  )}
                  <span className="cain-affliction-val">
                    {item.value}/{item.max ?? 3}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {extraItems.map((item, idx) =>
          renderBoxTrack(
            item,
            `EXT.${String(idx + 1).padStart(2, "0")}`,
            typeof item.max === "number" && item.max > 0 ? Math.min(8, item.max) : 5,
          ),
        )}

        {items.length === 0 && (
          <p className="cain-form-empty-line">— 暂无记录属性项 —</p>
        )}
      </div>
    </section>
  );
}

function CainEditAttributesTable({
  sheet,
  normalized,
  canEdit,
  isSecretMode,
  onPatchModule,
  onSaveSecretModules,
}: Omit<CainTelemetryTrackProps, "onRoll">) {
  const [newName, setNewName] = useState("");
  const [newFormula, setNewFormula] = useState("");
  const [newMax, setNewMax] = useState("");
  const [formError, setFormError] = useState("");

  const isQuarantined = normalized.quarantinedModules.includes(GENERIC_MODULE_KEY);
  const editable = canEdit && !isQuarantined;
  const items = sortAttributes(normalized.modules.generic_attributes?.items);

  function emitOps(ops: ModulePatchOp[]) {
    if (!editable) return;
    if (isSecretMode && onSaveSecretModules) {
      const secretModules =
        (sheet.secretOverlay?.secretModules as Record<string, unknown> | undefined) ??
        {};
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
    const parsedMax = Number.parseInt(newMax.trim(), 10);
    const itemId = makeAttrId(trimmed);
    const fields: Record<string, unknown> = {
      id: itemId,
      name: trimmed,
      value: 0,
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
    setNewFormula("");
    setNewMax("");
  }

  return (
    <section className="cain-form-section" aria-label="属性与掷骰修订">
      <div className="cain-form-bar">
        <span>SEC.04 // 属性与掷骰条目</span>
        <em>上限 / 公式</em>
      </div>
      <div className="cain-edit-attr-list">
        {items.map((item) => (
          <div key={item.id} className="cain-edit-attr-row">
            <span className="cain-edit-attr-name">{item.name}</span>
            <span className="cain-edit-attr-val">
              {item.value}
              {typeof item.max === "number" ? `/${item.max}` : ""}
            </span>
            <input
              type="text"
              className="cain-line-input is-mini"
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
                className="cain-edit-attr-del"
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
          <div className="cain-edit-attr-add">
            <input
              type="text"
              className="cain-line-input is-mini"
              placeholder="新增属性名"
              value={newName}
              maxLength={24}
              onChange={(event) => setNewName(event.target.value)}
            />
            <input
              type="text"
              className="cain-line-input is-mini is-cap"
              placeholder="上限"
              value={newMax}
              maxLength={2}
              onChange={(event) => setNewMax(event.target.value)}
            />
            <input
              type="text"
              className="cain-line-input is-mini"
              placeholder="公式(可选)"
              value={newFormula}
              maxLength={32}
              onChange={(event) => setNewFormula(event.target.value)}
            />
            <button
              type="button"
              className="cain-edit-attr-add-btn"
              disabled={!newName.trim()}
              onClick={handleAdd}
            >
              + 添加
            </button>
          </div>
        )}
        {formError && (
          <p className="cain-form-inline-error" role="alert">
            {formError}
          </p>
        )}
      </div>
    </section>
  );
}

export interface BuildCainReadBookItemsOptions {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  characterName: string;
  subtitle: string;
  serial: string;
  portraitUrl: string | null;
  intro: string;
  ownerName: string;
  cain: CainIdCardDraft;
  canEdit: boolean;
  effectiveRole: string;
  readOnly: boolean;
  isSecretMode: boolean;
  gmNotes: string;
  onRequestEdit: () => void;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
  onRoll: (payload: SheetRollPayload) => void;
}

export function buildCainReadBookItems(
  options: BuildCainReadBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    normalized,
    characterName,
    subtitle,
    serial,
    portraitUrl,
    intro,
    ownerName,
    cain,
    canEdit,
    effectiveRole,
    readOnly,
    isSecretMode,
    gmNotes,
    onRequestEdit,
    onPatchModule,
    onSaveSecretModules,
    onRoll,
  } = options;

  const blasphemy = getCainBlasphemy(cain.blasphemy);
  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";

  return [
    {
      id: "cain-form-p1-main",
      chapter: "FORM C664 · 驱魔人主表",
      node: (
        <article className="cain-form-sheet is-left-page" aria-label="CAIN 驱魔人档案主表">
          <div className="phys-dossier-page1-clip-clearance cain-form-masthead">
            <div className="cain-form-top-rule">
              <CainCastleStampMark />
              <span className="cain-form-docref">
                FORM C664 // REV 1.3 · PERSONNEL FILE
              </span>
            </div>

            <div className="cain-form-subject-block">
              <div className="cain-form-subject-label">
                <span>01 // REGISTERED EXORCIST</span>
                <span className="cain-form-xid-box">XID {serial}</span>
              </div>
              <h2
                className="phys-dossier-brief-name cain-form-subject-name"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                <span>{characterName}</span>
                {cain.latinName && (
                  <span className="cain-form-latin-name">{cain.latinName}</span>
                )}
              </h2>
            </div>
          </div>

          <div className="cain-form-hero-grid">
            <div className="cain-form-photo-well">
              <div className="cain-form-photo-mount">
                <span className="cain-form-tape is-tl" aria-hidden="true" />
                <span className="cain-form-tape is-br" aria-hidden="true" />
                <div
                  className={`cain-form-photo-frame${portraitUrl ? "" : " is-empty"}`}
                >
                  {portraitUrl ? (
                    <img
                      src={portraitUrl}
                      alt={`${characterName} 档案证照`}
                      decoding="async"
                      draggable={false}
                    />
                  ) : (
                    <span className="cain-form-photo-empty">
                      AFFIX PHOTO
                      <br />
                      NO PORTRAIT
                    </span>
                  )}
                  <TabletopCardLightLayer surface="light" />
                </div>
                <img
                  className="cain-form-photo-seal"
                  src={CAIN_DOSSIER_RED_NOTCHED_SEAL_URL}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
              </div>
              <span className="cain-form-photo-note">
                DO NOT COVER EYES WHEN AFFIXING
              </span>
            </div>

            <dl className="cain-form-ledger-grid">
              <div className="cain-ledger-cell is-full">
                <dt>DESIGNATION / 身份头衔</dt>
                <dd>{subtitle || "驱魔人 · 城堡部认证"}</dd>
              </div>
              <div className="cain-ledger-cell is-full">
                <dt>AGENDA / 个人议程</dt>
                <dd className={cain.agenda ? "" : "is-muted"}>
                  {cain.agenda || "— UNASSIGNED —"}
                </dd>
              </div>
              <div className="cain-ledger-cell">
                <dt>CLEARANCE / 权限</dt>
                <dd>
                  {sheet.visibility === "gm_only" ? "GM 绝密" : "全队公开"}
                </dd>
              </div>
              <div className="cain-ledger-cell">
                <dt>OPERATOR / 归属</dt>
                <dd className={ownerName ? "" : "is-muted"}>
                  {ownerName || "未分配"}
                </dd>
              </div>
              <div className="cain-ledger-cell is-full is-footnote">
                <dt>CARD SYNC</dt>
                <dd>自动同步至证件卡面 · DOCREF XX0015</dd>
              </div>
            </dl>
          </div>

          <section className="cain-form-section" aria-label="能级评级">
            <div className="cain-form-bar">
              <span>SEC.02 // CATEGORY RATING SYSTEM</span>
              <strong>
                CAT {cain.category} · {getCainCategoryTitle(cain.category)}
              </strong>
            </div>
            <div className="cain-form-cat-box">
              <CainCategoryScaleRow category={cain.category} />
            </div>
          </section>

          <section className="cain-form-section" aria-label="主显亵渎">
            <div className="cain-form-bar">
              <span>SEC.03 // REGISTERED BLASPHEMY</span>
              <em>
                {blasphemy.source} · P.{blasphemy.page}
              </em>
            </div>
            <div className="cain-form-blsph-box">
              <div className="cain-form-blsph-etch">
                <span className="cain-form-blsph-roman">{blasphemy.roman}</span>
                <img
                  src={CAIN_OBSIDIAN_ASSETS[blasphemy.id].thumb}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                />
              </div>
              <div className="cain-form-blsph-copy">
                <div className="cain-form-blsph-title">
                  <strong>{blasphemy.zh}</strong>
                  <span>{blasphemy.en}</span>
                </div>
                <p className="cain-form-blsph-desc">{blasphemy.ability}</p>
                <span className="cain-form-blsph-foot">
                  PSYCHIC TELEMETRY VERIFIED // CLEARED FOR FIELD DEPLOYMENT
                </span>
              </div>
            </div>
          </section>

          <section
            className="cain-form-endorsement"
            aria-label="城堡部建档核准栏"
          >
            <div className="cain-endorse-cell">
              <span className="cain-endorse-k">DIRECTORATE / 签发部门</span>
              <span className="cain-endorse-v">CASTLE · EXORCIST BUREAU</span>
            </div>
            <div className="cain-endorse-cell">
              <span className="cain-endorse-k">REGISTRY CODE / 归档条码</span>
              <span className="cain-endorse-barcode" aria-hidden="true">
                <i style={{ width: 2 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 3 }} />
                <i style={{ width: 1 }} />
                <i style={{ width: 2 }} />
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
              </span>
            </div>
            <div className="cain-endorse-cell is-sign">
              <span className="cain-endorse-k">FIELD CLEARANCE / 状态</span>
              <span className="cain-endorse-stamp">ACTIVE // 现役核准</span>
            </div>
          </section>
        </article>
      ),
    },
    {
      id: "cain-form-p2-telemetry",
      chapter: "外勤状态与记录",
      pageBreakBefore: true,
      node: (
        <article className="cain-form-sheet is-right-page" aria-label="CAIN 外勤与背景记录">
          <CainTelemetryLedger
            sheet={sheet}
            normalized={normalized}
            canEdit={canEdit}
            isSecretMode={isSecretMode}
            onPatchModule={onPatchModule}
            onSaveSecretModules={onSaveSecretModules}
            onRoll={onRoll}
          />

          <section
            className="cain-form-section is-grow"
            aria-label="档案正文与背景记录"
          >
            <div className="cain-form-bar">
              <span>SEC.05 // BIOGRAPHICAL BRIEF · 档案正文与背景记录</span>
              {canEdit && <em>双击纸面批注</em>}
            </div>
            <div
              className="cain-ruled-paper is-grow"
              title={canEdit ? "双击进入编辑页" : undefined}
              onDoubleClick={() => {
                if (canEdit) onRequestEdit();
              }}
            >
              {intro.trim() ? (
                <RichMarkdownView text={intro} className="cain-typewriter-md" />
              ) : (
                <p className="cain-form-empty-line">
                  暂无外勤档案背景说明，点击右上角「批注编辑」补充人物经历。
                </p>
              )}
            </div>
          </section>

          {showGmAudit && (
            <section
              className="cain-form-audit-slip"
              aria-label="GM 机密备注附页"
            >
              <img
                className="cain-form-audit-stamp"
                src={CAIN_DOSSIER_TEMERITY_STAMP_URL}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <div className="cain-form-audit-head">
                <span>SEC.06 // EYES ONLY · GM 机密备注</span>
                <em>CLASSIFIED · CASTLE INTERNAL</em>
              </div>
              <div
                className="cain-ruled-paper is-audit"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                {gmNotes.trim() ? (
                  <RichMarkdownView
                    text={gmNotes}
                    className="cain-typewriter-md"
                  />
                ) : (
                  <p className="cain-form-empty-line">
                    暂无 GM 机密备注（仅主持人可见，进入编辑页可补录暗线提示）。
                  </p>
                )}
              </div>
            </section>
          )}

          <footer className="cain-form-colophon" aria-hidden="true">
            <CainCastleStampMark />
            <span>AS ABOVE, SO BELOW // DOCREF XX0015</span>
          </footer>
        </article>
      ),
    },
  ];
}

export interface BuildCainEditBookItemsOptions {
  sheet: SheetEnvelope;
  normalized: GenericNormalizeResult;
  serial: string;
  draftName: string;
  draftSubtitle: string;
  draftIntro: string;
  draftCain: CainIdCardDraft;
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
  onChangeIntro: (value: string) => void;
  onChangeDraftCain: (
    updater: (prev: CainIdCardDraft) => CainIdCardDraft,
  ) => void;
  onChangeGmNotes: (value: string) => void;
  onSaveCore: () => void;
  onSaveGmNotes: () => void;
  onAssignOwner: (userId: string | null) => void;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void>;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void>;
}

export function buildCainEditBookItems(
  options: BuildCainEditBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    normalized,
    serial,
    draftName,
    draftSubtitle,
    draftIntro,
    draftCain,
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
    onChangeIntro,
    onChangeDraftCain,
    onChangeGmNotes,
    onSaveCore,
    onSaveGmNotes,
    onAssignOwner,
    onPatchModule,
    onSaveSecretModules,
  } = options;

  const selectedBlasphemy = getCainBlasphemy(draftCain.blasphemy);
  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";
  const canAssignOwner =
    effectiveRole === "gm" && !readOnly && sheet.kind === "pc";

  return [
    {
      id: "cain-edit-p1-identity",
      chapter: "修订 · 基本档案与属性",
      node: (
        <article
          className="cain-form-sheet is-left-page is-editing"
          aria-label="CAIN 基本档案修订"
        >
          <div className="phys-dossier-page1-clip-clearance cain-form-masthead">
            <div className="cain-form-top-rule">
              <CainCastleStampMark />
              <span className="cain-form-docref">
                REV. MODE // XID {serial} · 同步卡面
              </span>
            </div>
            <span className="sr-only">自动同步至证件卡面</span>

            <div className="cain-edit-fields-grid">
              <label className="cain-line-field">
                <span>01 // 姓名 NAME</span>
                <input
                  type="text"
                  className="cain-line-input is-title"
                  value={draftName}
                  maxLength={80}
                  placeholder="角色姓名"
                  onChange={(event) => onChangeName(event.target.value)}
                />
              </label>
              <label className="cain-line-field">
                <span>身份头衔 DESIGNATION</span>
                <input
                  type="text"
                  className="cain-line-input"
                  value={draftSubtitle}
                  maxLength={80}
                  placeholder="如：驱魔人 · 城堡部认证"
                  onChange={(event) => onChangeSubtitle(event.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="cain-edit-fields-grid is-three">
            <label className="cain-line-field">
              <span>外文代号 LATIN</span>
              <input
                type="text"
                className="cain-line-input is-mono"
                value={draftCain.latinName}
                maxLength={CAIN_LATIN_NAME_MAX_LENGTH}
                placeholder="VAN HELSING"
                onChange={(event) => {
                  const next = event.target.value;
                  onChangeDraftCain((prev) => ({ ...prev, latinName: next }));
                }}
              />
            </label>
            <label className="cain-line-field">
              <span>个人议程 AGENDA</span>
              <input
                type="text"
                className="cain-line-input"
                value={draftCain.agenda}
                maxLength={CAIN_AGENDA_MAX_LENGTH}
                placeholder="如：独行者 LONER"
                onChange={(event) => {
                  const next = event.target.value;
                  onChangeDraftCain((prev) => ({ ...prev, agenda: next }));
                }}
              />
            </label>
            {canAssignOwner ? (
              <label className="cain-line-field">
                <span>归属玩家 OPERATOR</span>
                <select
                  className="cain-line-select"
                  value={sheet.ownerUserId ?? ""}
                  onChange={(event) =>
                    onAssignOwner(event.target.value || null)
                  }
                >
                  <option value="">未分配</option>
                  {members.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.name}
                      {member.role === "gm" ? " (GM)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="cain-line-field">
                <span>规则体系 SYSTEM</span>
                <span className="cain-line-static">CAIN 驱魔人</span>
              </div>
            )}
          </div>

          <section
            className="cain-form-section is-grow"
            aria-label="人物简介与背景修订"
          >
            <div className="cain-form-bar">
              <span>SEC.05 // BIOGRAPHICAL BRIEF · 人物简介与背景</span>
              <em>支持 / 斜杠排版指令</em>
            </div>
            <NotionNoteEditor
              className="phys-dossier-notion-editor cain-ruled-editor is-grow"
              ariaLabel="人物简介编辑"
              role={effectiveRole}
              value={draftIntro}
              maxLength={800}
              fixedFloatingMenus
              placeholder="输入人物体貌特征、经历与档案记录… 键入 / 呼出排版指令"
              onChange={onChangeIntro}
              onSave={onSaveCore}
            />
          </section>

          <CainEditAttributesTable
            sheet={sheet}
            normalized={normalized}
            canEdit={canEdit}
            isSecretMode={isSecretMode}
            onPatchModule={onPatchModule}
            onSaveSecretModules={onSaveSecretModules}
          />
        </article>
      ),
    },
    {
      id: "cain-edit-p2-rules",
      chapter: "修订 · 能级与亵渎",
      pageBreakBefore: true,
      node: (
        <article
          className="cain-form-sheet is-right-page is-editing"
          aria-label="CAIN 规则参数修订"
        >
          <section className="cain-form-section" aria-label="能级选择">
            <div className="cain-form-bar">
              <span>SEC.02 // CATEGORY RATING SYSTEM</span>
              <strong>
                CAT {draftCain.category} ·{" "}
                {getCainCategoryTitle(draftCain.category)}
              </strong>
            </div>
            <div className="cain-form-cat-box">
              <CainCategoryScaleRow
                category={draftCain.category}
                interactive
                onSelect={(cat) =>
                  onChangeDraftCain((prev) => ({ ...prev, category: cat }))
                }
              />
            </div>
          </section>

          <section className="cain-form-section" aria-label="主显亵渎印鉴名录">
            <div className="cain-form-bar">
              <span>SEC.03 // REGISTERED BLASPHEMY · 主显亵渎</span>
              <strong>
                {selectedBlasphemy.roman} {selectedBlasphemy.zh} ·{" "}
                {selectedBlasphemy.en}
              </strong>
            </div>
            <div
              className="cain-blsph-directory"
              role="group"
              aria-label="选择主显亵渎印鉴"
            >
              {CAIN_BLASPHEMIES.map((item) => {
                const active = item.id === selectedBlasphemy.id;
                const obsidianMode = draftCain.variant === "obsidian";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`cain-blsph-cell${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    title={`${item.roman} ${item.zh} ${item.en}：${item.ability}（${item.source} p.${item.page}）`}
                    style={
                      {
                        "--cain-item-accent": obsidianMode
                          ? item.obsidian.accent
                          : item.accent,
                      } as CSSProperties
                    }
                    onClick={() =>
                      onChangeDraftCain((prev) => ({
                        ...prev,
                        blasphemy: item.id,
                      }))
                    }
                    onMouseEnter={() =>
                      preloadCainBlasphemyArt(item.id, obsidianMode)
                    }
                    onFocus={() =>
                      preloadCainBlasphemyArt(item.id, obsidianMode)
                    }
                  >
                    <span className="cain-blsph-cell-roman">{item.roman}</span>
                    <img
                      className="cain-blsph-cell-etch"
                      src={CAIN_OBSIDIAN_ASSETS[item.id].thumb}
                      alt=""
                      decoding="async"
                      draggable={false}
                    />
                    <span className="cain-blsph-cell-names">
                      <strong>{item.zh}</strong>
                      <span>{item.en}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {showGmAudit && (
            <section
              className="cain-form-audit-slip is-editing is-grow"
              aria-label="GM 机密备注附页"
            >
              <img
                className="cain-form-audit-stamp"
                src={CAIN_DOSSIER_TEMERITY_STAMP_URL}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
              <div className="cain-form-audit-head">
                <span>
                  SEC.06 // EYES ONLY · GM 机密备注
                  {gmNotesDirty ? " (未保存)" : ""}
                </span>
                {gmNotesDirty && (
                  <button
                    type="button"
                    className="cain-audit-save-link"
                    disabled={savingGmNotes}
                    onClick={onSaveGmNotes}
                  >
                    {savingGmNotes ? "封存中…" : "[ 封存机密 ]"}
                  </button>
                )}
              </div>
              <NotionNoteEditor
                className="phys-dossier-notion-editor cain-ruled-editor is-compact"
                ariaLabel="GM 机密备注"
                role={effectiveRole}
                value={draftGmNotes}
                maxLength={800}
                fixedFloatingMenus
                placeholder="暗线弱点、幕后动机或未公开提示… 键入 / 呼出排版指令"
                onChange={onChangeGmNotes}
                onSave={onSaveGmNotes}
              />
            </section>
          )}

          <footer className="cain-form-colophon" aria-hidden="true">
            <CainCastleStampMark />
            <span>REVISION FORM C664 // AUTO-SYNC ENABLED</span>
          </footer>
        </article>
      ),
    },
  ];
}
