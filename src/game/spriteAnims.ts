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

/** Снаряд дальнобойного класса: летит от героя к врагу между кадрами удара. */
export interface BoltSheet {
  url: string;
  /** Два кадра — вспышка на выходе и стрела в полёте; один — статичная картинка. */
  frames: number;
  cell: { w: number; h: number };
  /** Свечение под снаряд: у героини фиолетовая бездна, у лучника — ice-синий. */
  glow: string;
}

const BOLTS: Partial<Record<ClassId, BoltSheet>> = {
  mage: { url: `${SPRITE_BASE}sprites/anims/hero/mage/bolt.png`, frames: 2, cell: { w: 192, h: 128 }, glow: "rgba(168,85,247,.85)" },
  archer: { url: `${SPRITE_BASE}sprites/anims/hero/archer/arrow.png`, frames: 1, cell: { w: 192, h: 64 }, glow: "rgba(76,195,255,.8)" },
};

export function boltSheet(classId: ClassId): BoltSheet | null {
  return BOLTS[classId] ?? null;
}

/** Длительность анимации в секундах — нужна, чтобы тряска не ломала ритм. */
export function animDuration(def: AnimDef): number {
  return def.frames / def.fps;
}
