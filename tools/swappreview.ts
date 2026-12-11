import { newGame, reducer, swapPreview, mitigationProfile } from "../src/game/logic";
import { itemDefenseKey, itemStatRange, normalizeEquipment } from "../src/game/equipment";
import type { DefKey } from "../src/game/equipment";
import type { GameState, Item, Slot } from "../src/game/types";

const KEYS: DefKey[] = ["armor", "dodge", "block"];
const ARM: Slot[] = ["helm", "armor", "boots"];

function armour(slot: Slot, depth: number, key: DefKey, q: number, uid: number): Item {
  const stats: Record<string, number> = {};
  const src = { base: slot, ilvl: 1, lootDepth: depth, stats: { [key]: 1 } } as never;
  for (const k of [key, "defFlat", "defPct"]) {
    const [lo, hi] = itemStatRange(src, k);
    stats[k] = Math.round((lo + (hi - lo) * q) * 10) / 10;
  }
  return normalizeEquipment({ uid, base: slot, name: "P", rarity: 3, ilvl: 1, lootDepth: depth, stats, sell: 1 } as Item);
}

let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Проба" });
s = { ...s, campaign: { ...s.campaign, opened: [...(s.campaign.opened || []), "craft"] }, hero: { ...s.hero, gold: 1e7 } };

const rows: { d: number; slot: string; to: string; delta: number }[] = [];
for (const depth of [1, 4, 8, 12, 16, 20]) {
  for (const roll of [0.2, 0.5, 0.9]) {
    for (const mix of [0, 1, 2, 3, 4, 5]) {
      const keys = [KEYS[mix % 3], KEYS[(mix + 1) % 3], KEYS[(mix + 2) % 3]];
      const items = ARM.map((slot, i) => armour(slot, depth, keys[i], roll, 100 + i));
      const st = { ...s, equip: { ...s.equip, helm: items[0], armor: items[1], boots: items[2] } } as GameState;
      const lvl = 35 + depth * 2;
      for (const it of items) {
        for (const to of KEYS) {
          if (itemDefenseKey(it) === to) continue;
          const { before, after } = swapPreview(st, it, to, lvl);
          rows.push({ d: depth, slot: it.base, to, delta: (after - before) * 100 });
        }
      }
    }
  }
}
rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
console.log("максимумы |Δ| по сету (п.п.):");
for (const r of rows.slice(0, 12)) console.log(`  d=${r.d} ${r.slot}→${r.to}: ${r.delta >= 0 ? "+" : ""}${r.delta.toFixed(2)}`);
console.log("худший |Δ| =", Math.abs(rows[0].delta).toFixed(2), "п.п.");
const mean = rows.reduce((a, r) => a + Math.abs(r.delta), 0) / rows.length;
console.log("средний |Δ| =", mean.toFixed(2), "п.п., выборок", rows.length);
// Чистый сет против смешанного: ради чего своп вообще берут.
for (const depth of [12, 20]) {
  const lvl = 35 + depth * 2;
  const pure = KEYS.map(k => {
    const items = ARM.map((slot, i) => armour(slot, depth, k, 0.65, 200 + i));
    return mitigationProfile({ ...s, equip: { ...s.equip, helm: items[0], armor: items[1], boots: items[2] } } as GameState, lvl);
  });
  const items = ARM.map((slot, i) => armour(slot, depth, KEYS[i], 0.65, 300 + i));
  const mixed = mitigationProfile({ ...s, equip: { ...s.equip, helm: items[0], armor: items[1], boots: items[2] } } as GameState, lvl);
  console.log(`d=${depth}: чистый armor ${(pure[0] * 100).toFixed(1)}% dodge ${(pure[1] * 100).toFixed(1)}% block ${(pure[2] * 100).toFixed(1)}% | смешанный ${(mixed * 100).toFixed(1)}%`);
}
