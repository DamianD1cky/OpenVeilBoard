import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import {
  COC_BACKGROUND_PILLARS,
  COC_DOSSIER_LONG_TEXT_MAX,
  COC_DOSSIER_SHORT_TEXT_MAX,
  COC_MAX_SKILLS,
  COC_MAX_WEAPONS,
  COC_STANDARD_SKILLS,
  COC_WEAPON_PRESETS,
  cloneCocDossier,
  computeCocSkillPointBudget,
  computeCocThresholds,
  computeCocWealth,
  DEFAULT_COC_DOSSIER,
  getCocAgeAdjustmentNote,
  normalizeCocDossier,
  type CocBackgroundPillarKey,
  type CocDossierData,
  type CocKeyConnectionKey,
  type CocWeaponEntry,
} from "../domain/cocDossier";
import {
  COC_CHARACTERISTICS,
  COC_PRESETS,
  COC_SHORT_TEXT_MAX_LENGTH,
  COC_STATUS_STAMPS,
  COC_TEXT_MAX_LENGTH,
  type CocDerivedStats,
  type CocIdCardDraft,
} from "../domain/cocIdCard";
import type { DossierBookItem } from "./DossierBookSpread";

type CocEditorTabId =
  | "identity"
  | "stats"
  | "skills"
  | "weapons"
  | "backstory"
  | "ledger";

export interface CocEditorIdentityFields {
  name: string;
  subtitle: string;
  intro: string;
  onChangeName: (value: string) => void;
  onChangeSubtitle: (value: string) => void;
  onChangeIntro: (value: string) => void;
  canAssignOwner?: boolean;
  ownerUserId?: string | null;
  members?: ReadonlyArray<{ userId: string; name: string }>;
  onAssignOwner?: (userId: string | null) => void;
}

function parseIntOrFallback(raw: string, fallback: number): number {
  if (raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

interface CocEditCommonProps {
  draftCoc: CocIdCardDraft;
  cocDerived: CocDerivedStats;
  onChangeDraftCoc: (updater: (prev: CocIdCardDraft) => CocIdCardDraft) => void;
  identityFields?: CocEditorIdentityFields;
  bookOnlyTab?: CocEditorTabId;
}

export function CocDossierEditSections({
  draftCoc,
  cocDerived,
  onChangeDraftCoc,
  identityFields,
  bookOnlyTab,
}: CocEditCommonProps) {
  const [activeTab, setActiveTab] = useState<CocEditorTabId>("identity");
  const currentTab: CocEditorTabId = bookOnlyTab ?? activeTab;
  const [selectedCatalogSkillId, setSelectedCatalogSkillId] = useState(
    COC_STANDARD_SKILLS[0]!.id,
  );
  const [customSkillName, setCustomSkillName] = useState("");
  const [customSkillBase, setCustomSkillBase] = useState(1);
  const [customSkillValue, setCustomSkillValue] = useState(40);

  const dossier = useMemo(
    () => normalizeCocDossier(draftCoc.dossier),
    [draftCoc.dossier],
  );
  const wealth = useMemo(
    () => computeCocWealth(dossier.creditRating, draftCoc.era),
    [dossier.creditRating, draftCoc.era],
  );
  const budget = useMemo(
    () => computeCocSkillPointBudget(draftCoc.stats),
    [draftCoc.stats],
  );
  const ageNote = useMemo(
    () => getCocAgeAdjustmentNote(draftCoc.age),
    [draftCoc.age],
  );

  function updateDossier(updater: (prev: CocDossierData) => CocDossierData) {
    onChangeDraftCoc((prev) => ({
      ...prev,
      dossier: updater(normalizeCocDossier(prev.dossier)),
    }));
  }

  function handleAddCatalogSkill() {
    const spec = COC_STANDARD_SKILLS.find(
      (item) => item.id === selectedCatalogSkillId,
    );
    if (!spec) return;
    updateDossier((prev) => {
      if (prev.skills.length >= COC_MAX_SKILLS) return prev;
      if (prev.skills.some((entry) => entry.id === spec.id)) return prev;
      return {
        ...prev,
        skills: [
          ...prev.skills,
          {
            id: spec.id,
            name: spec.name,
            base: spec.base,
            value: Math.max(spec.base, 40),
            checked: false,
          },
        ],
      };
    });
  }

  function handleAddCustomSkill() {
    const trimmed = customSkillName.trim().slice(0, 32);
    if (!trimmed) return;
    const safeBase = Math.max(0, Math.min(99, customSkillBase));
    const safeValue = Math.max(0, Math.min(99, customSkillValue));
    updateDossier((prev) => {
      if (prev.skills.length >= COC_MAX_SKILLS) return prev;
      return {
        ...prev,
        skills: [
          ...prev.skills,
          {
            id: `custom_${Date.now().toString(36)}_${prev.skills.length}`,
            name: trimmed,
            base: safeBase,
            value: safeValue,
            checked: false,
          },
        ],
      };
    });
    setCustomSkillName("");
  }

  function handleAddPresetWeapon(presetId: string) {
    const preset = COC_WEAPON_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    updateDossier((prev) => {
      if (prev.weapons.length >= COC_MAX_WEAPONS) return prev;
      return {
        ...prev,
        weapons: [
          ...prev.weapons,
          {
            ...preset.weapon,
            id: `${preset.id}_${Date.now().toString(36)}`,
          },
        ],
      };
    });
  }

  function handleAddBlankWeapon() {
    updateDossier((prev) => {
      if (prev.weapons.length >= COC_MAX_WEAPONS) return prev;
      return {
        ...prev,
        weapons: [
          ...prev.weapons,
          {
            id: `weapon_${Date.now().toString(36)}`,
            name: "自定义武器",
            skillName: "格斗（斗殴）",
            skillValue: 25,
            damage: "1D6",
            range: "接触",
            attacks: "1",
            ammo: "—",
            malfunction: "—",
          },
        ],
      };
    });
  }

  const editorTabs: Array<{
    id: CocEditorTabId;
    num: string;
    label: string;
    badge?: string;
  }> = [
    { id: "identity", num: "01", label: "身份与简介" },
    { id: "stats", num: "02", label: "属性与状态" },
    {
      id: "skills",
      num: "03",
      label: "调查员技能",
      badge: `${dossier.skills.length}`,
    },
    {
      id: "weapons",
      num: "04",
      label: "武器与战斗",
      badge: `${dossier.weapons.length}`,
    },
    { id: "backstory", num: "05", label: "背景故事" },
    { id: "ledger", num: "06", label: "资产与创伤" },
  ];

  return (
    <div
      className={`phys-coc-workbench${bookOnlyTab ? " phys-coc-workbench--book" : ""}`}
      data-coc-editor="true"
      data-coc-edit-tab={currentTab}
      style={
        {
          "--trpg-form-accent":
            draftCoc.era === "modern" ? "#234a73" : "#6e4b26",
        } as CSSProperties
      }
    >
      {!bookOnlyTab && (
        <nav
          className="phys-coc-edit-tabs"
          role="tablist"
          aria-label="CoC 7e 调查员档案编辑分页"
        >
          {editorTabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`phys-coc-edit-tab${selected ? " is-active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="phys-coc-edit-tab-num">{tab.num}</span>
                <span className="phys-coc-edit-tab-label">{tab.label}</span>
                {tab.badge !== undefined && (
                  <em className="phys-coc-edit-tab-badge">{tab.badge}</em>
                )}
              </button>
            );
          })}
        </nav>
      )}

      <div className="phys-coc-edit-stage" role="tabpanel">
        {currentTab === "identity" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--identity">
            <div className="phys-coc-toolbar-row">
              <div className="phys-coc-toolbar-group">
                <span className="phys-coc-toolbar-label">年代制式</span>
                {(
                  [
                    { era: "1920s", label: "1920s 经典" },
                    { era: "modern", label: "现代局证" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.era}
                    type="button"
                    className="phys-coc-pill-btn"
                    aria-pressed={draftCoc.era === item.era}
                    onClick={() =>
                      onChangeDraftCoc((prev) => ({ ...prev, era: item.era }))
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="phys-coc-toolbar-group">
                <span className="phys-coc-toolbar-label">模板快填</span>
                {COC_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="phys-coc-pill-btn"
                    onClick={() => {
                      onChangeDraftCoc((prev) => ({
                        enabled: true,
                        ...preset.draft,
                        era: prev.era,
                        stats: { ...preset.draft.stats },
                        stamps: { ...preset.draft.stamps },
                        dossier: preset.draft.dossier
                          ? cloneCocDossier(preset.draft.dossier)
                          : cloneCocDossier(DEFAULT_COC_DOSSIER),
                      }));
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {identityFields && (
              <div className="phys-coc-form-grid-2">
                <label className="phys-coc-field">
                  <span>姓名 · NAME</span>
                  <input
                    type="text"
                    aria-label="档案名称"
                    value={identityFields.name}
                    maxLength={60}
                    placeholder="输入调查员姓名…"
                    onChange={(event) =>
                      identityFields.onChangeName(event.target.value)
                    }
                  />
                </label>
                <label className="phys-coc-field">
                  <span>身份 / 头衔 · SUBTITLE</span>
                  <input
                    type="text"
                    aria-label="身份头衔"
                    value={identityFields.subtitle}
                    maxLength={32}
                    placeholder="例如：1920s 记者 · 迷之杂志社"
                    onChange={(event) =>
                      identityFields.onChangeSubtitle(event.target.value)
                    }
                  />
                </label>
              </div>
            )}

            <div className="phys-coc-form-grid-2">
              <label className="phys-coc-field">
                <span>调查员职业 · OCCUPATION</span>
                <input
                  type="text"
                  value={draftCoc.occupation}
                  maxLength={COC_TEXT_MAX_LENGTH}
                  placeholder="如 记者 · JOURNALIST"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      occupation: nextValue,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-field">
                <span>外文姓名 · LATIN NAME</span>
                <input
                  type="text"
                  value={draftCoc.latinName}
                  maxLength={COC_TEXT_MAX_LENGTH}
                  placeholder="如 HARVEY WALTERS"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      latinName: nextValue,
                    }));
                  }}
                />
              </label>
            </div>

            <div
              className={
                identityFields?.canAssignOwner
                  ? "phys-coc-form-grid-3"
                  : "phys-coc-form-grid-2"
              }
            >
              <label className="phys-coc-field">
                <span>性别 / 称谓 · GENDER</span>
                <input
                  type="text"
                  value={draftCoc.genderOrPronoun}
                  maxLength={COC_SHORT_TEXT_MAX_LENGTH}
                  placeholder="男 / MALE"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      genderOrPronoun: nextValue,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-field">
                <span>年龄 · AGE（15–99）</span>
                <input
                  type="number"
                  min={15}
                  max={99}
                  value={draftCoc.age}
                  onChange={(event) => {
                    const nextAge = parseIntOrFallback(
                      event.target.value,
                      draftCoc.age,
                    );
                    onChangeDraftCoc((prev) => ({ ...prev, age: nextAge }));
                  }}
                />
              </label>
              {identityFields?.canAssignOwner &&
                identityFields.onAssignOwner && (
                  <label className="phys-coc-field">
                    <span>归属玩家 · OWNER</span>
                    <select
                      aria-label="归属玩家"
                      value={identityFields.ownerUserId ?? ""}
                      onChange={(event) =>
                        identityFields.onAssignOwner?.(
                          event.target.value || null,
                        )
                      }
                    >
                      <option value="">未分配</option>
                      {(identityFields.members ?? []).map((member) => (
                        <option key={member.userId} value={member.userId}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
            </div>

            <div className="phys-coc-form-grid-2">
              <label className="phys-coc-field">
                <span>居住地 · RESIDENCE</span>
                <input
                  type="text"
                  value={draftCoc.residence}
                  maxLength={COC_TEXT_MAX_LENGTH}
                  placeholder="阿卡姆 · ARKHAM, MA"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      residence: nextValue,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-field">
                <span>出身地 · BIRTHPLACE</span>
                <input
                  type="text"
                  value={dossier.birthplace}
                  maxLength={COC_DOSSIER_SHORT_TEXT_MAX}
                  placeholder="如 波士顿 · BOSTON, MA"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    updateDossier((prev) => ({
                      ...prev,
                      birthplace: nextValue,
                    }));
                  }}
                />
              </label>
            </div>

            {identityFields && (
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>档案正文与人物简介 · INVESTIGATOR BIO（同步证件背面）</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor"
                  ariaLabel="人物简介编辑"
                  value={identityFields.intro}
                  maxLength={800}
                  fixedFloatingMenus
                  placeholder="记录调查员履历、外貌印象与核心动机… 输入 / 呼出指令"
                  onChange={(nextMarkdown) =>
                    identityFields.onChangeIntro(nextMarkdown)
                  }
                />
              </div>
            )}
          </div>
        )}

        {currentTab === "stats" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--stats">
            <div className="phys-coc-section-caption">
              <span>八维属性 · CHARACTERISTICS</span>
              <em>实时换算常规 / 困难（1/2）/ 极难（1/5）门槛</em>
            </div>
            <div className="phys-coc-stat-edit-grid">
              {COC_CHARACTERISTICS.map((charSpec) => {
                const val = draftCoc.stats[charSpec.key];
                const thresholds = computeCocThresholds(val);
                return (
                  <label
                    key={charSpec.key}
                    className="phys-coc-stat-edit-card"
                  >
                    <div className="phys-coc-stat-edit-head">
                      <b>{charSpec.label}</b>
                      <span>{charSpec.zh}</span>
                    </div>
                    <div className="phys-coc-stat-edit-body">
                      <input
                        type="number"
                        aria-label={`${charSpec.label} ${charSpec.zh}`}
                        min={5}
                        max={99}
                        value={val}
                        onChange={(event) => {
                          const nextStat = parseIntOrFallback(
                            event.target.value,
                            draftCoc.stats[charSpec.key],
                          );
                          onChangeDraftCoc((prev) => ({
                            ...prev,
                            stats: { ...prev.stats, [charSpec.key]: nextStat },
                          }));
                        }}
                      />
                      <div className="phys-coc-stat-edit-thresholds">
                        <span>
                          <small>1/2</small>
                          <b>{thresholds.hard}</b>
                        </span>
                        <span>
                          <small>1/5</small>
                          <b>{thresholds.extreme}</b>
                        </span>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="phys-coc-section-caption">
              <span>生命、理智与核心状态 · VITALS & STATUS</span>
              <em>
                重伤线 ≥ {cocDerived.majorWoundThreshold} · 单日不定性 ≥{" "}
                {cocDerived.dailyInsaneThreshold}
              </em>
            </div>
            <div className="phys-coc-vitals-edit-grid">
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>HP 生命值</span>
                  <em>上限 {cocDerived.hpMax}</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={cocDerived.hpMax}
                  value={draftCoc.hpCurrent}
                  onChange={(event) => {
                    const nextHp = parseIntOrFallback(
                      event.target.value,
                      draftCoc.hpCurrent,
                    );
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      hpCurrent: nextHp,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>SAN 理智值</span>
                  <em>上限 {cocDerived.sanMax}</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={cocDerived.sanMax}
                  value={draftCoc.sanCurrent}
                  onChange={(event) => {
                    const nextSan = parseIntOrFallback(
                      event.target.value,
                      draftCoc.sanCurrent,
                    );
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      sanCurrent: nextSan,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>MP 魔法值</span>
                  <em>上限 {cocDerived.mpMax}</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={cocDerived.mpMax}
                  value={draftCoc.mpCurrent}
                  onChange={(event) => {
                    const nextMp = parseIntOrFallback(
                      event.target.value,
                      draftCoc.mpCurrent,
                    );
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      mpCurrent: nextMp,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>LUCK 幸运</span>
                  <em>0–99</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={draftCoc.luck}
                  onChange={(event) => {
                    const nextLuck = parseIntOrFallback(
                      event.target.value,
                      draftCoc.luck,
                    );
                    onChangeDraftCoc((prev) => ({ ...prev, luck: nextLuck }));
                  }}
                />
              </label>
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>克苏鲁神话 CM</span>
                  <em>99-CM={cocDerived.sanMax}</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={draftCoc.mythos}
                  onChange={(event) => {
                    const nextMythos = parseIntOrFallback(
                      event.target.value,
                      draftCoc.mythos,
                    );
                    onChangeDraftCoc((prev) => ({
                      ...prev,
                      mythos: nextMythos,
                    }));
                  }}
                />
              </label>
              <label className="phys-coc-vital-edit-card">
                <div className="phys-coc-vital-edit-head">
                  <span>信用评级 CR</span>
                  <em>{wealth.tierZh}</em>
                </div>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={dossier.creditRating}
                  onChange={(event) => {
                    const nextCr = parseIntOrFallback(
                      event.target.value,
                      dossier.creditRating,
                    );
                    updateDossier((prev) => ({
                      ...prev,
                      creditRating: nextCr,
                    }));
                  }}
                />
              </label>
            </div>

            <div className="phys-coc-toolbar-row">
              <span className="phys-coc-toolbar-label">状态红戳</span>
              <div
                className="phys-coc-toolbar-group"
                role="group"
                aria-label="CoC 状态红戳"
              >
                {COC_STATUS_STAMPS.map((stamp) => {
                  const active = draftCoc.stamps[stamp.id];
                  return (
                    <button
                      key={stamp.id}
                      type="button"
                      className="phys-coc-pill-btn phys-coc-pill-btn--stamp"
                      aria-pressed={active}
                      onClick={() =>
                        onChangeDraftCoc((prev) => ({
                          ...prev,
                          stamps: {
                            ...prev.stamps,
                            [stamp.id]: !prev.stamps[stamp.id],
                          },
                        }))
                      }
                    >
                      {stamp.zh}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="phys-coc-derived-summary">
              <div className="phys-coc-derived-summary-row">
                <span>
                  MOV <b>{cocDerived.mov}</b>
                </span>
                <span>
                  体格{" "}
                  <b>
                    {cocDerived.build > 0
                      ? `+${cocDerived.build}`
                      : cocDerived.build}
                  </b>
                </span>
                <span>
                  伤害加值 <b>{cocDerived.db}</b>
                </span>
                <span>
                  基础闪避 <b>{cocDerived.dodge}%</b>
                </span>
                <span>
                  本职 EDU×4 = <b>{budget.eduX4Points}</b>
                </span>
                <span>
                  兴趣 INT×2 = <b>{budget.interestPoints}</b>
                </span>
              </div>
              <p className="phys-coc-age-note">{ageNote}</p>
            </div>
          </div>
        )}

        {currentTab === "skills" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--skills">
            <div className="phys-coc-skills-toolbar">
              <div className="phys-coc-skill-add-bar">
                <select
                  aria-label="选择 CoC 7e 标准技能"
                  className="phys-coc-select"
                  value={selectedCatalogSkillId}
                  onChange={(event) =>
                    setSelectedCatalogSkillId(event.target.value)
                  }
                >
                  {COC_STANDARD_SKILLS.map((spec) => (
                    <option key={spec.id} value={spec.id}>
                      {spec.name}（基础 {spec.base}%
                      {spec.modernOnly ? " · 现代" : ""}）
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="phys-coc-pill-btn"
                  onClick={handleAddCatalogSkill}
                >
                  + 添加标准技能
                </button>
                <span className="phys-coc-budget-pill">
                  {dossier.skills.length}/{COC_MAX_SKILLS} · 本职 EDU×4=
                  {budget.eduX4Points} / 兴趣 INT×2={budget.interestPoints}
                </span>
              </div>

              <div className="phys-coc-custom-skill-bar">
                <input
                  type="text"
                  placeholder="自定义 / 专攻技能（如 语言（拉丁语）、科学（法医学））"
                  value={customSkillName}
                  maxLength={32}
                  onChange={(event) => setCustomSkillName(event.target.value)}
                />
                <label className="phys-coc-mini-num">
                  <span>基础</span>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={customSkillBase}
                    onChange={(event) =>
                      setCustomSkillBase(
                        parseIntOrFallback(event.target.value, customSkillBase),
                      )
                    }
                  />
                </label>
                <label className="phys-coc-mini-num">
                  <span>技能值</span>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={customSkillValue}
                    onChange={(event) =>
                      setCustomSkillValue(
                        parseIntOrFallback(
                          event.target.value,
                          customSkillValue,
                        ),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="phys-coc-pill-btn"
                  onClick={handleAddCustomSkill}
                >
                  + 新增
                </button>
              </div>
            </div>

            {dossier.skills.length > 0 ? (
              <div className="phys-coc-skill-edit-scroll">
                <div className="phys-coc-skill-edit-grid">
                  {dossier.skills.map((skill, idx) => {
                    const thresholds = computeCocThresholds(skill.value);
                    return (
                      <div key={skill.id} className="phys-coc-skill-edit-row">
                        <button
                          type="button"
                          className={`phys-coc-skill-check-btn${skill.checked ? " is-on" : ""}`}
                          aria-pressed={skill.checked}
                          title="勾选本场成长标记"
                          onClick={() =>
                            updateDossier((prev) => ({
                              ...prev,
                              skills: prev.skills.map((item, itemIndex) =>
                                itemIndex === idx
                                  ? { ...item, checked: !item.checked }
                                  : item,
                              ),
                            }))
                          }
                        >
                          {skill.checked ? "✓" : ""}
                        </button>
                        <input
                          type="text"
                          aria-label={`技能名称 ${skill.name}`}
                          className="phys-coc-skill-edit-name"
                          value={skill.name}
                          maxLength={32}
                          onChange={(event) => {
                            const nextName = event.target.value;
                            updateDossier((prev) => ({
                              ...prev,
                              skills: prev.skills.map((item, itemIndex) =>
                                itemIndex === idx
                                  ? { ...item, name: nextName }
                                  : item,
                              ),
                            }));
                          }}
                        />
                        <input
                          type="number"
                          aria-label={`${skill.name} 技能值`}
                          className="phys-coc-skill-edit-val"
                          min={0}
                          max={99}
                          value={skill.value}
                          onChange={(event) => {
                            const nextVal = parseIntOrFallback(
                              event.target.value,
                              skill.value,
                            );
                            updateDossier((prev) => ({
                              ...prev,
                              skills: prev.skills.map((item, itemIndex) =>
                                itemIndex === idx
                                  ? { ...item, value: nextVal }
                                  : item,
                              ),
                            }));
                          }}
                        />
                        <span className="phys-coc-skill-edit-sub">
                          {thresholds.hard}/{thresholds.extreme}
                        </span>
                        <button
                          type="button"
                          className="phys-coc-row-remove"
                          aria-label={`移除技能 ${skill.name}`}
                          onClick={() =>
                            updateDossier((prev) => ({
                              ...prev,
                              skills: prev.skills.filter(
                                (_, itemIndex) => itemIndex !== idx,
                              ),
                            }))
                          }
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="phys-coc-empty-hint">
                尚未录入调查员技能，可从上方选择规则书标准技能或输入自定义专攻技能。
              </p>
            )}
          </div>
        )}

        {currentTab === "weapons" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--weapons">
            <div className="phys-coc-toolbar-row">
              <span className="phys-coc-toolbar-label">
                经典军械快填（{dossier.weapons.length}/{COC_MAX_WEAPONS}）
              </span>
              <div className="phys-coc-toolbar-group">
                {COC_WEAPON_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="phys-coc-pill-btn"
                    onClick={() => handleAddPresetWeapon(preset.id)}
                  >
                    + {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="phys-coc-pill-btn"
                  onClick={handleAddBlankWeapon}
                >
                  + 自定义武器
                </button>
              </div>
            </div>

            {dossier.weapons.length > 0 ? (
              <div className="phys-coc-weapon-edit-list">
                {dossier.weapons.map((weapon, idx) => {
                  const thresholds = computeCocThresholds(weapon.skillValue);
                  const patchWeapon = (patch: Partial<CocWeaponEntry>) =>
                    updateDossier((prev) => ({
                      ...prev,
                      weapons: prev.weapons.map((item, itemIndex) =>
                        itemIndex === idx ? { ...item, ...patch } : item,
                      ),
                    }));
                  return (
                    <div key={weapon.id} className="phys-coc-weapon-card">
                      <div className="phys-coc-weapon-card-top">
                        <label className="phys-coc-weapon-cell">
                          <span>武器名称</span>
                          <input
                            type="text"
                            aria-label="武器名"
                            placeholder="武器名称"
                            value={weapon.name}
                            maxLength={36}
                            onChange={(event) =>
                              patchWeapon({ name: event.target.value })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell">
                          <span>关联技能</span>
                          <input
                            type="text"
                            aria-label="武器技能名"
                            placeholder="技能名"
                            value={weapon.skillName}
                            maxLength={28}
                            onChange={(event) =>
                              patchWeapon({ skillName: event.target.value })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell phys-coc-weapon-cell--num">
                          <span>
                            技能% ({thresholds.hard}/{thresholds.extreme})
                          </span>
                          <input
                            type="number"
                            aria-label="武器技能值"
                            min={0}
                            max={99}
                            value={weapon.skillValue}
                            onChange={(event) =>
                              patchWeapon({
                                skillValue: parseIntOrFallback(
                                  event.target.value,
                                  weapon.skillValue,
                                ),
                              })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell">
                          <span>伤害公式</span>
                          <input
                            type="text"
                            aria-label="伤害"
                            placeholder="如 1D10"
                            value={weapon.damage}
                            maxLength={24}
                            onChange={(event) =>
                              patchWeapon({ damage: event.target.value })
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="phys-coc-row-remove phys-coc-weapon-remove"
                          aria-label={`移除武器 ${weapon.name}`}
                          onClick={() =>
                            updateDossier((prev) => ({
                              ...prev,
                              weapons: prev.weapons.filter(
                                (_, itemIndex) => itemIndex !== idx,
                              ),
                            }))
                          }
                        >
                          ×
                        </button>
                      </div>
                      <div className="phys-coc-weapon-card-meta">
                        <label className="phys-coc-weapon-cell">
                          <span>射程</span>
                          <input
                            type="text"
                            aria-label="射程"
                            placeholder="接触 / 15码"
                            value={weapon.range}
                            maxLength={20}
                            onChange={(event) =>
                              patchWeapon({ range: event.target.value })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell">
                          <span>每轮次数</span>
                          <input
                            type="text"
                            aria-label="每轮次数"
                            placeholder="1 / 1(3)"
                            value={weapon.attacks}
                            maxLength={12}
                            onChange={(event) =>
                              patchWeapon({ attacks: event.target.value })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell">
                          <span>装弹量</span>
                          <input
                            type="text"
                            aria-label="装弹量"
                            placeholder="6 / —"
                            value={weapon.ammo}
                            maxLength={12}
                            onChange={(event) =>
                              patchWeapon({ ammo: event.target.value })
                            }
                          />
                        </label>
                        <label className="phys-coc-weapon-cell">
                          <span>故障值</span>
                          <input
                            type="text"
                            aria-label="故障值"
                            placeholder="100 / —"
                            value={weapon.malfunction}
                            maxLength={12}
                            onChange={(event) =>
                              patchWeapon({ malfunction: event.target.value })
                            }
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="phys-coc-empty-hint">
                尚未登记武器。点击上方经典军械按钮即可一键添加（规则书默认徒手格斗为 1D3+DB）。
              </p>
            )}
          </div>
        )}

        {currentTab === "backstory" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--backstory">
            <div className="phys-coc-toolbar-row">
              <span className="phys-coc-toolbar-label">
                ★ 关键背景连接（受保护，被破坏失 1/1D6 SAN）
              </span>
              <div className="phys-coc-toolbar-group">
                {(
                  [
                    { key: "", label: "未指定" },
                    { key: "ideology", label: "★ 思想与信念" },
                    { key: "significantPeople", label: "★ 重要之人" },
                    { key: "meaningfulLocations", label: "★ 意义非凡之地" },
                    { key: "treasuredPossessions", label: "★ 宝贵之物" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key || "none"}
                    type="button"
                    className="phys-coc-pill-btn phys-coc-pill-btn--key"
                    aria-pressed={dossier.background.keyConnection === opt.key}
                    onClick={() =>
                      updateDossier((prev) => ({
                        ...prev,
                        background: {
                          ...prev.background,
                          keyConnection: opt.key as CocKeyConnectionKey,
                        },
                      }))
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="phys-coc-backstory-edit-grid">
              {COC_BACKGROUND_PILLARS.map((pillar) => {
                const isKey =
                  pillar.canBeKeyConnection &&
                  dossier.background.keyConnection === pillar.key;
                return (
                  <div
                    key={pillar.key}
                    className={`phys-coc-field phys-coc-field--textarea${isKey ? " is-key-connection" : ""}`}
                  >
                    <span>
                      {isKey ? "★ " : ""}
                      {pillar.zh} · {pillar.en}
                    </span>
                    <NotionNoteEditor
                      className="phys-dossier-notion-editor is-compact"
                      ariaLabel={pillar.zh}
                      value={dossier.background[pillar.key]}
                      maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                      fixedFloatingMenus
                      placeholder={`${pillar.placeholder}（输入 / 呼出指令）`}
                      onChange={(nextVal) => {
                        updateDossier((prev) => ({
                          ...prev,
                          background: {
                            ...prev.background,
                            [pillar.key as CocBackgroundPillarKey]: nextVal,
                          },
                        }));
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {currentTab === "ledger" && (
          <div className="phys-coc-edit-panel phys-coc-edit-panel--ledger">
            <div className="phys-coc-wealth-edit-strip">
              <label className="phys-coc-wealth-cr-box">
                <span>信用评级 CR</span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={dossier.creditRating}
                  onChange={(event) => {
                    const nextCr = parseIntOrFallback(
                      event.target.value,
                      dossier.creditRating,
                    );
                    updateDossier((prev) => ({
                      ...prev,
                      creditRating: nextCr,
                    }));
                  }}
                />
              </label>
              <div className="phys-coc-wealth-live-cells">
                <div>
                  <span>生活水平</span>
                  <strong>{wealth.tierZh}</strong>
                </div>
                <div>
                  <span>消费水平</span>
                  <strong>{wealth.spendingLevel}</strong>
                </div>
                <div>
                  <span>现金</span>
                  <strong>{wealth.cash}</strong>
                </div>
                <div>
                  <span>其他资产</span>
                  <strong>{wealth.assets}</strong>
                </div>
              </div>
              <label className="phys-coc-field phys-coc-wealth-note-field">
                <span>资产备注（房产 / 载具 / 投资）</span>
                <input
                  type="text"
                  value={dossier.assetsNotes}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  placeholder="如 纽约公寓租约、藏书与古董…"
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    updateDossier((prev) => ({
                      ...prev,
                      assetsNotes: nextValue,
                    }));
                  }}
                />
              </label>
            </div>

            <div className="phys-coc-backstory-edit-grid">
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>随身装备与物品 · GEAR & POSSESSIONS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="随身装备与物品"
                  value={dossier.gear}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="笔记本、手电筒、相机、急救包… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({ ...prev, gear: nextVal }));
                  }}
                />
              </div>
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>调查员同伴 · FELLOW INVESTIGATORS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="调查员同伴"
                  value={dossier.fellowInvestigators}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="同行队友姓名、职业与彼此关系… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({
                      ...prev,
                      fellowInvestigators: nextVal,
                    }));
                  }}
                />
              </div>
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>伤口与疤痕 · INJURIES & SCARS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="伤口与疤痕"
                  value={dossier.injuriesScars}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="记录重伤痕迹、手术疤痕与旧疾… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({
                      ...prev,
                      injuriesScars: nextVal,
                    }));
                  }}
                />
              </div>
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>恐惧症与躁狂症 · PHOBIAS & MANIAS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="恐惧症与躁狂症"
                  value={dossier.phobiasManias}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="记录疯狂症状、恐惧源与强迫症… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({
                      ...prev,
                      phobiasManias: nextVal,
                    }));
                  }}
                />
              </div>
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>神话典籍、法术与造物 · TOMES & SPELLS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="神话典籍、法术与造物"
                  value={dossier.mythosTomesSpells}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="记录已阅读的禁忌古籍、习得法术与神秘造物… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({
                      ...prev,
                      mythosTomesSpells: nextVal,
                    }));
                  }}
                />
              </div>
              <div className="phys-coc-field phys-coc-field--textarea">
                <span>第三类接触 · STRANGE ENCOUNTERS</span>
                <NotionNoteEditor
                  className="phys-dossier-notion-editor is-compact"
                  ariaLabel="第三类接触"
                  value={dossier.encounters}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  fixedFloatingMenus
                  placeholder="记录遭遇过的神话生物与异界现象… 输入 / 呼出指令"
                  onChange={(nextVal) => {
                    updateDossier((prev) => ({
                      ...prev,
                      encounters: nextVal,
                    }));
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const COC_BOOK_EDIT_PAGES: Array<{
  tab: CocEditorTabId;
  chapter: string;
  pageBreakBefore?: boolean;
}> = [
  { tab: "identity", chapter: "编辑 · 身份与年代" },
  { tab: "stats", chapter: "编辑 · 八维与状态", pageBreakBefore: true },
  { tab: "skills", chapter: "编辑 · 技能分配", pageBreakBefore: true },
  { tab: "weapons", chapter: "编辑 · 武器与战斗", pageBreakBefore: true },
  { tab: "backstory", chapter: "编辑 · 背景故事", pageBreakBefore: true },
  { tab: "ledger", chapter: "编辑 · 资产与创伤", pageBreakBefore: true },
];

export function buildCocEditBookItems({
  draftCoc,
  cocDerived,
  onChangeDraftCoc,
  identityFields,
}: Omit<CocEditCommonProps, "bookOnlyTab">): DossierBookItem[] {
  return COC_BOOK_EDIT_PAGES.map(({ tab, chapter, pageBreakBefore }) => ({
    id: `coc-edit-${tab}`,
    chapter,
    pageBreakBefore,
    node: (
      <CocDossierEditSections
        draftCoc={draftCoc}
        cocDerived={cocDerived}
        onChangeDraftCoc={onChangeDraftCoc}
        identityFields={identityFields}
        bookOnlyTab={tab}
      />
    ) as ReactNode,
  }));
}
