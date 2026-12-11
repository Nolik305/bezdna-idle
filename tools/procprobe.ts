import { newGame, reducer, getStats } from "../src/game/logic";
import { genItem, skillsFor } from "../src/game/data";
import { portalItemLevel } from "../src/game/equipment";
import { SLOTS } from "../src/game/logic";
import type { BaseSlot, GameState, Slot } from "../src/game/types";

/**
 * Замер урона мага по путям на настоящем редьюсере (ферма, 600 с).
 * Нужен, чтобы пассивные проки, на которые разбираются общие навыки, не меняли
 * силу класса «на глаз»: до и после правки цифры должны сходиться.
 * Запуск: npx vite-node tools/procprobe.ts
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
  // Общие навыки остаются в скиллах и после выбора пути: их ранг кормит прок.
  s.skills.fireball = rank;
  s.skills.meteor = rank;
  s.skills.frost = rank;
  s.hero.hp = getStats(s).maxHp;
  return s;
}

function measure(path: "pyro" | "cryo" | null, depth: number, rank: number, level: number, seed: number) {
  const real = Math.random;
  Math.random = mulberry(seed);
  try {
    let s = build(path, depth, rank, level);
    const secs = 600;
    const before = s.totals.dmgDealt;
    const killsBefore = s.totals.kills;
    for (let i = 0; i < secs * 10; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
    const st = getStats(s);
    return {
      dps: (s.totals.dmgDealt - before) / secs,
      kills: s.totals.kills - killsBefore,
      as: st.as, dmg: st.dmg, crit: st.crit, cdr: st.cooldownPct,
    };
  } finally {
    Math.random = real;
  }
}

for (const path of [null, "pyro", "cryo"] as const) {
  for (const [depth, rank, level] of [[5, 5, 25], [11, 10, 40], [20, 20, 60]] as const) {
    const runs = [11, 29, 47].map(seed => measure(path, depth, rank, level, seed));
    const avg = runs.reduce((a, r) => a + r.dps, 0) / runs.length;
    console.log(
      `${(path ?? "без пути").padEnd(9)} гл.${String(depth).padEnd(3)} ранг ${String(rank).padEnd(3)} ур.${String(level).padEnd(3)}` +
      ` · дпс ${avg.toFixed(0).padStart(8)} · мин ${Math.min(...runs.map(r => r.dps)).toFixed(0)} / макс ${Math.max(...runs.map(r => r.dps)).toFixed(0)}` +
      ` · убийств ${Math.round(runs.reduce((a, r) => a + r.kills, 0) / runs.length)} · as ${runs[0].as.toFixed(2)} dmg ${runs[0].dmg.toFixed(0)} cdr ${runs[0].cdr.toFixed(0)}%`,
    );
  }
}
