import type { Item, BaseSlot } from "./types";

/* =========================================================================
   СПРАЙТЫ МОБОВ И ШМОТОК
   Файлы лежат в public/sprites/{mobs,items}/*.png (Vite отдаёт их как статику).
   Моб выбирает вариант спрайта по элементу зоны (по зоне/элементу).
   ========================================================================= */

const SPRITE_BASE = import.meta.env.BASE_URL; // "./" в проде, "/" в dev
const pad = (n: number) => String(n).padStart(3, "0");
const mobPath = (n: number) => `${SPRITE_BASE}sprites/mobs/mob_${pad(n)}.png`;
const itemPath = (n: number) => `${SPRITE_BASE}sprites/items/item_${pad(n)}.png`;

/* Элемент зоны по индексу зоны (0-8).
   Соответствует палитре спрайтов: nature/bone/fire/void/abyss/echo. */
const ZONE_ELEM = ["nature", "bone", "fire", "void", "abyss", "echo", "bone", "fire", "void"] as const;
type Elem = (typeof ZONE_ELEM)[number];

/** Элемент зоны — он же тонировка анимированного спрайта. */
export function zoneElem(zone: number): Elem {
  return ZONE_ELEM[zone] ?? "nature";
}

/* Для каждого моба игры — номер спрайта по элементу. Пропущенные элементы
   повторяют ближайший вариант (fallback). */
const MOB_ELEM: Record<string, Partial<Record<Elem, number>>> = {
  slime: { nature: 1, bone: 6, fire: 4, void: 3, abyss: 5, echo: 2 },
  shroom: { nature: 91, bone: 89, fire: 88, void: 90, abyss: 88, echo: 89 },
  wolf: { nature: 20, bone: 22, fire: 23, void: 21, abyss: 23, echo: 21 },
  skel: { nature: 9, bone: 9, fire: 67, void: 70, abyss: 68, echo: 66 },
  rat: { nature: 85, bone: 85, fire: 87, void: 86, abyss: 87, echo: 85 },
  bat: { nature: 15, bone: 15, fire: 16, void: 14, abyss: 17, echo: 15 },
  bandit: { nature: 8, bone: 8, fire: 8, void: 8, abyss: 8, echo: 8 },
  thrower: { nature: 7, bone: 7, fire: 7, void: 7, abyss: 7, echo: 7 },
  ogre: { nature: 24, bone: 24, fire: 27, void: 25, abyss: 27, echo: 26 },
  wisp: { nature: 42, bone: 46, fire: 44, void: 43, abyss: 47, echo: 41 },
  golem: { nature: 51, bone: 50, fire: 52, void: 54, abyss: 55, echo: 53 },
  acolyte: { nature: 36, bone: 37, fire: 40, void: 39, abyss: 38, echo: 37 },
  voidling: { nature: 29, bone: 30, fire: 99, void: 28, abyss: 99, echo: 30 },
  /* Новые твары: один спрайт на все элементы (mobSprite берёт первое значение
     как fallback), арт сам по себе тематический. */
  mossback: { nature: 109 },
  sporeling: { nature: 110 },
  thornbeast: { nature: 111 },
  owlkin: { nature: 112 },
  bogmaw: { nature: 113 },
  marrowcrab: { nature: 114 },
  frostpup: { nature: 115 },
  hollow: { nature: 116 },
  eyeclot: { nature: 117 },
  tentaclebeast: { nature: 118 },
  runegolem: { nature: 119 },
  ashcrawler: { nature: 120 },
  gloomling: { nature: 121 },
};

/* Боссы зон — отдельный (крупный) спрайт. */
const BOSS_ELEM: Record<string, number> = {
  treant: 102,
  boneTyrant: 10,
  ataman: 104,
  devourer: 105,
  voidmaw: 106,
  treantking: 122,
  bonewyrm: 123,
  magmaTitan: 124,
  voidherald: 125,
  abyssmaw: 126,
  echoTwin: 127,
  drownedTsar: 128,
  ashTsaritsa: 129,
  starEater: 130,
};

/** Возвращает путь к спрайту моба (или null, если для него нет спрайта). */
export function mobSprite(key: string, boss: boolean, zone: number): string | null {
  if (boss && BOSS_ELEM[key]) return mobPath(BOSS_ELEM[key]);
  const m = MOB_ELEM[key];
  if (!m) return null;
  const elem = ZONE_ELEM[zone] ?? "nature";
  const n = m[elem] ?? Object.values(m)[0];
  return n ? mobPath(n) : null;
}

/* ================= ШМОТКИ =================
   Иконки экипировки идут сэтом «слот × редкость»: форма предмета постоянна, а
   богатство арта даёт редкость, поэтому её видно без рамки и без цвета подписи.
   Файлы: public/sprites/equipment/t1/<slot>-<grade>.png
   Старый пул item_NNN.png остаётся там, где сэта нет: перчатки и запасной
   вариант для неизвестной базы. */

/** Номера спрайтов по диапазону включительно: range(1, 4) → [1, 2, 3, 4]. */
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/* Редкость → grade арта: цвет арта = цвет редкости. У Необычного grade пустой:
   зелёной версии в новом сэте нет, её берём из старого пула (GREEN_ITEMS). */
const GEAR_GRADES = ["common", "", "rare", "epic", "legendary", "mythic"];

/** База → имя слота в сэте. Перчаток в сэте нет. */
const GEAR_SLOTS: Partial<Record<BaseSlot, string>> = {
  weapon: "weapon",
  helm: "head",
  armor: "chest",
  amulet: "amulet",
  boots: "boots",
  ring: "ring",
};

const gearPath = (slot: string, grade: string) => `${SPRITE_BASE}sprites/equipment/t1/${slot}-${grade}.png`;

/** Иконка из редкостного сэта; null, если слота или grade в сэте нет. */
export function gearSprite(base: BaseSlot, rarity: number): string | null {
  const slot = GEAR_SLOTS[base];
  const grade = GEAR_GRADES[Math.max(0, Math.min(GEAR_GRADES.length - 1, rarity | 0))];
  return slot && grade ? gearPath(slot, grade) : null;
}

/** Старый пул: все подходящие иконки слота; выбор детерминирован по uid. */
const SLOT_ITEMS: Record<BaseSlot, number[]> = {
  weapon: range(1, 31),
  helm: [...range(32, 46), 101, 102, 103, 104],
  amulet: [...range(83, 96), 109, 110, 111, 112],
  armor: [...range(47, 62), 67, 68, 69, 70, 75, 76, 77, 78, 105, 106, 107, 108],
  gloves: [63, 64, 65, 66],
  boots: [71, 72, 73, 74],
  ring: [79, 80, 81, 82],
};

/* Зелёные иконки старого пула, подобранные по слотам: у Необычного свой цвет
   редкости, и арт обязан его показывать, а не притворяться обычным. */
const GREEN_ITEMS: Record<BaseSlot, number[]> = {
  weapon: [3, 9, 13, 17, 21, 26, 30],
  helm: [34, 37, 41, 45, 103],
  armor: [49, 53, 57, 61, 69, 77, 107],
  gloves: [65],
  boots: [73],
  amulet: [84, 89, 110],
  ring: [81],
};

/** Для оружия — иконка по типу из имени (Клинок→меч, Посох→посох, Лук→лук…). */
const WEAPON_KIND: Record<string, number[]> = {
  клинок: range(1, 4),
  меч: range(1, 4),
  посох: range(19, 22),
  жезл: range(19, 22),
  лук: range(11, 14),
  кинжал: [28],
  молот: range(7, 10),
};

/** Возвращает путь к иконке предмета. */
export function itemSprite(it: Item): string {
  const gear = gearSprite(it.base, it.rarity);
  if (gear) return gear;
  const green = it.rarity === 1 ? GREEN_ITEMS[it.base] : undefined;
  const pool = green ?? SLOT_ITEMS[it.base] ?? SLOT_ITEMS.weapon;
  const pick = (list: number[]) => list[(it.uid + it.rarity) % list.length];
  if (it.base === "weapon" && !green) {
    const lower = it.name.toLowerCase();
    for (const [kind, list] of Object.entries(WEAPON_KIND)) {
      if (lower.includes(kind)) return itemPath(pick(list));
    }
  }
  return itemPath(pick(pool));
}

/** Путь к иконке слота (для пустых слотов экипировки). */
export function slotItemSprite(slot: BaseSlot, uid: number): string {
  const gear = gearSprite(slot, 0);
  if (gear) return gear;
  const pool = SLOT_ITEMS[slot] ?? SLOT_ITEMS.weapon;
  return itemPath(pool[uid % pool.length]);
}
