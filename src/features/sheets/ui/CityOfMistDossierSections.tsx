import { useMemo, useState, type ReactNode } from "react";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import { RichMarkdownView } from "../../../ui/RichMarkdownView";
import {
  CITY_OF_MIST_CORE_MOVES,
  CITY_OF_MIST_EVOLUTION_MOMENTS,
  CITY_OF_MIST_LOGOS_TYPES,
  CITY_OF_MIST_MAX_BONDS,
  CITY_OF_MIST_MAX_CASE_PINS,
  CITY_OF_MIST_MAX_CLUES,
  CITY_OF_MIST_MAX_JUICE,
  CITY_OF_MIST_MAX_NEMESES,
  CITY_OF_MIST_MAX_STATUSES,
  CITY_OF_MIST_MAX_STORY_TAGS,
  CITY_OF_MIST_MAX_TAGS_PER_THEME,
  CITY_OF_MIST_MAX_THEMES,
  CITY_OF_MIST_MAX_WEAKNESSES_PER_THEME,
  CITY_OF_MIST_MYTHOS_TYPES,
  cloneCityOfMistDossier,
  computeCityOfMistAwakening,
  computeCityOfMistRollPower,
  createStarterThemeCard,
  formatSignedPower,
  getCityOfMistThemeTypeOption,
  normalizeCityOfMistDossier,
  type CityOfMistCoreMoveId,
  type CityOfMistDossierData,
  type CityOfMistThemeCard,
  type CityOfMistThemeCategory,
  type CityOfMistThemeType,
} from "../domain/cityOfMistDossier";
import {
  buildLanceSullivanDossierInput,
  buildShenZhiweiDossierInput,
} from "../domain/characterPresets";
import type { SheetRollPayload } from "../domain/pluginRegistry";
import type { DossierBookItem } from "./DossierBookSpread";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";

function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function CityOfMistSquareMark({
  className = "",
}: {
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="16" height="16" fill="currentColor" />
      <path
        d="M10 5.5V14.5M5.5 10H14.5"
        stroke="#f7f7f5"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function CityOfMistArchiveMark({
  compact = false,
}: {
  compact?: boolean;
}) {
  return (
    <span
      className={`phys-com-archive-mark${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      <span className="phys-com-archive-square" />
      <span className="phys-com-archive-word">CITY OF MIST</span>
    </span>
  );
}

function CityOfMistBarcodeStamp() {
  const bars = [
    46, 49, 53, 55, 59, 62, 67, 70, 72, 76, 81, 83, 87, 91, 94, 99, 102, 106,
    110,
  ];
  return (
    <svg
      className="phys-com-barcode-svg"
      viewBox="0 0 116 42"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        stroke="#14161d"
        strokeWidth="1.4"
      />
      <rect x="5" y="5" width="9" height="9" fill="#14161d" />
      <rect x="7" y="7" width="5" height="5" fill="#f6f6f3" />
      <rect x="8.5" y="8.5" width="2" height="2" fill="#14161d" />
      <rect x="26" y="5" width="9" height="9" fill="#14161d" />
      <rect x="28" y="7" width="5" height="5" fill="#f6f6f3" />
      <rect x="29.5" y="8.5" width="2" height="2" fill="#14161d" />
      <rect x="5" y="26" width="9" height="9" fill="#14161d" />
      <rect x="7" y="28" width="5" height="5" fill="#f6f6f3" />
      <rect x="8.5" y="29.5" width="2" height="2" fill="#14161d" />
      <rect x="17" y="6" width="3" height="3" fill="#1d4ed8" />
      <rect x="21" y="10" width="3" height="3" fill="#14161d" />
      <rect x="17" y="16" width="6" height="3" fill="#14161d" />
      <rect x="26" y="17" width="3" height="6" fill="#1d4ed8" />
      <rect x="18" y="22" width="4" height="4" fill="#14161d" />
      <rect x="24" y="26" width="5" height="3" fill="#14161d" />
      <rect x="31" y="24" width="4" height="5" fill="#14161d" />
      <rect x="18" y="30" width="3" height="5" fill="#1d4ed8" />
      <rect x="27" y="31" width="7" height="4" fill="#14161d" />
      {bars.map((xPos, idx) => (
        <rect
          key={xPos}
          x={xPos}
          y="4"
          width={idx % 3 === 0 ? 2.4 : 1.2}
          height="26"
          fill={idx === 5 || idx === 13 ? "#1d4ed8" : "#14161d"}
        />
      ))}
      <text
        x="46"
        y="38"
        fill="#14161d"
        fontSize="6.5"
        fontFamily="monospace"
        letterSpacing="1.6"
      >
        MIST-ARCHIVE-07
      </text>
    </svg>
  );
}

function CityOfMistDetectiveSilhouette() {
  return (
    <svg
      className="phys-com-silhouette-svg"
      viewBox="0 0 110 210"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M55 24C44 24 37 32 37 43C37 47 38 50 39 53L28 57C22 59 20 63 23 65C32 68 46 69 57 69C72 69 83 67 90 64C93 62 91 58 84 56L72 52C73 49 74 46 74 42C74 31 66 24 55 24Z"
        fill="currentColor"
      />
      <path
        d="M41 66L36 82C25 89 19 103 16 125L10 198H100L93 122C90 102 82 88 71 81L66 66H41Z"
        fill="currentColor"
      />
      <path
        d="M44 74L55 110L66 74"
        stroke="#f6f6f3"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.55"
      />
      <path
        d="M55 110V152"
        stroke="#1d4ed8"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.85"
      />
    </svg>
  );
}

export function CityOfMistFolderCoverDecor({
  dossier,
  compact = false,
}: {
  dossier: CityOfMistDossierData;
  compact?: boolean;
}) {
  return (
    <>
      <div className="phys-dfolder-com-micro" aria-hidden="true">
        <span>UNAUTHORIZED COPYING AND REPLICATION PROHIBITED</span>
        <span>TARGET // ARCHIVE</span>
      </div>
      <span className="phys-dfolder-com-cross is-tl" aria-hidden="true">
        +
      </span>
      <span className="phys-dfolder-com-cross is-tr" aria-hidden="true">
        +
      </span>
      <span className="phys-dfolder-com-cross is-bl" aria-hidden="true">
        +
      </span>
      <span className="phys-dfolder-com-cross is-br" aria-hidden="true">
        +
      </span>

      <svg
        className="phys-dfolder-com-threads"
        viewBox="0 0 220 280"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M 46 68 Q 112 94 172 78 M 46 68 Q 84 148 56 206 M 172 78 Q 146 154 166 208 M 56 206 Q 110 190 166 208"
          stroke="#2563eb"
          strokeWidth="1.8"
          fill="none"
          strokeLinecap="round"
        />
      </svg>

      <span className="phys-dfolder-com-tack is-top" aria-hidden="true" />
      {!compact && (
        <>
          <span className="phys-dfolder-com-classified" aria-hidden="true">
            CLASSIFIED
          </span>
        </>
      )}
    </>
  );
}

export function CityOfMistFolderCoverBand({
  dossier,
  compact = false,
}: {
  dossier: CityOfMistDossierData;
  compact?: boolean;
}) {
  const awakening = computeCityOfMistAwakening(dossier.themes);
  const firstPin = dossier.casePins[0];
  const secondPin = dossier.casePins[1];

  return (
    <div className="phys-dfolder-com-band" aria-hidden="true">
      {!compact && (
        <div className="phys-dfolder-com-case-strip">
          <div className="phys-dfolder-com-mini-card is-left">
            <span className="phys-com-mini-tack" />
            <span className="phys-com-mini-bar">
              {firstPin ? `${firstPin.code}| ${firstPin.title}` : "01| 案件线索"}
            </span>
            <span className="phys-com-mini-redact" />
            <span className="phys-com-mini-redact is-short" />
          </div>
          <div className="phys-dfolder-com-mini-card is-right">
            <span className="phys-com-mini-tack" />
            <span className="phys-com-mini-bar">
              {secondPin
                ? `${secondPin.code}| ${secondPin.title}`
                : "02| 迷雾档案"}
            </span>
            <span className="phys-com-mini-redact is-blue" />
          </div>
        </div>
      )}
      <div
        className={`phys-dfolder-com-ratio${compact ? " is-compact" : ""}`}
      >
        <span className="is-mythos">MYTHOS {awakening.mythosCount}</span>
        <span className="is-tier">{awakening.zh}</span>
        <span className="is-logos">LOGOS {awakening.logosCount}</span>
      </div>
    </div>
  );
}

export interface CityOfMistReadProps {
  characterName: string;
  subtitle: string;
  serial: string;
  portraitUrl: string | null;
  intro: string;
  ownerName: string;
  isGmOnly: boolean;
  dossier: CityOfMistDossierData;
  canEdit: boolean;
  onRequestEdit: () => void;
  onRoll: (payload: SheetRollPayload) => void;
}

function useCityOfMistReadSections({
  characterName,
  subtitle,
  serial,
  portraitUrl,
  intro,
  ownerName,
  isGmOnly,
  dossier,
  canEdit,
  onRequestEdit,
  onRoll,
  onJumpToRollerSpread,
}: CityOfMistReadProps & {
  onJumpToRollerSpread?: () => void;
}) {
  const normalized = useMemo(
    () => normalizeCityOfMistDossier(dossier),
    [dossier],
  );
  const awakening = useMemo(
    () => computeCityOfMistAwakening(normalized.themes),
    [normalized.themes],
  );

  const [selectedMoveId, setSelectedMoveId] =
    useState<CityOfMistCoreMoveId>("investigate");
  const [selectedPowerTagIds, setSelectedPowerTagIds] = useState<string[]>([]);
  const [selectedWeaknessIds, setSelectedWeaknessIds] = useState<string[]>([]);
  const [selectedStoryTagModes, setSelectedStoryTagModes] = useState<
    Record<string, "pos" | "neg">
  >({});
  const [selectedStatusIds, setSelectedStatusIds] = useState<string[]>([]);
  const [hardMode, setHardMode] = useState(false);
  const [burnTag, setBurnTag] = useState(false);
  const [opposingCategory, setOpposingCategory] =
    useState<CityOfMistThemeCategory>("logos");

  const selectedMove = useMemo(
    () =>
      CITY_OF_MIST_CORE_MOVES.find((move) => move.id === selectedMoveId) ??
      CITY_OF_MIST_CORE_MOVES[0]!,
    [selectedMoveId],
  );

  const availablePowerTags = useMemo(() => {
    const list: Array<{
      id: string;
      text: string;
      themeTitle: string;
      category: CityOfMistThemeCategory;
      burned: boolean;
      broad: boolean;
    }> = [];
    for (const theme of normalized.themes) {
      for (const tag of theme.powerTags) {
        if (!tag.text.trim()) continue;
        list.push({
          id: tag.id,
          text: tag.text,
          themeTitle:
            theme.title || getCityOfMistThemeTypeOption(theme.type).zh,
          category: theme.category,
          burned: tag.burned,
          broad: tag.broad,
        });
      }
    }
    return list;
  }, [normalized.themes]);

  const availableWeaknessTags = useMemo(() => {
    const list: Array<{
      id: string;
      text: string;
      themeTitle: string;
    }> = [];
    for (const theme of normalized.themes) {
      for (const tag of theme.weaknessTags) {
        if (!tag.text.trim()) continue;
        list.push({
          id: tag.id,
          text: tag.text,
          themeTitle:
            theme.title || getCityOfMistThemeTypeOption(theme.type).zh,
        });
      }
    }
    return list;
  }, [normalized.themes]);

  const rollCalc = useMemo(() => {
    if (selectedMove.rollKind === "mythos_count") {
      const mod = awakening.mythosCount;
      return {
        rawPower: mod,
        effectivePower: mod,
        highestPositiveStatus: 0,
        highestNegativeStatus: 0,
        burnTag: false,
        burnTotal: null,
        notation: mod === 0 ? "2d6" : `2d6+${mod}`,
        outcomeRule: `看穿迷雾：2d6 + 神法主题数（${mod}），不计标签与状态`,
      };
    }
    if (selectedMove.rollKind === "opposing_count") {
      const mod =
        opposingCategory === "mythos"
          ? awakening.mythosCount
          : awakening.logosCount;
      return {
        rawPower: mod,
        effectivePower: mod,
        highestPositiveStatus: 0,
        highestNegativeStatus: 0,
        burnTag: false,
        burnTotal: null,
        notation: mod === 0 ? "2d6" : `2d6+${mod}`,
        outcomeRule: `超限解放：2d6 + ${opposingCategory === "mythos" ? "神法" : "理法"}主题数（${mod}），不计效力`,
      };
    }

    const activePosPower = selectedPowerTagIds.filter((id) =>
      availablePowerTags.some((tag) => tag.id === id && !tag.burned),
    ).length;
    const activeWeak = selectedWeaknessIds.filter((id) =>
      availableWeaknessTags.some((tag) => tag.id === id),
    ).length;

    let storyPos = 0;
    let storyNeg = 0;
    for (const story of normalized.storyTags) {
      if (story.burned) continue;
      const mode = selectedStoryTagModes[story.id];
      if (mode === "pos") storyPos += 1;
      if (mode === "neg") storyNeg += 1;
    }

    const posStatuses: number[] = [];
    const negStatuses: number[] = [];
    for (const status of normalized.statuses) {
      if (!selectedStatusIds.includes(status.id)) continue;
      if (status.polarity === "positive") posStatuses.push(status.tier);
      if (status.polarity === "negative") negStatuses.push(status.tier);
    }

    return computeCityOfMistRollPower({
      positiveTags: activePosPower + storyPos,
      negativeTags: activeWeak + storyNeg,
      positiveStatusTiers: posStatuses,
      negativeStatusTiers: negStatuses,
      hardMode,
      burnTag,
    });
  }, [
    selectedMove,
    awakening.mythosCount,
    awakening.logosCount,
    opposingCategory,
    selectedPowerTagIds,
    selectedWeaknessIds,
    selectedStoryTagModes,
    selectedStatusIds,
    availablePowerTags,
    availableWeaknessTags,
    normalized.storyTags,
    normalized.statuses,
    hardMode,
    burnTag,
  ]);

  function togglePowerTagSelection(id: string) {
    setSelectedPowerTagIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleWeaknessSelection(id: string) {
    setSelectedWeaknessIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function cycleStoryTagSelection(id: string) {
    setSelectedStoryTagModes((prev) => {
      const current = prev[id];
      const next = { ...prev };
      if (!current) {
        next[id] = "pos";
      } else if (current === "pos") {
        next[id] = "neg";
      } else {
        delete next[id];
      }
      return next;
    });
  }

  function toggleStatusSelection(id: string) {
    setSelectedStatusIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function clearRollSelection() {
    setSelectedPowerTagIds([]);
    setSelectedWeaknessIds([]);
    setSelectedStoryTagModes({});
    setSelectedStatusIds([]);
    setBurnTag(false);
  }

  function handleTriggerMoveRoll() {
    const usedLabels: string[] = [];
    for (const tag of availablePowerTags) {
      if (selectedPowerTagIds.includes(tag.id) && !tag.burned) {
        usedLabels.push(`+${tag.text}`);
      }
    }
    for (const tag of availableWeaknessTags) {
      if (selectedWeaknessIds.includes(tag.id)) {
        usedLabels.push(`-${tag.text}(+焦点)`);
      }
    }
    for (const status of normalized.statuses) {
      if (selectedStatusIds.includes(status.id)) {
        const sign = status.polarity === "positive" ? "+" : "-";
        usedLabels.push(`${status.name} ${sign}${status.tier}`);
      }
    }
    const detail =
      selectedMove.rollKind === "power"
        ? burnTag
          ? `燃尽标签保底 = ${rollCalc.burnTotal}`
          : `效力 ${formatSignedPower(rollCalc.effectivePower)}${hardMode ? " [困难模式]" : ""}${usedLabels.length > 0 ? ` · ${usedLabels.slice(0, 4).join(" / ")}` : ""}`
        : rollCalc.outcomeRule;

    onRoll({
      notation: rollCalc.notation,
      label: `${characterName} · 《${selectedMove.zh}》(${detail})`,
    });
  }

  const casePinsToRender =
    normalized.casePins.length > 0
      ? normalized.casePins
      : [
          {
            id: "placeholder-01",
            code: "01",
            title: "待归档案件线索",
            memo: canEdit
              ? "点击右上角「编辑」向蓝线线索墙钉入案件、线人与涂黑情报。"
              : "尚未钉入案件线索卡片。",
            redacted: "机密档案片段",
          },
        ];

  const activeTagCount =
    selectedPowerTagIds.length +
    selectedWeaknessIds.length +
    Object.keys(selectedStoryTagModes).length +
    selectedStatusIds.length;

  const coverSection = (
    <>
          <header className="phys-com-sheet-header">
            <div className="phys-com-sheet-title-row">
              <div className="phys-com-sheet-title-left">
                <h3 className="phys-com-archive-heading">
                  <span>TARGET</span>
                  <span>ARCHIVE</span>
                  <span className="phys-com-blue-square" aria-hidden="true" />
                </h3>
                <p className="phys-com-sheet-subcode">
                  RIFT SUBJECT DOSSIER // 迷雾之城断层者绝密档案
                </p>
              </div>
              <div className="phys-com-sheet-title-right">
                <div className="phys-com-black-meta-bar">
                  <span className="phys-com-meta-square" aria-hidden="true" />
                  <span>NO. {normalized.archiveNo}</span>
                </div>
                <div className="phys-com-meta-subline">
                  <span>NUMBER: {serial}</span>
                  <span>
                    {awakening.zh} · {awakening.ratioLabel}
                  </span>
                </div>
              </div>
            </div>
          </header>

          <section className="phys-com-hero-grid" aria-label="目标基础档案">
            <div className="phys-com-hero-fields">
              <div className="phys-com-ruled-row">
                <span className="phys-com-ruled-label">NAME · 姓名</span>
                <div className="phys-com-ruled-val is-name">
                  <strong>{characterName}</strong>
                  {normalized.alias && <em>{normalized.alias}</em>}
                </div>
              </div>

              <div className="phys-com-ruled-row">
                <span className="phys-com-ruled-label">TAG · 属性与觉醒</span>
                <div className="phys-com-ruled-val">
                  <span className="phys-com-pill is-blue">
                    {awakening.zh} {awakening.en} ({awakening.ratioLabel})
                  </span>
                  {subtitle && <span className="phys-com-pill">{subtitle}</span>}
                  {isGmOnly && (
                    <span className="phys-com-pill is-dark">GM 绝密</span>
                  )}
                  {ownerName && (
                    <span className="phys-com-pill">归属 {ownerName}</span>
                  )}
                </div>
              </div>

              <div className="phys-com-ruled-split">
                <div className="phys-com-ruled-row">
                  <span className="phys-com-ruled-label is-blue">
                    MYTHOS · 神法传奇
                  </span>
                  <div className="phys-com-ruled-val">
                    {normalized.mythosConcept || "尚未登记神法原型"}
                  </div>
                </div>
                <div className="phys-com-ruled-row">
                  <span className="phys-com-ruled-label">
                    LOGOS · 理法日常
                  </span>
                  <div className="phys-com-ruled-val">
                    {normalized.logosConcept || "尚未登记凡人生活"}
                  </div>
                </div>
              </div>

              <div className="phys-com-ruled-row">
                <span className="phys-com-ruled-label">CREW · 所属团队</span>
                <div className="phys-com-ruled-val">
                  {normalized.crewName || "独行断层者 / 未登记团队"}
                </div>
              </div>

              <div className="phys-com-ruled-row is-about">
                <span className="phys-com-ruled-label">ABOUT · 关于目标</span>
                <div className="phys-com-ruled-val is-multiline">
                  {intro.trim() ? (
                    <RichMarkdownView text={intro} />
                  ) : (
                    <p className="is-muted">
                      暂无目标履历记录
                      {canEdit ? "，点击右上角「编辑」补充背景。" : "。"}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <aside className="phys-com-hero-portrait-col">
              <div className="phys-com-photo-frame">
                <span className="phys-com-photo-tack" aria-hidden="true" />
                <div
                  className={`phys-com-photo-box${portraitUrl ? "" : " is-empty"}`}
                >
                  {portraitUrl ? (
                    <img
                      src={portraitUrl}
                      alt={`${characterName} 档案照`}
                      decoding="async"
                      draggable={false}
                    />
                  ) : (
                    <div className="phys-com-photo-placeholder">
                      <span>NO PHOTO</span>
                      <small>SUBJECT // {serial}</small>
                    </div>
                  )}
                  <TabletopCardLightLayer surface="light" />
                </div>
                <div className="phys-com-photo-caption">
                  <span>TARGET &gt; {normalized.alias || characterName}</span>
                  <em>{awakening.ratioLabel}</em>
                </div>
              </div>

              {normalized.quote && (
                <blockquote className="phys-com-quote-slip">
                  <span className="phys-com-quote-kicker">
                    VOICEOVER // 独白
                  </span>
                  <p>{normalized.quote}</p>
                </blockquote>
              )}

              <div className="phys-com-silhouette-wrap" aria-hidden="true">
                <CityOfMistDetectiveSilhouette />
              </div>
            </aside>
          </section>

          {(normalized.favs || normalized.dislikes || normalized.others) && (
            <section className="phys-com-profile-trio" aria-label="人物特征侧写">
              <div className="phys-com-trio-col">
                <h4 className="phys-com-blue-head">
                  <span className="phys-com-blue-dot" aria-hidden="true" />
                  FAVS · 偏好与执念
                </h4>
                <p>{normalized.favs || "—"}</p>
              </div>
              <div className="phys-com-trio-col">
                <h4 className="phys-com-blue-head">
                  <span className="phys-com-blue-dot" aria-hidden="true" />
                  DISLIKES · 忌讳与雷区
                </h4>
                <p>{normalized.dislikes || "—"}</p>
              </div>
              <div className="phys-com-trio-col is-wide">
                <h4 className="phys-com-blue-head">
                  <span className="phys-com-blue-dot" aria-hidden="true" />
                  OTHERS · 档案备注
                </h4>
                <p>{normalized.others || "—"}</p>
              </div>
            </section>
          )}
    </>
  );

  const rollerSection = (
          <section
            className="phys-com-section phys-com-roller-box"
            aria-label="核心动作与效力掷骰台"
          >
            <div className="phys-com-section-head">
              <h4 className="phys-com-blue-head">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                CORE MOVES · 2d6 + 效力 互动检定台
              </h4>
              <div className="phys-com-roller-switches">
                <label className="phys-com-check-pill">
                  <input
                    type="checkbox"
                    checked={hardMode}
                    onChange={(event) => setHardMode(event.target.checked)}
                  />
                  <span>困难模式折算</span>
                </label>
                <label className="phys-com-check-pill is-burn">
                  <input
                    type="checkbox"
                    checked={burnTag}
                    disabled={selectedMove.rollKind !== "power"}
                    onChange={(event) => setBurnTag(event.target.checked)}
                  />
                  <span>燃尽标签 (7+3)</span>
                </label>
                <button
                  type="button"
                  className="phys-com-mini-btn"
                  onClick={clearRollSelection}
                >
                  清空勾选
                </button>
              </div>
            </div>

            <div
              className="phys-com-move-pills"
              role="tablist"
              aria-label="选择动作"
            >
              {CITY_OF_MIST_CORE_MOVES.map((move) => {
                const active = move.id === selectedMoveId;
                return (
                  <button
                    key={move.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`phys-com-move-pill${active ? " is-active" : ""}${move.rollKind !== "power" ? " is-special" : ""}`}
                    title={move.summary}
                    onClick={() => setSelectedMoveId(move.id)}
                  >
                    <strong>{move.zh}</strong>
                    <span>{move.en}</span>
                  </button>
                );
              })}
            </div>

            <div className="phys-com-roller-bar">
              <div className="phys-com-roller-info">
                <div className="phys-com-roller-title-line">
                  <strong>《{selectedMove.zh}》</strong>
                  <span>{selectedMove.summary}</span>
                </div>
                {selectedMove.rollKind === "opposing_count" && (
                  <div className="phys-com-opposing-toggle">
                    <span>超限类别的对立主题：</span>
                    <button
                      type="button"
                      className={`phys-com-mini-btn${opposingCategory === "logos" ? " is-active" : ""}`}
                      onClick={() => setOpposingCategory("logos")}
                    >
                      神法超限 → 加理法数 ({awakening.logosCount})
                    </button>
                    <button
                      type="button"
                      className={`phys-com-mini-btn${opposingCategory === "mythos" ? " is-active" : ""}`}
                      onClick={() => setOpposingCategory("mythos")}
                    >
                      理法超限 → 加神法数 ({awakening.mythosCount})
                    </button>
                  </div>
                )}
                <p className="phys-com-roller-rule">{rollCalc.outcomeRule}</p>
              </div>

              <div className="phys-com-roller-cta">
                <div className="phys-com-power-readout">
                  <em>
                    {selectedMove.rollKind === "power"
                      ? burnTag
                        ? "保底结果"
                        : "当前效力"
                      : "修正值"}
                  </em>
                  <strong>
                    {burnTag && rollCalc.burnTotal !== null
                      ? `${rollCalc.burnTotal}`
                      : formatSignedPower(rollCalc.effectivePower)}
                  </strong>
                </div>
                <button
                  type="button"
                  className="phys-com-roll-btn"
                  onClick={handleTriggerMoveRoll}
                >
                  <span>掷骰 {rollCalc.notation}</span>
                  <small>送入桌面骰盘</small>
                </button>
              </div>
            </div>
          </section>
  );

  const renderThemesSection = (
    themesSlice: CityOfMistThemeCard[],
    startIdx: number,
    heading: string,
  ) => (
          <section className="phys-com-section" aria-label={heading}>
            <div className="phys-com-section-head">
              <h4 className="phys-com-blue-head">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                {heading}
              </h4>
              <div className="phys-com-roller-switches">
                {onJumpToRollerSpread && activeTagCount > 0 && (
                  <button
                    type="button"
                    className="phys-com-mini-btn is-active"
                    onClick={onJumpToRollerSpread}
                  >
                    已选 {activeTagCount} 项 · 翻回 P.02 掷骰
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    className="phys-com-mini-btn"
                    onClick={onRequestEdit}
                  >
                    编辑主题卡
                  </button>
                )}
              </div>
            </div>

            <div className={`phys-com-themes-grid${themesSlice.length <= 2 ? " is-pair" : ""}`}>
              {themesSlice.map((theme, localIdx) => {
                const idx = startIdx + localIdx;
                const typeMeta = getCityOfMistThemeTypeOption(theme.type);
                const isMythos = theme.category === "mythos";
                return (
                  <article
                    key={theme.id}
                    className={`phys-com-theme-card is-${theme.category}`}
                  >
                    <header className="phys-com-theme-head">
                      <div className="phys-com-theme-badge-row">
                        <span className="phys-com-theme-cat">
                          {isMythos ? "MYTHOS · 神法" : "LOGOS · 理法"}
                        </span>
                        <span className="phys-com-theme-type">
                          {typeMeta.zh} {typeMeta.en}
                        </span>
                      </div>
                      <h5 className="phys-com-theme-title">
                        {theme.title || `主题 ${idx + 1}`}
                      </h5>
                    </header>

                    <div className="phys-com-theme-statement">
                      <em>{isMythos ? "MYSTERY 谜题" : "IDENTITY 身份"}</em>
                      <p>
                        {theme.statement ||
                          (isMythos
                            ? "尚未写下神法谜题…"
                            : "尚未写下理法身份陈述…")}
                      </p>
                    </div>

                    <div className="phys-com-theme-tracks">
                      <div className="phys-com-track-group">
                        <span>焦点 ATTENTION</span>
                        <div
                          className="phys-com-pip-row"
                          aria-label={`焦点 ${theme.attention}/3`}
                        >
                          {[1, 2, 3].map((step) => (
                            <span
                              key={step}
                              className={`phys-com-pip${theme.attention >= step ? " is-filled is-attention" : ""}`}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="phys-com-track-group">
                        <span>{isMythos ? "淡出 FADE" : "裂痕 CRACK"}</span>
                        <div
                          className="phys-com-pip-row"
                          aria-label={`${isMythos ? "淡出" : "裂痕"} ${theme.decay}/3`}
                        >
                          {[1, 2, 3].map((step) => (
                            <span
                              key={step}
                              className={`phys-com-pip${theme.decay >= step ? " is-filled is-decay" : ""}`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="phys-com-tag-block">
                      <span className="phys-com-tag-label">
                        力量标签 POWER TAGS (+1)
                      </span>
                      <div className="phys-com-tag-list">
                        {theme.powerTags
                          .filter((tag) => tag.text.trim())
                          .map((tag) => {
                            const active = selectedPowerTagIds.includes(tag.id);
                            return (
                              <button
                                key={tag.id}
                                type="button"
                                disabled={tag.burned}
                                className={`phys-com-tag-chip is-power${active ? " is-selected" : ""}${tag.burned ? " is-burned" : ""}${tag.broad ? " is-broad" : ""}`}
                                title={
                                  tag.burned
                                    ? "该标签已燃尽，须恢复后方可使用"
                                    : "点击勾选/取消计入本次效力 (+1)"
                                }
                                onClick={() => togglePowerTagSelection(tag.id)}
                              >
                                <span>{tag.text}</span>
                                {tag.broad && <em>宽泛</em>}
                                {tag.burned && <em>燃尽</em>}
                              </button>
                            );
                          })}
                        {theme.powerTags.every((tag) => !tag.text.trim()) && (
                          <span className="phys-com-empty-hint">
                            暂无力量标签
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="phys-com-tag-block">
                      <span className="phys-com-tag-label is-weak">
                        弱点标签 WEAKNESS (-1 / +1焦点)
                      </span>
                      <div className="phys-com-tag-list">
                        {theme.weaknessTags
                          .filter((tag) => tag.text.trim())
                          .map((tag) => {
                            const active = selectedWeaknessIds.includes(tag.id);
                            return (
                              <button
                                key={tag.id}
                                type="button"
                                className={`phys-com-tag-chip is-weakness${active ? " is-selected" : ""}${tag.invoked ? " is-invoked" : ""}`}
                                title="点击计入本次不利效力 (-1) 并提醒记 1 点焦点"
                                onClick={() => toggleWeaknessSelection(tag.id)}
                              >
                                <span>{tag.text}</span>
                                {tag.invoked && <em>已触发</em>}
                              </button>
                            );
                          })}
                        {theme.weaknessTags.every(
                          (tag) => !tag.text.trim(),
                        ) && (
                          <span className="phys-com-empty-hint">
                            暂无弱点标签
                          </span>
                        )}
                      </div>
                    </div>

                    {(theme.improvements.length > 0 || theme.flipside) && (
                      <footer className="phys-com-theme-foot">
                        {theme.improvements.length > 0 && (
                          <div className="phys-com-theme-impr">
                            <strong>提升：</strong>
                            <span>{theme.improvements.join("；")}</span>
                          </div>
                        )}
                        {theme.flipside && (
                          <div className="phys-com-theme-flip">
                            <strong>对立面：</strong>
                            <span>{theme.flipside}</span>
                          </div>
                        )}
                      </footer>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
  );

  const statusResourcesSection = (
          <section
            className="phys-com-section phys-com-two-col"
            aria-label="状态、故事标签与调查资源"
          >
            <div className="phys-com-col-block">
              <h4 className="phys-com-blue-head">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                STATUSES · 1–6 级频谱状态
              </h4>
              {normalized.statuses.length > 0 ? (
                <div className="phys-com-status-list">
                  {normalized.statuses.map((status) => {
                    const active = selectedStatusIds.includes(status.id);
                    const sign =
                      status.polarity === "positive"
                        ? "+"
                        : status.polarity === "negative"
                          ? "-"
                          : "";
                    return (
                      <button
                        key={status.id}
                        type="button"
                        className={`phys-com-status-row is-${status.polarity}${active ? " is-selected" : ""}`}
                        title="点击勾选/取消将此状态计入上方掷骰（同向仅取最高级）"
                        onClick={() => toggleStatusSelection(status.id)}
                      >
                        <div className="phys-com-status-main">
                          <strong>
                            {status.name} {sign}
                            {status.tier}
                          </strong>
                          <span>
                            {status.spectrum
                              ? `频谱：${status.spectrum}`
                              : "独立状态"}
                            {status.temporary ? " · 临时" : " · 持续"}
                            {status.tier >= 5
                              ? status.tier === 6
                                ? " · 致命/永久转变"
                                : " · 失能"
                              : ""}
                          </span>
                        </div>
                        <div className="phys-com-tier-bars" aria-hidden="true">
                          {[1, 2, 3, 4, 5, 6].map((tierStep) => (
                            <i
                              key={tierStep}
                              className={
                                status.tier >= tierStep
                                  ? tierStep >= 5
                                    ? "is-on is-critical"
                                    : "is-on"
                                  : ""
                              }
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="phys-com-empty-hint">
                  当前无生效状态（5 级失能，6 级死亡或永久转变）。
                </p>
              )}

              <h4 className="phys-com-blue-head is-spaced">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                STORY TAGS · 故事标签（点击循环 +1 / -1 / 取消）
              </h4>
              {normalized.storyTags.length > 0 ? (
                <div className="phys-com-tag-list">
                  {normalized.storyTags.map((tag) => {
                    const mode = selectedStoryTagModes[tag.id];
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        disabled={tag.burned}
                        className={`phys-com-tag-chip is-story${mode === "pos" ? " is-selected" : ""}${mode === "neg" ? " is-selected-neg" : ""}${tag.burned ? " is-burned" : ""}`}
                        onClick={() => cycleStoryTagSelection(tag.id)}
                      >
                        <span>{tag.text}</span>
                        <em>
                          {tag.burned
                            ? "燃尽"
                            : mode === "pos"
                              ? "+1"
                              : mode === "neg"
                                ? "-1"
                                : tag.ongoing
                                  ? "持续"
                                  : "临时"}
                        </em>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="phys-com-empty-hint">暂无故事标签。</p>
              )}
            </div>

            <div className="phys-com-col-block">
              <h4 className="phys-com-blue-head">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                CLUES &amp; JUICE · 线索与活力
              </h4>
              <div className="phys-com-resource-stack">
                {normalized.clues.map((clue) => (
                  <div key={clue.id} className="phys-com-resource-item">
                    <span className="phys-com-resource-badge is-blue">
                      线索 ×{clue.count}
                    </span>
                    <div>
                      <strong>{clue.method || "调查获得"}</strong>
                      {clue.source && <small>来源：{clue.source}</small>}
                    </div>
                  </div>
                ))}
                {normalized.juice.map((item) => (
                  <div key={item.id} className="phys-com-resource-item">
                    <span className="phys-com-resource-badge is-dark">
                      活力 ×{item.count}
                    </span>
                    <div>
                      <strong>{item.method}</strong>
                    </div>
                  </div>
                ))}
                {normalized.clues.length === 0 &&
                  normalized.juice.length === 0 && (
                    <p className="phys-com-empty-hint">
                      暂无储备线索或活力（通过《调查》与《改变局势》获取）。
                    </p>
                  )}
              </div>

              <h4 className="phys-com-blue-head is-spaced">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                CREW BONDS &amp; NEMESES · 帮助/伤害点与报应
              </h4>
              {normalized.crewBonds.length > 0 ? (
                <div className="phys-com-bond-list">
                  {normalized.crewBonds.map((bond) => (
                    <div key={bond.id} className="phys-com-bond-row">
                      <strong>{bond.character}</strong>
                      <span className="phys-com-bond-chips">
                        <em className="is-help">帮助 {bond.help}</em>
                        <em className="is-hurt">伤害 {bond.hurt}</em>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="phys-com-empty-hint">暂无团队帮助/伤害点记录。</p>
              )}

              {normalized.nemeses.length > 0 && (
                <div className="phys-com-nemeses-row">
                  <span>报应 NEMESES：</span>
                  {normalized.nemeses.map((nemesis, idx) => (
                    <em key={`${nemesis}-${idx}`}>{nemesis}</em>
                  ))}
                </div>
              )}
            </div>
          </section>
  );

  const pinboardSection = (
          <section
            className="phys-com-section phys-com-pinboard"
            aria-label="蓝线案件线索墙"
          >
            <div className="phys-com-pinboard-head">
              <div className="phys-com-pinboard-title">
                <span className="phys-com-pinboard-bar">
                  CASE WALL // 蓝线案件线索墙
                </span>
                <small>TO BE CONTINUED...</small>
              </div>
              <span className="phys-com-pinboard-count">
                {normalized.casePins.length} PINNED FILES
              </span>
            </div>

            <div className="phys-com-pinboard-canvas">
              <svg
                className="phys-com-pinboard-yarn"
                viewBox="0 0 800 220"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 120 22 Q 260 70 400 24 T 680 24 M 120 22 Q 160 110 130 145 M 400 24 Q 260 118 130 145 M 680 24 Q 450 138 130 145"
                  stroke="#2563eb"
                  strokeWidth="2.4"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>

              <div className="phys-com-pin-grid">
                {casePinsToRender.map((pin, idx) => (
                  <article
                    key={pin.id}
                    className={`phys-com-pin-card is-tilt-${idx % 4}`}
                  >
                    <span className="phys-com-pin-tack" aria-hidden="true" />
                    <div className="phys-com-pin-titlebar">
                      <span>{pin.code}|</span>
                      <strong>{pin.title}</strong>
                    </div>
                    <p className="phys-com-pin-memo">{pin.memo}</p>
                    {pin.redacted && (
                      <div
                        className="phys-com-pin-redacted"
                        title={`涂黑密文：${pin.redacted}`}
                      >
                        <span className="phys-com-redact-bar" />
                        <em>{pin.redacted}</em>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          </section>
  );

  const evolutionAndFooterSection = (
    <>
          <section
            className="phys-com-section phys-com-evolution"
            aria-label="成长与进化时刻"
          >
            <div className="phys-com-section-head">
              <h4 className="phys-com-blue-head">
                <span className="phys-com-blue-dot" aria-hidden="true" />
                BUILD-UP &amp; EVOLUTION · 增强槽 ({normalized.buildUp}/5)
                与进化时刻
              </h4>
              <div
                className="phys-com-buildup-track"
                aria-label={`增强槽 ${normalized.buildUp} / 5`}
              >
                {[1, 2, 3, 4, 5].map((step) => (
                  <span
                    key={step}
                    className={`phys-com-buildup-cell${normalized.buildUp >= step ? " is-filled" : ""}`}
                  >
                    {step}
                  </span>
                ))}
              </div>
            </div>

            <div className="phys-com-evo-grid">
              {CITY_OF_MIST_EVOLUTION_MOMENTS.map((moment) => {
                const checked = normalized.evolutionMoments.includes(moment.id);
                return (
                  <div
                    key={moment.id}
                    className={`phys-com-evo-item${checked ? " is-checked" : ""}`}
                    title={moment.detail}
                  >
                    <span className="phys-com-evo-box" aria-hidden="true">
                      {checked ? "■" : ""}
                    </span>
                    <span>{moment.label}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <footer className="phys-com-sheet-footer">
            <div className="phys-com-footer-barcode">
              <CityOfMistBarcodeStamp />
              <span className="phys-com-footer-legal">
                UNAUTHORIZED COPYING AND REPLICATION PROHIBITED
              </span>
            </div>

            <div className="phys-com-footer-sig">
              <span className="phys-com-sig-script">{characterName}</span>
              <span className="phys-com-sig-line" />
              <small>TARGET SIGNATURE // ARCHIVE VERIFIED</small>
            </div>

            <div className="phys-com-classified-stamp" aria-hidden="true">
              <strong>CLASSIFIED</strong>
              <span>MIST ARCHIVE</span>
            </div>
          </footer>
    </>
  );

  return {
    normalized,
    coverSection,
    rollerSection,
    renderThemesSection,
    statusResourcesSection,
    pinboardSection,
    evolutionAndFooterSection,
  };
}

export function CityOfMistDossierReadSheet(props: CityOfMistReadProps) {
  const {
    normalized,
    coverSection,
    rollerSection,
    renderThemesSection,
    statusResourcesSection,
    pinboardSection,
    evolutionAndFooterSection,
  } = useCityOfMistReadSections(props);

  return (
    <div className="phys-com-noir-stage" data-com-dossier="read">
      <span className="phys-com-stage-cross is-tl" aria-hidden="true">
        +
      </span>
      <span className="phys-com-stage-cross is-tr" aria-hidden="true">
        +
      </span>
      <span className="phys-com-stage-cross is-bl" aria-hidden="true">
        +
      </span>
      <span className="phys-com-stage-cross is-br" aria-hidden="true">
        +
      </span>

      <div className="phys-com-stage-micro" aria-hidden="true">
        <span>UNAUTHORIZED COPYING AND REPLICATION PROHIBITED</span>
        <span>CITY OF MIST // TARGET ARCHIVE</span>
      </div>

      <div className="phys-com-paper-stack">
        <div className="phys-com-paper-backing is-back-1" aria-hidden="true" />
        <div className="phys-com-paper-backing is-back-2" aria-hidden="true" />

        <article className="phys-com-target-sheet">
          <span className="phys-com-brass-tack" aria-hidden="true" />
          {coverSection}
          {rollerSection}
          {renderThemesSection(
            normalized.themes,
            0,
            "THEMES · 四大主题卡（点击标签即可计入上方效力）",
          )}
          {statusResourcesSection}
          {pinboardSection}
          {evolutionAndFooterSection}
        </article>
      </div>
    </div>
  );
}

export function useCityOfMistReadBookItems(
  props: CityOfMistReadProps & {
    enabled: boolean;
    onJumpToRollerSpread?: () => void;
  },
): DossierBookItem[] {
  const {
    normalized,
    coverSection,
    rollerSection,
    renderThemesSection,
    statusResourcesSection,
    pinboardSection,
    evolutionAndFooterSection,
  } = useCityOfMistReadSections(props);

  if (!props.enabled) return [];

  const wrapNoirPage = (content: ReactNode, extraClass = "") => (
    <div className={`phys-com-book-page-wrap${extraClass ? ` ${extraClass}` : ""}`} data-com-dossier="read">
      <article className="phys-com-target-sheet phys-com-target-sheet--book">
        {content}
      </article>
    </div>
  );

  const firstThemes = normalized.themes.slice(0, 2);
  const restThemes = normalized.themes.slice(2);

  const items: DossierBookItem[] = [
    {
      id: "com-read-cover",
      chapter: "目标档案首页",
      node: wrapNoirPage(coverSection, "is-cover"),
    },
    {
      id: "com-read-roller",
      chapter: "核心动作与掷骰",
      pageBreakBefore: true,
      node: wrapNoirPage(rollerSection),
    },
    {
      id: "com-read-themes-a",
      chapter: "主题卡 I–II",
      pageBreakBefore: true,
      node: wrapNoirPage(
        renderThemesSection(
          firstThemes,
          0,
          "THEMES I–II · 主题卡（点击标签计入效力）",
        ),
      ),
    },
  ];

  if (restThemes.length > 0) {
    items.push({
      id: "com-read-themes-b",
      chapter: "主题卡 III–IV",
      pageBreakBefore: true,
      node: wrapNoirPage(
        renderThemesSection(
          restThemes,
          2,
          "THEMES III–IV · 主题卡（点击标签计入效力）",
        ),
      ),
    });
  }

  items.push(
    {
      id: "com-read-status-resources",
      chapter: "状态与调查资源",
      pageBreakBefore: true,
      node: wrapNoirPage(statusResourcesSection),
    },
    {
      id: "com-read-pinboard",
      chapter: "蓝线线索墙",
      pageBreakBefore: true,
      node: wrapNoirPage(pinboardSection),
    },
    {
      id: "com-read-evolution",
      chapter: "成长与进化",
      node: wrapNoirPage(evolutionAndFooterSection),
    },
  );

  return items;
}

type CityOfMistEditBookSection =
  | "basics"
  | "themesA"
  | "themesB"
  | "statuses"
  | "pinboard"
  | "resources";

interface CityOfMistEditCommonProps {
  draft: CityOfMistDossierData;
  onChangeDraft: (
    updater: (prev: CityOfMistDossierData) => CityOfMistDossierData,
  ) => void;
  onApplyPresetIdentity?: (input: {
    name: string;
    subtitle: string;
    intro: string;
  }) => void;
  bookOnlySection?: CityOfMistEditBookSection;
}

export function CityOfMistDossierEditSections({
  draft,
  onChangeDraft,
  onApplyPresetIdentity,
  bookOnlySection,
}: CityOfMistEditCommonProps) {
  const normalized = useMemo(() => normalizeCityOfMistDossier(draft), [draft]);
  const awakening = useMemo(
    () => computeCityOfMistAwakening(normalized.themes),
    [normalized.themes],
  );
  const [newNemesis, setNewNemesis] = useState("");

  function update(
    updater: (prev: CityOfMistDossierData) => CityOfMistDossierData,
  ) {
    onChangeDraft((prev) => updater(normalizeCityOfMistDossier(prev)));
  }

  function updateTheme(
    themeIndex: number,
    updater: (prev: CityOfMistThemeCard) => CityOfMistThemeCard,
  ) {
    update((prev) => ({
      ...prev,
      themes: prev.themes.map((item, idx) =>
        idx === themeIndex ? updater(item) : item,
      ),
    }));
  }

  function handleLoadPreset(kind: "sullivan" | "shen") {
    const presetInput =
      kind === "sullivan"
        ? buildLanceSullivanDossierInput()
        : buildShenZhiweiDossierInput();
    const presetDossier = normalizeCityOfMistDossier(
      presetInput.coreData?.cityOfMistDossier,
    );
    onChangeDraft(() => cloneCityOfMistDossier(presetDossier));
    onApplyPresetIdentity?.({
      name: presetInput.name,
      subtitle:
        typeof presetInput.coreData?.subtitle === "string"
          ? presetInput.coreData.subtitle
          : "",
      intro:
        typeof presetInput.coreData?.intro === "string"
          ? presetInput.coreData.intro
          : "",
    });
  }

  return (
    <div
      className={`phys-com-editor${bookOnlySection ? " phys-com-editor--book" : ""}`}
      data-com-dossier="edit"
    >
      {(!bookOnlySection || bookOnlySection === "basics") && (
      <div className="phys-com-edit-banner">
        <div>
          <strong>TARGET ARCHIVE · 迷雾之城档案编辑器</strong>
          <span>
            当前觉醒阶段：{awakening.zh}（{awakening.ratioLabel}）·{" "}
            {awakening.description}
          </span>
        </div>
        <div className="phys-com-edit-presets">
          <button
            type="button"
            className="phys-com-mini-btn"
            onClick={() => handleLoadPreset("sullivan")}
          >
            载入示范：兰斯·沙利文 (1M:3L)
          </button>
          <button
            type="button"
            className="phys-com-mini-btn is-active"
            onClick={() => handleLoadPreset("shen")}
          >
            载入示范：沈知微 (2M:2L)
          </button>
        </div>
      </div>
      )}

      {(!bookOnlySection || bookOnlySection === "basics") && (
      <section className="phys-com-edit-card">
        <h4 className="phys-com-blue-head">
          <span className="phys-com-blue-dot" aria-hidden="true" />
          档案编号与断层者概念
        </h4>
        <div className="phys-card-edit-grid-2">
          <label className="sheet-field phys-ruled-field">
            <span>档案编号 NO.</span>
            <input
              type="text"
              value={normalized.archiveNo}
              maxLength={32}
              placeholder="例如：2026-001"
              onChange={(event) =>
                update((prev) => ({ ...prev, archiveNo: event.target.value }))
              }
            />
          </label>
          <label className="sheet-field phys-ruled-field">
            <span>外文代号 / @HANDLE</span>
            <input
              type="text"
              value={normalized.alias}
              maxLength={48}
              placeholder="例如：SHEN ZHIWEI // @DARKROOM"
              onChange={(event) =>
                update((prev) => ({ ...prev, alias: event.target.value }))
              }
            />
          </label>
          <label className="sheet-field phys-ruled-field">
            <span>MYTHOS · 神法传奇概念</span>
            <input
              type="text"
              value={normalized.mythosConcept}
              maxLength={80}
              placeholder="例如：唐·吉诃德 / 白泽 / 彼得·潘"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  mythosConcept: event.target.value,
                }))
              }
            />
          </label>
          <label className="sheet-field phys-ruled-field">
            <span>LOGOS · 理法凡人身份</span>
            <input
              type="text"
              value={normalized.logosConcept}
              maxLength={80}
              placeholder="例如：《城市先驱报》调查记者"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  logosConcept: event.target.value,
                }))
              }
            />
          </label>
          <label className="sheet-field phys-ruled-field">
            <span>CREW · 所属团队</span>
            <input
              type="text"
              value={normalized.crewName}
              maxLength={64}
              placeholder="例如：湖畔道失踪调查组"
              onChange={(event) =>
                update((prev) => ({ ...prev, crewName: event.target.value }))
              }
            />
          </label>
          <label className="sheet-field phys-ruled-field">
            <span>画外独白 / 人物语录</span>
            <input
              type="text"
              value={normalized.quote}
              maxLength={140}
              placeholder="例如：镜头不会撒谎，但迷雾会。"
              onChange={(event) =>
                update((prev) => ({ ...prev, quote: event.target.value }))
              }
            />
          </label>
        </div>

        <div className="phys-com-edit-grid-3">
          <div className="sheet-field phys-ruled-field">
            <span>FAVS · 偏好与执念</span>
            <NotionNoteEditor
              className="phys-dossier-notion-editor is-compact"
              ariaLabel="偏好与执念"
              value={normalized.favs}
              maxLength={240}
              fixedFloatingMenus
              placeholder="喜欢的事物、习惯或心头好… 输入 / 呼出指令"
              onChange={(nextVal) =>
                update((prev) => ({ ...prev, favs: nextVal }))
              }
            />
          </div>
          <div className="sheet-field phys-ruled-field">
            <span>DISLIKES · 忌讳与雷区</span>
            <NotionNoteEditor
              className="phys-dossier-notion-editor is-compact"
              ariaLabel="忌讳与雷区"
              value={normalized.dislikes}
              maxLength={240}
              fixedFloatingMenus
              placeholder="厌恶的事物、底线或逆鳞… 输入 / 呼出指令"
              onChange={(nextVal) =>
                update((prev) => ({ ...prev, dislikes: nextVal }))
              }
            />
          </div>
          <div className="sheet-field phys-ruled-field">
            <span>OTHERS · 其他侧写备注</span>
            <NotionNoteEditor
              className="phys-dossier-notion-editor is-compact"
              ariaLabel="其他侧写备注"
              value={normalized.others}
              maxLength={320}
              fixedFloatingMenus
              placeholder="体征、异象细节或秘密备注… 输入 / 呼出指令"
              onChange={(nextVal) =>
                update((prev) => ({ ...prev, others: nextVal }))
              }
            />
          </div>
        </div>
      </section>
      )}

      {(!bookOnlySection ||
        bookOnlySection === "themesA" ||
        bookOnlySection === "themesB") && (
      <section className="phys-com-edit-card">
        <div className="phys-com-section-head">
          <h4 className="phys-com-blue-head">
            <span className="phys-com-blue-dot" aria-hidden="true" />
            {bookOnlySection === "themesA"
              ? "主题卡编辑 I–II"
              : bookOnlySection === "themesB"
                ? "主题卡编辑 III–IV"
                : `四大主题卡编辑 (${normalized.themes.length}/${CITY_OF_MIST_MAX_THEMES})`}
          </h4>
          {normalized.themes.length < CITY_OF_MIST_MAX_THEMES && (
            <button
              type="button"
              className="phys-com-mini-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  themes: [
                    ...prev.themes,
                    createStarterThemeCard("logos", prev.themes.length),
                  ],
                }))
              }
            >
              + 添加主题卡
            </button>
          )}
        </div>

        <div className="phys-com-edit-themes-grid">
          {normalized.themes.map((theme, themeIdx) => {
            if (bookOnlySection === "themesA" && themeIdx >= 2) return null;
            if (bookOnlySection === "themesB" && themeIdx < 2) return null;
            const isMythos = theme.category === "mythos";
            const typeOptions = isMythos
              ? CITY_OF_MIST_MYTHOS_TYPES
              : CITY_OF_MIST_LOGOS_TYPES;
            return (
              <div
                key={theme.id}
                className={`phys-com-edit-theme is-${theme.category}`}
              >
                <div className="phys-com-edit-theme-top">
                  <div className="phys-com-cat-switch">
                    <button
                      type="button"
                      className={isMythos ? "is-active" : ""}
                      onClick={() =>
                        updateTheme(themeIdx, (prev) => ({
                          ...prev,
                          category: "mythos",
                          type: CITY_OF_MIST_MYTHOS_TYPES.some(
                            (opt) => opt.id === prev.type,
                          )
                            ? prev.type
                            : "expression",
                        }))
                      }
                    >
                      神法 MYTHOS
                    </button>
                    <button
                      type="button"
                      className={!isMythos ? "is-active" : ""}
                      onClick={() =>
                        updateTheme(themeIdx, (prev) => ({
                          ...prev,
                          category: "logos",
                          type: CITY_OF_MIST_LOGOS_TYPES.some(
                            (opt) => opt.id === prev.type,
                          )
                            ? prev.type
                            : "routine",
                        }))
                      }
                    >
                      理法 LOGOS
                    </button>
                  </div>

                  <select
                    aria-label={`主题 ${themeIdx + 1} 类型`}
                    value={theme.type}
                    onChange={(event) =>
                      updateTheme(themeIdx, (prev) => ({
                        ...prev,
                        type: event.target.value as CityOfMistThemeType,
                      }))
                    }
                  >
                    {typeOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.zh} · {opt.en}
                      </option>
                    ))}
                  </select>

                  {normalized.themes.length > 1 && (
                    <button
                      type="button"
                      className="phys-com-remove-btn"
                      onClick={() =>
                        update((prev) => ({
                          ...prev,
                          themes: prev.themes.filter((_, i) => i !== themeIdx),
                        }))
                      }
                    >
                      移除
                    </button>
                  )}
                </div>

                <label className="sheet-field phys-ruled-field">
                  <span>主题标题</span>
                  <input
                    type="text"
                    value={theme.title}
                    maxLength={80}
                    placeholder={isMythos ? "例如：幻想骑士" : "例如：搜寻失踪者"}
                    onChange={(event) =>
                      updateTheme(themeIdx, (prev) => ({
                        ...prev,
                        title: event.target.value,
                      }))
                    }
                  />
                </label>

                <label className="sheet-field phys-ruled-field">
                  <span>{isMythos ? "谜题 MYSTERY" : "身份 IDENTITY"}</span>
                  <input
                    type="text"
                    value={theme.statement}
                    maxLength={160}
                    placeholder={
                      isMythos
                        ? "提出一个让角色真正追寻的问题…"
                        : "写下一句角色坚信并据以行动的陈述…"
                    }
                    onChange={(event) =>
                      updateTheme(themeIdx, (prev) => ({
                        ...prev,
                        statement: event.target.value,
                      }))
                    }
                  />
                </label>

                <div className="phys-com-edit-tracks">
                  <div className="phys-com-edit-track-box">
                    <span>焦点 ({theme.attention}/3)</span>
                    <div>
                      {[1, 2, 3].map((step) => (
                        <button
                          key={step}
                          type="button"
                          className={`phys-com-pip-btn${theme.attention >= step ? " is-attention" : ""}`}
                          onClick={() =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              attention:
                                prev.attention === step ? step - 1 : step,
                            }))
                          }
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="phys-com-edit-track-box">
                    <span>
                      {isMythos ? "淡出" : "裂痕"} ({theme.decay}/3)
                    </span>
                    <div>
                      {[1, 2, 3].map((step) => (
                        <button
                          key={step}
                          type="button"
                          className={`phys-com-pip-btn${theme.decay >= step ? " is-decay" : ""}`}
                          onClick={() =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              decay: prev.decay === step ? step - 1 : step,
                            }))
                          }
                        >
                          {step}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="phys-com-edit-sublist">
                  <div className="phys-com-edit-subhead">
                    <span>力量标签</span>
                    {theme.powerTags.length <
                      CITY_OF_MIST_MAX_TAGS_PER_THEME && (
                      <button
                        type="button"
                        className="phys-com-mini-btn"
                        onClick={() =>
                          updateTheme(themeIdx, (prev) => ({
                            ...prev,
                            powerTags: [
                              ...prev.powerTags,
                              {
                                id: makeLocalId("pt"),
                                text: "",
                                burned: false,
                                broad: false,
                              },
                            ],
                          }))
                        }
                      >
                        + 标签
                      </button>
                    )}
                  </div>
                  {theme.powerTags.map((tag, tagIdx) => (
                    <div key={tag.id} className="phys-com-edit-tag-row">
                      <input
                        type="text"
                        value={tag.text}
                        maxLength={80}
                        placeholder={`力量标签 #${tagIdx + 1}`}
                        onChange={(event) =>
                          updateTheme(themeIdx, (prev) => ({
                            ...prev,
                            powerTags: prev.powerTags.map((item, i) =>
                              i === tagIdx
                                ? { ...item, text: event.target.value }
                                : item,
                            ),
                          }))
                        }
                      />
                      <label
                        className="phys-com-inline-flag"
                        title="宽泛力量标签"
                      >
                        <input
                          type="checkbox"
                          checked={tag.broad}
                          onChange={(event) =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              powerTags: prev.powerTags.map((item, i) =>
                                i === tagIdx
                                  ? { ...item, broad: event.target.checked }
                                  : item,
                              ),
                            }))
                          }
                        />
                        <span>宽泛</span>
                      </label>
                      <label className="phys-com-inline-flag" title="已燃尽">
                        <input
                          type="checkbox"
                          checked={tag.burned}
                          onChange={(event) =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              powerTags: prev.powerTags.map((item, i) =>
                                i === tagIdx
                                  ? { ...item, burned: event.target.checked }
                                  : item,
                              ),
                            }))
                          }
                        />
                        <span>燃尽</span>
                      </label>
                      {theme.powerTags.length > 1 && (
                        <button
                          type="button"
                          className="phys-com-remove-btn"
                          onClick={() =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              powerTags: prev.powerTags.filter(
                                (_, i) => i !== tagIdx,
                              ),
                            }))
                          }
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="phys-com-edit-sublist">
                  <div className="phys-com-edit-subhead">
                    <span>弱点标签</span>
                    {theme.weaknessTags.length <
                      CITY_OF_MIST_MAX_WEAKNESSES_PER_THEME && (
                      <button
                        type="button"
                        className="phys-com-mini-btn"
                        onClick={() =>
                          updateTheme(themeIdx, (prev) => ({
                            ...prev,
                            weaknessTags: [
                              ...prev.weaknessTags,
                              {
                                id: makeLocalId("wt"),
                                text: "",
                                invoked: false,
                              },
                            ],
                          }))
                        }
                      >
                        + 弱点
                      </button>
                    )}
                  </div>
                  {theme.weaknessTags.map((tag, tagIdx) => (
                    <div key={tag.id} className="phys-com-edit-tag-row">
                      <input
                        type="text"
                        value={tag.text}
                        maxLength={80}
                        placeholder={`弱点标签 #${tagIdx + 1}`}
                        onChange={(event) =>
                          updateTheme(themeIdx, (prev) => ({
                            ...prev,
                            weaknessTags: prev.weaknessTags.map((item, i) =>
                              i === tagIdx
                                ? { ...item, text: event.target.value }
                                : item,
                            ),
                          }))
                        }
                      />
                      <label className="phys-com-inline-flag">
                        <input
                          type="checkbox"
                          checked={tag.invoked}
                          onChange={(event) =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              weaknessTags: prev.weaknessTags.map((item, i) =>
                                i === tagIdx
                                  ? { ...item, invoked: event.target.checked }
                                  : item,
                              ),
                            }))
                          }
                        />
                        <span>已触发</span>
                      </label>
                      {theme.weaknessTags.length > 1 && (
                        <button
                          type="button"
                          className="phys-com-remove-btn"
                          onClick={() =>
                            updateTheme(themeIdx, (prev) => ({
                              ...prev,
                              weaknessTags: prev.weaknessTags.filter(
                                (_, i) => i !== tagIdx,
                              ),
                            }))
                          }
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <label className="sheet-field phys-ruled-field">
                  <span>对立面 FLIPSIDE</span>
                  <input
                    type="text"
                    value={theme.flipside}
                    maxLength={80}
                    placeholder="当本主题彻底走向极端或崩坏时的方向…"
                    onChange={(event) =>
                      updateTheme(themeIdx, (prev) => ({
                        ...prev,
                        flipside: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>
            );
          })}
        </div>
      </section>
      )}

      {(!bookOnlySection || bookOnlySection === "statuses") && (
      <section className="phys-com-edit-card">
        <div className="phys-com-section-head">
          <h4 className="phys-com-blue-head">
            <span className="phys-com-blue-dot" aria-hidden="true" />
            频谱状态与故事标签
          </h4>
          <div className="phys-com-edit-presets">
            {normalized.statuses.length < CITY_OF_MIST_MAX_STATUSES && (
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    statuses: [
                      ...prev.statuses,
                      {
                        id: makeLocalId("st"),
                        name: "新状态",
                        spectrum: "伤势",
                        tier: 1,
                        polarity: "negative",
                        temporary: false,
                      },
                    ],
                  }))
                }
              >
                + 添加状态
              </button>
            )}
            {normalized.storyTags.length < CITY_OF_MIST_MAX_STORY_TAGS && (
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    storyTags: [
                      ...prev.storyTags,
                      {
                        id: makeLocalId("stag"),
                        text: "新故事标签",
                        ongoing: true,
                        burned: false,
                      },
                    ],
                  }))
                }
              >
                + 故事标签
              </button>
            )}
          </div>
        </div>

        {normalized.statuses.map((status, idx) => (
          <div key={status.id} className="phys-com-edit-inline-row">
            <input
              type="text"
              value={status.name}
              placeholder="状态名称"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  statuses: prev.statuses.map((item, i) =>
                    i === idx ? { ...item, name: event.target.value } : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={status.spectrum}
              placeholder="频谱（如伤势/专注）"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  statuses: prev.statuses.map((item, i) =>
                    i === idx
                      ? { ...item, spectrum: event.target.value }
                      : item,
                  ),
                }))
              }
            />
            <select
              aria-label="状态等级"
              value={status.tier}
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  statuses: prev.statuses.map((item, i) =>
                    i === idx
                      ? { ...item, tier: Number(event.target.value) || 1 }
                      : item,
                  ),
                }))
              }
            >
              {[1, 2, 3, 4, 5, 6].map((tier) => (
                <option key={tier} value={tier}>
                  {tier} 级
                </option>
              ))}
            </select>
            <select
              aria-label="状态倾向"
              value={status.polarity}
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  statuses: prev.statuses.map((item, i) =>
                    i === idx
                      ? {
                          ...item,
                          polarity: event.target.value as
                            | "positive"
                            | "negative"
                            | "neutral",
                        }
                      : item,
                  ),
                }))
              }
            >
              <option value="positive">有利 (+)</option>
              <option value="negative">不利 (-)</option>
              <option value="neutral">中性</option>
            </select>
            <label className="phys-com-inline-flag">
              <input
                type="checkbox"
                checked={status.temporary}
                onChange={(event) =>
                  update((prev) => ({
                    ...prev,
                    statuses: prev.statuses.map((item, i) =>
                      i === idx
                        ? { ...item, temporary: event.target.checked }
                        : item,
                    ),
                  }))
                }
              />
              <span>临时</span>
            </label>
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  statuses: prev.statuses.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}

        {normalized.storyTags.map((tag, idx) => (
          <div key={tag.id} className="phys-com-edit-tag-row">
            <input
              type="text"
              value={tag.text}
              placeholder="故事标签内容"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  storyTags: prev.storyTags.map((item, i) =>
                    i === idx ? { ...item, text: event.target.value } : item,
                  ),
                }))
              }
            />
            <label className="phys-com-inline-flag">
              <input
                type="checkbox"
                checked={tag.ongoing}
                onChange={(event) =>
                  update((prev) => ({
                    ...prev,
                    storyTags: prev.storyTags.map((item, i) =>
                      i === idx
                        ? { ...item, ongoing: event.target.checked }
                        : item,
                    ),
                  }))
                }
              />
              <span>持续</span>
            </label>
            <label className="phys-com-inline-flag">
              <input
                type="checkbox"
                checked={tag.burned}
                onChange={(event) =>
                  update((prev) => ({
                    ...prev,
                    storyTags: prev.storyTags.map((item, i) =>
                      i === idx
                        ? { ...item, burned: event.target.checked }
                        : item,
                    ),
                  }))
                }
              />
              <span>燃尽</span>
            </label>
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  storyTags: prev.storyTags.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}
      </section>
      )}

      {(!bookOnlySection || bookOnlySection === "pinboard") && (
      <section className="phys-com-edit-card">
        <div className="phys-com-section-head">
          <h4 className="phys-com-blue-head">
            <span className="phys-com-blue-dot" aria-hidden="true" />
            蓝线案件线索墙（01| 案件卡片）
          </h4>
          {normalized.casePins.length < CITY_OF_MIST_MAX_CASE_PINS && (
            <button
              type="button"
              className="phys-com-mini-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  casePins: [
                    ...prev.casePins,
                    {
                      id: makeLocalId("pin"),
                      code: String(prev.casePins.length + 1).padStart(2, "0"),
                      title: "新案件名称",
                      memo: "写下现场异常与调查推进记录…",
                      redacted: "待核实涉案人",
                    },
                  ],
                }))
              }
            >
              + 钉入案件卡片
            </button>
          )}
        </div>

        {normalized.casePins.map((pin, idx) => (
          <div key={pin.id} className="phys-com-edit-pin-row">
            <input
              type="text"
              className="is-code"
              value={pin.code}
              maxLength={12}
              placeholder="01"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  casePins: prev.casePins.map((item, i) =>
                    i === idx ? { ...item, code: event.target.value } : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={pin.title}
              maxLength={48}
              placeholder="案件名称"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  casePins: prev.casePins.map((item, i) =>
                    i === idx ? { ...item, title: event.target.value } : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={pin.memo}
              maxLength={160}
              placeholder="线索备忘"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  casePins: prev.casePins.map((item, i) =>
                    i === idx ? { ...item, memo: event.target.value } : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={pin.redacted}
              maxLength={48}
              placeholder="涂黑密文条（可选）"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  casePins: prev.casePins.map((item, i) =>
                    i === idx
                      ? { ...item, redacted: event.target.value }
                      : item,
                  ),
                }))
              }
            />
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  casePins: prev.casePins.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}
      </section>
      )}

      {(!bookOnlySection || bookOnlySection === "resources") && (
      <section className="phys-com-edit-card">
        <div className="phys-com-section-head">
          <h4 className="phys-com-blue-head">
            <span className="phys-com-blue-dot" aria-hidden="true" />
            线索 / 活力 / 团队关系 / 报应与进化时刻
          </h4>
          <div className="phys-com-edit-presets">
            {normalized.clues.length < CITY_OF_MIST_MAX_CLUES && (
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    clues: [
                      ...prev.clues,
                      {
                        id: makeLocalId("clue"),
                        count: 1,
                        method: "现场调查",
                        source: "待填信息源",
                      },
                    ],
                  }))
                }
              >
                + 线索
              </button>
            )}
            {normalized.juice.length < CITY_OF_MIST_MAX_JUICE && (
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    juice: [
                      ...prev.juice,
                      {
                        id: makeLocalId("juice"),
                        count: 1,
                        method: "改变局势方法",
                      },
                    ],
                  }))
                }
              >
                + 活力
              </button>
            )}
            {normalized.crewBonds.length < CITY_OF_MIST_MAX_BONDS && (
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    crewBonds: [
                      ...prev.crewBonds,
                      {
                        id: makeLocalId("bond"),
                        character: "队友姓名",
                        help: 1,
                        hurt: 0,
                      },
                    ],
                  }))
                }
              >
                + 团队关系
              </button>
            )}
          </div>
        </div>

        {normalized.clues.map((clue, idx) => (
          <div key={clue.id} className="phys-com-edit-inline-row">
            <input
              type="number"
              min={0}
              max={20}
              value={clue.count}
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  clues: prev.clues.map((item, i) =>
                    i === idx
                      ? { ...item, count: Number(event.target.value) || 0 }
                      : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={clue.method}
              placeholder="调查方式"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  clues: prev.clues.map((item, i) =>
                    i === idx ? { ...item, method: event.target.value } : item,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={clue.source}
              placeholder="信息源"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  clues: prev.clues.map((item, i) =>
                    i === idx ? { ...item, source: event.target.value } : item,
                  ),
                }))
              }
            />
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  clues: prev.clues.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}

        {normalized.juice.map((item, idx) => (
          <div key={item.id} className="phys-com-edit-inline-row">
            <input
              type="number"
              min={0}
              max={20}
              value={item.count}
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  juice: prev.juice.map((entry, i) =>
                    i === idx
                      ? { ...entry, count: Number(event.target.value) || 0 }
                      : entry,
                  ),
                }))
              }
            />
            <input
              type="text"
              value={item.method}
              placeholder="活力来源与方式"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  juice: prev.juice.map((entry, i) =>
                    i === idx
                      ? { ...entry, method: event.target.value }
                      : entry,
                  ),
                }))
              }
            />
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  juice: prev.juice.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}

        {normalized.crewBonds.map((bond, idx) => (
          <div key={bond.id} className="phys-com-edit-inline-row">
            <input
              type="text"
              value={bond.character}
              placeholder="队友名称"
              onChange={(event) =>
                update((prev) => ({
                  ...prev,
                  crewBonds: prev.crewBonds.map((entry, i) =>
                    i === idx
                      ? { ...entry, character: event.target.value }
                      : entry,
                  ),
                }))
              }
            />
            <label className="phys-com-inline-flag">
              <span>帮助</span>
              <input
                type="number"
                min={0}
                max={9}
                value={bond.help}
                onChange={(event) =>
                  update((prev) => ({
                    ...prev,
                    crewBonds: prev.crewBonds.map((entry, i) =>
                      i === idx
                        ? { ...entry, help: Number(event.target.value) || 0 }
                        : entry,
                    ),
                  }))
                }
              />
            </label>
            <label className="phys-com-inline-flag">
              <span>伤害</span>
              <input
                type="number"
                min={0}
                max={9}
                value={bond.hurt}
                onChange={(event) =>
                  update((prev) => ({
                    ...prev,
                    crewBonds: prev.crewBonds.map((entry, i) =>
                      i === idx
                        ? { ...entry, hurt: Number(event.target.value) || 0 }
                        : entry,
                    ),
                  }))
                }
              />
            </label>
            <button
              type="button"
              className="phys-com-remove-btn"
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  crewBonds: prev.crewBonds.filter((_, i) => i !== idx),
                }))
              }
            >
              ×
            </button>
          </div>
        ))}

        <div className="phys-com-edit-nemeses">
          <span>报应 NEMESES：</span>
          <div className="phys-com-edit-nemeses-tags">
            {normalized.nemeses.map((nemesis, idx) => (
              <button
                key={`${nemesis}-${idx}`}
                type="button"
                className="phys-com-mini-btn"
                title="点击移除报应"
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    nemeses: prev.nemeses.filter((_, i) => i !== idx),
                  }))
                }
              >
                {nemesis} ×
              </button>
            ))}
          </div>
          {normalized.nemeses.length < CITY_OF_MIST_MAX_NEMESES && (
            <div className="phys-com-edit-tag-row">
              <input
                type="text"
                value={newNemesis}
                placeholder="输入报应对象并添加…"
                onChange={(event) => setNewNemesis(event.target.value)}
              />
              <button
                type="button"
                className="phys-com-mini-btn"
                onClick={() => {
                  const trimmed = newNemesis.trim();
                  if (!trimmed) return;
                  update((prev) => ({
                    ...prev,
                    nemeses: [...prev.nemeses, trimmed],
                  }));
                  setNewNemesis("");
                }}
              >
                + 添加报应
              </button>
            </div>
          )}
        </div>

        <div className="phys-com-edit-buildup">
          <span>增强槽 BUILD-UP ({normalized.buildUp}/5)：</span>
          <div className="phys-com-buildup-track">
            {[1, 2, 3, 4, 5].map((step) => (
              <button
                key={step}
                type="button"
                className={`phys-com-buildup-cell${normalized.buildUp >= step ? " is-filled" : ""}`}
                onClick={() =>
                  update((prev) => ({
                    ...prev,
                    buildUp: prev.buildUp === step ? step - 1 : step,
                  }))
                }
              >
                {step}
              </button>
            ))}
          </div>
        </div>

        <div className="phys-com-evo-grid is-editable">
          {CITY_OF_MIST_EVOLUTION_MOMENTS.map((moment) => {
            const checked = normalized.evolutionMoments.includes(moment.id);
            return (
              <label
                key={moment.id}
                className={`phys-com-evo-item${checked ? " is-checked" : ""}`}
                title={moment.detail}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    update((prev) => ({
                      ...prev,
                      evolutionMoments: checked
                        ? prev.evolutionMoments.filter((id) => id !== moment.id)
                        : [...prev.evolutionMoments, moment.id],
                    }))
                  }
                />
                <span>{moment.label}</span>
              </label>
            );
          })}
        </div>
      </section>
      )}
    </div>
  );
}

const COM_BOOK_EDIT_PAGES: Array<{
  section: CityOfMistEditBookSection;
  chapter: string;
  pageBreakBefore?: boolean;
}> = [
  { section: "basics", chapter: "编辑 · 断层者概念", pageBreakBefore: true },
  { section: "themesA", chapter: "编辑 · 主题卡 I–II", pageBreakBefore: true },
  { section: "themesB", chapter: "编辑 · 主题卡 III–IV", pageBreakBefore: true },
  { section: "statuses", chapter: "编辑 · 状态与故事标签", pageBreakBefore: true },
  { section: "pinboard", chapter: "编辑 · 蓝线线索墙", pageBreakBefore: true },
  { section: "resources", chapter: "编辑 · 资源与进化", pageBreakBefore: true },
];

export function buildCityOfMistEditBookItems(
  props: Omit<CityOfMistEditCommonProps, "bookOnlySection">,
): DossierBookItem[] {
  return COM_BOOK_EDIT_PAGES.map(({ section, chapter, pageBreakBefore }) => ({
    id: `com-edit-${section}`,
    chapter,
    pageBreakBefore,
    node: (
      <CityOfMistDossierEditSections {...props} bookOnlySection={section} />
    ) as ReactNode,
  }));
}
