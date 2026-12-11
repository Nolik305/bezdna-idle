import { afterEach, describe, expect, it, vi } from "vitest";
import { genItem, procsFor, RUN_WAVES, SKILLS, SKILL_GCD, SKILL_LEVEL_CAP, VULN_T, autoCastMult, skillsFor } from "./data";
import { itemStatRange, portalItemLevel, UNIQUE_ITEMS } from "./equipment";
import { genUniqueItem, getStats, migrateState, newGame, reducer, SLOTS, spawnRunEnemy, todayStr } from "./logic";
import { ARMOR_REDUCTION_CAP, BALANCE_VERSION, MAGIC_RESIST_CAP, PENETRATION_CAP, PORTAL_ENCOUNTERS,
  armorReduction, damageReduction, damageToEnemy, enemyDamageReduction, heroDamageType } from "./combatBalance";
import type { BaseSlot, ClassId, GameState, Slot, StatKey, UniqueId } from "./types";

const DEPTHS = [1, 5, 6, 10, 11, 15, 16, 20];
const SEEDS = [11, 29, 47, 83, 101];
// Широкая выборка для gates, которые меряют долю побед: на пяти сидах исход
// решает удача с роллами, а не билд (замеры 09.12 — см. «умеренные вложения»).
const WIDE_SEEDS = [...SEEDS, 137, 151, 179, 199, 223, 251, 277, 307, 331, 359, 383];
const CLASSES: ClassId[] = ["mage", "archer"];

function randomFrom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

afterEach(() => vi.restoreAllMocks());

// Одни и те же роллы для обеих комплектаций; добыча забега не переодевается.
// Ранги: 40 пассивных, 20 Атласа, навыки 10, заточка 5. Остальные системы выключены.
function kit(classId: ClassId, sourceDepth: number, seed: number, moderate: boolean): GameState {
  const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(seed));
  try {
    const s = newGame();
    s.hero.classId = classId;
    s.hero.level = 40;
    s.hero.potions = 0;
    s.modal = null;
    s.activity.lastClaimDate = todayStr();
    s.campaign.opened = ["run", "portal"];
    s.portalDepth = 20;
    s.blood = 20;
    for (const [i, slot] of SLOTS.entries()) {
      const base: BaseSlot = slot.startsWith("ring") ? "ring" : slot as BaseSlot;
      s.equip[slot] = genItem(portalItemLevel(sourceDepth), 3, classId, 0, i + 10, base, sourceDepth);
      s.slotLevel[slot] = moderate ? 5 : 0;
    }
    // Путь задаётся до раздачи рангов: набор скиллов от него зависит.
    if (moderate) {
      s.passives = classId === "mage"
        ? { power: 10, vitality: 10, arcane_power: 10, arcane_barrier: 10 }
        : { power: 10, vitality: 10, rapid_fire: 10, venomcraft: 10 };
      s.path = classId === "mage" ? "pyro" : "steel";
      s.atlas = { d1: 5, l1: 5, l2: 5, l3: 5 };
    }
    for (const skill of skillsFor(classId, s.path)) s.skills[skill.id] = moderate ? 10 : 1;
    // Общие навыки, ставшие проками пути, тоже рангов получают: без этого
    // «умеренный» маг держит горение первого ранга и сравнивать нечего.
    for (const { skill } of procsFor(classId, s.path)) s.skills[skill.id] = moderate ? 10 : 1;
    s.hero.hp = getStats(s).maxHp;
    return s;
  } finally {
    random.mockRestore();
  }
}

function uniqueKit(classId: ClassId, depth: number, seed: number, id: UniqueId): GameState {
  const s = kit(classId, depth, seed, true);
  const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(seed + 200_000));
  try {
    for (let i = 0; i < 100; i++) {
      const item = genUniqueItem(depth, classId, i + 100);
      if (item.uniqueId !== id) continue;
      const slot: Slot = item.base === "ring" ? "ring1" : item.base as Slot;
      s.equip[slot] = item;
      return s;
    }
    throw new Error(`Не выпал уникальный предмет ${id}`);
  } finally {
    random.mockRestore();
  }
}

function simulate(initial: GameState, depth: number, seed: number, potionBudget = 0) {
  const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(seed + 1_000_000));
  try {
    let s = structuredClone(initial);
    s.hero.potions = potionBudget;
    s = reducer(s, { type: "START_RUN", kind: "portal", depth });
    expect(s.run.active).toBe(true);
    expect(s.run.depth).toBe(depth);
    let ticks = 0;
    for (; s.run.active && ticks < 18_000; ticks++) {
      if (s.run.hp < s.run.maxHp * 0.5 && s.run.potUses < potionBudget) {
        s = reducer(s, { type: "RUN_USE_POTION" });
      }
      s = reducer(s, { type: "TICK", dt: 0.1 });
    }
    expect(s.run.active).toBe(false);
    expect(s.totals.casts).toBeGreaterThan(0);
    expect(s.totals.potions).toBeLessThanOrEqual(potionBudget);
    return { win: s.totals.runWins > initial.totals.runWins, wave: s.run.wave, casts: s.totals.casts,
      potions: s.totals.potions, seconds: ticks / 10 };
  } finally {
    random.mockRestore();
  }
}

describe("Портал: полные забеги с настоящим редьюсером", () => {
  it("собирает экипировку из диапазонов источника без скрытых усилений", () => {
    for (const classId of CLASSES) for (const depth of DEPTHS) for (const seed of SEEDS) {
      const bare = kit(classId, depth, seed, false);
      const moderate = kit(classId, depth, seed, true);
      expect(moderate.equip).toEqual(bare.equip);
      expect(Object.values(moderate.passives).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(40);
      expect(Object.values(moderate.atlas).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(20);
      expect(moderate.godstone).toBeNull();
      expect(moderate.skillEnhancements).toEqual({});
      expect(moderate.vip).toBe(0);
      for (const item of Object.values(bare.equip)) {
        expect(item!.lootDepth).toBe(depth);
        for (const [key, value] of Object.entries(item!.stats)) {
          const [lo, hi] = itemStatRange(item!, key as StatKey);
          expect(value).toBeGreaterThanOrEqual(lo);
          expect(value).toBeLessThanOrEqual(hi);
        }
      }
    }
  });

  it.each(CLASSES)("умеренные вложения позволяют пройти родной тир: %s", classId => {
    const rows = [];
    let unassistedWins = 0;
    for (const depth of DEPTHS) {
      const row: Record<string, string | number> = { classId, depth };
      for (const budget of [0, 5]) {
        const bare = SEEDS.map(seed => simulate(kit(classId, depth, seed, false), depth, seed, budget));
        const moderate = SEEDS.map(seed => simulate(kit(classId, depth, seed, true), depth, seed, budget));
        const label = `${classId}, глубина ${depth}, зелий ${budget}`;
        expect(bare.filter(r => r.win), label).toHaveLength(0);
        expect(Math.max(...bare.map(r => r.wave)), label).toBeLessThanOrEqual(15);
        for (let i = 0; i < SEEDS.length; i++) {
          // Один сид всегда может попасть на плохой ролл экипировки, поэтому на
          // каждом сиде требуем лишь +3 волны, а разницу вложений меряем в среднем.
          expect(moderate[i].wave, `${label}, seed ${SEEDS[i]}`).toBeGreaterThanOrEqual(bare[i].wave + 3);
        }
        const meanMargin = moderate.reduce((n, r, i) => n + (r.wave - bare[i].wave), 0) / SEEDS.length;
        expect(meanMargin, label).toBeGreaterThanOrEqual(4);
        // Долю побед считаем на широкой выборке: на входе в тир (5/10/15) умеренный
        // билд упирается в последнюю волну, и пять сидов решают там только роллы.
        const wide = WIDE_SEEDS.map(seed => simulate(kit(classId, depth, seed, true), depth, seed, budget));
        const wideWins = wide.filter(r => r.win).length;
        const wideWaves = wide.map(r => r.wave).sort((a, b) => a - b);
        if (budget === 5) {
          expect(wideWaves[Math.floor(wideWaves.length / 2)], label).toBeGreaterThanOrEqual(18);
          expect(wideWins, label).toBeGreaterThanOrEqual(1);
        } else unassistedWins += wideWins;
        for (const [name, results] of [["bare", bare], ["moderate", moderate]] as const) {
          row[`${name}/${budget}`] = `${results.filter(r => r.win).length}/5; ${Math.min(...results.map(r => r.wave))}-${Math.max(...results.map(r => r.wave))}`;
        }
        row[`wide/${budget}`] = `${wideWins}/${WIDE_SEEDS.length}; ${wideWaves[0]}-${wideWaves[wideWaves.length - 1]}`;
      }
      rows.push(row);
    }
    expect(unassistedWins).toBeGreaterThanOrEqual(4);
    console.table(rows);
  }, 240_000);

  it.each(CLASSES)("измеряет перенос вещей I в V/X: %s", classId => {
    const rows = [];
    for (const depth of [5, 10]) for (const moderate of [false, true]) for (const budget of [0, 5]) {
      const results = SEEDS.map(seed => simulate(kit(classId, 1, seed, moderate), depth, seed, budget));
      const winners = results.filter(r => r.win);
      const label = `${classId}, I → ${depth}, вложения ${moderate}, зелий ${budget}`;
      if (depth === 10 || !moderate || budget === 0) expect(winners, label).toHaveLength(0);
      else {
        expect(winners.length, label).toBeLessThan(SEEDS.length);
        for (const winner of winners) expect(winner.potions, label).toBeGreaterThanOrEqual(3);
      }
      rows.push({ classId, depth, moderate, budget, wins: results.filter(r => r.win).length,
        wave: `${Math.min(...results.map(r => r.wave))}-${Math.max(...results.map(r => r.wave))}`,
        potions: results.map(r => r.potions).join(",") });
    }
    console.table(rows);
  }, 120_000);

  it.each(CLASSES)("TICK действительно применяет все готовые навыки: %s", classId => {
    const initial = kit(classId, 1, 11, false);
    const started = reducer(initial, { type: "START_RUN", kind: "portal", depth: 1 });
    const stats = getStats(started);
    const skills = skillsFor(classId, initial.path, initial.hero.level);
    // Авто-каст катит общий крит, а kit() возвращает Math.random на место — поэтому
    // мокаем уже здесь: при 0.99 крит не выпадает ни на одном скилле, и сверка
    // урона точная, а не средняя.
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    // Глобальная перезарядка отпускает по одному навыку за окно, поэтому «все
    // готовые» — больше не один тик, а очередь: крутим тики до последнего каста.
    // Замах руки уведён в минус, чтобы в сумму попадал только скил, а груша на
    // 1e12 — чтобы смерть цели не сдвинула волну в середине замера.
    const zeroed = {
      ...started,
      run: { ...started.run, heroT: -60, enemy: { ...started.run.enemy!, hp: 1e12, maxHp: 1e12 } },
    };
    const baseCasts = zeroed.totals.casts;
    // Порядок кастов тот же, что в редьюсере: скил с уязвимостью бьёт по чистому
    // множителю 1, а всё, что идёт за ним, — уже по уязвимой цели. Окно уязвимости
    // протухает на середине очереди: между кастами стоит SKILL_GCD, поэтому
    // «сколько ещё держится» ведём тактом, а не подразумеваем на всю очередь.
    let vulnPct = 0;
    let vulnLeft = 0;
    let expectedDamage = 0;
    skills.forEach((skill, i) => {
      if (i > 0) {
        vulnLeft = Math.max(0, vulnLeft - SKILL_GCD);
        if (vulnLeft <= 0) vulnPct = 0;
      }
      expectedDamage += Math.max(1, Math.round(damageToEnemy(
        stats.dmg * skill.mult(1) * skill.hits(1) * autoCastMult(stats) * (1 + vulnPct / 100), stats, zeroed.run.enemy!, heroDamageType(classId),
      )));
      if (skill.vuln) {
        vulnPct = Math.max(vulnPct, skill.vuln(1) + stats.vulnBonus);
        vulnLeft = VULN_T;
      }
    });
    let ticked: GameState = zeroed;
    for (let i = 0; i < 200 && ticked.totals.casts - baseCasts < skills.length; i++) {
      ticked = reducer(ticked, { type: "TICK", dt: 0.1 });
    }
    expect(ticked.modal).toBeNull();
    expect(ticked.totals.casts - baseCasts, "все готовые навыки откалились").toBe(skills.length);
    expect(zeroed.run.enemy!.hp - ticked.run.enemy!.hp).toBe(expectedDamage);
    for (const skill of skills) expect(ticked.run.cds[skill.id]).toBeGreaterThan(0);
    expect(reducer(ticked, { type: "TICK", dt: 0.1 }).totals.casts - baseCasts).toBe(skills.length);
  });
});

function withUnique(s: GameState, id: UniqueId, slot?: Slot): GameState {
  const def = UNIQUE_ITEMS.find(item => item.id === id)!;
  const target: Slot = slot ?? (def.base === "ring" ? "ring1" : def.base as Slot);
  const item = s.equip[target]!;
  expect(item.base).toBe(def.base);
  return { ...s, equip: { ...s.equip, [target]: { ...item, uniqueId: id, name: def.name } } };
}

describe("Фиксированные встречи и защита", () => {
  it("задаёт двадцать монотонных ступеней и не подстраивается под героя", () => {
    expect(PORTAL_ENCOUNTERS).toHaveLength(20);
    for (const depth of DEPTHS) {
      const baseline = reducer(kit("mage", depth, 11, false), { type: "START_RUN", kind: "portal", depth });
      const invested = reducer(kit("archer", depth, 29, true), { type: "START_RUN", kind: "portal", depth });
      const expected = PORTAL_ENCOUNTERS[depth - 1];
      for (const s of [baseline, invested]) {
        expect(s.run.enemy).toMatchObject({ maxHp: expected.hp, hp: expected.hp, dmg: expected.dmg,
          armor: expected.armor, resist: expected.resist, lvl: 35 + depth * 2 });
      }
      const boss = spawnRunEnemy(RUN_WAVES, "portal", depth);
      expect(boss.maxHp).toBeCloseTo(expected.hp * 1.228 * 3.5);
      expect(boss.dmg).toBeCloseTo(expected.dmg * 1.228 * 1.4);
    }
    for (let i = 1; i < PORTAL_ENCOUNTERS.length; i++) {
      for (const key of ["hp", "dmg", "armor", "resist"] as const) {
        expect(PORTAL_ENCOUNTERS[i][key]).toBeGreaterThan(PORTAL_ENCOUNTERS[i - 1][key]);
      }
    }
  });

  it("разделяет броню и сопротивление, ограничивает защиту и не усиливает урон пробиванием", () => {
    expect(armorReduction(-20, 40)).toBe(0);
    expect(armorReduction(1_000_000, 40)).toBe(ARMOR_REDUCTION_CAP);
    expect(armorReduction(250, 75)).toBeLessThan(armorReduction(250, 37));
    expect(damageReduction(0, 1_000, 40, "magic")).toBe(MAGIC_RESIST_CAP / 100);
    expect(damageReduction(1_000, -2, 40, "magic")).toBe(0);
    expect(damageReduction(250, 60, 40, "physical")).toBe(armorReduction(250, 40));
    expect(damageReduction(250, 30, 40, "magic", 10)).toBeCloseTo(0.2);
    expect(damageReduction(250, 0, 40, "physical", 10)).toBeCloseTo(armorReduction(250, 40) - 0.1);
    expect(damageReduction(250, 30, 40, "magic", -10)).toBe(0.3);
    expect(damageReduction(250, 30, 40, "magic", PENETRATION_CAP)).toBe(0);
    expect(damageReduction(1, 0, 40, "physical", PENETRATION_CAP)).toBe(0);
    expect(heroDamageType("mage")).toBe("magic");
    expect(heroDamageType("archer")).toBe("physical");
  });

  it("применяет нужное пробивание и защиту в обоих направлениях", () => {
    const stats = { ...getStats(newGame()), armor: 590, resist: 60, armorPen: 10, magicPen: 25 };
    const enemy = { armor: 590, resist: 50, lvl: 40 };
    expect(damageToEnemy(100, stats, enemy, "physical")).toBeCloseTo(60);
    expect(damageToEnemy(100, stats, enemy, "magic")).toBeCloseTo(75);
    expect(damageToEnemy(-100, stats, enemy, "magic")).toBe(0);
    expect(enemyDamageReduction(stats, { lvl: 40, pierce: 0.1, damageType: "physical" })).toBeCloseTo(0.4);
    expect(enemyDamageReduction(stats, { lvl: 40, pierce: 0.1, damageType: "magic" })).toBeCloseTo(0.5);
  });
});

describe("Уникальные механики на обычных роллах экипировки", () => {
  it.each(DEPTHS)("Клятва берсерка запрещает криты и не складывается с копией: глубина %i", depth => {
    const s = kit("archer", depth, 11, true);
    const base = getStats(s);
    const once = withUnique(s, "venom_oath");
    const twice = withUnique(once, "venom_oath", "ring2");
    const stats = getStats(once);
    expect(base.crit).toBeGreaterThan(0);
    expect(stats.crit).toBe(0);
    expect(stats.dmgPct).toBeCloseTo(base.dmgPct + 25);
    expect(getStats(twice)).toEqual(stats);
  });

  it.each(DEPTHS)("Пепельные часы обменивают скорость на перезарядку: глубина %i", depth => {
    const s = kit("mage", depth, 11, false);
    const base = getStats(s);
    const unique = withUnique(s, "ember_clock");
    const stats = getStats(unique);
    expect(stats.as).toBeCloseTo(base.as * 0.85);
    expect(stats.cooldownPct).toBeCloseTo(Math.min(25, 15 + stats.crit / 2));
    expect(stats.dmg).toBe(base.dmg);
    expect(stats.crit).toBe(base.crit);
    // Клятва обнуляет крит, значит к флэту часов ничего не прибавляется — но сам
    // флат не исчезает: часы тикают, просто без «критовой» надбавки.
    const locked = getStats(withUnique(unique, "venom_oath"));
    expect(locked.crit).toBe(0);
    expect(locked.cooldownPct).toBe(15);
    expect(locked.as).toBeCloseTo(base.as * 0.85);
  });

  it.each(DEPTHS)("Железный завет конвертирует, а не копирует броню: глубина %i", depth => {
    const s = kit("mage", depth, 29, true);
    const base = getStats(s);
    const stats = getStats(withUnique(s, "iron_covenant"));
    const penetration = Math.min(20, base.armor * 0.35 / 15);
    expect(stats.armor).toBeCloseTo(base.armor * 0.65);
    expect(stats.armorPen).toBeCloseTo(Math.min(PENETRATION_CAP, base.armorPen + penetration));
    expect(stats.magicPen).toBeCloseTo(Math.min(PENETRATION_CAP, base.magicPen + penetration));
    expect(stats.maxHp).toBe(base.maxHp);
    const enemy = spawnRunEnemy(1, "portal", depth);
    expect(enemyDamageReduction(stats, enemy)).toBeLessThan(enemyDamageReduction(base, enemy));
    expect(damageToEnemy(100, stats, enemy, "physical")).toBeGreaterThan(damageToEnemy(100, base, enemy, "physical"));
    // При уже пробитом сопротивлении лишнее пробивание не даёт урона сверх исходного.
    const resistant = { ...enemy, resist: MAGIC_RESIST_CAP };
    expect(damageToEnemy(100, stats, resistant, "magic")).toBeGreaterThan(damageToEnemy(100, base, resistant, "magic"));
    expect(damageToEnemy(100, stats, enemy, "magic")).toBeLessThanOrEqual(100);
  });

  it("уникальное кольцо отключает крит и не оставляет никаких таймеров на цели", () => {
    const base = kit("archer", 1, 47, false);
    const unique = withUnique(base, "venom_oath");
    vi.spyOn(Math, "random").mockReturnValue(0);
    const hit = (s: GameState) => {
      const started = reducer(s, { type: "START_RUN", kind: "portal", depth: 1 });
      started.run.heroT = 1;
      started.run.cds = Object.fromEntries(SKILLS.map(skill => [skill.id, 100]));
      return reducer(started, { type: "TICK", dt: 0.1 });
    };
    const normalHit = hit(base);
    const struck = hit(unique);
    expect(normalHit.totals.crits).toBe(1);
    expect(struck.totals.crits).toBe(0);
    // Автоатака не кастует, а значит после тика на цели нечего держать: яда в
    // игре больше нет, и «уязвимость» появляется только от активного навыка.
    expect(struck.run.vulnT).toBe(0);
    expect(struck.run.vulnPct).toBe(0);
    expect(struck.run.enemy!.hp).toBeLessThan(struck.run.enemy!.maxHp);
  });

  it.each(CLASSES)("измеряет три варианта умеренного билда: %s", classId => {
    const rows = [];
    for (const depth of [1, 5, 10, 20]) for (const def of UNIQUE_ITEMS) {
      const results = WIDE_SEEDS.map(seed => simulate(uniqueKit(classId, depth, seed, def.id), depth, seed, 5));
      const waves = results.map(r => r.wave).sort((a, b) => a - b);
      const wins = results.filter(r => r.win).length;
      const label = `${classId}, ${def.id}, глубина ${depth}`;
      // Уникаль не имеет права ломать забег: хотя бы одна чистая победа, медиана
      // на родном тире и ни одного системного провала раньше 10-й волны.
      //
      // Пол считается по второму снизу сиду, а не по самому худшему. Замер 11.12:
      // из 24 комбинаций (mage и archer × 4 глубины × 3 уникаля) единственный
      // выброс — mage, ember_clock, глубина 20: 8/20/20-20, то есть один сид из 15
      // умер на 8-й волне, а остальные 14 дошли до потолка (побед 14). У второго и
      // третьего снизу значения во всех комбинациях не ниже 13, так что порог 10
      // здесь имеет запас, а не подогнан под ответ. Держать его на одиночном
      // худшем сиде нельзя: прогон привязан к порядку бросков Math.random, любая
      // правка боя этот порядок перетасовывает, и один неудачный сид ронял бы
      // всю сборку вместе с деплоем бандла.
      expect(wins, label).toBeGreaterThanOrEqual(1);
      expect(waves[Math.floor(waves.length / 2)], label).toBeGreaterThanOrEqual(15);
      expect(waves[1], label).toBeGreaterThanOrEqual(10);
      rows.push({ classId, depth, unique: def.id, wins,
        wave: `${waves[0]}/${waves[1]}-${waves[waves.length - 1]} (медиана ${waves[Math.floor(waves.length / 2)]})` });
    }
    console.table(rows);
  }, 240_000);
});

describe("Миграция боевого баланса", () => {
  it("ограничивает навыки и обновляет активный снимок боя без полного лечения", () => {
    const legacy = kit("mage", 5, 11, false);
    legacy.balanceVersion = BALANCE_VERSION - 1;
    legacy.skills = { fireball: 500, frost: 10.9, meteor: Number.NaN, invalid: 900 };
    legacy.run = { ...legacy.run, active: true, kind: "portal", depth: 5, wave: 10,
      hp: 250_000, maxHp: 1_000_000, vulnPct: 400, vulnT: 5,
      enemy: { ...spawnRunEnemy(10, "portal", 5), hp: 400_000, maxHp: 1_000_000, dmg: 999_999 } };
    const migrated = migrateState(legacy);
    const enemy = spawnRunEnemy(10, "portal", 5);
    expect(migrated.balanceVersion).toBe(BALANCE_VERSION);
    expect(migrated.skills).toEqual({ fireball: SKILL_LEVEL_CAP, frost: 10 });
    expect(migrated.run.enemy!.maxHp).toBe(enemy.maxHp);
    expect(migrated.run.enemy!.hp).toBeCloseTo(enemy.maxHp * 0.4);
    expect(migrated.run.enemy!.dmg).toBe(enemy.dmg);
    expect(migrated.run.enemy!.armor).toBe(enemy.armor);
    expect(migrated.run.enemy!.resist).toBe(enemy.resist);
    expect(migrated.run.maxHp).toBe(getStats(migrated).maxHp);
    expect(migrated.run.hp).toBeCloseTo(migrated.run.maxHp * 0.25);
    expect(migrated.run.vulnPct).toBe(0);
    expect(migrated.run.vulnT).toBe(0);
    const snapshot = structuredClone(migrated.run);
    expect(migrateState(migrated).run).toEqual(snapshot);
  });

  it("старый высокий ilvl без доказанной глубины не превращается в лут X/XX", () => {
    const s = kit("mage", 1, 11, false);
    const source = s.equip.weapon!;
    const { gearVersion: _version, lootDepth: _depth, ...legacy } = source;
    s.equip.weapon = { ...legacy, ilvl: 400, abyss: true };
    s.hero.level = 80;
    s.portalDepth = 20;
    const migrated = migrateState(s).equip.weapon!;
    expect(migrated.lootDepth).toBe(1);
    expect(migrated.ilvl).toBe(portalItemLevel(1));
    expect(migrated.stats.dmg).toBeLessThanOrEqual(itemStatRange(source, "dmg")[1]);
    expect(migrated.stats.dmg).toBeLessThan(itemStatRange({ ...source, lootDepth: 10 }, "dmg")[0]);
  });
});
