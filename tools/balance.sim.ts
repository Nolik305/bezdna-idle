import { it, expect } from "vitest";
import {
  newGame, reducer, getStats, itemPower, prestigeInfo, emptyWeekly,
  SLOTS, atlasPointsSpent,
} from "../src/game/logic";
import {
  PASSIVES, ATLAS_NODES, META, SKILLS, QUESTS, DAILIES, WEEKLIES, ACHS, ZONES, RUN_WAVES,
} from "../src/game/data";
import type { Action, GameState } from "../src/game/types";

/**
 * Балансовый симулятор: гоняет настоящий редьюсер политикой «активный игрок»
 * и печатает траекторию прогрессии по дням. Нужен потому, что цифры баланса
 * (кривая врагов, цена рангов, щедрость забегов) нельзя подбирать «на глаз»:
 * без замера правки на 30-й день расходятся на порядки.
 *
 * Запуск: SIM_DAYS=30 npx vitest run --config vitest.sim.config.ts
 * (в основной `npm test` каталог tools/ не входит намеренно)
 */

const DAYS = Number(process.env.SIM_DAYS || 3);
const CLASS = (process.env.SIM_CLASS || "archer") as "mage" | "archer";
const POLICY = (process.env.SIM_POLICY || "active") as "active" | "idle";
const SEED = Number(process.env.SIM_SEED || 7);
const HOURS_LOG = process.env.SIM_HOURS === "1";
const DT = 0.5;

// Детерминированный Math.random: иначе прогоны несравнимы между собой.
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = mulberry(SEED);
const realRandom = Math.random;
Math.random = rnd;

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
    tier: s.expeditionDepth, portal: s.portalDepth, prestige: s.prestige.count,
    dps: Math.round(st.dps), hp: Math.round(st.maxHp), crit: Math.round(st.crit * 10) / 10,
    as: Math.round(st.as * 100) / 100, passives: pass,
  };
}

/** Политика игрока: тратит всё, бегает забеги, жмёт кнопки. */
function applyPolicy(s: GameState, t: number): GameState {
  // модалки закрывает даже пассивный игрок, иначе стойка стоит на паузе
  if (s.modal?.t === "runpick") {
    const options = (s.modal as { options?: string[] }).options || [];
    if (options.length) s = act(s, { type: "RUN_PICK", id: options[Math.floor(rnd() * options.length)] });
  } else if (s.modal?.t === "runover") {
    s = act(s, { type: "RUN_CLOSE" });
  } else if (s.modal?.t === "event") {
    s = act(s, { type: "CHOOSE_EVENT", idx: Math.floor(rnd() * 3) });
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
        if (it.slot !== slot) continue;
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
    for (const q of QUESTS) s = act(s, { type: "CLAIM_QUEST", id: q.id });
    for (const q of DAILIES) s = act(s, { type: "CLAIM_DAILY", id: q.id });
    for (const q of WEEKLIES) s = act(s, { type: "CLAIM_WEEKLY", id: q.id });
    for (const q of ACHS) s = act(s, { type: "CLAIM_ACH", id: q.id });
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
  if (every(50)) s = act(s, { type: "UPGRADE_SLOT", slot: SLOTS[Math.floor(rnd() * SLOTS.length)] as any, stone: 4 });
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
    if (every(240)) s = act(s, { type: "START_RUN", kind: "exp", depth: s.expeditionDepth });
    else if (every(1200) && s.blood >= 1) s = act(s, { type: "START_RUN", kind: "portal", depth: s.portalDepth });
  } else if (every(2)) {
    for (const def of SKILLS.filter(k => k.classId === CLASS && s.hero.level >= k.unlockLevel)) {
      s = act(s, { type: "RUN_CAST", id: def.id });
    }
    if (s.run.hp < st.maxHp * 0.4 && s.hero.potions > 0) s = act(s, { type: "RUN_USE_POTION" });
    if (s.run.wave >= RUN_WAVES) s = act(s, { type: "ABANDON_RUN" });
  }

  // вызов отбитого босса и переход вперёд
  if (every(8) && s.battle.bossLocked) s = act(s, { type: "SUMMON_BOSS" });
  if (every(8)) {
    const z = s.battle.zone;
    if (s.bossDone[z] && z + 1 < s.zones && z + 1 < ZONES.length) s = act(s, { type: "SET_ZONE", zone: z + 1 });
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

it(`симуляция активного игрока: ${DAYS} дн., ${CLASS}, политика ${POLICY}`, () => {
  let s = newGame();
  s = act(s, { type: "CHOOSE_CLASS", classId: CLASS, name: "Сим" });
  s = act(s, { type: "CLOSE_MODAL" });
  s = { ...s, modal: null };

  const rows: Record<string, unknown>[] = [];
  const totalTicks = Math.round((DAYS * 86400) / DT);
  let lastReportDay = 0;

  for (let i = 1; i <= totalTicks; i++) {
    const t = i * DT;
    s = act(s, { type: "TICK", dt: DT });
    s = applyPolicy(s, t);

    const day = Math.floor(t / 86400) + 1;
    if (HOURS_LOG && i % Math.round(3600 / DT) === 0) {
      const r = report(s, day - 1, t / 3600) as Record<string, string | number>;
      console.log(
        `ч ${String(r.hours).padStart(3)} · ур ${r.lvl} · зона ${r.zone}/${r.zones} волна ${r.wave}` +
        ` · боссов ${r.bosses} · смертей ${r.deaths} · осколков ${r.shards} · алтарь ${r.altar}` +
        ` · dps ${r.dps} · hp ${r.hp} · крит ${r.crit}% · зелья ${s.hero.potions} · инв ${s.inv.length}` +
        ` · пауза ${s.battle.paused} · модал ${s.modal?.t ?? "-"} · герой ${s.hero.hp}` +
        ` · враг ${s.battle.enemy ? `${Math.round(s.battle.enemy.hp)}/${Math.round(s.battle.enemy.maxHp)} dmg${Math.round(s.battle.enemy.dmg)}` : "нет"}` +
        ` · party ${s.party ? "ЕСТЬ" : "нет"} · respawn ${Math.round(s.battle.respawnT)}` +
        ` · забег ${s.run.active ? `${s.run.kind} в${s.run.wave} хп${Math.round(s.run.hp)}/${Math.round(s.run.maxHp)} враг ${Math.round(s.run.enemy?.hp ?? -1)}` : "нет"}`,
      );
    }
    if (day !== lastReportDay) {
      lastReportDay = day;
      if (day > 1) s = freshDaily(s);
      rows.push(report(s, day - 1, (day - 1) * 24));
      if (day - 1 >= 1) {
        const r = rows[rows.length - 1] as Record<string, string | number>;
        console.log(
          `день ${String(r.day).padStart(2)} · ур ${String(r.lvl).padStart(3)} · зона ${r.zone}/${r.zones} (волна ${r.wave}, рекорд ${r.best})` +
          ` · боссов ${r.bosses} · смертей ${r.deaths} · осколки ${r.shards} · алтарь ${r.altar}` +
          ` · атлас ${r.atlas} · тир ${r.tier} · портал ${r.portal} · престиж ${r.prestige}` +
          ` · dps ${r.dps} · hp ${r.hp} · крит ${r.crit}% · as ${r.as} · пассивки ${r.passives}`,
        );
      }
    }
    if (Math.floor(s.hero.level) > 5000) throw new Error(`уровень ушёл в космос: ${s.hero.level}`);
  }

  Math.random = realRandom;
  expect(rows.length).toBeGreaterThan(0);
  const last = rows[rows.length - 1] as Record<string, string | number>;
  console.log("ИТОГ:", JSON.stringify(last));
});
