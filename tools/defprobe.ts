import { itemStatRange } from "../src/game/equipment";
import { SATURATION } from "../src/game/logic";
import { armorReduction } from "../src/game/combatBalance";

const sat = (v: number, s: { soft: number; hard: number; half: number }) =>
  v <= s.soft ? Math.max(0, v) : s.soft + (s.hard - s.soft) * (1 - Math.pow(0.5, (v - s.soft) / s.half));

const SLOTS = ["helm", "armor", "boots"] as const;
const KEYS = ["armor", "dodge", "block"] as const;

// Считаем «средний» предмет архетипа: база по середине диапазона + defFlat по
// середине своего + defPct по середине своего, без заточки.
function mitigation(depth: number, key: (typeof KEYS)[number], frac: number) {
  let total = 0;
  for (const base of SLOTS) {
    const item = { base, ilvl: 1, lootDepth: depth, stats: { [key]: 1 } } as never;
    const [blo, bhi] = itemStatRange(item, key);
    const [flo, fhi] = itemStatRange(item, "defFlat");
    const [plo, phi] = itemStatRange(item, "defPct");
    const b = blo + (bhi - blo) * frac;
    const f = flo + (fhi - flo) * frac;
    const p = plo + (phi - plo) * frac;
    total += (b + f) * (1 + p / 100);
  }
  const lvl = 35 + depth * 2;
  if (key === "armor") return { total, red: armorReduction(total, lvl) };
  const s = sat(total, SATURATION[key]);
  return { total, red: key === "dodge" ? s / 100 : s / 200 };
}

for (const depth of [1, 3, 6, 11, 16, 20]) {
  const row = KEYS.map(k => {
    const lo = mitigation(depth, k, 0.15);
    const mid = mitigation(depth, k, 0.5);
    const hi = mitigation(depth, k, 0.95);
    return `${k.padEnd(5)} ${(mid.red * 100).toFixed(1).padStart(5)}% [${(lo.red * 100).toFixed(1)}..${(hi.red * 100).toFixed(1)}] stat ${mid.total.toFixed(1)}`;
  });
  console.log(`портал d=${String(depth).padStart(2)} lvl ${35 + depth * 2}  ` + row.join("  |  "));
}

// Кампания: уровень твари считаем как в mobLevel по зоне предмета.
const ZONE_MOB_LEVEL = [1, 7, 13, 19, 25, 31, 37, 43, 49];
function campMit(ilvl: number, key: (typeof KEYS)[number], frac: number) {
  let total = 0;
  for (const base of SLOTS) {
    const item = { base, ilvl, stats: { [key]: 1 } } as never;
    const [blo, bhi] = itemStatRange(item, key);
    const [flo, fhi] = itemStatRange(item, "defFlat");
    const [plo, phi] = itemStatRange(item, "defPct");
    total += (blo + (bhi - blo) * frac + flo + (fhi - flo) * frac) * (1 + (plo + (phi - plo) * frac) / 100);
  }
  const lvl = ZONE_MOB_LEVEL[Math.min(8, Math.floor(ilvl / 12))] + 4;
  if (key === "armor") return { total, red: armorReduction(total, lvl) };
  const s = sat(total, SATURATION[key]);
  return { total, red: key === "dodge" ? s / 100 : s / 200 };
}
for (const ilvl of [6, 18, 30, 48, 66, 80]) {
  const row = KEYS.map(k => {
    const mid = campMit(ilvl, k, 0.5);
    const hi = campMit(ilvl, k, 0.95);
    return `${k.padEnd(5)} ${(mid.red * 100).toFixed(1).padStart(5)}% [..${(hi.red * 100).toFixed(1)}] stat ${mid.total.toFixed(1)}`;
  });
  console.log(`кампа илвл ${String(ilvl).padStart(2)}  ` + row.join("  |  "));
}
