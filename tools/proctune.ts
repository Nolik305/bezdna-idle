import { newGame, getStats, procDps } from "../src/game/logic";
import { genItem, skillsFor, SKILLS, AUTO_CAST_MULT } from "../src/game/data";
import { portalItemLevel } from "../src/game/equipment";
import { damageToEnemy, heroDamageType } from "../src/game/combatBalance";
import { SLOTS } from "../src/game/logic";
import type { BaseSlot, GameState, Slot } from "../src/game/types";

/**
 * Подбор коэффициентов проков: сравнивает ДПС навыков «до» (шар и метеор в
 * ротации) и «после» (проки) на одном и том же билде, без шума симуляции.
 * Запуск: npx vite-node tools/proctune.ts
 */
function build(path: "pyro" | "cryo", depth: number, rank: number, level: number): GameState {
  const s = newGame();
  s.hero.classId = "mage";
  s.hero.level = level;
  s.modal = null;
  s.campaign.opened = ["run", "portal"];
  s.portalDepth = depth;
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

for (const path of ["pyro", "cryo"] as const) {
  for (const [depth, rank, level] of [[5, 5, 25], [11, 10, 40], [20, 20, 60]] as const) {
    const s = build(path, depth, rank, level);
    const st = getStats(s);
    const enemy = { armor: depth * 60, resist: Math.min(32, depth * 1.6), lvl: level };
    const type = heroDamageType("mage");
    const enh = (id: string) => 1 + (s.skillEnhancements?.[id] || 0) * 0.02;
    const castRaw = (id: string) => {
      const def = SKILLS.find(k => k.id === id)!;
      const lvl = s.skills[id] || 1;
      return st.dmg * def.mult(lvl) * def.hits(lvl) * AUTO_CAST_MULT * (1 + st.extraSkillDamagePct / 100) * enh(id)
        / (def.cd * (1 - st.cooldownPct / 100));
    };
    let rotation = 0;
    for (const def of skillsFor("mage", path, level)) {
      if (level < def.unlockLevel) continue;
      rotation += castRaw(def.id);
    }
    const procs = procDps(s, st);
    const before = damageToEnemy(rotation + castRaw("fireball") + castRaw("meteor"), st, enemy, type);
    const after = damageToEnemy(rotation + procs, st, enemy, type);
    const auto = damageToEnemy(st.dps, st, enemy, type);
    console.log(
      `${path.padEnd(5)} гл.${String(depth).padEnd(3)} ранг ${String(rank).padEnd(3)}` +
      ` · навыки до ${before.toFixed(0).padStart(6)} / после ${after.toFixed(0).padStart(6)}` +
      ` (${(after / before * 100).toFixed(0)}%) · рука ${auto.toFixed(0)}` +
      ` · всего ${(before + auto).toFixed(0)} → ${(after + auto).toFixed(0)} (${((after + auto) / (before + auto) * 100).toFixed(0)}%)`,
    );
  }
}
