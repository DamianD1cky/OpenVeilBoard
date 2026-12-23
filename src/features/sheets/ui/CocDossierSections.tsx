import { useMemo, useState, type CSSProperties } from "react";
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
  extractDiceNotationFromCocDamage,
  getCocAgeAdjustmentNote,
  normalizeCocDossier,
  type CocBackgroundPillarKey,
  type CocDossierData,
  type CocKeyConnectionKey,
  type CocSkillEntry,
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
import type { SheetRollPayload } from "../domain/pluginRegistry";

function parseIntOrFallback(raw: string, fallback: number): number {
  if (raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function CocElderCrest({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10.2" stroke="currentColor" strokeWidth="1.2" />
      <polygon
        points="12,3.4 14.3,9.8 20.8,9.8 15.5,13.6 17.6,19.8 12,16 6.4,19.8 8.5,13.6 3.2,9.8 9.7,9.8"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </svg>
  );
}

export function CocArchiveMark({
  era,
  compact = false,
}: {
  era: CocIdCardDraft["era"];
  compact?: boolean;
}) {
  return (
    <span
      className={`phys-coc-archive-mark${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      <CocElderCrest className="phys-coc-archive-mark-icon" />
      <span className="phys-coc-archive-mark-word">
        {era === "modern" ? "BUREAU · 7E" : "ARKHAM · 7E"}
      </span>
    </span>
  );
}

function triggerPercentRoll(
  onRoll: (payload: SheetRollPayload) => void,
  investigatorName: string,
  checkName: string,
  targetValue: number,
) {
  const { regular, hard, extreme } = computeCocThresholds(targetValue);
  onRoll({
    notation: "1d100",
    label: `${investigatorName} · ${checkName}（常规≤${regular} / 困难≤${hard} / 极难≤${extreme}）`,
  });
}

export function CocDossierBriefMetrics({
  investigatorName,
  coc,
  derived,
  onRoll,
}: {
  investigatorName: string;
  coc: CocIdCardDraft;
  derived: CocDerivedStats;
  onRoll: (payload: SheetRollPayload) => void;
}) {
  const dossier = useMemo(() => normalizeCocDossier(coc.dossier), [coc.dossier]);
  const wealth = useMemo(
    () => computeCocWealth(dossier.creditRating, coc.era),
    [dossier.creditRating, coc.era],
  );
  const activeStamps = COC_STATUS_STAMPS.filter((stamp) => coc.stamps[stamp.id]);

  return (
    <div className="phys-coc-brief" data-coc-era={coc.era}>
      <div className="phys-coc-vitals-grid">
        <div className="phys-coc-vital-box">
          <div className="phys-coc-vital-head">
            <span>HP 生命值</span>
            <em>重伤 ≥ {derived.majorWoundThreshold}</em>
          </div>
          <strong className="phys-coc-vital-num">
            {derived.hpCurrent}
            <small>/{derived.hpMax}</small>
          </strong>
        </div>

        <button
          type="button"
          className="phys-coc-vital-box phys-coc-vital-box--rollable phys-coc-vital-box--san"
          title="点击进行 1d100 理智检定"
          onClick={() =>
            onRoll({
              notation: "1d100",
              label: `${investigatorName} · 理智检定 SAN（当前 ${derived.sanCurrent} / 单日不定性线 ${derived.dailyInsaneThreshold}）`,
            })
          }
        >
          <div className="phys-coc-vital-head">
            <span>SAN 理智值 ⚄</span>
            <em>1/5: {derived.dailyInsaneThreshold}</em>
          </div>
          <strong className="phys-coc-vital-num">
            {derived.sanCurrent}
            <small>/{derived.sanMax}</small>
          </strong>
        </button>

        <div className="phys-coc-vital-box">
          <div className="phys-coc-vital-head">
            <span>MP 魔法值</span>
            <em>POW/5</em>
          </div>
          <strong className="phys-coc-vital-num">
            {derived.mpCurrent}
            <small>/{derived.mpMax}</small>
          </strong>
        </div>

        <button
          type="button"
          className="phys-coc-vital-box phys-coc-vital-box--rollable"
          title="点击进行 1d100 幸运检定"
          onClick={() =>
            onRoll({
              notation: "1d100",
              label: `${investigatorName} · 幸运检定 LUCK（≤${coc.luck}）`,
            })
          }
        >
          <div className="phys-coc-vital-head">
            <span>LUCK 幸运 ⚄</span>
            <em>CM {coc.mythos}%</em>
          </div>
          <strong className="phys-coc-vital-num">{coc.luck}</strong>
        </button>
      </div>

      <div className="phys-coc-derived-strip">
        <span>
          MOV <b>{derived.mov}</b>
          {derived.agePenalty > 0 ? `（年龄-${derived.agePenalty}）` : ""}
        </span>
        <span>
          体格 <b>{derived.build > 0 ? `+${derived.build}` : derived.build}</b>
        </span>
        <span>
          伤害加值 <b>{derived.db}</b>
        </span>
        <button
          type="button"
          className="phys-coc-inline-roll"
          title="点击进行 1d100 闪避检定"
          onClick={() =>
            triggerPercentRoll(onRoll, investigatorName, "闪避", derived.dodge)
          }
        >
          闪避 <b>{derived.dodge}%</b>
          <small>
            （{Math.floor(derived.dodge / 2)}/{Math.floor(derived.dodge / 5)}）
          </small>
        </button>
        <span>
          信用 <b>{dossier.creditRating}%</b> · {wealth.tierZh}
        </span>
      </div>

      {activeStamps.length > 0 && (
        <div className="phys-coc-active-stamps" aria-label="当前异常状态">
          {activeStamps.map((stamp) => (
            <span
              key={stamp.id}
              className={`phys-coc-stamp-pill phys-coc-stamp-pill--${stamp.tone}`}
            >
              <b>{stamp.zh}</b>
              <small>{stamp.en}</small>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function CocDossierReadSheet({
  investigatorName,
  coc,
  derived,
  canEdit,
  onRequestEdit,
  onRoll,
}: {
  investigatorName: string;
  coc: CocIdCardDraft;
  derived: CocDerivedStats;
  canEdit: boolean;
  onRequestEdit: () => void;
  onRoll: (payload: SheetRollPayload) => void;
}) {
  const dossier = useMemo(() => normalizeCocDossier(coc.dossier), [coc.dossier]);
  const wealth = useMemo(
    () => computeCocWealth(dossier.creditRating, coc.era),
    [dossier.creditRating, coc.era],
  );

  const coreDerivedSkills = useMemo<CocSkillEntry[]>(
    () => [
      {
        id: "__dodge",
        name: "闪避（基础 DEX/2）",
        base: derived.dodge,
        value: derived.dodge,
        checked: false,
      },
      {
        id: "__own_lang",
        name: "母语（基础 EDU）",
        base: coc.stats.edu,
        value: coc.stats.edu,
        checked: false,
      },
      {
        id: "__credit_rating",
        name: "信用评级",
        base: 0,
        value: dossier.creditRating,
        checked: false,
      },
      {
        id: "__cthulhu_mythos",
        name: "克苏鲁神话",
        base: 0,
        value: coc.mythos,
        checked: false,
      },
    ],
    [derived.dodge, coc.stats.edu, dossier.creditRating, coc.mythos],
  );

  const hasAnyBackground =
    COC_BACKGROUND_PILLARS.some(
      (pillar) => dossier.background[pillar.key].trim().length > 0,
    ) || Boolean(dossier.background.keyConnection);

  const hasTraumaOrMythos = Boolean(
    dossier.injuriesScars ||
      dossier.phobiasManias ||
      dossier.mythosTomesSpells ||
      dossier.encounters,
  );

  const hasGearOrFellows = Boolean(
    dossier.gear || dossier.fellowInvestigators,
  );

  return (
    <div className="phys-coc-dossier-read" data-coc-era={coc.era}>
      <section className="phys-dossier-block" aria-label="调查员八维属性">
        <div className="sheet-section-head phys-section-head">
          <span>八维属性 · CHARACTERISTICS（点击直接掷 1D100）</span>
          <em className="phys-coc-section-sub">常规 | 困难 1/2 | 极难 1/5</em>
        </div>
        <div className="phys-coc-char-grid">
          {COC_CHARACTERISTICS.map((ch) => {
            const thresholds = computeCocThresholds(coc.stats[ch.key]);
            return (
              <button
                key={ch.key}
                type="button"
                className="phys-coc-char-card"
                title={`点击掷 ${ch.zh} (${ch.label}) 1d100 检定`}
                onClick={() =>
                  triggerPercentRoll(
                    onRoll,
                    investigatorName,
                    `${ch.zh} ${ch.label}`,
                    thresholds.regular,
                  )
                }
              >
                <span className="phys-coc-char-head">
                  <b>{ch.label}</b>
                  <small>{ch.zh}</small>
                </span>
                <div className="phys-coc-char-boxes">
                  <strong className="phys-coc-char-reg">
                    {thresholds.regular}
                  </strong>
                  <div className="phys-coc-char-sub">
                    <span>{thresholds.hard}</span>
                    <span>{thresholds.extreme}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="phys-dossier-block" aria-label="调查员技能列表">
        <div className="sheet-section-head phys-section-head">
          <span>
            调查员技能 · INVESTIGATOR SKILLS（{dossier.skills.length} 项建档技能）
          </span>
          {canEdit && (
            <button
              type="button"
              className="phys-dossier-inline-edit-link"
              onClick={onRequestEdit}
            >
              编辑技能与成长勾选
            </button>
          )}
        </div>

        <div className="phys-coc-skill-grid">
          {dossier.skills.map((skill) => {
            const thresholds = computeCocThresholds(skill.value);
            const improved = skill.value > skill.base;
            return (
              <button
                key={skill.id}
                type="button"
                className={`phys-coc-skill-row${improved ? " is-trained" : ""}${skill.checked ? " is-checked" : ""}`}
                title={`点击掷 ${skill.name} 1d100 检定（基础 ${skill.base}%）`}
                onClick={() =>
                  triggerPercentRoll(
                    onRoll,
                    investigatorName,
                    skill.name,
                    thresholds.regular,
                  )
                }
              >
                <span
                  className={`phys-coc-skill-check${skill.checked ? " is-on" : ""}`}
                  aria-label={skill.checked ? "已标记成长" : "未标记成长"}
                >
                  {skill.checked ? "✓" : ""}
                </span>
                <span className="phys-coc-skill-name">
                  {skill.name}
                  <small>({String(skill.base).padStart(2, "0")}%)</small>
                </span>
                <span className="phys-coc-skill-vals">
                  <strong>{thresholds.regular}</strong>
                  <em>
                    {thresholds.hard}/{thresholds.extreme}
                  </em>
                </span>
              </button>
            );
          })}
          {coreDerivedSkills.map((skill) => {
            const thresholds = computeCocThresholds(skill.value);
            return (
              <button
                key={skill.id}
                type="button"
                className="phys-coc-skill-row is-derived"
                title={`点击掷 ${skill.name} 1d100 检定`}
                onClick={() =>
                  triggerPercentRoll(
                    onRoll,
                    investigatorName,
                    skill.name,
                    thresholds.regular,
                  )
                }
              >
                <span className="phys-coc-skill-check is-fixed">·</span>
                <span className="phys-coc-skill-name">{skill.name}</span>
                <span className="phys-coc-skill-vals">
                  <strong>{thresholds.regular}</strong>
                  <em>
                    {thresholds.hard}/{thresholds.extreme}
                  </em>
                </span>
              </button>
            );
          })}
        </div>
        {dossier.skills.length === 0 && (
          <p className="phys-coc-empty-hint">
            尚未录入本职/兴趣技能；点击右上角「编辑」可从 CoC 7e 规则书技能表一键添加。
          </p>
        )}
      </section>

      <section className="phys-dossier-block" aria-label="武器与战斗">
        <div className="sheet-section-head phys-section-head">
          <span>武器与战斗 · WEAPONS & COMBAT</span>
          <em className="phys-coc-section-sub">
            DB {derived.db} · 体格 {derived.build > 0 ? `+${derived.build}` : derived.build}
          </em>
        </div>

        {dossier.weapons.length > 0 ? (
          <div className="phys-coc-weapon-table-wrap">
            <table className="phys-coc-weapon-table">
              <thead>
                <tr>
                  <th>武器</th>
                  <th>技能（常规/半/1/5）</th>
                  <th>伤害</th>
                  <th>射程</th>
                  <th>次数</th>
                  <th>装弹</th>
                  <th>故障</th>
                </tr>
              </thead>
              <tbody>
                {dossier.weapons.map((weapon) => {
                  const t = computeCocThresholds(weapon.skillValue);
                  const dmgNotation = extractDiceNotationFromCocDamage(
                    weapon.damage,
                    derived.db,
                  );
                  return (
                    <tr key={weapon.id}>
                      <td className="phys-coc-weapon-name">{weapon.name}</td>
                      <td>
                        <button
                          type="button"
                          className="phys-coc-table-roll-btn"
                          title={`使用 ${weapon.skillName} 攻击检定`}
                          onClick={() =>
                            triggerPercentRoll(
                              onRoll,
                              investigatorName,
                              `${weapon.name}·${weapon.skillName}`,
                              t.regular,
                            )
                          }
                        >
                          <strong>{t.regular}%</strong>{" "}
                          <small>
                            ({t.hard}/{t.extreme})
                          </small>
                        </button>
                      </td>
                      <td>
                        {dmgNotation ? (
                          <button
                            type="button"
                            className="phys-coc-table-roll-btn"
                            title={`掷伤害 ${dmgNotation}`}
                            onClick={() =>
                              onRoll({
                                notation: dmgNotation,
                                label: `${investigatorName} · ${weapon.name} 伤害 (${weapon.damage})`,
                              })
                            }
                          >
                            {weapon.damage}
                          </button>
                        ) : (
                          weapon.damage
                        )}
                      </td>
                      <td>{weapon.range}</td>
                      <td>{weapon.attacks}</td>
                      <td>{weapon.ammo}</td>
                      <td>{weapon.malfunction}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="phys-coc-empty-hint">
            默认徒手格斗（斗殴 25% · 伤害 1D3{derived.db === "0" ? "" : derived.db}），可在编辑模式增补随身武器。
          </p>
        )}
      </section>

      <section className="phys-dossier-block" aria-label="信用评级与资产">
        <div className="sheet-section-head phys-section-head">
          <span>
            信用评级与资产 · CASH & ASSETS（{coc.era === "modern" ? "现代" : "1920s"}标准）
          </span>
          <em className="phys-coc-section-sub">
            CR {dossier.creditRating}% · {wealth.tierZh} {wealth.tierEn}
          </em>
        </div>
        <dl className="phys-coc-wealth-grid">
          <div className="phys-coc-wealth-cell">
            <dt>生活水平</dt>
            <dd>
              {wealth.tierZh} <small>{wealth.tierEn}</small>
            </dd>
          </div>
          <div className="phys-coc-wealth-cell">
            <dt>消费水平</dt>
            <dd>{wealth.spendingLevel}</dd>
          </div>
          <div className="phys-coc-wealth-cell">
            <dt>现金</dt>
            <dd>{wealth.cash}</dd>
          </div>
          <div className="phys-coc-wealth-cell">
            <dt>其他资产</dt>
            <dd>{wealth.assets}</dd>
          </div>
        </dl>
        <p className="phys-coc-wealth-note">
          {wealth.housingNote}
          {dossier.assetsNotes ? `｜明细：${dossier.assetsNotes}` : ""}
        </p>
      </section>

      <section className="phys-dossier-block" aria-label="调查员背景故事六要素">
        <div className="sheet-section-head phys-section-head">
          <span>调查员背景 · BACKSTORY & KEY CONNECTION</span>
          <em className="phys-coc-section-sub">★ 关键连接受保护 · 失去需 SAN 1/1D6</em>
        </div>

        {hasAnyBackground ? (
          <div className="phys-coc-backstory-grid">
            {COC_BACKGROUND_PILLARS.map((pillar) => {
              const text = dossier.background[pillar.key];
              const isKey =
                pillar.canBeKeyConnection &&
                dossier.background.keyConnection === pillar.key;
              return (
                <article
                  key={pillar.key}
                  className={`phys-coc-backstory-card${isKey ? " is-key-connection" : ""}`}
                >
                  <header className="phys-coc-backstory-head">
                    <span>
                      {pillar.zh} <small>{pillar.en}</small>
                    </span>
                    {isKey && (
                      <em className="phys-coc-key-badge">★ 关键连接</em>
                    )}
                  </header>
                  <p className={text ? "" : "is-muted"}>
                    {text || "尚未记录…"}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="phys-coc-empty-hint">
            尚未填写背景故事六要素（形象描述、思想与信念、重要之人、意义非凡之地、宝贵之物、特质）。
          </p>
        )}
      </section>

      {(hasTraumaOrMythos || hasGearOrFellows) && (
        <section className="phys-dossier-block" aria-label="创伤、异界记录与装备">
          <div className="sheet-section-head phys-section-head">
            <span>创伤、神话记录与随身装备 · TRAUMA, MYTHOS & GEAR</span>
          </div>
          <div className="phys-coc-ledger-grid">
            {dossier.injuriesScars && (
              <div className="phys-coc-ledger-cell">
                <strong>伤口与疤痕 · INJURIES & SCARS</strong>
                <p>{dossier.injuriesScars}</p>
              </div>
            )}
            {dossier.phobiasManias && (
              <div className="phys-coc-ledger-cell is-warn">
                <strong>恐惧症与躁狂症 · PHOBIAS & MANIAS</strong>
                <p>{dossier.phobiasManias}</p>
              </div>
            )}
            {dossier.mythosTomesSpells && (
              <div className="phys-coc-ledger-cell">
                <strong>神话典籍、法术与造物 · TOMES & SPELLS</strong>
                <p>{dossier.mythosTomesSpells}</p>
              </div>
            )}
            {dossier.encounters && (
              <div className="phys-coc-ledger-cell">
                <strong>第三类接触 · ENCOUNTERS WITH STRANGE ENTITIES</strong>
                <p>{dossier.encounters}</p>
              </div>
            )}
            {dossier.gear && (
              <div className="phys-coc-ledger-cell">
                <strong>随身装备与物品 · GEAR & POSSESSIONS</strong>
                <p>{dossier.gear}</p>
              </div>
            )}
            {dossier.fellowInvestigators && (
              <div className="phys-coc-ledger-cell">
                <strong>调查员同伴 · FELLOW INVESTIGATORS</strong>
                <p>{dossier.fellowInvestigators}</p>
              </div>
            )}
          </div>
        </section>
      )}

      <footer className="phys-coc-detail-colophon">
        <div className="phys-coc-quick-rules">
          <span>
            <b>检定速查</b>：常规 ≤ 技能 · 困难 ≤ 1/2 · 极难 ≤ 1/5 · 01 大成功 · 满50以上 100 大失败（低于50则 96–100）
          </span>
          <span>
            <b>伤病疯狂</b>：单次失血 ≥ HP/2 触发重伤 · 单次失理智 ≥ 5 过 INT 临时疯狂 · 单日失理智 ≥ 当前SAN/5 不定性疯狂
          </span>
        </div>
        <div className="phys-coc-colophon-bar" aria-hidden="true">
          <CocArchiveMark era={coc.era} compact />
          <span>
            {coc.era === "modern"
              ? "BUREAU CASE LEDGER // CALL OF CTHULHU 7TH ED."
              : "MISKATONIC ARCHIVES // FORM 1920-7E · KEEP YOUR SANITY"}
          </span>
        </div>
      </footer>
    </div>
  );
}

export function CocDossierEditSections({
  draftCoc,
  cocDerived,
  onChangeDraftCoc,
}: {
  draftCoc: CocIdCardDraft;
  cocDerived: CocDerivedStats;
  onChangeDraftCoc: (updater: (prev: CocIdCardDraft) => CocIdCardDraft) => void;
}) {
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

  return (
    <div
      className="phys-trpg-fields phys-coc-editor"
      data-coc-editor="true"
      style={
        {
          "--trpg-form-accent":
            draftCoc.era === "modern" ? "#234a73" : "#6e4b26",
        } as CSSProperties
      }
    >
      <div className="phys-trpg-head-bar">
        <span>时代与模板快填</span>
        <div className="phys-trpg-presets">
          {(
            [
              { era: "1920s", label: "1920s 经典" },
              { era: "modern", label: "现代局证" },
            ] as const
          ).map((item) => (
            <button
              key={item.era}
              type="button"
              className="phys-trpg-chip-btn"
              aria-pressed={draftCoc.era === item.era}
              onClick={() =>
                onChangeDraftCoc((prev) => ({ ...prev, era: item.era }))
              }
            >
              {item.label}
            </button>
          ))}
          {COC_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="phys-trpg-chip-btn"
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
              套用：{preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="phys-trpg-grid-4">
        <label className="sheet-field phys-ruled-field">
          <span>职业</span>
          <input
            type="text"
            value={draftCoc.occupation}
            maxLength={COC_TEXT_MAX_LENGTH}
            placeholder="如 记者 · JOURNALIST"
            onChange={(event) => {
              const nextValue = event.target.value;
              onChangeDraftCoc((prev) => ({ ...prev, occupation: nextValue }));
            }}
          />
        </label>
        <label className="sheet-field phys-ruled-field">
          <span>外文名</span>
          <input
            type="text"
            value={draftCoc.latinName}
            maxLength={COC_TEXT_MAX_LENGTH}
            placeholder="如 HARVEY WALTERS"
            onChange={(event) => {
              const nextValue = event.target.value;
              onChangeDraftCoc((prev) => ({ ...prev, latinName: nextValue }));
            }}
          />
        </label>
        <label className="sheet-field phys-ruled-field">
          <span>性别</span>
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
        <label className="sheet-field phys-ruled-field">
          <span>居住地</span>
          <input
            type="text"
            value={draftCoc.residence}
            maxLength={COC_TEXT_MAX_LENGTH}
            placeholder="阿卡姆 · ARKHAM, MA"
            onChange={(event) => {
              const nextValue = event.target.value;
              onChangeDraftCoc((prev) => ({ ...prev, residence: nextValue }));
            }}
          />
        </label>
      </div>

      <div className="phys-card-edit-grid-2">
        <label className="sheet-field phys-ruled-field">
          <span>出身地 · BIRTHPLACE</span>
          <input
            type="text"
            value={dossier.birthplace}
            maxLength={COC_DOSSIER_SHORT_TEXT_MAX}
            placeholder="如 波士顿 · BOSTON, MA"
            onChange={(event) => {
              const nextValue = event.target.value;
              updateDossier((prev) => ({ ...prev, birthplace: nextValue }));
            }}
          />
        </label>
        <label className="sheet-field phys-ruled-field">
          <span>资产备注（房产 / 载具 / 投资）</span>
          <input
            type="text"
            value={dossier.assetsNotes}
            maxLength={COC_DOSSIER_LONG_TEXT_MAX}
            placeholder="如 纽约公寓租约、藏书与古董…"
            onChange={(event) => {
              const nextValue = event.target.value;
              updateDossier((prev) => ({ ...prev, assetsNotes: nextValue }));
            }}
          />
        </label>
      </div>

      <div className="phys-coc-stats-7">
        <label className="phys-trpg-num-field">
          <span>年龄</span>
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
        <label className="phys-trpg-num-field">
          <span>HP /{cocDerived.hpMax}</span>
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
              onChangeDraftCoc((prev) => ({ ...prev, hpCurrent: nextHp }));
            }}
          />
        </label>
        <label className="phys-trpg-num-field">
          <span>SAN /{cocDerived.sanMax}</span>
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
              onChangeDraftCoc((prev) => ({ ...prev, sanCurrent: nextSan }));
            }}
          />
        </label>
        <label className="phys-trpg-num-field">
          <span>MP /{cocDerived.mpMax}</span>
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
              onChangeDraftCoc((prev) => ({ ...prev, mpCurrent: nextMp }));
            }}
          />
        </label>
        <label className="phys-trpg-num-field">
          <span>幸运</span>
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
        <label className="phys-trpg-num-field">
          <span>神话 CM</span>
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
              onChangeDraftCoc((prev) => ({ ...prev, mythos: nextMythos }));
            }}
          />
        </label>
        <label className="phys-trpg-num-field">
          <span>信用评级</span>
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
              updateDossier((prev) => ({ ...prev, creditRating: nextCr }));
            }}
          />
        </label>
      </div>

      <div className="phys-trpg-stats-8">
        {COC_CHARACTERISTICS.map((charSpec) => {
          const val = draftCoc.stats[charSpec.key];
          const t = computeCocThresholds(val);
          return (
            <label key={charSpec.key} className="phys-trpg-num-field">
              <span>
                {charSpec.label} {charSpec.zh}
              </span>
              <input
                type="number"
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
              <em className="phys-coc-threshold-sub">
                {t.hard} / {t.extreme}
              </em>
            </label>
          );
        })}
      </div>

      <div className="phys-trpg-head-bar">
        <span>状态红戳</span>
        <div
          className="phys-trpg-presets"
          role="group"
          aria-label="CoC 状态红戳"
        >
          {COC_STATUS_STAMPS.map((stamp) => {
            const active = draftCoc.stamps[stamp.id];
            return (
              <button
                key={stamp.id}
                type="button"
                className="phys-trpg-chip-btn"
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

      <p className="phys-trpg-derived-note">
        HP {cocDerived.hpCurrent}/{cocDerived.hpMax}（重伤 ≥
        {cocDerived.majorWoundThreshold}）· SAN {cocDerived.sanCurrent}/
        {cocDerived.sanMax}（单日 ≥{cocDerived.dailyInsaneThreshold}）· MOV{" "}
        {cocDerived.mov} · 体格 {cocDerived.build} · DB {cocDerived.db} · 闪避{" "}
        {cocDerived.dodge}% ｜ 生活：{wealth.tierZh}（消费 {wealth.spendingLevel} ·
        现金 {wealth.cash} · 资产 {wealth.assets}）｜ 技能点参考：本职 EDU×4=
        {budget.eduX4Points} / 兴趣 INT×2={budget.interestPoints} ｜ {ageNote}
      </p>

      <div className="phys-coc-editor-subblock">
        <div className="phys-trpg-head-bar">
          <span>
            调查员技能与成长勾选（{dossier.skills.length}/{COC_MAX_SKILLS}）
          </span>
          <div className="phys-coc-skill-add-bar">
            <select
              aria-label="选择 CoC 7e 标准技能"
              className="phys-dossier-select"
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
              className="phys-trpg-chip-btn"
              onClick={handleAddCatalogSkill}
            >
              + 添加标准技能
            </button>
          </div>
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
                  parseIntOrFallback(event.target.value, customSkillValue),
                )
              }
            />
          </label>
          <button
            type="button"
            className="phys-trpg-chip-btn"
            onClick={handleAddCustomSkill}
          >
            + 新增
          </button>
        </div>

        {dossier.skills.length > 0 && (
          <div className="phys-coc-skill-edit-grid">
            {dossier.skills.map((skill, idx) => {
              const t = computeCocThresholds(skill.value);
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
                        skills: prev.skills.map((item, i) =>
                          i === idx ? { ...item, checked: !item.checked } : item,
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
                        skills: prev.skills.map((item, i) =>
                          i === idx ? { ...item, name: nextName } : item,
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
                        skills: prev.skills.map((item, i) =>
                          i === idx ? { ...item, value: nextVal } : item,
                        ),
                      }));
                    }}
                  />
                  <span className="phys-coc-skill-edit-sub">
                    {t.hard}/{t.extreme}
                  </span>
                  <button
                    type="button"
                    className="phys-coc-row-remove"
                    aria-label={`移除技能 ${skill.name}`}
                    onClick={() =>
                      updateDossier((prev) => ({
                        ...prev,
                        skills: prev.skills.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="phys-coc-editor-subblock">
        <div className="phys-trpg-head-bar">
          <span>
            武器列表（{dossier.weapons.length}/{COC_MAX_WEAPONS}）
          </span>
          <div className="phys-trpg-presets">
            {COC_WEAPON_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="phys-trpg-chip-btn"
                onClick={() => handleAddPresetWeapon(preset.id)}
              >
                + {preset.label}
              </button>
            ))}
            <button
              type="button"
              className="phys-trpg-chip-btn"
              onClick={handleAddBlankWeapon}
            >
              + 自定义武器
            </button>
          </div>
        </div>

        {dossier.weapons.length > 0 && (
          <div className="phys-coc-weapon-edit-list">
            {dossier.weapons.map((weapon, idx) => {
              const patchWeapon = (patch: Partial<CocWeaponEntry>) =>
                updateDossier((prev) => ({
                  ...prev,
                  weapons: prev.weapons.map((item, i) =>
                    i === idx ? { ...item, ...patch } : item,
                  ),
                }));
              return (
                <div key={weapon.id} className="phys-coc-weapon-edit-row">
                  <input
                    type="text"
                    aria-label="武器名"
                    placeholder="武器名称"
                    value={weapon.name}
                    maxLength={36}
                    onChange={(event) => patchWeapon({ name: event.target.value })}
                  />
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
                  <input
                    type="text"
                    aria-label="伤害"
                    placeholder="伤害如 1D10"
                    value={weapon.damage}
                    maxLength={24}
                    onChange={(event) =>
                      patchWeapon({ damage: event.target.value })
                    }
                  />
                  <input
                    type="text"
                    aria-label="射程"
                    placeholder="射程"
                    value={weapon.range}
                    maxLength={20}
                    onChange={(event) => patchWeapon({ range: event.target.value })}
                  />
                  <input
                    type="text"
                    aria-label="每轮次数"
                    placeholder="次数"
                    value={weapon.attacks}
                    maxLength={12}
                    onChange={(event) =>
                      patchWeapon({ attacks: event.target.value })
                    }
                  />
                  <input
                    type="text"
                    aria-label="装弹量"
                    placeholder="装弹"
                    value={weapon.ammo}
                    maxLength={12}
                    onChange={(event) => patchWeapon({ ammo: event.target.value })}
                  />
                  <input
                    type="text"
                    aria-label="故障值"
                    placeholder="故障"
                    value={weapon.malfunction}
                    maxLength={12}
                    onChange={(event) =>
                      patchWeapon({ malfunction: event.target.value })
                    }
                  />
                  <button
                    type="button"
                    className="phys-coc-row-remove"
                    aria-label={`移除武器 ${weapon.name}`}
                    onClick={() =>
                      updateDossier((prev) => ({
                        ...prev,
                        weapons: prev.weapons.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="phys-coc-editor-subblock">
        <div className="phys-trpg-head-bar">
          <span>背景故事六要素与关键背景连接（★）</span>
          <div className="phys-trpg-presets">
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
                className="phys-trpg-chip-btn"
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
              <label
                key={pillar.key}
                className={`sheet-field phys-ruled-field phys-coc-textarea-field${isKey ? " is-key-connection" : ""}`}
              >
                <span>
                  {isKey ? "★ " : ""}
                  {pillar.zh} · {pillar.en}
                </span>
                <textarea
                  rows={2}
                  value={dossier.background[pillar.key]}
                  maxLength={COC_DOSSIER_LONG_TEXT_MAX}
                  placeholder={pillar.placeholder}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    updateDossier((prev) => ({
                      ...prev,
                      background: {
                        ...prev.background,
                        [pillar.key as CocBackgroundPillarKey]: nextVal,
                      },
                    }));
                  }}
                />
              </label>
            );
          })}
        </div>
      </div>

      <div className="phys-coc-editor-subblock">
        <div className="phys-trpg-head-bar">
          <span>创伤、神话记录、随身装备与调查员同伴</span>
        </div>
        <div className="phys-coc-backstory-edit-grid">
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>伤口与疤痕 · INJURIES & SCARS</span>
            <textarea
              rows={2}
              value={dossier.injuriesScars}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="记录重伤痕迹、手术疤痕与旧疾…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({ ...prev, injuriesScars: nextVal }));
              }}
            />
          </label>
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>恐惧症与躁狂症 · PHOBIAS & MANIAS</span>
            <textarea
              rows={2}
              value={dossier.phobiasManias}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="记录疯狂症状、恐惧源与强迫症…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({ ...prev, phobiasManias: nextVal }));
              }}
            />
          </label>
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>神话典籍、法术与造物 · TOMES & SPELLS</span>
            <textarea
              rows={2}
              value={dossier.mythosTomesSpells}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="记录已阅读的禁忌古籍、习得法术与神秘造物…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({
                  ...prev,
                  mythosTomesSpells: nextVal,
                }));
              }}
            />
          </label>
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>第三类接触 · STRANGE ENCOUNTERS</span>
            <textarea
              rows={2}
              value={dossier.encounters}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="记录遭遇过的神话生物与异界现象…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({ ...prev, encounters: nextVal }));
              }}
            />
          </label>
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>随身装备与物品 · GEAR & POSSESSIONS</span>
            <textarea
              rows={2}
              value={dossier.gear}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="笔记本、手电筒、相机、急救包、证件…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({ ...prev, gear: nextVal }));
              }}
            />
          </label>
          <label className="sheet-field phys-ruled-field phys-coc-textarea-field">
            <span>调查员同伴 · FELLOW INVESTIGATORS</span>
            <textarea
              rows={2}
              value={dossier.fellowInvestigators}
              maxLength={COC_DOSSIER_LONG_TEXT_MAX}
              placeholder="同行队友姓名、职业与彼此关系…"
              onChange={(event) => {
                const nextVal = event.target.value;
                updateDossier((prev) => ({
                  ...prev,
                  fellowInvestigators: nextVal,
                }));
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
