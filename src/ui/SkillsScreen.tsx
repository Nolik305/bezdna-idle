import { useGame } from "../game/useGame";
import { skillsFor, procsFor, passivesFor, skillCost, passiveResetCost, SKILL_LEVEL_CAP, SKILL_ENHANCE_COST, SKILL_ENHANCE_CHANCE, SKILL_ENHANCE_CAP, SKILL_ENHANCE_STEP } from "../game/data";
import { fmt, skillEnhancementMult } from "../game/logic";
import { Icon, SectionTitle } from "./bits";

export function SkillsScreen() {
  const { s, d, stats, enhanceSkill, enhancementPending, enhancementBusy, enhancementOnline, enhancementMessage } = useGame();
  const busy = enhancementPending || enhancementBusy;
  const skills = skillsFor(s.hero.classId, s.path, s.hero.level);
  const procs = procsFor(s.hero.classId, s.path);

  return (
    <div className="flex flex-col gap-3">
      <div className="panel px-3 py-2.5 flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-lg bg-gold/12 border border-gold/40 grid place-items-center text-gold">
          <Icon n="spark" className="w-5 h-5" />
        </div>
        <div className="flex-1">
          <div className="font-display text-[13px] text-fog">ОЧКИ НАВЫКОВ: <span className="text-gold">{s.hero.skillPoints}</span></div>
          <div className="text-[10px] text-dim">+1 за уровень героя. Тратьте с умом (или нет).</div>
        </div>
      </div>

      <div className="panel p-3">
        <SectionTitle icon="bolt">АКТИВНЫЕ СКИЛЫ</SectionTitle>
        <div className="text-[10px] text-dim mb-2">
          Усиление: шанс {SKILL_ENHANCE_CHANCE * 100}%, {SKILL_ENHANCE_COST} кристаллов за каждую попытку.
          Неудача тратит кристаллы, но не снижает ранг. Каждый ранг: +{SKILL_ENHANCE_STEP * 100}% урона навыка, максимум +{SKILL_ENHANCE_CAP * SKILL_ENHANCE_STEP * 100}%.
          {!enhancementOnline && <div className="text-arc">Усиление доступно только онлайн.</div>}
        </div>
        {enhancementMessage && <div className="text-[11px] text-arc mb-2" role="status">{enhancementMessage}</div>}
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-abyss/60 border border-line/60 rounded-xl p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 shrink-0 rounded-lg grid place-items-center border text-gold border-gold/40 bg-gold/10">
                <Icon n={s.hero.classId === "archer" ? "bow" : "staff"} className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-[12px] text-fog truncate">Атака</span>
                  <span className="shrink-0 text-[8px] font-bold px-1 py-px rounded bg-panel2 border border-line text-arc">база</span>
                </div>
                <div className="text-[9px] text-dim/80 leading-snug">~{fmt(stats.dmg)} урона · КД {(1 / stats.as).toFixed(2)}с · {stats.as.toFixed(2)} атак/с</div>
              </div>
            </div>
            <div className="text-[9px] text-dim leading-snug">
              Основной спам: бьёт сама, ранг не качается — растёт через «Урон» и «Скорость атаки». Крит {stats.crit.toFixed(0)}%.
            </div>
          </div>
          {skills.map(sk => {
            const lvl = Math.min(SKILL_LEVEL_CAP, s.skills[sk.id] || 1);
            const locked = s.hero.level < sk.unlockLevel;
            const cost = skillCost(lvl);
            const rank = Math.min(SKILL_ENHANCE_CAP, Math.max(0, Math.floor(s.skillEnhancements?.[sk.id] || 0)));
            const bonus = Math.round(rank * SKILL_ENHANCE_STEP * 100);
            const nextBonus = Math.round(Math.min(SKILL_ENHANCE_CAP, rank + 1) * SKILL_ENHANCE_STEP * 100);
            const total = stats.dmg * sk.mult(lvl) * sk.hits(lvl) * (1 + stats.extraSkillDamagePct / 100) * skillEnhancementMult(s, sk.id);
            const cd = s.battle.cds[sk.id] || 0;
            const canAfford = !busy && !locked && lvl < SKILL_LEVEL_CAP && s.hero.gold >= cost;
            const canEnhance = !busy && enhancementOnline && !locked && rank < SKILL_ENHANCE_CAP && s.hero.gems >= SKILL_ENHANCE_COST;
            return (
              <div key={sk.id} className={`relative bg-abyss/60 border rounded-xl p-2.5 flex flex-col gap-1.5 ${locked ? "border-line/40 opacity-70" : "border-line/60"}`}>
                <div className="flex items-center gap-2">
                  <div className={`w-9 h-9 shrink-0 rounded-lg grid place-items-center border ${locked ? "text-dim border-line" : "text-ember border-ember/40 bg-ember/10"}`}>
                    <Icon n={locked ? "lock" : sk.icon} className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-[12px] text-fog leading-tight">{sk.name}</span>
                      {sk.path && <span className="shrink-0 text-[8px] font-bold px-1 py-px rounded bg-panel2 border border-line text-dim">путь</span>}
                      <span className="shrink-0 text-[8px] font-bold px-1 py-px rounded bg-panel2 border border-line text-arc">ур.{lvl}</span>
                    </div>
                    <div className="text-[9px] text-dim/80 truncate">{locked ? `откроется с ${sk.unlockLevel} ур.` : `~${fmt(total)} урона · КД ${(sk.cd * (1 - stats.cooldownPct / 100)).toFixed(1)}с${cd > 0 ? ` · ${cd.toFixed(0)}с` : ""}`}</div>
                  </div>
                </div>
                <div className="text-[9px] text-dim leading-snug">{locked ? "" : sk.desc(lvl)}</div>
                <div className="mt-auto flex flex-col gap-1.5 pt-1">
                  <button disabled={!canAfford} onClick={() => d({ type: "LEVEL_SKILL", id: sk.id })}
                    className="btn btn-gold w-full py-1.5 text-[10px] flex items-center justify-center gap-1">
                    <Icon n="plus" className="w-3 h-3" />
                    {lvl >= SKILL_LEVEL_CAP ? `Уровень ${SKILL_LEVEL_CAP} — максимум` : <span className="flex items-center gap-0.5"><Icon n="coin" className="w-3 h-3" filled />{fmt(cost)}</span>}
                  </button>
                  <div className="text-[9px] text-arc min-h-8">
                    Усиление +{rank}/{SKILL_ENHANCE_CAP}: урон +{bonus}%
                    <div>{rank >= SKILL_ENHANCE_CAP ? "Максимальное усиление" : `При успехе: +${rank + 1}, урон +${nextBonus}%`}</div>
                  </div>
                  <button disabled={!canEnhance} onClick={() => void enhanceSkill(sk.id)}
                    aria-label={`Усилить ${sk.name}: ${SKILL_ENHANCE_COST} кристаллов, шанс ${SKILL_ENHANCE_CHANCE * 100}%`}
                    className="btn btn-arc w-full py-1.5 text-[10px]">
                    Усилить · {SKILL_ENHANCE_COST} кристаллов
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {procs.length > 0 && (
        <div className="panel p-3">
          <SectionTitle icon="spark" right={<span className="text-[10px] text-dim">срабатывают сами</span>}>ПРОКИ ПУТИ</SectionTitle>
          <div className="text-[10px] text-dim mb-2">
            Общие навыки на выбранном пути ушли из ротации: кнопки нет, прок вылетает сам от ударов автоатаки.
            Ранг и усиление по-прежнему его кормят.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {procs.map(({ skill, proc }) => {
              const lvl = Math.min(SKILL_LEVEL_CAP, s.skills[skill.id] || 1);
              const locked = s.hero.level < skill.unlockLevel;
              const cost = skillCost(lvl);
              const rank = Math.min(SKILL_ENHANCE_CAP, Math.max(0, Math.floor(s.skillEnhancements?.[skill.id] || 0)));
              const bonus = Math.round(rank * SKILL_ENHANCE_STEP * 100);
              const nextBonus = Math.round(Math.min(SKILL_ENHANCE_CAP, rank + 1) * SKILL_ENHANCE_STEP * 100);
              const canAfford = !busy && !locked && lvl < SKILL_LEVEL_CAP && s.hero.gold >= cost;
              const canEnhance = !busy && enhancementOnline && !locked && rank < SKILL_ENHANCE_CAP && s.hero.gems >= SKILL_ENHANCE_COST;
              return (
                <div key={skill.id} className={`bg-abyss/60 border rounded-xl p-2.5 flex flex-col gap-1.5 ${locked ? "border-line/40 opacity-70" : "border-arc/40"}`}>
                  <div className="flex items-center gap-2">
                    <div className={`w-9 h-9 shrink-0 rounded-lg grid place-items-center border ${locked ? "text-dim border-line" : "text-arc border-arc/40 bg-arc/10"}`}>
                      <Icon n={locked ? "lock" : proc.icon} className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display text-[12px] text-fog leading-tight truncate">{proc.name}</span>
                        <span className="shrink-0 text-[8px] font-bold px-1 py-px rounded bg-panel2 border border-line text-dim">прок</span>
                        <span className="shrink-0 text-[8px] font-bold px-1 py-px rounded bg-panel2 border border-line text-arc">ур.{lvl}</span>
                      </div>
                      <div className="text-[9px] text-dim/80 truncate">{locked ? `откроется с ${skill.unlockLevel} ур.` : `был: «${skill.name}»`}</div>
                    </div>
                  </div>
                  <div className="text-[9px] text-dim leading-snug">{locked ? "" : proc.desc(lvl)}</div>
                  <div className="mt-auto flex flex-col gap-1.5 pt-1">
                    <button disabled={!canAfford} onClick={() => d({ type: "LEVEL_SKILL", id: skill.id })}
                      className="btn btn-gold w-full py-1.5 text-[10px] flex items-center justify-center gap-1">
                      <Icon n="plus" className="w-3 h-3" />
                      {lvl >= SKILL_LEVEL_CAP ? `Уровень ${SKILL_LEVEL_CAP} — максимум` : <span className="flex items-center gap-0.5"><Icon n="coin" className="w-3 h-3" filled />{fmt(cost)}</span>}
                    </button>
                    <div className="text-[9px] text-arc min-h-8">
                      Усиление +{rank}/{SKILL_ENHANCE_CAP}: урон +{bonus}%
                      <div>{rank >= SKILL_ENHANCE_CAP ? "Максимальное усиление" : `При успехе: +${rank + 1}, урон +${nextBonus}%`}</div>
                    </div>
                    <button disabled={!canEnhance} onClick={() => void enhanceSkill(skill.id)}
                      aria-label={`Усилить ${proc.name}: ${SKILL_ENHANCE_COST} кристаллов, шанс ${SKILL_ENHANCE_CHANCE * 100}%`}
                      className="btn btn-arc w-full py-1.5 text-[10px]">
                      Усилить · {SKILL_ENHANCE_COST} кристаллов
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(() => {
        const list = passivesFor(s.hero.classId, s.path);
        const byId = new Map(list.map(p => [p.id, p]));
        const spent = list.reduce((n, p) => n + Math.min(s.passives[p.id] || 0, p.max), 0);
        const cost = passiveResetCost(s.hero.level);
        const groups = [
          { key: "farm", title: "ФЕРМА", note: "золото, опыт, удача — не билд, а скорость", items: list.filter(p => !p.classId && !p.path) },
          { key: "class", title: "КЛАСС", note: "рычаг класса, доступен на любом пути", items: list.filter(p => p.classId && !p.path) },
          { key: "path", title: "ВЕТКА", note: "узлы пары спорят друг с другом: живёт один из двух", items: list.filter(p => p.path) },
        ];
        return (
          <div className="panel p-3">
            <SectionTitle icon="book" right={<span className="text-[10px] text-dim">вложено {spent}</span>}>ПАССИВНЫЕ НАВЫКИ</SectionTitle>
            <div className="flex items-center gap-2 mb-2">
              <div className="text-[10px] text-dim flex-1">
                Очков: <span className="text-gold">{s.hero.skillPoints}</span>. На все узлы их не хватит — это и есть форма вашего билда.
              </div>
              <button disabled={busy || !spent || s.hero.gold < cost} onClick={() => d({ type: "RESET_PASSIVES" })}
                aria-label={`Сбросить пассивки за ${cost} золота`}
                className="btn btn-arc shrink-0 px-2 py-1 text-[9px]">
                Сброс · {fmt(cost)}
              </button>
            </div>
            {groups.filter(g => g.items.length).map(g => (
              <div key={g.key} className="mt-2.5 first:mt-0">
                <div className="font-display text-[9px] text-dim mb-1.5">
                  {g.title}<span className="text-dim/60"> · {g.note}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {g.items.map(p => {
                    const rank = s.passives[p.id] || 0;
                    const maxed = rank >= p.max;
                    const rival = p.excludes ? byId.get(p.excludes) : null;
                    const taken = !!rival && (s.passives[rival.id] || 0) > 0;
                    const blocked = taken;
                    return (
                      <div key={p.id} className={`bg-abyss/60 border rounded-xl p-2 flex items-center gap-2 ${rank > 0 ? "border-arc/40" : "border-line/60"} ${blocked && !rank ? "opacity-55" : ""}`}>
                        <div className={`w-8 h-8 shrink-0 rounded-lg grid place-items-center border ${rank > 0 ? "text-arc border-arc/40 bg-arc/10" : "text-dim border-line"}`}>
                          <Icon n={p.icon} className="w-4.5 h-4.5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-display text-[11px] text-fog">{p.name}</span>
                            <span className="text-[8px] text-dim shrink-0">{rank}/{p.max}</span>
                            {rival && <span className="text-[8px] text-ember shrink-0">⚔ «{rival.name}»</span>}
                          </div>
                          <div className="text-[9px] text-dim leading-snug">
                            {rank > 0 ? p.desc(rank) : taken ? `занято узлом «${rival!.name}» — нужен сброс` : `не изучено · ${p.desc(1)}`}
                          </div>
                        </div>
                        <button disabled={busy || maxed || blocked || s.hero.skillPoints <= 0} onClick={() => d({ type: "LEVEL_PASSIVE", id: p.id })}
                          aria-label={`Вложить очко в «${p.name}»`}
                          className="btn btn-arc w-7 h-7 grid place-items-center shrink-0">
                          <Icon n="plus" className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  );
}

