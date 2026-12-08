import type { BaseSlot, ClassId, Item, Rarity, StatKey, UniqueId } from "./types";

export const GEAR_VERSION = 2;

type Range = readonly [number, number];
type Source = Pick<Item, "base" | "ilvl" | "lootDepth">;
const FLAT = new Set<StatKey>(["dmg", "armor", "hp"]);
const BASE_STAT: Record<BaseSlot, StatKey> = {
  weapon: "dmg", helm: "hp", amulet: "critDmg", armor: "armor",
  gloves: "crit", boots: "armor", ring: "dmgPct",
};
const POOLS: Record<BaseSlot, readonly StatKey[]> = {
  weapon: ["dmg", "dmgPct", "crit", "critDmg", "as", "resist", "armorPen", "magicPen"],
  helm: ["hp", "armor", "hpPct", "resist", "regen", "xpPct", "armorPen", "magicPen"],
  amulet: ["critDmg", "dmgPct", "crit", "hp", "resist", "regen", "armorPen", "magicPen"],
  armor: ["armor", "hp", "hpPct", "resist", "regen", "armorPen", "magicPen"],
  gloves: ["crit", "as", "dmgPct", "hp", "armor", "resist", "armorPen", "magicPen"],
  boots: ["armor", "hp", "as", "hpPct", "goldPct", "resist", "armorPen", "magicPen"],
  ring: ["dmgPct", "critDmg", "crit", "hp", "luck", "goldPct", "resist", "armorPen", "magicPen"],
};
const PORTAL_RANGES: Record<StatKey, readonly [Range, Range, Range, Range]> = {
  dmg: [[80, 120], [120, 175], [175, 245], [245, 340]],
  armor: [[50, 75], [75, 110], [110, 160], [160, 220]],
  hp: [[200, 300], [300, 450], [450, 650], [650, 900]],
  dmgPct: [[4, 8], [7, 11], [10, 14], [13, 18]],
  hpPct: [[3, 6], [5, 8], [7, 11], [9, 14]],
  crit: [[4, 7], [5, 8], [6, 9], [7, 10]],
  critDmg: [[8, 14], [12, 18], [16, 23], [20, 28]],
  as: [[2, 5], [3, 6], [4, 8], [6, 10]],
  goldPct: [[3, 6], [5, 8], [7, 11], [9, 14]],
  xpPct: [[3, 6], [5, 8], [7, 11], [9, 14]],
  luck: [[1, 3], [2, 4], [3, 5], [4, 7]],
  regen: [[0.05, 0.1], [0.1, 0.16], [0.15, 0.22], [0.2, 0.3]],
  resist: [[2, 6], [4, 9], [6, 12], [8, 15]],
  armorPen: [[1, 3], [2, 4], [3, 6], [4, 8]],
  magicPen: [[1, 3], [2, 4], [3, 6], [4, 8]],
};
const CAMPAIGN_RANGES: Record<StatKey, readonly [Range, Range]> = {
  dmg: [[2, 5], [45, 75]], armor: [[1, 3], [30, 48]], hp: [[8, 15], [120, 190]],
  dmgPct: [[1, 2], [3, 6]], hpPct: [[1, 2], [2, 5]], crit: [[1, 2], [3, 6]],
  critDmg: [[2, 4], [6, 12]], as: [[1, 2], [2, 4]],
  goldPct: [[1, 2], [2, 5]], xpPct: [[1, 2], [2, 5]], luck: [[0.5, 1], [1, 2]],
  regen: [[0.02, 0.04], [0.04, 0.08]], resist: [[1, 2], [2, 4]],
  armorPen: [[0.5, 1], [1, 2]], magicPen: [[0.5, 1], [1, 2]],
};
const FLAT_BUDGET: Record<BaseSlot, { armor: number; hp: number }> = {
  weapon: { armor: 0, hp: 0 }, armor: { armor: 1, hp: 1 },
  helm: { armor: 0.65, hp: 0.6 }, boots: { armor: 0.5, hp: 0.45 },
  gloves: { armor: 0.35, hp: 0.3 }, amulet: { armor: 0, hp: 0.3 },
  ring: { armor: 0, hp: 0.25 },
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const finite = (v: unknown, fallback: number): number => typeof v === "number" && Number.isFinite(v) ? v : fallback;
const campaignLevel = (ilvl: number) => clamp(Math.floor(finite(ilvl, 1)), 1, 80);
const rarityOf = (rarity: number): Rarity => clamp(Math.floor(finite(rarity, 0)), 0, 5) as Rarity;
const affixCount = (rarity: number) => Math.min(4, rarityOf(rarity));
const validBase = (base: BaseSlot) => Object.prototype.hasOwnProperty.call(POOLS, base);
const precision = (key: StatKey) => FLAT.has(key) ? 1 : 100;

export function normalizeLootDepth(depth: number): number {
  return clamp(Math.floor(finite(depth, 1)), 1, 20);
}

export function lootTier(depth: number): 1 | 2 | 3 | 4 {
  return (1 + Math.floor((normalizeLootDepth(depth) - 1) / 5)) as 1 | 2 | 3 | 4;
}

export function portalItemLevel(depth: number): number {
  return 100 + (normalizeLootDepth(depth) - 1) * 5;
}

// Большой ilvl сам по себе не доказывает происхождение из Портала.
export function itemStatRange(item: Source, key: StatKey): Range {
  if (!validBase(item.base) || !POOLS[item.base].includes(key)) return [0, 0];
  let lo: number, hi: number;
  if (item.lootDepth !== undefined) {
    const depth = normalizeLootDepth(item.lootDepth);
    const [min, max] = PORTAL_RANGES[key][lootTier(depth) - 1];
    const step = (depth - 1) % 5 + 1;
    const span = step <= 2 ? 0.6 : step <= 4 ? 0.85 : 1;
    lo = min;
    hi = min + (max - min) * span;
  } else {
    const [start, end] = CAMPAIGN_RANGES[key];
    const t = (campaignLevel(item.ilvl) - 1) / 79;
    lo = start[0] + (end[0] - start[0]) * t;
    hi = start[1] + (end[1] - start[1]) * t;
  }
  const budget = key === "hp" || key === "armor" ? FLAT_BUDGET[item.base][key] : 1;
  return [lo * budget, hi * budget];
}

export function rollEquipmentStats(
  base: BaseSlot, rarity: Rarity, ilvl: number, _classId: ClassId, lootDepth?: number,
): Partial<Record<StatKey, number>> {
  const slot = validBase(base) ? base : "weapon";
  const source: Source = { base: slot, ilvl, lootDepth };
  const roll = (key: StatKey) => {
    const [lo, hi] = itemStatRange(source, key);
    const p = precision(key);
    // Округление внутрь диапазона не должно превышать дробный потолок источника.
    const low = Math.ceil(lo * p - 1e-8), high = Math.floor(hi * p + 1e-8);
    return clamp((low + Math.floor(Math.random() * (high - low + 1))) / p, lo, hi);
  };
  const stats: Partial<Record<StatKey, number>> = { [BASE_STAT[slot]]: roll(BASE_STAT[slot]) };
  const pool = POOLS[slot].filter(key => key !== BASE_STAT[slot]);
  for (let i = 0; i < affixCount(rarity); i++) {
    const [key] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    stats[key] = roll(key);
  }
  return stats;
}

export const UNIQUE_ITEMS: readonly {
  id: UniqueId; name: string; base: BaseSlot; description: string; minDepth?: number;
}[] = [
  {
    id: "venom_oath", name: "Клятва берсерка", base: "ring", minDepth: 1,
    description: "+25% к общему урону. Критические удары невозможны. Эффект не зависит от тира и не складывается с копиями.",
  },
  {
    id: "ember_clock", name: "Пепельные часы", base: "amulet", minDepth: 1,
    description: "Перезарядка навыков: −15 процентных пунктов плюс половина отображаемого шанса крита, всего не более 25. Скорость атаки −15%. Эффект не зависит от тира и не складывается с копиями.",
  },
  {
    id: "iron_covenant", name: "Железный завет", base: "armor", minDepth: 1,
    description: "35% брони превращается в пробивание брони И магии: 1 процентный пункт за 15 превращённой брони, не более 20 п.п. каждого пробивания. Оставшаяся броня защищает. Эффект не зависит от тира и не складывается с копиями.",
  },
];

export function uniqueDefinition(item: Item) {
  return item.isTool ? undefined : UNIQUE_ITEMS.find(def => def.id === item.uniqueId && def.base === item.base);
}

// Проверка не перебрасывает свойства: отсутствующая база получает минимум, новые аффиксы не создаются.
export function normalizeEquipment(item: Item): Item {
  const base = validBase(item.base) ? item.base : "weapon";
  const rarity = rarityOf(item.rarity);
  const lootDepth = item.lootDepth === undefined ? undefined : normalizeLootDepth(item.lootDepth);
  const ilvl = lootDepth === undefined ? campaignLevel(item.ilvl) : portalItemLevel(lootDepth);
  const source: Source = { base, ilvl, lootDepth };
  const raw = item.stats && typeof item.stats === "object" ? item.stats : {};
  const stats: Partial<Record<StatKey, number>> = {};
  const signature = BASE_STAT[base];
  const bounded = (key: StatKey, value: number) => {
    const [lo, hi] = itemStatRange(source, key);
    return clamp(Math.round(clamp(value, lo, hi) * precision(key)) / precision(key), lo, hi);
  };
  stats[signature] = bounded(signature, finite(raw[signature], 0));
  let remaining = affixCount(rarity);
  for (const key of POOLS[base]) {
    if (key === signature || remaining === 0) continue;
    const value = raw[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    stats[key] = bounded(key, value);
    remaining--;
  }
  const next: Item = { ...item, base, rarity, ilvl, stats, gearVersion: GEAR_VERSION };
  if (lootDepth !== undefined) { next.lootDepth = lootDepth; next.abyss = true; }
  else delete next.lootDepth;
  if (!uniqueDefinition(next)) delete next.uniqueId;
  const sameStats = Object.keys(raw).length === Object.keys(stats).length
    && Object.entries(stats).every(([key, value]) => raw[key as StatKey] === value);
  const sameFields = Object.keys(next).length === Object.keys(item).length
    && Object.entries(next).every(([key, value]) => key === "stats" || item[key as keyof Item] === value);
  return sameStats && sameFields ? item : next;
}

// Исторические интервалы не должны меняться вместе с текущими настройками баланса.
const LEGACY_BASE: Partial<Record<StatKey, Range>> = {
  dmg: [2, 0.85], dmgPct: [3, 0.12], hp: [9, 2.1], hpPct: [2, 0], armor: [1.5, 0.45],
  crit: [7, 0.06], critDmg: [12, 0.05], as: [3, 0], goldPct: [4, 0], xpPct: [4, 0],
  luck: [2.5, 0], regen: [0.35, 0],
};
const LEGACY_CAP: Partial<Record<StatKey, number>> = {
  dmgPct: 30, hpPct: 24, crit: 20, critDmg: 65, as: 16,
  goldPct: 32, xpPct: 32, luck: 16, regen: 0.4,
};
function legacyQuality(item: Item, key: StatKey, value: number): number {
  // При неизвестном старом диапазоне середина честнее, чем превращение всего рюкзака в идеальные роллы.
  if (item.abyss || item.rarity === 5 || !LEGACY_BASE[key]) return 0.5;
  const level = clamp(Math.floor(finite(item.ilvl, 1)), 0, 400);
  const rarity = rarityOf(item.rarity);
  const [base, perLevel] = LEGACY_BASE[key]!;
  const mult = [1, 1.35, 1.8, 2.4, 3.2, 4.4][rarity];
  let center = (base + perLevel * level) * (item.set ? 3.4 : mult);
  if (item.set) {
    if (key === "crit" && item.base === "weapon") center = (base + perLevel * level) * 1.5;
  } else if (["crit", "dmgPct", "goldPct", "xpPct", "luck", "as", "regen"].includes(key)) {
    center *= 0.55 + 0.45 * level / (level + 60);
    if (key === "crit") center *= (1 + (mult - 1) * 0.3) / mult;
    else if (rarity <= 1) center *= 1.5;
  }
  // Класс не сохранялся в предмете, поэтому учитываем общий интервал обоих классов.
  let lo = center * 0.85 * (key === "dmg" && item.base === "weapon" ? 0.9 : 1);
  let hi = center * 1.15 * (key === "dmg" && item.base === "weapon" ? 1.25 : 1);
  const oldCap = LEGACY_CAP[key];
  if (oldCap !== undefined) {
    const cap = Math.round(oldCap * [0.6, 0.75, 1, 1.2, 1.45, 1.7][rarity]
      * (0.5 + 0.5 * Math.min(1, level / 160)) * 10) / 10;
    lo = Math.min(lo, cap);
    hi = Math.min(hi, cap);
  }
  const tolerance = key === "dmg" || key === "hp" ? 0.5 : 0.05;
  // Старый потолок стирал качество ролла: восстановить его как максимальное нельзя.
  if (hi - lo < 1e-8 || value > hi + tolerance + 1e-8) return 0.5;
  return clamp((value - lo) / (hi - lo), 0, 1);
}

export function migrateEquipment(item: Item): Item {
  if (item.gearVersion === GEAR_VERSION) return normalizeEquipment(item);
  // Старый ilvl смешивал зону, волну и уровень героя: глубину по нему не восстановить.
  const lootDepth = item.lootDepth !== undefined ? normalizeLootDepth(item.lootDepth)
    : item.abyss || item.rarity === 5 ? 1 : undefined;
  const source = { ...item, lootDepth };
  const stats: Partial<Record<StatKey, number>> = {};
  for (const [rawKey, value] of Object.entries(item.stats ?? {})) {
    const key = rawKey as StatKey;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    const [lo, hi] = itemStatRange(source, key);
    if (hi <= 0) continue;
    const p = precision(key);
    stats[key] = Math.round((lo + (hi - lo) * legacyQuality(item, key, value)) * p) / p;
  }
  return normalizeEquipment({ ...source, stats, gearVersion: GEAR_VERSION });
}
