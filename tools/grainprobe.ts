import { itemStatRange, rollEquipmentStats, normalizeEquipment, swapArchetype } from "../src/game/equipment";
import type { StatKey } from "../src/game/types";

// Сколько разных значений реально даёт ряд архетипа (было: целый шаг).
for (const depth of [6, 11, 20]) {
  const line: string[] = [];
  for (const key of ["armor", "dodge", "block"] as StatKey[]) {
    const vals = new Set<number>();
    for (let i = 0; i < 4000; i++) {
      const st = rollEquipmentStats("helm", 4, 40, "mage", depth);
      if (typeof st[key] === "number") vals.add(st[key] as number);
    }
    const [lo, hi] = itemStatRange({ base: "helm", ilvl: 40, lootDepth: depth, stats: { [key]: 1 } } as never, key);
    line.push(`${key}: ${vals.size} ступеней в ${lo}–${hi}`);
  }
  console.log(`гл. ${depth} ·`, line.join(" · "));
}

// Насколько ступень ломала переливку: квантиль ролла до свопа и после него.
const q = (v: number, lo: number, hi: number) => (v - lo) / (hi - lo);
let worst = 0, sum = 0, n = 0, oldSum = 0, oldWorst = 0;
for (const depth of [1, 6, 11, 20]) {
  for (let i = 0; i < 3000; i++) {
    const stats = rollEquipmentStats("boots", 4, 40, "mage", depth) as Record<string, number>;
    const from = (["armor", "dodge", "block"] as StatKey[]).find(k => typeof stats[k] === "number")!;
    const to = (["armor", "dodge", "block"] as StatKey[]).find(k => k !== from)!;
    const item = normalizeEquipment({ uid: 1, base: "boots", name: "x", rarity: 4, ilvl: 40, lootDepth: depth, stats, sell: 1 } as never);
    const src = { base: "boots" as const, ilvl: item.ilvl, lootDepth: depth, stats: { [from]: 1 } } as never;
    const dst = { base: "boots" as const, ilvl: item.ilvl, lootDepth: depth, stats: { [to]: 1 } } as never;
    const [alo, ahi] = itemStatRange(src, from as never);
    const [blo, bhi] = itemStatRange(dst, to as never);
    const before = q((item.stats as Record<string, number>)[from], alo, ahi);
    const moved = swapArchetype(item, to);
    const afterValue = (moved.stats as Record<string, number>)[to];
    if (typeof afterValue !== "number") continue;
    const after = q(afterValue, blo, bhi);
    const d = Math.abs(after - before);
    worst = Math.max(worst, d); sum += d; n++;
    // Что давал целый шаг (до правки): то же значение, округлённое до единицы.
    const asInt = Math.min(bhi, Math.max(blo, Math.round(afterValue)));
    oldSum += Math.abs(q(asInt, blo, bhi) - before); oldWorst = Math.max(oldWorst, Math.abs(q(asInt, blo, bhi) - before));
  }
}
console.log(`переливка: потеря квантиля шагом 0.1 — средняя ${(sum / n * 100).toFixed(1)} п.п., худшая ${(worst * 100).toFixed(1)} п.п.;
целым шагом было бы ${(oldSum / n * 100).toFixed(1)} п.п. в среднем и ${(oldWorst * 100).toFixed(1)} п.п. на худшем (n=${n})`);
