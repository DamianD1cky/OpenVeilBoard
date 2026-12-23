import { useMemo } from "react";
import {
  COC_BACKGROUND_PILLARS,
  computeCocThresholds,
  computeCocWealth,
  extractDiceNotationFromCocDamage,
  normalizeCocDossier,
  type CocSkillEntry,
  type CocWeaponEntry,
} from "../domain/cocDossier";
import {
  COC_CHARACTERISTICS,
  COC_STATUS_STAMPS,
  type CocDerivedStats,
  type CocIdCardDraft,
} from "../domain/cocIdCard";
import type { SheetRollPayload } from "../domain/pluginRegistry";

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

export { CocDossierEditSections, type CocEditorIdentityFields } from "./CocDossierEditorWorkbench";
