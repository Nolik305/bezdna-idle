import { newGame, reducer, getStats, procDps, vulnFactor, SLOTS } from "../src/game/logic";
import { genItem, skillsFor, SKILLS, AUTO_CAST_MULT } from "../src/game/data";
import { portalItemLevel } from "../src/game/equipment";
import type { BaseSlot, Enemy, GameState, Slot } from "../src/game/types";

/**
 * Замер на бессмертной груше: враг не умирает, значит нет прогрессии, уровней и
 * простоя на респауне — только урон билда. Печатает рядом аналитическую оценку,
 * чтобы видеть, сходится ли модель (tools/proctune.ts) с настоящим редьюсером.
 * Запуск: npx vite-node tools/procdummy.ts
 */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build(path: "pyro" | "cryo" | null, depth: number, rank: number, level: number): GameState {
  const s = newGame();
  s.hero.classId = "mage";
  s.hero.level = level;
  s.modal = null;
  s.activity.lastClaimDate = new Date().toISOString().slice(0, 10);
  s.campaign.opened = ["run", "portal"];
  s.portalDepth = depth;
  s.blood = depth;
  for (const [i, slot] of SLOTS.entries()) {
    const base = (slot.startsWith("ring") ? "ring" : slot) as BaseSlot;
    s.equip[slot as Slot] = genItem(portalItemLevel(depth), 3, "mage", 0, i + 10, base, depth);
    s.slotLevel[slot] = 5;
  }
  s.passives = { power: 10, vitality: 10, arcane_power: 10, arcane_barrier: 10 };
  s.path = path;
  s.atlas = { d1: 5, l1: 5, l2: 5, l3: 5 };
  for (const skill of skillsFor("mage", path, level)) s.skills[skill.id] = rank;
  s.skills.fireball = rank;
  s.skills.meteor = rank;
  s.skills.frost = rank;
  s.hero.hp = getStats(s).maxHp;
  return s;
}

const dummy = (): Enemy => ({
  key: "dummy", name: "Груша", hp: 1e15, maxHp: 1e15, dmg: 0, as: 0, boss: false, gold: 0, xp: 0, lvl: 60, armor: 0, resist: 0,
});

function measure(path: "pyro" | "cryo" | null, depth: number, rank: number, level: number, seed: number) {
  const real = Math.random;
  Math.random = mulberry(seed);
  try {
    let s = build(path, depth, rank, level);
    const secs = 300;
    const before = s.totals.dmgDealt;
    const castsBefore = s.totals.casts;
    let swings = 0;
    let fromHp = 0;
    for (let i = 0; i < secs * 10; i++) {
      const t0 = s.battle.heroT;
      s = { ...s, battle: { ...s.battle, enemy: dummy(), spawnT: 0, respawnT: 0 }, hero: { ...s.hero, hp: getStats(s).maxHp } };
      s = reducer(s, { type: "TICK", dt: 0.1 });
      if (s.battle.heroT < t0 - 0.5) swings += 1;
      fromHp += 1e15 - (s.battle.enemy?.hp ?? 1e15);
    }
    const end = getStats(s);
    return {
      dps: (s.totals.dmgDealt - before) / secs, hpDps: fromHp / secs, swings: swings / secs,
      casts: (s.totals.casts - castsBefore) / secs, dmg: end.dmg, as: end.as, crit: end.crit, critDmg: end.critDmg,
    };
  } finally {
    Math.random = real;
  }
}

const data = await import("../src/game/data");
const SEEDS = [11, 29, 47];
const avg = (rs: { hpDps: number }[]) => rs.reduce((a, b) => a + b.hpDps, 0) / rs.length;

for (const path of [null, "pyro", "cryo"] as const) {
  for (const [depth, rank, level] of [[5, 5, 25], [11, 10, 40], [20, 20, 60]] as const) {
    const after = SEEDS.map(seed => measure(path, depth, rank, level, seed));
    // «До»: таблица проков пуста — общие навыки снова уходят в ротацию кастами.
    const fb = data.SKILL_PROCS.fireball;
    const mt = data.SKILL_PROCS.meteor;
    data.SKILL_PROCS.fireball = [];
    data.SKILL_PROCS.meteor = [];
    const before = SEEDS.map(seed => measure(path, depth, rank, level, seed));
    data.SKILL_PROCS.fireball = fb;
    data.SKILL_PROCS.meteor = mt;
    const a = avg(after), b = avg(before);
    console.log(
      `${(path ?? "без пути").padEnd(9)} гл.${String(depth).padEnd(3)} ранг ${String(rank).padEnd(3)}` +
      ` · до ${b.toFixed(0).padStart(6)} → после ${a.toFixed(0).padStart(6)} (${(a / b * 100).toFixed(0)}%)` +
      ` · замахов/с ${(after[0].swings).toFixed(2)} против ${(before[0].swings).toFixed(2)}` +
      ` · кастов/с ${(after[0].casts).toFixed(2)} против ${(before[0].casts).toFixed(2)}`,
    );
  }
}
