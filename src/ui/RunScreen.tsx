import { useState } from "react";
import { useGame } from "../game/useGame";
import { RUN_MODS, runModCost, RUN_MOD_STACK_MAX, RUN_MOD_LOADOUT_MAX, RUN_MOD_DROP_PER, RUN_WAVES, RUN_BOSS_EVERY, RUN_POTION_CHARGES, skillsFor, CLASSES, ZONES, EXPEDITION_TIERS, EXPEDITION_MAX_TIER, EXP_DAILY_FULL, expeditionDef, expeditionHpMult, expeditionShardMult, expeditionBloodChance, PORTAL_MAX_DEPTH, FARM_BLOOD_CHANCE, BLOOD_DAILY_CAP, RESOURCE_ICON, ACTS, UNLOCK, PORTAL_RETREAT_PAY, PORTAL_RECORD_GEMS, PORTAL_RECORD_BLOOD_EVERY, PORTAL_FOCUS_PAY, EXP_BLOOD_DAILY_CAP, PORTAL_GEM_DAILY_CAP, SKILL_TAP_LOCK } from "../game/data";
import { fmt, runStats, featureUnlocked, orbRarity, portalEntryCost, portalFocusDepth, todayStr } from "../game/logic";
import { lootTier } from "../game/equipment";
import { Icon, Bar, SectionTitle, Overlay, AutoAttackTile } from "./bits";
import { MonsterArt, HeroArt } from "./art";
import { BattleStage } from "./BattleStage";
import { useWavePlaque } from "./wavePlaque";
import { AdButton } from "./AdButton";

/* ---------- модалка итогов забега ---------- */
function RunOverModal() {
  const { s, d } = useGame();
  const m = s.modal;
  if (!m || m.t !== "runover") return null;
  const portal = s.run.kind === "portal";
  const c = m.win ? "#f0b429" : "#e5484d";
  return (
    <Overlay className="z-50 grid place-items-center p-4 bg-black/80 backdrop-blur-[3px]">
      <div className="panel anim-pop w-full max-w-sm p-5 text-center relative overflow-hidden">
        <div className="absolute -top-14 inset-x-0 h-32 blur-2xl pointer-events-none" style={{ background: c + "26" }} />
        <div className="relative">
          <div className="w-16 h-16 mx-auto mb-3 rounded-full grid place-items-center border-2 anim-float"
            style={{ borderColor: c + "66", color: c, background: c + "14", boxShadow: `0 0 24px ${c}44` }}>
            <Icon n={m.win ? "trophy" : m.fled ? "gate" : "skull"} className="w-8 h-8" />
          </div>
          <h2 className="font-display text-2xl text-outline mb-1" style={{ color: c }}>
            {m.win ? (portal ? "ПОРТАЛ ПОКОРЁН!" : "БЕЗДНА ПОКОРЕНА!") : m.fled ? (portal ? "ТЫ ВЫШЕЛ ИЗ ПОРТАЛА" : "ЗАБЕГ ПРЕРВАН") : (portal ? "ПОРТАЛ ВЫПЛЮНУЛ ТЕБЯ" : "ЗАБЕГ ОКОНЧЕН")}
          </h2>
          <p className="text-dim text-xs mb-4">
            {m.win ? "Все 20 волн позади. Такое не забывают."
              : m.fled ? `Дистанция — волна ${m.wave}. Награда унесена, Кровь на входе сгорела.`
              : `Ты пал на волне ${m.wave}. Бездна подождёт.`}
          </p>
          <div className="flex flex-wrap justify-center gap-3 mb-5">
            <div className="panel px-4 py-3">
              <div className="font-display text-lg text-fog">{m.wave}<span className="text-dim text-xs">/{RUN_WAVES}</span></div>
              <div className="text-[10px] text-dim">волна</div>
            </div>
            {portal ? (
              <>
                <div className="panel px-4 py-3">
                  <div className="font-display text-lg flex items-center gap-1" style={{ color: "#ff4d6d" }}>
                    <Icon n="gate" className="w-4 h-4" />{m.win ? "+предмет" : "лут"}
                  </div>
                  <div className="text-[10px] text-dim">Тир {lootTier(s.run.depth)} · глубина {s.run.depth}</div>
                </div>
                {m.shards > 0 && (
                  <div className="panel px-4 py-3">
                    <div className="font-display text-lg text-mana flex items-center gap-1"><Icon n="shard" className="w-4 h-4" filled />{fmt(m.shards)}</div>
                    <div className="text-[10px] text-dim">осколков</div>
                  </div>
                )}
                {/* Первопрохождение ступени: платит один раз и больше никогда. */}
                {!!m.record && (
                  <div className="panel px-4 py-3 border" style={{ borderColor: "#f0b42955" }}>
                    <div className="font-display text-lg flex items-center gap-1 text-mana">
                      <Icon n="gem" className="w-4 h-4" filled />+{fmt(m.record)}
                    </div>
                    <div className="text-[10px] text-dim">первопроход</div>
                  </div>
                )}
                {/* Фокус дня: надбавка к плате за дистанцию, одна на сутки. */}
                {!!m.focus && (
                  <div className="panel px-4 py-3 border" style={{ borderColor: "#f0b42955" }}>
                    <div className="font-display text-lg flex items-center gap-1" style={{ color: "#f0b429" }}>
                      <Icon n="gem" className="w-4 h-4" filled />+{fmt(m.focus)}
                    </div>
                    <div className="text-[10px] text-dim">фокус ×{PORTAL_FOCUS_PAY}</div>
                  </div>
                )}
              </>
            ) : (
              <div className="panel px-4 py-3">
                <div className="font-display text-lg text-mana flex items-center gap-1"><Icon n="shard" className="w-4 h-4" filled />{fmt(m.shards)}</div>
                <div className="text-[10px] text-dim">осколков</div>
              </div>
            )}
          </div>
          <button onClick={() => d({ type: "RUN_CLOSE" })} className="btn btn-gold w-full py-3.5 text-[15px]">ВЕРНУТЬСЯ</button>
          <p className="text-[10px] text-dim/70 mt-2">
            {portal ? (m.win ? "Награда выдана. Сравни характеристики и уникальные эффекты предметов в рюкзаке."
              : "Полный проход даёт предмет; добыча с боссов зависит от удачи.")
              : "Осколки трать в Алтаре — бонусы остаются навсегда."}
          </p>
        </div>
      </div>
    </Overlay>
  );
}

/* ---------- активный забег ---------- */
function ActiveRun() {
  const { s, d } = useGame();
  const R = s.run;
  const e = R.enemy;
  const rs = runStats(s);
  const skills = skillsFor(s.hero.classId, s.path, s.hero.level);
  const bossesAhead = RUN_WAVES / RUN_BOSS_EVERY;
  const portal = R.kind === "portal";
  const accent = portal ? "#ff4d6d" : "#3fd0b6";
  const daily = s.daily.date === todayStr() ? s.daily : undefined;
  const runTier = portal ? ZONES.length - 1 : Math.min(Math.floor((R.wave - 1) / RUN_BOSS_EVERY), ZONES.length - 2);
  // Номер волны рисует кадр сцены: тварь появляется позже, чем её подставляет
  // редьюсер, и по живому счётчику плашка убегала вперёд.
  const plaque = useWavePlaque();

  return (
    <div className="flex flex-col gap-3">
      {/* прогресс забега */}
      <div className="panel px-3 py-2.5">
        <div className="flex items-center justify-between mb-1.5">
          <span className="font-display text-[12px] tracking-wider" style={{ color: accent }}>
            {portal ? "ПОРТАЛ БЕЗДНЫ" : "ЭКСПЕДИЦИЯ"}
          </span>
          <span className="text-[11px] text-dim tabular-nums">Волна <b className="text-fog">{R.wave}</b>/{RUN_WAVES}</span>
        </div>
        <div className="flex items-center gap-1">
          {Array.from({ length: bossesAhead }).map((_, i) => {
            const bossWave = (i + 1) * RUN_BOSS_EVERY;
            const done = R.wave > bossWave;
            const cur = R.wave <= bossWave && R.wave > i * RUN_BOSS_EVERY;
            return (
              <div key={i} className="flex-1 flex items-center gap-1">
                <div className="flex-1 h-1.5 rounded-full" style={{ background: done ? accent : cur ? accent + "80" : "#27313f99" }} />
                <Icon n="skull" className={`w-4 h-4 shrink-0 ${done ? "text-blood" : cur ? "text-fog" : "text-dim/40"}`} filled={done} />
              </div>
            );
          })}
        </div>
        <div className="text-[9px] text-dim/80 mt-1 text-right">боссы на 5 · 10 · 15 · 20</div>
        <div className="text-[10px] text-dim mt-1">
          {portal
            ? `Кристаллы за дистанцию и фокус: ${daily?.portalGems || 0}/${PORTAL_GEM_DAILY_CAP} сегодня · первопрохождение вне лимита`
            : `Кровь Экспедиции: ${daily?.expBlood || 0}/${EXP_BLOOD_DAILY_CAP} сегодня · общий лимит всех этапов`}
        </div>
      </div>

      {/* арена: герой против твари */}
      <div className="panel relative overflow-hidden">
        <div className="relative px-4 pt-3 flex items-center justify-between">
          <span className="font-display text-[13px] tracking-wide" style={{ color: accent }}>
            {portal ? "ВНУТРИ ПОРТАЛА" : "РАЗЛОМ БЕЗДНЫ"}
          </span>
          {portal ? (
            <span className="text-[10px] text-dim tabular-nums">
              Глубина {R.depth} · тир добычи {lootTier(R.depth)}
            </span>
          ) : (
            <span className="text-[10px] text-dim italic">фарм на паузе</span>
          )}
        </div>
        {/* Порог шага и id волны обязательны: без канала fx арена узнаёт об ударе
            только по здоровью, а уязвимость живёт каждый тик. Без hpStep на пороге в
            1 хп шар стреляет 10 раз в секунду вместо реальных ~1 уд/с, а без id
            тварь не доигрывает смерть и волны сливаются в кашу. */}
        <BattleStage
          tint={accent}
          height="h-48"
          // Потолок удержания трупа: окно входа следующей волны (RUN_SPAWN_GAP,
          // 600 мс) минус полёт снаряда (180 мс) минус ~200 мс, за которые тварь
          // всё-таки будет показана. Без потолка лента смерти (у волка ~570 мс)
          // перекрывала вход целиком, и волны пролистывались невидимыми мобами.
          holdMaxMs={220}
          vs="text-dim/25"
          hero={{ node: <HeroArt classId={s.hero.classId} equip={s.equip} />, className: "w-28 h-36", as: rs.as, hp: R.hp, hpStep: Math.max(1, R.maxHp * 0.05), classId: s.hero.classId, level: s.hero.level, rarity: orbRarity(s) }}
          foe={{ node: e ? <MonsterArt k={e.key} boss={e.boss} zone={runTier} /> : null, className: e?.boss ? "w-40 h-40" : "w-32 h-32", as: e?.as, hp: e?.hp, hpStep: Math.max(1, (e?.maxHp ?? 1) * 0.03), mobKey: e?.key, boss: e?.boss, id: R.wave }}
          skillFx={R.skillFx}
          fx={R.fx}
          burning={!!s.procs && s.procs.burnT > 0}
          onPlaque={plaque.onPlaque}
        >
          {/* Статусы относятся к твари, поэтому висят над ней, а не надо мной. */}
          <div className="absolute top-2 right-3 z-20 flex items-center justify-end gap-1">
            <div
              className="flex items-center gap-1 min-w-[86px] justify-center text-[10px] font-bold text-r1 bg-black/40 px-2 py-0.5 rounded-full border border-r1/40 tabular-nums transition-opacity duration-200"
              title="Уязвимость: цель получает больше урона от твоих ударов. Своя полоса у неё не тикает — урон снимают только числа на экране."
              style={{ opacity: R.vulnT > 0 ? 1 : 0 }}>
              <Icon n="venom" className="w-3 h-3" />УЯЗВ +{Math.round(R.vulnPct || 0)}% · {Math.ceil(R.vulnT)}с
            </div>
            <div
              className="flex items-center gap-1 min-w-[58px] justify-center text-[10px] font-bold text-arc bg-black/40 px-2 py-0.5 rounded-full border border-arc/40 tabular-nums transition-opacity duration-200"
              style={{ opacity: (R.frozenT || 0) > 0 ? 1 : 0 }}>
              <Icon n="snow" className="w-3 h-3" />ЛЁД {Math.ceil(R.frozenT || 0)}с
            </div>
          </div>
          {/* Граница волны: показываем её в момент, когда тварь действительно
              появилась на сцене, а не когда её подставил редьюсер. Номер берётся у
              кадра — иначе забег выглядел зависшим экраном, перелистнувшимся на две
              волны вперёд. */}
          {plaque.id !== null && (
            <div key={plaque.id} className="absolute inset-x-0 top-1/2 -translate-y-1/2 grid place-items-center pointer-events-none">
              <span className="anim-pop font-display text-[13px] tracking-[0.22em] px-3 py-1 rounded-lg bg-black/60 border tabular-nums"
                style={{ color: accent, borderColor: accent + "66" }}>
                ВОЛНА {plaque.id}{e?.boss ? " · БОСС" : ""}
              </span>
            </div>
          )}
        </BattleStage>
        <div className="relative px-4 pb-3">
          {e && (
            <>
              <div className="flex items-center gap-2 mb-1">
                <span className="font-display text-[14px] text-fog truncate">{e.name}</span>
                {e.boss && <span className="shrink-0 text-[9px] font-display tracking-widest text-blood bg-blood/15 border border-blood/50 px-1.5 py-0.5 rounded-md">БОСС</span>}
                <span className="ml-auto text-[11px] text-dim tabular-nums">{fmt(Math.max(0, e.hp))}/{fmt(e.maxHp)}</span>
              </div>
              <Bar v={e.hp} max={e.maxHp} color={e.boss ? "#e5484d" : "#ff6b3d"} h="h-4" shine />
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-dim tabular-nums" aria-label="Характеристики врага">
                <span className="inline-flex items-center gap-1"><Icon n={e.damageType === "magic" ? "staff" : "sword"} className="w-3 h-3" />{e.damageType === "magic" ? "Магический" : "Физический"} урон: {fmt(e.dmg)}</span>
                <span className="inline-flex items-center gap-1"><Icon n="shield" className="w-3 h-3" />Броня: {fmt(e.armor ?? 0)}</span>
                <span className="inline-flex items-center gap-1"><Icon n="spark" className="w-3 h-3" />Сопротивление: {(e.resist ?? 0).toFixed(1)}%</span>
              </div>
            </>
          )}
          <div className="mt-2">
            <div className="flex justify-between text-[10px] text-dim mb-0.5">
              <span>{s.hero.name} · HP</span><span className="tabular-nums">{fmt(Math.max(0, R.hp))}/{fmt(rs.maxHp)}</span>
            </div>
            <Bar v={R.hp} max={rs.maxHp} color={R.hp / rs.maxHp < 0.3 ? "#e5484d" : "#4ade80"} h="h-3" shine />
          </div>
        </div>
      </div>

      {/* скилы: кастуются сами, готовый можно выжать вручную */}
      <div className="grid grid-cols-4 min-[400px]:grid-cols-5 gap-2">
        <AutoAttackTile icon={s.hero.classId === "archer" ? "bow" : "staff"} heroT={R.heroT} as={rs.as} gcd={R.gcdT || 0}
          title={`Автоатака: ${fmt(rs.dmg)} урона за удар · ${rs.crit.toFixed(0)}% крит · ${rs.as.toFixed(2)} атак/с`}
          iconStyle={{ color: accent }} />
        {skills.map(sk => {
          const cd = R.cds[sk.id] || 0;
          const locked = s.hero.level < sk.unlockLevel;
          // Замок после тапа (SKILL_TAP_LOCK): кнопка ждёт, авто-каст тоже.
          const lockT = Math.max(R.gcdT || 0, R.tapLockT || 0);
          const gcdLock = lockT > 0;
          const ready = !locked && cd <= 0 && !gcdLock && !!R.enemy && R.active && !s.modal && (R.spawnT || 0) <= 0;
          return (
            <button key={sk.id} onClick={() => d({ type: "RUN_CAST", id: sk.id })} disabled={!ready}
              className="relative btn btn-dark py-2.5 px-1 h-[64px] flex flex-col items-center justify-center gap-0.5 overflow-hidden select-none text-center"
              title={locked ? `${sk.name} — с ${sk.unlockLevel} уровня` : `${sk.name} — авто-каст, нажмите для немедленного удара`}>
              <Icon n={sk.icon} className="w-5 h-5" style={{ color: locked ? "#8b98a9" : accent } as never} />
              <span className="text-[8px] text-fog font-body font-semibold leading-tight px-0.5">{sk.name}</span>
              {!locked && cd > 0 && (
                <span className="absolute inset-x-0 bottom-0 bg-abyss/85 border-t border-line flex items-end justify-center pointer-events-none"
                  style={{ height: (cd / sk.cd) * 100 + "%" }}>
                  <span className="text-[10px] font-display text-fog pb-0.5">{cd.toFixed(1)}</span>
                </span>
              )}
              {locked && <span className="absolute inset-0 bg-abyss/80 grid place-items-center text-dim"><Icon n="lock" className="w-4 h-4" /></span>}
              {ready && <span className="absolute inset-0 ring-1 ring-inset ring-gold/40 pointer-events-none" />}
              {gcdLock && !locked && cd <= 0 && (
                <span className="absolute inset-0 bg-mana/10 ring-1 ring-inset ring-mana/40 flex items-start justify-center pointer-events-none">
                  <span className="text-[10px] font-display text-mana pt-0.5">{lockT.toFixed(1)}</span>
                </span>
              )}
            </button>
          );
        })}
        {/* Глотков на забег ограниченно (RUN_POTION_CHARGES): полный пояс иначе
            отменяет цену лестницы — забег лечится из фермы, а не из билда. */}
        <button onClick={() => d({ type: "RUN_USE_POTION" })}
          disabled={s.hero.potions <= 0 || (s.run.potUses || 0) >= RUN_POTION_CHARGES}
          className="btn btn-dark py-2.5 px-1 h-[64px] flex flex-col items-center justify-center gap-0.5"
          style={s.hero.potions > 0 && (s.run.potUses || 0) < RUN_POTION_CHARGES ? { borderColor: accent + "66" } : undefined}>
          <Icon n="flask" className="w-5 h-5" style={{ color: accent } as never} />
          <span className="text-[8px] text-fog font-body font-semibold">Глотки {RUN_POTION_CHARGES - (s.run.potUses || 0)}/{RUN_POTION_CHARGES}</span>
          <span className="text-[10px] font-body font-bold" style={{ color: accent }}>×{s.hero.potions}</span>
        </button>
      </div>

      <button onClick={() => d({ type: "ABANDON_RUN" })} className="btn btn-dark w-full py-2.5 text-[12px] flex items-center justify-center gap-1.5 text-dim">
        {/* Портал платит и за недойденную глубину: кнопка обязана говорить
            сколько именно, иначе «сбежать с лутом» обещает больше, чем отдаёт. */}
        <Icon n="x" className="w-4 h-4" />{portal ? `Сбежать из Портала (награда ×${Math.round(PORTAL_RETREAT_PAY * 100)}% дистанции)` : "Сдаться (половина осколков)"}
      </button>
    </div>
  );
}

/* ---------- стартовый экран ---------- */
function StartScreen() {
  const { s, d } = useGame();
  const [selectedDepth, setSelectedDepth] = useState(1);
  const hasBlood = s.blood > 0;
  const portalOpen = featureUnlocked(s, "portal");
  const openDepth = Math.max(1, Math.min(s.portalDepth, PORTAL_MAX_DEPTH));
  const depth = Math.min(selectedDepth, openDepth);
  const plural = (n: number, forms: [string, string, string]) =>
    n % 10 === 1 && n % 100 !== 11 ? forms[0] : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? forms[1] : forms[2];
  const bloodCost = portalEntryCost(depth);
  // Рекорд снимается ровно один раз: ступень считается первопрохождением, пока
  // выбрана открытая вершина лестницы (ниже — уже пройдено, выше — не войти).
  const clearedDepth = s.portalCleared ?? Math.max(0, s.portalDepth - 1);
  const freshRung = depth > clearedDepth;
  const recordPay = freshRung ? PORTAL_RECORD_GEMS * depth : 0;
  // Фокус дня — ступень, которую Портал выделяет сегодня. Считается по дате и по
  // открытой лестнице, поэтому совпадает у игрока и у подсказки без поля в сейве.
  const focusDepth = portalFocusDepth(s.portalDepth, todayStr());
  const focusPaid = s.daily.portalFocusDate === todayStr();
  const daily = s.daily.date === todayStr() ? s.daily : undefined;
  // Этапы Экспедиции: открыты до expeditionDepth, ключ — руна нужного тира.
  const openTier = Math.min(Math.max(1, s.expeditionDepth ?? 1), EXPEDITION_MAX_TIER);
  const [selectedTier, setSelectedTier] = useState(openTier);
  const tier = Math.min(selectedTier, openTier);
  const tierDef = expeditionDef(tier);
  const runeKey = s.runes.inventory.find(i => (i.tier ?? 1) >= tier && i.count > 0);
  const keyOk = tier <= 1 || Boolean(runeKey);
  return (
    <>
      {/* Экспедиция */}
      <div className="panel p-4 relative overflow-hidden">
        <div className="absolute -top-16 -right-12 w-44 h-44 rounded-full bg-arc/12 blur-2xl pointer-events-none" />
        <div className="relative">
          <div className="flex items-center gap-2 mb-1">
            <Icon n="route" className="w-6 h-6 text-arc" />
            <h2 className="font-display text-xl text-fog text-outline">ЭКСПЕДИЦИЯ В БЕЗДНУ</h2>
          </div>
          <p className="text-[12px] text-dim leading-relaxed mb-3">
            Эндгейм-лестница: 20 волн, босс каждые 5. С боссов капают 5 осколков,
            ресурсы зоны этапа и опыт питомцу. Этап открывается руной из Мастерской.
            Падёшь — забег сгорает, но осколки остаются.
          </p>
          <div className="flex gap-3 mb-4">
            <div className="flex-1 bg-abyss/60 border border-line/60 rounded-xl py-2.5 text-center">
              <div className="font-display text-lg text-arc">{s.bestWave}<span className="text-dim text-xs">/{RUN_WAVES}</span></div>
              <div className="text-[9px] text-dim">рекорд волны</div>
            </div>
            <div className="flex-1 bg-abyss/60 border border-line/60 rounded-xl py-2.5 text-center">
              <div className="font-display text-lg text-mana flex items-center justify-center gap-1"><Icon n="shard" className="w-4 h-4" filled />{fmt(s.shards)}</div>
              <div className="text-[9px] text-dim">осколки бездны</div>
            </div>
            <div className="flex-1 bg-abyss/60 border border-line/60 rounded-xl py-2.5 text-center">
              <div className="font-display text-lg flex items-center justify-center gap-1" style={{ color: "#ff4d6d" }}>
                <Icon n="drop" className="w-4 h-4" filled />{s.blood}
              </div>
              <div className="text-[9px] text-dim">кровь демона</div>
            </div>
          </div>
          <div className="mb-2">
            <div className="text-[10px] text-dim mb-1.5">Открыт этап: {tierDef.roman} (победа открывает следующий)</div>
            <div className="grid grid-cols-4 gap-1.5">
              {EXPEDITION_TIERS.filter(t => t.tier <= openTier).map(t => (
                <button key={t.tier} onClick={() => setSelectedTier(t.tier)}
                  className={`rounded-lg border py-1.5 text-[10px] font-display ${tier === t.tier ? "border-arc bg-arc/15 text-arc" : "border-line/60 text-dim"}`}>
                  ЭТАП {t.roman}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10px] text-dim mb-3 leading-relaxed">
            Монстры ×{expeditionHpMult(tier).toFixed(1)} HP · осколки ×{expeditionShardMult(tier).toFixed(1)} · кровь {(expeditionBloodChance(tier) * 100).toFixed(1)}%
            {tier > 1 && (
              <span className={keyOk ? "text-arc" : "text-ember"}>
                {" "}· ключ: руна {tierDef.roman} {runeKey ? `(есть ×${runeKey.count})` : "(нет — скрафти в Мастерской)"}
              </span>
            )}
            <div className={s.daily.expRuns >= EXP_DAILY_FULL ? "text-ember" : "text-dim/70"}>
              Экспедиций сегодня: {s.daily.expRuns}/{EXP_DAILY_FULL}
              {s.daily.expRuns >= EXP_DAILY_FULL ? " — награды за забеги дальше мягче" : ""}
            </div>
            <div>Кровь Экспедиции: {daily?.expBlood || 0}/{EXP_BLOOD_DAILY_CAP} сегодня · общий лимит всех этапов</div>
          </div>
          <button disabled={tier > 1 && !keyOk} onClick={() => d({ type: "START_RUN", kind: "exp", depth: tier })} className="btn btn-arc w-full py-3.5 text-[15px]">
            НАЧАТЬ ЭКСПЕДИЦИЮ {tierDef.roman}{tier > 1 ? " (−1 руна)" : ""}
          </button>
          <p className="text-[10px] text-dim/70 mt-2 text-center">С боссов этапа капают ресурсы: {(EXPEDITION_TIERS.find(t => t.tier === tier)?.runeCost ?? []).map(m => `${RESOURCE_ICON[m.type]}×${m.amount}`).join(" · ")} — те же реагенты идут на крафт следующей руны.</p>
        </div>
      </div>

      {/* Портал Бездны */}
      <div className="panel p-4 relative overflow-hidden" style={{ borderColor: portalOpen && hasBlood ? "#ff4d6d55" : undefined }}>
        <div className="absolute -top-16 -left-12 w-44 h-44 rounded-full blur-2xl pointer-events-none" style={{ background: "rgba(255,77,109,0.12)" }} />
        <div className="relative">
          <div className="flex items-center gap-2 mb-1">
            <span className={portalOpen && hasBlood ? "anim-portal inline-flex" : "inline-flex"}><Icon n="gate" className="w-6 h-6" style={{ color: "#ff4d6d" } as never} /></span>
            <h2 className="font-display text-xl text-fog text-outline">ПОРТАЛ БЕЗДНЫ</h2>
            {s.run.kind === "portal" && <span className="text-[9px] font-display text-[#ff4d6d] border border-[#ff4d6d55] rounded px-1">активен</span>}
          </div>
          <p className="text-[12px] text-dim leading-relaxed mb-3">
            20 глубин с фиксированной силой врагов: они не подстраиваются под героя.
            Глубже — выше тир добычи: <b style={{ color: "#ff4d6d" }}>редкие, эпические и легендарные предметы</b>,
            а также уникальные вещи с сильным эффектом и ценой для сборки.
            Метка «Бездна» означает источник, а не обязательный комплект.
            Кристаллы платят за <b className="text-mana">пройденную дистанцию</b>, предмет — за полный проход;
            добыча с боссов зависит от удачи. Первопрохождение оплачивается отдельно.
            Раз в сутки Портал выделяет ступень — её первый завершённый забег платит вдвое в пределах дневного лимита.
          </p>
          <p className="text-[10px] text-dim mb-3">Кристаллы за дистанцию и фокус: {daily?.portalGems || 0}/{PORTAL_GEM_DAILY_CAP} сегодня · первопрохождение вне лимита</p>
          {!portalOpen ? (
            // Гейт похода: Портал открывается актом IV, а не «когда накопал крови».
            <div className="border border-[#ff4d6d33] rounded-xl p-3 text-center bg-[#ff4d6d0a]">
              <div className="flex items-center justify-center gap-1.5 text-[#ff4d6d] font-display text-[13px] mb-1">
                <Icon n="lock" className="w-4 h-4" />ПРОХОД ЕЩЁ НЕ НАЙДЕН
              </div>
              <p className="text-[10px] text-dim">
                Портал открывается в акте {UNLOCK.portal} «{ACTS.find(a => a.id === UNLOCK.portal)?.name}» —
                смотрите дорожную карту на вкладке «Поход».
              </p>
            </div>
          ) : (
            <div className="text-[10px] text-dim mb-3">
              Кровь Демона: с боссов Экспедиции {(expeditionBloodChance(1) * 100).toFixed(0)}% на первом этапе и {(expeditionBloodChance(EXPEDITION_MAX_TIER) * 100).toFixed(0)}% на последнем,
              ещё {(FARM_BLOOD_CHANCE * 100).toFixed(0)}% со стражи зоны — до {BLOOD_DAILY_CAP} капель с фермы в сутки.
            </div>
          )}
          <>
              <div className="mb-2">
                <div className="text-[10px] text-dim mb-1.5">Открытая глубина: {portalOpen ? openDepth : 0}/{PORTAL_MAX_DEPTH}</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {Array.from({ length: openDepth }, (_, index) => index + 1).map(level => {
                    const cleared = level <= clearedDepth;
                    const price = portalEntryCost(level);
                    const isFocus = level === focusDepth;
                    return (
                      <button key={level} onClick={() => setSelectedDepth(level)} disabled={!portalOpen}
                        aria-pressed={depth === level}
                        className={`rounded-lg border py-1.5 text-[10px] font-display ${depth === level ? "border-[#ff4d6d] bg-[#ff4d6d22] text-[#ff6b8d]" : isFocus ? "border-[#f0b429aa] bg-[#f0b4290f]" : "border-line/60 text-dim"}`}>
                        БЕЗДНА {level}{cleared && <Icon n="check" className="inline w-3 h-3 ml-0.5 opacity-70" />}
                        {isFocus && (
                          <span className="block text-[8px]" style={focusPaid ? { opacity: 0.6 } : { color: "#f0b429" }}>
                            {focusPaid ? "фокус снят" : `★ фокус ×${PORTAL_FOCUS_PAY}`}
                          </span>
                        )}
                        <span className="block text-[8px] opacity-75">тир добычи {lootTier(level)}</span>
                        {price > 1 && <span className="block text-[8px] opacity-70">кровь ×{price}</span>}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 border border-line/60 rounded-lg px-2.5 py-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-dim">Бездна {depth}</span>
                    <span className="font-display text-[#ff6b8d] tabular-nums">Тир добычи {lootTier(depth)}</span>
                  </div>
                  <p className="text-[9px] text-dim/80 mt-1">
                    Сила врагов задана глубиной. Подбирай урон, броню, сопротивление и пробивание;
                    происхождение предмета само по себе не даёт защиты. Диапазоны характеристик и
                    цена уникального эффекта указаны в карточке предмета.
                  </p>
                  <p className="text-[9px] text-dim/80 mt-1">
                    {freshRung
                      ? <>Первопрохождение Бездны {depth} оплатит <b className="text-mana">+{recordPay} кристаллов</b>{depth % PORTAL_RECORD_BLOOD_EVERY === 0 ? " и каплю Крови Демона" : ""}.{depth < PORTAL_MAX_DEPTH ? " Победа открывает следующую глубину." : " Это последняя глубина."}</>
                      : <>Первопрохождение Бездны {depth} уже оплачено: ищи лучшие предметы и получай кристаллы за дистанцию.</>}
                  </p>
                  {/* Фокус дня дополняет поиск более удачных предметов на пройденных глубинах. */}
                  <p className="text-[9px] text-dim/80 mt-1">
                    {focusPaid
                      ? <>Фокус дня — Бездна {focusDepth} — уже оплачен. Новая ступень завтра.</>
                      : <>Сегодня Портал выделяет <b style={{ color: "#f0b429" }}>Бездну {focusDepth}</b>: первый завершённый забег на ней платит кристаллами <b style={{ color: "#f0b429" }}>×{PORTAL_FOCUS_PAY}</b>{depth === focusDepth ? " — эта ступень и выбрана" : ""}.</>}
                  </p>
                </div>
              </div>
              <button onClick={() => d({ type: "START_RUN", kind: "portal", depth })} disabled={!portalOpen || s.blood < bloodCost}
                className="btn btn-ember w-full py-3.5 text-[15px] flex items-center justify-center gap-2">
                <Icon n="drop" className="w-4 h-4" filled />ВОЙТИ В ПОРТАЛ {depth}
              </button>
              <p className="text-[10px] text-dim mt-1.5 text-center">
                {!portalOpen ? `Доступно с акта ${UNLOCK.portal}`
                  : s.blood < bloodCost
                    ? `Нужно ещё ${bloodCost - s.blood} ${plural(bloodCost - s.blood, ["капля", "капли", "капель"])} Крови Демона`
                    : `Цена: ${bloodCost} ${plural(bloodCost, ["капля", "капли", "капель"])} Крови Демона${depth === focusDepth && !focusPaid ? ` · фокус ×${PORTAL_FOCUS_PAY}` : ""}`}
              </p>
          </>
        </div>
      </div>
    </>
  );
}

/* ---------- главный экран ---------- */
export function RunScreen() {
  const { s, d } = useGame();
  if (s.run.active) {
    return (
      <>
        <ActiveRun />
        <RunOverModal />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <RunOverModal />
      <StartScreen />

      {/* Алтарь: модификаторы на одну проходку */}
      <div className="panel p-3">
        <SectionTitle icon="shard" right={<span className="text-[10px] text-mana flex items-center gap-1.5">
          <Icon n="shard" className="w-3.5 h-3.5" filled />{fmt(s.shards)}
          {/* Осколки тратятся здесь же; ролик у Алтаря теперь платит кровью, а не осколками. */}
          <AdButton kind="blood" hint="Досмотреть ролик: +3 капли Крови Демона" />
        </span>}>
          АЛТАРЬ БЕЗДНЫ
        </SectionTitle>
        <p className="text-[10px] text-dim mb-2.5">
          Модификаторы на одну проходку, в любой тир: твари злее, дроп лучше. Сгорают при входе в забег.
          Каждый мод связки даёт +{Math.round(RUN_MOD_DROP_PER * 100)}% шанс дропа, но следующий в связке дороже.
        </p>
        <div className="flex flex-col gap-2">
          {RUN_MODS.map(mdef => {
            const stacks = s.runMods[mdef.id] || 0;
            const chain = Object.values(s.runMods || {}).reduce((a: number, n: number) => a + (n || 0), 0);
            const cost = runModCost(mdef, chain);
            const afford = s.shards >= cost;
            const full = stacks >= RUN_MOD_STACK_MAX || chain >= RUN_MOD_LOADOUT_MAX;
            return (
              <div key={mdef.id} className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex items-center gap-2.5">
                <div className="w-10 h-10 shrink-0 rounded-lg grid place-items-center border border-mana/40 bg-mana/8 text-mana">
                  <Icon n={mdef.icon} className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-display text-[12px] text-fog flex items-center gap-1.5">
                    {mdef.name}
                    {stacks > 0 && <span className="text-[9px] text-mana font-body">в связке ×{stacks}</span>}
                  </div>
                  <div className="text-[10px] text-dim">{mdef.desc(stacks + 1)}</div>
                </div>
                <button disabled={full || !afford} onClick={() => d({ type: "BUY_RUN_MOD", id: mdef.id })}
                  className="btn btn-arc px-2.5 py-2 text-[10px] shrink-0 flex items-center gap-1">
                  {full ? "КАП" : <><Icon n="shard" className="w-3 h-3" filled />{fmt(cost)}</>}
                </button>
              </div>
            );
          })}
        </div>
        {Object.values(s.runMods || {}).some(n => n > 0) && (
          <p className="text-[10px] text-mana mt-2.5">Связка сгорит при входе в следующий забег — без возврата.</p>
        )}
      </div>
    </div>
  );
}
