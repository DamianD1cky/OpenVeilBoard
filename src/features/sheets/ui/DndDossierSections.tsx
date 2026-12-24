import type { CSSProperties } from "react";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import { RichMarkdownView } from "../../../ui/RichMarkdownView";
import {
  DND_ABILITIES,
  DND_ALIGNMENTS,
  DND_BACKGROUNDS,
  DND_CLASSES,
  DND_SPECIES,
  DND_WEAPON_MASTERIES,
  computeDndDerived,
  formatSignedMod,
  type DndBackgroundId,
  type DndDerivedStats,
  type DndIdCardDraft,
  type DndSpeciesId,
} from "../domain/dndIdCard";
import type { SheetRollPayload } from "../domain/pluginRegistry";
import type { SheetEnvelope } from "../domain/types";
import type { DossierBookItem } from "./DossierBookSpread";
import type { SheetMemberOption } from "./SheetDetailPanel";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import { DND_2024_ASSETS } from "./trpgCardAssets";

function parseIntOrFallback(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export interface BuildDndReadBookItemsOptions {
  sheet: SheetEnvelope;
  characterName: string;
  subtitle: string;
  serial: string;
  portraitUrl: string | null;
  intro: string;
  ownerName: string;
  dnd: DndIdCardDraft;
  derived: DndDerivedStats;
  canEdit: boolean;
  effectiveRole: string;
  readOnly: boolean;
  gmNotes: string;
  onRequestEdit: () => void;
  onRoll: (payload: SheetRollPayload) => void;
}

export function buildDndReadBookItems(
  options: BuildDndReadBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    characterName,
    subtitle,
    serial,
    portraitUrl,
    intro,
    ownerName,
    dnd,
    derived,
    canEdit,
    effectiveRole,
    readOnly,
    gmNotes,
    onRequestEdit,
    onRoll,
  } = options;

  const backgroundMeta =
    DND_BACKGROUNDS.find((bg) => bg.id === dnd.backgroundId) ??
    DND_BACKGROUNDS[0]!;
  const masteryList = DND_WEAPON_MASTERIES.filter((m) =>
    dnd.masteries.includes(m.id),
  );
  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";

  return [
    {
      id: "dnd-form-p1-charter",
      chapter: "冒险者册页 · 属性",
      node: (
        <article
          className="dnd-form-sheet is-left-page"
          aria-label="D&D 2024 冒险者档案主表"
        >
          <div className="phys-dossier-page1-clip-clearance dnd-form-masthead">
            <div className="dnd-form-top-rule">
              <span className="dnd-form-guild">
                ADVENTURER&apos;S CHARTER // D&amp;D 2024
              </span>
              <span className="dnd-form-serial">NO. {serial}</span>
            </div>

            <div className="dnd-form-subject-block">
              <div className="dnd-form-subject-meta">
                <span>
                  LV.{derived.level} {derived.species.zh} · {derived.cls.zh}（
                  {derived.cls.subclassZh}）
                </span>
                <span>{dnd.alignment}</span>
              </div>
              <h2
                className="phys-dossier-brief-name dnd-form-subject-name"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                <span>{characterName}</span>
                {dnd.latinName && (
                  <span className="dnd-form-latin-name">{dnd.latinName}</span>
                )}
              </h2>
            </div>
          </div>

          <div className="dnd-form-hero-grid">
            <div className="dnd-form-photo-well">
              <div className="dnd-form-photo-mount">
                <span className="dnd-form-tape is-tl" aria-hidden="true" />
                <span className="dnd-form-tape is-br" aria-hidden="true" />
                <div
                  className={`dnd-form-photo-frame${portraitUrl ? "" : " is-empty"}`}
                >
                  {portraitUrl ? (
                    <img
                      src={portraitUrl}
                      alt={`${characterName} 冒险者肖像`}
                      decoding="async"
                      draggable={false}
                    />
                  ) : (
                    <img
                      className="dnd-form-class-plate"
                      src={DND_2024_ASSETS[derived.cls.id].art}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                    />
                  )}
                  <TabletopCardLightLayer surface="light" />
                </div>
              </div>
              <span className="dnd-form-photo-note">
                {derived.cls.en} · HIT DIE D{derived.cls.hitDie}
              </span>
            </div>

            <dl className="dnd-form-ledger">
              <div className="dnd-ledger-cell is-full">
                <dt>TITLE &amp; CALLING / 称号与职业</dt>
                <dd>
                  {subtitle || `${derived.cls.zh} · ${derived.cls.subclassZh}`}
                </dd>
              </div>
              <div className="dnd-ledger-cell">
                <dt>SPECIES / 种族</dt>
                <dd>
                  {derived.species.zh}（{derived.species.size}）
                </dd>
              </div>
              <div className="dnd-ledger-cell">
                <dt>BACKGROUND / 背景与专长</dt>
                <dd>
                  {backgroundMeta.zh} · {backgroundMeta.featZh}
                </dd>
              </div>
              <div className="dnd-ledger-cell">
                <dt>CLEARANCE / 归属</dt>
                <dd>
                  {sheet.visibility === "gm_only"
                    ? "GM 绝密"
                    : ownerName || "全队公开"}
                </dd>
              </div>
              <div className="dnd-ledger-cell">
                <dt>INSPIRATION / 英勇激励</dt>
                <dd className={dnd.heroicInspiration ? "is-gold" : "is-muted"}>
                  {dnd.heroicInspiration ? "◆ 已持激励" : "◇ 未持有"}
                </dd>
              </div>
              <div className="dnd-ledger-cell is-full is-footnote">
                <dt>SPECIES TRAIT</dt>
                <dd>{derived.species.trait} · 自动同步至证件卡面</dd>
              </div>
            </dl>
          </div>

          <section className="dnd-form-section" aria-label="六大属性与检定">
            <div className="dnd-form-bar">
              <span>SEC.01 // ABILITY SCORES · 六大属性（点击直掷 1D20）</span>
              <em>◆ 标示熟练豁免</em>
            </div>
            <div className="dnd-abilities-grid">
              {DND_ABILITIES.map((ab) => {
                const score = dnd.stats[ab.key];
                const mod = derived.mods[ab.key];
                const isSaveProf = derived.cls.saves.includes(ab.key);
                const saveMod = mod + (isSaveProf ? derived.pb : 0);
                return (
                  <button
                    key={ab.key}
                    type="button"
                    className={`dnd-ability-plate${isSaveProf ? " is-save-prof" : ""}`}
                    title={`点击进行 ${ab.zh} 检定 (1d20${formatSignedMod(mod)})`}
                    onClick={() =>
                      onRoll({
                        notation: `1d20${mod >= 0 ? `+${mod}` : mod}`,
                        label: `${characterName} · ${ab.zh}检定 ${ab.label} (${formatSignedMod(mod)})`,
                      })
                    }
                  >
                    <span className="dnd-ability-code">
                      {ab.label} · {ab.zh}
                    </span>
                    <strong className="dnd-ability-mod">
                      {formatSignedMod(mod)}
                    </strong>
                    <span className="dnd-ability-score">基值 {score}</span>
                    <span className="dnd-ability-save">
                      {isSaveProf ? "◆" : "◇"} 豁免 {formatSignedMod(saveMod)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="dnd-form-endorsement" aria-label="护甲与施法简注">
            <div className="dnd-endorse-cell">
              <span className="dnd-endorse-k">ARMOR &amp; SHIELD</span>
              <span className="dnd-endorse-v">
                {derived.cls.armorNote}
                {dnd.hasShield ? " · 持盾(+2 AC)" : ""}
              </span>
            </div>
            <div className="dnd-endorse-cell">
              <span className="dnd-endorse-k">SPELLCASTING</span>
              <span className="dnd-endorse-v">
                {derived.spellDc !== null && derived.spellAtk !== null
                  ? `DC ${derived.spellDc} · 攻击 ${formatSignedMod(derived.spellAtk)}`
                  : "武技职业 · 无施法 DC"}
              </span>
            </div>
          </section>
        </article>
      ),
    },
    {
      id: "dnd-form-p2-combat",
      chapter: "战斗铭牌与经历",
      pageBreakBefore: true,
      node: (
        <article
          className="dnd-form-sheet is-right-page"
          aria-label="D&D 2024 战斗与经历记录"
        >
          <section className="dnd-form-section" aria-label="战斗铭牌">
            <div className="dnd-form-bar">
              <span>SEC.02 // COMBAT TELEMETRY · 战斗与生命记录</span>
              <em>点击先攻 / 察觉直掷</em>
            </div>
            <div className="dnd-combat-ribbon">
              <div className="dnd-combat-cell is-ac">
                <span>AC 护甲</span>
                <strong>{derived.ac}</strong>
              </div>
              <div className="dnd-combat-cell is-hp">
                <span>HP 生命</span>
                <strong>
                  {derived.hpCurrent}
                  <small>/{derived.hpMax}</small>
                </strong>
              </div>
              <button
                type="button"
                className="dnd-combat-cell is-roll"
                title="点击掷先攻"
                onClick={() =>
                  onRoll({
                    notation: `1d20${derived.init >= 0 ? `+${derived.init}` : derived.init}`,
                    label: `${characterName} · 先攻检定 (${formatSignedMod(derived.init)})`,
                  })
                }
              >
                <span>INIT 先攻</span>
                <strong>{formatSignedMod(derived.init)}</strong>
              </button>
              <div className="dnd-combat-cell">
                <span>SPEED 速度</span>
                <strong>{derived.speed}ft</strong>
              </div>
              <div className="dnd-combat-cell">
                <span>PB 熟练</span>
                <strong>+{derived.pb}</strong>
              </div>
              <button
                type="button"
                className="dnd-combat-cell is-roll"
                title="点击进行察觉检定"
                onClick={() => {
                  const percMod = derived.passivePerception - 10;
                  onRoll({
                    notation: `1d20${percMod >= 0 ? `+${percMod}` : percMod}`,
                    label: `${characterName} · 察觉检定 (${formatSignedMod(percMod)})`,
                  });
                }}
              >
                <span>PASSIVE 察觉</span>
                <strong>{derived.passivePerception}</strong>
              </button>
            </div>

            <div className="dnd-death-mastery-row">
              <div className="dnd-death-saves">
                <span className="dnd-sub-k">DEATH SAVES · 死亡豁免</span>
                <div className="dnd-death-dots">
                  <span>成功</span>
                  {[1, 2, 3].map((n) => (
                    <i
                      key={`p-${n}`}
                      className={`dnd-save-pip${dnd.deathPass >= n ? " is-pass" : ""}`}
                    />
                  ))}
                  <span>失败</span>
                  {[1, 2, 3].map((n) => (
                    <i
                      key={`f-${n}`}
                      className={`dnd-save-pip${dnd.deathFail >= n ? " is-fail" : ""}`}
                    />
                  ))}
                </div>
              </div>
              <div className="dnd-mastery-strip">
                <span className="dnd-sub-k">WEAPON MASTERY · 武器精通</span>
                <div className="dnd-mastery-tags">
                  {masteryList.length > 0 ? (
                    masteryList.map((m) => (
                      <span key={m.id} className="dnd-mastery-seal">
                        {m.zh} <em>{m.id}</em>
                      </span>
                    ))
                  ) : (
                    <span className="dnd-mastery-empty">未登记武器精通</span>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section
            className="dnd-form-section is-grow"
            aria-label="冒险经历与背景记录"
          >
            <div className="dnd-form-bar">
              <span>SEC.03 // CHRONICLE &amp; BIOGRAPHY · 冒险经历与背景</span>
              {canEdit && <em>双击纸面批注</em>}
            </div>
            <div
              className="dnd-ruled-paper is-grow"
              title={canEdit ? "双击进入编辑页" : undefined}
              onDoubleClick={() => {
                if (canEdit) onRequestEdit();
              }}
            >
              {intro.trim() ? (
                <RichMarkdownView text={intro} className="dnd-typewriter-md" />
              ) : (
                <p className="dnd-form-empty">
                  暂无冒险经历记录，点击右上角「编辑」补充身世、誓言与随行装备。
                </p>
              )}
            </div>
          </section>

          {showGmAudit && (
            <section
              className="dnd-form-audit-slip"
              aria-label="GM 机密备注附页"
            >
              <div className="dnd-form-audit-head">
                <span>SEC.04 // DM EYES ONLY · GM 机密备注</span>
                <em>SEALED CHRONICLE</em>
              </div>
              <div
                className="dnd-ruled-paper is-audit"
                title={canEdit ? "双击进入编辑页" : undefined}
                onDoubleClick={() => {
                  if (canEdit) onRequestEdit();
                }}
              >
                {gmNotes.trim() ? (
                  <RichMarkdownView
                    text={gmNotes}
                    className="dnd-typewriter-md"
                  />
                ) : (
                  <p className="dnd-form-empty">
                    暂无 GM 机密备注（仅主持人可见，进入编辑页可补录暗线）。
                  </p>
                )}
              </div>
            </section>
          )}

          <footer className="dnd-form-colophon" aria-hidden="true">
            <span>GUILD OF ADVENTURERS // 2024 EDITION</span>
            <span>CHARTER {serial}</span>
          </footer>
        </article>
      ),
    },
  ];
}

export interface BuildDndEditBookItemsOptions {
  sheet: SheetEnvelope;
  serial: string;
  draftName: string;
  draftSubtitle: string;
  draftIntro: string;
  draftDnd: DndIdCardDraft;
  derived: DndDerivedStats;
  draftGmNotes: string;
  gmNotesDirty: boolean;
  savingGmNotes: boolean;
  effectiveRole: string;
  readOnly: boolean;
  members: readonly SheetMemberOption[];
  onChangeName: (value: string) => void;
  onChangeSubtitle: (value: string) => void;
  onChangeIntro: (value: string) => void;
  onChangeDraftDnd: (
    updater: (prev: DndIdCardDraft) => DndIdCardDraft,
  ) => void;
  onChangeGmNotes: (value: string) => void;
  onSaveCore: () => void;
  onSaveGmNotes: () => void;
  onAssignOwner: (userId: string | null) => void;
}

export function buildDndEditBookItems(
  options: BuildDndEditBookItemsOptions,
): DossierBookItem[] {
  const {
    sheet,
    serial,
    draftName,
    draftSubtitle,
    draftIntro,
    draftDnd,
    derived,
    draftGmNotes,
    gmNotesDirty,
    savingGmNotes,
    effectiveRole,
    readOnly,
    members,
    onChangeName,
    onChangeSubtitle,
    onChangeIntro,
    onChangeDraftDnd,
    onChangeGmNotes,
    onSaveCore,
    onSaveGmNotes,
    onAssignOwner,
  } = options;

  const showGmAudit =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew";
  const canAssignOwner =
    effectiveRole === "gm" && !readOnly && sheet.kind === "pc";

  return [
    {
      id: "dnd-edit-p1-identity",
      chapter: "修订 · 冒险者主档",
      node: (
        <article
          className="dnd-form-sheet is-left-page is-editing"
          aria-label="D&D 2024 基本档案修订"
        >
          <div className="phys-dossier-page1-clip-clearance dnd-form-masthead">
            <div className="dnd-form-top-rule">
              <span className="dnd-form-guild">REV. MODE // D&amp;D 2024</span>
              <span className="dnd-form-serial">NO. {serial} · 同步卡面</span>
            </div>
            <span className="sr-only">自动同步至证件卡面</span>
            <div className="dnd-edit-grid-2">
              <label className="dnd-line-field">
                <span>01 // 姓名 NAME</span>
                <input
                  type="text"
                  className="dnd-line-input is-title"
                  value={draftName}
                  maxLength={60}
                  onChange={(event) => onChangeName(event.target.value)}
                />
              </label>
              <label className="dnd-line-field">
                <span>身份称号 DESIGNATION</span>
                <input
                  type="text"
                  className="dnd-line-input"
                  value={draftSubtitle}
                  maxLength={32}
                  onChange={(event) => onChangeSubtitle(event.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="dnd-edit-grid-3">
            <label className="dnd-line-field">
              <span>外文名 LATIN</span>
              <input
                type="text"
                className="dnd-line-input"
                value={draftDnd.latinName}
                maxLength={40}
                placeholder="ELARA VANE"
                onChange={(event) => {
                  const next = event.target.value;
                  onChangeDraftDnd((prev) => ({ ...prev, latinName: next }));
                }}
              />
            </label>
            <label className="dnd-line-field">
              <span>种族 SPECIES</span>
              <select
                className="dnd-line-select"
                aria-label="D&D 种族"
                value={draftDnd.speciesId}
                onChange={(event) => {
                  const next = event.target.value as DndSpeciesId;
                  onChangeDraftDnd((prev) => ({ ...prev, speciesId: next }));
                }}
              >
                {DND_SPECIES.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.zh} · {sp.en}
                  </option>
                ))}
              </select>
            </label>
            <label className="dnd-line-field">
              <span>背景 BACKGROUND</span>
              <select
                className="dnd-line-select"
                aria-label="D&D 背景"
                value={draftDnd.backgroundId}
                onChange={(event) => {
                  const next = event.target.value as DndBackgroundId;
                  onChangeDraftDnd((prev) => ({ ...prev, backgroundId: next }));
                }}
              >
                {DND_BACKGROUNDS.map((bg) => (
                  <option key={bg.id} value={bg.id}>
                    {bg.zh} · {bg.featZh}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="dnd-edit-grid-4">
            <label className="dnd-line-field">
              <span>等级 LV</span>
              <input
                type="number"
                className="dnd-line-input is-num"
                min={1}
                max={20}
                value={draftDnd.level}
                onChange={(event) => {
                  const next = parseIntOrFallback(
                    event.target.value,
                    draftDnd.level,
                  );
                  onChangeDraftDnd((prev) => ({ ...prev, level: next }));
                }}
              />
            </label>
            <label className="dnd-line-field">
              <span>HP /{derived.hpMax}</span>
              <input
                type="number"
                className="dnd-line-input is-num"
                min={0}
                max={derived.hpMax}
                value={draftDnd.hpCurrent}
                onChange={(event) => {
                  const next = parseIntOrFallback(
                    event.target.value,
                    draftDnd.hpCurrent,
                  );
                  onChangeDraftDnd((prev) => ({ ...prev, hpCurrent: next }));
                }}
              />
            </label>
            <label className="dnd-line-field">
              <span>阵营 ALIGNMENT</span>
              <select
                className="dnd-line-select"
                aria-label="D&D 阵营"
                value={draftDnd.alignment}
                onChange={(event) => {
                  const next = event.target.value;
                  onChangeDraftDnd((prev) => ({ ...prev, alignment: next }));
                }}
              >
                {DND_ALIGNMENTS.map((align) => (
                  <option key={align} value={align}>
                    {align}
                  </option>
                ))}
              </select>
            </label>
            {canAssignOwner ? (
              <label className="dnd-line-field">
                <span>归属 PLAYER</span>
                <select
                  className="dnd-line-select"
                  value={sheet.ownerUserId ?? ""}
                  onChange={(event) =>
                    onAssignOwner(event.target.value || null)
                  }
                >
                  <option value="">未分配</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="dnd-line-field">
                <span>察觉熟练</span>
                <select
                  className="dnd-line-select"
                  aria-label="察觉熟练度"
                  value={draftDnd.perceptionProf}
                  onChange={(event) => {
                    const next = Number(event.target.value) as 0 | 1 | 2;
                    onChangeDraftDnd((prev) => ({
                      ...prev,
                      perceptionProf: next,
                    }));
                  }}
                >
                  <option value={0}>无</option>
                  <option value={1}>熟练</option>
                  <option value={2}>专精</option>
                </select>
              </label>
            )}
          </div>

          <section className="dnd-form-section" aria-label="六维属性修订">
            <div className="dnd-form-bar">
              <span>SEC.01 // ABILITY SCORES · 六维属性</span>
              <em>
                AC {derived.ac} · PB +{derived.pb} · 先攻{" "}
                {formatSignedMod(derived.init)}
              </em>
            </div>
            <div className="dnd-edit-stats-6">
              {DND_ABILITIES.map((ab) => (
                <label key={ab.key} className="dnd-edit-stat-cell">
                  <span>
                    {ab.label} {formatSignedMod(derived.mods[ab.key])}
                  </span>
                  <input
                    type="number"
                    className="dnd-line-input is-num"
                    min={3}
                    max={20}
                    value={draftDnd.stats[ab.key]}
                    onChange={(event) => {
                      const nextScore = parseIntOrFallback(
                        event.target.value,
                        draftDnd.stats[ab.key],
                      );
                      onChangeDraftDnd((prev) => ({
                        ...prev,
                        stats: { ...prev.stats, [ab.key]: nextScore },
                      }));
                    }}
                  />
                </label>
              ))}
            </div>
          </section>

          <section
            className="dnd-form-section is-grow"
            aria-label="人物简介与背景修订"
          >
            <div className="dnd-form-bar">
              <span>SEC.03 // CHRONICLE · 人物简介与背景</span>
              <em>支持 / 斜杠指令</em>
            </div>
            <NotionNoteEditor
              className="phys-dossier-notion-editor dnd-ruled-editor is-grow"
              ariaLabel="人物简介编辑"
              role={effectiveRole}
              value={draftIntro}
              maxLength={800}
              fixedFloatingMenus
              placeholder="记录人物身世、誓言与随行装备… 键入 / 呼出排版指令"
              onChange={onChangeIntro}
              onSave={onSaveCore}
            />
          </section>
        </article>
      ),
    },
    {
      id: "dnd-edit-p2-class",
      chapter: "修订 · 职业与精通",
      pageBreakBefore: true,
      node: (
        <article
          className="dnd-form-sheet is-right-page is-editing"
          aria-label="D&D 2024 职业与武器精通修订"
        >
          <section className="dnd-form-section" aria-label="选择 D&D 2024 职业">
            <div className="dnd-form-bar">
              <span>SEC.02 // CLASS DIRECTORY · 职业纹章名录</span>
              <strong>
                {derived.cls.zh} · {derived.cls.subclassZh} (d
                {derived.cls.hitDie})
              </strong>
            </div>
            <div
              className="dnd-class-directory"
              role="group"
              aria-label="选择 D&D 2024 职业"
            >
              {DND_CLASSES.map((cls) => {
                const active = cls.id === draftDnd.classId;
                return (
                  <button
                    key={cls.id}
                    type="button"
                    className={`dnd-class-cell${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    style={{ "--dnd-item-accent": cls.print } as CSSProperties}
                    onClick={() => {
                      onChangeDraftDnd((prev) => {
                        const nextStats = { ...cls.defaultStats };
                        const nextDerived = computeDndDerived({
                          classId: cls.id,
                          speciesId: prev.speciesId,
                          backgroundId: prev.backgroundId,
                          level: prev.level,
                          hasShield: prev.hasShield,
                          stats: nextStats,
                          hpCurrent: 999,
                          perceptionProf: prev.perceptionProf,
                        });
                        return {
                          ...prev,
                          classId: cls.id,
                          stats: nextStats,
                          masteries: [...cls.defaultMasteries],
                          hpCurrent: nextDerived.hpMax,
                        };
                      });
                    }}
                  >
                    <img
                      className="dnd-class-etch"
                      src={DND_2024_ASSETS[cls.id].art}
                      alt=""
                      draggable={false}
                    />
                    <span className="dnd-class-names">
                      <strong>{cls.zh}</strong>
                      <span>{cls.en}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="dnd-form-section" aria-label="战术状态与武器精通">
            <div className="dnd-form-bar">
              <span>SEC.03 // TACTICAL &amp; WEAPON MASTERY · 战术与武器精通</span>
              <em>最多 4 项精通</em>
            </div>
            <div className="dnd-tactical-box">
              <div className="dnd-tactical-switches">
                <button
                  type="button"
                  className={`dnd-ink-toggle${draftDnd.hasShield ? " is-active" : ""}`}
                  aria-pressed={draftDnd.hasShield}
                  onClick={() =>
                    onChangeDraftDnd((prev) => ({
                      ...prev,
                      hasShield: !prev.hasShield,
                    }))
                  }
                >
                  {draftDnd.hasShield ? "■" : "□"} 持盾 (+2 AC)
                </button>
                <button
                  type="button"
                  className={`dnd-ink-toggle${draftDnd.heroicInspiration ? " is-active" : ""}`}
                  aria-pressed={draftDnd.heroicInspiration}
                  onClick={() =>
                    onChangeDraftDnd((prev) => ({
                      ...prev,
                      heroicInspiration: !prev.heroicInspiration,
                    }))
                  }
                >
                  {draftDnd.heroicInspiration ? "◆" : "◇"} 英勇激励
                </button>
                <label className="dnd-inline-mini-field">
                  <span>豁免胜</span>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={draftDnd.deathPass}
                    onChange={(event) => {
                      const next = parseIntOrFallback(
                        event.target.value,
                        draftDnd.deathPass,
                      );
                      onChangeDraftDnd((prev) => ({
                        ...prev,
                        deathPass: Math.max(0, Math.min(3, next)),
                      }));
                    }}
                  />
                </label>
                <label className="dnd-inline-mini-field">
                  <span>豁免败</span>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={draftDnd.deathFail}
                    onChange={(event) => {
                      const next = parseIntOrFallback(
                        event.target.value,
                        draftDnd.deathFail,
                      );
                      onChangeDraftDnd((prev) => ({
                        ...prev,
                        deathFail: Math.max(0, Math.min(3, next)),
                      }));
                    }}
                  />
                </label>
              </div>
              <div
                className="dnd-mastery-grid"
                role="group"
                aria-label="D&D 2024 武器精通"
              >
                {DND_WEAPON_MASTERIES.map((mastery) => {
                  const active = draftDnd.masteries.includes(mastery.id);
                  return (
                    <button
                      key={mastery.id}
                      type="button"
                      className={`dnd-ink-toggle${active ? " is-active" : ""}`}
                      aria-pressed={active}
                      onClick={() => {
                        onChangeDraftDnd((prev) => {
                          const exists = prev.masteries.includes(mastery.id);
                          if (exists) {
                            return {
                              ...prev,
                              masteries: prev.masteries.filter(
                                (id) => id !== mastery.id,
                              ),
                            };
                          }
                          if (prev.masteries.length >= 4) return prev;
                          return {
                            ...prev,
                            masteries: [...prev.masteries, mastery.id],
                          };
                        });
                      }}
                    >
                      {active ? "■" : "□"} {mastery.zh}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {showGmAudit && (
            <section
              className="dnd-form-audit-slip is-editing is-grow"
              aria-label="GM 机密备注附页"
            >
              <div className="dnd-form-audit-head">
                <span>
                  SEC.04 // DM EYES ONLY · GM 机密备注
                  {gmNotesDirty ? " (未保存)" : ""}
                </span>
                {gmNotesDirty && (
                  <button
                    type="button"
                    className="dnd-audit-save-link"
                    disabled={savingGmNotes}
                    onClick={onSaveGmNotes}
                  >
                    {savingGmNotes ? "封存中…" : "[ 封存机密 ]"}
                  </button>
                )}
              </div>
              <NotionNoteEditor
                className="phys-dossier-notion-editor dnd-ruled-editor is-compact"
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

          <footer className="dnd-form-colophon" aria-hidden="true">
            <span>REVISION CHARTER // D&amp;D 2024</span>
            <span>AUTO-SYNC ENABLED</span>
          </footer>
        </article>
      ),
    },
  ];
}
