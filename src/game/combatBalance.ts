import type { ClassId, DamageType, Enemy, Stats } from "./types";

// 3 — удвоен хп (enemyHpBase/enemyHpPerZone) и поднят урон (enemyDmgBase/
// enemyDmgPerZone) всего основного контента в balanceConfig: сейв обязан
// пересобрать живого врага, иначе игрок добиивает старую тварь с прежним запасом
// и правка не виден до первого возрождения. Тройка не покидала репозиторий,
// поэтому подъём урона уложился в неё же и отдельного шага миграции не требует.
export const BALANCE_VERSION = 3;
export const ARMOR_REDUCTION_CAP = 0.7;
export const MAGIC_RESIST_CAP = 60;
export const PENETRATION_CAP = 40;

export const PORTAL_ENCOUNTERS = [
  { hp: 2800, dmg: 75, armor: 110, resist: 12 },
  { hp: 3050, dmg: 78, armor: 130, resist: 13 },
  { hp: 3300, dmg: 82, armor: 150, resist: 14 },
  { hp: 3550, dmg: 85, armor: 175, resist: 15 },
  { hp: 3800, dmg: 88, armor: 200, resist: 16 },
  { hp: 4200, dmg: 94, armor: 230, resist: 17 },
  { hp: 4575, dmg: 98, armor: 265, resist: 18 },
  { hp: 4950, dmg: 101, armor: 305, resist: 19 },
  { hp: 5325, dmg: 105, armor: 350, resist: 20 },
  { hp: 5700, dmg: 108, armor: 400, resist: 21 },
  { hp: 6000, dmg: 118, armor: 455, resist: 22 },
  { hp: 6375, dmg: 122, armor: 515, resist: 23 },
  { hp: 6750, dmg: 127, armor: 580, resist: 24 },
  { hp: 7125, dmg: 131, armor: 650, resist: 25 },
  { hp: 7500, dmg: 136, armor: 725, resist: 26 },
  { hp: 8100, dmg: 155, armor: 805, resist: 27 },
  { hp: 8575, dmg: 161, armor: 890, resist: 28 },
  { hp: 9050, dmg: 168, armor: 980, resist: 29 },
  { hp: 9525, dmg: 174, armor: 1075, resist: 30 },
  { hp: 10000, dmg: 180, armor: 1175, resist: 32 },
] as const;

export function armorReduction(armor: number, level: number): number {
  const a = Math.max(0, armor);
  return Math.min(ARMOR_REDUCTION_CAP, a / (a + 110 + Math.max(1, level) * 12));
}

export function damageReduction(armor: number, resist: number, level: number, type: DamageType, penetration = 0): number {
  const base = type === "magic" ? Math.min(MAGIC_RESIST_CAP, Math.max(0, resist)) / 100 : armorReduction(armor, level);
  return Math.max(0, base - Math.max(0, penetration) / 100);
}

export function heroDamageType(classId: ClassId): DamageType {
  return classId === "mage" ? "magic" : "physical";
}

export function damageToEnemy(raw: number, stats: Stats, enemy: Pick<Enemy, "armor" | "resist" | "lvl">, type: DamageType): number {
  return Math.max(0, raw) * (1 - damageReduction(enemy.armor ?? 0, enemy.resist ?? 0, enemy.lvl ?? 1,
    type, type === "magic" ? stats.magicPen : stats.armorPen));
}

export function enemyDamageReduction(stats: Stats, enemy: Pick<Enemy, "lvl" | "pierce" | "damageType">): number {
  return damageReduction(stats.armor, stats.resist, enemy.lvl ?? 1, enemy.damageType ?? "physical", (enemy.pierce ?? 0) * 100);
}
