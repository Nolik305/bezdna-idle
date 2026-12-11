import { itemStatRange } from "../src/game/equipment";
import { armorReduction } from "../src/game/combatBalance";

const SLOTS = ["helm", "armor", "boots"] as const;
type Key = "armor" | "dodge" | "block";
const KEYS: Key[] = ["armor", "dodge", "block"];
const CURVE: Record<Key, [number, number, number]> = {
  armor: [0, 0, 0], dodge: [6, 45, 24], block: [10, 90, 26],
};
const ZONE_MOB_LEVEL = [1, 7, 13, 19, 25, 31, 37, 43, 49];

const sat = (v: number, soft: number, hard: number, half: number) =>
  v <= soft ? Math.max(0, v) : soft + (hard - soft) * (1 - Math.pow(0.5, (v - soft) / half));

function src(mode: "portal" | "camp", x: number, key: Key) {
  return mode === "portal"
    ? ({ base: "armor" as const, ilvl: 1, lootDepth: x, stats: { [key]: 1 } } as never)
    : ({ base: "armor" as const, ilvl: x, stats: { [key]: 1 } } as never);
}

function setStat(mode: "portal" | "camp", x: number, key: Key, frac: number, scale: number) {
  let stat = 0;
  for (const base of SLOTS) {
    const s = mode === "portal"
      ? ({ base, ilvl: 1, lootDepth: x, stats: { [key]: 1 } } as never)
      : ({ base, ilvl: x, stats: { [key]: 1 } } as never);
    const roll = (lo: number, hi: number) => (lo + (hi - lo) * frac) * scale;
    const [blo, bhi] = itemStatRange(s, key);
    const [flo, fhi] = itemStatRange(s, "defFlat");
    const [plo, phi] = itemStatRange(s, "defPct");
    stat += (roll(blo, bhi) + roll(flo, fhi)) * (1 + roll(plo, phi) / 100);
  }
  return stat;
}

function mobLvl(mode: "portal" | "camp", x: number) {
  if (mode === "portal") return 35 + x * 2;
  return ZONE_MOB_LEVEL[Math.min(8, Math.floor(x / 12))] + 4;
}

function mit(mode: "portal" | "camp", x: number, key: Key, frac: number, scale: number) {
  const stat = setStat(mode, x, key, frac, scale);
  if (key === "armor") return armorReduction(stat, mobLvl(mode, x));
  const [s, h, k] = CURVE[key];
  const v = sat(stat, s, h, k);
  return key === "dodge" ? v / 100 : v / 200;
}

function solveScale(mode: "portal" | "camp", x: number, key: Key, target: number) {
  let lo = 0.001, hi = 400;
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    if (mit(mode, x, key, 0.5, mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

function propose(mode: "portal" | "camp", xs: number[], targets: number[], label: string) {
  console.log(`\n### ${label}`);
  for (const key of KEYS) {
    const cells: string[] = [];
    for (let i = 0; i < xs.length; i++) {
      const sc = solveScale(mode, xs[i], key, targets[i]);
      const s = src(mode, xs[i], key);
      const [blo, bhi] = itemStatRange(s, key);
      cells.push(`[${(blo * sc).toFixed(1)}, ${(bhi * sc).toFixed(1)}]`);
    }
    console.log(`  ${key.padEnd(5)} ${cells.join(", ")}`);
  }
}

propose("portal", [3, 8, 13, 18], [0.26, 0.31, 0.35, 0.38], "PORTAL по тирам (середина тира)");
propose("camp", [6, 18, 30, 42, 54, 66, 80], [0.12, 0.16, 0.19, 0.21, 0.23, 0.25, 0.26], "CAMPAIGN по ilvl");

// Проверка: что даёт текущий расклад по кампейну.
console.log("\n### CAMPAIGN сейчас (scale=1)");
for (const x of [6, 20, 40, 60, 80]) {
  console.log(`  ilvl ${String(x).padStart(2)} lvl ${mobLvl("camp", x)}  `
    + KEYS.map(k => `${k} ${(mit("camp", x, k, 0.5, 1) * 100).toFixed(1)}%`).join("  "));
}
console.log("\n### PORTAL сейчас (scale=1)");
for (const x of [3, 8, 13, 18]) {
  console.log(`  d=${String(x).padStart(2)} lvl ${mobLvl("portal", x)}  `
    + KEYS.map(k => `${k} ${(mit("portal", x, k, 0.5, 1) * 100).toFixed(1)}%`).join("  "));
}
