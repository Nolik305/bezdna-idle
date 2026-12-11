import { newGame, getStats } from "../src/game/logic";
import { genItem, skillsFor, procsFor, SKILLS, AUTO_CAST_MULT } from "../src/game/data";
import { portalItemLevel } from "../src/game/equipment";
import { SLOTS } from "../src/game/logic";
import type { BaseSlot, GameState, Slot } from "../src/game/types";

/** Временный подгон: сколько не хватает проку до каста, который он заменил. */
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
    const enh = (id: string) => 1 + (s.skillEnhancements?.[id] || 0) * 0.02;
    const castRaw = (id: string) => {
      const def = SKILLS.find(k => k.id === id)!;
      const lvl = s.skills[id] || 1;
      return st.dmg * def.mult(lvl) * def.hits(lvl) * AUTO_CAST_MULT * (1 + st.extraSkillDamagePct / 100) * enh(id)
        / (def.cd * (1 - st.cooldownPct / 100));
    };
    const procRaw = (id: string) => {
      const { proc } = procsFor("mage", path).find(p => p.skill.id === id)!;
      const lvl = s.skills[id] || 1;
      const rate = st.as * proc.chance(lvl) / 100;
      const skillMult = (1 + st.extraSkillDamagePct / 100) * enh(id);
      if (proc.kind === "burn") return Math.min(1, rate * (proc.burnDur ?? 6)) * st.dmg * (proc.burnPct?.(lvl) ?? 0) * skillMult / 100;
      return rate * st.dmg * (proc.mult?.(lvl) ?? 0) * skillMult * AUTO_CAST_MULT;
    };
    const row = (id: string) => {
      const c = castRaw(id), p = procRaw(id);
      return `${id} каст ${c.toFixed(1).padStart(6)} / прок ${p.toFixed(1).padStart(6)} → ×${(c / p).toFixed(2)}`;
    };
    console.log(`${path.padEnd(5)} гл.${String(depth).padEnd(3)} ранг ${String(rank).padEnd(3)} as ${st.as.toFixed(2)} cdr ${st.cooldownPct.toFixed(0)}% · ${row("fireball")} · ${row("meteor")}`);
  }
}
