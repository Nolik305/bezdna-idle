import { useGame } from "../game/useGame";
import { ZONES, skillsFor, POTION_CAP, ZONE_FULL_CLEARS, ZONE_REPLAY_XP, FARM_LOOP_START, FARM_LOOP_END, FARM_LOOP_END_ABYSS, RUN_WAVES, ABYSS_ZONE, RAID_ZONE_CLEARS, SKILL_TAP_LOCK } from "../game/data";
import { fmt, mobLevel, xpLevelCut, raidTier, abyssNeedsPass, orbRarity } from "../game/logic";
import { Icon, AutoAttackTile } from "./bits";
import "./HeroAnimations.css";
import { HeroArt, MonsterArt } from "./art";
import { BattleStage } from "./BattleStage";
import { useWavePlaque } from "./wavePlaque";
import { AdButton } from "./AdButton";

export function BattleScreen() {
  const { s, d, stats } = useGame();
  const B = s.battle;
  const zone = ZONES[B.zone];
  const e = B.enemy;
  // Номер волны рисует кадр сцены: на сильном билде тварь успевает пасть раньше,
  // чем её вообще покажут, и счётчик состояния показывал «11 · 12 · 13» подряд.
  const plaque = useWavePlaque();

  const skills = skillsFor(s.hero.classId, s.path, s.hero.level);
  const toBoss = B.wave % 10 === 0 ? 0 : 10 - (B.wave % 10);
  const skillsUsed = s.hero.skillPoints > 0;
  const tier = raidTier(s);
  const foeLevel = mobLevel(B.zone, B.wave, tier);
  const xpCut = xpLevelCut(s.hero.level, foeLevel);

  return (
    <div className="flex flex-col gap-3">
      <div className="panel p-2.5 flex flex-col gap-2.5">
        {s.run.active && (
          <div className="rounded-xl border border-arc/50 bg-arc/5 px-3 py-2.5 flex items-center gap-2.5">
            <Icon n="route" className="w-5 h-5 text-arc shrink-0" />
            <div className="flex-1">
              <div className="font-display text-[12px] text-arc">Герой в экспедиции</div>
              <div className="text-[10px] text-dim">Фарм на паузе. Волна {s.run.wave}/{RUN_WAVES} — загляни во вкладку «Рогалик».</div>
            </div>
          </div>
        )}
        {/* zones */}
        <div className="flex gap-2 overflow-x-auto scroll-slim -mx-1 px-1 pb-1">
          {ZONES.map((z, i) => {
            const locked = i >= s.zones;
            const active = i === B.zone;
            const needsTicket = i === ABYSS_ZONE && abyssNeedsPass(s) && (s.campaign?.passes ?? 0) < 1;
            return (
              <button key={i} disabled={locked} onClick={() => d({ type: "SET_ZONE", zone: i })}
                className={`shrink-0 px-3 py-1.5 rounded-xl border text-[12px] font-display tracking-wide transition-all duration-150 flex items-center gap-1.5
                  ${active ? "text-ink" : locked ? "text-dim/50 border-line/60 bg-panel/50" : "text-fog border-line bg-panel hover:border-gold/50"}`}
                style={active ? { background: `linear-gradient(180deg, ${z.tint}, ${z.tint}bb)`, borderColor: z.tint, boxShadow: `0 0 14px ${z.tint}55` } : undefined}>
                {locked && <Icon n="lock" className="w-3.5 h-3.5" />}
                {s.bossDone[i] && <Icon n="check" className="w-3.5 h-3.5" />}
                {needsTicket && <Icon n="ticket" className="w-3.5 h-3.5 text-gold" />}
                {z.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* enemy arena */}
      <div className="panel relative overflow-hidden">
        <div className="relative px-4 pt-3">
          <div className="flex items-center justify-between">
            <div className="font-display text-[13px] tracking-wide flex items-center gap-1.5" style={{ color: zone.tint }}>
              {zone.name.toUpperCase()}
              {tier > 0 && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-arc/50 text-arc">
                  ПОХОД {tier}
                </span>
              )}
            </div>
            <div className="text-[11px] text-dim flex items-center gap-1">
              <Icon n="wave" className="w-3.5 h-3.5" />Волна <b className="text-fog">{B.wave}</b>
            </div>
          </div>
          <div className="text-[10px] text-dim/80 italic">{zone.flavor}</div>
          {/* Что зона реально даёт: уровень твари режет опыт, кольцо фермы замыкается,
              зелья держатся на поясе — без этого игрок считает фарм бесконечным. */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-dim">
            <span>
              Моб ур. {foeLevel}
              {xpCut < 1 && <> · опыт ×{xpCut.toFixed(2)}</>}
            </span>
            {tier > 0 && (
              <>
                <span className="text-dim/60">·</span>
                <span title="Тир похода: тварь жирнее и злее, зато шмот дроет дороже">
                  зачёт похода {Math.min(s.campaign?.raidZoneKills?.[B.zone] || 0, RAID_ZONE_CLEARS)}/{RAID_ZONE_CLEARS}
                </span>
              </>
            )}
            {!!e?.pierce && (
              <>
                <span className="text-dim/60">·</span>
                <span title="Пробивание вычитается из снижения урона защитой; ниже нуля защита не падает">
                  пробивание {(e.pierce * 100).toFixed(0)} п.п.
                </span>
              </>
            )}
            <span className="text-dim/60">·</span>
            <span>
              кольцо {FARM_LOOP_START}–{zone.endless ? FARM_LOOP_END_ABYSS : FARM_LOOP_END}
            </span>
            <span className="text-dim/60">·</span>
            <span className="flex items-center gap-1.5">
              пояс {s.hero.potions}/{POTION_CAP} зелий
              {/* Зелья кончаются в самый дорогой момент боя, поэтому слот висит
                  рядом со счётчиком пояса, а не отдельной кнопкой в ряду умений. */}
              <AdButton kind="potions" disabled={s.hero.potions >= POTION_CAP} hint="Досмотреть ролик: +3 зелья на пояс" />
            </span>
            <span className="text-dim/60">·</span>
            <span title="Зачётный проход зоны — один в сутки">
              зачёт {Math.min(s.zoneClears?.[B.zone] || 0, ZONE_FULL_CLEARS)}/{ZONE_FULL_CLEARS}
              {((s.zoneClears?.[B.zone] || 0) >= ZONE_FULL_CLEARS) && ` — зона на опыте ×${ZONE_REPLAY_XP}`}
            </span>
          </div>
        </div>

      {/* arena: герой против твари */}
      <BattleStage
        tint={zone.tint}
        hero={{ node: <HeroArt classId={s.hero.classId} equip={s.equip} />, className: "w-24 h-32", classId: s.hero.classId, level: s.hero.level, rarity: orbRarity(s) }}
        foe={{ node: e ? <MonsterArt k={e.key} boss={e.boss} zone={B.zone} /> : null, className: e?.boss ? "w-36 h-36" : "w-32 h-32", mobKey: e?.key, boss: e?.boss, elite: e?.elite, id: B.wave }}
        fx={B.fx}
        skillFx={B.skillFx}
        burning={!!s.procs && (s.procs.burnT ?? 0) > 0}
        onPlaque={plaque.onPlaque}
      >
        {/* Оба статуса лежат на твари, поэтому и висят над ней, а не надо мной:
            раньше плашка в левом углу читалась как «меня отравили». Живёт всегда,
            просто пустая — пересоздание узла плюс скачок ширины на смене цифры и
            есть то «дерганье», которое видно на ферме. */}
        <div className="absolute top-2 right-3 z-20 flex items-center justify-end gap-1">
          <div
            className="flex items-center gap-1 min-w-[86px] justify-center text-[10px] font-bold text-r1 bg-black/40 px-2 py-0.5 rounded-full border border-r1/40 tabular-nums transition-opacity duration-200"
            title="Уязвимость: цель получает больше урона от твоих ударов. Своя полоса у неё не тикает — урон снимают только числа на экране."
            style={{ opacity: B.vulnT > 0 ? 1 : 0 }}>
            <Icon n="venom" className="w-3 h-3" />УЯЗВ +{Math.round(B.vulnPct || 0)}% · {Math.ceil(B.vulnT)}с
          </div>
          {/* Заморозка — тот же бейдж: враг без единого замаха выглядит зависшим,
              и без счётчика это читается как баг анимации. */}
          <div
            className="flex items-center gap-1 min-w-[58px] justify-center text-[10px] font-bold text-arc bg-black/40 px-2 py-0.5 rounded-full border border-arc/40 tabular-nums transition-opacity duration-200"
            style={{ opacity: (B.frozenT || 0) > 0 ? 1 : 0 }}>
            <Icon n="snow" className="w-3 h-3" />ЛЁД {Math.ceil(B.frozenT || 0)}с
          </div>
        </div>
        {/* Граница волны, как в забеге: новая тварь входит с паузой, и на неё плашка
            с номером. Номер берётся у кадра: тварь появляется на сцене позже, чем её
            подставляет редьюсер, и по живому счётчику плашка убегала вперёд. */}
        {plaque.id !== null && (
          <div key={plaque.id} className="absolute inset-x-0 top-1/2 -translate-y-1/2 grid place-items-center pointer-events-none">
            <span className="anim-pop font-display text-[13px] tracking-[0.22em] px-3 py-1 rounded-lg bg-black/60 border tabular-nums"
              style={{ color: zone.tint, borderColor: zone.tint + "66" }}>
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
                {e.boss && (
                  <span className="shrink-0 text-[9px] font-display tracking-widest text-blood bg-blood/15 border border-blood/50 px-1.5 py-0.5 rounded-md">БОСС</span>
                )}
                <span className="ml-auto text-[11px] text-dim tabular-nums">{fmt(Math.max(0, e.hp))} / {fmt(e.maxHp)}</span>
              </div>
              <div className="relative h-4 rounded-full bg-black/55 border border-white/5 overflow-hidden">
                <div className={`absolute inset-y-0 left-0 transition-[width] duration-200 ease-out ${e.boss ? "bg-gradient-to-b from-[#ff8a8e] to-blood" : "bg-gradient-to-b from-[#ff9068] to-ember"}`}
                  style={{ width: Math.max(0, (e.hp / e.maxHp) * 100) + "%", boxShadow: "0 0 12px rgba(255,107,61,0.4)" }} />
                <div className="absolute inset-x-0 top-0 h-1/2 bg-white/15" />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-dim tabular-nums" aria-label="Характеристики врага">
                <span>{e.damageType === "magic" ? "Магический" : "Физический"} урон: {fmt(e.dmg)}</span>
                <span>Броня: {fmt(e.armor ?? 0)}</span>
                <span>Сопротивление: {(e.resist ?? 0).toFixed(1)}%</span>
              </div>
              <div className="flex items-center justify-between mt-1.5 text-[10px] text-dim">
                <span>{e.boss ? "Главарь зоны. Дроп x2, нервы x0.5" : zone.endless ? "Бездна бесконечна, как понедельник" : `До босса: ${toBoss === 0 ? "это босс!" : toBoss + " волн"}`}</span>
                <span className="tabular-nums">+{fmt(e.gold)} зол. · +{fmt(e.xp)} оп.</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* death / auto-revive banner */}
      {B.paused && B.respawnT > 0 && (
        <div className="anim-pop panel border-blood/50 px-3.5 py-3 flex items-center gap-3"
          style={{ boxShadow: "0 0 22px rgba(229,72,77,0.25)", borderColor: "#e5484d88" }}>
          <div className="w-10 h-10 shrink-0 rounded-full bg-blood/15 border border-blood/50 grid place-items-center text-blood">
            <Icon n="skull" className="w-6 h-6" />
          </div>
          <div className="flex-1">
            <div className="font-display text-[14px] text-blood tracking-wide">ВЫ ПАЛИ</div>
            {/* Отлёжка растёт, пока волна не пройдена — игроку надо показать причину,
                иначе таймер 30 с выглядит багом после привычных 3 с. */}
            <div className="text-[10px] text-dim">
              {(B.deathStreak || 0) > 1
                ? <>Волна {B.deathWave} тебя держит · отлёжка растёт с каждой смертью подряд — качни пассивки, собери броню или спускись ниже</>
                : <>Автовоскрешение · совет: качните пассивки или спуститесь ниже</>}
            </div>
            {/* Ролик вместо отлёжки: ждать или продолжить фарм — решает игрок. */}
            <div className="mt-1.5">
              <AdButton kind="revive" label="ВСТАТЬ СЕЙЧАС" hint="Пропустить отлёжку и вернуться в бой с половиной HP" />
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="font-display text-2xl text-fog tabular-nums leading-none">{Math.ceil(B.respawnT)}</div>
            <div className="text-[8px] text-dim tracking-widest font-display">АВТОВОЗРОЖДЕНИЕ</div>
          </div>
        </div>
      )}

      {/* босс отбит: без ручного призыва волна 10+ навсегда остаётся «стражем»,
          следующая зона не открывается, и фарм уходит в пустоту */}
      {B.bossLocked && !B.paused && (
        <div className="anim-pop panel border-blood/50 px-3.5 py-3 flex items-center gap-3"
          style={{ boxShadow: "0 0 22px rgba(229,72,77,0.2)" }}>
          <div className="w-10 h-10 shrink-0 rounded-full bg-blood/15 border border-blood/50 grid place-items-center text-blood">
            <Icon n="skull" className="w-6 h-6" />
          </div>
          <div className="flex-1">
            <div className="font-display text-[13px] text-blood tracking-wide">БОСС ОТБИТ</div>
            <div className="text-[10px] text-dim">Стражи в «{zone.name}» держат волну, пока главарь спит.</div>
          </div>
          <button onClick={() => d({ type: "SUMMON_BOSS" })}
            className="btn btn-gold px-3 py-2 font-display text-[12px] shrink-0">
            Призвать
          </button>
        </div>
      )}

      {/* battle log */}
      {!B.paused && (
        <div key={B.log[0] ?? ""} className="anim-rise text-[11px] text-dim/90 px-1 h-4 truncate">
          {B.log[0] ?? "Бой идёт своим чередом..."}
        </div>
      )}

      {/* скилы: кастуются сами, но готовый можно выжать вручную */}
      <div className="grid grid-cols-4 min-[400px]:grid-cols-5 gap-2">
        <AutoAttackTile icon={s.hero.classId === "archer" ? "bow" : "staff"} heroT={B.heroT} as={stats.as} gcd={B.gcdT || 0}
          title={`Автоатака: ${fmt(stats.dmg)} урона за удар · ${stats.crit.toFixed(0)}% крит · ${stats.as.toFixed(2)} атак/с`}
          h="h-[74px]" iconClass="w-6 h-6" iconStyle={{ color: "#f0b429" }} nameClass="text-[9px]" cdClass="text-[11px]" />
        {skills.map(sk => {
          const cd = B.cds[sk.id] || 0;
          const locked = s.hero.level < sk.unlockLevel;
          // Глобальная перезарядка (SKILL_GCD): готовый навык всё равно не
          // отвечает на тап, пока каст не отпустил руку — без подсветки это
          // выглядело бы как проглоченный клик.
          // Замок после тапа (SKILL_TAP_LOCK) держит и кнопку, и авто-каст: без
          // подсветки готовый навык выглядел бы как проглоченный клик.
          const lockT = Math.max(B.gcdT || 0, B.tapLockT || 0);
          const gcdLock = lockT > 0;
          const ready = !locked && cd <= 0 && !gcdLock && !!e && !B.paused;
          return (
            <button key={sk.id} onClick={() => d({ type: "CAST", id: sk.id })} disabled={!ready}
              className="relative btn btn-dark py-2.5 px-1 h-[74px] flex flex-col items-center justify-center gap-0.5 overflow-hidden select-none text-center"
              title={locked ? `${sk.name} — с ${sk.unlockLevel} уровня` : `${sk.name} — авто-каст, нажмите для немедленного удара`}>
              <Icon n={sk.icon} className="w-6 h-6 text-gold2" style={{ color: locked ? "#8b98a9" : "#f0b429" }} />
              <span className="text-[9px] leading-tight text-fog font-body font-semibold px-0.5">{sk.name}</span>
              <span className="text-[9px] text-dim font-body">ур. {s.skills[sk.id] || 1}</span>
              {locked && (
                <span className="absolute inset-0 bg-abyss/80 grid place-items-center">
                  <span className="flex flex-col items-center text-dim"><Icon n="lock" className="w-5 h-5" /><span className="text-[9px] font-body mt-0.5">с {sk.unlockLevel} ур.</span></span>
                </span>
              )}
              {!locked && cd > 0 && (
                <span className="absolute inset-x-0 bottom-0 bg-abyss/85 border-t border-line flex items-end justify-center pointer-events-none"
                  style={{ height: (cd / sk.cd) * 100 + "%" }}>
                  <span className="text-[11px] font-display text-fog pb-1">{cd.toFixed(1)}</span>
                </span>
              )}
              {ready && <span className="absolute inset-0 ring-1 ring-inset ring-gold/40 pointer-events-none" />}
              {gcdLock && !locked && cd <= 0 && (
                <span className="absolute inset-0 bg-mana/10 ring-1 ring-inset ring-mana/40 flex items-start justify-center pointer-events-none">
                  <span className="text-[11px] font-display text-mana pt-0.5">{lockT.toFixed(1)}</span>
                </span>
              )}
            </button>
          );
        })}
        <button onClick={() => d({ type: "USE_POTION" })} disabled={s.hero.potions <= 0}
          className="btn btn-dark py-2.5 px-1 h-[74px] flex flex-col items-center justify-center gap-0.5"
          style={s.hero.potions > 0 ? { borderColor: "#3fd0b666" } : undefined}>
          <Icon n="flask" className="w-6 h-6 text-arc" />
          <span className="text-[9px] leading-tight text-fog font-body font-semibold">Зелье</span>
          <span className="text-[10px] text-arc font-body font-bold">×{s.hero.potions}</span>
        </button>
      </div>

      {/* stats strip */}
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          { l: "Урон", v: fmt(stats.dmg), i: "sword", c: "#ff6b3d" },
          { l: "DPS", v: fmt(stats.dps), i: "bolt", c: "#f0b429" },
          { l: "Крит", v: stats.crit.toFixed(0) + "%", i: "target", c: "#4cc3ff" },
          { l: "Атак/с", v: stats.as.toFixed(2), i: "run", c: "#3fd0b6" },
        ].map(x => (
          <div key={x.l} className="panel py-2 px-1">
            <div className="flex items-center justify-center gap-1 font-display text-[14px]" style={{ color: x.c }}>
              <Icon n={x.i} className="w-3.5 h-3.5" />{x.v}
            </div>
            <div className="text-[9px] text-dim mt-0.5">{x.l}</div>
          </div>
        ))}
      </div>

      {/* Полоса опыта живёт в шапке (HUD) вместе с именем и уровнем героя: вторая
          копия под боём только удваивала строку и скрывала главное — очки навыков. */}
      {skillsUsed && (
        <div className="panel px-3 py-2 flex items-center gap-2 text-[10px] text-gold">
          <Icon n="spark" className="w-3.5 h-3.5 shrink-0" />
          <span>Очков навыков: {s.hero.skillPoints} — загляни в «Скилы»</span>
        </div>
      )}
    </div>
  );
}
