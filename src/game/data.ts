import type { BaseSlot, ClassId, Item, Rarity, StatKey } from "./types";
import { rarityWeight } from "./balanceConfig";
import { GEAR_VERSION, itemStatRange, lootTier, migrateEquipment, normalizeEquipment, normalizeLootDepth, portalItemLevel, rollEquipmentStats } from "./equipment";
import type { DefKey } from "./equipment";

/* ================= CLASSES ================= */
export const CLASSES: Record<ClassId, {
  name: string; title: string; desc: string; color: string;
  /** Класс есть в коде, но игрокам ещё не открыт: выбор закрыт и в экране, и в редьюсере. */
  comingSoon?: boolean;
  base: { dmg: number; as: number; hp: number; crit: number };
}> = {
  mage: {
    name: "Маг", title: "Пиро-бездельник", color: "#4cc3ff",
    desc: "Бьёт редко, но так, что у боссов отваливается полоска HP. Стеклянная пушка с манией величия.",
    base: { dmg: 9.5, as: 0.85, hp: 95, crit: 5 },
  },
  archer: {
    name: "Лучница", title: "Штурмовик кустов", color: "#4ade80", comingSoon: true,
    desc: "Строчит стрелами как пулемёт, уворачивается от налогов и медленно, но верно закликивает врагов.",
    base: { dmg: 6.2, as: 1.4, hp: 115, crit: 9 },
  },
};

/** Класс открыт игрокам? На закрытом висит «Скоро», и выбрать его нельзя. */
export const classOpen = (id: ClassId): boolean => CLASSES[id]?.comingSoon !== true;

/* ================= SKILLS ================= */
export interface SkillDef {
  id: string; classId: ClassId; name: string; icon: string; cd: number;
  unlockLevel: number; desc: (lvl: number) => string;
  kind: "burst" | "multi";
  mult: (lvl: number) => number; // per hit
  hits: (lvl: number) => number;
  slow?: boolean;
  /**
   * «Уязвимость»: на VULN_T секунд цель начинает получать на X% больше урона
   * от всего, что ты делаешь. Один дебафф на цели, обновляется сильным.
   */
  vuln?: (lvl: number) => number;
  /** Сигнатура архимага: секунд, за которые цель вообще не замахивается. */
  freeze?: (lvl: number) => number;
  /**
   * «Разгон»: секунд, снятых с перезарядки остальных навыков при касте.
   * Трогает только навыки с базовой перезарядкой от CDR_MIN_CD, таймер снимается
   * один раз за каст и не запускает каскад в том же тике.
   */
  cdr?: (lvl: number) => number;
  /** Сколько процентов нанесённого этим навыком урона возвращается герою как HP. */
  heal?: (lvl: number) => number;
  /** Требует выбранное восхождение (ASCENDANCIES[].id). Без пути скилл недоступен. */
  path?: string;
  /** Какой скилл этот заменяет в наборе: вычитается из набора, когда путь выбран. */
  replaces?: string;
  /** Тема для сцены: цвет/форма каста должны читаться по названию и действию. */
  effect: "fire" | "ice" | "arrow" | "nature" | "arcane";
}

export const SKILL_LEVEL_CAP = 20;
export const SKILL_ENHANCE_COST = 500;
export const SKILL_ENHANCE_CHANCE = 0.15;
export const SKILL_ENHANCE_CAP = 10;
export const SKILL_ENHANCE_STEP = 0.02;
const skillRank = (rank: number) => Math.max(1, Math.min(SKILL_LEVEL_CAP, Math.floor(Number.isFinite(rank) ? rank : 1)));

export const SKILLS: SkillDef[] = [
  {
    id: "fireball", classId: "mage", name: "Огненный шар", icon: "flame", cd: 6, unlockLevel: 1,
    kind: "burst", mult: l => (2.1 + 0.45 * skillRank(l)) / 3, hits: () => 1,
    desc: l => `Сгусток пламени на ${Math.round((210 + 45 * skillRank(l)) / 3)}% урона. Поджаривает даже совесть.`,
    effect: "fire",
  },
  {
    id: "frost", classId: "mage", name: "Ледяной раскол", icon: "snow", cd: 10, unlockLevel: 3,
    kind: "burst", mult: l => (3 + 0.6 * skillRank(l)) / 3, hits: () => 1, slow: true,
    desc: l => `Лёд на ${Math.round((300 + 60 * skillRank(l)) / 3)}% урона, враг цепенеет и пропускает замах.`,
    effect: "ice",
  },
  // — эксклюзивы восхождения (маг) —
  {
    id: "pyro_flame", classId: "mage", name: "Жаровня", icon: "flame", cd: 10, unlockLevel: 24,
    kind: "burst", path: "pyro", replaces: "frost",
    mult: l => (0.9 + 0.16 * skillRank(l)) / 3, hits: () => 1, vuln: l => 12 + 1.4 * skillRank(l),
    desc: l => `Удар на ${Math.round((90 + 16 * skillRank(l)) / 3)}% и раскалённая корка: ${VULN_T} с цель получает на ${Math.round(12 + 1.4 * skillRank(l))}% больше урона от всего, что ты делаешь. С 24-го уровня вытесняет «Ледяной раскол», до него раскол остаётся.`,
    effect: "fire",
  },
  {
    id: "pyro_erupt", classId: "mage", name: "Пепельный залп", icon: "storm", cd: 18, unlockLevel: 32,
    kind: "multi", path: "pyro", mult: l => (0.95 + 0.17 * skillRank(l)) / 3, hits: () => 3, slow: true,
    desc: l => `3 столпа пепла по ${Math.round((95 + 17 * skillRank(l)) / 3)}% урона и один замах врага мимо тебя. Пепел — это тоже огонь, просто медленнее.`,
    effect: "fire",
  },
  {
    id: "pyro_detonate", classId: "mage", name: "Взрыв горения", icon: "void", cd: 14, unlockLevel: 40,
    kind: "burst", path: "pyro", mult: l => (1.5 + 0.21 * skillRank(l)) / 3, hits: () => 1,
    vuln: l => 9 + 1.1 * skillRank(l),
    desc: l => `Вспышка на ${Math.round((150 + 21 * skillRank(l)) / 3)}% урона и ${Math.round(9 + 1.1 * skillRank(l))}% уязвимости: если цель уже раскалена, дебафф просто обновится, слабее он стать не может.`,
    effect: "fire",
  },
  {
    id: "cryo_hail", classId: "mage", name: "Град сосулек", icon: "crystal", cd: 18, unlockLevel: 32,
    kind: "multi", path: "cryo", mult: l => (0.5 + 0.08 * skillRank(l)) / 3, hits: () => 5, slow: true,
    desc: l => `5 сосулек по ${Math.round((50 + 8 * skillRank(l)) / 3)}% урона, цель цепенеет и пропускает замах.`,
    effect: "ice",
  },
  {
    id: "cryo_zero", classId: "mage", name: "Абсолютный ноль", icon: "moon", cd: 20, unlockLevel: 40,
    kind: "multi", path: "cryo", mult: l => (0.75 + 0.11 * skillRank(l)) / 3, hits: () => 3,
    freeze: l => 1.2 + 0.085 * skillRank(l),
    desc: l => `3 осколка по ${Math.round((75 + 11 * skillRank(l)) / 3)}% урона. Дальше цель при −273: ${(1.2 + 0.085 * skillRank(l)).toFixed(1)} с она физически не может замахнуться. Боссов держит только на ${Math.round(BOSS_FREEZE_MULT * 100)}% этого.`,
    effect: "ice",
  },
  {
    id: "meteor", classId: "mage", name: "Метеор «Хрум»", icon: "meteor", cd: 24, unlockLevel: 6,
    kind: "burst", mult: l => (6.5 + 1.1 * skillRank(l)) / 3, hits: () => 1,
    desc: l => `Небо падает на ${Math.round((650 + 110 * skillRank(l)) / 3)}% урона. Боссы пишут жалобы.`,
    effect: "arcane",
  },
  {
    id: "triple", classId: "archer", name: "Тройной выстрел", icon: "arrows", cd: 6, unlockLevel: 1,
    kind: "multi", mult: l => (1.05 + 0.22 * skillRank(l)) / 3, hits: () => 3,
    desc: l => `3 стрелы по ${Math.round((105 + 22 * skillRank(l)) / 3)}% урона. Одна — в цель, две — для стиля.`,
    effect: "arrow",
  },
  {
    id: "poison", classId: "archer", name: "Пробивающая стрела", icon: "target", cd: 9, unlockLevel: 3,
    kind: "burst", mult: l => (1.6 + 0.24 * skillRank(l)) / 3, hits: () => 1, vuln: l => 9 + 1.2 * skillRank(l),
    desc: l => `Стрела на ${Math.round((160 + 24 * skillRank(l)) / 3)}% урона. После неё ${VULN_T} с цель получает на ${Math.round(9 + 1.2 * skillRank(l))}% больше урона — шкура сама себя не держит.`,
    effect: "nature",
  },
  {
    id: "rain", classId: "archer", name: "Ливень стрел", icon: "rain", cd: 22, unlockLevel: 6,
    kind: "multi", mult: l => (0.7 + 0.13 * skillRank(l)) / 3, hits: () => 8,
    desc: l => `8 стрел по ${Math.round((70 + 13 * skillRank(l)) / 3)}% урона. Погода: дождь, местами боль.`,
    effect: "arrow",
  },
  // — эксклюзивы восхождения (лучница) —
  // Бюджет снят с мага: «Пиромант» платит частью урона базового скилла за
  // дебафф («Ледяной раскол» 50%/с → «Жаровня» 13.7%/с), «Ледяной архимаг» просто
  // добавляет два скилла (+22% к сырому урону навыков). Лучница повторяет ту же
  // схему: стальной путь режет «Тройной выстрел» (90.8%/с → 55.5%/с) и берёт
  // разворот ротации, кровавому хватит двух новых стрел, потому что ядовитая
  // «Пробивающая» остаётся в наборе.
  {
    id: "steel_flurry", classId: "archer", name: "Скорострел", icon: "arrows", cd: 5, unlockLevel: 24,
    kind: "multi", path: "steel", replaces: "triple",
    mult: l => (0.48 + 0.08 * skillRank(l)) / 3, hits: () => 4,
    desc: l => `4 лёгкие стрелы по ${Math.round((48 + 8 * skillRank(l)) / 3)}% урона каждые 5 с. С 24-го уровня вытесняет «Тройной выстрел»: попадание легче, зато залпов вдвое больше и рука отдыхает.`,
    effect: "arrow",
  },
  {
    id: "steel_pierce", classId: "archer", name: "Сквозной выстрел", icon: "bow", cd: 12, unlockLevel: 32,
    kind: "burst", path: "steel", slow: true,
    mult: l => (1.5 + 0.29 * skillRank(l)) / 3, hits: () => 1,
    desc: l => `Тяжёлая стрела на ${Math.round((150 + 29 * skillRank(l)) / 3)}% урона идёт насквозь: цель сбивается и пропускает замах.`,
    effect: "arrow",
  },
  {
    id: "steel_barrage", classId: "archer", name: "Шквал сотни", icon: "storm", cd: 20, unlockLevel: 40,
    kind: "multi", path: "steel",
    mult: l => (0.22 + 0.05 * skillRank(l)) / 3, hits: () => 9,
    cdr: l => 2.2 + 0.09 * skillRank(l),
    desc: l => `9 стрел по ${Math.round((22 + 5 * skillRank(l)) / 3)}% урона. Барабанная дробь разгоняет руку: навыки с перезарядкой от 10 с готовятся на ${(2.2 + 0.09 * skillRank(l)).toFixed(1)} с быстрее.`,
    effect: "arrow",
  },
  {
    id: "venom_rip", classId: "archer", name: "Разрыв", icon: "thorn", cd: 15, unlockLevel: 32,
    kind: "multi", path: "venom", slow: true,
    mult: l => (0.85 + 0.06 * skillRank(l)) / 3, hits: () => 3,
    desc: l => `3 засечки по ${Math.round((85 + 6 * skillRank(l)) / 3)}% урона. От такой боли враг замах не завершает.`,
    effect: "nature",
  },
  {
    id: "venom_feast", classId: "archer", name: "Кровавый пир", icon: "drop", cd: 14, unlockLevel: 40,
    kind: "burst", path: "venom",
    mult: l => (1.9 + 0.2 * skillRank(l)) / 3, hits: () => 1, heal: l => 14 + 1.5 * skillRank(l),
    desc: l => `Выстрел на ${Math.round((190 + 20 * skillRank(l)) / 3)}% урона, и из раны — обратно в тебя: ${(14 + 1.5 * skillRank(l)).toFixed(0)}% нанесённого возвращается как HP. Крит умножает и урон, и лечение.`,
    effect: "nature",
  },
];

/**
 * Прок-пассивка: общий навык, который после выбора пути уходит из ротации и
 * срабатывает сам от ударов автоатаки. До выбора пути навык остаётся обычным —
 * иначе маг до 24-го уровня остался бы с одной рукой.
 */
export interface SkillProcDef {
  path: string;
  name: string;
  icon: string;
  kind: "hit" | "burn" | "shards" | "frost";
  /** Шанс срабатывания на каждый удар автоатаки, %. */
  chance: (lvl: number) => number;
  /** Урон прока в долях урона атаки (hit/shards/frost). */
  mult?: (lvl: number) => number;
  /** burn: % урона атаки в секунду и на сколько секунд. */
  burnPct?: (lvl: number) => number;
  burnDur?: number;
  /** shards: окно в секундах, шанс автоатаки и сколько % защиты и сопротивления она игнорирует. */
  shardsDur?: number;
  shardsChance?: (lvl: number) => number;
  shardsIgnore?: (lvl: number) => number;
  /** frost: секунды оцепенения цели. */
  freeze?: (lvl: number) => number;
  /** Тема снаряда: у прока она своя, «Ледяной метеор» не должен лететь огнём
      только потому, что вырос из «Метеора». */
  effect: "fire" | "ice" | "arrow" | "nature" | "arcane";
  desc: (lvl: number) => string;
}

const PROC_CHANCE = 15;
const BURN_CHANCE = 12;
const BURN_DUR = 6;
const SHARDS_DUR = 5;
// База прока — множитель навыка, который он заменил. Коэффициенты ниже подобраны
// так, чтобы прок в среднем давал столько же, сколько каст по своему КД (замер:
// tools/proctune.ts, три глубины на обоих путях).
const fireballBase = (l: number) => (2.1 + 0.45 * skillRank(l)) / 3;
const meteorBase = (l: number) => (6.5 + 1.1 * skillRank(l)) / 3;
const FIREBALL_PYRO = 1.25;
const FIREBALL_CRYO = 1.5;
const BURN_PYRO = 3.85;
const METEOR_CRYO = 0.48;

export const SKILL_PROCS: Record<string, SkillProcDef[]> = {
  fireball: [
    {
      path: "pyro", name: "Тлеющий шар", icon: "flame", kind: "hit", effect: "fire",
      chance: () => PROC_CHANCE,
      mult: l => fireballBase(l) * FIREBALL_PYRO,
      desc: l => `Каждый удар автоатаки с шансом ${PROC_CHANCE}% выпускает шар на ${Math.round(fireballBase(l) * FIREBALL_PYRO * 100)}% урона атаки. Кнопки нет — шар вылетает сам.`,
    },
    {
      path: "cryo", name: "Ледяные осколки", icon: "crystal", kind: "shards", effect: "ice",
      chance: () => PROC_CHANCE,
      mult: l => fireballBase(l) * FIREBALL_CRYO,
      shardsDur: SHARDS_DUR, shardsChance: () => 45, shardsIgnore: l => Math.min(70, 40 + 1.5 * skillRank(l)),
      desc: l => `С шансом ${PROC_CHANCE}% удар автоатаки высекает осколки на ${Math.round(fireballBase(l) * FIREBALL_CRYO * 100)}% урона атаки и на ${SHARDS_DUR} с оставляет на цели лёд: автоатака с шансом 45% бьёт, игнорируя ${Math.min(70, 40 + 1.5 * skillRank(l)).toFixed(0)}% защиты и сопротивления.`,
    },
  ],
  meteor: [
    {
      path: "pyro", name: "Горение", icon: "meteor", kind: "burn", effect: "fire",
      chance: () => BURN_CHANCE,
      burnPct: l => Math.round(meteorBase(l) * BURN_PYRO),
      burnDur: BURN_DUR,
      desc: l => `С шансом ${BURN_CHANCE}% удар автоатаки поджигает цель: ${Math.round(meteorBase(l) * BURN_PYRO)}% урона атаки каждую секунду, ${BURN_DUR} с подряд. Горение не обновляется слабее прежнего.`,
    },
    {
      path: "cryo", name: "Ледяной метеор", icon: "meteor", kind: "frost", effect: "ice",
      chance: () => BURN_CHANCE,
      mult: l => meteorBase(l) * METEOR_CRYO,
      freeze: l => 0.6 + 0.03 * skillRank(l),
      desc: l => `С шансом ${BURN_CHANCE}% с неба падает ледяной камень на ${Math.round(meteorBase(l) * METEOR_CRYO * 100)}% урона атаки, и цель цепенеет на ${(0.6 + 0.03 * skillRank(l)).toFixed(2)} с. Боссов держит только на ${Math.round(BOSS_FREEZE_MULT * 100)}% этого.`,
    },
  ],
};

/** Прок выбранного пути для навыка: без пути и для чужих путей — null. */
export function procFor(skillId: string, path?: string | null): SkillProcDef | null {
  if (!path) return null;
  return SKILL_PROCS[skillId]?.find(p => p.path === path) ?? null;
}

/** Общие навыки, которые на выбранном пути стали проками. */
export function procsFor(classId: ClassId, path?: string | null): { skill: SkillDef; proc: SkillProcDef }[] {
  const out: { skill: SkillDef; proc: SkillProcDef }[] = [];
  for (const skill of SKILLS) {
    if (skill.classId !== classId) continue;
    const proc = procFor(skill.id, path);
    if (proc) out.push({ skill, proc });
  }
  return out;
}

/**
 * Цена ранга: первые ступени стоят минуты фарма, последние — дни. Кривая
 * подобрана так, чтобы доводка одного навыка до капа съесть не меньше пяти
 * миллионов золота (Σ 1..19 ≈ 5.9М), то есть на полном капе пяти узлов
 * игрок тратит золото, а не кликает «всё сразу».
 */
export const skillCost = (lvl: number) => Math.round(60 * Math.pow(Math.max(1, lvl), 2) * Math.pow(1.28, Math.max(0, lvl - 1)));

/**
 * Набор активных скиллов с учётом восхождения: эксклюзивы другого пути не
 * доступны, а скилл, который эксклюзив «replaces», уступает ему слот.
 * Пока путь не выбран (акт I–III), игрок видит базовый набор целиком.
 * `level` — уровень героя: замена убирает свой скилл только тогда, когда сама
 * уже открыта. Без этого выбор «Пироманта» на 10-м уровне снимал «Ледяной
 * раскол» (открыт с 3-го), а «Жаровня» выдавалась лишь с 24-го — игрок терял
 * скилл и получал пустой слот.
 * Навык, который на выбранном пути стал проком, из ротации уходит совсем:
 * кастовать его нельзя, зато ранг кормит прок.
 */
export function skillsFor(classId: ClassId, path?: string | null, level = Infinity): SkillDef[] {
  const kit = SKILLS.filter(k => k.classId === classId && (!k.path || k.path === path) && !procFor(k.id, path));
  const replaced = new Set(kit.filter(k => k.replaces && level >= k.unlockLevel).map(k => k.replaces as string));
  return kit.filter(k => !replaced.has(k.id));
}

export function skillAllowed(def: SkillDef | undefined, classId: ClassId, path?: string | null, level = Infinity): def is SkillDef {
  return !!def && skillsFor(classId, path, level).some(k => k.id === def.id);
}

/** Пассивки, доступные очкам навыков: общие + классовые + ветка выбранного пути. */
export function passivesFor(classId: ClassId, path?: string | null): PassiveDef[] {
  return PASSIVES.filter(p => (!p.classId || p.classId === classId) && (!p.path || p.path === path));
}

/* ================= PASSIVES ================= */
export interface PassiveDef {
  id: string; name: string; icon: string; max: number;
  desc: (rank: number) => string; stat: string; classId?: ClassId;
  /** Ветка восхождения: очками навыков качается только на выбранном пути. */
  path?: string;
  /** Узел-соперник: оба качать нельзя. Это и есть «выбор, как идти». */
  excludes?: string;
}
/**
 * Три слоя. Общие — ферма (золото, опыт, удача), они не билд. Классовые —
 * рычаг класса. Узлы ветки — сам билд: каждый крутит конкретный навык или прок
 * своего пути и вытесняет соседа, поэтому из четырёх узлов ветки живых два.
 * Рангов на всё не хватает даже на 80-м уровне (122 узла против 80 очков), так
 * что вопрос «куда лить» игрок решает один раз и дорого.
 */
export const PASSIVES: PassiveDef[] = [
    { id: "power", name: "Мощь", icon: "sword", max: 10, stat: "dmgPct", desc: rank => `+${rank * 2}% к урону` },
  { id: "focus", name: "Фокус", icon: "target", max: 10, stat: "crit", desc: rank => `крит +${rank * 3}% от базы` },
  { id: "vitality", name: "Живучесть", icon: "heart", max: 10, stat: "hpPct", desc: rank => `+${rank * 2}% к максимальному HP` },
  { id: "skin", name: "Каменная кожа", icon: "shield", max: 10, stat: "armor", desc: rank => `+${rank * 1.5}% к броне` },
  { id: "greed", name: "Жадность", icon: "coin", max: 10, stat: "goldPct", desc: rank => `+${rank * 2}% к золоту` },
  { id: "wisdom", name: "Мудрость", icon: "scroll", max: 10, stat: "xpPct", desc: rank => `+${rank * 2}% к опыту` },
  { id: "fortune", name: "Удача", icon: "clover", max: 10, stat: "luck", desc: rank => `+${rank * 1.5}% к удаче` },
  { id: "treasury", name: "Скрытая казна", icon: "chest", max: 10, stat: "offline", desc: rank => `+${rank * 2}% к офлайн-доходу` },
  { id: "arcane_power", name: "Арканная мощь", icon: "staff", max: 10, stat: "dmgPct", classId: "mage", desc: rank => `+${rank * 2}% к урону заклинаний` },
  { id: "spell_focus", name: "Фокус заклинаний", icon: "spark", max: 10, stat: "cooldownPct", classId: "mage", desc: rank => `-${rank * 1.2}% к перезарядке скиллов` },
  { id: "arcane_barrier", name: "Арканный барьер", icon: "shield", max: 10, stat: "hpPct", classId: "mage", desc: rank => `+${rank * 2}% к максимальному HP` },
  // — ветки восхождения: четыре узла, две взаимоисключающие пары. Узел называет
  // навык или прок, который крутит, а не абстрактный «+4% урона».
  { id: "pyro_kindle", name: "Тление", icon: "wisp", max: 6, stat: "procChancePct", classId: "mage", path: "pyro", excludes: "pyro_wildfire",
    desc: rank => `шанс проков ветки +${rank * 4}% от базы: «Тлеющий шар» и «Горение» срабатывают чаще` },
  { id: "pyro_wildfire", name: "Дикое пламя", icon: "flame", max: 6, stat: "procPowerPct", classId: "mage", path: "pyro", excludes: "pyro_kindle",
    desc: rank => `сила проков +${rank * 8}%: бьёт и «Тлеющий шар», и каждый тик «Горения»` },
  { id: "pyro_burnthrough", name: "Прожог", icon: "wand", max: 6, stat: "magicPen", classId: "mage", path: "pyro", excludes: "pyro_frenzy",
    desc: rank => `+${(rank * 1.5).toFixed(1)}% пробивания магии у руки, навыков и проков` },
  { id: "pyro_frenzy", name: "Пиромания", icon: "meteor", max: 6, stat: "extraSkillDamagePct", classId: "mage", path: "pyro", excludes: "pyro_burnthrough",
    desc: rank => `+${rank * 4}% к урону навыков: «Жаровня», «Извержение», «Взрыв»` },
  { id: "cryo_edge", name: "Грань льда", icon: "shard", max: 6, stat: "critDmg", classId: "mage", path: "cryo", excludes: "cryo_rhythm",
    desc: rank => `+${rank * 18}% к критическому урону` },
  { id: "cryo_rhythm", name: "Ритм льда", icon: "clock", max: 6, stat: "as", classId: "mage", path: "cryo", excludes: "cryo_edge",
    desc: rank => `+${rank * 2}% к скорости атаки: больше замахов — чаще падают осколки` },
  { id: "cryo_frostbite", name: "Обморожение", icon: "snow", max: 6, stat: "cooldownPct", classId: "mage", path: "cryo", excludes: "cryo_shatter",
    desc: rank => `-${(rank * 1.2).toFixed(1)}% к перезарядке скиллов` },
  { id: "cryo_shatter", name: "Скол", icon: "crystal", max: 6, stat: "shardsPct", classId: "mage", path: "cryo", excludes: "cryo_frostbite",
    desc: rank => `«Ледяные осколки» режут защиту и сопротивления на ${rank * 6}% глубже` },
  { id: "marksmanship", name: "Меткая стрельба", icon: "target", max: 10, stat: "crit", classId: "archer", desc: rank => `крит +${rank * 2.5}% от базы` },
  { id: "rapid_fire", name: "Шквал стрел", icon: "arrows", max: 10, stat: "as", classId: "archer", desc: rank => `+${rank * 2}% к скорости атаки` },
  { id: "venomcraft", name: "Тяжёлые наконечники", icon: "arrows", max: 10, stat: "armorPen", classId: "archer", desc: rank => `+${rank * 1.2}% пробивания брони` },
  { id: "hunter", name: "Охотничий инстинкт", icon: "paw", max: 10, stat: "goldPct", classId: "archer", desc: rank => `+${rank * 2}% к золоту и добыче` },
  // — ветки лучницы: тот же принцип пары против пары. «Стальной» выбирает между
  // навыком и рукой, «Кровавый» — между выживанием и грубой силой.
  { id: "steel_tension", name: "Тугая тетива", icon: "bow", max: 8, stat: "extraSkillDamagePct", classId: "archer", path: "steel", excludes: "steel_rhythm",
    desc: rank => `+${rank * 3.5}% к урону навыков` },
  { id: "steel_rhythm", name: "Накат", icon: "bolt", max: 8, stat: "as", classId: "archer", path: "steel", excludes: "steel_tension",
    desc: rank => `+${(rank * 1.8).toFixed(1)}% к скорости атаки` },
  { id: "steel_sight", name: "Глазомер", icon: "star", max: 8, stat: "crit", classId: "archer", path: "steel", excludes: "steel_haste",
    desc: rank => `крит +${rank * 2.5}% от базы` },
  { id: "steel_haste", name: "Размах", icon: "clock", max: 8, stat: "cooldownPct", classId: "archer", path: "steel", excludes: "steel_sight",
    desc: rank => `-${(rank * 0.9).toFixed(1)}% к перезарядке скиллов` },
  { id: "venom_thirst", name: "Кровавая жажда", icon: "drop", max: 8, stat: "lifesteal", classId: "archer", path: "venom", excludes: "venom_torn",
    desc: rank => `+${(rank * 0.4).toFixed(1)}% к вампиризму` },
  { id: "venom_torn", name: "Рваные раны", icon: "thorn", max: 8, stat: "armorPen", classId: "archer", path: "venom", excludes: "venom_thirst",
    desc: rank => `+${(rank * 1.8).toFixed(1)}% пробивания брони` },
  { id: "venom_ferocity", name: "Свирепость", icon: "fang", max: 8, stat: "critDmg", classId: "archer", path: "venom", excludes: "venom_afflict",
    desc: rank => `+${rank * 12}% к критическому урону` },
  { id: "venom_afflict", name: "Гниение", icon: "wisp", max: 8, stat: "dmgPct", classId: "archer", path: "venom", excludes: "venom_ferocity",
    desc: rank => `+${rank * 2.5}% к общему урону` },
];

/** Пары-соперники в ветках: id → id узла, который нельзя взять рядом. */
export const PASSIVE_EXCLUDES: Record<string, string> = Object.fromEntries(
  PASSIVES.filter(p => p.excludes).map(p => [p.id, p.excludes as string]));

/**
 * Цена сброса пассивок золотом. Пока ветка не сдана, очки возвращаются все —
 * респека «по одной пассивке» нет, иначе исключение узлов превратилось бы в
 * бесплатную примерку билдов.
 */
export const passiveResetCost = (level: number) => 25_000 * Math.max(1, Math.floor(level) || 1);

/* ================= ZONES & MOBS ================= */
export interface ZoneDef {
  name: string; flavor: string; mobs: string[]; boss: string; bossAlt?: string; tint: string; endless?: boolean;
}
export const ZONES: ZoneDef[] = [
  { name: "Прелый лес", flavor: "Пахнет грибами и плохими решениями", mobs: ["slime", "shroom", "wolf", "mossback", "sporeling", "thornbeast", "bogmaw"], boss: "treant", bossAlt: "treantking", tint: "#7dc95e" },
  { name: "Костяные пещеры", flavor: "Скелеты тут работают за еду. Которую не едят", mobs: ["skel", "rat", "bat", "marrowcrab", "owlkin", "runegolem"], boss: "boneTyrant", bossAlt: "bonewyrm", tint: "#c9d4de" },
  { name: "Логово разбойников", flavor: "Вход бесплатный. Выход — по тарифу", mobs: ["bandit", "thrower", "ogre", "ashcrawler", "runegolem", "thornbeast"], boss: "ataman", bossAlt: "magmaTitan", tint: "#e0a34e" },
  { name: "Цитадель Пустоты", flavor: "Здесь даже эхо говорит шёпотом", mobs: ["wisp", "golem", "acolyte", "hollow", "gloomling", "eyeclot"], boss: "devourer", bossAlt: "voidherald", tint: "#9b7bd8" },
  { name: "Бездна", flavor: "Бесконечный этаж. Лифт не предусмотрен", mobs: ["voidling", "golem", "wisp", "tentaclebeast", "eyeclot", "hollow", "marrowcrab"], boss: "voidmaw", bossAlt: "abyssmaw", tint: "#ff6b8d", endless: true },
  { name: "Разлом Эха", flavor: "Здесь звук приходит раньше, чем его источник", mobs: ["voidling", "acolyte", "golem", "frostpup", "owlkin", "eyeclot"], boss: "devourer", bossAlt: "echoTwin", tint: "#7fe0d0" },
  { name: "Сад Костей", flavor: "Цветёт всё. К сожалению", mobs: ["skel", "shroom", "bat", "sporeling", "owlkin", "mossback", "marrowcrab"], boss: "boneTyrant", bossAlt: "drownedTsar", tint: "#c9d4de" },
  { name: "Город Цепей", flavor: "В каждом доме жилец. На цепи", mobs: ["bandit", "golem", "wisp", "ashcrawler", "runegolem", "bogmaw"], boss: "ataman", bossAlt: "ashTsaritsa", tint: "#e0a34e" },
  { name: "Трон Пустоты", flavor: "Трон занят. Давно. Навсегда", mobs: ["acolyte", "voidling", "wisp", "hollow", "tentaclebeast", "gloomling"], boss: "devourer", bossAlt: "starEater", tint: "#9b7bd8" },
];

export const MOBS: Record<string, { n: string; c1: string; c2: string }> = {
  slime: { n: "Слизень-бухгалтер", c1: "#8ee06e", c2: "#4f8f3a" },
  shroom: { n: "Гнилошляп", c1: "#e06a5a", c2: "#8f3b30" },
  wolf: { n: "Лютый волк", c1: "#9fb2c8", c2: "#5a6b80" },
  treant: { n: "Гнилодрев", c1: "#7a5a34", c2: "#4a3620" },
  skel: { n: "Скелет-работяга", c1: "#e8e2d0", c2: "#9a947f" },
  rat: { n: "Крысолюд", c1: "#b08d6a", c2: "#6e5638" },
  bat: { n: "Летуха-крикуха", c1: "#8a7fae", c2: "#544b70" },
  boneTyrant: { n: "Костяной Тиран", c1: "#f0ead8", c2: "#a89f85" },
  bandit: { n: "Разбойник", c1: "#c8794a", c2: "#7c4526" },
  thrower: { n: "Метатель ножей", c1: "#a8b8c8", c2: "#5f7185" },
  ogre: { n: "Огр-вышибала", c1: "#9fbf6a", c2: "#5e7a3a" },
  ataman: { n: "Атаман Шлык", c1: "#d8a04a", c2: "#8a5f22" },
  wisp: { n: "Блуждающий огонёк", c1: "#7fe0d0", c2: "#2a8f80" },
  golem: { n: "Голем-консьерж", c1: "#8a93a8", c2: "#4a5266" },
  acolyte: { n: "Послушник Пустоты", c1: "#b49ae0", c2: "#6a4fa0" },
  devourer: { n: "Пожиратель Пустоты", c1: "#c77fe0", c2: "#7a2aa0" },
  voidling: { n: "Отголосок Бездны", c1: "#ff8fae", c2: "#a03a5f" },
  voidmaw: { n: "Отродье Бездны", c1: "#ff6b8d", c2: "#8f1f4a" },
  /* Новые твари: лес, топи, кости, пустота. Статы не зависят от ключа —
     spawnEnemy берёт их из зоны/волны, поэтому это чистая вариативность. */
  mossback: { n: "Мохспин-лесничий", c1: "#6f8f5a", c2: "#3c5030" },
  sporeling: { n: "Спорыш-шляпник", c1: "#b8a888", c2: "#6e5f45" },
  thornbeast: { n: "Терновый вепрь", c1: "#8a7a5f", c2: "#4c4232" },
  owlkin: { n: "Ухаст-могильщик", c1: "#d8cdb4", c2: "#7a7059" },
  bogmaw: { n: "Топея-глота", c1: "#7fa05a", c2: "#42592e" },
  marrowcrab: { n: "Косторак-костоправ", c1: "#e2dcc4", c2: "#8f8870" },
  frostpup: { n: "Стужун-волчонок", c1: "#cfe6f5", c2: "#6f93ad" },
  hollow: { n: "Пустотель", c1: "#5a4f70", c2: "#2e2840" },
  eyeclot: { n: "Сгусток-гляделка", c1: "#c85a6a", c2: "#6e2f3c" },
  tentaclebeast: { n: "Щупальщик-неотпускай", c1: "#9a5aa8", c2: "#4f2a5e" },
  runegolem: { n: "Валун-руномер", c1: "#8f9aa8", c2: "#4a5462" },
  ashcrawler: { n: "Пепельный многоног", c1: "#a8664a", c2: "#5c3524" },
  gloomling: { n: "Мрачныш", c1: "#7a5f9a", c2: "#3c2c56" },
  /* Новые боссы: по одному на зону, выпадают на 10-й волне наравне со старым. */
  treantking: { n: "Царь-кривокорень", c1: "#6a5a34", c2: "#3a3018" },
  bonewyrm: { n: "Косточервь", c1: "#e8e0c8", c2: "#948b70" },
  magmaTitan: { n: "Базальтовый увалень", c1: "#c8623a", c2: "#6e2f1c" },
  voidherald: { n: "Герольд Пустоты", c1: "#8f7fc0", c2: "#3f3568" },
  abyssmaw: { n: "Всепасть", c1: "#d1547f", c2: "#6b1f3d" },
  echoTwin: { n: "Эхо-близнец", c1: "#7fe0d0", c2: "#2f7f78" },
  drownedTsar: { n: "Царь-утопленник", c1: "#8fb0a0", c2: "#42604f" },
  ashTsaritsa: { n: "Пепельная вдовица", c1: "#c98a5a", c2: "#6e4a2f" },
  starEater: { n: "Звездожор", c1: "#6f8fd8", c2: "#2f3f78" },
};

export const KILL_PHRASES = [
  "{e} рассыпался на пиксели",
  "{e} ушёл перерождаться в жабу",
  "{e} выронил всё и обиделся",
  "Крит! {e} пишет жалобу в гильдию",
  "{e} узнал, что такое баланс... урона",
  "{e} передал привет респауну",
  "{e} выбыл. Ставки сделаны",
  "{e} телепортировался в небытие",
];

/* ================= ITEMS ================= */
export const RARITY: { name: string; color: string; mult: number }[] = [
  { name: "Обычный", color: "#9aa4b2", mult: 1 },
  { name: "Необычный", color: "#4ade80", mult: 1.35 },
  { name: "Редкий", color: "#38bdf8", mult: 1.8 },
  { name: "Эпический", color: "#c084fc", mult: 2.4 },
  { name: "Легендарный", color: "#fbbf24", mult: 3.2 },
  { name: "Бездна", color: "#ff4d6d", mult: 4.4 },
];

export const PORTAL_BASES: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];
export const PORTAL_SET_DROP_CHANCE = 0.05;
/**
 * Доля награды Портала за незавершённый спуск: отступление уносит больше, чем
 * гибель, иначе «сбежать» не чем оправдать. Считается от пройденных волн, а
 * Кровь Демона на входе всё равно сгорает целиком — фарм стены остаётся убытком.
 */
export const PORTAL_RETREAT_PAY = 0.6;
export const PORTAL_DEATH_PAY = 0.4;
export const PORTAL_TIER_SHARDS = 18;
/**
 * Ступеней на одну каплю Крови Демона на входе: Бездна I–VII стоит 1, VIII–XIV —
 * 2, XV–XX — 3. Без этого лестница была бесплатной на любой глубине, и «дорогой
 * спуск» отличался от дешёвого только риском.
 */
export const PORTAL_BLOOD_STEP = 7;
/**
 * Шанс капли Крови с босса Портала растёт с глубиной, иначе тройная цена входа
 * на XIV–XX просто останавливает лестницу: за забег 4 босса, и без роста шанса
 * Бездна XX возвращала меньше крови, чем брала.
 */
export const PORTAL_BLOOD_DROP_BASE = 0.08;
export const PORTAL_BLOOD_DROP_PER_DEPTH = 0.008;
/**
 * Первопрохождение ступени платит один раз и навсегда: лестница идёт строго на
 * одну ступень за победу, поэтому пропущенную награду не вернуть ни за какие
 * деньги. Это и ответ на «нижние ступени — мусор»: спуск ниже держателя дешёв,
 * но платит только рекорд.
 */
export const PORTAL_RECORD_GEMS = 8;
/** Каждые N ступеней рекорда Портал возвращает каплю крови — подъём кормит сам себя. */
export const PORTAL_RECORD_BLOOD_EVERY = 4;
/**
 * Фокус Бездны: раз в сутки Портал выделяет одну ступень из уже открытой
 * лестницы, и первый завершённый забег на ней платит кристаллами
 * ×PORTAL_FOCUS_PAY. Первопрохождение закрывает нижние ступени один раз и
 * навсегда, а премия за давление лежит только выше держателя — между ними
 * оставалась мёртвая зона: спускаться было не за чем. Ротация делает этот
 * выбор ежедневным и даёт причину пройти ступень, которую уже прошёл.
 */
export const PORTAL_FOCUS_PAY = 2;

export const SLOT_INFO: Record<BaseSlot, { n: string; icon: string }> = {
  weapon: { n: "Оружие", icon: "sword" },
  helm: { n: "Шлем", icon: "helm" },
  amulet: { n: "Амулет", icon: "amulet" },
  armor: { n: "Доспех", icon: "shield" },
  gloves: { n: "Перчатки", icon: "gloves" },
  boots: { n: "Сапоги", icon: "boots" },
  ring: { n: "Кольцо", icon: "ring" },
};

const BASE_NAMES: Record<BaseSlot, string[]> = {
  weapon: ["Клинок", "Жезл", "Посох", "Лук", "Кинжал", "Молот"],
  helm: ["Шлем", "Капюшон", "Венец", "Каска", "Тиара"],
  amulet: ["Амулет", "Кулон", "Оберег", "Медальон"],
  armor: ["Кираса", "Мантия", "Кольчуга", "Нагрудник"],
  gloves: ["Перчатки", "Рукавицы", "Наручи"],
  boots: ["Сапоги", "Ботинки", "Поножи"],
  ring: ["Кольцо", "Перстень", "Печатка"],
};

const PREFIX: string[][] = [
  ["Ржавый", "Потрёпанный", "Б/у"],
  ["Крепкий", "Ладный", "Смазанный"],
  ["Зачарованный", "Сияющий", "Грозный"],
  ["Проклятый", "Древний", "Бездонный"],
  ["Легендарный", "Божественный", "Хтонический"],
  ["Пустотный", "Пожравший", "Безымянный"],
];

const SUFFIX = [
  "великого пончика", "хромой утки", "тысячи лягушек", "Грязного Шлыка",
  "последнего понедельника", "сырого подвала", "жадного гоблина",
  "утреннего кофе", "злого тапка", "восьмого носка",
];

/**
 * Род базового существительного. Префиксы в PREFIX хранятся в мужском роде, и
 * без согласования получалось «Пустотный мантия» и «Древний кираса». Ключи —
 * в нижнем регистре, ровно как слово попадает в название.
 */
export const NOUN_GENDER: Record<string, "m" | "f" | "n" | "pl"> = {
  клинок: "m", жезл: "m", посох: "m", лук: "m", кинжал: "m", молот: "m",
  шлем: "m", капюшон: "m", венец: "m", каска: "f", тиара: "f",
  амулет: "m", кулон: "m", оберег: "m", медальон: "m",
  кираса: "f", мантия: "f", кольчуга: "f", нагрудник: "m",
  перчатки: "pl", рукавицы: "pl", наручи: "pl",
  сапоги: "pl", ботинки: "pl", поножи: "pl",
  кольцо: "n", перстень: "m", печатка: "f",
};

// Порядок важен: «-ший» (Пожравший), «-щий» (Сияющий) и «-кий» (Крепкий,
// Хтонический) заканчиваются на «-ий», поэтому проверяются раньше общего правила.
const ADJ_ENDINGS: Record<"f" | "n" | "pl", [string, string][]> = {
  f: [["ший", "шая"], ["щий", "щая"], ["кий", "кая"], ["ый", "ая"], ["ий", "яя"], ["ой", "ая"]],
  n: [["ший", "шее"], ["щий", "щее"], ["кий", "кое"], ["ый", "ое"], ["ий", "ее"], ["ой", "ое"]],
  pl: [["ший", "шие"], ["щий", "щие"], ["кий", "кие"], ["ый", "ые"], ["ий", "ие"], ["ой", "ые"]],
};

/**
 * Согласует префикс с родом существительного. «Б/у» не склоняется и проходит
 * как есть; неизвестное слово считается мужским родом — прежняя форма лучше,
 * чем угаданное окончание.
 */
export function agreePrefix(prefix: string, noun: string): string {
  const gender = NOUN_GENDER[noun.toLowerCase()];
  if (!gender || gender === "m") return prefix;
  for (const [from, to] of ADJ_ENDINGS[gender]) {
    if (prefix.endsWith(from)) return prefix.slice(0, -from.length) + to;
  }
  return prefix;
}

/** Оружие под класс: маг не ходит с луком, лучница — с посохом. */
function weaponNounForClass(noun: string, classId?: ClassId): string {
  if (classId === "mage" && /^(лук|кинжал|молот|клинок)$/.test(noun)) return "посох";
  if (classId === "archer" && /^(посох|жезл|молот)$/.test(noun)) return "лук";
  return noun;
}

/** Любая форма префикса → мужская база. Нужна миграции: в сейве лежит уже
 *  согласованное (или не согласованное) слово, а не исходный префикс. */
const PREFIX_BASE: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const row of PREFIX) {
    for (const base of row) {
      map.set(base, base);
      for (const noun of Object.keys(NOUN_GENDER)) map.set(agreePrefix(base, noun), base);
    }
  }
  return map;
})();

/**
 * Пересобирает имя предмета из старого сейва: «Пустотный мантия» → «Пустотная
 * мантия», а оружие приводит к классу героя. Идемпотентно — повторный вызов
 * ничего не меняет. Сеты, уникалки и инструменты не трогает: их имена собраны
 * не из префикса и существительного.
 */
export function fixItemName(item: Item, classId?: ClassId): Item {
  if (item.isTool || item.uniqueId || item.set || item.name.includes(":")) return item;
  const parts = item.name.split(" ");
  if (parts.length < 2) return item;
  const [head, rawNoun, ...rest] = parts;
  const noun = rawNoun.toLowerCase();
  if (rawNoun !== noun || !NOUN_GENDER[noun]) return item;
  const base = PREFIX_BASE.get(head);
  if (!base) return item;
  const nextNoun = item.base === "weapon" ? weaponNounForClass(noun, classId) : noun;
  const name = [agreePrefix(base, nextNoun), nextNoun, ...rest].join(" ");
  return name === item.name ? item : { ...item, name };
}

/* ================= ТОЧКА ПРЕДМЕТА ================= */
// Точка слота множит только плоские статы всего слота, точка предмета — его
// собственные аффиксы. Поэтому обе шкалы живут отдельно и не заменяют друг друга.
export const ITEM_PLUS_MAX = 10;
export const ITEM_PLUS_FLAT_BONUS = 5;
export const ITEM_PLUS_DEF_BONUS = 7;
export const ITEM_PLUS_AFFIX_BONUS = 2;
const ITEM_PLUS_SPARKS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15];

export function plusMult(key: StatKey, plus: number): number {
  const lvl = Math.max(0, Math.min(ITEM_PLUS_MAX, Math.floor(plus) || 0));
  if (lvl === 0) return 1;
  // Группа защиты точится щедрее плоского урона: заточка предмета — единственный
  // способ поднять «% к защите», дублей-аффиксов в пуле нет (gear v3).
  const bonus = key === "dmg" || key === "hp" ? ITEM_PLUS_FLAT_BONUS
    : key === "armor" || key === "dodge" || key === "block" || key === "defFlat" ? ITEM_PLUS_DEF_BONUS
      : ITEM_PLUS_AFFIX_BONUS;
  return 1 + (bonus / 100) * lvl;
}

/** Искры Пустоты за переход с уровня plus на plus+1. */
export function itemPlusSparks(plus: number): number {
  const lvl = Math.max(0, Math.min(ITEM_PLUS_MAX - 1, Math.floor(plus) || 0));
  return ITEM_PLUS_SPARKS[lvl];
}

export function itemPlusGold(plus: number): number {
  const lvl = Math.max(0, Math.min(ITEM_PLUS_MAX - 1, Math.floor(plus) || 0));
  return Math.round(1500 * Math.pow(1.6, lvl));
}

export const STAT_LABEL: Record<StatKey, string> = {
  dmg: "Урон", dmgPct: "Урон %", hp: "Здоровье", hpPct: "Здоровье %", armor: "Броня",
  crit: "Крит %", critDmg: "Крит. урон %", as: "Скор. атаки %",
  goldPct: "Золото %", xpPct: "Опыт %", luck: "Удача %", regen: "Реген %/с",
  resist: "Сопротивление %", armorPen: "Пробивание брони %", magicPen: "Пробивание магии %",
  dodge: "Уклонение %", block: "Блок %",
  defFlat: "Защита", defPct: "Защита %",
};

/**
 * Потолок редкости по источнику. Редкость — это событие, и у каждого источника
 * своё: из кольца фермы легендарка не падает вообще, иначе при ~3 100 боссов в
 * сутки (каждый с гарантированным дропом) «золото» сыпалось сотнями в день и
 * переставало что-либо значить. Легендарку дают только Портал, рейд гильдии,
 * крафт, платный ларец и подарки Боевого пропуска; Бездна — редкость поверх
 * легендарки, она живёт в рейде гильдии и в подарке пропуска 50-го тира.
 */
export const RARITY_SOURCE_CAP = {
  trash: 2,   // обычный враг: максимум редкий
  boss: 3,    // главарь кольца фермы: максимум эпик
  shop: 4,    // платные ларцы и крафт
  abyss: 4,   // Портал/Бездна: до легендарки
  raid: 5,    // босс гильдии
} as const;

export function rollRarity(min: number, luck: number, cap = 4): Rarity {
  const hi = Math.max(0, Math.min(5, Math.floor(Number.isFinite(cap) ? cap : 4)));
  min = Math.max(0, Math.min(hi, Math.floor(Number.isFinite(min) ? min : 0)));
  luck = Number.isFinite(luck) ? luck : 0;
  const w = [0, 1, 2, 3, 4, 5].map(i => (i > hi ? 0 : rarityWeight(i, luck)));
  for (let i = 0; i < min; i++) w[i] = 0;
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return hi as Rarity;
  let r = Math.random() * sum;
  for (let i = 0; i <= hi; i++) { if (w[i] <= 0) continue; r -= w[i]; if (r <= 0) return i as Rarity; }
  return hi as Rarity;
}

/** Глобальные максимумы; точный потолок конкретного слота/источника — itemStatRange. */
export const AFFIX_CAP: Partial<Record<StatKey, number>> = {
  dmgPct: 18, hpPct: 14, crit: 10, critDmg: 28, as: 10,
  goldPct: 14, xpPct: 14, luck: 7, regen: 0.3, resist: 15, armorPen: 8, magicPen: 8,
};

export const MAX_ITEM_ILVL = 195;
const FLAT_KEYS = new Set<StatKey>(["dmg", "hp", "armor"]);
// Сохранён только запас цены продажи, не множитель характеристик.
export const FLAT_CAP_MARGIN = 2.5;
const EQUIPMENT_BASES: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];
const sourceCap = (key: StatKey, ilvl: number, lootDepth?: number) =>
  Math.max(...EQUIPMENT_BASES.map(base => key === "defFlat"
    // Без архетипа в источнике defFlat привязан к «броне» — берём потолок по всем трём.
    ? Math.max(
        itemStatRange({ base, ilvl, lootDepth, stats: { armor: 1 } }, key)[1],
        itemStatRange({ base, ilvl, lootDepth, stats: { dodge: 1 } }, key)[1],
        itemStatRange({ base, ilvl, lootDepth, stats: { block: 1 } }, key)[1],
      )
    : itemStatRange({ base, ilvl, lootDepth }, key)[1]));

/** Без явной глубины это максимум кампании; редкость меняет число строк, не их силу. */
export function affixCapAt(key: StatKey, ilvl: number, _rarity: Rarity = 2, lootDepth?: number): number {
  return FLAT_KEYS.has(key) ? Infinity : sourceCap(key, ilvl, lootDepth);
}

export function flatCapAt(key: StatKey, ilvl: number, _rarity: Rarity = 2, lootDepth?: number): number {
  return FLAT_KEYS.has(key) ? sourceCap(key, ilvl, lootDepth) : Infinity;
}

/** Цена продажи считается из редкости и ilvl; поле `sell` в сейве игрок пишет сам. */
export function sellCeiling(rarity: number, ilvl: number): number {
  const r = Math.max(0, Math.min(5, Math.floor(Number(rarity) || 0)));
  const l = Math.max(0, Math.min(MAX_ITEM_ILVL, Number(ilvl) || 0));
  return Math.ceil((Math.pow(r + 1, 2.1) * 9 + l * 1.4) * FLAT_CAP_MARGIN);
}

/** Всё, что обязано быть в рамках у предмета из чужого сейва. */
export function clampItemAffixes(it: Item): Item {
  let gear = it.isTool ? it : it.gearVersion === GEAR_VERSION ? normalizeEquipment(it) : migrateEquipment(it);
  if (it.isTool && (Object.keys(it.stats ?? {}).length || it.uniqueId !== undefined || it.lootDepth !== undefined)) {
    gear = { ...it, stats: {} };
    delete gear.uniqueId;
    delete gear.lootDepth;
  }
  // Гнёзда были полем руной-системы; предмет их больше не несёт, поэтому чужое
  // поле просто снимаем — иначе оно кочевало бы из сейва в сейв.
  const stale = (gear as Item & { sockets?: number }).sockets !== undefined;
  const sell = Number.isFinite(gear.sell)
    ? Math.min(Math.max(0, Math.floor(gear.sell)), sellCeiling(gear.rarity, gear.ilvl)) : 0;
  const plus = Math.max(0, Math.min(ITEM_PLUS_MAX, Math.floor(Number(gear.plus) || 0)));
  const plusOk = gear.plus === undefined ? plus === 0 : gear.plus === plus;
  if (!stale && sell === gear.sell && plusOk) return gear;
  const next: Item = { ...gear, sell };
  delete (next as Item & { sockets?: number }).sockets;
  if (plus > 0) next.plus = plus; else delete next.plus;
  return next;
}

/* Сухая серия дропов источника: чем дальше от верхней ступени, тем выше luck
   и тем плотнее редкость; на пределе дроп зажимается на cap − 1, чтобы «ноль
   дропов за час» не превращался в бессмыслицу. Пределы подобраны под частоту
   источника: ферма каппит часто, рейд — редкое событие. */
const PITY_LIMIT_BY_CAP: Record<number, number> = { 2: 40, 3: 12, 4: 25, 5: 6 };
const PITY_LUCK_PER_DRY = 6;
const PITY_LUCK_CAP = 60;

/** Предел сухой серии для капа источника; 0 — guarantee для источника нет. */
export function pityLimit(cap: number): number {
  return PITY_LIMIT_BY_CAP[cap] ?? 0;
}

export function genItem(ilvl: number, minRarity: number, classId: ClassId, luck: number, uid: number, forceBase?: BaseSlot, lootDepth?: number, rarityCap?: number, dry = 0): Item {
  const depth = lootDepth === undefined ? undefined : normalizeLootDepth(lootDepth);
  ilvl = depth === undefined ? Math.max(1, Math.min(80, Math.floor(Number.isFinite(ilvl) ? ilvl : 1))) : portalItemLevel(depth);
  // Потолок редкости задаёт источник: вызывающий код передаёт его явно
  // (RARITY_SOURCE_CAP), у Портала потолок свой и берётся из глубины.
  const cap = rarityCap === undefined ? (depth === undefined ? RARITY_SOURCE_CAP.shop : RARITY_SOURCE_CAP.abyss) : rarityCap;
  const min = depth === undefined ? minRarity : Math.max(2, Number.isFinite(minRarity) ? minRarity : 2);
  const limit = pityLimit(cap);
  const streak = Number.isFinite(dry) ? Math.max(0, Math.floor(dry)) : 0;
  const rarity = limit && streak >= limit
    ? (Math.max(min, cap - 1) as Rarity)
    : rollRarity(min, luck + Math.min(PITY_LUCK_CAP, streak * PITY_LUCK_PER_DRY), cap);
  const base = forceBase ?? EQUIPMENT_BASES[Math.floor(Math.random() * EQUIPMENT_BASES.length)];
  const stats = rollEquipmentStats(base, rarity, ilvl, classId, depth);
  const names = BASE_NAMES[base];
  let noun = names[Math.floor(Math.random() * names.length)].toLowerCase();
  if (base === "weapon") noun = weaponNounForClass(noun, classId);
  let name = `${agreePrefix(PREFIX[rarity][Math.floor(Math.random() * 3)], noun)} ${noun}`;
  if (rarity >= 2 && Math.random() < 0.55) name += ` ${SUFFIX[Math.floor(Math.random() * SUFFIX.length)]}`;
  const sell = Math.round(Math.pow(rarity + 1, 2.1) * 9 + ilvl * 1.4);
  return clampItemAffixes({
    uid, base, name, rarity, ilvl, stats, sell, gearVersion: GEAR_VERSION,
    ...(depth !== undefined ? { lootDepth: depth, abyss: true } : {}),
  });
}

export const INV_CAP = 40;

/* ================= ЕЖЕДНЕВКИ, ЕЖЕНЕДЕЛЬНИКИ, СВЕРШЕНИЯ ================= */
export interface QuestDef {
  id: string; title: string; desc: string; metric: string; target: number;
  reward: { gold?: number; gems?: number; tokens?: number }; flavor: string;
}

/* ================= КАМЕНЬ БОГА ================= */
export const GODSTONE = {
  price: 40, // кристаллы за пробуждение
  // Затухание мягче прежнего (1.33→1.24 по цене, 0.92→0.94 по шансу, пол 1.5→6%):
  // на 30-м уровне старая формула требовала ~1.9м золота за попытку с шансом 3.5%,
  // то есть десятки часов на один уровень — шкала выглядела мёртвой.
  cost: (lvl: number) => Math.round(400 * Math.pow(1.24, lvl)),
  chance: (lvl: number) => Math.max(6, Math.round(90 * Math.pow(0.94, lvl) * 10) / 10),
  desc: "бесконечная шкала: урон, HP, крит, скорость, удача, золото, опыт, броня",
};

/* ================= ДУЭЛИ ================= */
export const DUEL_NAMES = [
  "Шмыга Одноглазый", "Барон фон Тыква", "Лысый Джакомо", "Сэр Помидор",
  "Хозяйка Болота", "Граф Носок", "Ведьма с 8-го этажа", "Кузнец Хряк",
  "Тёмный Олег", "Инквизитор Булка", "Паладин Штифт", "Жнец-стажёр",
  "Королева Слизней", "Гном-переросток", "Мастер Меча (самоучка)", "Тень Утюга",
];
export const DUEL_TOKENS_START = 3;
export const DUEL_TOKENS_MAX = 10;

/* ================= АТЛАС: ВОСХОЖДЕНИЕ + ВЕТКИ ================= */
// Очки атласа: по одному за уровень героя (до 24) и за уровень Пути (до 60),
// то есть максимум 84. Рангов в дереве 116 — на всё не хватает, выбор ветки
// остаётся выбором до самого конца (как в PoE), а не формальностью.

export interface AscendancyDef {
  id: string; classId: ClassId; name: string; icon: string; color: string; desc: string;
  mods: Partial<Record<StatKey, number>>;
  lifesteal?: number;
  dodge?: number;
  /** Пункты к силе «уязвимости», которую накладывает твой набор. */
  vulnBonus?: number;
  cooldownPct?: number;
  extraSkillDamagePct?: number;
}
export const ASCENDANCIES: AscendancyDef[] = [
  { id: "pyro", classId: "mage", name: "Пиромант", icon: "flame", color: "#ff6b3d",
    desc: "Раскалённая цель: «Жаровня» заменяет «Ледяной раскол» и вешает уязвимость, «Пепельный залп» краёт замах, «Взрыв горения» бьёт тяжелее всех. Урон и крит пылают.",
    mods: { dmgPct: 10, crit: 12 }, vulnBonus: 12 },
  { id: "cryo", classId: "mage", name: "Ледяной архимаг", icon: "snow", color: "#4cc3ff",
    desc: "Быстрее и больнее: «Град сосулек» вдобавок к расколу, «Абсолютный ноль» вовсе останавливает цель, всё крутится вокруг перезарядки. Криты чаще и злее.",
    mods: { crit: 18, critDmg: 25 }, cooldownPct: 20 },
  { id: "steel", classId: "archer", name: "Стальной стрелок", icon: "arrows", color: "#4ade80",
    desc: "Барабан: «Скорострел» заменяет «Тройной выстрел» четырьмя лёгкими стрелами, «Сквозной выстрел» сбивает замах, «Шквал сотни» разгоняет перезарядку долгих навыков. Скорость атаки и урон навыков.",
    mods: { as: 10, dmgPct: 4 }, extraSkillDamagePct: 30 },
  { id: "venom", classId: "archer", name: "Кровавый стрелок", icon: "fang", color: "#c084fc",
    desc: "Кровь: «Пробивающая стрела» остаётся в наборе и держит цель уязвимой, «Разрыв» крадёт замах, «Кровавый пир» бьёт тяжело и возвращает часть нанесённого как HP. Пробивает броню, критует злее и живёт за счёт чужой крови.",
    mods: { critDmg: 30, luck: 6, armorPen: 18 }, lifesteal: 4, dodge: 10 },
];

export interface AtlasNodeDef {
  id: string; branch: "dmg" | "life" | "loot"; name: string; icon: string; max: number;
  mods: Partial<Record<StatKey, number>>; // за ранг
  desc: string;
}
// Каждый узел качается очками атласа (1 очко = 1 ранг). Всего ~125 рангов.
export const ATLAS_NODES: AtlasNodeDef[] = [
  // — Ветка УРОНА —
  { id: "d1", branch: "dmg", name: "Клинок", icon: "sword", max: 5, mods: { dmgPct: 2 }, desc: "+2% урона за ранг" },
  { id: "d2", branch: "dmg", name: "Глаз охотника", icon: "target", max: 5, mods: { crit: 2.5 }, desc: "крит +2.5% от базы за ранг" },
  { id: "d3", branch: "dmg", name: "Смертоносность", icon: "skull", max: 5, mods: { critDmg: 10 }, desc: "+10% крит. урона за ранг" },
  { id: "d4", branch: "dmg", name: "Жажда боя", icon: "bolt", max: 5, mods: { dmgPct: 1.4, crit: 2.5 }, desc: "+1.4% урона и крит +2.5% от базы за ранг" },
  { id: "d5", branch: "dmg", name: "Закалённая сталь", icon: "gear", max: 4, mods: { dmgPct: 2.5 }, desc: "+2.5% урона за ранг" },
  { id: "d6", branch: "dmg", name: "Точный расчёт", icon: "bow", max: 4, mods: { crit: 10, critDmg: 8 }, desc: "крит +10% от базы и +8% крит. урона за ранг" },
  { id: "d7", branch: "dmg", name: "Пробой брони", icon: "sword", max: 5, mods: { armorPen: 1.6 }, desc: "+1.6% пробивания брони за ранг" },
  { id: "d8", branch: "dmg", name: "Раскол магии", icon: "wand", max: 5, mods: { magicPen: 1.6 }, desc: "+1.6% пробивания магии за ранг" },
  { id: "d9", branch: "dmg", name: "Разгон", icon: "bolt", max: 4, mods: { as: 1.2 }, desc: "+1.2% скорости атаки за ранг" },
  // — Ветка ВЫЖИВАНИЯ —
  { id: "l1", branch: "life", name: "Крепкая плоть", icon: "heart", max: 5, mods: { hpPct: 2 }, desc: "+2% макс. HP за ранг" },
  { id: "l2", branch: "life", name: "Крепкая броня", icon: "shield", max: 5, mods: { armor: 3 }, desc: "+3 брони за ранг" },
  { id: "l3", branch: "life", name: "Регенерация", icon: "drop", max: 5, mods: { regen: 0.12 }, desc: "+0.12% регена HP за ранг" },
  { id: "l4", branch: "life", name: "Живучесть", icon: "heart", max: 5, mods: { hpPct: 1.4, armor: 2 }, desc: "+1.4% HP и +2 брони за ранг" },
  { id: "l5", branch: "life", name: "Несокрушимость", icon: "stone", max: 4, mods: { hpPct: 2.5 }, desc: "+2.5% макс. HP за ранг" },
  { id: "l6", branch: "life", name: "Стоик", icon: "shield", max: 4, mods: { armor: 4, regen: 0.1 }, desc: "+4 брони и +0.1% регена за ранг" },
  { id: "l7", branch: "life", name: "Закалка", icon: "shield", max: 5, mods: { resist: 2.5 }, desc: "+2.5% сопротивления за ранг" },
  { id: "l8", branch: "life", name: "Второе дыхание", icon: "drop", max: 4, mods: { hpPct: 1, regen: 0.15 }, desc: "+1% HP и +0.15% регена за ранг" },
  // — Ветка ФАРМА —
  { id: "g1", branch: "loot", name: "Алчность", icon: "coin", max: 5, mods: { goldPct: 2.5 }, desc: "+2.5% золота за ранг" },
  { id: "g2", branch: "loot", name: "Удача", icon: "clover", max: 5, mods: { luck: 2 }, desc: "+2 удачи за ранг" },
  { id: "g3", branch: "loot", name: "Опыт", icon: "book", max: 5, mods: { xpPct: 1.8 }, desc: "+1.8% опыта за ранг" },
  { id: "g4", branch: "loot", name: "Сборщик", icon: "bag", max: 5, mods: { goldPct: 1.4, luck: 1.2 }, desc: "+1.4% золота и +1.2 удачи за ранг" },
  { id: "g5", branch: "loot", name: "Магнит монет", icon: "coin", max: 4, mods: { goldPct: 3 }, desc: "+3% золота за ранг" },
  { id: "g6", branch: "loot", name: "Находчивость", icon: "clover", max: 4, mods: { luck: 2.5, xpPct: 1.2 }, desc: "+2.5 удачи и +1.2% опыта за ранг" },
  { id: "g7", branch: "loot", name: "Мародёр", icon: "bag", max: 5, mods: { luck: 1.5, goldPct: 1 }, desc: "+1.5 удачи и +1% золота за ранг" },
  { id: "g8", branch: "loot", name: "Трофей", icon: "coin", max: 4, mods: { goldPct: 1.5, xpPct: 1 }, desc: "+1.5% золота и +1% опыта за ранг" },
];
export const ATLAS_BRANCHES: { id: "dmg" | "life" | "loot"; name: string; icon: string; color: string }[] = [
  { id: "dmg", name: "Урон", icon: "sword", color: "#ff6b3d" },
  { id: "life", name: "Выживание", icon: "heart", color: "#4ade80" },
  { id: "loot", name: "Фарм", icon: "coin", color: "#f0b429" },
];

/**
 * Потолок уровней Пути и очков Атласа за уровни героя. Вместе HERO_ATLAS_CAP +
 * PATH_LEVEL_CAP = 84 очка, а рангов в дереве 116: закрыть всё нельзя, и выбор
 * ветки снова решает. Финиш месяца — это собранная под свой билд половина дерева,
 * а не «прокачано всё».
 */
export const PATH_LEVEL_CAP = 60;
export const HERO_ATLAS_CAP = 24;
// 620, а не 120: Путь — это вторая половина месяца. С прежней базой 60-й ранг
// Пути стоил 10.9М опыта, что при доходе фермы ~3М в сутки означало «Атлас
// закрыт на 15-е сутки» — раньше, чем игрок успевал дойти до потолка уровня и
// пересобрать билд (замер симулятора: путь 60 и атлас 84 к 15-м суткам, дальше
// играть было не во что). 620 даёт ~26М: финиш Атласа на 25-е сутки.
export const pathXpNeed = (lvl: number) => Math.round(620 * Math.pow(lvl, 1.85));
/**
 * Цена СМЕНЫ восхождения. Первый выбор свободен: иначе «подобрать скилы под
 * бой» превращалось бы в бесплатный сброс 24 очков Атласа в любой момент.
 */
export const ATLAS_SWITCH_COST = 60;


/* ================= СЕТЫ ================= */
export interface SetDef {
  id: string; name: string; path: string | null; tier: number; color: string; icon: string;
  pieces: BaseSlot[];
  bias: StatKey[];
  bonuses: { need: number; mods: Partial<Record<StatKey, number>> }[];
}
export const SETS: SetDef[] = [
  {
    id: "dawn", name: "Рассвет Аркана", path: "arcan", tier: 1, color: "#4cc3ff", icon: "star",
    pieces: ["weapon", "helm", "amulet", "armor", "ring"], bias: ["dmgPct", "crit", "xpPct", "critDmg"],
    bonuses: [
      { need: 2, mods: { dmgPct: 6 } },
      { need: 3, mods: { crit: 6, xpPct: 5 } },
      { need: 5, mods: { dmgPct: 10, critDmg: 30 } },
    ],
  },
  {
    id: "huntset", name: "Дикая Охота", path: "hunt", tier: 1, color: "#4ade80", icon: "arrows",
    pieces: ["weapon", "gloves", "boots", "helm", "ring"], bias: ["as", "crit", "dmgPct", "critDmg"],
    bonuses: [
      { need: 2, mods: { as: 6 } },
      { need: 3, mods: { crit: 8, dmgPct: 4 } },
      { need: 5, mods: { as: 8, critDmg: 26 } },
    ],
  },
  {
    id: "grave", name: "Хранитель Могил", path: "curse", tier: 2, color: "#c084fc", icon: "skull",
    pieces: ["weapon", "helm", "armor", "amulet", "boots"], bias: ["critDmg", "crit", "dmgPct", "armor"],
    bonuses: [
      { need: 2, mods: { critDmg: 22 } },
      { need: 3, mods: { crit: 8, dmgPct: 5 } },
      { need: 5, mods: { critDmg: 40, dmgPct: 8 } },
    ],
  },
  {
    id: "rabbit", name: "Лапа Кролика", path: "beast", tier: 2, color: "#f0b429", icon: "clover",
    pieces: ["gloves", "boots", "amulet", "ring", "helm"], bias: ["luck", "goldPct", "xpPct", "crit"],
    bonuses: [
      { need: 2, mods: { luck: 10 } },
      { need: 3, mods: { goldPct: 8, xpPct: 5 } },
      { need: 5, mods: { luck: 16, goldPct: 10 } },
    ],
  },
  {
    id: "feast", name: "Кровавый Пир", path: "flesh", tier: 3, color: "#ff6b8d", icon: "fang",
    pieces: ["weapon", "armor", "gloves", "ring", "amulet"], bias: ["hp", "dmgPct", "armor", "hpPct"],
    bonuses: [
      { need: 2, mods: { hpPct: 8 } },
      { need: 3, mods: { dmgPct: 7, regen: 0.6 } },
      { need: 5, mods: { hpPct: 12, dmgPct: 10 } },
    ],
  },
  {
    id: "idol", name: "Золотой Идол", path: null, tier: 3, color: "#ffd166", icon: "coin",
    pieces: ["amulet", "ring", "boots", "helm"], bias: ["goldPct", "luck", "xpPct", "crit"],
    bonuses: [
      { need: 2, mods: { goldPct: 10 } },
      { need: 3, mods: { luck: 12, xpPct: 5 } },
      { need: 4, mods: { goldPct: 16, luck: 14 } },
    ],
  },
  {
    id: "starweave", name: "Звёздный Ткач", path: "arcan", tier: 4, color: "#7ee8d6", icon: "spark",
    pieces: ["weapon", "amulet", "ring", "helm", "armor", "boots"], bias: ["xpPct", "dmgPct", "crit", "critDmg"],
    bonuses: [
      { need: 2, mods: { xpPct: 9 } },
      { need: 4, mods: { dmgPct: 8, crit: 8 } },
      { need: 6, mods: { xpPct: 14, dmgPct: 11, critDmg: 32 } },
    ],
  },
  {
    id: "bonecrown", name: "Костяная Корона", path: "curse", tier: 4, color: "#e8e2d0", icon: "crown",
    pieces: ["helm", "armor", "weapon", "gloves", "ring"], bias: ["crit", "armor", "hp", "hpPct"],
    bonuses: [
      { need: 2, mods: { armor: 20 } },
      { need: 3, mods: { crit: 10, hpPct: 6 } },
      { need: 5, mods: { critDmg: 34, armor: 26, hpPct: 8 } },
    ],
  },
  {
    id: "ironoath", name: "Железная Клятва", path: "flesh", tier: 2, color: "#9aa4b2", icon: "shield",
    pieces: ["armor", "helm", "gloves", "boots"], bias: ["armor", "hp", "regen", "hpPct"],
    bonuses: [
      { need: 2, mods: { armor: 16 } },
      { need: 3, mods: { hpPct: 6, regen: 0.4 } },
      { need: 4, mods: { armor: 24, hpPct: 8 } },
    ],
  },
  {
    id: "wildfang", name: "Клык Пустоши", path: "hunt", tier: 3, color: "#e0a34e", icon: "fang",
    pieces: ["weapon", "gloves", "boots", "ring"], bias: ["dmg", "as", "critDmg", "crit"],
    bonuses: [
      { need: 2, mods: { dmgPct: 6 } },
      { need: 3, mods: { as: 6, crit: 6 } },
      { need: 4, mods: { dmgPct: 10, critDmg: 32 } },
    ],
  },
];
export const SET_PIECE_NAMES: Record<BaseSlot, string> = {
  weapon: "Клык", helm: "Венец", amulet: "Оберег", armor: "Панцирь",
  gloves: "Хват", boots: "Поступь", ring: "Печать",
};
export const setPoolForTier = (tier: number): SetDef[] => SETS.filter(x => x.tier <= tier);

/* ================= ПАТИ-ПОДЗЕМЕЛЬЯ ================= */
export interface DungeonDef {
  tier: number; name: string; desc: string; bossKey: string;
  minLevel: number; needWins: number;
}
export const DUNGEONS: DungeonDef[] = [
  { tier: 1, name: "Погребок Шёпотов", desc: "Тихое место. Слишком тихое", bossKey: "treant", minLevel: 12, needWins: 0 },
  { tier: 2, name: "Костехранилище", desc: "Скелеты хранят тут не только кости", bossKey: "boneTyrant", minLevel: 18, needWins: 2 },
  { tier: 3, name: "Логово Атамана", desc: "Шлык дома. И он не один", bossKey: "ataman", minLevel: 25, needWins: 5 },
  { tier: 4, name: "Разлом Эха", desc: "Эхо здесь отвечает первым", bossKey: "devourer", minLevel: 32, needWins: 9 },
  { tier: 5, name: "Сердце Бездны", desc: "Финальная точка маршрута. Пока что", bossKey: "voidmaw", minLevel: 40, needWins: 14 },
];
export const PARTY_TICKETS_DAILY = 3;
// Рекламная попытка позволяет превысить дневную выдачу: 3 бесплатно + 2 ролика по +1.
export const PARTY_TICKETS_MAX = PARTY_TICKETS_DAILY + 2;
export const PARTY_TIME = 60; // сек на убийство босса
// Щедрость экспедиции на день. Экспедиция I бесплатна и не имеет ключа, поэтому
// без лимита она превращалась в кнопку: замер 24ч дал 992 забега и 12.8к осколков
// при полной стоимости Алтаря ~10.8к. После лимита награды режутся, забег остаётся
// доступным — наказывать за игру нельзя, обесценивать прогресс — можно.
export const EXP_DAILY_FULL = 15;
// После лимита забег всё ещё можно проходить, но осколки почти перестают капать:
// при 0.15 симулятор выдал 64к осколков за неделю (720 забегов в сутки), и Алтарь
// выгорал ко вторму дню.
export const EXP_DAILY_SOFT = 0.05;
export const MATE_NAMES = [
  "Борода из Бряцании", "Тихоня Лю", "Сэр Швабра", "Матушка Гроза",
  "Хмырь", "Дон Кихот 2.0", "Ведьмочка Чуча", "Капитан Очевидность",
];

export const LOGIN_REWARDS = [
  { gold: 500, gems: 5, potions: 2 },
  { gold: 1200, gems: 10, potions: 2 },
  { gold: 2500, gems: 15, potions: 3 },
  { gold: 5000, gems: 25, potions: 4 },
  { gold: 9000, gems: 40, potions: 5 },
  { gold: 15000, gems: 60, potions: 7 },
  { gold: 30000, gems: 150, potions: 10 },
] as const;
/* ================= ЕЖЕДНЕВКИ И ЕЖЕНЕДЕЛЬНИКИ ================= */
export const DAILIES: QuestDef[] = [
  { id: "d1", title: "Ежедневная зачистка", desc: "Победи 100 врагов сегодня", metric: "dkills", target: 100, reward: { gold: 250 }, flavor: "" },
  { id: "d2", title: "Охота на главаря", desc: "Победи 1 босса сегодня", metric: "dbosses", target: 1, reward: { gems: 5, tokens: 1 }, flavor: "" },
  { id: "d3", title: "Золотая лихорадка", desc: "Заработай 2000 золота сегодня", metric: "dgold", target: 2000, reward: { gems: 3 }, flavor: "" },
  { id: "d4", title: "Запасливый", desc: "Собери 25 ресурсов сегодня", metric: "dres", target: 25, reward: { gold: 300 }, flavor: "В чулане всегда есть место для ещё одной кучки хлама." },
];

export const WEEKLIES: QuestDef[] = [
  { id: "w1", title: "Неделя зачистки", desc: "Победи 500 врагов за неделю", metric: "wkills", target: 500, reward: { gold: 1500, gems: 15 }, flavor: "Гильдия объявила тотальную зачистку. Слизни создают профсоюз." },
  { id: "w2", title: "Гроза главарей", desc: "Победи 5 боссов за неделю", metric: "wbosses", target: 5, reward: { gems: 30, tokens: 2 }, flavor: "Пять голов — пять наград. Боссы скидываются на адвоката." },
  { id: "w3", title: "Скиллодром", desc: "Примени навыки 100 раз за неделю", metric: "wcasts", target: 100, reward: { gold: 1000, gems: 10 }, flavor: "Кнопки стёрлись до дыр. Это считается за кардио." },
  { id: "w4", title: "Кладовщик", desc: "Собери 150 ресурсов за неделю", metric: "wres", target: 150, reward: { gold: 1500, gems: 15 }, flavor: "Склад ломится. Инвентаризация отменяется на неопределённый срок." },
];

/* ================= ДОСКА КОНТРАКТОВ =================
 * Дейлики/недельники выше считаются тем, что герой и так делает, пока стоит на
 * ферме: «убей 100» закрывается само, пока открыт экран. Контракты другой
 * формы — они тянут в систему, которую игрок обычно обходит: Пати, Мастерскую,
 * заточку, дуэли, Портал, экспедиции. Набор на день не случайный, а вытянутый
 * из пула по дате и сиду сейва, поэтому игрок знает цель заранее и может
 * спланировать вечер — но завтра на доске другие контракты.
 *
 * Нужен `need`: контракт обязан быть выполним. Кровь с Портала у игрока без
 * четвёртого акта — не сложность, а обман.
 */
export interface ContractReward {
  gold?: number; gems?: number; tokens?: number;
  shards?: number; blood?: number; potions?: number;
}
export interface ContractDef {
  id: string;
  period: "daily" | "weekly";
  /** Система, без которой контракт не выполняется (id фичи из UNLOCK). */
  need?: string;
  /** 1 — быстрый, 2 — требует режима, 3 — эндшпиль. */
  tier: 1 | 2 | 3;
  title: string; desc: string; metric: string; target: number;
  reward: ContractReward; flavor: string;
}

export const CONTRACT_POOL: ContractDef[] = [
  // — Ярус 1: доступен с первого акта, закрывается за один вечер —
  { id: "c_boss3", period: "daily", tier: 1, title: "Три головы", desc: "Победи 3 боссов сегодня", metric: "dbosses", target: 3,
    reward: { gold: 1500, gems: 4 }, flavor: "Боссы — единственные твари, которые приходят на зов лично." },
  { id: "c_res80", period: "daily", tier: 1, title: "Заготовки", desc: "Собери 80 ресурсов сегодня", metric: "dres", target: 80,
    reward: { gold: 1200, shards: 25 }, flavor: "Чулан, набитый доверху, — тоже план." },
  { id: "c_items12", period: "daily", tier: 1, title: "Руки-лопаты", desc: "Подними 12 предметов сегодня", metric: "ditems", target: 12,
    reward: { gold: 1000, potions: 2 }, flavor: "Каждый предмет когда-нибудь станет чьим-то легендарным." },
  { id: "c_zone2", period: "daily", tier: 1, title: "Два прохода", desc: "Зачисти 2 зоны сегодня", metric: "dzone", target: 2,
    reward: { gold: 1500, gems: 3 }, flavor: "Один проход — случайность. Два — уже маршрут." },
  { id: "c_gold12k", period: "daily", tier: 1, title: "Тяжёлый день", desc: "Заработай 12 000 золота сегодня", metric: "dgold", target: 12_000,
    reward: { gold: 2500, gems: 3 }, flavor: "Считается только то, что не ушло в лавку." },

  // — Ярус 2: второй акт и его системы — Пати, Мастерская, дуэли, экспедиции —
  { id: "c_exp5", period: "daily", tier: 2, title: "Пять экспедиций", desc: "Заверши 5 экспедиций сегодня", metric: "dexp", target: 5,
    reward: { shards: 60, gold: 3000 }, flavor: "Двадцать волн и выход. Тренировка на характер." },
  { id: "c_party1", period: "daily", tier: 2, need: "party", title: "Рейд втроём", desc: "Победи в 1 пати-подземелье", metric: "dparty", target: 1,
    reward: { shards: 50, gems: 6, tokens: 1 }, flavor: "В одиночку босс не умирает, он только соглашается." },
  { id: "c_craft2", period: "daily", tier: 2, need: "craft", title: "Мастерская", desc: "Выполни 2 заказа в Мастерской", metric: "dcraft", target: 2,
    reward: { shards: 45, gold: 3000 }, flavor: "Крафт — это когда удача перестаёт быть единственным Plan A." },
  { id: "c_forge3", period: "daily", tier: 2, title: "Точильня", desc: "Получи 3 уровня заточки слотов", metric: "dforge", target: 3,
    reward: { shards: 55 }, flavor: "Кузнец берёт дорого. Кузнец прав." },
  { id: "c_duel2", period: "daily", tier: 2, need: "duel", title: "Две дуэли", desc: "Выиграй 2 дуэли сегодня", metric: "dduels", target: 2,
    reward: { gems: 8, tokens: 2 }, flavor: "Побеждает тот, у кого меньше зелий и больше наглости." },
  { id: "c_gold30k", period: "daily", tier: 2, title: "Золотой день", desc: "Заработай 30 000 золота сегодня", metric: "dgold", target: 30_000,
    reward: { gems: 5, shards: 35 }, flavor: "Ферма окупается только на второй день." },

  // — Ярус 3: четвёртый акт и выше — Портал, кровь, эндшпильные счётчики —
  { id: "c_portal1", period: "daily", tier: 3, need: "portal", title: "Глубина", desc: "Пройди 1 глубину Портала", metric: "dportal", target: 1,
    reward: { blood: 1, shards: 80, gems: 8 }, flavor: "Лифта нет. Есть только лестница и выбор — спрыгивать или нет." },
  { id: "c_bloodfarm", period: "daily", tier: 3, title: "Кровь на повторе", desc: "Добудь 2 крови на повторных зачистках", metric: "dbloodfarm", target: 2,
    reward: { blood: 1, gems: 6 }, flavor: "Старая зона всё ещё платит — просто платит тише." },
  { id: "c_zone4", period: "daily", tier: 3, title: "Четыре зачистки", desc: "Зачисти 4 зоны сегодня", metric: "dzone", target: 4,
    reward: { shards: 90, gems: 8 }, flavor: "Маршрут дня: четыре двери, четыре ключа." },
  { id: "c_boss6", period: "daily", tier: 3, title: "Шесть голов", desc: "Победи 6 боссов сегодня", metric: "dbosses", target: 6,
    reward: { shards: 70, gems: 8 }, flavor: "Профсоюз боссов подал на игру в суд." },
  { id: "c_items40", period: "daily", tier: 3, title: "Сорок кусков", desc: "Подними 40 предметов сегодня", metric: "ditems", target: 40,
    reward: { shards: 80, potions: 3 }, flavor: "Рюкзак кончится первым. Это нормально." },

  // — Недельная доска: цели в семь раз длиннее, награда тоже —
  { id: "w_c_kill3k", period: "weekly", tier: 1, title: "Тысяча и одна", desc: "Победи 3 000 врагов за неделю", metric: "wkills", target: 3_000,
    reward: { gold: 6000, gems: 25, shards: 120 }, flavor: "Счётчик побед просит надбавку за счётчик побед." },
  { id: "w_c_boss15", period: "weekly", tier: 1, title: "Пятнадцать голов", desc: "Победи 15 боссов за неделю", metric: "wbosses", target: 15,
    reward: { gems: 30, tokens: 3, shards: 150 }, flavor: "Пятнадцать трофеев — уже не охота, а расписание." },
  { id: "w_c_gold200k", period: "weekly", tier: 1, title: "Казна", desc: "Заработай 200 000 золота за неделю", metric: "wgold", target: 200_000,
    reward: { gems: 25, shards: 150 }, flavor: "Золото не пахнет, а лежит." },
  { id: "w_c_items200", period: "weekly", tier: 1, title: "Двести кусков", desc: "Подними 200 предметов за неделю", metric: "witems", target: 200,
    reward: { gold: 5000, gems: 20, shards: 130 }, flavor: "Инвентаризация перенесена на следующий век." },
  { id: "w_c_exp40", period: "weekly", tier: 2, need: "run", title: "Сорок экспедиций", desc: "Заверши 40 экспедиций за неделю", metric: "wexp", target: 40,
    reward: { shards: 300, gems: 20 }, flavor: "Экспедиция — это марафон, где финиш каждый раз новый." },
  { id: "w_c_portal5", period: "weekly", tier: 3, need: "portal", title: "Пять глубин", desc: "Пройди 5 глубин Портала за неделю", metric: "wportal", target: 5,
    reward: { blood: 2, shards: 250, gems: 30 }, flavor: "Глубина не измеряется метрами. Только кровью." },
  { id: "w_c_party6", period: "weekly", tier: 2, need: "party", title: "Шесть рейдов", desc: "Победи в 6 пати-подземельях за неделю", metric: "wparty", target: 6,
    reward: { shards: 200, tokens: 4 }, flavor: "Шесть раз втроём — это уже отряд, а не случайные люди." },
  { id: "w_c_forge12", period: "weekly", tier: 2, title: "Двенадцать рангов", desc: "Подними 12 уровней заточки за неделю", metric: "wforge", target: 12,
    reward: { shards: 220, gems: 20 }, flavor: "Искры, камень и терпение. В этом порядке." },
  { id: "w_c_duel10", period: "weekly", tier: 2, need: "duel", title: "Десять дуэлей", desc: "Выиграй 10 дуэлей за неделю", metric: "wduels", target: 10,
    reward: { gems: 40, tokens: 4, shards: 180 }, flavor: "Десять побед — уже репутация. Одиннадцать — привычка." },
];

/** Сколько контрактов на доске: дневная — 4, недельная — 3. */
export const CONTRACT_DAILY_COUNT = 4;
export const CONTRACT_WEEKLY_COUNT = 3;
/** Досягнутый акт → максимальный ярус контракта на доске. */
export const CONTRACT_TIER_BY_REACH: [number, 1 | 2 | 3][] = [[0, 1], [2, 2], [4, 3]];
/** За весь закрытый дневной набор — награда сверху, чтобы доска была планом, а не списком. */
export const CONTRACT_BOARD_BONUS: ContractReward = { gems: 10, shards: 60, tokens: 1 };
export const CONTRACT_WEEK_BONUS: ContractReward = { gems: 40, shards: 300, potions: 5 };

/* ================= ЛЕТОПИСЬ =================
 * Постоянный трек прогресса. В отличие от квестов и ачивок (золото и кристаллы)
 * каждая запись выдаёт вечный мод в слоях «% увеличено» — то есть то, что
 * переживает сброс и не зависит от удачи с лутом. Рассчитана на месяц активной
 * игры: пять книг, между ними всегда есть куда расти, даже когда зоны закрыты,
 * а уровень упёрся в потолок.
 */
export interface JournalDef {
  id: string; book: number; title: string; desc: string; metric: string; target: number;
  /** вечные моды: для crit/critDmg это «% увеличено», остальные — как в статах */
  mods?: Partial<Record<StatKey, number>>;
  bonus?: { potions?: number; shards?: number; blood?: number; gems?: number };
  flavor: string;
}

/**
 * Дно Портала. Лестница обязана кончаться: цена боя в забеге растёт только до
 * ~19-й глубины (spawnRunEnemy: pull упирается в 0.6), а награда и уровень твари
 * росли бы бесконечно, и престиж платит эссенцией за каждую пройденную глубину
 * раз в сутки. Без потолка за 8 суток активный игрок доходил до 59-й (замер) — то
 * есть «Дно» в Летописи ничего не значило, а лестница переставала быть лестницей.
 * 20 — верхняя ступень, до которой цена боя ещё реально растёт.
 */
export const PORTAL_MAX_DEPTH = 20;

export const JOURNAL_BOOKS = [
  { book: 1, name: "Книга I. Дорожная пыль", color: "#7dc95e" },
  { book: 2, name: "Книга II. Закройщик", color: "#e0a34e" },
  { book: 3, name: "Книга III. Экспедиции", color: "#4cc3ff" },
  { book: 4, name: "Книга IV. Кровь демона", color: "#ff6b8d" },
  { book: 5, name: "Книга V. Трон Пустоты", color: "#9b7bd8" },
];

export const JOURNAL: JournalDef[] = [
  // — Книга I: первые два дня, чтобы игрок увидел сам механизм —
  { id: "j11", book: 1, title: "Первая сотня", desc: "Победи 100 врагов", metric: "kills", target: 100,
    mods: { dmgPct: 10 }, flavor: "Слизни ещё не знают, что их посчитали." },
  { id: "j12", book: 1, title: "Головы в ряд", desc: "Победи 3 боссов", metric: "bosses", target: 3,
    mods: { hpPct: 10 }, flavor: "Три трофея. Гильдия требует четвёртый, но мы-то знаем цену." },
  { id: "j13", book: 1, title: "Меткость", desc: "100 критических ударов", metric: "crits", target: 100,
    mods: { crit: 5 }, flavor: "Попадать в слабое место — тоже талант. Mostly." },
  { id: "j14", book: 1, title: "Инвентарь коллекционера", desc: "Подними 25 предметов", metric: "items", target: 25,
    mods: { luck: 10 }, flavor: "Половина этого хлама продастся, остальное заведёт себе дом." },
  { id: "j15", book: 1, title: "Дойти до конца леса", desc: "Зачисти 1 зону до конца", metric: "clears", target: 1,
    mods: { dmgPct: 8, hpPct: 8 }, flavor: "Лес остался позади. Он об этом ещё пожалеет." },

  // — Книга II: зачистка зон, середина первой недели —
  { id: "j21", book: 2, title: "Тысяча и один удар", desc: "Победи 1000 врагов", metric: "kills", target: 1000,
    mods: { dmgPct: 15 }, flavor: "Счётчик побед пора выносить на отдельный экран." },
  { id: "j22", book: 2, title: "Ремесленник", desc: "Зачисти зоны 3 раза", metric: "clears", target: 3,
    mods: { as: 12 }, flavor: "Третий проход делается уже без карты." },
  { id: "j23", book: 2, title: "Жилет и сталь", desc: "Получи 5 уровней заточки слотов", metric: "slotLevels", target: 5,
    mods: { armor: 20 }, flavor: "Кузнец берёт дорого. Кузнец прав." },
  { id: "j24", book: 2, title: "Алтарь голоден", desc: "10 купленных модификаторов Алтаря", metric: "altar", target: 10,
    mods: { dmgPct: 12, xpPct: 15 }, flavor: "Осколки уходят в камень. Камень молчит." },
  { id: "j25", book: 2, title: "Двенадцать голов", desc: "Победи 12 боссов", metric: "bosses", target: 12,
    mods: { critDmg: 25 }, flavor: "Боссы начинают собираться в профсоюз." },

  // — Книга III: экспедиции и руны, вторая неделя —
  { id: "j31", book: 3, title: "Снаряжение в дорогу", desc: "Пройди 2 этапа Экспедиции", metric: "tier", target: 2,
    mods: { hpPct: 15 }, flavor: "Чем глубже, тем меньше света и больше наград." },
  { id: "j32", book: 3, title: "Первый победный поход", desc: "Закончи 5 экспедиций", metric: "runWins", target: 5,
    mods: { dmgPct: 15, luck: 10 }, flavor: "Вынести все двадцать волн и не потерять зелья — искусство." },
  { id: "j33", book: 3, title: "Каменная работа", desc: "Набери 6 уровней заточки слотов", metric: "slotLevels", target: 6,
    mods: { crit: 6 }, flavor: "Точильный камень не делает сильнее. Он делает ровнее." },
  { id: "j34", book: 3, title: "Ветка в крови", desc: "30 рангов узлов Атласа", metric: "atlas", target: 30,
    mods: { crit: 8, critDmg: 20 }, flavor: "Атлас не карта. Это обещание." },
  { id: "j35", book: 3, title: "Триумвират", desc: "Победи 3 пати-подземелья", metric: "partyWins", target: 3,
    mods: { goldPct: 20, xpPct: 20 }, flavor: "Втроем и умирать веселее." },

  // — Книга IV: портал и престиж, третья неделя —
  { id: "j41", book: 4, title: "Капля за каплей", desc: "Добудь 60 крови демона", metric: "blood", target: 60,
    mods: { dmgPct: 18 }, flavor: "Кровь демона пахнет серой и дорогим лутом." },
  { id: "j42", book: 4, title: "Портал открыт", desc: "Пройди 10 глубин Портала", metric: "portal", target: 10,
    mods: { hpPct: 20, armor: 25 }, flavor: "За порталом никто не вежлив." },
  { id: "j43", book: 4, title: "Первый сброс", desc: "Соверши 1 престиж", metric: "prestige", target: 1,
    mods: { dmgPct: 10, hpPct: 10, xpPct: 25 }, flavor: "Начать заново — но уже с эссенцией в кармане." },
  { id: "j44", book: 4, title: "Сет из Бездны", desc: "Добудь 25 предметов сета", metric: "setPieces", target: 25,
    mods: { critDmg: 30 }, flavor: "Двадцать пять штук. Девятая всё ещё там, в темноте." },
  { id: "j45", book: 4, title: "Пятеро ушедших", desc: "5 сбросов прогресса", metric: "prestige", target: 5,
    mods: { dmgPct: 20, as: 15 }, flavor: "Каждый сброс оставляет сверху тоньше слой." },

  // — Книга V: эндгейм, четвёртая неделя и дальше —
  { id: "j51", book: 5, title: "Последний этап", desc: "Пройди 7 этапов Экспедиции", metric: "tier", target: 7,
    mods: { dmgPct: 25, crit: 10 }, flavor: "Выше только потолок." },
  { id: "j52", book: 5, title: "Дно", desc: `Пройди Портал до дна — ${PORTAL_MAX_DEPTH} глубин`, metric: "portal", target: PORTAL_MAX_DEPTH,
    mods: { hpPct: 25, critDmg: 35 }, flavor: "На этой глубине свет не нужен: там всё равно ничего нет." },
  { id: "j53", book: 5, title: "Камень Бога", desc: "Пробуди и прокачай Камень Бога до 40", metric: "godstone", target: 40,
    mods: { dmgPct: 20, luck: 25 }, flavor: "Камень спорит с богами и понемногу выигрывает." },
  { id: "j54", book: 5, title: "Бестиарий закрыт", desc: "Отметь 15 уникальных монстров", metric: "bestiary", target: 15,
    mods: { crit: 8, xpPct: 25 }, flavor: "Теперь про них можно писать книги. Мы уже пишем." },
  { id: "j55", book: 5, title: "Трон", desc: "Зачисти Трон Пустоты", metric: "clears", target: 24,
    mods: { dmgPct: 30, hpPct: 30, as: 20 }, flavor: "Трон был занят. Теперь свободен. Недолго." },
];

/** Сколько полных XP-зачисток зоны даёт полный опыт (дальше зона — лут и золото). */
export const ZONE_FULL_CLEARS = 3;
export const ZONE_REPLAY_XP = 0.15;

/**
 * Ферма за забитым боссом — кольцо, а не лестница: счётчик волн возвращается на
 * FARM_LOOP_START, доходя до FARM_LOOP_END (в Бездне кольцо длиннее). Награда с
 * моба считается по полосе из десяти волн, поэтому числа выше 20 ничего не
 * давали, зато сложность продолжала расти: замер — волна 13 170 к 30-м суткам.
 */
export const FARM_LOOP_START = 11;
export const FARM_LOOP_END = 20;
export const FARM_LOOP_END_ABYSS = 40;

/**
 * Стартовый уровень мобов зоны; волна добавляет свой номер −1. Девять зон на
 * 80-м потолке героя — это шаг в шесть уровней плюс кольцо фермы (до 19-й волны,
 * в Бездне до 40-й), а после Трона опыт всё равно уходит в Путь.
 */
export const ZONE_MOB_LEVEL = [1, 7, 13, 19, 25, 31, 37, 43, 49];

/**
 * Опыт с моба режется по разнице уровней — как в PoE: зона, которую герой
 * перерос, перестаёт качать. Без этого автобой даёт ~38 000 убийств в сутки на
 * любой глубине, и доход опыта оказывался почти плоским: 1.3-2.8М в день с
 * первого же суток (замер: 60-й уровень на 7-й день, Алтарь 40/53, Атлас 52).
 * Это ограничитель самой механики, а не очередной множитель: качает продвижение
 * по кампании (зона = 1 зачётный проход в сутки), а не часы простоя в кольце.
 */
export const XP_LEVEL_GAP = 2;
/** За каждый лишний уровень героя над мобом: −10% опыта. */
export const XP_LEVEL_CUT = 0.1;
/** Пол: перерощенная зона всё ещё даёт лут, золото и осколки. */
export const XP_LEVEL_FLOOR = 0.08;
/**
 * Пол на потолке уровней. Кампания доводит героя до 80-го, а самая глубокая
 * зона стоит на 49-м — без этой поправки «перерост» резал бы опыт до 8% ровно
 * там, где единственная оставшаяся лестница (Вечный Путь → очки Атласа) и должна
 * расти: замер 2.3 опыта с убийства вместо 14 на капе 60.
 */
export const PATH_XP_KEEP = 0.5;

/**
 * Потолок уровня героя: дальше опыт уходит в Путь (очки Атласа). Опытом потолок
 * недостижим (до 60-го нужно 27.6M, до 80-го — 97.9M при честном доходе ~0.25M
 * в сутки), поэтому пол уровня выдаёт цепочка квестов (см. CHAIN), а не кривая.
 */
export const MAX_HERO_LEVEL = 80;

/* ================= КАМПАНИЯ: ПОХОД =================
 * Акт — рамка для цепочки квестов (CHAIN) и источник наград и открытий вкладок.
 * Акт закрыт, когда сданы все его квесты цепочки, то есть по CHAIN_ACT_STEPS:
 * зачистки зон остались для престижа, Атласа и дневника, но темп задаёт цепочка.
 *
 * Отдельный источник правды для всего остального: вкладки и экраны смотрят в
 * UNLOCK, а не разбросаны по `if (level > N)`. Игрок видит четыре экрана в
 * первом акте и получает по одному новому за поход — это и есть то, чего
 * не хватало, когда все 19 сегментов «Ещё» были открыты с первой минуты.
 */
export interface ActDef {
  id: number;
  name: string;
  flavor: string;
  icon: string;
  /** Индексы зон акта. */
  zones: number[];
  reward: { gold?: number; gems?: number; shards?: number; blood?: number };
  /** id фич (вкладки nav и сегменты «Ещё»), которые открывает этот акт. */
  unlock: string[];
}

export const ACTS: ActDef[] = [
  {
    id: 1, name: "Прелый лес и Костяные пещеры", icon: "tree",
    flavor: "Грибы, слизни и первая могила. Классика жанра",
    zones: [0, 1],
    reward: { gold: 1500, gems: 20 },
    unlock: ["bestiary", "craft"],
  },
  {
    // Рогалик переехал сюда: до этого он открывался на 12-е сутки (акт IV), а
    // Экспедиция — главный источник осколков, то есть топ-система первой недели.
    id: 2, name: "Логово разбойников", icon: "bag",
    flavor: "Вход бесплатный. Выход — по тарифу",
    zones: [2],
    reward: { gold: 6000, gems: 30, shards: 200 },
    unlock: ["pet", "journal", "run"],
  },
  {
    id: 3, name: "Цитадель Пустоты", icon: "gate",
    flavor: "Здесь даже эхо говорит шёпотом",
    zones: [3],
    reward: { gold: 20_000, gems: 40, shards: 400 },
    unlock: ["atlas", "party"],
  },
  {
    id: 4, name: "Бездна и Разлом Эха", icon: "abyss",
    flavor: "Лифт не предусмотрен. И не будет",
    zones: [4, 5],
    // Кровь в награде: у Портала вход — капля, и открываться он должен вместе с
    // первой каплей, а не «когда-нибудь потом, если повезёт со стражей».
    reward: { gold: 60_000, gems: 60, shards: 800, blood: 2 },
    unlock: ["portal"],
  },
  {
    id: 5, name: "Сад Костей и Город Цепей", icon: "skeleton",
    flavor: "Цветёт всё. К сожалению. И каждый жилец на цепи",
    zones: [6, 7],
    reward: { gold: 180_000, gems: 90, shards: 1500, blood: 1 },
    unlock: ["base"],
  },
  {
    id: 6, name: "Трон Пустоты", icon: "crown",
    flavor: "Трон занят. Давно. Навсегда. Придётся освободить",
    zones: [8],
    reward: { gold: 500_000, gems: 150, shards: 3000, blood: 3 },
    unlock: ["prestige"],
  },
];

/**
 * Что и когда открывается. 0 = доступно сразу. Остальное открывает закрытие
 * акта с соответствующим id. Часть «вечных» систем упирается ещё и в уровень
 * (см. FEATURE_LEVELS): держать их открытыми с первой минуты — значит показать
 * новичку девятнадцать вкладок вместо игры.
 */
export const ALWAYS_UNLOCKED = [
  "campaign", "battle", "hero", "inv", "skills", "more",
  "quests", "shop", "guild", "chat", "duel", "social", "afk", "opt",
  "battlepass", "tournament", "guildboss", "event",
];

/** Римские для номеров актов — одна на весь интерфейс, чтобы «акт IV» везде совпадал. */
export const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

/**
 * Версия схемы разблокировок в meta сейва. Миграция дописывает открытые вкладки
 * только сейвам со старой версией: иначе новый аккаунт получал бы всё сразу.
 */
export const UNLOCK_SCHEMA = 2;

/**
 * Второй полюс разблокировки — уровень героя. Работает независимо от актов:
 * система открыта, когда пройдены оба условия. Актные фичи здесь не перечислены
 * намеренно: их пол (8/15/22/30/48/80) уже лежит в ACTS, и второй замок только
 * ломал бы обещание «сдал акт — получил фичу».
 *
 * Порядок подсказки: сначала деньги (лавка), потом свои (гильдия — на том же
 * полу, что и свершения: к акту I игрок уже знает, зачем ему чужой чат), затем
 * смысл (дуэли, пропуск) и только потом — чужие головы (ГВ, турнир).
 */
export const FEATURE_LEVELS: Record<string, number> = {
  shop: 5,        // до пятого уровня золото негде тратить, а зелье стоит 90
  ach: 8,         // свершения: до пола первого акта там нечего показывать
  guild: 8,       // гильдия = чат и свои боссы; к восьмому ур. игрок уже хочет, с кем поделиться лутом
  duel: 10,       // токены капают с дейликов, но без билта дуэль — лотерея
  event: 10,
  battlepass: 10,
  social: 16,
  guildboss: 24,  // требует гильдию и хоть какой-то урон
  tournament: 28, // рейтинг без экипировки = список тех, кто тебя бьёт
};

/** id вкладки/сегмента → номер акта, закрытие которого её открывает (0 — всегда). */
export const UNLOCK: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  for (const id of ALWAYS_UNLOCKED) map[id] = 0;
  for (const act of ACTS) for (const f of act.unlock) if (map[f] == null) map[f] = act.id;
  return map;
})();

/** Как называть открываемую систему на экране похода и в замке на вкладке. */
export const FEATURE_NAMES: Record<string, string> = {
  bestiary: "Бестиарий", craft: "Крафт", pet: "Питомец", journal: "Летопись",
  atlas: "Атлас", party: "Пати", run: "Рогалик", portal: "Портал",
  prestige: "Престиж", base: "База",
  quests: "Квесты", shop: "Лавка", ach: "Свершения", event: "Ивенты",
  duel: "Дуэли", guild: "Гильдия", guildboss: "Босс ГВ", battlepass: "Боевой пропуск",
  tournament: "Турнир", social: "Соцсети", afk: "Офлайн", chat: "Чат", opt: "Настройки",
};

/* ================= ЭНДГЕЙМ: ПОХОДЫ TIERS =================
 * За Троном Пустоты поход не кончается, а повторяется тирами: тот же проход зон
 * 1→9, то же кольцо фермы, только тварь жирнее и злее, а лут дороже. Это рефрейм
 * уже существующего цикла, а не новый режим: вторая лестница спорит с первой за то
 * же время игрока, и «ферма ради золота» остаётся единственной причиной сидеть.
 */
export const RAID_MAX_TIER = 20;
/** Сколько боссов зоны надо снять, чтобы зона засчиталась в текущем тире. */
export const RAID_ZONE_CLEARS = 3;
// Сложность растёт быстрее награды; характеристики врага не зависят от героя.
export const RAID_HP_MULT = 1.25;
export const RAID_DMG_MULT = 1.15;
export const RAID_GOLD_MULT = 1.12;
export const RAID_GOLD_CAP = 2;
// Кампания повышает уровень добычи только до своего предела 80.
export const RAID_ILVL_STEP = 4;
/**
 * Уровень моба поднимается на 4 за тир. Это не украшение: на капе героя зона
 * стоит на 49-м уровне, и без шага тира единственное, что растёт в эндгейме,
 * оставался множитель награды (см. PATH_XP_KEEP).
 */
export const RAID_LEVEL_STEP = 4;
/** Очки Бездны за ПЕРВОЕ прохождение тира. */
export const RAID_POINTS = 1;
/** Очки Бездны за сдачу акта: валюта эндгейма не должна начинаться с нуля. */
export const ACT_POINTS = 4;
/**
 * Тиры, которые игрок имеет право открыть за сутки. Сервер сверяет это с
 * возрастом аккаунта: без ограничения «поход» превращается в кнопку, а вместе с
 * ней и множитель лута.
 */
export const RAID_TIERS_PER_DAY = 1;

/** Индекс Бездны — единственная `endless` зона; дальше дороги её нет. */
export const ABYSS_ZONE = ZONES.findIndex(z => z.endless);

/**
 * Проходка в Бездну. Бездна была просто ещё одной зоной с самым длинным кольцом,
 * то есть лучший фарм в игре, доступный бесплатно; теперь спуск покупается проходкой,
 * которую роняет финальный босс похода. Тир 1 её не роняет — сначала надо
 * дойти до второго.
 */
export const ABYSS_PASS_MIN_TIER = 2;
export const ABYSS_PASS_CHANCE = 0.08;
export const ABYSS_PASS_PER_TIER = 0.03;
export const ABYSS_PASS_DAILY_CAP = 2;

/** Множители тира: тир 0 = никаких (обычная кампания/ферма), тир 1 = база. */
export function raidMods(tier: number): { hp: number; dmg: number; gold: number; lvl: number; ilvl: number } {
  const t = Math.max(0, Math.floor(tier) - 1);
  if (t <= 0) return { hp: 1, dmg: 1, gold: 1, lvl: 0, ilvl: 0 };
  return {
    hp: Math.pow(RAID_HP_MULT, t),
    dmg: Math.pow(RAID_DMG_MULT, t),
    gold: Math.min(RAID_GOLD_CAP, Math.pow(RAID_GOLD_MULT, t)),
    lvl: t * RAID_LEVEL_STEP,
    ilvl: t * RAID_ILVL_STEP,
  };
}

/** Шанс проходки с финального босса тира: 0 до второго тира, дальше 8% + 3%/тир. */
export function abyssPassChance(tier: number): number {
  if (tier < ABYSS_PASS_MIN_TIER) return 0;
  return Math.min(0.4, ABYSS_PASS_CHANCE + ABYSS_PASS_PER_TIER * tier);
}

/* ================= ЦЕПОЧКА КВЕСТОВ: РИТМ ПОХОДА =================
 * Хребет прогрессии вместо «зачисток в сутки». Шаг цепочки = одно задание:
 * убить столько-то конкретных тварей (плюс иногда метрика аккаунта — заточка,
 * точка предмета, касты). Сдал шаг — получил авторизованный пол уровня,
 * золото, искры, камни и, если шаг открывает зону, следующую ступень маршрута.
 *
 * Почему уровни выдаёт цепочка, а не опыт: кривая до 80-го уровня стоит 97.9M
 * опыта, а честный доход — ~0.25M в сутки (замер), то есть опытом потолок
 * недостижим в принципе. Убийства же дают 3–51 опыта: за всю цепочку их
 * накопилось бы тысячи, а не миллионы. Поэтому «получить опыт за квест» здесь
 * значит «получить уровень», и сервер авторизует его по сданным шагам.
 *
 * Темп: ~6 900 убийств на всю цепочку ≈ 5 часов активной игры (замер симулятором
 * 1 654 убийства в час). Цели считаются по пулу зоны: чтобы выбить T тварей одного
 * вида из N видов, нужно ≈ T·N убийств зоны, а каждая 10-я волна — босс (×10/9).
 */
export interface ChainGoal {
  /** Ключи тварей из MOBS. Цель считается по всем указанным видам вместе. */
  mobs?: string[];
  /** Метрика аккаунта (см. CHAIN_METRIC_LABELS) — без привязки к убийствам. */
  metric?: string;
  target: number;
}

/** Камни заточки, которые цепочка сыпет игроку: ключи из RESOURCES. */
export type ChainStone = "stone_common" | "stone_uncommon" | "stone_rare" | "stone_epic" | "stone_legendary";

/** Награда шага цепочки: материалы, которые выдаются при сдаче. */
export interface ChainReward {
  gold?: number;
  gems?: number;
  sparks?: number;
  potions?: number;
  stones?: Partial<Record<ChainStone, number>>;
}

export interface ChainQuestDef {
  id: string;
  /** Акт, к которому привязан шаг: рамка наград и открытий вкладок. */
  act: number;
  /** Зона, где живут цели шага: UI ведёт героя туда. */
  zone: number;
  /** Авторизованный пол уровня после сдачи шага. */
  level: number;
  title: string;
  /** Короткая подсказка, что именно от игрока хотят. */
  desc: string;
  flavor: string;
  goals: ChainGoal[];
  reward: ChainReward;
  /** Индекс зоны, которая открывается после сдачи шага (ступени маршрута). */
  openZone?: number;
}

export const CHAIN_METRIC_LABELS: Record<string, string> = {
  equippedCount: "предметов надето",
  casts: "заклинаний сотворено",
  slotLevels: "уровней заточки суммарно",
  itemPlus: "точка предмета",
};

/**
 * Цепочка — единственный источник уровней: сумма опыта до 80-го ≈ 98 млн, а убийство
 * даёт ничтожную их часть, поэтому шаг выдаёт пол уровня, а не опыт. Числа подобраны
 * замером восьми силов (tools/chain.sim.ts): быстрый игрок проходит все 48 шагов за
 * ~5,3 ч, то есть «до капа» — это сдача последнего шага.
 *
 * Главарей глубоких зон цепочка намеренно не ставит в ворота: у билда, который
 * оплачен самой цепочкой, около 300 dps, а Царица Пепла (Город Цепей) и Звездожор
 * (Трон Пустоты) — 14 264 и 21 893 HP. Такой шаг встал намертво и ломал темп,
 * поэтому Act V-VI считаются по выводу, а хранители остаются эндшпилем: Портал,
 * походы, престиж.
 */
export const CHAIN: ChainQuestDef[] = [
  /* ---- Акт I: Прелый лес и Костяные пещеры ---- */
  {
    id: "c1", act: 1, zone: 0, level: 3, title: "Первые показания",
    desc: "Слизни и Гнилошляпы у тропы",
    flavor: "Лес считает трусы. Пока что — вас",
    goals: [{ mobs: ["slime", "shroom"], target: 11 }],
    reward: { gold: 200, potions: 2 },
  },
  {
    id: "c2", act: 1, zone: 0, level: 5, title: "Волки у тропы",
    desc: "Лютые волки и Терновые вепри",
    flavor: "Тропа вела сюда. Дальше — по счёту",
    goals: [{ mobs: ["wolf", "thornbeast"], target: 11 }],
    reward: { gold: 250 },
  },
  {
    id: "c3", act: 1, zone: 0, level: 6, title: "Топи и споры",
    desc: "Мохспины, Спорыши и Топеи-глота",
    flavor: "Спорыш сыпет спорами, топея — спорышем",
    goals: [{ mobs: ["mossback", "sporeling", "bogmaw"], target: 16 }],
    reward: { gold: 300, sparks: 1 },
  },
  {
    id: "c4", act: 1, zone: 0, level: 8, title: "Лесной сход",
    desc: "Трёх боссов зоны — Гнилодрев или Царь-кривокорень; наденьте три вещи",
    flavor: "Босс зоны — не украшение, а подпись",
    goals: [{ mobs: ["treant", "treantking"], target: 3 }, { metric: "equippedCount", target: 3 }],
    reward: { gold: 400, gems: 5 },
    openZone: 1,
  },
  {
    id: "c5", act: 1, zone: 1, level: 9, title: "Костяной учёт",
    desc: "Скелеты-работяги и Крысолюды",
    flavor: "Здесь даже трупы на учёте",
    goals: [{ mobs: ["skel", "rat"], target: 11 }],
    reward: { gold: 450, sparks: 1 },
  },
  {
    id: "c6", act: 1, zone: 1, level: 11, title: "Потолок и пол",
    desc: "Летухи, Костраки и Ухасты-могильщики",
    flavor: "Смотрите под ноги. И под потолок",
    goals: [{ mobs: ["bat", "marrowcrab", "owlkin"], target: 16 }],
    reward: { gold: 500 },
  },
  {
    id: "c7", act: 1, zone: 1, level: 12, title: "Тиран и Червь",
    desc: "Двух боссов пещер — Тирана или Червя; плюс Валун-руномер",
    flavor: "Пещеры закрылись. Вроде бы",
    goals: [{ mobs: ["boneTyrant", "bonewyrm"], target: 2 }, { mobs: ["runegolem"], target: 5 }],
    // Камней больше номинала: «заточите три слота» стоит 24 камня по прайсу, но
    // неудача тоже списывает камень (шанс простого 30%), поэтому реальная цена
    // ступени втрое-впятеро выше — 100 камней оставляли героя на «заточка 2/3».
    reward: { gold: 600, gems: 10, stones: { stone_common: 120, stone_uncommon: 70 } },
    openZone: 2,
  },

  /* ---- Акт II: Логово разбойников ---- */
  {
    id: "c8", act: 2, zone: 2, level: 14, title: "Дорожная пыль",
    desc: "Разбойники и Метатели ножей; сотворите пять заклинаний",
    flavor: "Вход бесплатный. Выход — по тарифу",
    goals: [{ metric: "casts", target: 5 }, { mobs: ["bandit", "thrower"], target: 12 }],
    reward: { gold: 1200, potions: 2 },
  },
  {
    id: "c9", act: 2, zone: 2, level: 15, title: "Кузница лагеря",
    desc: "Огры и Пепельные многоноги; заточите три слота",
    flavor: "Камень не верят на слово",
    goals: [{ metric: "slotLevels", target: 3 }, { mobs: ["ogre", "ashcrawler"], target: 12 }],
    reward: { gold: 1500, stones: { stone_common: 40, stone_uncommon: 30 } },
  },
  {
    id: "c10", act: 2, zone: 2, level: 17, title: "Терновый забор",
    desc: "Терновые вепри и Валун-руномер",
    flavor: "Забор стоит. Вепри — нет",
    goals: [{ mobs: ["thornbeast", "runegolem"], target: 12 }],
    reward: { gold: 1800 },
  },
  {
    id: "c11", act: 2, zone: 2, level: 18, title: "Атаман платит",
    desc: "Двух боссов лагеря — Атамана или Увалень; плюс Разбойники",
    flavor: "Тариф собран полностью",
    goals: [{ mobs: ["ataman", "magmaTitan"], target: 2 }, { mobs: ["bandit"], target: 6 }],
    reward: { gold: 2200, gems: 10, sparks: 2 },
  },
  {
    id: "c12", act: 2, zone: 2, level: 20, title: "Вышибала",
    desc: "Огр-вышибала",
    flavor: "Один на все слоты",
    goals: [{ mobs: ["ogre"], target: 5 }],
    reward: { gold: 2600 },
  },
  {
    id: "c13", act: 2, zone: 2, level: 21, title: "Ножи и пепел",
    desc: "Метатели ножей и Пепельные многоноги",
    flavor: "Метатель стреляет в ответ",
    goals: [{ mobs: ["thrower", "ashcrawler"], target: 12 }],
    reward: { gold: 3000, sparks: 1 },
  },
  {
    id: "c14", act: 2, zone: 2, level: 23, title: "Цитадельный пропуск",
    desc: "Двух Атаманов Шлыка (босс зоны); пять уровней заточки",
    flavor: "Дальше — шёпотом",
    goals: [{ mobs: ["ataman"], target: 2 }, { metric: "slotLevels", target: 5 }],
    reward: { gold: 3500, gems: 15, sparks: 3, stones: { stone_rare: 60 } },
    openZone: 3,
  },

  /* ---- Акт III: Цитадель Пустоты ---- */
  {
    id: "c15", act: 3, zone: 3, level: 24, title: "Шёпот в коридорах",
    desc: "Блуждающие огоньки и Голем-консьерж",
    flavor: "Здесь даже эхо говорит шёпотом",
    goals: [{ mobs: ["wisp", "golem"], target: 12 }],
    reward: { gold: 5000, potions: 3 },
  },
  {
    id: "c16", act: 3, zone: 3, level: 26, title: "Первая точка",
    desc: "Послушники и Пустотели; вскройте точку предмета",
    flavor: "Камень верит на слово",
    goals: [{ metric: "itemPlus", target: 1 }, { mobs: ["acolyte", "hollow"], target: 12 }],
    reward: { gold: 6000, sparks: 1 },
  },
  {
    id: "c17", act: 3, zone: 3, level: 27, title: "Смотрящие",
    desc: "Сгустки-гляделки и Мрачныши",
    flavor: "Они не моргают. Их и нет",
    goals: [{ mobs: ["eyeclot", "gloomling"], target: 12 }],
    reward: { gold: 7000, stones: { stone_rare: 60 } },
  },
  {
    id: "c18", act: 3, zone: 3, level: 29, title: "Герольд",
    desc: "Двух боссов Цитадели — Пожирателя или Герольда",
    flavor: "Шёпот закончился",
    goals: [{ mobs: ["devourer", "voidherald"], target: 2 }],
    reward: { gold: 8000, gems: 15, sparks: 2 },
  },
  {
    id: "c19", act: 3, zone: 3, level: 30, title: "Коридор счёта",
    desc: "Огоньки, Послушники и Пустотели",
    flavor: "Считают не вас. Вас слушают",
    goals: [{ mobs: ["wisp", "acolyte", "hollow"], target: 16 }],
    reward: { gold: 9000, sparks: 3 },
  },
  {
    id: "c20", act: 3, zone: 3, level: 32, title: "Ремесленный этаж",
    desc: "Голем и Сгусток-гляделка; восемь уровней заточки",
    flavor: "Камень считает каждый удар",
    goals: [{ metric: "slotLevels", target: 8 }, { mobs: ["golem", "eyeclot"], target: 9 }],
    reward: { gold: 10_000, sparks: 4, stones: { stone_rare: 80, stone_epic: 20 } },
  },
  {
    id: "c21", act: 3, zone: 3, level: 33, title: "Пожирающий счёт",
    desc: "Двух Пожирателей Пустоты (босс зоны); третья точка предмета",
    flavor: "Цитадель принята на баланс",
    goals: [{ mobs: ["devourer"], target: 2 }, { metric: "itemPlus", target: 3 }],
    reward: { gold: 12_000, gems: 20, stones: { stone_epic: 30 } },
    openZone: 4,
  },

  /* ---- Акт IV: Бездна и Разлом Эха ---- */
  {
    id: "c22", act: 4, zone: 4, level: 35, title: "Бесконечный этаж",
    desc: "Отголоски Бездны и Щупальщики-неотпускай",
    flavor: "Лифт не предусмотрен. И не будет",
    goals: [{ mobs: ["voidling", "tentaclebeast"], target: 10 }],
    reward: { gold: 16_000, gems: 20, sparks: 3, potions: 3 },
  },
  {
    id: "c23", act: 4, zone: 4, level: 36, title: "Отродье",
    desc: "Двух боссов Бездны — Отродье или Всепасть; пятая точка предмета",
    flavor: "У Бездны два лица, и оба голодны",
    goals: [{ mobs: ["voidmaw", "abyssmaw"], target: 2 }, { metric: "itemPlus", target: 5 }],
    reward: { gold: 18_000, stones: { stone_rare: 60 } },
  },
  {
    id: "c24", act: 4, zone: 4, level: 38, title: "Эхо на выходе",
    desc: "Щупальщик, Сгусток-гляделка и Пустотель",
    flavor: "Разлом открыт. Если смотреть изнутри",
    goals: [{ mobs: ["tentaclebeast", "eyeclot", "hollow"], target: 14 }],
    reward: { gold: 20_000 },
    openZone: 5,
  },
  {
    id: "c25", act: 4, zone: 5, level: 39, title: "Стужун",
    desc: "Стужуны-волчата и Ухасты-могильщики",
    flavor: "Звук приходит раньше, чем его источник",
    goals: [{ mobs: ["frostpup", "owlkin"], target: 12 }],
    reward: { gold: 22_000, sparks: 4 },
  },
  {
    id: "c26", act: 4, zone: 5, level: 41, title: "Близнец",
    desc: "Двух боссов Разлома — Близнец или Пожиратель; плюс Отголоски",
    flavor: "Близнец всегда на полшага впереди",
    goals: [{ mobs: ["echoTwin", "devourer"], target: 2 }, { mobs: ["voidling"], target: 6 }],
    reward: { gold: 24_000, gems: 20 },
  },
  {
    id: "c27", act: 4, zone: 5, level: 42, title: "Разлом вглубь",
    desc: "Отголоски, Послушники и Голем-консьерж",
    flavor: "Трещина шире, чем кажется",
    goals: [{ mobs: ["voidling", "acolyte", "golem"], target: 16 }],
    reward: { gold: 26_000, sparks: 4, stones: { stone_epic: 40 } },
  },
  {
    id: "c28", act: 4, zone: 5, level: 44, title: "Свод эха",
    desc: "Стужун-волчонок; шестая точка и двенадцать уровней заточки",
    flavor: "Свод держится на камне. Камень — на вас",
    goals: [{ metric: "itemPlus", target: 6 }, { metric: "slotLevels", target: 12 }, { mobs: ["frostpup"], target: 5 }],
    reward: { gold: 28_000 },
  },
  {
    id: "c29", act: 4, level: 45, zone: 5, title: "Город за разломом",
    desc: "Двух боссов Разлома — Пожирателя или Близнеца",
    flavor: "Разлом закрыт. Город — открыт",
    goals: [{ mobs: ["devourer", "echoTwin"], target: 2 }],
    reward: { gold: 32_000, gems: 25, sparks: 3 },
    openZone: 6,
  },

  /* ---- Акт V: Сад Костей и Город Цепей ---- */
  {
    id: "c30", act: 5, zone: 6, level: 50, title: "Сад цветёт",
    desc: "Скелеты, Летухи и Мохспины",
    flavor: "Цветёт всё. К сожалению",
    goals: [{ mobs: ["skel", "bat", "mossback"], target: 14 }],
    reward: { gold: 45_000, sparks: 3, potions: 3 },
  },
  {
    id: "c31", act: 5, zone: 6, level: 54, title: "Костяной раскат",
    desc: "Ухасты, Спорыши и Костраки",
    flavor: "Земля тут мягкая. Это не земля",
    goals: [{ mobs: ["owlkin", "sporeling", "marrowcrab"], target: 14 }],
    reward: { gold: 50_000, sparks: 2, stones: { stone_epic: 60 } },
  },
  {
    id: "c32", act: 5, zone: 6, level: 59, title: "Царь-утопленник",
    desc: "Двух боссов Сада Костей — Царя или Тирана; плюс Скелеты",
    flavor: "Он тоже когда-то цветал",
    goals: [{ mobs: ["drownedTsar", "boneTyrant"], target: 2 }, { mobs: ["skel"], target: 5 }],
    reward: { gold: 55_000, gems: 25, sparks: 2 },
  },
  {
    id: "c33", act: 5, zone: 6, level: 63, title: "Грибной надзиратель",
    desc: "Гнилошляпы и Скелеты-работяги",
    flavor: "Надзиратель без смены",
    goals: [{ mobs: ["shroom", "skel"], target: 10 }],
    reward: { gold: 60_000, sparks: 2 },
    openZone: 7,
  },
  {
    id: "c34", act: 5, zone: 7, level: 66, title: "Цепи и пепел",
    desc: "Разбойники и Пепельные многоноги",
    flavor: "В каждом доме жилец. На цепи",
    goals: [{ mobs: ["bandit", "ashcrawler"], target: 12 }],
    reward: { gold: 70_000, sparks: 4 },
  },
  {
    id: "c35", act: 5, zone: 7, level: 69, title: "Пепельная вдовица",
    desc: "Пепельные многоноги и Валун-руномер — дети вдовы",
    flavor: "Счёт за цепи платят живые",
    goals: [{ mobs: ["ashcrawler", "runegolem"], target: 8 }, { mobs: ["bogmaw"], target: 5 }],
    reward: { gold: 80_000, gems: 30, stones: { stone_epic: 60, stone_legendary: 20 } },
  },
  {
    id: "c36", act: 5, zone: 7, level: 71, title: "Городской обход",
    desc: "Голем, Блуждающий огонёк и Валун-руномер",
    flavor: "Обход закрыт. Жильцы — нет",
    goals: [{ mobs: ["golem", "wisp", "runegolem"], target: 16 }],
    reward: { gold: 90_000, sparks: 3 },
  },
  {
    id: "c37", act: 5, zone: 7, level: 72, title: "Тронный ключ",
    desc: "Топея-глота; восьмая точка и восемнадцать уровней заточки",
    flavor: "Ключ тёплый. Будто его только что держали",
    goals: [{ metric: "itemPlus", target: 8 }, { metric: "slotLevels", target: 18 }, { mobs: ["bogmaw"], target: 5 }],
    reward: { gold: 110_000, gems: 35, stones: { stone_legendary: 30 } },
    openZone: 8,
  },

  /* ---- Акт VI: Трон Пустоты ---- */
  {
    id: "c38", act: 6, zone: 8, level: 77, title: "Порог трона",
    desc: "Послушники Пустоты и Отголоски Бездны",
    flavor: "Трон занят. Давно. Навсегда",
    goals: [{ mobs: ["acolyte", "voidling"], target: 8 }],
    reward: { gold: 65_000, sparks: 4, potions: 3 },
  },
  {
    id: "c39", act: 6, zone: 8, level: 80, title: "Свеча и пустота",
    desc: "Блуждающие огоньки и Пустотели",
    flavor: "Свет здесь — не приветствие",
    goals: [{ mobs: ["wisp", "hollow"], target: 8 }],
    reward: { gold: 70_000, gems: 40, sparks: 4, stones: { stone_legendary: 40 } },
  },
  {
    id: "c40", act: 6, zone: 8, level: 80, title: "Щупальца трона",
    desc: "Щупальщик-неотпускай и Мрачныш",
    flavor: "Не отпускай — и не обещай",
    goals: [{ mobs: ["tentaclebeast", "gloomling"], target: 8 }],
    reward: { gold: 75_000, sparks: 4 },
  },
  {
    id: "c41", act: 6, zone: 8, level: 80, title: "Рой трона",
    desc: "Послушники, Пустотели и Огоньки",
    flavor: "Счёт ведут не главарём, а роем",
    goals: [{ mobs: ["acolyte", "voidling", "wisp"], target: 16 }],
    reward: { gold: 80_000, gems: 40, sparks: 4, stones: { stone_legendary: 40 } },
  },
  {
    id: "c42", act: 6, zone: 8, level: 80, title: "Девятая точка",
    desc: "Огоньки и Мрачныши; девятая точка и двадцать один уровень заточки",
    flavor: "Камень считает до девяти",
    goals: [{ metric: "itemPlus", target: 9 }, { metric: "slotLevels", target: 21 }, { mobs: ["wisp", "gloomling"], target: 8 }],
    reward: { gold: 85_000, sparks: 4 },
  },
  {
    id: "c43", act: 6, zone: 8, level: 80, title: "Послушники счёта",
    desc: "Послушники, Отголоски и Огоньки",
    flavor: "Их трое. Счёт один",
    goals: [{ mobs: ["acolyte", "voidling", "wisp"], target: 12 }],
    reward: { gold: 90_000, sparks: 4 },
  },
  {
    id: "c44", act: 6, zone: 8, level: 80, title: "Пустотель у трона",
    desc: "Отголоски Бездны и Пустотели",
    flavor: "Он ждал именно этого счёта",
    goals: [{ mobs: ["voidling", "hollow"], target: 8 }, { mobs: ["wisp"], target: 5 }],
    reward: { gold: 95_000, gems: 40, sparks: 4 },
  },
  {
    id: "c45", act: 6, zone: 8, level: 80, title: "Жор без дна",
    desc: "Пустотель и Щупальщик-неотпускай",
    flavor: "Жор не насыщается. Счёт — да",
    goals: [{ mobs: ["hollow", "tentaclebeast"], target: 8 }, { mobs: ["gloomling"], target: 5 }],
    reward: { gold: 100_000, sparks: 5, stones: { stone_legendary: 50 } },
  },
  {
    id: "c46", act: 6, zone: 8, level: 80, title: "Десятая точка",
    desc: "Пустотель и Щупальщик; максимум точки и двадцать четыре уровня заточки",
    flavor: "Дальше — только Путь",
    goals: [{ metric: "itemPlus", target: 10 }, { metric: "slotLevels", target: 24 }, { mobs: ["hollow", "tentaclebeast"], target: 8 }],
    reward: { gold: 110_000, sparks: 5 },
  },
  {
    id: "c47", act: 6, zone: 8, level: 80, title: "Полный учёт трона",
    desc: "Все шесть видов Трона Пустоты",
    flavor: "Трон ведёт учёт всех. Считайте с ним",
    goals: [{ mobs: ["acolyte", "voidling", "wisp", "hollow", "tentaclebeast", "gloomling"], target: 24 }],
    reward: { gold: 120_000 },
  },
  {
    id: "c48", act: 6, zone: 8, level: MAX_HERO_LEVEL, title: "Трон Пустоты",
    desc: "Все шесть видов Трона Пустоты",
    flavor: "Трон пуст. Дальше — походы",
    goals: [{ mobs: ["acolyte", "voidling", "wisp", "hollow", "tentaclebeast", "gloomling"], target: 32 }],
    reward: { gold: 150_000, gems: 60 },
  },
];

/** Сколько шагов цепочки закрывает акт (накопительно, по id акта). */
export const CHAIN_ACT_STEPS: Record<number, number> = Object.fromEntries(
  ACTS.map(a => [a.id, CHAIN.filter(q => q.act <= a.id).length]),
);

/** Цена шага в убийствах: метрики аккаунта в счёт не идут, они бесплатны. */
export function chainKillCost(q: ChainQuestDef): number {
  return q.goals.reduce((n, g) => n + (g.mobs ? g.target : 0), 0);
}

/** Сумма целей цепочки: нижняя оценка убийств (цель одна на весь список видов). */
export const CHAIN_KILL_TOTAL = CHAIN.reduce((n, q) => n + chainKillCost(q), 0);

/**
 * Ожидаемое число убийств на шаг: замер восьми силов (tools/chain.sim.ts) —
 * 1 593 убийства на 48 шагов, то есть около 33. Реально тварей падает втрое-
 * впятеро больше суммы целей: цель одна на весь список видов, а главарь выпадает
 * раз в десять убийств. Потолок сервера (48) взят с запасом над ожиданием: иначе
 * честный игрок, дошедший до шага на 1 300 убийств, получал бы кламп на 32-й шаг
 * и терял уровни, пока не добьёт остаток.
 * По этому темпу сервер авторизует шаги цепочки (server/state-simulator.ts).
 */
export const CHAIN_KILLS_PER_STEP = 48;

/**
 * Шаг, после которого Бездна перестаёт быть ступенью маршрута: пока цепочка идёт
 * через неё, спуск свободный, дальше вход покупается проходкой (см. raidBossKill).
 */
export const CHAIN_ABYSS_PASS_STEP = (() => {
  const i = CHAIN.findIndex(q => (q.openZone ?? -1) >= ABYSS_ZONE + 1);
  return i < 0 ? CHAIN.length : i + 1;
})();

/** Сколько зон открыто к шагу N: ступени маршрута, которые уже сданы. */
export function chainZones(step: number): number {
  let n = 1;
  for (const q of CHAIN.slice(0, Math.max(0, Math.floor(step)))) {
    if (q.openZone !== undefined) n = Math.max(n, q.openZone + 1);
  }
  return Math.min(ZONES.length, n);
}

/**
 * С какого шага начинать цепочку сейву, собранному до неё: первому квесту, уровень
 * которого игрок ещё не перерос. Зоны при этом догоняются (chainZones), иначе
 * ветеран упрёлся бы в квест зоны, которой у него нет.
 */
export function chainStartStep(level: number): number {
  const i = CHAIN.findIndex(q => q.level > level);
  return i < 0 ? CHAIN.length : i;
}

/**
 * Повторный круг цепочки платит половину награды.
 *
 * Первый круг — это прогрессия: он проводит героя от первого уровня до 80-го и
 * имеет право стоить пять часов. После престижа круг играется заново, но уровни
 * и шмот герой не теряет, поэтому остаются только материалы — и платить их
 * полностью означало бы дневную премию больше первой зарплаты.
 *
 * Замер (tools/chain.sim.ts, восемь сидов): первый круг — медиана 5.30 ч, повтор
 * до урезания — 2.92 ч (2.56..3.11) при том же числе убийств, около 1600. То есть
 * за час повтор давал в 1.8 раза больше первого. Половина возвращает ставку к
 * паритету: после урезания повтор идёт 3.18 ч (2.61..3.42) — золота меньше,
 * заточка медленнее — и это уже 0.8 ставки первого круга вместо 1.8.
 */
export const CHAIN_LOOP_REWARD_DIVISOR = 2;

/** Множитель наград шага: 1 для первого круга, 1/2 — для каждого последующего. */
export function chainRewardScale(prestigeCount: number): number {
  return (prestigeCount || 0) > 0 ? 1 / CHAIN_LOOP_REWARD_DIVISOR : 1;
}

/**
 * Награда шага с учётом круга. Считают её и клиент (CLAIM_CHAIN), и сервер
 * (chainGrant): разойдись две формулы — потолок золота перестал бы совпадать с
 * тем, что реально выдано, и честный сейв резался бы клампом.
 */
export function chainRewardOf(q: ChainQuestDef, prestigeCount: number): ChainReward {
  const k = chainRewardScale(prestigeCount);
  if (k === 1) return q.reward;
  const half = (n: number) => Math.round(n * k);
  const stones: Partial<Record<ChainStone, number>> = {};
  for (const [key, v] of Object.entries(q.reward.stones ?? {})) stones[key as ChainStone] = half(v ?? 0);
  return {
    gold: half(q.reward.gold ?? 0),
    gems: half(q.reward.gems ?? 0),
    sparks: half(q.reward.sparks ?? 0),
    potions: half(q.reward.potions ?? 0),
    stones,
  };
}

/**
 * Шанс найти каплю Крови Демона на повторном убийстве зонного босса и суточный
 * потолок такой находки. Трофей с босса теперь разовый за всю жизнь аккаунта, и
 * без повторной капли Портал становился лестницей в один пролёт (замер: 9 капель
 * за неделю). 3 в сутки — это темп «одна попытка в день», а не афк-конвейер.
 */
export const FARM_BLOOD_CHANCE = 0.03;
export const BLOOD_DAILY_CAP = 3;
export const CRAFT_GEM_DAILY_CAP = 50;
export const EXP_BLOOD_DAILY_CAP = 6;
/** Повторяемые кристаллы Портала: дистанция и фокус, без первопрохождения. */
export const PORTAL_GEM_DAILY_CAP = 400;

/**
 * Пояс зелий: с врага зелье падает, пока в поясе есть место. Без потолка автобой
 * 38 000 убийств в сутки накапливает 5 000 зелий в день (замер: 37 000 к 22-м
 * суткам), и любая цена боя в кольце фермы оплачивается из кармана — ни смертей,
 * ни выбора билда под снабжение не остаётся.
 */
export const POTION_CAP = 40;
/** Осколки со второй и последующих зачисток зоны — суточный потолок. */
export const FARM_SHARD_DAILY_CAP = 600;
/**
 * Сколько секунд цель остаётся уязвимой. Дебафф вешается один раз и обновляется
 * сильным значением: два источника не складываются, иначе «УЯЗВ +X%» превратилось
 * бы в невидимый множитель, который никто не может проверить глазами.
 */
export const VULN_T = 3;
/**
 * Порог «Разгона»: снимает перезарядку только долгим навыкам. Быстрые (5–9 с)
 * при таком сбросе выстрелили бы вдвое чаще, и одна сигнатура перетянула бы на
 * себя весь урон набора — замер стального пути держится на 10+ секундных слотах.
 */
export const CDR_MIN_CD = 10;
/**
 * Множитель авто-каста: скил, который герой применяет сам, бьёт слабее тапа
 * кнопкой. Прежние 0.6 без крита делали авто-каст «серым» уроном — ветки на
 * крит.урон («Грань льда») на него не влияли, и игрок не понимал, почему скилы
 * никогда не краснеют. Крит в авто-касте теперь катится общий, но база делится
 * на его матожидание (autoCastMult), так что среднее осталось ровно 0.6: кривая
 * Портала и фермы не поехала, изменился только разброс. Активный тап критом
 * по-прежнему зарабатывает больше — у него демпфера нет.
 */
export const AUTO_CAST_MULT = 0.6;
/**
 * Глобальная перезарядка навыка, сек. Каст любой вещи (ручной или авто-каст)
 * на это время запирает и автоатаку, и остальные навыки: раньше замах руки и
 * скил прилетали в один тик, и на экране была каша из чисел, по которым нельзя
 * понять, что именно убило. 0.25 — потолок «бесплатной» серии: на ферме тир 20
 * за 60 с по несмертельной груше авто-урон mage/archer с локом и без него
 * расходятся в пределах шума (−5%..0%), а при 0.4 падает уже на 14–19% и ломается
 * кривая забегов в тестах. Число держим в одном месте — его правка это правка
 * экономики, а не анимации.
 */
export const SKILL_GCD = 0.25;
/**
 * Замок после того, как игрок применил активный навык, сек. Следующий активный
 * выйдет не раньше, чем через 1.5 с: и следующий тап, и авто-каст движка. Ротация
 * становится чередой решений вместо стрим-клика, а числа расходятся так, что
 * видно, чем именно умер враг. Пассивные проки под замок не попадают — у них нет
 * кнопки и нет кулдауна.
 *
 * Отдельный от SKILL_GCD, потому что 1.5 с на всю автоматическую ротацию — это
 * нерф кривой Портала: замер tools/procdummy по груше даёт −3% фермы, а тесты
 * баланса теряют волну на глубине 5 и чистую победу «Пепельных часов». Пауза
 * между СВОИМИ применениями — то, что просил игрок; платит он за неё пропуском
 * авто-каста, а не уроном билда.
 */
export const SKILL_TAP_LOCK = 1.5;
/** Матожидание одного урона от шанса и силы крита (крит +50% × сила 50% → 1.25). */
export function critExpect(crit: number, critDmg: number): number {
  return 1 + Math.max(0, crit) / 100 * Math.max(0, critDmg / 100 - 1);
}
/** База авто-каста под данный набор статов: среднее = AUTO_CAST_MULT при любом крите. */
export function autoCastMult(stats: { crit: number; critDmg: number }): number {
  return AUTO_CAST_MULT / critExpect(stats.crit, stats.critDmg);
}
/**
 * Заморозка по боссам режется: «Абсолютный ноль» на 2.9 с снимал бы с босса
 * пять замахов подряд, то есть весь его урон превращался в опцию. Полноценного
 * иммунитета нет — цель всё равно стоит, но недолго.
 */
export const BOSS_FREEZE_MULT = 0.4;

/**
 * Подпись мода Летописи. Крит и крит.урон здесь — «% увеличено» от базы оружия,
 * а не абсолютные проценты: иначе игрок читает «крит +20%» как «20% шанс» и
 * не понимает, почему у него по-прежнему ~10%.
 */
export function journalModLabel(k: string, v: number): string {
  switch (k) {
    case "dmgPct": return `урон +${v}%`;
    case "hpPct": return `здоровье +${v}%`;
    case "crit": return `крит +${v}% от базы`;
    case "critDmg": return `крит. урон +${v}%`;
    case "as": return `скор. атаки +${v}%`;
    case "goldPct": return `золото +${v}%`;
    case "xpPct": return `опыт +${v}%`;
    case "luck": return `удача +${v}`;
    case "armor": return `броня +${v}`;
    case "regen": return `реген +${v}/с`;
    default: return `${k} +${v}`;
  }
}

/* ================= ACHIEVEMENTS ================= */
/**
 * Лестница достижений (120 штук): от «первая сотня мобов» до «миллион побед».
 * Награды только в кристаллах — экран «Ещё» показывает именно их, и CLAIM_ACH
 * в logic.ts начисляет только gems. Порядок в массиве ≈ порядок сложности.
 */
type AchRow = [id: string, title: string, desc: string, metric: string, target: number, gems: number];
let achSeq = 0;
const A = (title: string, desc: string, metric: string, target: number, gems: number): AchRow =>
  [`a${++achSeq}`, title, desc, metric, target, gems];
/** Ступень метрики: одинаковые описания и награды по возрастанию порога. */
const ladder = (
  metric: string,
  tiers: Array<[title: string, target: number]>,
  gems: number[],
  desc: (target: number) => string,
): AchRow[] => tiers.map(([title, target], i) => A(title, desc(target), metric, target, gems[i]));
const num = (n: number) => n.toLocaleString("ru");

export const ACHS: QuestDef[] = ([
  // Убийства — от разминки до легенды.
  ...ladder("kills", [
    ["Зачистка", 100], ["Отряд расправился", 500], ["Конвейер смерти", 2_000], ["Мясорубка", 10_000],
    ["Стальной шквал", 50_000], ["Легенда бойни", 250_000], ["Палач Бездны", 1_000_000],
  ], [5, 10, 20, 40, 75, 150, 300], v => `${num(v)} побед`),
  // Боссы.
  ...ladder("bosses", [
    ["Гроза боссов", 5], ["Охотник на чудовищ", 25], ["Укротитель тьмы", 100], ["Ломатель хребтов", 500],
    ["Кара боссов", 2_500], ["Пожиратель легенд", 10_000],
  ], [15, 30, 60, 120, 250, 500], v => `${num(v)} боссов`),
  // Криты.
  ...ladder("crits", [
    ["Меткий глаз", 100], ["Хищник", 1_000], ["Снайпер", 10_000], ["Точный как штык", 100_000],
    ["Мастер критов", 1_000_000],
  ], [5, 15, 40, 100, 250], v => `${num(v)} критов`),
  // Золото за всё время.
  ...ladder("goldEarned", [
    ["Скряга", 10_000], ["Сотня тысяч", 100_000], ["Мешок золота", 1_000_000], ["Золотой поток", 10_000_000],
    ["Банкир", 100_000_000], ["Золотой бог", 1_000_000_000],
  ], [10, 25, 60, 120, 250, 500], v => `${num(v)} золота за всё время`),
  // Уровень героя.
  ...ladder("level", [
    ["Десятка", 10], ["Ветеран Бездны", 25], ["Старожил", 50], ["Маэстро", 75], ["Легенда", 100],
  ], [10, 30, 60, 100, 200], v => `${v} уровень`),
  // Волна (Бездна).
  ...ladder("maxWave", [
    ["Глубоководье", 50], ["Глубже", 100], ["Безднабрь", 250], ["Дно океана", 500],
    ["Небо упало", 1_000], ["За границей", 2_000], ["Абсолют", 5_000],
  ], [15, 30, 60, 100, 150, 250, 400], v => `Волна ${num(v)}`),
  // Зелья и смерти.
  ...ladder("potionsUsed", [
    ["Аптечка", 10], ["Походная аптека", 100], ["Склад зелий", 1_000],
  ], [5, 20, 60], v => `Выпей ${num(v)} зелий`),
  ...ladder("deaths", [
    ["Бывалый", 1], ["Живучка", 10], ["Бессмертный (пока)", 100],
  ], [5, 15, 40], v => `Умри ${num(v)} раз`),
  // Пати, сеты, забеги.
  ...ladder("partyWins", [
    ["Мастер пати", 10], ["Ветеран пати", 100], ["Золотой состав", 1_000],
  ], [20, 60, 200], v => `${num(v)} побед в пати`),
  ...ladder("setPieces", [
    ["Первый сет", 3], ["Коллекционер сетов", 20], ["Полный гардероб сетов", 100],
  ], [15, 50, 150], v => `${num(v)} предметов сетов`),
  ...ladder("runWins", [
    ["Первый забег", 1], ["Забегчик", 50], ["Марафонец", 500],
  ], [10, 40, 120], v => `${num(v)} победных забегов`),
  // Кровь и осколки.
  ...ladder("blood", [
    ["Первая кровь", 1], ["Кровавый барон", 100], ["Алый владыка", 1_000],
  ], [5, 40, 100], v => `${num(v)} капель крови`),
  ...ladder("shards", [
    ["Осколочный сбор", 50], ["Хранитель осколков", 500], ["Сокровищница", 5_000],
  ], [10, 50, 150], v => `${num(v)} осколков`),
  // Легендарки и слоты.
  A("Охотник за легендами", "1 легендарный предмет", "legendaries", 1, 10),
  A("Коллекционер легенд", "10 легендарных предметов", "legendaries", 10, 50),
  A("Легендарный арсенал", "25 легендарных предметов", "legendaries", 25, 150),
  A("Модник", "Заполни все 8 слотов", "equippedCount", 8, 15),
  // Экспедиция, Портал, Атлас, Алтарь — глубина и вложения.
  ...ladder("tier", [
    ["Первый tier", 1], ["Опытный экспедиционер", 2], ["Мастер глубин", 3],
    ["Легенда экспедиции", 5], ["Повелитель глубин", 7], ["Абсолют глубин", 10],
  ], [10, 20, 40, 75, 120, 200], v => `Экспедиция: tier ${v + 1}`),
  ...ladder("portal", [
    ["Первый портал", 1], ["Открыватель", 2], ["Штурмующий", 3],
    ["Проходчик", 5], ["Ломатель глубин", 7], ["Повелитель Портала", 10],
  ], [10, 20, 40, 75, 120, 200], v => `Портал: пройдено ${v}`),
  ...ladder("atlas", [
    ["Первые вложения", 10], ["Атлас растёт", 50], ["Сила атласа", 100], ["Мастер атласа", 500],
    ["Атлас легенд", 1_000], ["Божественный атлас", 5_000], ["Абсолют атласа", 10_000],
  ], [10, 20, 40, 75, 120, 200, 300], v => `${num(v)} очков атласа`),
  ...ladder("altar", [
    ["Первый контракт", 1], ["Связка растёт", 3], ["Контрактник", 5],
    ["Мастер контрактов", 8], ["Алтарь легенд", 12],
  ], [10, 20, 40, 75, 120], v => `${v} купленных модификаторов`),
  // Престиж, эссенция, камень богов, дуэли, заточка, бестиарий.
  ...ladder("prestige", [
    ["Перерождение", 1], ["Второе дыхание", 3], ["Цикл воздаяния", 5],
    ["Вечное возвращение", 10], ["Легенда перерождений", 20],
  ], [20, 40, 80, 150, 300], v => `${v} перерождений`),
  ...ladder("essence", [
    ["Первая эссенция", 100], ["Сбор эссенции", 500], ["Мастер эссенции", 1_000],
    ["Океан эссенции", 5_000], ["Абсолют эссенции", 10_000],
  ], [15, 30, 60, 120, 250], v => `${num(v)} эссенции`),
  A("Пробуждение", "Разбуди камень бога", "godstone", 1, 50),
  ...ladder("duelWins", [
    ["Первая дуэль", 1], ["Дуэлист", 5], ["Мастер дуэлей", 10],
    ["Чемпион арены", 25], ["Легенда арены", 50], ["Абсолют дуэлей", 100],
  ], [10, 20, 40, 75, 120, 200], v => `${num(v)} побед в дуэлях`),
  ...ladder("slotLevels", [
    ["Заточка", 5], ["Точильщик", 10], ["Мастер заточки", 20], ["Абсолют заточки", 40],
  ], [10, 25, 50, 100], v => `${v} уровней заточки слотов`),
  ...ladder("bestiary", [
    ["Первые находки", 10], ["Следопыт", 25], ["Знаток твари", 50], ["Летописец Бездны", 100],
  ], [10, 25, 50, 100], v => `${num(v)} существ в бестиарии`),
  // Дни и недели.
  A("Дневник охоты", "1 000 убийств за день", "dkills", 1_000, 15),
  A("Охотничий день", "5 000 убийств за день", "dkills", 5_000, 40),
  A("Бой без остановки", "50 боссов за день", "dbosses", 50, 20),
  A("Золотой день", "100 000 золота за день", "dgold", 100_000, 20),
  A("Неделя охоты", "5 000 убийств за неделю", "wkills", 5_000, 25),
  A("Неделя бойни", "20 000 убийств за неделю", "wkills", 20_000, 60),
  A("Неделя боссов", "100 боссов за неделю", "wbosses", 100, 30),
  A("Неделя золота", "1 млн золота за неделю", "wgold", 1_000_000, 30),
  A("Неделя магии", "5 000 кастов за неделю", "wcasts", 5_000, 25),
  A("Неделя крафта", "10 000 ресурсов за неделю", "wres", 10_000, 25),
] as AchRow[]).map(([id, title, desc, metric, target, gems]) => ({ id, title, desc, metric, target, reward: { gems }, flavor: "" }));

/* ================= SHOP ================= */
export interface ShopDef {
  id: string; name: string; desc: string; icon: string;
  cost: number; currency: "gold" | "gems"; kind: "potion" | "boost"; boost?: { id: string; mult: number; seconds: number };
}
/** Постоянные товары. Снаряжение сюда не входит: оно приходит витриной и очень редко. */
export const SHOP: ShopDef[] = [
  { id: "potion", name: "Зелье бодрости", desc: "Лечит 45% HP в бою. На вкус — компот", icon: "flask", cost: 90, currency: "gold", kind: "potion" },
  { id: "boost_gold", name: "Свиток богатства", desc: "+100% золота на 5 минут", icon: "gold", cost: 30, currency: "gems", kind: "boost", boost: { id: "boost_gold", mult: 2, seconds: 300 } },
  { id: "boost_xp", name: "Свиток опыта", desc: "+100% опыта на 5 минут", icon: "xp", cost: 30, currency: "gems", kind: "boost", boost: { id: "boost_xp", mult: 2, seconds: 300 } },
];

/* ---- Витрина: шесть карточек, меняются сами раз в шесть часов ---- */
export type ShopOfferKind = "mats" | "stone" | "potions" | "boost" | "spark" | "abyss";
export interface ShopOffer {
  id: string; kind: ShopOfferKind; name: string; desc: string; icon: string;
  cost: number; currency: "gold" | "gems"; amount: number;
  resource?: string; boost?: { id: string; mult: number; seconds: number }; depth?: number;
}
export const SHOP_CARDS = 6;
export const SHOP_ROTATION_MS = 6 * 60 * 60 * 1000;
export const SHOP_REFRESH_GEM_COSTS = [5, 10, 20, 40, 80];
export const SHOP_AD_REFRESH_DAILY = 2;
export const SHOP_SPARK_GEM_COST = 25;
export const SHOP_ABYSS_GEM_BASE = 60;
export const SHOP_ABYSS_GEM_PER_DEPTH = 10;
// Шмотка Бездны — главный приз витрины: 1.4 из 70.4 веса на карточку, то есть
// около 11% на набор из шести карточек. Больше одной за набор не выпадает.
const OFFER_WEIGHTS: [ShopOfferKind, number][] = [
  ["mats", 22], ["stone", 18], ["potions", 10], ["boost", 14], ["spark", 5], ["abyss", 1.4],
];
const OFFER_STONES = ["stone_common", "stone_uncommon", "stone_rare"];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shopPeriod(now: number): number {
  return Math.floor(now / SHOP_ROTATION_MS);
}

export function shopSeed(salt: number, period: number, refresh: number): number {
  return (Math.floor(salt) ^ Math.imul(Math.floor(period) + 1, 0x9E3779B1) ^ Math.imul(Math.floor(refresh) + 7, 0x85EBCA6B)) >>> 0;
}

export function shopRefreshCost(refresh: number): number {
  return SHOP_REFRESH_GEM_COSTS[Math.max(0, Math.min(SHOP_REFRESH_GEM_COSTS.length - 1, Math.floor(refresh) || 0))];
}

/** Глубина шмотки Бездны на витрине: следующая за открытой игроком. */
export function shopAbyssDepth(portalDepth: number): number {
  return Math.max(1, Math.min(PORTAL_MAX_DEPTH, Math.floor(portalDepth) + 1));
}

export function shopOffers(seed: number, zone: number, portalDepth: number): ShopOffer[] {
  const rnd = mulberry32(seed);
  const maxZone = Math.max(...Object.keys(ZONE_RESOURCES).map(Number));
  const z = Math.max(0, Math.min(maxZone, Math.floor(zone) || 0));
  const goldScale = 1 + z * 0.9;
  const offers: ShopOffer[] = [];
  let abyss = false, spark = false;
  for (let i = 0; i < SHOP_CARDS; i++) {
    let kind: ShopOfferKind = "mats";
    for (;;) {
      let roll = rnd() * OFFER_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
      kind = OFFER_WEIGHTS[OFFER_WEIGHTS.length - 1][0];
      for (const [k, w] of OFFER_WEIGHTS) { if (roll < w) { kind = k; break; } roll -= w; }
      if ((kind === "abyss" && abyss) || (kind === "spark" && spark)) continue;
      break;
    }
    const id = `${seed.toString(36)}-${i}`;
    if (kind === "abyss") {
      abyss = true;
      const depth = shopAbyssDepth(portalDepth);
      offers.push({
        id, kind, name: `Бездна ${depth}: снаряжение`, icon: "crown", currency: "gems", amount: 1, depth,
        cost: SHOP_ABYSS_GEM_BASE + SHOP_ABYSS_GEM_PER_DEPTH * depth,
        desc: "Эпический или легендарный предмет из Бездны на следующей за открытой глубине",
      });
    } else if (kind === "spark") {
      spark = true;
      offers.push({
        id, kind, name: "Искра Пустоты", icon: "✨", currency: "gems", amount: 1,
        cost: SHOP_SPARK_GEM_COST, resource: "voidspark",
        desc: "Ресурс точки предмета. В обычном мире падает редко, в Бездне — чаще",
      });
    } else if (kind === "boost") {
      const boost = rnd() < 0.5
        ? { id: "boost_gold", mult: 2, seconds: 300 }
        : { id: "boost_xp", mult: 2, seconds: 300 };
      offers.push({
        id, kind, name: boost.id === "boost_gold" ? "Свиток богатства" : "Свиток опыта", icon: boost.id === "boost_gold" ? "gold" : "xp",
        currency: "gems", amount: 1, boost, cost: 15,
        desc: boost.id === "boost_gold" ? "+100% золота на 5 минут" : "+100% опыта на 5 минут",
      });
    } else if (kind === "stone") {
      const key = OFFER_STONES[Math.floor(rnd() * OFFER_STONES.length)];
      const idx = OFFER_STONES.indexOf(key);
      const def = SHARPEN_STONES[idx];
      const amount = [12, 6, 3][idx];
      offers.push({
        id, kind, name: def.name, icon: "🪨", currency: "gold", amount, resource: key,
        cost: Math.round([600, 1500, 4000][idx] * goldScale),
        desc: `Камни заточки слота, шанс ${def.chance}%`,
      });
    } else if (kind === "potions") {
      offers.push({
        id, kind, name: "Связка зелий", icon: "flask", currency: "gold", amount: 5,
        cost: Math.round(400 * goldScale), desc: "5 зелий бодрости по цене опта",
      });
    } else {
      const pool = ZONE_RESOURCES[z] ?? ZONE_RESOURCES[0];
      const key = pool[Math.floor(rnd() * pool.length)];
      const def = RESOURCES.find(r => r.key === key)!;
      const amount = 20 + z * 6;
      offers.push({
        id, kind, name: def.name, icon: def.icon, currency: "gold", amount, resource: key,
        cost: Math.round(400 * goldScale), desc: `Ресурсы крафта текущей зоны`,
      });
    }
  }
  return offers;
}

/* ================= RESOURCES (крафт) ================= */
export interface ResourceDef {
  key: string; name: string; icon: string; color: string;
}
export const RESOURCES: ResourceDef[] = [
  { key: "wood", name: "Древесина", icon: "🪵", color: "#b5874e" },
  { key: "leather", name: "Кожа", icon: "🧶", color: "#c98f5f" },
  { key: "herb", name: "Травы", icon: "🌿", color: "#6fbf5a" },
  { key: "ore", name: "Руда", icon: "⛏️", color: "#9aa5b1" },
  { key: "bone", name: "Кости", icon: "🦴", color: "#e0d7c0" },
  { key: "crystal", name: "Кристалл", icon: "🔷", color: "#7fd4e8" },
  { key: "essence", name: "Эссенция", icon: "🌀", color: "#b98fe8" },
  { key: "gem", name: "Самоцвет", icon: "💎", color: "#f2c14e" },
  { key: "darkmatter", name: "Тёмная материя", icon: "🕳️", color: "#8f7bd8" },
  { key: "voidshard", name: "Осколок Бездны", icon: "🌑", color: "#ff6b8d" },
  { key: "stone_common", name: "Простой камень", icon: "🪨", color: "#9aa5b1" },
  { key: "stone_uncommon", name: "Необычный камень", icon: "🪨", color: "#4ade80" },
  { key: "stone_rare", name: "Редкий камень", icon: "🪨", color: "#38bdf8" },
  { key: "stone_epic", name: "Эпический камень", icon: "🪨", color: "#a855f7" },
  { key: "stone_legendary", name: "Легендарный камень", icon: "🪨", color: "#f0b429" },
  { key: "voidspark", name: "Искра Пустоты", icon: "✨", color: "#c084fc" },
  // Печати архетипов: валюта смены защиты броневой вещи. В зонах не лежат —
  // их несёт только босс своего контента (см. DEFENCE_SIGILS).
  { key: "sigil_iron", name: "Печать Стали", icon: "⚙️", color: "#aab4c2" },
  { key: "sigil_wind", name: "Печать Ветра", icon: "🪶", color: "#7fe8c8" },
  { key: "sigil_oath", name: "Печать Обета", icon: "🛡️", color: "#f0b429" },
];
export const RESOURCE_ICON: Record<string, string> = Object.fromEntries(RESOURCES.map(r => [r.key, r.icon]));

/* ---- Искры Пустоты: ресурс точки предмета ---- */
// В обычном мире искра падает редко (≈5 в сутки при 31 000 убийств), в Бездне —
// вдвое чаще. Основной приток дают Портал и Экспедиция, но с суточными потолками.
export const SPARK_KEY = "voidspark";
export const FARM_SPARK_CHANCE = 0.00008;
export const FARM_SPARK_BOSS_CHANCE = 0.0007;
export const FARM_SPARK_ABYSS_MULT = 2;
export const FARM_SPARK_DAILY_CAP = 10;
export const PORTAL_SPARK_DAILY_CAP = 4;
export const PORTAL_SPARK_FIRST_CLEAR = 2;
export const EXP_SPARK_DAILY_CAP = 3;
export const portalSparkChance = (depth: number) => 0.1 + 0.01 * Math.max(1, Math.floor(depth) || 1);
export const expSparkChance = (tier: number) => 0.03 + 0.005 * Math.max(1, Math.floor(tier) || 1);

// Какие ресурсы падают в каждой зоне (индекс зоны → список).
export const ZONE_RESOURCES: Record<number, string[]> = {
  0: ["wood", "leather", "herb"],
  1: ["ore", "bone", "crystal"],
  2: ["herb", "leather", "essence"],
  3: ["crystal", "gem", "essence"],
  4: ["darkmatter", "voidshard", "essence"],
  5: ["essence", "gem", "crystal"],
  6: ["bone", "herb", "wood"],
  7: ["ore", "crystal", "darkmatter"],
  8: ["voidshard", "darkmatter", "gem"],
};

// Рецепты крафта.
export interface CraftRecipe {
  id: string; name: string; icon: string; desc: string;
  mats: { type: string; amount: number }[];
  result: { kind: "potion" | "gold" | "gem" | "stone" | "rune"; value?: number };
}
export const CRAFT_RECIPES: CraftRecipe[] = [
  { id: "c_potion", name: "Настой бодрости", icon: "🧪", desc: "Сварить 1 зелье (45% HP)", mats: [{ type: "herb", amount: 5 }], result: { kind: "potion", value: 1 } },
  { id: "c_potion5", name: "Аптечка гоблина", icon: "🧴", desc: "Сварить 5 зелий", mats: [{ type: "herb", amount: 20 }, { type: "wood", amount: 5 }], result: { kind: "potion", value: 5 } },
  { id: "c_stone0", name: "Простой камень", icon: "🪨", desc: "Крафт простого камня заточки (30%)", mats: [{ type: "ore", amount: 12 }, { type: "bone", amount: 6 }], result: { kind: "stone", value: 0 } },
  { id: "c_stone1", name: "Необычный камень", icon: "🪨", desc: "Крафт необычного камня заточки (45%)", mats: [{ type: "ore", amount: 20 }, { type: "crystal", amount: 8 }], result: { kind: "stone", value: 1 } },
  { id: "c_stone2", name: "Редкий камень", icon: "🪨", desc: "Крафт редкого камня заточки (60%)", mats: [{ type: "ore", amount: 30 }, { type: "gem", amount: 10 }], result: { kind: "stone", value: 2 } },
  { id: "c_gold", name: "Меняла", icon: "💰", desc: "Обменять ресурсы на 500 золота", mats: [{ type: "wood", amount: 15 }, { type: "leather", amount: 10 }], result: { kind: "gold", value: 500 } },
  { id: "c_gem", name: "Кристальная крошка", icon: "💎", desc: "Выжать 5 кристаллов из самоцветов", mats: [{ type: "gem", amount: 10 }, { type: "crystal", amount: 10 }], result: { kind: "gem", value: 5 } },
];

/* ================= ЭКСПЕДИЦИЯ (эндгейм под руны) ================= */
// Аналог глубин Портала, но «ключом» служат скрафченные руны.
// Тир руны = уровень этапа: растут монстры, награды и шанс Крови Демона.
export const EXPEDITION_MAX_TIER = 8;

export interface ExpeditionTierDef {
  tier: number;
  roman: string;
  resourceZone: number; // чьи ресурсы капают с боссов этапа (индекс зоны)
  runeCost: { type: string; amount: number }[]; // цена крафта руны этого тира
}

export const EXPEDITION_TIERS: ExpeditionTierDef[] = [
  { tier: 1, roman: "I", resourceZone: 0, runeCost: [{ type: "wood", amount: 25 }, { type: "leather", amount: 15 }, { type: "herb", amount: 10 }] },
  { tier: 2, roman: "II", resourceZone: 1, runeCost: [{ type: "ore", amount: 30 }, { type: "bone", amount: 20 }, { type: "crystal", amount: 12 }] },
  { tier: 3, roman: "III", resourceZone: 2, runeCost: [{ type: "herb", amount: 40 }, { type: "leather", amount: 30 }, { type: "essence", amount: 15 }] },
  { tier: 4, roman: "IV", resourceZone: 3, runeCost: [{ type: "crystal", amount: 45 }, { type: "gem", amount: 25 }, { type: "essence", amount: 20 }] },
  { tier: 5, roman: "V", resourceZone: 4, runeCost: [{ type: "darkmatter", amount: 40 }, { type: "voidshard", amount: 25 }, { type: "essence", amount: 30 }] },
  { tier: 6, roman: "VI", resourceZone: 5, runeCost: [{ type: "essence", amount: 60 }, { type: "gem", amount: 40 }, { type: "crystal", amount: 45 }] },
  { tier: 7, roman: "VII", resourceZone: 6, runeCost: [{ type: "bone", amount: 75 }, { type: "herb", amount: 60 }, { type: "wood", amount: 50 }] },
  { tier: 8, roman: "VIII", resourceZone: 8, runeCost: [{ type: "ore", amount: 90 }, { type: "crystal", amount: 70 }, { type: "darkmatter", amount: 55 }] },
];

export const expeditionDef = (tier: number): ExpeditionTierDef =>
  EXPEDITION_TIERS[Math.min(Math.max(1, tier), EXPEDITION_MAX_TIER) - 1] ?? EXPEDITION_TIERS[0];

// Сила монстров и щедрость награды этапа.
// Здоровье — главный тормоз этапа (×1.35 с тиром), урон растёт мягко (×1.12):
// тир обязан чувствоваться как «долго и толсто», а не как «умираю до первого
// удара». Прежние ×1.25 урона на VIII тире давали ×5.7 урона при том же hero HP.
export const expeditionHpMult = (tier: number) => Math.pow(1.35, Math.max(0, tier - 1));
export const expeditionDmgMult = (tier: number) => Math.pow(1.12, Math.max(0, tier - 1));
export const expeditionGoldMult = (tier: number) => 1 + 0.4 * Math.max(0, tier - 1);
export const expeditionXpMult = (tier: number) => 1 + 0.25 * Math.max(0, tier - 1);
export const expeditionShardMult = (tier: number) => 1 + 0.35 * Math.max(0, tier - 1);
export const expeditionBloodChance = (tier: number) => 0.05 + 0.015 * Math.max(0, tier - 1);

// XP питомцу за босса этапа: связка «эндгейм → питомцы».
export const expeditionPetXp = (tier: number) => 25 * Math.max(1, tier);

// Руны экспедиции: ключи к этапам эндгейма. Руна тира T = пропуск на этап T.
export const EXPEDITION_RUNE_RECIPES: CraftRecipe[] = EXPEDITION_TIERS.map(t => ({
  id: `c_rune_t${t.tier}`,
  name: `Руна экспедиции ${t.roman}`,
  icon: "ᚱ",
  desc: `Ключ к этапу ${t.roman}`,
  mats: t.runeCost,
  result: { kind: "rune" as const, value: t.tier },
}));

/* ================= ПЕЧАТИ АРХЕТИПОВ: СМЕНА ЗАЩИТЫ ВЕЩИ =================
 * Переливка — это смена работы предмета (броня режет физический урон, уклонение
 * снимает удар целиком, блок половинит любой), а не покупная мощность: по замеру
 * tools/swappreview.ts одна вещь двигает снижение сетом в среднем на 3.5 п.п.
 * Награда — диверсификация: смешанный держит лучше чистого (глубина 20: 44.9%
 * против 27.2/39.5/39.3, потому что броня живёт только против физики). Цена
 * собрана из трёх разных веток контента: печати несёт босс своего данжа,
 * ресурсы — из трёх разных поясов зон, золото растёт с редкостью и глубиной
 * вещи. «Пошёл да поменял» здесь не работает.
 */
export type SigilSource = "portal" | "exp" | "raid";

export interface DefenceSigil {
  key: string; name: string; icon: string;
  /** Цвет темы панели: подставляется в рамку и подложку плитки архетипа. */
  color: string;
  /** Архетип, который эта печать ставит на вещь. */
  to: DefKey;
  source: SigilSource;
  /** Где именно её оставляют — текст подсказки и теста на удачу. */
  sourceName: string;
  /** Шанс с одного убитого босса источника. */
  chance: number;
}

export const DEFENCE_SIGILS: DefenceSigil[] = [
  { key: "sigil_iron", name: "Печать Стали", icon: "⚙️", color: "#aab4c2", to: "armor", source: "portal", sourceName: "главари Портала Бездны", chance: 0.32 },
  { key: "sigil_wind", name: "Печать Ветра", icon: "🪶", color: "#7fe8c8", to: "dodge", source: "exp", sourceName: "боссы Экспедиции", chance: 0.32 },
  { key: "sigil_oath", name: "Печать Обета", icon: "🛡️", color: "#f0b429", to: "block", source: "raid", sourceName: "походные главари и босс ГВ", chance: 0.32 },
];

/** Как архетип называют игроку: это работа вещи, а не имя стата с единицей. */
export const ARCHETYPE_LABEL: Record<DefKey, string> = { armor: "Броня", dodge: "Уклонение", block: "Блок" };

export const SIGIL_BY_TARGET: Record<DefKey, DefenceSigil> = DEFENCE_SIGILS.reduce(
  (acc, s) => ({ ...acc, [s.to]: s }), {}) as Record<DefKey, DefenceSigil>;

/** Столько боссов источника подряд без дропа — и следующая печать гарантирована. */
export const SIGIL_PITY = 8;

/** Цена свопа: печати дорожают по номеру смены на этой вещи (1 → 3 → 6). */
export const SWAP_SIGIL_STEPS = [1, 3, 6];
/** Расходники расковки: три пояса зон — низ (кожа), середина (кристалл), верх (тёмная материя). */
export const SWAP_MATERIALS: { type: string; base: number }[] = [
  { type: "leather", base: 10 },
  { type: "crystal", base: 8 },
  { type: "darkmatter", base: 4 },
];
export const SWAP_GOLD_BASE = 1200;

/** Пояс вещи 1..4: у порталного лута это тир глубины, у остального — ilvl. */
export function swapBand(item: Pick<Item, "ilvl" | "lootDepth">): number {
  return item.lootDepth !== undefined ? lootTier(item.lootDepth)
    : 1 + Math.min(3, Math.floor((Math.max(1, Math.floor(item.ilvl || 1)) - 1) / 24));
}

export interface SwapCost {
  sigil: { key: string; amount: number };
  mats: { type: string; amount: number }[];
  gold: number;
}

/**
 * Что стоит перевести вещь в архетип `to`. `swaps` — сколько раз её уже
 * переводили, дальше цена растёт и по числу смен, и по поясу предмета.
 */
export function swapCost(item: Item, to: DefKey, swaps = item.swaps ?? 0): SwapCost {
  const step = Math.min(Math.max(0, Math.floor(swaps) || 0), SWAP_SIGIL_STEPS.length - 1);
  const band = swapBand(item);
  const rarity = Math.min(5, Math.max(0, Math.floor(item.rarity) || 0));
  return {
    sigil: { key: SIGIL_BY_TARGET[to].key, amount: SWAP_SIGIL_STEPS[step] },
    mats: SWAP_MATERIALS.map(m => ({ type: m.type, amount: Math.ceil(m.base * (1 + 0.5 * (band - 1)) * (1 + step)) })),
    gold: SWAP_GOLD_BASE * band * (1 + rarity) * (1 + step),
  };
}

/* ================= РОГАЛИК: АЛТАРЬ (МЕТА) ================= */
export interface MetaDef {
  id: string; name: string; icon: string; max: number; cost: (rank: number) => number;
  desc: (rank: number) => string;
  dmgPct?: number; hpPct?: number; goldPct?: number; luck?: number; xpPct?: number;
}
// Цена ранга Алтаря растёт быстрее линейной. Алтарь — главный сток осколков
// (престиж его не сбрасывает), поэтому он должен пережить несколько недель, а не
// выгорать за вечер: прежняя шкала (6410) закрывалась за сутки, версия с max 10
// закрывалась на 14-е сутки, и к 30-м суткам лежало 16 000 неиспользованных
// осколков (замер симулятора). Теперь вся полка стоит ~36к — это месяц сбора.
const metaCost = (base: number) => (r: number) => Math.round(base * (r + 1) * (1 + 0.24 * r));
export const META: MetaDef[] = [
  { id: "temper", name: "Закалка", icon: "sword", max: 14, cost: metaCost(25), dmgPct: 3, desc: r => `+${r * 3}% к урону` },
  { id: "hide", name: "Шкура носорога", icon: "shield", max: 14, cost: metaCost(25), hpPct: 2, desc: r => `+${r * 2}% к HP` },
  { id: "hunch", name: "Предчувствие", icon: "clover", max: 14, cost: metaCost(20), luck: 2, desc: r => `+${r * 2} к удаче` },
  { id: "greed", name: "Алчность", icon: "coin", max: 14, cost: metaCost(20), goldPct: 3, desc: r => `+${r * 3}% к золоту` },
  { id: "savant", name: "Мудрец", icon: "book", max: 14, cost: metaCost(20), xpPct: 2, desc: r => `+${r * 2}% к опыту` },
];

/**
 * Стоимость постоянного Алтаря по рангам. Нужна только миграции возврата:
 * игроки, выкупившие ранги до переделки, получают осколки обратно один раз.
 */
export const metaRankRefund = (id: string, rank: number): number => {
  const def = META.find(m => m.id === id);
  if (!def) return 0;
  let sum = 0;
  for (let r = 0; r < rank; r++) sum += def.cost(r);
  return sum;
};

/* ================= РОГАЛИК: МОДИФИКАТОРЫ ЗАБЕГА (АЛТАРЬ) ================= */
export interface RunModDef {
  id: string; name: string; icon: string; base: number; desc: (stacks: number) => string;
}
// Алтарь стал контрактом: модификаторы покупаются на один забег и сгорают при
// входе. Цена k-го мода в связке растёт в RUN_MOD_CHAIN_MULT раз — связка ради
// дропа становится выбором, а не рутиной. Счётчик связки обнуляется после
// забега: это сток осколков, а не вечная стена, как у прежних постоянных бонусов.
export const RUN_MOD_CHAIN_MULT = 1.6;
export const RUN_MOD_STACK_MAX = 5;
export const RUN_MOD_LOADOUT_MAX = 8;
// Шанс дропа за каждый мод в связке: риск обязан оплачиваться частотой дропа,
// иначе связка из трёх модов — просто налог на азарт.
export const RUN_MOD_DROP_PER = 0.12;
export const RUN_MOD_LUCK_PER = 4;
export const RUN_MODS: RunModDef[] = [
  { id: "rage", name: "Ярость", icon: "flame", base: 30, desc: s => `Мобы наносят +${30 * s}% урона` },
  { id: "thick", name: "Толща", icon: "shield", base: 30, desc: s => `У мобов +${50 * s}% HP` },
  { id: "elite", name: "Элита", icon: "crown", base: 40, desc: s => `Ур. мобов +${5 * s}, урон +${12 * s}%, HP +${20 * s}%, золото +${25 * s}%` },
  { id: "greed", name: "Жадность", icon: "coin", base: 25, desc: s => `Золота с мобов +${50 * s}%` },
  { id: "rare", name: "Редкость", icon: "gem", base: 45, desc: s => `+${RUN_MOD_LUCK_PER * s} к удаче: редкость дропа выше` },
];
/** Цена следующего мода в связке: chain = сколько модов уже лежит в связке. */
export const runModCost = (def: RunModDef, chain: number): number =>
  Math.round(def.base * Math.pow(RUN_MOD_CHAIN_MULT, Math.max(0, Math.floor(chain))));

export const RUN_WAVES = 20;
export const RUN_BOSS_EVERY = 5;
/**
 * Пауза на смене волны в забеге: труп доигрывает падение, следующая тварь
 * выходит на позицию, и игрок видит границу волны. Без неё тик успевал закрыть
 * две волны сразу (замечание игрока: «12 волна, картинка остановилась — бац, я
 * на 14-й»): автоатака убивала цель, runKill спавнил следующую, и тот же тик
 * добивал её скилом. За 20 волн это +12 секунд забега, золотой выхлоп не трогает.
 */
export const RUN_SPAWN_GAP = 0.6;
/**
 * Та же граница волны на ферме: после убийтия новая тварь входит с паузой,
 * за которую никто не бьёт, и экран показывает плашку «ВОЛНА N» (farmTick,
 * BattleScreen). Чуть корешно-гэповской: ферма тикает быстрее забеговых волн.
 */
export const FARM_SPAWN_GAP = 0.55;
/** Период замахивания босса пати-подземелья: с шагом в 1 с босс почти не бьёт. */
export const PARTY_BOSS_SWING = 0.7;
/**
 * Глотков зелья на один забег — как заряды фляг в PoE: пояс кормит ферму, а не
 * превращает спуск в бесконечное лечение. Без лимита полный пояс (40 ячеек по 45%
 * = ~18 поясов здоровья) перекрывал всю цену лестницы: замер 5 сидами после
 * пробития брони — Портал 20-й глубины 426 забегов, 426 побед при худшем здоровье
 * 0.28, то есть дно снова было кнопкой, а не проверкой билда.
 * 10 — это 4.5 пояса сверху к одному поясу героя и четырём лечениям с боссов:
 * всего ~6.5. Цена дна при митигации 0.68 выходит ~6.3 пояса, при 0.53 — ~7.3,
 * то есть дно остаётся проходимым, но только для билда, который собрал броню,
 * уклон или вампиризм, а не для любого пояса, набитого зельями.
 */
export const RUN_POTION_CHARGES = 10;
// Провал забега платит втрое меньше пройденного: «зашёл → умер на 40-й секунде»
// не должен быть выгоднее честной победы. Числа держатся от дневного дохода:
// полностью пройденный этап I даёт ~142 осколка, пятнадцать забегов в день —
// ~2к, а Алтарь стоит ~13к. Прежняя шкала (base×2 + 120 за победу) при бесплатном
// этапе I приносила 31к осколков за сутки спам-режима на единственный сток в игре.
export const shardReward = (wave: number, bosses: number, win: boolean) => {
  const base = wave * 1.5 + bosses * 8;
  return win ? Math.round(base + 80) : Math.ceil(base * 0.3);
};

/* ================= VIP ================= */
export interface VipDef {
  name: string; color: string; cost: number;
  goldPct: number; xpPct: number; luck: number; dmgPct: number; hpPct: number; offlinePct: number;
  respawn: number; // секунды до автовоскрешения
  perks: string[];
}
export const VIP_LEVELS: VipDef[] = [
    {
    name: "Бронза", color: "#cd7f32", cost: 150,
    goldPct: 7, xpPct: 3, luck: 0, dmgPct: 0, hpPct: 0, offlinePct: 0, respawn: 2.5,
    perks: ["+7% золото", "+3% опыт", "Воскрешение за 2.5 с"],
  },
  {
    name: "Серебро", color: "#c9d4de", cost: 400,
    goldPct: 12, xpPct: 7, luck: 7, dmgPct: 0, hpPct: 0, offlinePct: 8, respawn: 2,
    perks: ["+12% золото", "+7% опыт", "+7 удача", "+8% офлайн-доход", "Воскрешение за 2 с"],
  },
  {
    name: "Золото", color: "#f0b429", cost: 900,
    goldPct: 18, xpPct: 10, luck: 12, dmgPct: 7, hpPct: 7, offlinePct: 17, respawn: 1.5,
    perks: ["+18% золото", "+10% опыт", "+12 удача", "+7% урон", "+7% HP", "Воскрешение за 1.5 с"],
  },
  {
    name: "Платина", color: "#9fd8e8", cost: 2000,
    goldPct: 27, xpPct: 15, luck: 19, dmgPct: 12, hpPct: 10, offlinePct: 27, respawn: 1,
    perks: ["+27% золото", "+15% опыт", "+19 удача", "+12% урон", "+10% HP", "Воскрешение за 1 с"],
  },
  {
    name: "Бездна", color: "#c084fc", cost: 4500,
    goldPct: 40, xpPct: 20, luck: 27, dmgPct: 20, hpPct: 17, offlinePct: 40, respawn: 0.5,
    perks: ["+40% золото", "+20% опыт", "+27 удача", "+20% урон", "+17% HP", "Воскрешение за 0.5 с"],
  },
];

/* ================= ЗАТОЧКА СЛОТОВ ================= */
// Бонус заточки: +% к БАЗЕ предмета (урон/HP/броня) за каждый уровень. Процентные
// аффиксы и крит не множатся — см. sharpenMult в logic.ts.
// Привязана к слоту: сменил шмотку — бонус остался.
export const SLOT_UP_BONUS = 5; // % за уровень
// Лестница из 25 ступеней выкупалась за пять дней дешёвыми камнями, и дальше
// шкала не росла: «заточка 200» на 5-е сутки и 17 500 неиспользованных камней
// к 30-м суткам (замер симулятора). Ступеней больше, каждая дороже предыдущей.
// Камни — и есть ограничитель: за месяц ферма даёт ~16 000 штук, а вся лестница
// во всех восьми слотах стоит ~10 000 (замер 05.12: прежняя цена 1–10 камней
// съедала 1 400 из них, то есть 8% дохода, и слоты закрывались к 13-м суткам).
export const SLOT_UP_MAX = 40;

// Заточка: золото + камни, обе цены растут с уровнем. Шанс зависит от качества
// камня и падает с уровнем заточки.
export const SHARPEN_COST_GOLD = 500;
export const sharpenGoldCost = (lvl: number) => Math.round(SHARPEN_COST_GOLD * (1 + lvl * 0.9));
export const sharpenStones = (lvl: number) => Math.round(8 * Math.pow(1.06, lvl));
// Камни заточки: чем выше качество, тем выше базовый шанс.
export const SHARPEN_STONES = [
  { key: "stone_common", name: "Простой камень", chance: 30, color: "#9aa5b1" },
  { key: "stone_uncommon", name: "Необычный камень", chance: 45, color: "#4ade80" },
  { key: "stone_rare", name: "Редкий камень", chance: 60, color: "#38bdf8" },
  { key: "stone_epic", name: "Эпический камень", chance: 75, color: "#a855f7" },
  { key: "stone_legendary", name: "Легендарный камень", chance: 90, color: "#f0b429" },
] as const;
// Падение шанса за каждый уровень заточки (простой на 13-й заточке даёт ~1.4%).
export const SHARPEN_DROP_PER_LVL = 2.2;
export const SHARPEN_MIN_CHANCE = 1;
export const sharpenChance = (stoneIdx: number, level: number) => {
  const base = SHARPEN_STONES[stoneIdx]?.chance ?? 30;
  return Math.max(SHARPEN_MIN_CHANCE, Math.round(base - level * SHARPEN_DROP_PER_LVL));
};

/* ================= СЕЗОННЫЕ ИВЕНТЫ ================= */
// Ограниченные по времени события: во время окна (startTs..endTs) за игровую
// активность (убийства, золото, ресурсы) копятся очки ивента, которые открывают
// ступени наград. Время — epoch ms. Если событий несколько, активным считается
// то, чьё окно содержит текущий момент (при совпадении — с наибольшим приоритетом).
export type SeasonalMetric = "kills" | "bosses" | "gold" | "resources";

export interface SeasonalReward {
  gold?: number;
  gems?: number;
  potions?: number;
  box?: { minRarity: number; name: string };
}

export interface SeasonalTier {
  pts: number;              // сколько очков нужно для ступени
  reward: SeasonalReward;
  label: string;            // подпись награды (например, «Королевский ларец»)
}

export interface SeasonalEventDef {
  id: string;
  name: string;
  icon: string;
  desc: string;
  startTs: number;
  endTs: number;
  metric: SeasonalMetric;
  perPoint: number;         // сколько единиц метрики дают 1 очко
  tiers: SeasonalTier[];
}

const D = 24 * 3600 * 1000;

// Окно ивента = календарный месяц. Каждый ивент занимает свой месяц,
// поэтому в любой момент есть активный ивент (для теста и реальной игры).
function monthWindow(monthOffset: number): { startTs: number; endTs: number } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset + 1, 1, 0, 0, 0, 0));
  return { startTs: start.getTime(), endTs: end.getTime() };
}

const FEAST = monthWindow(0);
const HARVEST = monthWindow(1);
const COLLECT = monthWindow(2);

export const SEASONAL_EVENTS: SeasonalEventDef[] = [
  {
    id: "goblin_feast",
    name: "Пир Гоблина",
    icon: "goblin",
    desc: "Гоблины накрыли поляну. Убивай врагов — собирай очки на праздничный ларь.",
    startTs: FEAST.startTs,
    endTs: FEAST.endTs,
    metric: "kills",
    perPoint: 3,             // каждые 3 убийства = 1 очко
    tiers: [
      { pts: 5, reward: { gold: 300 }, label: "300 золота" },
      { pts: 12, reward: { potions: 2 }, label: "2 зелья" },
      { pts: 25, reward: { box: { minRarity: 2, name: "Королевский ларец" } }, label: "Королевский ларец" },
      { pts: 45, reward: { gems: 10 }, label: "10 кристаллов" },
      { pts: 70, reward: { box: { minRarity: 3, name: "Ларец редкости" } }, label: "Ларец редкости" },
    ],
  },
  {
    id: "harvest_moon",
    name: "Кровавая жатва",
    icon: "flame",
    desc: "Луна красна — боссы теряют голову. Собирай очки с убитых боссов и их золота.",
    startTs: HARVEST.startTs,
    endTs: HARVEST.endTs,
    metric: "bosses",
    perPoint: 1,             // каждый босс = 1 очко
    tiers: [
      { pts: 3, reward: { gold: 800 }, label: "800 золота" },
      { pts: 7, reward: { gems: 8 }, label: "8 кристаллов" },
      { pts: 14, reward: { box: { minRarity: 3, name: "Ларец редкости" } }, label: "Ларец редкости" },
    ],
  },
  {
    id: "collector",
    name: "Сборщик Бездны",
    icon: "bag",
    desc: "Бездна собирает ресурсы. Фарми зоны — копи очки ивента за добытые ресурсы.",
    startTs: COLLECT.startTs,
    endTs: COLLECT.endTs,
    metric: "resources",
    perPoint: 5,             // каждые 5 ресурсов = 1 очко
    tiers: [
      { pts: 10, reward: { gold: 400 }, label: "400 золота" },
      { pts: 25, reward: { box: { minRarity: 2, name: "Королевский ларец" } }, label: "Королевский ларец" },
      { pts: 50, reward: { gems: 15 }, label: "15 кристаллов" },
    ],
  },
];

/** Активный сезонный ивент в момент времени now (epoch ms), или null. */
export function activeSeasonalEvent(now = Date.now()): SeasonalEventDef | null {
  const hits = SEASONAL_EVENTS.filter(e => now >= e.startTs && now <= e.endTs);
  if (!hits.length) return null;
  // при совпадении окон берём самый «свежий» (по концу окна)
  hits.sort((a, b) => b.endTs - a.endTs);
  return hits[0];
}

/* ================= ПРЕСТИЖ ================= */
export const PRESTIGE_CONFIG = {
  // Индекс последней зоны: престиж открывается, когда открыты все зоны.
  // Производное от ZONES.length — добавление новой зоны не закрывает гейт навсегда.
  minZone: ZONES.length - 1,
  // Сброс откатывает прогресс до этой точки: заново дойти до последней зоны
  // дешевле, чем сидеть без сброса, но цикл занимает несколько дней.
  zonesAfterReset: 2,
  essencePerZone: 2, // эссенции за открытую зону
  essencePerTier: 3, // за пройденный этап Экспедиции
  essencePerPortal: 5, // за пройденную глубину Портала
  essencePerClear: 1, // за каждые две полные зачистки зон
  baseBonusPct: 3, // базовый бонус к урону/HP за престиж
  // Сколько сбросов вообще учитывается в базовом бонусе. Без потолка «+3% за
  // престиж» превращает фарм сбросов в экспоненту (замер: 5961 сброс за неделю
  // = +180 000% урона). Дальше ценны только ветки и таланты, они ограничены сами.
  bonusCap: 15,
  talentPointsPerPrestige: 3, // очков талантов за престиж
};

/** Вечный % к урону и HP за число сбросов — с потолком bonusCap. */
export const prestigeBaseBonusPct = (count: number) =>
  Math.min(PRESTIGE_CONFIG.bonusCap, Math.max(0, count)) * PRESTIGE_CONFIG.baseBonusPct;

export const PRESTIGE_BONUSES = [
    { id: "dmgPct", name: "Сила Бездны", icon: "sword", desc: "+2% урона", costBase: 1, costMult: 1.5, baseCost: 1, maxLevel: 10, valuePerLevel: 2, description: "+2% урона" },
  { id: "hpPct", name: "Плоть Бездны", icon: "heart", desc: "+2% HP", costBase: 1, costMult: 1.5, baseCost: 1, maxLevel: 10, valuePerLevel: 2, description: "+2% HP" },
  { id: "goldPct", name: "Жадность Бездны", icon: "coin", desc: "+1% золота", costBase: 2, costMult: 1.6, baseCost: 2, maxLevel: 10, valuePerLevel: 1, description: "+1% золота" },
  { id: "xpPct", name: "Мудрость Бездны", icon: "book", desc: "+1% опыта", costBase: 2, costMult: 1.6, baseCost: 2, maxLevel: 10, valuePerLevel: 1, description: "+1% опыта" },
  { id: "crit", name: "Точность Бездны", icon: "target", desc: "+8% к шансу крита", costBase: 3, costMult: 1.7, baseCost: 3, maxLevel: 10, valuePerLevel: 8, description: "+8% к шансу крита" },
  { id: "critDmg", name: "Ярость Бездны", icon: "skull", desc: "+8% крит. урона", costBase: 3, costMult: 1.7, baseCost: 3, maxLevel: 10, valuePerLevel: 8, description: "+8% крит. урона" },
];

export const PRESTIGE_TALENTS = [
    { id: "essence_boost", name: "Собиратель сущности", icon: "gem", max: 5, costBase: 1, cost: 50, minPrestiges: 0, description: "+2% к получению эссенции" },
  { id: "auto_potion", name: "Авто-зелье", icon: "flask", max: 3, costBase: 2, cost: 100, minPrestiges: 0, description: "Авто-использование зелья" },
  { id: "luck_prestige", name: "Удача избранного", icon: "clover", max: 5, costBase: 2, cost: 80, minPrestiges: 1, description: "+1% удачи" },
  { id: "boss_damage", name: "Охотник на боссов", icon: "crown", max: 5, costBase: 3, cost: 150, minPrestiges: 2, description: "+2% урона по боссам" },
  { id: "offline_essence", name: "Эссенция офлайн", icon: "clock", max: 3, costBase: 4, cost: 200, minPrestiges: 3, description: "+8% эссенции офлайн" },
];

/* ================= БЕСТИАРИЙ ================= */
// Запись рождается от реального убийства: first kill открывает страницу,
// BESTIARY_STUDY_KILLS убийств — «изучено» и даёт разовую награду.
export const BESTIARY_STUDY_KILLS = 25;
export const BESTIARY_STUDY_GOLD = 750;
export const BESTIARY_BONUSES = [
  { threshold: 5, bonus: { dmgPct: 1 }, desc: "+1% урона за 5 уникальных монстров" },
  { threshold: 10, bonus: { hpPct: 2 }, desc: "+2% HP за 10 уникальных монстров" },
  { threshold: 15, bonus: { crit: 5 }, desc: "крит +5% от базы за 15 уникальных монстров" },
    { threshold: 20, bonus: { goldPct: 3 }, desc: "+3% золота за 20 уникальных монстров" },
  { threshold: 25, bonus: { xpPct: 3 }, desc: "+3% опыта за 25 уникальных монстров" },
];

/* ================= BATTLE PASS ================= */
export const BATTLE_PASS_CONFIG = {
  seasonDurationDays: 28,
  maxLevel: 50,
  xpPerLevel: 1000,
  xpLevelMult: 1.08,
  premiumPrice: 499, // кристаллы
};

/**
 * Подарок Боевого пропуска. Все типы обязаны реально начисляться: прежний
 * редьюсер понимал только gold и gems, поэтому зелья, осколки, предметы, ауры,
 * титулы и питомцы из обеих веток не выдавались никогда — премиум за 499 💎
 * не приносил ничего, кроме 100 кристаллов на 12-м уровне.
 * Аур и скинов в игре не существует (их нечем показать), поэтому косметика
 * здесь — титулы: они хранятся в сейве и носятся рядом с именем героя.
 */
export type BpReward =
  | { tier: number; type: "gold"; amount: number; icon?: string }
  | { tier: number; type: "gems"; amount: number; icon?: string }
  | { tier: number; type: "potion"; amount: number; icon?: string }
  | { tier: number; type: "shards"; amount: number; icon?: string }
  | { tier: number; type: "stone"; stone: "stone_rare" | "stone_epic" | "stone_legendary"; amount: number; icon?: string }
  | { tier: number; type: "item"; rarity: Rarity; slot?: BaseSlot; icon?: string }
  | { tier: number; type: "pet"; id: string; name: string; icon?: string }
  | { tier: number; type: "title"; id: string; name: string; icon?: string };

export const BATTLE_PASS_REWARDS_FREE: BpReward[] = [
  { tier: 1, type: "gold", amount: 5000, icon: "coin" },
  { tier: 2, type: "potion", amount: 3, icon: "flask" },
  { tier: 3, type: "gold", amount: 7500, icon: "coin" },
  { tier: 4, type: "gems", amount: 10, icon: "gem" },
  { tier: 5, type: "shards", amount: 5, icon: "crystal" },
  { tier: 6, type: "gold", amount: 10000, icon: "coin" },
  { tier: 7, type: "potion", amount: 4, icon: "flask" },
  { tier: 8, type: "stone", stone: "stone_rare", amount: 1, icon: "stone" },
  { tier: 9, type: "gold", amount: 12500, icon: "coin" },
  { tier: 10, type: "gems", amount: 15, icon: "gem" },
  { tier: 15, type: "shards", amount: 8, icon: "crystal" },
  { tier: 20, type: "gold", amount: 20000, icon: "coin" },
  { tier: 25, type: "item", rarity: 3 as Rarity, icon: "bag" },
  { tier: 30, type: "potion", amount: 6, icon: "flask" },
  { tier: 35, type: "gold", amount: 30000, icon: "coin" },
  { tier: 40, type: "stone", stone: "stone_epic", amount: 1, icon: "stone" },
  { tier: 45, type: "gems", amount: 25, icon: "gem" },
  { tier: 50, type: "title", id: "season_keeper", name: "Хранитель Сезона", icon: "crown" },
];

export const BATTLE_PASS_REWARDS_PREMIUM: BpReward[] = [
  { tier: 1, type: "item", rarity: 3 as Rarity, slot: "armor" as BaseSlot, icon: "armor" },
  { tier: 3, type: "title", id: "firelord", name: "Повелитель Огня", icon: "flame" },
  { tier: 5, type: "pet", id: "wisp", name: "Огонёк", icon: "paw" },
  { tier: 7, type: "item", rarity: 3 as Rarity, slot: "amulet" as BaseSlot, icon: "amulet" },
  { tier: 10, type: "gems", amount: 80, icon: "gem" },
  { tier: 12, type: "shards", amount: 15, icon: "crystal" },
  { tier: 15, type: "pet", id: "golem", name: "Каменный голем", icon: "paw" },
  { tier: 17, type: "item", rarity: 4 as Rarity, slot: "weapon" as BaseSlot, icon: "weapon" },
  { tier: 20, type: "stone", stone: "stone_epic", amount: 2, icon: "stone" },
  { tier: 25, type: "title", id: "voidwalker", name: "Идущий в Пустоте", icon: "skull" },
  { tier: 30, type: "pet", id: "raven", name: "Ворон", icon: "paw" },
  { tier: 35, type: "item", rarity: 4 as Rarity, slot: "ring" as BaseSlot, icon: "ring" },
  { tier: 40, type: "gems", amount: 120, icon: "gem" },
  { tier: 45, type: "pet", id: "dragon_whelp", name: "Детёныш дракона", icon: "paw" },
  { tier: 50, type: "item", rarity: 5 as Rarity, slot: "armor" as BaseSlot, icon: "abyss" },
];

/** Титулы из наград пропуска: id → название. Экран героя и экран пропуска берут имена отсюда. */
export const TITLES: Record<string, string> = Object.fromEntries(
  [...BATTLE_PASS_REWARDS_FREE, ...BATTLE_PASS_REWARDS_PREMIUM]
    .filter((r): r is Extract<BpReward, { type: "title" }> => r.type === "title")
    .map(r => [r.id, r.name]),
);

/* ================= ПИТОМЦЫ ================= */
export interface PetDef {
  id: string;
  name: string;
  icon: string;
  rarity: Rarity;
  passiveBonus: Partial<Record<StatKey, number>>;
  lifesteal?: number;
  dodge?: number;
  autoLoot?: boolean;
  goldPct?: number;
  free: boolean; // бесплатный ли питомец
  bonusDescription: string; // описание пассивного бонуса
  levelUpCost: number; // стоимость повышения уровня
  unlockLevel: number;
  svg?: string; // SVG спрайт питомца
}

// SVG шаблоны для питомцев
const PET_SVGS: Record<string, string> = {
  imp: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="impGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" style="stop-color:#ff6b6b"/>
        <stop offset="100%" style="stop-color:#c92a2a"/>
      </linearGradient>
    </defs>
    <g class="pet-animate-bob">
      <ellipse cx="16" cy="20" rx="8" ry="7" fill="url(#impGrad)"/>
      <circle cx="12" cy="18" r="2.5" fill="#fff"/>
      <circle cx="20" cy="18" r="2.5" fill="#fff"/>
      <circle cx="13" cy="18" r="1" fill="#000"/>
      <circle cx="21" cy="18" r="1" fill="#000"/>
      <path d="M14 22 Q16 24 18 22" stroke="#000" stroke-width="1.5" fill="none"/>
      <path d="M8 14 L12 18 M24 14 L20 18" stroke="#ff8787" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="16" cy="12" rx="3" ry="4" fill="#ff8787" opacity="0.8"/>
    </g>
  </svg>`,
  wisp: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="wispGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" style="stop-color:#fff"/>
        <stop offset="30%" style="stop-color:#74c0fc"/>
        <stop offset="100%" style="stop-color:#1864ab" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <g class="pet-animate-float">
      <circle cx="16" cy="16" r="10" fill="url(#wispGrad)"/>
      <circle cx="14" cy="14" r="3" fill="#fff" opacity="0.8"/>
      <circle cx="18" cy="18" r="2" fill="#fff" opacity="0.6"/>
      <circle cx="16" cy="16" r="4" fill="#74c0fc" opacity="0.3"/>
    </g>
  </svg>`,
  golem: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="golemGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" style="stop-color:#a8a8a8"/>
        <stop offset="100%" style="stop-color:#495057"/>
      </linearGradient>
    </defs>
    <g class="pet-animate-stomp">
      <rect x="10" y="12" width="12" height="14" rx="2" fill="url(#golemGrad)"/>
      <rect x="8" y="16" width="4" height="8" rx="1" fill="#868e96"/>
      <rect x="20" y="16" width="4" height="8" rx="1" fill="#868e96"/>
      <circle cx="14" cy="16" r="2" fill="#ffa94d"/>
      <circle cx="18" cy="16" r="2" fill="#ffa94d"/>
      <rect x="12" y="22" width="8" height="2" rx="1" fill="#495057"/>
      <rect x="14" y="8" width="4" height="4" fill="#868e96"/>
    </g>
  </svg>`,
  raven: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="ravenGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" style="stop-color:#212529"/>
        <stop offset="100%" style="stop-color:#495057"/>
      </linearGradient>
    </defs>
    <g class="pet-animate-fly">
      <ellipse cx="16" cy="18" rx="7" ry="5" fill="url(#ravenGrad)"/>
      <path d="M9 16 L4 10 L9 18 Z" fill="#212529"/>
      <path d="M23 16 L28 10 L23 18 Z" fill="#212529"/>
      <circle cx="14" cy="16" r="1.5" fill="#ff6b6b"/>
      <circle cx="18" cy="16" r="1.5" fill="#ff6b6b"/>
      <path d="M16 19 L16 22 L14 21 L18 21 Z" fill="#ffa94d"/>
      <path d="M10 14 L6 8 L10 16" stroke="#212529" stroke-width="2" fill="none"/>
      <path d="M22 14 L26 8 L22 16" stroke="#212529" stroke-width="2" fill="none"/>
    </g>
  </svg>`,
  dragon_whelp: `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="dragonGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" style="stop-color:#ff922b"/>
        <stop offset="100%" style="stop-color:#d9480f"/>
      </linearGradient>
    </defs>
    <g class="pet-animate-hover">
      <ellipse cx="16" cy="20" rx="9" ry="7" fill="url(#dragonGrad)"/>
      <path d="M7 18 L3 12 L8 17 Z" fill="#ff6b35"/>
      <path d="M25 18 L29 12 L24 17 Z" fill="#ff6b35"/>
      <circle cx="13" cy="18" r="2.5" fill="#fff"/>
      <circle cx="19" cy="18" r="2.5" fill="#fff"/>
      <circle cx="14" cy="18" r="1" fill="#000"/>
      <circle cx="20" cy="18" r="1" fill="#000"/>
      <path d="M16 22 L16 26 L14 25 L18 25 Z" fill="#ffd43b"/>
      <path d="M12 14 L10 10 L14 13 Z" fill="#ff6b35"/>
      <path d="M20 14 L22 10 L18 13 Z" fill="#ff6b35"/>
      <ellipse cx="16" cy="26" rx="4" ry="2" fill="#d9480f" opacity="0.5"/>
    </g>
  </svg>`,
};

export const PETS: PetDef[] = [
  { id: "imp", name: "Бесёнок", icon: "imp", rarity: 2 as Rarity, passiveBonus: { dmgPct: 1.5 }, free: true, bonusDescription: "+1.5% к урону (макс ⭐5)", levelUpCost: 20, unlockLevel: 10, svg: PET_SVGS.imp },
  { id: "wisp", name: "Огонёк", icon: "wisp", rarity: 3 as Rarity, passiveBonus: { xpPct: 3 }, autoLoot: true, free: false, bonusDescription: "+3% к опыту, автолут (макс ⭐5)", levelUpCost: 30, unlockLevel: 20, svg: PET_SVGS.wisp },
  { id: "golem", name: "Каменный голем", icon: "golem", rarity: 3 as Rarity, passiveBonus: { hpPct: 4, armor: 5 }, free: false, bonusDescription: "+4% HP, +5 брони (макс ⭐5)", levelUpCost: 40, unlockLevel: 25, svg: PET_SVGS.golem },
  { id: "raven", name: "Ворон", icon: "raven", rarity: 4 as Rarity, passiveBonus: { crit: 4, critDmg: 12 }, free: false, bonusDescription: "крит +4% от базы, +12% крит. урона (макс ⭐5)", levelUpCost: 60, unlockLevel: 35, svg: PET_SVGS.raven },
  { id: "dragon_whelp", name: "Детёныш дракона", icon: "dragon", rarity: 5 as Rarity, passiveBonus: { dmgPct: 3, hpPct: 3 }, lifesteal: 1, free: false, bonusDescription: "+3% урона, +3% HP, душегуб (макс ⭐5)", levelUpCost: 100, unlockLevel: 50, svg: PET_SVGS.dragon_whelp },
];

/** Прокачка питомца: уровень ×2.5% (кап ×1.5 на 20), звёзды +25% каждая (макс ⭐5 = ×2.75 суммарно). */
export const PET_LEVEL_GROWTH = 0.025;
export const PET_LEVEL_CAP = 20;
export const PET_STAR_CAP = 5;
/** Награда за подтверждённый сервером инвайт. Дублирует INVITE_REWARD_GEMS на сервере. */
export const INVITE_REWARD_GEMS = 50;
/** Подтверждённых инвайтов в сутки. Дублирует INVITE_MAX_PER_DAY на сервере. */
export const INVITE_MAX_PER_DAY = 3;
export const petLevelMult = (_level: number) => 1; // legacy: заменено petPowerMult(level, stars)
export const petPowerMult = (level: number, stars: number) =>
  Math.min(1.5, 1 + (Math.min(Math.max(1, level), PET_LEVEL_CAP) - 1) * PET_LEVEL_GROWTH) * (1 + Math.min(Math.max(0, stars), PET_STAR_CAP) * 0.25);
/** Звёзды: кормление дубликатом расходки питомца (эссенция/кровь/осколки) — цена растёт со звёздами. */
export const petStarCost = (stars: number) => ({ essence: 20 * (stars + 1), blood: 2 * (stars + 1) });

/* ================= РУНЫ (ключи этапов Экспедиции) ================= */
// Руна — только пропуск на этап: статов у неё нет, в шмотку они не вставляются.
// Имена и иконки оставлены как вкус наград, привязка к тиру — в `tier`.
export interface RuneDef {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export const RUNES: RuneDef[] = [
  { id: "rune_fire", name: "Руна Огня", icon: "flame", color: "#ff6b3d" },
  { id: "rune_ice", name: "Руна Льда", icon: "snow", color: "#4cc3ff" },
  { id: "rune_shadow", name: "Руна Тени", icon: "skull", color: "#9b7bd8" },
  { id: "rune_life", name: "Руна Жизни", icon: "heart", color: "#4ade80" },
  { id: "rune_gold", name: "Руна Богатства", icon: "coin", color: "#f0b429" },
  { id: "rune_xp", name: "Руна Знаний", icon: "book", color: "#38bdf8" },
  { id: "rune_luck", name: "Руна Удачи", icon: "clover", color: "#8ee06e" },
  { id: "rune_as", name: "Руна Скорости", icon: "bolt", color: "#fbbf24" },
];

/* ================= BASE BUILDINGS ================= */
export const BASE_BUILDINGS = [
  { id: "mine", name: "Шахта", icon: "pickaxe", baseCost: 1000, upgradeMult: 1.5, production: { ore: 100 } },
  { id: "lumber", name: "Лесопилка", icon: "tree", baseCost: 800, upgradeMult: 1.4, production: { wood: 120 } },
  // «Еда» ни в одном рецепте не участвовала, а травы — участвуют (зелья, руны,
  // крафт), поэтому ферма кормит именно кладовую крафта, а не мёртвый счётчик.
  { id: "farm", name: "Ферма", icon: "wheat", baseCost: 600, upgradeMult: 1.3, production: { herb: 150 } },
  { id: "barracks", name: "Казарма", icon: "shield", baseCost: 2000, upgradeMult: 1.6, production: {} },
  { id: "vault", name: "Хранилище", icon: "chest", baseCost: 1500, upgradeMult: 1.4, production: {} },
];

/* ================= ТУРНИР СЕЗОНА ================= */
// Надстройка над реальными дуэлями: очки начисляет duelFinish, награды
// считаются в золоте и жетонах. Кристаллы здесь не выдают: их считает только
// сервер (DUEL_RANK_CLAIM), а клиентское состояние подделать можно.
export const TOURNAMENT_CONFIG = {
  seasonDays: 7,
  pointsPerWin: 3,
  pointsPerLoss: 1,
};

// ~1 жетон в день + возвраты за победы: 10-15 дуэлей за сезон реалистично.
export const TOURNAMENT_TIERS = [
  { points: 9, gold: 2500, tokens: 1, name: "Претендент" },
  { points: 21, gold: 8000, tokens: 2, name: "Гладиатор" },
  { points: 36, gold: 20000, tokens: 3, name: "Чемпион Арены" },
];

/* ================= ОФЛАЙН-ДОХОД ================= */
// Единственный работающий AFK-механизм: накопление по offline-рейту при заходе.
// Предел и порог — отсюда же, чтобы вкладка «Офлайн» не врала про другие цифры.
export const OFFLINE_MIN_SEC = 90;
export const OFFLINE_CAP_SEC = 8 * 3600;
// Доля притока фермы, которую игрок получает, пока его нет. Раньше офлайн
// считался из DPS (dps/10 золота в секунду), и это ломало масштаб: DPS растёт
// со шмотом, а кран фермы ограничен полосой из десяти волн, поэтому час
// отсутствия на 2.4к дпс приносил 867к золота против ~130к у той же стойки в
// бою. С долей в 0.35 час сна = 21 минута игры на любой глубине.
export const OFFLINE_SHARE = 0.35;

/* ================= GUILD BOSS ================= */
export const GUILD_BOSS_CONFIG = {
  durationHours: 24,
  maxParticipants: 30,
  damageRewardRatio: 0.001,
  minDamageForReward: 1000,
  bossAttackInterval: 5, // секунд между ударами босса
  playerDamageMultiplier: 10, // урон = stats.dmg * (1+dmgPct/100) * 10
};

export const GUILD_BOSSES = [
  { id: "inferno_dragon", name: "Инфернальный Дракон", hp: 120000, armor: 50, icon: "dragon", dmg: 300 },
  { id: "abyss_lord", name: "Владыка Бездны", hp: 280000, armor: 80, icon: "skull", dmg: 500 },
  { id: "frost_giant", name: "Ледяной Великан", hp: 180000, armor: 100, icon: "snow", dmg: 400 },
  { id: "shadow_queen", name: "Королева Теней", hp: 450000, armor: 60, icon: "crown", dmg: 600 },
];

export const GUILD_BOSS_CONFIG_UPDATED = {
  durationHours: 24,
  maxParticipants: 30,
  bossAttackInterval: 5, // секунд между ударами босса
  playerAttackInterval: 1, // секунды между атаками игрока (по AS)
  bossDamageMin: 100,
  bossDamageMax: 500,
  playerDamageMultiplier: 10, // урон игрока = stats.dmg * (1+dmgPct/100) * 10
};

/* ================= BATTLE PASS: как капает опыт ================= */
// Пропуск раньше не получал xp никогда: покупка премиума за 499 💎 не давала
// ничего. Опыт капает с убийств — с тех же событий, что и золото/квесты.
export const BP_XP_PER_KILL = 2;
export const BP_XP_PER_BOSS = 40;
export const battlePassXpNeed = (level: number) => level * BATTLE_PASS_CONFIG.xpPerLevel;

/* ================= SOCIAL ================= */
export const SOCIAL_CONFIG = {
  friendBonusPct: 5,
  giftCooldownHours: 24,
  referrerBonusPct: 10,
  referralRewardGems: 50,
};

/* ================= BESTIARY ================= */
export const BESTIARY_ENTRIES = [
  { id: "slime", name: "Слизень", icon: "blob", killsNeeded: [10, 50, 100, 500], bonus: { dmgPct: 1 } },
  { id: "goblin", name: "Гоблин", icon: "goblin", killsNeeded: [10, 50, 100, 500], bonus: { goldPct: 2 } },
  { id: "orc", name: "Орк", icon: "orc", killsNeeded: [10, 50, 100, 500], bonus: { hpPct: 2 } },
  { id: "skeleton", name: "Скелет", icon: "skeleton", killsNeeded: [10, 50, 100, 500], bonus: { armor: 5 } },
  { id: "demon", name: "Демон", icon: "demon", killsNeeded: [10, 50, 100, 500], bonus: { crit: 2 } },
  { id: "dragon", name: "Дракон", icon: "dragon", killsNeeded: [5, 25, 50, 250], bonus: { dmgPct: 3 } },
  { id: "angel", name: "Ангел", icon: "angel", killsNeeded: [5, 25, 50, 250], bonus: { regen: 1 } },
  { id: "void_walker", name: "Идущий в Пустоте", icon: "void", killsNeeded: [3, 10, 25, 100], bonus: { xpPct: 5 } },
];

/* ================= РЕКЛАМА =================
 * Видимая половина слотов: золото и опыт офлайна считает сервер по запомненному
 * окну простоя. Лимиты обязаны совпадать с REWARDED_AD_REWARDS в server/index.ts,
 * иначе слот вернёт 429, а кнопка уже пообещала награду.
 */
export type AdSlotDef = {
  label: string; daily: number; potions?: number; blood?: number; ticket?: number; bpXp?: number; sparks?: number;
  mats?: Partial<Record<string, number>>;
  chest?: { minRarity: Rarity; cap: Rarity; ilvlBonus: number };
};
export const AD_SLOTS: Record<string, AdSlotDef> = {
  offline_bonus: { label: "×2 ко всему", daily: 1 },
  potions: { label: "+3 зелья", daily: 2, potions: 3 },
  // Осколочный слот убран с Алтаря: награда за просмотр — кровь, а не валюта Алтаря.
  blood: { label: "+3 капли", daily: 2, blood: 3 },
  party_ticket: { label: "+1 попытка пати", daily: 2, ticket: 1 },
  /* Новые слоты стоят только там, где игрок сам хочет продолжить: пропуск
     качается долго, материалы крафта кончаются, а смерть в кольце фермы
     включает таймер отлёжки. Награда разовая, с потолком и без вечных статов —
     ни очков Атласа, ни уровней Камня Бога за ролик не продаём. */
  bp_xp: { label: "+400 опыта пропуска", daily: 2, bpXp: 400 },
  craft_mats: { label: "+материалы", daily: 2, mats: { ore: 25, crystal: 12, herb: 15, wood: 15, bone: 12, essence: 4 } },
  chest: { label: "Сундук наёмника", daily: 2, chest: { minRarity: 1 as Rarity, cap: 3 as Rarity, ilvlBonus: 4 } },
  revive: { label: "Встать сейчас", daily: 3 },
  spark: { label: "+1 Искра Пустоты", daily: 1, sparks: 1 },
  shop_refresh: { label: "Обновить витрину", daily: SHOP_AD_REFRESH_DAILY },
};
/** Выдач за сутки по всем слотам: потолок, который держит и фарм одной кнопки. */
export const AD_DAILY_TOTAL = 16;
/** До этого момента после запуска игры реклама не показывается нигде. */
export const AD_UNLOCK_MS = 60_000;

/* ================= БОНУС ЗА ОНЛАЙН =================
 * Банер в главном меню: 10 минут в открытом клиенте — и раз в сутки можно забрать
 * набор. Проходка и попытка пати — то, чего всегда не хватает «на один заход ещё»,
 * поэтому приз завязан на ежедневный возврат, а не на фарм второй валютой. */
export const ONLINE_BONUS = { sec: 600, gems: 5, blood: 3, passes: 1, tickets: 1 };
