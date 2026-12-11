import { RARITY } from "./data";
import type { ClassId } from "./types";

/* =========================================================================
   АНИМИРОВАННЫЕ СПРАЙТЫ
   Лента кадров лежит одной горизольной картинкой: cells × cellW на cellH.
   Ячейка задаёт не размер на экране, а пропорции кадра: слот спрайта в сцене
   вычисляется из неё (см. .sprite-box), поэтому широкая ячейка героини — это
   место для взмаха посохом, а не «герой толще лучника».
   Метаданные здесь — единственный источник правды; json рядом в
   public/sprites/anims пишется тем же пайплайном, и тест сверяет их с этим файлом.
   ========================================================================= */

const SPRITE_BASE = import.meta.env.BASE_URL;

export type AnimName = "idle" | "walk" | "attack" | "hit" | "crit" | "cast" | "levelup" | "death";

export interface AnimDef {
  frames: number;
  fps: number;
  loop: boolean;
  /** Файл ленты, если он не совпадает с именем анимации: каст/крит/уровень героини играют взмахом. */
  file?: string;
}

export interface SheetSet {
  cell: { w: number; h: number };
  dir: string;
  anims: Partial<Record<AnimName, AnimDef>>;
}

const CELL = { w: 288, h: 384 };

const HERO_ANIMS: SheetSet["anims"] = {
  idle: { frames: 4, fps: 6, loop: true },
  attack: { frames: 4, fps: 12, loop: false },
  crit: { frames: 4, fps: 11, loop: false },
  hit: { frames: 4, fps: 12, loop: false },
  levelup: { frames: 4, fps: 8, loop: false },
};

/** Пять кадров удара героини: каст, крит и уровень — тот же взмах в другом темпе. */
const MAGE_SWING = { frames: 5, loop: false, file: "attack.png" };

export const HERO_SHEETS: Partial<Record<ClassId, SheetSet>> = {
  mage: {
    // 384×384: взмах уносит посох и вспышку вбок, в узкую ячейку героиня
    // влезала бы «на корточках» — масштаб пришлось бы резать под самый широкий кадр.
    cell: { w: 384, h: 384 },
    dir: "sprites/anims/hero/mage",
    anims: {
      idle: { frames: 4, fps: 6, loop: true },
      attack: { frames: 5, fps: 11, loop: false },
      hit: { frames: 3, fps: 11, loop: false },
      death: { frames: 6, fps: 7, loop: false },
      cast: { ...MAGE_SWING, fps: 9 },
      crit: { ...MAGE_SWING, fps: 14 },
      levelup: { ...MAGE_SWING, fps: 6 },
    },
  },
  archer: {
    cell: CELL,
    dir: "sprites/anims/hero/archer",
    anims: { ...HERO_ANIMS, attack: { frames: 4, fps: 11, loop: false }, crit: { frames: 4, fps: 9, loop: false } },
  },
};

/** Мобы: лента та же, но моб смотрит влево — герой слева, враг справа. */
export const MOB_SHEETS: Record<string, SheetSet> = {
  wolf: {
    cell: CELL,
    dir: "sprites/anims/mobs/wolf",
    anims: {
      walk: { frames: 4, fps: 8, loop: true },
      attack: { frames: 4, fps: 10, loop: false },
      hit: { frames: 4, fps: 12, loop: false },
      death: { frames: 4, fps: 7, loop: false },
    },
  },
};

/* Палитра элементов в библиотеке одна (фиолетовый зверь), остальные шесть
   снимаются фильтром на месте: 24 файла по 270 КБ против четырёх. */
const ELEM_FILTER: Record<string, string> = {
  nature: "hue-rotate(-160deg) saturate(0.95)",
  bone: "saturate(0.22) brightness(1.18)",
  fire: "hue-rotate(110deg) saturate(1.15)",
  void: "hue-rotate(-25deg) saturate(1.1)",
  abyss: "none",
  echo: "hue-rotate(-85deg) saturate(0.85) brightness(1.08)",
};

export function elemFilter(elem: string | undefined): string {
  return ELEM_FILTER[elem ?? "abyss"] ?? "none";
}

export function heroSheet(classId: ClassId): SheetSet | null {
  return HERO_SHEETS[classId] ?? null;
}

/** Спрайт моба для анимации: боссы идут своей статикой, анимация — у обычных. */
export function mobSheet(key: string, boss: boolean): SheetSet | null {
  if (boss) return null;
  return MOB_SHEETS[key] ?? null;
}

/**
 * Сколько секунд держать убитую тварь на сцене: без ленты смерти — базовый
 * роспуск (CSS mob-dissolve), и сцена всё равно меняет моба не раньше, чем
 * тварь успела упасть на глазах. Нужен там, где hp цели не виден (ферма).
 * Без этой паузы статичные мобы (все, кроме волка, и все боссы) исчезали в том
 * же кадре, что и следующая волна входила: номера волн убегали на несколько
 * вперёд, а тварь так и не появлялась на экране.
 */
const DEATH_MS = { mob: 560, boss: 860 };

export function mobDeathMs(key: string | undefined, boss: boolean): number {
  const set = key ? MOB_SHEETS[key] : null;
  const d = set && !boss ? set.anims.death : null;
  return d ? animDuration(d) * 1000 : boss ? DEATH_MS.boss : DEATH_MS.mob;
}

/** Какую ленту реально показывать: нет удара — стойку, а не пустоту. */
export function resolveAnim(set: SheetSet, name: AnimName): AnimName | null {
  if (set.anims[name]) return name;
  return set.anims.idle ? "idle" : set.anims.walk ? "walk" : null;
}

/** Конфиг анимации: берётся лента, которую resolveAnim действительно выбрал. */
export function animDef(set: SheetSet, name: AnimName): AnimDef | null {
  const key = resolveAnim(set, name);
  return key ? set.anims[key] ?? null : null;
}

export function sheetUrl(set: SheetSet, name: AnimName): string | null {
  const key = resolveAnim(set, name);
  if (!key) return null;
  // Алиас указывает file: одна лента играет несколько анимаций с разным темпом.
  return `${SPRITE_BASE}${set.dir}/${set.anims[key]?.file ?? `${key}.png`}`;
}

/**
 * Шар-фамильяр и его снаряд. Набор выбирается по редкости оружия: тот же ряд
 * цветов, что у рамок предметов, поэтому «золотая» пуля не летит фиолетовым.
 * Один кадр — сам шар (он кружит вокруг героя), три кадра — комета в полёте.
 */
export interface OrbSheet {
  url: string;
  /** У шара один кадр: кружит его CSS, а не лента. */
  frames: number;
  cell: { w: number; h: number };
  glow: string;
}

export interface BoltSheet {
  url: string;
  /** Три кадра кометы: выход, полёт, раскрытие. */
  frames: number;
  cell: { w: number; h: number };
  glow: string;
}

const ORB_CELL = { w: 240, h: 240 };
const BOLT_CELL = { w: 288, h: 144 };

const orbGlow = (rarity: number) => RARITY[rarity]?.color ?? RARITY[0].color;

export function orbSheet(rarity: number): OrbSheet {
  return { url: `${SPRITE_BASE}sprites/anims/orb/${rarity}/orb.png`, frames: 1, cell: ORB_CELL, glow: orbGlow(rarity) };
}

export function boltSheet(rarity: number): BoltSheet {
  return { url: `${SPRITE_BASE}sprites/anims/orb/${rarity}/bolt.png`, frames: 3, cell: BOLT_CELL, glow: orbGlow(rarity) };
}

/**
 * Снаряд навыка и прока. От снаряда автоатаки он отличается и формой, и цветом:
 * комета редкости — это «рука», а темный/огненный/лёдный сгусток — это то, что
 * игрок купил прокачкой. Формы две (магия и стрела), цвета снимаются фильтром:
 * пять лент по 270 КБ против двух — как уже сделано с палитрой мобов.
 */
export type Flight = "arc" | "straight" | "fall";

export interface SkillShot extends BoltSheet {
  /** Траектория: дуга от шара, прямая стрела, падение с неба. */
  flight: Flight;
  /** Фильтр темы поверх собственной заливки ленты. */
  filter: string;
}

const SKILL_CELL = { w: 288, h: 144 };

/** Те же цвета тем, что у вспышки каста в .skill-* (src/index.css). */
const SKILL_THEME: Record<string, { glow: string; hue: number }> = {
  fire: { glow: "#ff6b3d", hue: 15 },
  ice: { glow: "#4cc3ff", hue: 200 },
  arcane: { glow: "#c084fc", hue: 285 },
  nature: { glow: "#4ade80", hue: 130 },
  arrow: { glow: "#f0b429", hue: 42 },
};

/** Собственный цвет лент: лазурная комета и янтарная стрела. Тема — сдвиг от
    него, а не от «нулевого» оттенка: hue-rotate считается от того, что нарисовано. */
const SHOT_HUE = { magic: 200, arrow: 42 };

/** Кратчайший поворот цвета: 200° → 15° это −185°, а не +175° (матрица CSS
    доворачивает как раз на величину аргумента). */
const hueShift = (from: number, to: number) => ((to - from + 540) % 360) - 180;

/**
 * Что выпустит навык: форма — по теме (стрелы летят стрелами), траектория — по
 * иконке: «Метеор» и «Горение» падают сверху, всё остальное летит от шара в цель.
 */
export function skillShot(effect: string, icon: string): SkillShot | null {
  const theme = SKILL_THEME[effect] ?? SKILL_THEME.arcane;
  const family = effect === "arrow" || effect === "nature" ? "arrow" : "magic";
  const flight: Flight = icon === "meteor" ? "fall" : family === "arrow" ? "straight" : "arc";
  const deg = hueShift(SHOT_HUE[family], theme.hue);
  return {
    url: `${SPRITE_BASE}sprites/anims/skill/${family}/bolt.png`,
    frames: 3,
    cell: SKILL_CELL,
    glow: theme.glow,
    filter: deg === 0
      ? "saturate(1.1) brightness(1.04)"
      : `hue-rotate(${deg}deg) saturate(1.15) brightness(1.04)`,
    flight,
  };
}

/** Длительность анимации в секундах — нужна, чтобы тряска не ломала ритм. */
export function animDuration(def: AnimDef): number {
  return def.frames / def.fps;
}
