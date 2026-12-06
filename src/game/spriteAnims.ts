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

/** Сколько секунд держать убитую тварь на сцене: без ленты смерти — ноль, и
    сцена меняет моба сразу. Нужен там, где hp цели не виден (ферма). */
export function mobDeathMs(key: string | undefined, boss: boolean): number {
  const set = key ? MOB_SHEETS[key] : null;
  const d = set && !boss ? set.anims.death : null;
  return d ? animDuration(d) * 1000 : 0;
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

/** Длительность анимации в секундах — нужна, чтобы тряска не ломала ритм. */
export function animDuration(def: AnimDef): number {
  return def.frames / def.fps;
}
