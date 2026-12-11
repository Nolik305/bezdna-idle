import type { Rarity, StatKey } from "./types";

/**
 * Серверный конфиг баланса. Качается с /api/balance при старте и хранится здесь.
 * Если конфиг не загружен (нет сети/не запустился) — используются встроенные дефолты,
 * поэтому игра не ломается. Позволяет менять баланс без пересборки фронтенда.
 */

export interface StatBaseOverride { base: number; perIlvl: number; }

export interface BalanceConfig {
  rarityWeights: number[];     // 6 элементов: обычный..бездна (0..5)
  rarityLuckScale: number[];   // 6 элементов: множитель удачи на 100 очков (см. rarityWeight)
  rarityMult: number[];        // 6 элементов: множители редкости 0..5
  statRollMin: number;
  statRollMax: number;
  statBase: Partial<Record<StatKey, StatBaseOverride>>;
  dropBaseChance: number;      // шанс дропа с обычного врага
  bossDropChance: number;      // шанс дропа с босса (0..1)
  bossExtraChance: number;     // шанс второго дропа с босса (0..1)
  potionChance: number;        // шанс зелья с врага
  ilvlZoneMult: number;        // ilvl = zone*mult + wave*? + bossBonus
  ilvlWaveAdd: number;
  ilvlBossBonus: number;
  // Враги: HP = (hpBase + zone*hpPerZone) * hpPow^min(wave,10) * hpZoneStep^zone * (boss ? bossHpMult : 1)
  // Волновой рост в экспоненте живёт только в первых десяти волнах: дальше зона —
  // ферма с линейным потолком глубины. Реальный шаг сложности делает zona-step.
  enemyHpBase: number;
  enemyHpPerZone: number;
  enemyHpPow: number;
  enemyHpZoneStep: number;
  enemyDmgBase: number;
  enemyDmgPerZone: number;
  enemyDmgPow: number;
  enemyDmgZoneStep: number;
  bossHpMult: number;
  bossDmgMult: number;
}

export interface DropPoolEntry {
  source: string;     // "global" | "zone:N" | "enemy:KEY" | "boss:KEY"
  contentId: string;  // id сета (встроенный или кастомный) или id кастомного предмета
  chance: number;     // 0..100, свой % у каждого
  ilvlDelta: number;  // сдвиг ilvl относительно автоматического (может быть отрицательным)
}

export const DEFAULT_BALANCE: BalanceConfig = {
  /* Редкость — событие, а не фон. Было [46,27,15,8,4] с аддитивной удачей: при
     3 100 боссов в сутки (каждый с гарантированным дропом) и 26 удачи из Атласа
     легенда шла с ~5% каждого дропа, то есть сотнями в день, — «золото падает
     как снег». Теперь легендарка и Бездна в принципе не выпадают из обычного
     кольца фермы (потолок задаёт источник, см. RARITY_SOURCE_CAP), а смесь
     верхних ступеней пересобрана: эпик 3%, легенда 1.3%, Бездна 0.1%.
     Соотношение эпик/легенда важно для окна с полом 3 (Портал, крафт, платный
     ларец): там шкала обрезана снизу, и 1.3/3 даёт ~30% легендарки — как до
     правки, иначе умеренный набор из Портала не вытягивает родной тир. В окне
     с полом 2 (обычный дроп Портала) та же смесь даёт ~8% легендарки вместо
     прежних 15%, а из кольца фермы легенда не падает вовсе. */
  rarityWeights: [56, 26, 12, 3, 1.3, 0.1],
  rarityLuckScale: [-0.3, 0, 0.35, 0.7, 1, 1.2],
  rarityMult: [1, 1.35, 1.8, 2.4, 3.2, 4.4],
  statRollMin: 0.85,
  statRollMax: 1.15,
  statBase: {},
  // Было 34%: при ~38 000 убийств в сутки это 12–14 тысяч вещей в день, а в
  // рюкзаке 40 ячеек. Замер 05.12: инвентарь стоит 40/40 с первых суток, к
  // третьей поднято 157 272 предмета — пропорции редкости на таком потоке не
  // читаются, игрок видит только конвейер автопродажи. Ниже 15% опускать нельзя
  // (проверено на 7%): вместе с мусором исчезают гнёзда под руны — экипированный
  // набор имел 0 гнёзд при 5 580 сваренных рун, и запись Летописи «вставь 6 рун»
  // вставала намертво. 15% = ~5.7 тысячи вещей в сутки, босс остаётся
  // гарантированным дропом, то есть редкость по-прежнему событие.
  dropBaseChance: 0.15,
  bossDropChance: 1,
  bossExtraChance: 0.5,
  // Зелье примерно с каждой двадцатой твари. Раньше — с каждой седьмой (0.14):
  // ферма даёт ~31 000 убийств в сутки, то есть 4 300 зелий в приток при
  // потреблении ~1 100, и пояс на 40 ячеек никогда не пустел — цена боя в кольце
  // оплачивалась из бесконечного крана (замер: 33 098 выпитых за месяц, 0 смертей,
  // пояс 40/40 все 30 суток). С 0.07 расход вырос (пробитие брони поднял спрос до
  // ~880 зелий в сутки, замер: 26 325 выпитых за месяц), но приток всё равно был
  // вдвое больше, а пояс стоял 40/40 на каждом из пяти сидов.
  // 0.035 пояс уже разгружал (min 0/40), но на сиде с худшим регеном обрезал
  // снабжение полностью: 11 974 смертей за месяц при пустом поясе. 0.05 — середина:
  // ~1 585 зелий в сутки притока против ~880 расхода у среднего билда, то есть пояс
  // становится бюджетом для того, кто лезет глубоко, и остаётся подушкой для того,
  // кто стоит на своём уровне. Настоящая же цена кольца — отлёжка (RESPAWN_PENALTY_CAP):
  // снабжение зельями на суточную стойку почти не влияет, её держит реген 2%/с.
  potionChance: 0.05,
  ilvlZoneMult: 12,
  // Лут постепенно догоняет рост мобов внутри зоны, иначе все обычные вещи
  // одной зоны имеют одинаковый ilvl независимо от достигнутой волны.
  ilvlWaveAdd: 0.5,
  ilvlBossBonus: 4,
  // Сглаженная кривая врагов: рост по волне живёт только в первых десяти волнах
  // (дальше зона — ферма), а между зонами шаг делает zona-step.
  // Шаг подобран от силы героя, а не «на глаз»: между первой и последней зоной
  // хп мобов растёт в ~70 раз (1.45^z), потому что ровно во столько же за месяц
  // вырастает дпс — Алтарь, заточка, руны и престиж теперь копятся неделями, а не
  // выгорают за вечер. Прежние 1.75^z давали стену: 24к хп против 320 дпс =
  // 74 секунды на слизня и 5600 смертей в сутки. 1.30^z, наоборот, позволяли
  // с первого уровня пробежать кампанию за четыре минуты и спамить престиж.
  // Замер 11.12: к третьим суткам у героя ~114 дпс, а у моба третьей зоны (13-го
  // уровня, куда возвращается и 25-й уровень) 76 хп — тварь уходила за полсекунды
  // и бой не читался как бой. Удвоены обе базы, поэтому кривая сдвинута в ×2 целиком
  // и ровно: шаг между зонами (1.45^z) и волновая кривая не тронуты, откат — вернуть
  // 22 и 6. Урон мобов поднимался следом, см. ниже: цена удвоенного времени на
  // килл — больше полученного урона за бой, и именно этот риск замерялся
  // симулятором, а не на глаз.
  enemyHpBase: 44,
  enemyHpPerZone: 12,
  enemyHpPow: 1.06,
  enemyHpZoneStep: 1.45,
  // Урон мобов растёт заметно медленнее здоровья: HP определяет, сколько времени
  // уходит на килл, а урон — выживаешь ли ты вообще. Шаг 1.22 на восьмой зоне
  // давал 158 урона с удара при ~3.5к хп героя, и фронтир превращался в смерть
  // каждые 35 секунд (замер: 2500 смертей в сутки). 1.15 оставляет зону стеной по
  // времени на убийство, но не по щелчку.
  // Замер 11.12 (7 суток): после удвоенного хп мобы бьют слабо, но поднимать урон
  // прямо нельзя — удвоенное хп уже удвоило время в бою, а с ним и весь полученный
  // урон. Перебор множителя, смертей за неделю: ×1 — 15, ×1.15 — 53, ×1.25 — ~370,
  // ×1.35 — 500-670, ×1.5 — 725, ×2 — 2897 (414 в сутки, это и есть возврат к
  // «смерти каждые полминуты»). Взято ×1.25: 53 смерти в сутки, одна примерно
  // каждые 27 минут, фронтир остаётся проходимым — уровень 39-41 против 42, зелья
  // не кончаются. Откат — вернуть 4 и 1.8. Прогон не воспроизводится точь-в-точь
  // (тот же сид давал то 41 уровень, то 39), поэтому выбор сделан по смертям: они
  // одинаковы во всех прогонах, в отличие от итогового дпс и уровня.
  enemyDmgBase: 5,
  enemyDmgPerZone: 2.25,
  enemyDmgPow: 1.04,
  enemyDmgZoneStep: 1.15,
  bossHpMult: 2.8,
  bossDmgMult: 1.35,
};

// Дефолтная база статов (дублирует прежние формулы).
const DEFAULT_STAT_BASE: Record<StatKey, { base: number; perIlvl: number }> = {
  dmg: { base: 2, perIlvl: 0.85 },
  dmgPct: { base: 3, perIlvl: 0.12 },
  hp: { base: 9, perIlvl: 2.1 },
  hpPct: { base: 2, perIlvl: 0 },
  armor: { base: 1.5, perIlvl: 0.45 },
  resist: { base: 2, perIlvl: 0 },
  armorPen: { base: 1, perIlvl: 0 },
  magicPen: { base: 1, perIlvl: 0 },
  // Крит растёт с ilvl только как база оружия (оружейный аффикс), на остальных
  // слотах то же число читается как «% увеличено» — поэтому шаг небольшой:
  // на пушке первого акта ≈ 10%, в глубине Бездны ≈ 15%.
  crit: { base: 7, perIlvl: 0.06 },
  critDmg: { base: 12, perIlvl: 0.05 },
  as: { base: 3, perIlvl: 0 },
  goldPct: { base: 4, perIlvl: 0 },
  xpPct: { base: 4, perIlvl: 0 },
  luck: { base: 2.5, perIlvl: 0 },
  regen: { base: 0.35, perIlvl: 0 },
  // gear v3: защита броневых слотов. defFlat читается из базы архетипа, здесь
  // просто зеркалит броню, чтобы statValue не падал на новых ключах.
  dodge: { base: 2, perIlvl: 0.08 },
  block: { base: 1, perIlvl: 0.05 },
  defFlat: { base: 1.5, perIlvl: 0.45 },
  defPct: { base: 6, perIlvl: 0.2 },
};

let balance: BalanceConfig = { ...DEFAULT_BALANCE, statBase: {} };
let dropPools: DropPoolEntry[] = [];
let loaded = false;

export function balanceLoaded(): boolean {
  return loaded;
}

/** Нормализует и загружает конфиг с сервера. */
export function loadBalanceConfig(raw: unknown): void {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const b = r.balance as Record<string, unknown> | undefined;
  const pools = r.dropPools as unknown[] | undefined;

  const numArr = (v: unknown, len: number, def: number[]): number[] =>
    Array.isArray(v) && v.length === len && v.every(x => Number.isFinite(x))
      ? v.map(x => Number(x)) : def;
  const num = (v: unknown, def: number): number =>
    Number.isFinite(v) ? Number(v) : def;

  balance = {
    // Обе шкалы по 6 элементов: редкость 0..5, где Бездна — шестая ступень, и
    // rarityWeight() индексирует их одним и тем же номером. Потолок «5» отбрасывал
    // сохранённый массив целиком и молча подставлял дефолт, поэтому правка весов в
    // админке сохранялась с «Сохранено ✓» и на дроп не влияла вовсе.
    rarityWeights: numArr(b?.rarityWeights, 6, DEFAULT_BALANCE.rarityWeights),
    rarityLuckScale: numArr(b?.rarityLuckScale, 6, DEFAULT_BALANCE.rarityLuckScale),
    rarityMult: numArr(b?.rarityMult, 6, DEFAULT_BALANCE.rarityMult),
    statRollMin: num(b?.statRollMin, DEFAULT_BALANCE.statRollMin),
    statRollMax: num(b?.statRollMax, DEFAULT_BALANCE.statRollMax),
    statBase: {},
    dropBaseChance: num(b?.dropBaseChance, DEFAULT_BALANCE.dropBaseChance),
    bossDropChance: num(b?.bossDropChance, DEFAULT_BALANCE.bossDropChance),
    bossExtraChance: num(b?.bossExtraChance, DEFAULT_BALANCE.bossExtraChance),
    potionChance: num(b?.potionChance, DEFAULT_BALANCE.potionChance),
    ilvlZoneMult: num(b?.ilvlZoneMult, DEFAULT_BALANCE.ilvlZoneMult),
    ilvlWaveAdd: num(b?.ilvlWaveAdd, DEFAULT_BALANCE.ilvlWaveAdd),
    ilvlBossBonus: num(b?.ilvlBossBonus, DEFAULT_BALANCE.ilvlBossBonus),
    enemyHpBase: num(b?.enemyHpBase, DEFAULT_BALANCE.enemyHpBase),
    enemyHpPerZone: num(b?.enemyHpPerZone, DEFAULT_BALANCE.enemyHpPerZone),
    enemyHpPow: num(b?.enemyHpPow, DEFAULT_BALANCE.enemyHpPow),
    enemyHpZoneStep: num(b?.enemyHpZoneStep, DEFAULT_BALANCE.enemyHpZoneStep),
    enemyDmgBase: num(b?.enemyDmgBase, DEFAULT_BALANCE.enemyDmgBase),
    enemyDmgPerZone: num(b?.enemyDmgPerZone, DEFAULT_BALANCE.enemyDmgPerZone),
    enemyDmgPow: num(b?.enemyDmgPow, DEFAULT_BALANCE.enemyDmgPow),
    enemyDmgZoneStep: num(b?.enemyDmgZoneStep, DEFAULT_BALANCE.enemyDmgZoneStep),
    bossHpMult: num(b?.bossHpMult, DEFAULT_BALANCE.bossHpMult),
    bossDmgMult: num(b?.bossDmgMult, DEFAULT_BALANCE.bossDmgMult),
  };
  if (b?.statBase && typeof b.statBase === "object") {
    for (const [k, v] of Object.entries(b.statBase as Record<string, unknown>)) {
      if (v && typeof v === "object" && Number.isFinite((v as StatBaseOverride).base)) {
        (balance.statBase as Record<string, StatBaseOverride>)[k] = {
          base: Number((v as StatBaseOverride).base),
          perIlvl: Number((v as StatBaseOverride).perIlvl) || 0,
        };
      }
    }
  }

  dropPools = (Array.isArray(pools) ? pools : []).filter(e => {
    const x = e as Record<string, unknown>;
    return x && typeof x.source === "string" && typeof x.contentId === "string"
      && Number.isFinite(x.chance);
  }).map(e => {
    const x = e as Record<string, unknown>;
    return {
      source: String(x.source),
      contentId: String(x.contentId),
      chance: Math.max(0, Math.min(100, Number(x.chance))),
      ilvlDelta: Number.isFinite(x.ilvlDelta) ? Number(x.ilvlDelta) : 0,
    };
  });
  loaded = true;
}

/** Текущий баланс. */
export function getBalance(): BalanceConfig {
  return balance;
}

/** Все пулы дропа. */
export function getDropPools(): DropPoolEntry[] {
  return dropPools;
}

/** Потолок удачи, который вообще влияет на редкость: дальше шкала мертва. */
export const RARITY_LUCK_CAP = 120;

/**
 * Вес редкости с учётом удачи. Удача — множитель с потолком, а не прибавка в
 * процентные пункты: на аддитивной шкале 26 удачи из Атласа поднимали легенду
 * с 4% до 5.3%, а 100+ удачи (Камень Бога + сеты + ветка фарма) превращали
 * любой мусорный дроп в золото — легендарки сыпались как снег.
 */
export function rarityWeight(i: number, luck: number): number {
  const w = balance.rarityWeights[i] ?? DEFAULT_BALANCE.rarityWeights[i] ?? 0;
  const s = balance.rarityLuckScale[i] ?? 0;
  const l = Math.max(0, Math.min(RARITY_LUCK_CAP, Number.isFinite(luck) ? luck : 0));
  return Math.max(0, w * (1 + (l / 100) * s));
}

/** Множитель редкости. */
export function rarityMult(r: Rarity): number {
  return balance.rarityMult[r] ?? DEFAULT_BALANCE.rarityMult[r] ?? 1;
}

/** Случайный коэффициент разброса стата. */
export function statRoll(): number {
  const lo = balance.statRollMin;
  const hi = balance.statRollMax;
  return lo + Math.random() * (hi - lo);
}

/** База стата (значение без множителей). */
export function statValue(key: StatKey, ilvl: number): number {
  const ov = balance.statBase[key];
  if (ov) return ov.base + ov.perIlvl * ilvl;
  const d = DEFAULT_STAT_BASE[key];
  return d.base + d.perIlvl * ilvl;
}

/** Автоматический ilvl от источника. */
export function autoIlvl(zone: number, wave: number, boss: boolean): number {
  // Волновой вклад ограничен той же полосой в десять волн, что и сила врагов:
  // счётчик волны в ферме не растёт вверх, и без ограничения лут с 500-й волны
  // имел бы уровень в десятки раз выше зоны.
  return zone * balance.ilvlZoneMult + Math.min(wave, 10) * balance.ilvlWaveAdd + (boss ? balance.ilvlBossBonus : 0);
}
