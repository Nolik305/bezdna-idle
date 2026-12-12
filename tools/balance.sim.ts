import { it, expect } from "vitest";
import {
  newGame, reducer, getStats, itemPower, prestigeInfo, emptyWeekly, getMetric,
  SLOTS, atlasPointsSpent, pathXpInto, chainStep, chainQuest, chainReady, chainGoalDone, chainGoalLabel,
  actClaimable,
} from "../src/game/logic";
import {
  PASSIVES, ATLAS_NODES, META, SKILLS, DAILIES, WEEKLIES, ACHS, ZONES, RUN_WAVES, JOURNAL, ACTS, CHAIN,
  EXPEDITION_RUNE_RECIPES, CRAFT_RECIPES, SHARPEN_STONES, DUNGEONS,
  SPARK_KEY, itemPlusSparks, itemPlusGold, sharpenStones, sharpenGoldCost,
} from "../src/game/data";
import type { Action, GameState } from "../src/game/types";

/**
 * Балансовый симулятор: гоняет настоящий редьюсер политикой «активный игрок»
 * и печатает траекторию прогрессии по дням. Нужен потому, что цифры баланса
 * (кривая врагов, цена рангов, щедрость забегов) нельзя подбирать «на глаз»:
 * без замера правки на 30-й день расходятся на порядки.
 *
 * Запуск: SIM_DAYS=30 npx vitest run --config vitest.sim.config.ts
 * Правки, влияющие на силу героя, замеряются так: SIM_SEEDS=7,11,13,23,41. Тогда в
 * конце печатается МЕДАНА с разбросом [мин..макс] по каждому числовому полю, а по
 * суткам логирует только первый сид. Причина: разброс dps за первые сутки между
 * сидами сам по себе в 4-5 раз, поэтому одиночный прогон «до/после» измеряет удачу
 * с дропом, а не баланс.
 * (в основной `npm test` каталог tools/ не входит намеренно)
 */

import { DEFAULT_BALANCE, loadBalanceConfig } from "../src/game/balanceConfig";

/**
 * Перебор ручки урона мобов: SIM_DMG_MULT=1.5 гоняет тот же прогон с базой и
 * приростом урона, умноженными на 1.5. Нужен потому, что «урон подними, но чтобы
 * не смерть каждые полминуты» — это не одна правка, а замер: смерти считаются по
 * всему прогону и по каждому тиру, и подобрать множитель на глаз нельзя.
 * Остальные поля конфига берутся из DEFAULT_BALANCE, то есть удвоенное хп
 * кампании в такой прогон попадает само.
 */
const DMG_MULT = Number(process.env.SIM_DMG_MULT || 1);
if (DMG_MULT !== 1) {
  loadBalanceConfig({ balance: {
    enemyDmgBase: DEFAULT_BALANCE.enemyDmgBase * DMG_MULT,
    enemyDmgPerZone: DEFAULT_BALANCE.enemyDmgPerZone * DMG_MULT,
  } });
}

const DAYS = Number(process.env.SIM_DAYS || 3);
const CLASS = (process.env.SIM_CLASS || "archer") as "mage" | "archer";
const POLICY = (process.env.SIM_POLICY || "active") as "active" | "idle";
const SEED = Number(process.env.SIM_SEED || 7);
const HOURS_LOG = process.env.SIM_HOURS === "1";
/**
 * Индекс зоны, на которой симулятор останавливается и фармит кольцо; -1 = ходит вперёд.
 * SIM_HOLD_ZONE=4 — встать на ферме в Бездне: иначе политика уходит из кольца на
 * следующую зону через сутки и глубина пояса (волны 25-40) в замерах не участвует.
 */
const HOLD_ZONE = process.env.SIM_HOLD_ZONE === undefined ? -1 : Number(process.env.SIM_HOLD_ZONE);
/** SIM_NO_JOURNAL=1 — не забирать записи Летописи: замер, сколько в кривой ДПС именно её. */
const NO_JOURNAL = process.env.SIM_NO_JOURNAL === "1";
const DT = 0.5;

// Детерминированный Math.random: иначе прогоны несравнимы между собой.
// Генератор меняется на месте (rand, а не const), чтобы один процесс vitest мог
// прогнать несколько сидов подряд: правка «8 камней вместо 1» сдвигает длину всей
// серии бросков, и одиночный прогон до/после измеряет шум выпавшего шмота, а не
// баланс (замер: два прогона одной сборки дали dps 29 682 и 6 788).
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = mulberry(SEED);
const rnd = () => rand();
const realRandom = Math.random;
Math.random = rnd;

/** Сколько сидов прогнать в одном процессе для медианы. 1 = обычный одиночный прогон. */
const SEEDS = (process.env.SIM_SEEDS || "")
  .split(",")
  .map(x => Number(x.trim()))
  .filter(x => Number.isFinite(x));

function act(s: GameState, a: Action): GameState {
  try {
    return reducer(s, a);
  } catch (e) {
    throw new Error(`${a.type} упал: ${(e as Error).message}\n${JSON.stringify(debug(s))}`);
  }
}

function debug(s: GameState) {
  return { lvl: s.hero.level, zone: s.battle.zone, wave: s.battle.wave, run: s.run.active ? s.run.wave : 0 };
}

/** Слот предмета: поля slot в сейве нет, редьюсер берёт base (кольцо — первый свободный). */
function slotOf(it: { base: string }, equip: Partial<Record<string, unknown>>): string | null {
  if (it.base === "ring") return !equip.ring1 ? "ring1" : !equip.ring2 ? "ring2" : "ring1";
  return (SLOTS as string[]).includes(it.base) ? it.base : null;
}

function report(s: GameState, day: number, hours: number) {
  const st = getStats(s);
  const altar = META.reduce((n, m) => n + (s.meta[m.id] || 0), 0);
  const altarMax = META.reduce((n, m) => n + m.max, 0);
  const pass = Object.values(s.passives).reduce((n, r) => n + r, 0);
  return {
    day, hours: Math.round(hours),
    lvl: Math.floor(s.hero.level),
    zone: s.battle.zone + 1, zones: s.zones, best: s.bestWave, wave: s.battle.wave,
    bosses: s.totals.bosses, deaths: s.totals.deaths,
    shards: Math.floor(s.shards), blood: s.blood, gems: s.hero.gems, gold: Math.floor(s.hero.gold) / 1000,
    altar: `${altar}/${altarMax}`, atlas: `${atlasPointsSpent(s.atlas)}`,
    journal: s.journal?.claimed?.length ?? 0, pathLvl: pathXpInto(s.pathXp || 0).lvl,
    pathXp: Math.floor(s.pathXp || 0), kills: s.totals.kills,
    // Цепочка — источник уровней: по шагу в час видно, укладывается ли рост в 5 часов до капа.
    chain: chainStep(s),
    // Прогресс активной цели: без него «цепочка 36» не отличает «мало убийств»
    // от «метрика не растёт», а это два разных ремонта.
    chainGoal: chainQuest(s)?.goals
      .map((g, i) => `${chainGoalLabel(g)} ${chainGoalDone(s, g, i)}/${g.target}`)
      .join(" ; ") ?? "цепочка сдана",
    tier: s.expeditionDepth, portal: s.portalDepth, prestige: s.prestige.count,
    dps: Math.round(st.dps), hp: Math.round(st.maxHp), crit: Math.round(st.crit * 10) / 10,
    // Пулы до свёртки: по итоговому «crit 95» не понять, насыщение ли это базы
    // или аддитивная корзина, уехавшая в ×10. Правки статов делаются по этим числам.
    critPool: `${Math.round(st.pools.critBase)}+${Math.round(st.pools.critInc)}%+${Math.round(st.pools.critMore)}%`,
    asPct: Math.round(st.pools.asPct),
    as: Math.round(st.as * 100) / 100, passives: pass,
    // Лечение фермы: именно оно, а не урон, решает, где кончается кольцо Бездны.
    regen: Math.round(st.regen * 10) / 10, regenRaw: Math.round(st.pools.regenRaw * 10) / 10,
    lifesteal: Math.round(st.lifesteal * 10) / 10,
    pots: s.hero.potions,
    // Снижение урона бронёй и число выпитых зелий: цена боя в кольце фермы
    // считается до брони, поэтому без этих двух колонок не понять, платит игрок
    // за глубину или просто не замечает её.
    mit: Math.round(st.mit * 100) / 100, potUse: s.totals.potions,
    // Заточка: эта метрика Летописи растёт только когда политика реально заходит
    // в Мастерскую, иначе «летопись 22» выглядит как тупик игры.
    slots: Object.values(s.slotLevel || {}).reduce((a: number, n) => a + (n || 0), 0),
    eq: SLOTS.filter((sl) => s.equip[sl]).length,
    stones: SHARPEN_STONES.reduce((n, d) => n + (s.resources[d.key] || 0), 0),
    runeInv: s.runes?.inventory?.reduce((n, r) => n + (r.count || 0), 0) ?? 0,
    // Вещи Сета Бездны (красные) и заполненность рюкзака: Портал дарил случайный
    // слот на каждом боссе, и без этой колонки не увидеть, что инвентарь
    // превращается в склад одинаковых «Когтей Пожирателя».
    abyss: [...SLOTS.map((sl) => s.equip[sl]), ...s.inv].filter((it) => !!it?.abyss).length,
    inv: s.inv.length,
  };
}

/** Политика игрока: тратит всё, бегает забеги, жмёт кнопки. */
function applyPolicy(s: GameState, t: number): GameState {
  // модалки закрывает даже пассивный игрок, иначе стойка стоит на паузе
  if (s.modal?.t === "runover") {
    s = act(s, { type: "RUN_CLOSE" });
  } else if (s.modal && s.modal.t !== "class") {
    s = act(s, { type: "CLOSE_MODAL" });
  }

  if (POLICY === "idle") return s;
  const st = getStats(s);
  const every = (n: number) => Math.floor(t / DT) % n === 0;

  if (every(4)) {
    for (const slot of SLOTS) {
      const cur = s.equip[slot];
      let best = cur ? itemPower(cur, s.slotLevel[slot]) : 0;
      let bestUid = -1;
      for (const it of s.inv) {
        // У предмета нет поля slot: редьюсер берёт слот из base (ring -> ring1/
        // ring2). Сравнивали с несуществующим it.slot — и месяц не надевали ничего.
        if (slotOf(it, s.equip) !== slot) continue;
        const p = itemPower(it, s.slotLevel[slot]);
        if (p > best * 1.02) { best = p; bestUid = it.uid; }
      }
      if (bestUid >= 0) s = act(s, { type: "EQUIP", uid: bestUid });
    }
    if (s.inv.length > 34) s = act(s, { type: "SELL_JUNK" });
  }

  // зелье, когда прижало
  if (every(4) && s.hero.hp < st.maxHp * 0.35 && s.hero.potions > 0) {
    s = act(s, { type: "USE_POTION" });
  }

  // ручные касты: активный игрок не ждёт авто
  if (every(6) && !s.run.active) {
    for (const def of SKILLS.filter(k => k.classId === CLASS && s.hero.level >= k.unlockLevel)) {
      s = act(s, { type: "CAST", id: def.id });
    }
  }

  if (every(12)) {
    // Цепочка — единственный источник уровней: акт закрывается её шагами.
    if (chainReady(s)) s = act(s, { type: "CLAIM_CHAIN" });
    for (const a of ACTS) if (actClaimable(s, a)) s = act(s, { type: "CLAIM_ACT", id: a.id });
    for (const q of DAILIES) s = act(s, { type: "CLAIM_DAILY", id: q.id });
    for (const q of WEEKLIES) s = act(s, { type: "CLAIM_WEEKLY", id: q.id });
    for (const q of ACHS) s = act(s, { type: "CLAIM_ACH", id: q.id });
    if (!NO_JOURNAL) for (const q of JOURNAL) s = act(s, { type: "JOURNAL_CLAIM", id: q.id });
    s = act(s, { type: "CLAIM_ACTIVITY" });
    s = act(s, { type: "BESTIARY_CLAIM" });
  }

  if (every(16)) {
    for (const p of PASSIVES) s = act(s, { type: "LEVEL_PASSIVE", id: p.id });
    for (const k of SKILLS.filter(x => x.classId === CLASS && s.hero.level >= x.unlockLevel)) {
      s = act(s, { type: "LEVEL_SKILL", id: k.id });
    }
  }

  if (every(24)) for (const n of ATLAS_NODES) s = act(s, { type: "ATLAS_UP", id: n.id });
  if (every(40)) for (const m of META) s = act(s, { type: "BUY_META", id: m.id });
  // Камни заточки: политика просила «легендарный» камень, которого в сейве не
  // бывало, поэтому заточка не росла никогда (замер: slotLevels 0/5 на 30-е сутки).
  if (every(40)) {
    for (const id of ["c_stone2", "c_stone1", "c_stone0"]) {
      const def = CRAFT_RECIPES.find((r) => r.id === id);
      if (def && def.mats.every((m) => (s.resources[m.type] || 0) >= m.amount * 4)) {
        s = act(s, { type: "CRAFT", id });
        break;
      }
    }
  }
  // Заточка: слот с самой низкой ступенью и лучший камень, которого хватает по
  // количеству и по золоту. Случайный слот из восьми в четыре из пяти пуст, а
  // «легендарный камень» их не было вовсе — и заточка не росла (замер: 2 ступени
  // за сутки при 64 камнях в запасе). Цепочка квестов требует slotLevels, поэтому
  // эта строка теперь не косметика, а темп всей прогрессии.
  if (every(50)) {
    let slot = -1;
    let worst = Infinity;
    for (const sl of SLOTS) {
      if (!s.equip[sl]) continue;
      const lvl = s.slotLevel[sl] || 0;
      if (lvl < worst) { worst = lvl; slot = SLOTS.indexOf(sl); }
    }
    if (slot >= 0) {
      const need = sharpenStones(worst);
      const gold = sharpenGoldCost(worst);
      if (s.hero.gold >= gold) {
        for (let i = SHARPEN_STONES.length - 1; i >= 0; i--) {
          if ((s.resources[SHARPEN_STONES[i].key] || 0) >= need) {
            s = act(s, { type: "UPGRADE_SLOT", slot: SLOTS[slot], stone: i });
            break;
          }
        }
      }
    }
  }
  // Точка предмета: метрика цепочки — максимум по надетым слотам, поэтому искры
  // вкладываются в один предмет (с наибольшим +N). Распыление по восьми предметам
  // держало метрику на +1 при потраченных искрах (замер chain.sim).
  if (every(50)) {
    let slot = -1;
    let best = -1;
    for (const sl of SLOTS) {
      const it = s.equip[sl];
      if (!it || it.isTool) continue;
      const plus = it.plus ?? 0;
      if (plus > best) { best = plus; slot = SLOTS.indexOf(sl); }
    }
    if (slot >= 0 && best < 10) {
      const it = s.equip[SLOTS[slot]]!;
      if ((s.resources[SPARK_KEY] || 0) >= itemPlusSparks(best) && s.hero.gold >= itemPlusGold(best)) {
        s = act(s, { type: "UPGRADE_ITEM", uid: it.uid });
      }
    }
  }
  // Пати-подземелья: билеты копятся сами, а политика их не тратила, и «Победи 3
  // пати-подземелья» оставалась недостижимой записью Летописи.
  if (every(90) && !s.party && s.daily.tickets > 0) {
    const dun = [...DUNGEONS].reverse().find((d) => s.hero.level >= d.minLevel && s.totals.partyWins >= d.needWins);
    if (dun) s = act(s, { type: "PARTY_START", tier: dun.tier });
  }
  if (every(6) && s.party && s.party.state !== "fight") s = act(s, { type: "PARTY_CLOSE" });

  if (every(70)) { s = act(s, { type: "BUY_GODSTONE" }); s = act(s, { type: "UP_GODSTONE" }); }

  if (every(60)) {
    s = act(s, { type: "PET_UNLOCK" });
    s = act(s, { type: "PET_FEED" });
    s = act(s, { type: "PET_LEVEL_UP" });
    s = act(s, { type: "PET_STAR_UP" });
    if (s.pet?.petId) s = act(s, { type: "PET_EQUIP", petId: s.pet.petId });
  }

  if (every(80) && s.hero.gems > 30) s = act(s, { type: "BATTLE_PASS_CLAIM_FREE" });

  // забеги: экспедиция по расписанию, портал когда есть кровь
  if (!s.run.active) {
    // Ключ этапа Экспедиции — скрафченная руна. Без неё лестница стоит на первом
    // открытом этапе, и в отчёте это выглядело как «тир 2 весь месяц» (замер),
    // хотя непроходимость тут ни при чём: игрок просто не заходил в Мастерскую.
    if (every(40)) {
      for (const rc of EXPEDITION_RUNE_RECIPES) {
        const tier = rc.result.kind === "rune" ? rc.result.value || 1 : 1;
        if (tier > s.expeditionDepth + 1) continue;
        if (rc.mats.every((m) => (s.resources[m.type] || 0) >= m.amount)) s = act(s, { type: "CRAFT", id: rc.id });
      }
    }
    if (every(240)) {
      // Окна чередуются: иначе Портал («дорогой» забег за Кровь Демона) в симуляции
      // не запускается вовсе, и рост глубины не видно.
      if (Math.floor(t / 120) % 2 === 1 && s.blood >= 1) s = act(s, { type: "START_RUN", kind: "portal", depth: s.portalDepth });
      else s = act(s, { type: "START_RUN", kind: "exp", depth: s.expeditionDepth });
    }
  } else if (every(2)) {
    for (const def of SKILLS.filter(k => k.classId === CLASS && s.hero.level >= k.unlockLevel)) {
      s = act(s, { type: "RUN_CAST", id: def.id });
    }
    if (s.run.hp < st.maxHp * 0.4 && s.hero.potions > 0) s = act(s, { type: "RUN_USE_POTION" });
    // Забег доигрывается до победы: ABANDON засчитывается как провал (×0.5 наград,
    // этап не открывается), и симулятор никогда не показал бы рост тиоров.
    if (s.run.wave >= RUN_WAVES + 3) s = act(s, { type: "ABANDON_RUN" });
  }

  // вызов отбитого босса и переход вперёд
  if (every(8) && s.battle.bossLocked) s = act(s, { type: "SUMMON_BOSS" });
  if (every(8)) {
    const z = s.battle.zone;
    const hold = HOLD_ZONE >= 0 && z >= HOLD_ZONE;
    // Цепочка ведёт героя в свою зону: цели убийств засчитываются только там,
    // поэтому политика идёт за квестом, а не вперёд по карте.
    const want = chainQuest(s)?.zone ?? -1;
    if (!hold && want >= 0 && want < s.zones && want !== z) {
      s = act(s, { type: "SET_ZONE", zone: want });
    } else if (!hold && want < 0 && s.bossDone[z] && z + 1 < s.zones && z + 1 < ZONES.length) {
      // Вперёд по карте — только когда квеста нет. Пока он есть, «вперёд» и «к
      // квесту» драли героя каждые четыре секунды: SET_ZONE гасит волну на 1, и
      // зонный босс — единственный источник Гнилодревов для c4 — не успевал
      // появиться вовсе (замер: после престижа цепочка стояла на 3/48 сутки).
      s = act(s, { type: "SET_ZONE", zone: z + 1 });
    }
  }

  if (every(200)) {
    if (prestigeInfo(s).ready) s = act(s, { type: "PRESTIGE_DO" });
    for (const b of ["dmgPct", "hpPct", "goldPct", "xpPct", "luck", "crit"]) s = act(s, { type: "PRESTIGE_BUY_BONUS", stat: b });
    for (const tl of ["essence_boost"]) s = act(s, { type: "PRESTIGE_BUY_TALENT", talentId: tl });
  }

  return s;
}

function freshDaily(s: GameState): GameState {
  const base = newGame();
  return {
    ...s,
    daily: { ...base.daily, date: base.daily.date },
    weekly: emptyWeekly(),
    hero: { ...s.hero },
    battle: { ...s.battle },
  };
}

type Row = Record<string, string | number>;

function simulate(seed: number, verbose: boolean) {
  rand = mulberry(seed);
  let s = newGame();
  s = act(s, { type: "CHOOSE_CLASS", classId: CLASS, name: "Сим" });
  s = act(s, { type: "CLOSE_MODAL" });
  s = { ...s, modal: null };

  const rows: Record<string, unknown>[] = [];
  // Исходы забегов по тирам: «тир 2» в суточном отчёте выглядит как сломанная
  // механика, а на деле это непроходимый этап — без счётчика не различить.
  const runAgg: Record<string, { starts: number; wins: number; bestWave: number }> = {};
  // Запас здоровья внутри забега по каждой глубине. «84 победы из 84» (замер)
  // означает, что лестница ничего не стоит, но насколько именно — из побед/поражений
  // не видно: счётчик не различает забег, закончившийся на 3% здоровья, и тот, где
  // цена боя была незаметна. Без этой шкалы не выбрать рычаг (крутизна цены,
  // броня в забеге, лечение с боссов).
  const margin: Record<string, { starts: number; wins: number; worst: number; endLo: number; endHi: number }> = {};
  let mKey = "";
  let mMin = 1;
  let mEnd = 1;
  let prevRun = false;
  let prevWins = 0;
  let curRun = "";
  const totalTicks = Math.round((DAYS * 86400) / DT);
  let lastReportDay = 0;

  for (let i = 1; i <= totalTicks; i++) {
    const t = i * DT;
    s = act(s, { type: "TICK", dt: DT });
    s = applyPolicy(s, t);

    if (!prevRun && s.run.active) {
      curRun = `${s.run.kind === "exp" ? "Э" : "П"}${s.run.depth}`;
      (runAgg[curRun] ||= { starts: 0, wins: 0, bestWave: 0 }).starts += 1;
      mKey = curRun;
      mMin = 1;
      mEnd = 1;
    }
    if (s.run.active) {
      const frac = s.run.hp / (s.run.maxHp || 1);
      if (frac < mMin) mMin = frac;
      mEnd = frac;
    }
    if (prevRun && !s.run.active) {
      const g = (margin[mKey] ||= { starts: 0, wins: 0, worst: 1, endLo: 1, endHi: 0 });
      g.starts += 1;
      g.worst = Math.min(g.worst, mMin);
      g.endLo = Math.min(g.endLo, mEnd);
      g.endHi = Math.max(g.endHi, mEnd);
      const a = runAgg[curRun];
      if (a) {
        if (s.totals.runWins > prevWins) { a.wins += 1; g.wins += 1; }
        const reached = s.modal?.t === "runover" ? Number(s.modal.wave || 0) : 0;
        if (reached > a.bestWave) a.bestWave = reached;
      }
    }
    prevRun = s.run.active;
    prevWins = s.totals.runWins;

    const day = Math.floor(t / 86400) + 1;
    if (verbose && HOURS_LOG && i % Math.round(3600 / DT) === 0) {
      const r = report(s, day - 1, t / 3600) as Record<string, string | number>;
      console.log(
        `ч ${String(r.hours).padStart(3)} · ур ${r.lvl} · цепочка ${r.chain}/${CHAIN.length} · зона ${r.zone}/${r.zones} волна ${r.wave}` +
        ` · боссов ${r.bosses} · смертей ${r.deaths} · осколков ${r.shards} · алтарь ${r.altar}` +
        ` · dps ${r.dps} · hp ${r.hp} · крит ${r.crit}% · зелья ${s.hero.potions} · инв ${s.inv.length}` +
        ` · пауза ${s.battle.paused} · модал ${s.modal?.t ?? "-"} · герой ${s.hero.hp}` +
        ` · враг ${s.battle.enemy ? `${Math.round(s.battle.enemy.hp)}/${Math.round(s.battle.enemy.maxHp)} dmg${Math.round(s.battle.enemy.dmg)}` : "нет"}` +
        ` · party ${s.party ? "ЕСТЬ" : "нет"} · respawn ${Math.round(s.battle.respawnT)}` +
        ` · забег ${s.run.active ? `${s.run.kind} в${s.run.wave} хп${Math.round(s.run.hp)}/${Math.round(s.run.maxHp)} враг ${Math.round(s.run.enemy?.hp ?? -1)}` : "нет"}` +
        ` · цель ${String(r.chainGoal).slice(0, 70)}`,
      );
    }
    if (verbose && process.env.SIM_TRACE === "1" && t <= 3600 && i % 60 === 0) {
      const r = report(s, day, t / 3600) as Record<string, string | number>;
      console.log(
        `[${Math.round(t)}s] ур ${r.lvl} · зона ${r.zone}/${r.zones} волна ${r.wave} · боссов ${r.bosses} · смертей ${r.deaths}` +
        ` · престиж ${r.prestige} · dps ${r.dps} · hp ${r.hp} · осколков ${r.shards} · забег ${s.run.active ? `${s.run.kind} в${s.run.wave} хп${Math.round(s.run.hp)}` : "нет"}` +
        ` · враг ${s.battle.enemy ? `${Math.round(s.battle.enemy.hp)}/${Math.round(s.battle.enemy.maxHp)} dmg${Math.round(s.battle.enemy.dmg)}` : "нет"}`,
      );
    }
    if (day !== lastReportDay) {
      lastReportDay = day;
      if (day > 1) s = freshDaily(s);
      rows.push(report(s, day - 1, (day - 1) * 24));
      if (verbose && day - 1 >= 1) {
        const r = rows[rows.length - 1] as Record<string, string | number>;
        const prev = (rows[rows.length - 2] || r) as Record<string, string | number>;
        console.log(
          `день ${String(r.day).padStart(2)} · ур ${String(r.lvl).padStart(3)} · цепочка ${r.chain}/${CHAIN.length} · зона ${r.zone}/${r.zones} (волна ${r.wave}, рекорд ${r.best})` +
          ` · боссов +${r.bosses - prev.bosses} · смертей +${r.deaths - prev.deaths} · осколки ${r.shards} · алтарь ${r.altar}` +
          ` · атлас ${r.atlas} · летопись ${r.journal} (путь ${r.pathLvl}, опыта +${((r.pathXp - prev.pathXp) / 1000).toFixed(0)}к, убийств +${r.kills - prev.kills}) · тир ${r.tier} · портал ${r.portal} · престиж ${r.prestige}` +
          ` · реген ${r.regen}%/с (сыр ${r.regenRaw}) вамп ${r.lifesteal}% броня -${Math.round((r.mit as number) * 100)}% зелий ${r.pots} (выпито +${r.potUse - prev.potUse}/сут)` +
          ` · заточка ${r.slots} ступ. (${r.stones} камней, ${Math.round(r.gold)}к золота, шмот ${r.eq}) · руны ${r.runeInv} в ${r.sockets} гнёздах · красных ${r.abyss} (рюкзак ${r.inv}/40)` +
          ` · dps ${r.dps} · hp ${r.hp} · крит ${r.crit}% [${r.critPool}] · as ${r.as} (+${r.asPct}%) · пассивки ${r.passives}`,
        );
      }
    }
    if (Math.floor(s.hero.level) > 5000) throw new Error(`уровень ушёл в космос: ${s.hero.level}`);
  }

  Math.random = realRandom;
  // Какие записи Летописи не закрылись и почему: без этого «летопись 18» выглядит
  // как недостижимый контент, хотя чаще всего одна метрика просто не растёт.
  const stuck = JOURNAL
    .filter((j) => !(s.journal?.claimed || []).includes(j.id))
    .map((j) => `${j.id}:${j.metric} ${getMetric(s, j.metric)}/${j.target}`);
  return { s, rows: rows as unknown as Row[], runAgg, margin, stuck };
}

/**
 * Запас по всем сидам сразу: глубина, на которой хотя бы один забег упёрся в ноль,
 * и нижняя граница здоровья на финише побед. readout читается так:
 * «П14: 30/31 вин, фин 0.31..0.88, худш 0.06» — то есть 14-я глубина ещё проходима,
 * но уже впритык, и это ровно та стена, ради которой лестница существует.
 */
function marginLine(list: Record<string, { starts: number; wins: number; worst: number; endLo: number; endHi: number }>[]) {
  const merged: Record<string, { starts: number; wins: number; worst: number; endLo: number; endHi: number }> = {};
  for (const m of list) {
    for (const [k, v] of Object.entries(m)) {
      const g = (merged[k] ||= { starts: 0, wins: 0, worst: 1, endLo: 1, endHi: 0 });
      g.starts += v.starts;
      g.wins += v.wins;
      g.worst = Math.min(g.worst, v.worst);
      g.endLo = Math.min(g.endLo, v.endLo);
      g.endHi = Math.max(g.endHi, v.endHi);
    }
  }
  const key = (k: string) => (k[0] === "П" ? 1000 : 0) + Number(k.slice(1));
  return Object.entries(merged)
    .sort((a, b) => key(a[0]) - key(b[0]))
    .map(([k, v]) => `${k}: ${v.wins}/${v.starts} вин, фин ${v.endLo.toFixed(2)}..${v.endHi.toFixed(2)}, худш ${v.worst.toFixed(2)}`)
    .join(" | ");
}

/**
 * Медиана и разброс ключевых цифр по сидам. Один сид измеряет удачу с дропом,
 * а не баланс: кривая врагов гладкая, а шмот — сумма сотен бросков.
 */
function spread(rows: Row[]) {
  const keys = Object.keys(rows[0]).filter(k => typeof rows[0][k] === "number");
  const f = (x: number) => (Math.abs(x) >= 100 ? String(Math.round(x)) : x.toFixed(Math.abs(x) >= 10 ? 1 : 2));
  return keys.map(k => {
    const v = rows.map(r => Number(r[k])).sort((a, b) => a - b);
    return `${k} ${f(v[Math.floor(v.length / 2)])} [${f(v[0])}..${f(v[v.length - 1])}]`;
  }).join(" · ");
}

it(`симуляция активного игрока: ${DAYS} дн., ${CLASS}, политика ${POLICY}${SEEDS.length > 1 ? `, ${SEEDS.length} сидов` : ""}`, () => {
  if (SEEDS.length > 1) {
    const res = SEEDS.map((sd, i) => simulate(sd, i === 0));
    res.forEach((r, i) => console.log(`ИТОГ с${SEEDS[i]}:`, JSON.stringify(r.rows[r.rows.length - 1])));
    console.log("ЗАБЕГИ:", JSON.stringify(res[0].runAgg));
    console.log("ЗАПАС:", marginLine(res.map(r => r.margin)));
    console.log("ЛЕТОПИСЬ ОТКРЫТА:", res.map((r, i) => `[с${SEEDS[i]}] ${r.stuck.join(", ") || "нет"}`).join(" | "));
    console.log("МЕДАНА:", spread(res.map(r => r.rows[r.rows.length - 1])));
    expect(res[0].rows.length).toBeGreaterThan(0);
    return;
  }
  const { rows, runAgg, margin, stuck } = simulate(SEED, true);
  expect(rows.length).toBeGreaterThan(0);
  console.log("ИТОГ:", JSON.stringify(rows[rows.length - 1]));
  console.log("ЗАБЕГИ:", JSON.stringify(runAgg));
  console.log("ЗАПАС:", marginLine([margin]));
  console.log("ЛЕТОПИСЬ ОТКРЫТА:", stuck.join(", ") || "нет");
});
