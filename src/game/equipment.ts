import type { BaseSlot, ClassId, Item, Rarity, StatKey, UniqueId } from "./types";

// gear v4: три архетипа защиты сведены к равной силе. В v3 уклонение давало
// 41–55% снижения урона с сета, броня 29–48%, блок 10–17% (замер
// tools/defprobe.ts) — то есть два архетипа из трёх были мусорным лутом, а любая
// смена архетипа превращалась либо в бесплатную силу, либо в поломку вещи.
// Теперь диапазон каждого архетипа решается из одного целевого снижения, а
// различие остаётся в форме кривой: уклонение дешёвое и упирается в потолок
// раньше, блок растёт дальше, броня масштабируется уровнем врага.
export const GEAR_VERSION = 4;

type Range = readonly [number, number];
type Source = Pick<Item, "base" | "ilvl" | "lootDepth"> & Partial<Pick<Item, "stats">>;
const FLAT = new Set<StatKey>(["dmg", "armor", "hp", "dodge", "block", "defFlat"]);
// Сигнатурный стат не-броневых слотов (как в PoE 2: вещь всегда «про что-то»).
const BASE_STAT: Record<BaseSlot, StatKey> = {
  weapon: "dmg", helm: "hp", amulet: "critDmg", armor: "armor",
  gloves: "crit", boots: "armor", ring: "dmgPct",
};
// Броневые слоты: база — архетип защиты (броня|уклон|блок), как тяжёлая/
// лёгкая/щитовая броня в PoE 2. «defFlat» и «defPct» умножают вклад своего
// предмета; атакующих статов на броне нет — пробивание осталось на оружии и
// украшениях, скорость атаки — на оружии/перчатках.
const ARMOUR_BASES = new Set<BaseSlot>(["helm", "armor", "boots"]);
type DefKey = "armor" | "dodge" | "block";
export type { DefKey };
const DEF_KEYS: DefKey[] = ["armor", "dodge", "block"];
const ARCH_WEIGHTS: Record<"helm" | "armor" | "boots", Record<DefKey, number>> = {
  armor: { armor: 5, dodge: 3, block: 2 },
  helm: { armor: 4, dodge: 3, block: 3 },
  boots: { armor: 2, dodge: 5, block: 3 },
};
// Пулы v4 — что может выкатиться на НОВОМ предмете.
const POOLS: Record<BaseSlot, readonly StatKey[]> = {
  weapon: ["dmg", "dmgPct", "crit", "critDmg", "as", "armorPen", "magicPen"],
  helm: ["hp", "hpPct", "resist", "regen", "xpPct", "defFlat", "defPct"],
  amulet: ["critDmg", "dmgPct", "crit", "hp", "resist", "regen", "armorPen", "magicPen"],
  armor: ["hp", "hpPct", "resist", "regen", "defFlat", "defPct"],
  gloves: ["crit", "as", "dmgPct", "hp", "hpPct", "resist", "regen"],
  boots: ["hp", "hpPct", "resist", "regen", "goldPct", "defFlat", "defPct"],
  ring: ["dmgPct", "critDmg", "crit", "hp", "luck", "goldPct", "resist", "armorPen", "magicPen"],
};
// Пулы gear v2: старые сейвы не урезаем — ключи v2 остаются валидными для
// проверки диапазонов, просто новые предметы их больше не катают.
const LEGACY_POOLS: Record<BaseSlot, readonly StatKey[]> = {
  weapon: ["dmg", "dmgPct", "crit", "critDmg", "as", "resist", "armorPen", "magicPen"],
  helm: ["hp", "armor", "hpPct", "resist", "regen", "xpPct", "armorPen", "magicPen"],
  amulet: ["critDmg", "dmgPct", "crit", "hp", "resist", "regen", "armorPen", "magicPen"],
  armor: ["armor", "hp", "hpPct", "resist", "regen", "armorPen", "magicPen"],
  gloves: ["crit", "as", "dmgPct", "hp", "armor", "resist", "armorPen", "magicPen"],
  boots: ["armor", "hp", "as", "hpPct", "goldPct", "resist", "armorPen", "magicPen"],
  ring: ["dmgPct", "critDmg", "crit", "hp", "luck", "goldPct", "resist", "armorPen", "magicPen"],
};
const RANGE_POOLS = Object.fromEntries((Object.keys(POOLS) as BaseSlot[]).map(b => [
  b, [...new Set<StatKey>([
    ...POOLS[b], ...LEGACY_POOLS[b], BASE_STAT[b],
    ...(ARMOUR_BASES.has(b) ? DEF_KEYS : []),
  ])],
])) as unknown as Record<BaseSlot, readonly StatKey[]>;
const PORTAL_RANGES: Record<StatKey, readonly [Range, Range, Range, Range]> = {
  dmg: [[80, 120], [120, 175], [175, 245], [245, 340]],
  armor: [[45, 65], [66, 92], [89, 124], [116, 153]],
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
  // Числа уклонения и блока различаются на полпроцента: сила выровнена кривыми
  // насыщения (см. SATURATION), а блок добавлен лишь там, где его кривая чуть
  // отставала от цели (замер tools/defprobe.ts: 24–37% против 26–40% у брони).
  dodge: [[4, 6], [5, 7], [6, 8], [7, 9]],
  block: [[5, 7], [6, 8], [6, 9], [8, 10]],
  defPct: [[18, 28], [26, 38], [34, 48], [42, 60]],
  // defFlat вычисляется из диапазона базы архетипа, своя строка — только для типа.
  defFlat: [[0, 0], [0, 0], [0, 0], [0, 0]],
};
const CAMPAIGN_RANGES: Record<StatKey, readonly [Range, Range]> = {
  dmg: [[2, 5], [45, 75]], armor: [[1, 3], [36, 58]], hp: [[8, 15], [120, 190]],
  dmgPct: [[1, 2], [3, 6]], hpPct: [[1, 2], [2, 5]], crit: [[1, 2], [3, 6]],
  critDmg: [[2, 4], [6, 12]], as: [[1, 2], [2, 4]],
  goldPct: [[1, 2], [2, 5]], xpPct: [[1, 2], [2, 5]], luck: [[0.5, 1], [1, 2]],
  regen: [[0.02, 0.04], [0.04, 0.08]], resist: [[1, 2], [2, 4]],
  armorPen: [[0.5, 1], [1, 2]], magicPen: [[0.5, 1], [1, 2]],
  dodge: [[1, 2], [3, 6]], block: [[1, 3], [5, 7]],
  defPct: [[6, 12], [25, 45]], defFlat: [[0, 0], [0, 0]],
};
// Таблицы gear v3 — только чтобы пересчитать старые вещи по проценту ролла.
const V3_PORTAL: Partial<Record<StatKey, readonly [Range, Range, Range, Range]>> = {
  armor: [[50, 75], [75, 110], [110, 160], [160, 220]],
  dodge: [[4, 6], [6, 8], [8, 11], [10, 14]],
  block: [[2, 3], [3, 4], [4, 6], [5, 7]],
  defPct: [[18, 28], [26, 38], [34, 48], [42, 60]],
};
const V3_CAMPAIGN: Partial<Record<StatKey, readonly [Range, Range]>> = {
  armor: [[1, 3], [30, 48]], dodge: [[2, 4], [8, 12]], block: [[1, 2], [4, 6]],
  defPct: [[6, 12], [25, 45]],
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
// Шаг записи стата. Уклонение и блок — проценты, чей ряд на глубине 1.2–2 пункта:
// целым шагом он сжимался в 2–3 ступени против 11–24 у брони (замер живого сейва —
// все «уклонение 7»), лут не различался, а переливка архетипа роняла квантиль ролла
// на 5.6 п.п. в среднем и до 44.9 п.п. на худшем. Десятая доля выравнивает ряды:
// 13–21 ступень и потеря 2.3 / 8.3 п.п. (tools/grainprobe.ts).
export const statPrecision = (key: StatKey) => key === "dodge" || key === "block" ? 10 : FLAT.has(key) ? 1 : 100;

/** Ключ защиты броневому предмету (armor|dodge|block); для прочих слотов — null. */
export function itemDefenseKey(item: Pick<Item, "base"> & { stats?: Partial<Record<StatKey, number>> }): StatKey | null {
  if (!ARMOUR_BASES.has(item.base)) return null;
  const raw = item.stats ?? {};
  return DEF_KEYS.find(k => typeof raw[k] === "number" && raw[k]! > 0) ?? "armor";
}

function rollArchetype(slot: "helm" | "armor" | "boots"): StatKey {
  const w = ARCH_WEIGHTS[slot];
  let r = Math.random() * (w.armor + w.dodge + w.block);
  for (const k of DEF_KEYS) {
    r -= w[k];
    if (r < 0) return k;
  }
  return "armor";
}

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
  if (!validBase(item.base) || !RANGE_POOLS[item.base].includes(key)) return [0, 0];
  if (key === "defFlat") {
    // Плоская защита привязана к архетипу: у брон — 60% базы (числа крупные),
    // у уклонения/блока — тот же ранг процентных пунктов, что и сама база.
    const defKey = itemDefenseKey(item) ?? "armor";
    const [lo, hi] = itemStatRange(item, defKey);
    const m = defKey === "armor" ? 0.5 : 1;
    return [lo * m, hi * m];
  }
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

/** Тот же расчёт, но по таблицам gear v3 — нужен только для пересчёта старых вещей. */
function v3Range(item: Source, key: StatKey): Range {
  if (!validBase(item.base)) return [0, 0];
  if (key === "defFlat") {
    const defKey = itemDefenseKey(item) ?? "armor";
    const [lo, hi] = v3Range(item, defKey);
    const m = defKey === "armor" ? 0.5 : 1;
    return [lo * m, hi * m];
  }
  const portal = item.lootDepth !== undefined ? V3_PORTAL[key] : undefined;
  const camp = V3_CAMPAIGN[key];
  if (!portal && !camp) return [0, 0];
  let lo: number, hi: number;
  if (portal) {
    const depth = normalizeLootDepth(item.lootDepth!);
    const [min, max] = portal[lootTier(depth) - 1];
    const span = (depth - 1) % 5 + 1 <= 2 ? 0.6 : (depth - 1) % 5 + 1 <= 4 ? 0.85 : 1;
    lo = min;
    hi = min + (max - min) * span;
  } else {
    const [start, end] = camp!;
    const t = (campaignLevel(item.ilvl) - 1) / 79;
    lo = start[0] + (end[0] - start[0]) * t;
    hi = start[1] + (end[1] - start[1]) * t;
  }
  const budget = key === "armor" ? FLAT_BUDGET[item.base].armor : 1;
  return [lo * budget, hi * budget];
}

const DEF_SCALE_KEYS: StatKey[] = ["armor", "dodge", "block", "defFlat"];

/**
 * Вещи gear v3 переезжают в v4 по проценту ролла: предмет, где база была на
 * вершине своего диапазона, остаётся на вершине нового. Без этого кламп
 * normalizeEquipment молча срезал бы всю защиту в сейвах (уклонение −40%,
 * броня на глубоких тирах −30%).
 */
function rescaleDefenceV3(item: Item): Item {
  if (!ARMOUR_BASES.has(item.base) || !item.stats) return item;
  const stats = { ...item.stats };
  for (const key of DEF_SCALE_KEYS) {
    const value = stats[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    const [oldLo, oldHi] = v3Range(item, key);
    const [lo, hi] = itemStatRange(item, key);
    if (oldHi <= oldLo || hi <= lo) continue;
    const q = clamp((value - oldLo) / (oldHi - oldLo), 0, 1);
    const p = statPrecision(key);
    stats[key] = Math.round((lo + (hi - lo) * q) * p) / p;
  }
  return { ...item, stats };
}

/**
 * Смена архетипа защиты: база и плоская защита пересчитываются по проценту
 * своего ролла, остальные аффиксы, ilvl и точка не двигаются — вещь сохраняет
 * своё место в диапазоне: вершина остаётся вершиной, середина — серединой.
 * На уровне сета своп не ноль, и это правда, а не баг переливки: кривые у
 * архетипов разные — броня режет только физику и слабеет к высокому уровню твари,
 * уклон и блок работают против любого урона, но упираются в насыщение. Замер
 * tools/swappreview.ts: одна вещь двигает снижение сетом в среднем на 3.5 п.п.,
 * максимум на 11 п.п. (броня на глубине 20). Детерминирован: Math.random не
 * вызывается.
 */
export function swapArchetype(item: Item, to: DefKey): Item {
  const from = itemDefenseKey(item) as DefKey | null;
  if (!from || from === to) return item;
  // Ильвл портальной вещи выводится из глубины (см. normalizeEquipment), поэтому
  // берега считаем по нормализованной копии: legacy-предмет с устаревшим ilvl
  // иначе перелился бы в один диапазон, а нормализация его потом порезала бы по
  // другому. Для свежего дропа копия — это тот же объект.
  const cur = normalizeEquipment(item);
  const src = { base: cur.base, ilvl: cur.ilvl, lootDepth: cur.lootDepth };
  // Диапазоны читаются из архетипа предмета, поэтому для каждого берега свой
  // источник: stats с целевым ключом иначе itemStatRange("defFlat") врёт.
  const oldRange = (key: StatKey) => itemStatRange({ ...src, stats: { [from]: 1 } }, key);
  const newRange = (key: StatKey) => itemStatRange({ ...src, stats: { [to]: 1 } }, key);
  const stats: Partial<Record<StatKey, number>> = { ...cur.stats };
  delete stats[from];
  // Берега — это ДВА РАЗНЫХ ключа: значение переезжает из ряда `from` в ряд `to`.
  // Один и тот же key здесь дал бы то же самое число, а normalizeEquipment
  // молча прижал бы его к потолку/полу чужого ряда (замер: armor→dodge всегда
  // максимум, dodge→armor всегда минимум — то есть раздача идеальных роллов).
  const remap = (oldKey: StatKey, newKey: StatKey, value: number) => {
    const [oldLo, oldHi] = oldRange(oldKey);
    const [lo, hi] = newRange(newKey);
    const p = statPrecision(newKey);
    if (oldHi <= oldLo || hi <= lo) return Math.round(clamp(value, lo, hi) * p) / p;
    const q = clamp((value - oldLo) / (oldHi - oldLo), 0, 1);
    return Math.round((lo + (hi - lo) * q) * p) / p;
  };
  const raw = cur.stats?.[from];
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    stats[to] = remap(from, to, raw);
  } else {
    // Долеченная база без значения (старый сейв): середина нового ряда —
    // идеальные роллы раздавать нельзя.
    const [lo, hi] = newRange(to);
    const p = statPrecision(to);
    stats[to] = Math.round(((lo + hi) / 2) * p) / p;
  }
  // Ряд плоской защиты привязан к архетипу (у брони он вдвое короче), поэтому
  // она едет туда же со своим процентом, а не переносится числом.
  const flat = cur.stats?.defFlat;
  if (typeof flat === "number" && Number.isFinite(flat) && flat > 0) stats.defFlat = remap("defFlat", "defFlat", flat);
  return normalizeEquipment({ ...cur, stats, swaps: (item.swaps ?? 0) + 1 });
}

export function rollEquipmentStats(
  base: BaseSlot, rarity: Rarity, ilvl: number, _classId: ClassId, lootDepth?: number,
): Partial<Record<StatKey, number>> {
  const slot = validBase(base) ? base : "weapon";
  const signature = ARMOUR_BASES.has(slot) ? rollArchetype(slot as "helm" | "armor" | "boots") : BASE_STAT[slot];
  const source: Source = { base: slot, ilvl, lootDepth, stats: { [signature]: 1 } };
  const roll = (key: StatKey) => {
    const [lo, hi] = itemStatRange(source, key);
    const p = statPrecision(key);
    // Округление внутрь диапазона не должно превышать дробный потолок источника.
    const low = Math.ceil(lo * p - 1e-8), high = Math.floor(hi * p + 1e-8);
    return clamp((low + Math.floor(Math.random() * (high - low + 1))) / p, lo, hi);
  };
  const stats: Partial<Record<StatKey, number>> = { [signature]: roll(signature) };
  const pool = POOLS[slot].filter(key => key !== signature);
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
  const raw = item.stats && typeof item.stats === "object" ? item.stats : {};
  const stats: Partial<Record<StatKey, number>> = {};
  // Броневой слот берёт архетип из уже катящейся базы; у предмета без защиты
  // база — броня (так же migrateEquipment долечивает шлемы из v2).
  const signature = ARMOUR_BASES.has(base)
    ? DEF_KEYS.find(k => typeof raw[k] === "number" && (raw[k] as number) > 0) ?? "armor"
    : BASE_STAT[base];
  const source: Source = { base, ilvl, lootDepth, stats: raw };
  const bounded = (key: StatKey, value: number) => {
    const [lo, hi] = itemStatRange(source, key);
    return clamp(Math.round(clamp(value, lo, hi) * statPrecision(key)) / statPrecision(key), lo, hi);
  };
  stats[signature] = bounded(signature, finite(raw[signature], 0));
  let remaining = affixCount(rarity);
  for (const key of RANGE_POOLS[base]) {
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
  if (item.gearVersion === 3) return normalizeEquipment(rescaleDefenceV3(item));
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
    const p = statPrecision(key);
    stats[key] = Math.round((lo + (hi - lo) * legacyQuality(item, key, value)) * p) / p;
  }
  return normalizeEquipment({ ...source, stats, gearVersion: GEAR_VERSION });
}
