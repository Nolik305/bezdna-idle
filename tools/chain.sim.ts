import { it, expect } from "vitest";
import {
  newGame, reducer, getStats, itemPower, SLOTS,
  chainStep, chainQuest, chainReady, chainGoalDone,
} from "../src/game/logic";
import {
  CHAIN, CHAIN_KILLS_PER_STEP, CHAIN_KILL_TOTAL, SHARPEN_STONES, SKILLS, SPARK_KEY, ZONES,
  PASSIVES, ATLAS_NODES, META, DAILIES, WEEKLIES, ACHS, JOURNAL, CRAFT_RECIPES,
  itemPlusSparks, itemPlusGold, sharpenStones, sharpenGoldCost,
} from "../src/game/data";
import type { Action, GameState } from "../src/game/types";

/**
 * Замер цепочки квестов: сколько часов «быстрого игрока» уходит на все 48 шагов
 * и сколько убийств при этом падает. Нужен отдельно от balance.sim.ts, потому что
 * там политика ходит по всей карте и забирает всё подряд, а цепочка — единственный
 * источник уровней: если её темп не укладывается в заявленные «около 5 часов до
 * капа», правки делаются по этому прогону, а не по суточной траектории.
 *
 * Политика: ферма в зоне активного шага, билд на очках, которые платит сама
 * цепочка (пассивки, навыки, атлас, алтарь), заточка и точка предмета на выданных
 * камнях и искрах, крафт камней заточки из руды и кости, плюс ежедневные/
 * недельные/Летопись. Забегов нет: они уводят героя с фермы, а мерить нужно
 * именно темп цепочки.
 *
 * После сдачи всех 48 шагов прогон делает престиж и доигрывает круг заново:
 * отношение «первый круг / повтор» — знаменатель CHAIN_LOOP_REWARD_DIVISOR,
 * поэтому оно меряется здесь, а не берётся на глаз.
 *
 * Два места, где политика легко врёт, и оба платят за это тупиком замера:
 *  - главарь призывается только когда его просит цель. Иначе герой будит босса,
 *    которого не тянет, отбивает атаку и будит снова (замер: 231 смерть за 6,6 ч);
 *  - вложенный предмет с точкой не снимается. Метрика «точка предмета» считает
 *    надетый слот, а искры с фермы капают 10 в сутки.
 *
 * Запуск: npx vitest run --config vitest.sim.config.ts tools/chain.sim.ts
 * CHAIN_SEEDS=7 — один сид без медианы; CHAIN_MAX_HOURS=12 — потолок прогона
 * (если цепочка не сдалась за это время, тест падает «застрял на шаге N»).
 */

const DT = 0.5;
/** Восемь сидов: на трёх затыки не ловятся (seed 31 застревал на «заточка 2/3»). */
const SEEDS = (process.env.CHAIN_SEEDS || "7,11,13,17,19,23,29,31")
  .split(",").map(x => Number(x.trim())).filter(x => Number.isFinite(x));
const MAX_HOURS = Number(process.env.CHAIN_MAX_HOURS || 12);

/** Заявленный темп: «расти, если быстро делать, часов на 5 до капа». */
const TARGET_HOURS = 5;
/**
 * Допуск замера. Замер на восьми сидах: медиана 5.30 ч, разброс 4.38..7.46 ч
 * (CHAIN_SEEDS=7,11,13,17,19,23,29,31). Окно 4..7 ч держит медиану у заявленных
 * пяти и ловит дрейф в обе стороны: срезка целей вниз ломает материал (камни
 * заточки не падают с фермы), а вверх уводит цепочка за сутки.
 */
const HOUR_FLOOR = 4;
const HOUR_CEIL = 7;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = mulberry(SEEDS[0]);
const realRandom = Math.random;

function act(s: GameState, a: Action): GameState {
  try {
    return reducer(s, a);
  } catch (e) {
    throw new Error(`${a.type} упал: ${(e as Error).message} (ур ${s.hero.level}, зона ${s.battle.zone}, шаг ${chainStep(s)})`);
  }
}

/** Слот предмета: поля slot в сейве нет, редьюсер берёт base (кольцо — первый свободный). */
function slotOf(it: { base: string }, equip: Partial<Record<string, unknown>>): string | null {
  if (it.base === "ring") return !equip.ring1 ? "ring1" : !equip.ring2 ? "ring2" : "ring1";
  return (SLOTS as string[]).includes(it.base) ? it.base : null;
}

/** Индекс лучшего камня, которого хватает на следующую ступень этого слота. */
function bestStone(s: GameState, slotLevel: number): number {
  const need = sharpenStones(slotLevel);
  const gold = sharpenGoldCost(slotLevel);
  if (s.hero.gold < gold) return -1;
  for (let i = SHARPEN_STONES.length - 1; i >= 0; i--) {
    if ((s.resources[SHARPEN_STONES[i].key] || 0) >= need) return i;
  }
  return -1;
}

/** Цель шага — убить главаря: только тогда его призывать имеет смысл. */
function needsBoss(s: GameState): boolean {
  const q = chainQuest(s);
  const z = q ? ZONES[q.zone] : undefined;
  if (!q || !z) return false;
  return q.goals.some(g => !!g.mobs?.length && g.mobs.every(m => m === z.boss || m === z.bossAlt));
}

/** Крафт доступен: все материалы лежат в ресурсах. */
function craftable(s: GameState, id: string): boolean {
  const r = CRAFT_RECIPES.find(x => x.id === id);
  return !!r && r.mats.every(m => (s.resources[m.type] || 0) >= m.amount);
}

/**
 * Политика быстрого игрока. Порядок важен: сначала экипировка (урон), потом
 * ремесло (цели цепочки «заточите N слотов» / «точка предмета +N»), иначе шаг
 * стоит и замер показывает простую задержку вместо нехватки материалов.
 */
function applyPolicy(s: GameState, t: number): GameState {
  if (s.modal?.t === "runover") return act(s, { type: "RUN_CLOSE" });
  if (s.modal && s.modal.t !== "class") s = act(s, { type: "CLOSE_MODAL" });

  const st = getStats(s);
  const every = (n: number) => Math.floor(t / DT) % n === 0;

  if (every(4)) {
    // Вложенную точку не снимаем: метрика «точка предмета» считает надетый слот,
    // а искр с фермы капают 10 в сутки. Снятый с +8 предмет обнуляет цель и шаг
    // «Тронный ключ» стоит вместо 40 убийств 225 — это артефакт политики, а не
    // данных: живой игрок вложенный слот не разбирает.
    const keepPlus = !!chainQuest(s)?.goals.some(g => g.metric === "itemPlus");
    for (const slot of SLOTS) {
      const cur = s.equip[slot];
      const curPlus = cur?.plus ?? 0;
      let best = cur ? itemPower(cur, s.slotLevel[slot]) : 0;
      let bestUid = -1;
      for (const it of s.inv) {
        if (slotOf(it, s.equip) !== slot) continue;
        if (keepPlus && curPlus > 0 && (it.plus ?? 0) < curPlus) continue;
        const p = itemPower(it, s.slotLevel[slot]);
        if (p > best * 1.02) { best = p; bestUid = it.uid; }
      }
      if (bestUid >= 0) s = act(s, { type: "EQUIP", uid: bestUid });
    }
  }

  if (every(4) && s.hero.hp < st.maxHp * 0.35 && s.hero.potions > 0) {
    s = act(s, { type: "USE_POTION" });
  }

  if (every(6) && !s.run.active) {
    for (const def of SKILLS.filter(k => k.classId === s.hero.classId && s.hero.level >= k.unlockLevel)) {
      s = act(s, { type: "CAST", id: def.id });
    }
  }

  // Очки навыков и атласа: цепочка платит и level, и skillPoints, а быстрый игрок
  // не даёт им лежать. Без этой строки замер показывает ферму без билда (ур 18 —
  // dps 44) и цепочка выглядит вдвое-втрое медленнее, чем в игре.
  if (every(16)) {
    for (const p of PASSIVES) s = act(s, { type: "LEVEL_PASSIVE", id: p.id });
    for (const k of SKILLS.filter(x => x.classId === s.hero.classId && s.hero.level >= x.unlockLevel)) {
      s = act(s, { type: "LEVEL_SKILL", id: k.id });
    }
  }
  if (every(24)) for (const n of ATLAS_NODES) s = act(s, { type: "ATLAS_UP", id: n.id });
  if (every(40)) for (const m of META) s = act(s, { type: "BUY_META", id: m.id });

  if (every(12)) {
    for (const q of DAILIES) s = act(s, { type: "CLAIM_DAILY", id: q.id });
    for (const q of WEEKLIES) s = act(s, { type: "CLAIM_WEEKLY", id: q.id });
    for (const q of ACHS) s = act(s, { type: "CLAIM_ACH", id: q.id });
    for (const q of JOURNAL) s = act(s, { type: "JOURNAL_CLAIM", id: q.id });
  }

  if (every(20)) {
    // Камни заточки с фермы не падают: источник — награды цепочки и крафт
    // (12 руды + 6 кости — простой камень). Цель «заточите N слотов» без крафта
    // упирается в горсть камней и стоит часы: прокрафченные камни снимают
    // этот тупик, а руда с костью всё равно лежат мёртвым грузом.
    for (const id of ["c_stone1", "c_stone0"]) {
      for (let n = 0; n < 30 && craftable(s, id); n++) s = act(s, { type: "CRAFT", id });
    }
  }

  if (every(20)) {
    // Заточка: слот с самой низкой ступенью и самый дорогой доступный камень.
    let worst = -1;
    let worstLvl = Infinity;
    for (const slot of SLOTS) {
      if (!s.equip[slot]) continue;
      const lvl = s.slotLevel[slot] || 0;
      if (lvl < worstLvl) { worstLvl = lvl; worst = SLOTS.indexOf(slot); }
    }
    const stone = worst >= 0 ? bestStone(s, worstLvl) : -1;
    if (worst >= 0 && stone >= 0) s = act(s, { type: "UPGRADE_SLOT", slot: SLOTS[worst], stone });
  }

  if (every(20)) {
    // Точка предмета: метрика — максимум по надетым слотам, поэтому искры вкладываются
    // в один предмет (первый с наибольшим +N, при равенстве — оружие). «Самый слабый
    // слот» раскидывал искры по восьми предметам, и метрика стояла на +1 при
    // потраченных 14 искрах (замер).
    let slot = SLOTS[0];
    let bestPlus = -1;
    for (const sl of SLOTS) {
      const it = s.equip[sl];
      if (!it || it.isTool) continue;
      const plus = it.plus ?? 0;
      if (plus > bestPlus) { bestPlus = plus; slot = sl; }
    }
    const it = s.equip[slot];
    if (it && !it.isTool && bestPlus < 10 &&
        (s.resources[SPARK_KEY] || 0) >= itemPlusSparks(bestPlus) && s.hero.gold >= itemPlusGold(bestPlus)) {
      s = act(s, { type: "UPGRADE_ITEM", uid: it.uid });
    }
  }

  if (every(8)) {
    // Призываем главаря только когда его просит цель. Иначе герой будит босса,
    // которого не тянет, отбивает атаку и будит снова: замер дал 231 смерть за
    // 6,6 ч, а пока bossLocked висит, волна главаря спавнит тварь с 2,2× HP —
    // то есть призыв без цели стоит и отлёжки, и урона по темпу фермы.
    if (s.battle.bossLocked && needsBoss(s)) s = act(s, { type: "SUMMON_BOSS" });
    const z = s.battle.zone;
    // Цепочка ведёт героя в свою зону: убийства засчитываются только там.
    const want = chainQuest(s)?.zone ?? -1;
    if (want >= 0 && want < s.zones && want !== z) s = act(s, { type: "SET_ZONE", zone: want });
  }

  return s;
}

interface StepRec {
  step: number;
  zone: number;
  level: number;
  /** Убийств, упавших на этот шаг (всей-zone, не только по целям). */
  kills: number;
  /** Секунд от старта до сдачи шага. */
  seconds: number;
}

interface RunRec {
  seed: number;
  steps: StepRec[];
  seconds: number;
  /** Секунд повторного круга после престижа: 0 — второй круг не сдался. */
  loop2Seconds: number;
  kills: number;
  level: number;
  stuck: boolean;
}

function runChain(seed: number, verbose: boolean): RunRec {
  rand = mulberry(seed);
  Math.random = rand;
  let s = newGame();
  s = act(s, { type: "CHOOSE_CLASS", classId: "archer", name: "Цепочка" });
  s = act(s, { type: "CLOSE_MODAL" });
  s = { ...s, modal: null };

  const steps: StepRec[] = [];
  let prevKills = s.totals.kills;
  const totalTicks = Math.round((MAX_HOURS * 3600) / DT);
  let doneAt = 0;
  const trace = process.env.CHAIN_TRACE === "1";

  for (let i = 1; i <= totalTicks; i++) {
    const t = i * DT;
    s = act(s, { type: "TICK", dt: DT });
    s = applyPolicy(s, t);

    if (trace && i % Math.round(1800 / DT) === 0) {
      const st = getStats(s);
      const q = chainQuest(s);
      console.log(
        `ч ${(t / 3600).toFixed(2)} · шаг ${chainStep(s)} · ур ${s.hero.level} · зона ${s.battle.zone + 1} волна ${s.battle.wave}` +
        ` · убийств ${s.totals.kills} · боссов ${s.totals.bosses} · смертей ${s.totals.deaths}` +
        ` · dps ${Math.round(st.dps)} · hp ${Math.round(st.maxHp)} · герой ${Math.round(s.hero.hp)}` +
        ` · lock ${s.battle.bossLocked} · враг ${s.battle.enemy ? `${Math.round(s.battle.enemy.hp)}/${Math.round(s.battle.enemy.maxHp)} dmg${Math.round(s.battle.enemy.dmg)}` : "нет"}` +
        ` · цели ${q ? q.goals.map((g, gi) => `${gi}:${chainGoalDone(s, g, gi)}/${g.target}`).join(" ") : "-"}` +
        ` · заточка ${Object.values(s.slotLevel || {}).reduce((a: number, n) => a + (n || 0), 0)} · искры ${s.resources[SPARK_KEY] || 0}` +
        ` · камни ${SHARPEN_STONES.map(d => `${s.resources[d.key] || 0}`).join("/")} · золото ${Math.round(s.hero.gold)}`,
      );
    }

    const before = chainStep(s);
    if (chainReady(s)) {
      const q = chainQuest(s)!;
      const rec: StepRec = {
        step: before, zone: q.zone, level: q.level,
        kills: s.totals.kills - prevKills, seconds: t,
      };
      prevKills = s.totals.kills;
      s = act(s, { type: "CLAIM_CHAIN" });
      steps.push(rec);
      if (verbose) {
        console.log(
          `шаг ${String(before + 1).padStart(2)}/${CHAIN.length} «${q.title}» · зона ${q.zone + 1} · ур ${rec.level}` +
          ` · убийств ${String(rec.kills).padStart(4)} (накоплено ${s.totals.kills}) · ч ${(t / 3600).toFixed(2)}` +
          ` · dps ${Math.round(getStats(s).dps)} · hp ${Math.round(getStats(s).maxHp)}`,
        );
      }
      if (chainStep(s) >= CHAIN.length) { doneAt = t; break; }
    }
  }

  // Второй круг: престиж и повтор цепочки с сохранённым шмотом и уровнем. Нужен
  // как знаменатель CHAIN_LOOP_REWARD_DIVISOR — повтор платит половину награды
  // именно потому, что закрывает те же 48 шагов быстрее первого.
  let loop2Seconds = 0;
  if (doneAt > 0) {
    const s2 = act(s, { type: "PRESTIGE_DO" });
    if (s2.prestige.count > s.prestige.count) {
      let cur = s2;
      for (let i = 1; i <= totalTicks; i++) {
        const t = i * DT;
        cur = act(cur, { type: "TICK", dt: DT });
        cur = applyPolicy(cur, t);
        if (chainReady(cur)) {
          cur = act(cur, { type: "CLAIM_CHAIN" });
          if (chainStep(cur) >= CHAIN.length) { loop2Seconds = t; break; }
        }
      }
    }
  }

  Math.random = realRandom;
  const stuck = doneAt === 0;
  if (verbose && stuck) {
    const q = chainQuest(s);
    const done = q ? q.goals.map((g, i) => `${i}:${chainGoalDone(s, g, i)}/${g.target}`).join(" ") : "-";
    console.log(
      `цепочка не сдалась за ${MAX_HOURS} ч: шаг ${chainStep(s)}, цели [${done}], ур ${s.hero.level}, зона ${s.battle.zone + 1}` +
      ` · смертей ${s.totals.deaths} · lock ${s.battle.bossLocked} · волна ${s.battle.wave}` +
      ` · dps ${Math.round(getStats(s).dps)} hp ${Math.round(getStats(s).maxHp)} · враг ${s.battle.enemy ? `${Math.round(s.battle.enemy.hp)}/${Math.round(s.battle.enemy.maxHp)} dmg${Math.round(s.battle.enemy.dmg)}` : "нет"}` +
      ` · заточка ${Object.values(s.slotLevel || {}).reduce((a: number, n) => a + (n || 0), 0)}` +
      ` [${SLOTS.map(sl => `${sl}:${s.slotLevel[sl] || 0}`).join(" ")}] надето ${SLOTS.filter(sl => s.equip[sl]).length}/${SLOTS.length}` +
      ` · искры ${s.resources[SPARK_KEY] || 0}, камни ${SHARPEN_STONES.reduce((n, d) => n + (s.resources[d.key] || 0), 0)}, золото ${Math.round(s.hero.gold)}`,
    );
  }
  return { seed, steps, seconds: doneAt, loop2Seconds, kills: s.totals.kills, level: s.hero.level, stuck };
}

const median = (xs: number[]) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

it("цепочка сдаётся быстрым игроком за часы, а не за сутки", () => {
  const runs = SEEDS.map(seed => runChain(seed, seed === SEEDS[0]));

  const hours = runs.map(r => r.seconds / 3600);
  const med = median(hours);
  console.log(
    `цепочка: медиана ${med.toFixed(2)} ч (цель ${TARGET_HOURS} ч, допуск ${HOUR_FLOOR}..${HOUR_CEIL})` +
    ` · убийств ${median(runs.map(r => r.kills))} · уровень ${median(runs.map(r => r.level))}` +
    ` · разброс ${Math.min(...hours).toFixed(2)}..${Math.max(...hours).toFixed(2)} ч`,
  );

  const stuck = runs.filter(r => r.stuck);
  expect(stuck, `цепочка застряла на сидах ${stuck.map(r => r.seed).join(",")}`).toHaveLength(0);

  const loop2 = runs.map(r => r.loop2Seconds / 3600);
  const missed = runs.filter(r => r.loop2Seconds === 0);
  expect(missed, `второй круг не сдался на сидах ${missed.map(r => r.seed).join(",")}`).toHaveLength(0);
  console.log(
    `повторный круг: медиана ${median(loop2).toFixed(2)} ч против ${med.toFixed(2)} ч у первого` +
    ` · разброс ${Math.min(...loop2).toFixed(2)}..${Math.max(...loop2).toFixed(2)} ч` +
    ` · награда вдвое (CHAIN_LOOP_REWARD_DIVISOR)`,
  );
  // Повтор обязан быть короче первого: именно на этом соотношении стоит половина
  // награды. Длиннее — значит константа перестала соответствовать замеру.
  expect(median(loop2), "повторный круга не короче первого").toBeLessThan(med);

  expect(med, "темп цепочки вышел из заявленного окна").toBeGreaterThan(HOUR_FLOOR);
  expect(med).toBeLessThan(HOUR_CEIL);

  // Сумма целей — нижняя оценка: реальных убийств падает втрое-впятеро больше,
  // потому что цель одна на весь список видов, а главарь выпадает раз в десять.
  const killMed = median(runs.map(r => r.kills));
  expect(killMed).toBeGreaterThanOrEqual(CHAIN_KILL_TOTAL);
  expect(killMed).toBeLessThanOrEqual(CHAIN_KILLS_PER_STEP * CHAIN.length * 1.5);

  // Последний шаг ведёт к последнему уровню цепочки: «до капа» — это про него.
  expect(runs[0].level).toBeGreaterThanOrEqual(CHAIN[CHAIN.length - 1].level);
});