import { describe, expect, it } from "vitest";
import { LOGIN_REWARDS, CRAFT_RECIPES, ZONE_RESOURCES, activeSeasonalEvent, SEASONAL_EVENTS, sharpenChance, skillCost, EXPEDITION_MAX_TIER, EXPEDITION_RUNE_RECIPES, RUNES, expeditionDef, expeditionHpMult, expeditionDmgMult, expeditionGoldMult, expeditionXpMult, expeditionShardMult, RELICS, rollSockets, GEAR_SOCKET_SLOTS, PETS, petPowerMult, PET_LEVEL_CAP, PET_STAR_CAP, RARITY, RUN_WAVES, RUN_POTION_CHARGES, ZONES, PRESTIGE_CONFIG, PRESTIGE_BONUSES, INVITE_REWARD_GEMS, BP_XP_PER_KILL, BP_XP_PER_BOSS, battlePassXpNeed, BATTLE_PASS_CONFIG, TOURNAMENT_CONFIG, TOURNAMENT_TIERS, DUEL_TOKENS_MAX, BESTIARY_BONUSES, BESTIARY_STUDY_KILLS, BESTIARY_STUDY_GOLD, EXP_DAILY_FULL, EXP_DAILY_SOFT, PARTY_TICKETS_DAILY, JOURNAL, JOURNAL_BOOKS, MAX_HERO_LEVEL, ZONE_FULL_CLEARS, ZONE_REPLAY_XP, ZONE_UNLOCK_CLEARS, FARM_LOOP_START, FARM_LOOP_END, FARM_LOOP_END_ABYSS, POTION_CAP, XP_LEVEL_FLOOR, CLASSES, SLOT_UP_MAX, PORTAL_MAX_DEPTH, sharpenGoldCost, sharpenStones, SETS } from "./data";
import { newGame, reducer, getStats, migrateState, loadGame, mobLevel, xpLevelCut, itemPower, equipDelta, DEATH_WAVE_ROLLBACK, respawnTime, RESPAWN_PENALTY_CAP, spawnEnemy, spawnRunEnemy, runStats, genItem, genSetItem, genAbyssItem, portalIlvl, progressIlvl, todayStr, prestigeInfo, rollBattlePassSeason, rollTournamentSeason, getMetric, mitigationAt, mitigationVs, SATURATION, SLOTS } from "./logic";
import type { GameState } from "./types";

describe("progression balance and class passives", () => {
  it("keeps late skill upgrades affordable", () => {
    expect(skillCost(40)).toBeLessThan(10_000_000);
    expect(skillCost(40)).toBeGreaterThan(skillCost(20));
  });

  it("applies class passives only to their class", () => {
    const mage = newGame();
    mage.hero.level = 20;
    mage.hero.skillPoints = 20;
    const mageWithArcherPassive = reducer(mage, { type: "LEVEL_PASSIVE", id: "marksmanship" });
    expect(mageWithArcherPassive.passives.marksmanship).toBeUndefined();

    const archer = { ...newGame(), hero: { ...newGame().hero, classId: "archer" as const, level: 20 }, passives: { rapid_fire: 2 } };
    expect(getStats(archer).as).toBeGreaterThan(getStats({ ...archer, passives: {} }).as);
  });

  it("scales late enemy XP above early-zone rewards", () => {
    const early = spawnEnemy(0, 1).xp;
    const late = spawnEnemy(8, 10).xp;
    expect(late).toBeGreaterThan(early * 4);
  });
});

describe("login activity", () => {
  it("grants the current day reward and advances the streak", () => {
    const state = newGame();
    const result = reducer({ ...state, modal: { t: "activity" } }, { type: "CLAIM_ACTIVITY" });

    expect(result.hero.gold).toBe(100 + LOGIN_REWARDS[0].gold);
    expect(result.hero.gems).toBe(10 + LOGIN_REWARDS[0].gems);
    expect(result.hero.potions).toBe(2 + LOGIN_REWARDS[0].potions);
    expect(result.activity.day).toBe(2);
    expect(result.activity.claimed).toEqual([1]);
    expect(result.modal).toBeNull();
  });

  it("does not grant the same day twice", () => {
    const state = newGame();
    const claimed = reducer(state, { type: "CLAIM_ACTIVITY" });
    const repeated = reducer(claimed, { type: "CLAIM_ACTIVITY" });

    expect(repeated).toBe(claimed);
  });

  it("starts a new cycle after day seven", () => {
    const state = newGame();
    const result = reducer({
      ...state,
      activity: { day: 7, claimed: [1, 2, 3, 4, 5, 6], lastClaimDate: "" },
    }, { type: "CLAIM_ACTIVITY" });

    expect(result.hero.gold).toBe(100 + LOGIN_REWARDS[6].gold);
    expect(result.activity.day).toBe(1);
    expect(result.activity.claimed).toEqual([]);
  });
});

describe("resources & crafting", () => {

  describe("run progression and equipment", () => {
    it("starts a selected class at full calculated HP", () => {
      const state = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      expect(state.hero.hp).toBe(getStats(state).maxHp);
    });

    it("replaces the weaker ring and compares against that slot", () => {
      const weak = { uid: 1, base: "ring" as const, name: "Слабое", rarity: 1 as const, ilvl: 1, stats: { dmg: 1 }, sell: 1 };
      const strong = { uid: 2, base: "ring" as const, name: "Сильное", rarity: 2 as const, ilvl: 2, stats: { dmg: 20 }, sell: 1 };
      const candidate = { uid: 3, base: "ring" as const, name: "Кандидат", rarity: 2 as const, ilvl: 2, stats: { dmg: 10 }, sell: 1 };
      const state = { ...newGame(), equip: { ...newGame().equip, ring1: weak, ring2: strong }, inv: [candidate] };
      expect(equipDelta(state, candidate)).toBeGreaterThan(0);
      const result = reducer(state, { type: "EQUIP", uid: candidate.uid });
      expect(result.equip.ring1?.uid).toBe(candidate.uid);
      expect(result.equip.ring2?.uid).toBe(strong.uid);
    });

    it("does not allow starting an unlocked portal depth", () => {
      const state = { ...newGame(), blood: 1, portalDepth: 2 };
      const result = reducer(state, { type: "START_RUN", kind: "portal", depth: 99 });
      expect(result.run.depth).toBe(2);
    });

    it("applies the headstart meta upgrade at run start", () => {
      const state = { ...newGame(), meta: { headstart: 1 } };
      const result = reducer(state, { type: "START_RUN", kind: "exp" });
      expect(Object.values(result.run.relics).reduce((sum, rank) => sum + rank, 0)).toBe(1);
    });

    it("rolls farming back after death instead of retrying the same wall forever", () => {
      const state = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      const dying = {
        ...state,
        hero: { ...state.hero, hp: 1 },
        battle: { ...state.battle, wave: 18, enemy: { ...state.battle.enemy!, hp: 1e9, maxHp: 1e9, dmg: 1000 } },
      };
      const dead = reducer(dying, { type: "TICK", dt: 2 } as any);
      expect(dead.battle.paused).toBe(true);
      const revived = reducer(dead, { type: "TICK", dt: 4 } as any);
      // Откат пропорционален глубине (15%), но не больше DEATH_WAVE_ROLLBACK:
      // плоский откат в 10 волн на волне 18-20 сбрасывал в начало зоны.
      expect(revived.battle.wave).toBe(18 - 3);
      expect(revived.hero.hp).toBe(getStats(revived).maxHp);
      expect(revived.battle.paused).toBe(false);
      const deepDead = reducer({
        ...state,
        hero: { ...state.hero, hp: 1 },
        battle: { ...state.battle, wave: 120, enemy: { ...state.battle.enemy!, hp: 1e9, maxHp: 1e9, dmg: 1000 } },
      }, { type: "TICK", dt: 2 } as any);
      expect(reducer(deepDead, { type: "TICK", dt: 4 } as any).battle.wave).toBe(120 - DEATH_WAVE_ROLLBACK);
    });

    it("подсказывает неиспользованный рычаг после пяти смертей на одной стене", () => {
      const state = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      const pin = (s: GameState): GameState => ({
        ...s,
        hero: { ...s.hero, hp: 1 },
        battle: { ...s.battle, enemy: { ...(s.battle.enemy ?? state.battle.enemy)!, hp: 1e9, maxHp: 1e9, dmg: 1000 } },
      });
      let s = pin({ ...state, battle: { ...state.battle, wave: 18 } });
      for (let i = 0; i < 5; i++) {
        s = reducer(s, { type: "TICK", dt: 2 } as any); // гибель
        s = reducer(s, { type: "TICK", dt: 40 } as any); // автовоскрешение (отлёжка растёт — берём с запасом)
        s = pin(s);
      }
      expect(s.wall.deaths).toBe(5);
      expect(s.toasts.some(t => t.text.includes("не поддаётся"))).toBe(true);
      // Смена зоны — это осознанный шаг, счётчик боли обнуляется.
      expect(reducer({ ...s, zones: 3 }, { type: "SET_ZONE", zone: 1 }).wall.deaths).toBe(0);
    });

    it("смерть на той же волне отлёживает дольше, а проход волны снимает застревание", () => {
      const state = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      const base = state.battle.enemy!;
      // Смерть без возрождения: hp=1 и танк на 1e9 HP, streak считает редьюсер.
      const dead = (s: GameState, wave: number, streak?: number) => reducer(
        {
          ...s,
          hero: { ...s.hero, hp: 1 },
          battle: { ...s.battle, wave, deathStreak: streak, paused: false, respawnT: 0,
            enemy: { ...base, hp: 1e9, maxHp: 1e9, dmg: 1000 } },
        },
        { type: "TICK", dt: 2 } as any,
      );
      expect(dead(state, 18).battle.respawnT).toBe(respawnTime(0)); // первая смерть — как раньше
      expect(dead(state, 18, 3).battle.respawnT).toBe(respawnTime(0) * 4);
      expect(dead(state, 18, 40).battle.respawnT).toBe(RESPAWN_PENALTY_CAP); // потолок простоя
      expect(dead(state, 18, 40).battle.deathStreak).toBe(41);
      // Волна, на которой падал, пройдена — «застревание» снято, отлёжка снова базовая.
      const cleared = reducer(
        {
          ...state,
          battle: { ...state.battle, wave: 8, deathStreak: 6, deathWave: 8, respawnT: 0, paused: false,
            enemy: { ...base, hp: 1, maxHp: 1, dmg: 0 } },
        },
        { type: "TICK", dt: 2 } as any,
      );
      expect(cleared.battle.deathStreak).toBe(0);
      expect(cleared.battle.deathWave).toBe(0);
      // Смена зоны тоже забывает старую волну.
      expect(reducer({ ...cleared, zones: 3, battle: { ...cleared.battle, deathStreak: 4, deathWave: 12 } },
        { type: "SET_ZONE", zone: 1 }).battle.deathStreak).toBe(0);
    });

    it("softens expedition rewards after the daily cap instead of banning the run", () => {
      const base = newGame().shards;
      const opened = reducer(newGame(), { type: "START_RUN", kind: "exp", depth: 1 });
      const abandon = (expRuns: number) => reducer(
        { ...opened, daily: { ...opened.daily, expRuns }, run: { ...opened.run, wave: 40, bosses: 4 } },
        { type: "ABANDON_RUN" },
      );
      const freshGain = abandon(0).shards - base;
      expect(freshGain).toBeGreaterThan(0);
      const capped = abandon(EXP_DAILY_FULL);
      expect(capped.run.active).toBe(false);
      expect(capped.daily.expRuns).toBe(EXP_DAILY_FULL + 1);
      expect(capped.shards - base).toBe(Math.round(freshGain * EXP_DAILY_SOFT));
    });
  });

  it("repairs daily counters coming from a broken cloud save", () => {
    const broken = newGame() as any;
    broken.daily.expRuns = null;
    delete broken.daily.tickets;
    delete broken.wall; // сейвы до правки «стены» поля не имеют
    const migrated = migrateState(broken);
    expect(migrated.daily.expRuns).toBe(0);
    expect(migrated.daily.tickets).toBe(PARTY_TICKETS_DAILY);
    expect(migrated.wall).toEqual({ deaths: 0, bestSeen: 0 });
    // и после миграции тик не падает на пустом счётчике
    expect(reducer(migrated, { type: "TICK", dt: 1 } as any).wall.deaths).toBeGreaterThanOrEqual(0);
  });
  it("starts with empty resources", () => {
    const state = newGame();
    expect(state.resources).toEqual({});
  });

  it("hydrating an old cloud save initializes resources (craft tab no crash)", () => {
    // Old cloud saves predate the resources feature and lack the field.
    // HYDRATE_STATE must run migration so the craft screen can read s.resources.
    const oldSave = newGame() as any;
    delete oldSave.resources;
    delete oldSave.autoSellRarities;
    const hydrated = reducer(oldSave, { type: "HYDRATE_STATE", state: oldSave });
    expect(hydrated.resources).toEqual({});
    expect(hydrated.autoSellRarities).toEqual({});
    // crafting must now work on the hydrated save without crashing
    const rich = { ...hydrated, resources: { herb: 100 } };
    const crafted = reducer(rich, { type: "CRAFT", id: "c_potion" });
    expect(crafted.hero.potions).toBe(newGame().hero.potions + 1);
    expect(crafted.resources.herb).toBe(95);
  });

  it("hydrating an old save preserves a pre-existing resources object", () => {
    const save = newGame() as any;
    save.resources = { herb: 7, wood: 3 };
    const hydrated = reducer(save, { type: "HYDRATE_STATE", state: save });
    expect(hydrated.resources).toEqual({ herb: 7, wood: 3 });
  });

  it("repairs broken item sell prices before selling", () => {
    const save = newGame() as any;
    save.inv = [{ uid: 901, base: "armor", name: "Битый предмет", rarity: 0, ilvl: 1, stats: {}, sell: null }];
    const migrated = migrateState(save);
    expect(migrated.inv[0].sell).toBeGreaterThan(0);

    const sold = reducer(migrated, { type: "SELL", uid: 901 });
    expect(sold.inv).toHaveLength(0);
    expect(sold.hero.gold).toBeGreaterThan(newGame().hero.gold);
    expect(Number.isFinite(sold.hero.gold)).toBe(true);
  });

  it("sells gray loot and selected auto-sell rarities as junk", () => {
    const state = {
      ...newGame(),
      autoSellRarities: { "1": true },
      inv: [
        { uid: 902, base: "armor" as const, name: "Серый", rarity: 0 as const, ilvl: 1, stats: {}, sell: 10 },
        { uid: 903, base: "armor" as const, name: "Выбранный", rarity: 1 as const, ilvl: 1, stats: {}, sell: 20 },
        { uid: 904, base: "armor" as const, name: "Оставить", rarity: 2 as const, ilvl: 1, stats: {}, sell: 30 },
      ],
    };
    const sold = reducer(state, { type: "SELL_JUNK" });
    expect(sold.inv.map(item => item.uid)).toEqual([904]);
    expect(sold.hero.gold).toBe(newGame().hero.gold + 30);
    expect(Number.isFinite(sold.hero.gold)).toBe(true);
  });

  it("fills partially saved pet and social state", () => {
    const save = newGame() as any;
    save.pet = {};
    save.social = { referred: ["42"], giftsReceived: [{ from: "1", reward: { gems: 999 } }] };

    const migrated = migrateState(save);

    expect(migrated.pet.equipped).toBeNull();
    expect(migrated.pet.owned).toEqual([]);
    expect(migrated.social.referred).toEqual(["42"]);
    // Мёртвые поля старой соцпанели не переезжают в новый сейв.
    expect((migrated.social as any).giftsReceived).toBeUndefined();
  });

  it("выбор AFK-наград больше не переезжает в сейв", () => {
    const save = newGame() as any;
    save.afkRewards = { available: true, claimed: false, options: [{ id: "g", type: "gold", amount: 1e9, multiplyAvailable: true }] };
    const migrated = migrateState(save) as any;
    expect(migrated.afkRewards).toBeUndefined();
  });

  it("бестиарий мигрирует в новую форму без мёртвых ключей", () => {
    const save = newGame() as any;
    save.bestiary = {
      entries: { slime: { key: "slime", name: "Слизень-бухгалтер", kills: "12", firstSeen: 5, discovered: true, canClaim: true, claimed: false } },
      collectionBonus: { dmgPct: 99 },
      bonuses: [{ description: "выдуманная", value: 50 }],
      maxKills: { slime: 12 },
      milestones: [10],
    };

    const migrated = migrateState(save);

    expect(migrated.bestiary.entries.slime).toEqual({
      key: "slime", name: "Слизень-бухгалтер", kills: 12, firstSeen: 5, discovered: true, claimed: false,
    });
    // Один открытый вид — ниже первого порога, значит бонусы считаются заново,
    // а не переносятся из прорисованного сейва.
    expect(migrated.bestiary.collectionBonus).toEqual({});
    expect((migrated.bestiary as any).bonuses).toBeUndefined();
    expect((migrated.bestiary as any).maxKills).toBeUndefined();
    expect((migrated.bestiary as any).milestones).toBeUndefined();
  });

  it("crafts a potion when resources are enough", () => {
    const recipe = CRAFT_RECIPES.find(r => r.id === "c_potion")!;
    const state = newGame();
    const potionsBefore = state.hero.potions;
    const rich = {
      ...state,
      resources: { herb: 100 },
    };
    const result = reducer(rich, { type: "CRAFT", id: "c_potion" });
    expect(result.hero.potions).toBe(potionsBefore + 1);
    expect(result.resources.herb).toBe(100 - 5);
  });

  it("refuses craft when resources are insufficient", () => {
    const state = { ...newGame(), resources: { herb: 2 } };
    const result = reducer(state, { type: "CRAFT", id: "c_potion" });
    expect(result.resources.herb).toBe(2);
    expect(result.hero.potions).toBe(state.hero.potions);
  });

  it("crafts a legendary item from the smithy", () => {
    const recipe = CRAFT_RECIPES.find(r => r.id === "c_legend")!;
    const state = {
      ...newGame(),
      resources: { gem: 50, darkmatter: 50, essence: 50 },
    };
    const result = reducer(state, { type: "CRAFT", id: "c_legend" });
    expect(result.inv.length).toBeGreaterThan(0);
    expect(result.inv[result.inv.length - 1].rarity).toBeGreaterThanOrEqual(4);
    expect(result.resources.gem).toBe(50 - 20);
  });

  it("crafts a sharpen stone via CRAFT (not a direct slot sharpen)", () => {
    const state = {
      ...newGame(),
      resources: { ore: 50, bone: 50 },
    };
    // c_stone0 now produces a stone_common resource, not a direct slot level
    const result = reducer(state, { type: "CRAFT", id: "c_stone0" });
    expect(result.resources.stone_common).toBe(1);
    expect(result.slotLevel.helm).toBe(0); // слот не заточен напрямую
    expect(result.resources.ore).toBe(50 - 12);
  });

  it("crafts an expedition rune from zone resources (rune tier = stage key)", () => {
    const recipe = EXPEDITION_RUNE_RECIPES.find(r => r.result.value === 3)!;
    const state = {
      ...newGame(),
      resources: { herb: 100, leather: 100, essence: 100 },
    };
    const result = reducer(state, { type: "CRAFT", id: recipe.id });
    expect(result.runes.inventory.length).toBe(1);
    expect(result.runes.inventory[0].tier).toBe(3);
    expect(result.runes.inventory[0].count).toBe(1);
    // ресурсы этапа списаны
    expect(result.resources.herb).toBe(100 - 40);
    expect(result.resources.essence).toBe(100 - 15);
  });

  it("refuses to craft a rune without reagents", () => {
    const recipe = EXPEDITION_RUNE_RECIPES[0];
    const state = { ...newGame(), resources: {} };
    const result = reducer(state, { type: "CRAFT", id: recipe.id });
    expect(result.runes.inventory.length).toBe(0);
    expect(result).toBe(state); // отказ без изменений — редьюсер чистый
  });

  it("opens expedition stage I free, but demands a rune for stage II+", () => {
    const open = reducer(newGame(), { type: "START_RUN", kind: "exp", depth: 1 });
    expect(open.run.active).toBe(true);
    expect(open.run.depth).toBe(1);
    // этап II без руны — отказ с подсказкой
    const locked = reducer({ ...newGame(), expeditionDepth: 2 }, { type: "START_RUN", kind: "exp", depth: 2 });
    expect(locked.run.active).toBe(false);
    // этап II с руной тира 2 — вход, руна сгорает как ключ
    const withKey = reducer({
      ...newGame(),
      expeditionDepth: 2,
      runes: { gear: {}, inventory: [{ runeId: RUNES[0].id, count: 1, tier: 2 }] },
    }, { type: "START_RUN", kind: "exp", depth: 2 });
    expect(withKey.run.active).toBe(true);
    expect(withKey.run.depth).toBe(2);
    expect(withKey.runes.inventory.length).toBe(0);
  });

  it("expedition stages scale monsters and rewards with tier", () => {
    const t1 = spawnRunEnemy(5, "exp", 1);
    const t8 = spawnRunEnemy(5, "exp", 8);
    expect(t8.hp).toBeGreaterThan(t1.hp);
    expect(t8.dmg).toBeGreaterThan(t1.dmg);
    expect(t8.gold).toBeGreaterThan(t1.gold);
    // тиры в допустимых границах
    expect(expeditionDef(1).roman).toBe("I");
    expect(expeditionDef(99).roman).toBe("VIII");
    expect(EXPEDITION_MAX_TIER).toBe(8);
        expect(EXPEDITION_RUNE_RECIPES.length).toBe(8);
  });

  it("expedition monster HP grows 1.35x per tier", () => {
    expect(expeditionHpMult(1)).toBeCloseTo(1);
    expect(expeditionHpMult(2)).toBeCloseTo(1.35);
    expect(expeditionHpMult(5)).toBeCloseTo(Math.pow(1.35, 4));
    expect(expeditionHpMult(8)).toBeCloseTo(Math.pow(1.35, 7));
  });

  it("expedition damage and reward multipliers are balanced", () => {
    expect(expeditionDmgMult(1)).toBeCloseTo(1);
    // Урон тира растёт медленнее здоровья: этап обязан быть «долго и толсто», а не
    // «умер до первого удара» (прежние ×1.25 на VIII тире давали ×5.7 урона).
    expect(expeditionDmgMult(8)).toBeLessThan(expeditionHpMult(8));
    expect(expeditionDmgMult(8)).toBeCloseTo(Math.pow(1.12, 7));
    expect(expeditionGoldMult(3)).toBeCloseTo(1.8);
    expect(expeditionXpMult(3)).toBeCloseTo(1.5);
    expect(expeditionShardMult(8)).toBeCloseTo(1 + 0.35 * 7);
  });

  it("relics are nerfed (no +15%+ per rank)", () => {
    const fang = RELICS.find(r => r.id === "fang");
    expect(fang?.dmgPct).toBe(8);
    const cursed = RELICS.find(r => r.id === "cursed");
    expect(cursed?.dmgPct).toBe(20);
    expect(cursed?.hpPct).toBe(-10);
    const magnet = RELICS.find(r => r.id === "magnet");
    expect(magnet?.goldPct).toBe(10);
  });

  it("equipped rune stats grow with tier", () => {
    const base = { ...newGame(), hero: { ...newGame().hero, classId: "mage" as const } };
    const runeId = "rune_fire"; // +3% урона
    const item = { uid: 1, base: "armor" as const, name: "t", rarity: 2 as const, ilvl: 1, stats: {}, sell: 1, sockets: 1 };
    const withT1 = { ...base, inv: [item], runes: { gear: { 1: { uid: 1, sockets: 1, runes: [{ runeId, rank: 1 }] } }, inventory: [] } };
    const withT4 = { ...base, inv: [item], runes: { gear: { 1: { uid: 1, sockets: 1, runes: [{ runeId, rank: 4 }] } }, inventory: [] } };
    expect(runStats(withT4).dmg).toBeGreaterThan(runStats(withT1).dmg);
    expect(expeditionHpMult(8)).toBeGreaterThan(expeditionHpMult(1));
  });

  it("item sockets: gray/green never, blue 15%@1, epic 30%@2, legend 50%@2, abyss 70%@3", () => {
    expect(rollSockets(0)).toBe(0);
    expect(rollSockets(1)).toBe(0);
    expect(GEAR_SOCKET_SLOTS).toBe(3);
    for (let i = 0; i < 200; i++) {
      expect(rollSockets(2)).toBeLessThanOrEqual(1);
      expect(rollSockets(3)).toBeLessThanOrEqual(2);
      expect(rollSockets(4)).toBeLessThanOrEqual(2);
      expect(rollSockets(5)).toBeLessThanOrEqual(3);
    }
    let seenBlue = false, seenEpic2 = false, seenAbyss3 = false;
    for (let i = 0; i < 4000; i++) {
      if (rollSockets(2) === 1) seenBlue = true;
      if (rollSockets(3) === 2) seenEpic2 = true;
      if (rollSockets(5) === 3) seenAbyss3 = true;
    }
    expect(seenBlue).toBe(true);
    expect(seenEpic2).toBe(true);
    expect(seenAbyss3).toBe(true);
  });

  it("gear item power hierarchy: abyss > legend at equal ilvl (abyss is the cap)", () => {
    // Слот обязательно фиксировать с обеих сторон: оружие всегда дороже
    // амулета, и сравнение случайных слотов меряло удачу броска, а не редкость.
    for (const base of ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"] as const) {
      for (const ilvl of [20, 50, 84, 130]) {
        let bestLegend = 0;
        for (let i = 0; i < 40; i++) {
          bestLegend = Math.max(bestLegend, itemPower(genItem(ilvl, 4, "mage", 0, 3000 + i, base) as any));
        }
        const abyss = itemPower(genAbyssItem(ilvl, 4000, "mage", 20, base) as any);
        expect(abyss).toBeGreaterThan(bestLegend);
      }
    }
  });

  it("ни одна сгенерированная вещь не съедает потолок стата целиком", () => {
    // Проценты — доля бюджета героя (SATURATION считает весь билд), поэтому
    // потолок аффиксы на предмете есть всегда. До правки перчатки Бездны на
    // 20-й волне давали as 121 при soft-потолке 70 на всё.
    const caps = { dmgPct: 30, hpPct: 24, crit: 20, critDmg: 65, as: 16, goldPct: 32, xpPct: 32, luck: 16, regen: 0.4 };
    for (const ilvl of [1, 30, 80, 130, 200]) {
      for (let i = 0; i < 300; i++) {
        const items = [
          genItem(ilvl, 0, "mage", 40, i),
          genItem(ilvl, 4, "mage", 40, i),
          genAbyssItem(ilvl, 1000 + i, "mage", 20),
          genSetItem(SETS[0].id, ilvl, "mage", 2000 + i),
        ];
        for (const it of items) {
          for (const [key, v] of Object.entries(it.stats)) {
            const cap = caps[key as keyof typeof caps];
            if (cap === undefined) continue;
            expect(v ?? 0).toBeLessThanOrEqual(cap + 1e-6);
          }
        }
      }
    }
  });

  it("ilvl добычи Портала стоит на шкале фермы, а не на уровне героя", () => {
    const s = { ...newGame(), zones: 6 };
    s.hero.level = 26;
    // Прежняя формула: 26*4 + 20*2 + 8 + 2*6 = 164 — лут одиннадцатой зоны
    // игроку, прошедшему пять. Премия Портала остаётся, но ограничена.
    const drop = portalIlvl(s, 20, 2);
    expect(drop).toBeGreaterThan(progressIlvl(s, 0));
    expect(drop).toBeLessThan(100);
    const maxed = { ...s, zones: ZONES.length };
    const premium = portalIlvl(maxed, RUN_WAVES, PORTAL_MAX_DEPTH) - progressIlvl(maxed, 0);
    expect(premium).toBeLessThanOrEqual(PORTAL_MAX_DEPTH * 2.5 + RUN_WAVES * 0.5 + 1);
  });

  it("сейв с раздутым лутом приезжает уже порезанным", () => {
    // Правка генератора не лечит тех, кто такой лут уже носит: рюкзак и
    // экипировка проходят через тот же потолок при загрузке.
    const s = newGame();
    s.hero.level = 26;
    const junk = { uid: 1, base: "gloves", name: "Когтистые перчатки Бездны", rarity: 5, ilvl: 120, abyss: true, sell: 1, stats: { as: 71.5, crit: 35.8, dmgPct: 53.6, critDmg: 62.6 } };
    s.inv = [junk as never];
    s.equip.weapon = { ...junk, uid: 2, base: "weapon", stats: { dmg: 224.2, crit: 57.5, dmgPct: 129.3, critDmg: 115 } } as never;
    const out = migrateState(s);
    const inv = out.inv[0]!;
    const worn = out.equip.weapon!;
    expect(inv.stats.as!).toBeLessThanOrEqual(16);
    expect(inv.stats.dmgPct!).toBeLessThanOrEqual(30);
    expect(worn.stats.crit!).toBeLessThanOrEqual(20);
    expect(worn.stats.dmgPct!).toBeLessThanOrEqual(30);
    // Флэт не режется: он и есть шкала ilvl.
    expect(worn.stats.dmg).toBeGreaterThan(200);
    expect(getStats(out as never).dps).toBeLessThan(4000);
  });

  it("abyss items scale with wave (endgame cap without runaway inflation)", () => {
    // Слот фиксируем: без forceBase редкий бросок выбивал амулет против сапог,
    // и тест падал на разбросе слотов, а не на масштабе волны.
    const early = genAbyssItem(50, 1, "mage", 1, "weapon");
    const late = genAbyssItem(50, 2, "mage", 60, "weapon");
    expect(itemPower({ ...late, rarity: 5 } as any)).toBeGreaterThan(itemPower({ ...early, rarity: 5 } as any));
    // Рост ≤ ×20 за 59 волн — иначе инфляция убивает смысл тиров.
    const ratio = itemPower({ ...late, rarity: 5 } as any) / Math.max(1, itemPower({ ...early, rarity: 5 } as any));
    expect(ratio).toBeLessThan(20);
  });

  it("базовый крит пушки не разгоняется волной", () => {
    const w1 = genAbyssItem(50, 1, "mage", 1, "weapon");
    const w60 = genAbyssItem(50, 2, "mage", 60, "weapon");
    expect(w60.stats.crit!).toBeLessThan((w1.stats.crit ?? 0) * 1.5);
  });

  it("крит собирается слоями: база оружия и «% увеличено» отдельно", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "К" });
    s = { ...s, modal: null };
    const bare = getStats(s).crit;
    // Ветка урона: d2 9% × 5 + d6 11% × 4 = +89% к шансу крита от базы
    const layered = getStats({ ...s, atlas: { ...s.atlas, d2: 5, d6: 4 } }).crit;
    expect(layered).toBeGreaterThan(bare);
    expect(layered).toBeLessThan(bare * 2);
  });

  it("крит с оружия — база, крит с кольца — процент от этой базы", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "К" });
    s = { ...s, modal: null };
    const weapon = { uid: 1, base: "weapon", name: "Пушка", rarity: 4, ilvl: 60, stats: { dmg: 50, crit: 20 }, sell: 1 };
    const ring = { uid: 2, base: "ring", name: "Кольцо", rarity: 4, ilvl: 60, stats: { crit: 100 }, sell: 1 };
    s = { ...s, equip: { ...s.equip, weapon } as typeof s.equip };
    const onlyWeapon = getStats(s).crit;
    s = { ...s, equip: { ...s.equip, ring1: ring as any } };
    const withRing = getStats(s).crit;
    expect(onlyWeapon).toBeGreaterThan(20);
    expect(withRing).toBeGreaterThan(onlyWeapon);
    // база 9+20=29, ×2 от кольца = 58 в сыром виде — насыщение снимает часть
    expect(withRing).toBeLessThan(58);
  });

  it("atlas set pieces have 4 stat lines and can roll sockets (top tier loot)", () => {
    let seenSocket = false;
    for (let i = 0; i < 100; i++) {
      const it = genSetItem("blood", 40, "mage", 9000 + i);
      expect(Object.keys(it.stats).length).toBe(4);
      expect(it.rarity).toBe(4);
      if ((it.sockets ?? 0) > 0) seenSocket = true;
    }
    expect(seenSocket).toBe(true);
  });

  it("drill adds a socket via SOCKET_DRILL and refuses at cap", () => {
    let s = newGame();
    s.resources = { ore: 999, crystal: 999, essence: 999 };
    s = reducer(s, { type: "CRAFT", id: "c_drill" });
    const drill = s.inv.find(i => i.name.startsWith("Сверло"));
    expect(drill).toBeDefined();
    const s2in = { ...s, inv: [...s.inv, { uid: 777, base: "armor" as const, name: "Тест", rarity: 2 as const, ilvl: 10, stats: {}, sell: 1 }] };
    const s2 = reducer(s2in, { type: "SOCKET_DRILL", itemUid: 777 });
    expect(s2.inv.find(i => i.uid === 777)?.sockets).toBe(1);
    expect(s2.inv.some(i => i.name.startsWith("Сверло"))).toBe(false);
    // Второй раз без сверла — отказ.
    const s3 = reducer(s2, { type: "SOCKET_DRILL", itemUid: 777 });
    expect(s3.inv.find(i => i.uid === 777)?.sockets).toBe(1);
  });

  it("RUNE_INSERT requires an existing socket, RUNE_REMOVE keeps tier", () => {
    const base = newGame();
    const noSockets = { ...base, inv: [{ uid: 555, base: "armor" as const, name: "Без гнёзд", rarity: 2 as const, ilvl: 5, stats: {}, sell: 1 }], runes: { gear: {}, inventory: [{ runeId: RUNES[0].id, count: 1, tier: 2 }] } };
    const denied = reducer(noSockets, { type: "RUNE_INSERT", gearUid: 555, slotIndex: 0, runeId: RUNES[0].id, tier: 2 });
    expect(denied.runes.gear[555]).toBeUndefined();
    // Со сверлёным гнездом — вставка проходит.
    const withSocket = { ...noSockets, inv: [{ uid: 555, base: "armor" as const, name: "С гнездом", rarity: 2 as const, ilvl: 5, stats: {}, sell: 1, sockets: 1 }] };
    const ok = reducer(withSocket, { type: "RUNE_INSERT", gearUid: 555, slotIndex: 0, runeId: RUNES[0].id, tier: 2 });
    expect(ok.runes.gear[555]?.runes[0]?.runeId).toBe(RUNES[0].id);
    expect(ok.runes.gear[555]?.runes[0]?.rank).toBe(2);
    const back = reducer(ok, { type: "RUNE_REMOVE", gearUid: 555, slotIndex: 0 });
    expect(back.runes.inventory.find(i => i.runeId === RUNES[0].id && i.tier === 2)?.count).toBe(1);
  });

  it("pets: dragon no longer outscales sets (power mult capped, pet % modest)", () => {
    const dragon = PETS.find(p => p.id === "dragon_whelp")!;
    expect((dragon.passiveBonus.dmgPct ?? 0) + (dragon.passiveBonus.hpPct ?? 0)).toBeLessThanOrEqual(8);
    expect(dragon.lifesteal ?? 0).toBeLessThanOrEqual(2);
    // Кап прокачки: даже 20/⭐5 не даёт больше ×3.4 суммарно (1.5 × 2.25).
    expect(petPowerMult(PET_LEVEL_CAP, PET_STAR_CAP)).toBeLessThanOrEqual(3.4);
    expect(petPowerMult(1, 0)).toBe(1);
    expect(RARITY[5].name).toBe("Бездна");
  });

  it("forges an item into the chosen slot via CRAFT_SLOT", () => {
    const state = {
      ...newGame(),
      resources: { ore: 50, crystal: 50, essence: 50 },
    };
    const result = reducer(state, { type: "CRAFT_SLOT", id: "c_item", slot: "gloves" });
    expect(result.inv.length).toBeGreaterThan(0);
    const it = result.inv[result.inv.length - 1];
    expect(it.base).toBe("gloves"); // предмет именно перчатки
    expect(it.rarity).toBeGreaterThanOrEqual(2);
  });

  it("ring1/ring2 forge maps to a ring item", () => {
    const state = {
      ...newGame(),
      resources: { ore: 50, crystal: 50, essence: 50 },
    };
    const result = reducer(state, { type: "CRAFT_SLOT", id: "c_item", slot: "ring1" });
    const it = result.inv[result.inv.length - 1];
    expect(it.base).toBe("ring");
  });

  it("sharpening requires gold + stone + equipped item", () => {
    const state = {
      ...newGame(),
      hero: { ...newGame().hero, gold: 1000 },
      resources: { stone_common: sharpenStones(0) },
      equip: {
        ...newGame().equip,
        weapon: { uid: 1, base: "weapon", name: "Тест", rarity: 2, ilvl: 5, stats: { dmg: 10 }, sell: 10 },
      },
    } as any;
    // без камня — отказ
    const noStone = reducer({ ...state, resources: {} }, { type: "UPGRADE_SLOT", slot: "weapon", stone: 0 });
    expect(noStone.slotLevel.weapon).toBe(0);
    // без предмета в слоте — отказ
    const noItem = reducer({ ...state, equip: { ...state.equip, weapon: null } }, { type: "UPGRADE_SLOT", slot: "weapon", stone: 0 });
    expect(noItem.slotLevel.weapon).toBe(0);
    // с камнем и золотом — пытаемся (шанс может не повезти, но золото/камень списываются)
    const ok = reducer({ ...state, hero: { ...state.hero, gold: 1000 } }, { type: "UPGRADE_SLOT", slot: "weapon", stone: 0 });
    expect(ok.hero.gold).toBe(1000 - 500);
    expect(ok.resources.stone_common).toBe(0);
    expect(ok.slotLevel.weapon).toBeGreaterThanOrEqual(0);
  });

  it("заточка точит базу предмета, а не крит и не проценты", () => {
    const weapon = { uid: 1, base: "weapon", name: "Тест", rarity: 3, ilvl: 40, sell: 10,
      stats: { dmg: 20, dmgPct: 10, crit: 8, critDmg: 20, as: 12 } };
    const mk = (lvl: number) => ({
      ...newGame(), hero: { ...newGame().hero, classId: "archer" as const },
      equip: { ...newGame().equip, weapon }, slotLevel: { ...newGame().slotLevel, weapon: lvl },
    }) as any;
    const bare = getStats(mk(0));
    const sharp = getStats(mk(SLOT_UP_MAX));
    // «База» остаётся базой: заточка не должна превращать пушку с критом 8 в пушку
    // с критом 20 (замер прежней модели: база 45 при +259% — шкала прибита к потолку).
    expect(sharp.pools.critBase).toBe(bare.pools.critBase);
    expect(sharp.pools.critInc).toBe(bare.pools.critInc);
    expect(sharp.dmgPct).toBe(bare.dmgPct);
    expect(sharp.pools.asPct).toBe(bare.pools.asPct);
    // а вот флэт-урон, HP и броня растут на полный множитель качества
    expect(sharp.dmg).toBeGreaterThan(bare.dmg * 1.3);
  });

  it("крит считается от базы: +40% к шансу — это ×1.4, а не +40 пунктов", () => {
    const s = { ...newGame(), hero: { ...newGame().hero, classId: "archer" as const },
      atlas: { d6: 4 } } as any;
    const bare = getStats({ ...s, atlas: {} });
    const nodes = getStats(s);
    expect(nodes.pools.critInc).toBe(40);
    expect(nodes.crit).toBeCloseTo(bare.crit * 1.4, 1);
    expect(nodes.crit).toBeLessThan(SATURATION.crit.soft);
  });

  it("броня режет урон тем слабее, чем сильнее моб", () => {
    expect(mitigationAt(1100, 1)).toBeGreaterThan(0.9);
    expect(mitigationAt(1100, 60)).toBeLessThan(0.6);
    expect(mitigationAt(1100, 60)).toBeGreaterThan(mitigationAt(400, 60));
    expect(mitigationAt(0, 60)).toBe(0);
  });

  it("скорость атаки имеет потолок", () => {
    const c = CLASSES.archer.base.as;
    const s = {
      ...newGame(), hero: { ...newGame().hero, classId: "archer" as const },
      equip: { ...newGame().equip, gloves: { uid: 1, base: "gloves", name: "Тест", rarity: 4, ilvl: 60, sell: 10, stats: { as: 4000 } } },
    } as any;
    expect(getStats(s).as).toBeLessThanOrEqual(c * (1 + SATURATION.as.hard / 100) + 1e-6);
  });

  it("заточка дорожает вместе с уровнем", () => {
    expect(sharpenStones(0)).toBeGreaterThan(5);
    expect(sharpenStones(39)).toBeGreaterThan(sharpenStones(0) * 5);
    expect(sharpenGoldCost(39)).toBeGreaterThan(sharpenGoldCost(0) * 20);
    expect(SLOT_UP_MAX).toBeGreaterThan(25);
    // Вся лестница во всех слотах должна съедать заметную долю месячного дохода
    // камней (~16 000 по замеру симулятора), иначе шкала закрывается в две недели.
    const ladder = Array.from({ length: SLOT_UP_MAX }, (_, l) => sharpenStones(l))
      .reduce((a, n) => a + n, 0) * SLOTS.length;
    expect(ladder).toBeGreaterThan(5_000);
    expect(ladder).toBeLessThan(16_000);
  });

  it("реген имеет потолок: цена боя остаётся ценой", () => {
    const s = {
      ...newGame(), hero: { ...newGame().hero, classId: "archer" as const },
      equip: { ...newGame().equip, armor: { uid: 1, base: "armor", name: "Тест", rarity: 4, ilvl: 60, sell: 10, stats: { regen: 40 } } },
    } as any;
    const st = getStats(s);
    // Реген и цена боя измеряются в одних и тех же долях здоровья: без потолка
    // лечение оплачивает любой урон фермы, и глубина перестает что-либо значить.
    expect(st.pools.regenRaw).toBeGreaterThan(SATURATION.regen.hard);
    expect(st.regen).toBeLessThanOrEqual(SATURATION.regen.hard);
    expect(st.regen).toBeLessThan(3);
  });

  it("Портал имеет дно", () => {
    // Сейвы, нагулявшие глубину до правки, не должны остаться с лестницей
    // в бесконечность: престиж платит эссенцией за каждую пройденную глубину.
    expect(migrateState({ ...newGame(), portalDepth: 59 } as any).portalDepth).toBe(PORTAL_MAX_DEPTH);
    const e = spawnRunEnemy(1, "portal", PORTAL_MAX_DEPTH);
    expect(e.lvl).toBe(40 + PORTAL_MAX_DEPTH);
    // «Дно» в Летописи обязано значить именно это: запись закрывается на
    // последней ступени лестницы, а не на произвольной середине (было 6 из 20).
    const floor = JOURNAL.find(j => j.id === "j52")!;
    expect(floor.target).toBe(PORTAL_MAX_DEPTH - 1);
    expect(getMetric({ ...newGame(), portalDepth: PORTAL_MAX_DEPTH } as GameState, "portal"))
      .toBe(PORTAL_MAX_DEPTH - 1);
  });

  it("stones are added by the craft recipe", () => {
    const state = { ...newGame(), resources: { ore: 50, bone: 50 } };
    const result = reducer(state, { type: "CRAFT", id: "c_stone0" });
    expect(result.resources.stone_common).toBe(1);
  });

  it("migrates legacy whetstone resource to stone_common", () => {
    const s = newGame() as any;
    s.resources = { whetstone: 4 };
    const migrated = migrateState(s);
    expect(migrated.resources.whetstone).toBeUndefined();
    expect(migrated.resources.stone_common).toBe(4);
  });

  it("sharpen chance drops with upgrade level but never below the floor", () => {
    expect(sharpenChance(0, 0)).toBe(30); // простой камень, 0-й уровень
    expect(sharpenChance(4, 0)).toBe(90); // легендарный камень
    expect(sharpenChance(0, 13)).toBeGreaterThanOrEqual(1); // простой на 13-й заточке ~1.4%
    expect(sharpenChance(0, 13)).toBeLessThan(30);
    expect(sharpenChance(4, 50)).toBe(1); // минимум
  });

  it("every zone has at least one resource to drop", () => {
    for (let z = 0; z < 9; z++) {
      expect((ZONE_RESOURCES[z] ?? []).length).toBeGreaterThan(0);
    }
  });

  it("farming kills accumulates resources from the current zone", () => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    for (let i = 0; i < 60000; i++) {
      s = reducer(s, { type: "TICK", dt: 0.1 } as any);
    }
    const total = Object.values(s.resources || {}).reduce((a, b) => a + (b as number), 0);
    expect(s.totals.kills).toBeGreaterThan(0);
    expect(total).toBeGreaterThan(0);
    // daily/weekly counters track the same collection for resource quests
    expect(s.daily.resources).toBeGreaterThan(0);
    expect(s.weekly.resources).toBeGreaterThan(0);
    // dropped resources must belong to zone 0's pool
    const pool = ZONE_RESOURCES[0];
    for (const k of Object.keys(s.resources || {})) {
      expect(pool).toContain(k);
    }
  });

  it("пояс зелий держит каждый источник, не только дроп с врага", () => {
    // Без этого крафт и награды обходили POTION_CAP: замер — 1 350 зелий на
    // 29-е сутки при поясе в 40, то есть цена боя в кольце фермы бесплатна.
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = { ...s, hero: { ...s.hero, potions: POTION_CAP }, resources: { ...s.resources, herb: 500, wood: 500 } };
    s = reducer(s, { type: "CRAFT", id: "c_potion5" });
    expect(s.hero.potions).toBe(POTION_CAP);
    // ресурсы списались: зелья просто некуда положить, а не «крафт запрещён»
    expect(s.resources.herb).toBeLessThan(500);
  });
});

describe("shop boosts", () => {
  it("adds a gold boost buff on purchase", () => {
    const state = newGame();
    state.hero.gems = 500;
    const result = reducer(state, { type: "BUY_SHOP", id: "boost_gold" });
    const buff = result.buffs.find(b => b.id === "boost_gold");
    expect(buff).toBeDefined();
    expect(buff!.goldMult).toBe(2);
    expect(buff!.t).toBe(300);
  });

  it("buying the same boost replaces rather than stacks", () => {
    const state = newGame();
    state.hero.gems = 500;
    const once = reducer(state, { type: "BUY_SHOP", id: "boost_xp" });
    const twice = reducer(once, { type: "BUY_SHOP", id: "boost_xp" });
    expect(twice.buffs.filter(b => b.id === "boost_xp").length).toBe(1);
  });
});

describe("meta altar & resource quests", () => {
  it("savant meta upgrade raises xp% stats", () => {
    let s = newGame();
    s.hero.gems = 1000;
    s.shards = 1000;
    s = reducer(s, { type: "BUY_META", id: "savant" });
        expect(getStats(s).xpPct).toBe(2);
  });

  it("claims the daily resource quest when threshold met", () => {
    const state = { ...newGame(), daily: { ...newGame().daily, resources: 25 } };
    const result = reducer(state, { type: "CLAIM_DAILY", id: "d4" });
    expect(result.daily.claimed).toContain("d4");
  });

  it("refuses the daily resource quest below threshold", () => {
    const state = { ...newGame(), daily: { ...newGame().daily, resources: 10 } };
    const result = reducer(state, { type: "CLAIM_DAILY", id: "d4" });
    expect(result.daily.claimed).not.toContain("d4");
  });
});

describe("seasonal events", () => {
  it("has at least one active event at the current time", () => {
    const ev = activeSeasonalEvent();
    expect(ev).not.toBeNull();
    expect(SEASONAL_EVENTS.length).toBeGreaterThan(0);
  });

  it("gains event points from kills during the active event", () => {
    const ev = activeSeasonalEvent()!;
    // set the player's seasonal id to the active event, then farm kills
    const state = { ...newGame(), seasonal: { id: ev.id, points: 0, claimed: [] } };
    let s = reducer(state, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    const before = s.totals.kills;
    for (let i = 0; i < 2000; i++) {
      s = reducer(s, { type: "TICK", dt: 0.1 } as any);
    }
    expect(s.totals.kills).toBeGreaterThan(before);
    if (ev.metric === "kills") {
      expect(s.seasonal.points).toBeGreaterThan(0);
    }
    // seasonal points must belong to the active event
    expect(s.seasonal.id).toBe(ev.id);
  });

  it("claims a tier reward when points are sufficient", () => {
    const ev = activeSeasonalEvent()!;
    const tier = ev.tiers[0];
    const state = { ...newGame(), seasonal: { id: ev.id, points: tier.pts + 1, claimed: [] } };
    const goldBefore = state.hero.gold;
    const result = reducer(state, { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).toContain(0);
    expect(result.hero.gold).toBe(goldBefore + (tier.reward.gold ?? 0));
  });

  it("refuses a tier claim when points are insufficient", () => {
    const ev = activeSeasonalEvent()!;
    const tier = ev.tiers[0];
    const state = { ...newGame(), seasonal: { id: ev.id, points: tier.pts - 1, claimed: [] } };
    const result = reducer(state, { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).not.toContain(0);
  });

  it("does not claim a tier when the event id does not match the active one", () => {
    const state = { ...newGame(), seasonal: { id: "some_old_event", points: 99999, claimed: [] } };
    const result = reducer(state, { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).toEqual([]);
  });

  it("does not claim the same tier twice", () => {
    const ev = activeSeasonalEvent()!;
    const tier = ev.tiers[0];
    const state = { ...newGame(), seasonal: { id: ev.id, points: tier.pts + 5, claimed: [0] } };
    const goldBefore = state.hero.gold;
    const result = reducer(state, { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).toEqual([0]);
    expect(result.hero.gold).toBe(goldBefore);
  });
});

describe("auto-cast & quests", () => {
  it("auto-cast in battle increments the casts metric (casts quests stay completable)", () => {
    // Manual cast buttons were removed; skills now fire automatically in farmTick.
    // The `casts` metric (campaign q3/q8, weekly w3) must still advance via auto-cast.
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    const castsBefore = s.totals.casts;
    // run many ticks while an enemy is up so auto-cast fires repeatedly
    for (let i = 0; i < 20000; i++) {
      s = reducer(s, { type: "TICK", dt: 0.1 } as any);
      if (s.totals.casts > castsBefore + 5) break;
    }
    expect(s.totals.casts).toBeGreaterThan(castsBefore + 5);
  });

  it("auto-cast in run increments the casts metric", () => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = reducer(s, { type: "START_RUN", depth: 1 } as any);
    // dismiss the daily activity modal that otherwise pauses the run
    s = reducer(s, { type: "TICK", dt: 0.5 } as any);
    if (s.modal?.t === "activity") s = reducer(s, { type: "CLAIM_ACTIVITY" });
    // make the cast fire on the next tick and keep the enemy alive long enough
    s = { ...s, run: { ...s.run, skillT: 0, enemy: { ...s.run.enemy, hp: 999999, maxHp: 999999 } } } as any;
    const castsBefore = s.totals.casts;
    for (let i = 0; i < 40; i++) {
      s = reducer(s, { type: "TICK", dt: 0.5 } as any);
      if (s.totals.casts > castsBefore) break;
    }
    expect(s.totals.casts).toBeGreaterThan(castsBefore);
  });
});


describe("item power comparison", () => {
  const baseItem = (stats: Partial<Record<string, number>>, base: "weapon" | "ring" = "weapon") => ({
    uid: 1, base, name: "тест", rarity: 2 as any, ilvl: 10, stats: stats as any, sell: 10,
  });

  it("itemPower weights stats (dmgPct counts more than armor)", () => {
    const a = baseItem({ dmgPct: 10 });
    const b = baseItem({ armor: 10 });
    expect(itemPower(a)).toBeGreaterThan(itemPower(b));
  });

  it("empty stats give zero power", () => {
    expect(itemPower(baseItem({}))).toBe(0);
  });

  it("slot sharpen scales item power up", () => {
    const it = baseItem({ dmg: 10 });
    expect(itemPower(it, 0)).toBeLessThan(itemPower(it, 5));
  });

  it("equipDelta is positive when loot beats worn", () => {
    const s = newGame();
    s.equip.weapon = baseItem({ dmgPct: 10 }, "weapon") as any;
    const better = baseItem({ dmgPct: 25 }, "weapon") as any;
    const worse = baseItem({ dmgPct: 2 }, "weapon") as any;
    expect(equipDelta(s, better)).toBeGreaterThan(0);
    expect(equipDelta(s, worse)).toBeLessThan(0);
  });

  it("equipDelta is null when slot is empty", () => {
    const s = newGame();
    const it = baseItem({ dmgPct: 25 }, "weapon") as any;
    expect(equipDelta(s, it)).toBeNull();
  });

  it("rings compare against the weaker worn ring", () => {
    const s = newGame();
    s.equip.ring1 = baseItem({ dmgPct: 10 }, "ring") as any;
    s.equip.ring2 = baseItem({ dmgPct: 30 }, "ring") as any;
    const newRing = baseItem({ dmgPct: 20 }, "ring") as any;
    // Новое кольцо заменит слабое кольцо, поэтому 20 лучше, чем 10.
    expect(equipDelta(s, newRing)).toBeGreaterThan(0);
    const weakerRing = baseItem({ dmgPct: 5 }, "ring") as any;
    expect(equipDelta(s, weakerRing)).toBeLessThan(0);
    const topRing = baseItem({ dmgPct: 40 }, "ring") as any;
    expect(equipDelta(s, topRing)).toBeGreaterThan(0);
  });
});

// Регресс на авто-каст внутри одного тика: runKill меняет волну, спавнит нового
// врага, открывает модалку дара или завершает забег — все это прямо во время
// цикла по SKILLS.
describe("runTick: один тик не должен докидывать скилы в уже изменённый бой", () => {
  const mageRun = (wave: number) => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 10; // у мага открыты fireball (1), frost (3), meteor (6)
    s.activity = { ...s.activity, lastClaimDate: todayStr() }; // тик не открывает модалку активности
    s.modal = null;
    s.run = { ...s.run, active: true, kind: "exp", depth: 1, wave, maxHp: 1e9, hp: 1e9, heroT: 0, enemyT: 0, dotT: 0, dotDps: 0, cds: {} };
    s.run.enemy = { ...spawnRunEnemy(wave, "exp", 1), hp: 1 };
    return s;
  };

  it("не падает, когда скил добивает последнюю волну", () => {
    const s = mageRun(RUN_WAVES);
    const next = reducer(s, { type: "TICK", dt: 0.1 } as any);
    expect(next.run.active).toBe(false);
    expect(next.totals.casts).toBe(s.totals.casts + 1);
  });

  it("не сливает остаток скилов в следующую волну", () => {
    const next = reducer(mageRun(1), { type: "TICK", dt: 0.1 } as any);
    expect(next.run.wave).toBe(2);
    expect(next.run.enemy?.hp).toBe(next.run.enemy?.maxHp);
    expect(next.totals.casts).toBe(1);
  });

  it("ставит каст на паузу, пока открыт выбор дара с босса", () => {
    const next = reducer(mageRun(5), { type: "TICK", dt: 0.1 } as any);
    expect(next.modal?.t).toBe("runpick");
    expect(next.run.wave).toBe(6);
    expect(next.run.enemy?.hp).toBe(next.run.enemy?.maxHp);
    expect(next.totals.casts).toBe(1);
  });

  it("снимает яд вместе с целью", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 10;
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    s.run = { ...s.run, active: true, kind: "exp", depth: 1, wave: 1, maxHp: 1e9, hp: 1e9, heroT: 0, enemyT: 0, dotT: 5, dotDps: 1e6, cds: {} };
    s.run.enemy = { ...spawnRunEnemy(1, "exp", 1), hp: 10 };
    const next = reducer(s, { type: "TICK", dt: 0.1 } as any);
    expect(next.run.dotT).toBe(0);
    expect(next.run.enemy?.hp).toBe(next.run.enemy?.maxHp);
  });
});

describe("престиж: гейт достижим, ветки покупаются", () => {
  const endgame = () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.zones = ZONES.length; // все зоны открыты — это и есть гейт престижа
    return s;
  };

  it("открывается на последней зоне, а не на несуществующей 15-й", () => {
    expect(PRESTIGE_CONFIG.minZone).toBeLessThan(ZONES.length);
    expect(prestigeInfo(newGame()).ready).toBe(false);
    expect(prestigeInfo(endgame()).ready).toBe(true);
  });

  it("сброс — не чаще одного раза в сутки", () => {
    const once = reducer(endgame(), { type: "PRESTIGE_DO" });
    expect(once.daily.prestigeDate).toBe(todayStr());
    // Тот же день, та же вершина: второй сброс не проходит, награда не печатается.
    const backOnTop = { ...once, zones: ZONES.length };
    expect(prestigeInfo(backOnTop).usedToday).toBe(true);
    expect(prestigeInfo(backOnTop).ready).toBe(false);
    expect(reducer(backOnTop, { type: "PRESTIGE_DO" }).prestige.count).toBe(1);
    // На следующий день (daily переехал) сброс снова доступен.
    const tomorrow = reducer({ ...backOnTop, daily: { ...backOnTop.daily, date: "2000-01-01", prestigeDate: "2000-01-01" } }, { type: "TICK", dt: 0.5 });
    expect(prestigeInfo(tomorrow).ready).toBe(true);
    expect(reducer(tomorrow, { type: "PRESTIGE_DO" }).prestige.count).toBe(2);
  });

  it("сброс даёт эссенцию и требует снова добить босса перед следующим", () => {
    const next = reducer(endgame(), { type: "PRESTIGE_DO" });
    expect(next.prestige.count).toBe(1);
    expect(next.prestige.essence).toBe(prestigeInfo(endgame()).essenceGain);
    expect(next.prestige.essence).toBeGreaterThan(0);
    expect(next.bossDone).toHaveLength(ZONES.length);
    expect(next.zones).toBe(PRESTIGE_CONFIG.zonesAfterReset);
    expect(next.expeditionDepth).toBe(1);
    expect(next.portalDepth).toBe(1);
    expect(next.zoneClears).toEqual({});
    expect(prestigeInfo(next).ready).toBe(false);
  });

  it("эссенция платится за этапы Экспедиции и глубины Портала, а не только за зоны", () => {
    const flat = prestigeInfo(endgame()).essenceGain;
    const deep = {
      ...endgame(),
      expeditionDepth: 5, portalDepth: 4, zoneClears: { 0: 3, 1: 3 },
    };
    expect(prestigeInfo(deep).essenceGain).toBeGreaterThan(flat);
  });

  it("базовый бонус за сброс действительно попадает в статы", () => {
    const s = newGame();
    const once = { ...s, prestige: { ...s.prestige, count: 1 } };
    expect(getStats(once).dmgPct - getStats(s).dmgPct).toBe(PRESTIGE_CONFIG.baseBonusPct);
    expect(getStats(once).maxHp).toBeGreaterThan(getStats(s).maxHp);
  });

  it("дерево бонусов keyed по id и упирается в maxLevel", () => {
    let s = reducer(endgame(), { type: "PRESTIGE_DO" });
    s.prestige = { ...s.prestige, essence: 1e6 };
    expect(reducer(s, { type: "PRESTIGE_BUY_BONUS", stat: "0" }).prestige.bonuses["0"]).toBeUndefined();
    const max = PRESTIGE_BONUSES.find(b => b.id === "dmgPct")!.maxLevel;
    for (let i = 0; i < max + 5; i++) s = reducer(s, { type: "PRESTIGE_BUY_BONUS", stat: "dmgPct" });
    expect(s.prestige.bonuses.dmgPct).toBe(max);
  });

  it("таланты тратят очки талантов, а не эссенцию", () => {
    let s = reducer(endgame(), { type: "PRESTIGE_DO" }); // 1 престиж = 3 очка
    s.prestige = { ...s.prestige, essence: 0 };
    for (let i = 0; i < 4; i++) s = reducer(s, { type: "PRESTIGE_BUY_TALENT", talentId: "essence_boost" });
    expect(s.prestige.talents.essence_boost).toBe(2); // 1 + 2 очка, на третий ранг не хватает
  });

  it("сброс сохраняет класс, имя и кристаллы", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "Лучник" });
    s = { ...s, zones: ZONES.length, hero: { ...s.hero, gems: 340 } };
    const next = reducer(s, { type: "PRESTIGE_DO" });
    expect(next.hero.classId).toBe("archer");
    expect(next.hero.name).toBe("Лучник");
    expect(next.hero.gems).toBe(340);
    expect(getStats(next).as).toBeGreaterThan(getStats({ ...next, hero: { ...next.hero, classId: "mage" } }).as);
  });

  it("сброс не оставляет ферму без врага", () => {
    // PRESTIGE_DO отдаёт бой из newGame(): врага там нет, а farmTick при пустом
    // враге выходил раньше спавна — игра замирала навсегда (ни смертей, ни золота).
    let s = reducer(endgame(), { type: "PRESTIGE_DO" });
    expect(s.battle.enemy).toBeNull();
    for (let i = 0; i < 40; i++) s = reducer(s, { type: "TICK", dt: 0.5 });
    expect(s.battle.enemy).not.toBeNull();
    expect(s.totals.kills).toBeGreaterThan(0);
  });

  it("сейв с побитым врагом оживает на первом тике", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    // migrateState снимает врага без валидных хитов — бой обязан начаться заново
    s.battle.enemy = { hp: 0, maxHp: 0 } as typeof s.battle.enemy;
    s = migrateState(s);
    expect(s.battle.enemy).toBeNull();
    s = reducer(s, { type: "TICK", dt: 0.5 });
    expect(s.battle.enemy).not.toBeNull();
  });

  it("сброс забирает пассивки, возвращает половину очков и не трогает Алтарь", () => {
    const base = endgame();
    let s: GameState = { ...base, hero: { ...base.hero, level: 12, skillPoints: 4 }, meta: { ...base.meta, temper: 3 } };
    for (let i = 0; i < 2; i++) s = reducer(s, { type: "LEVEL_PASSIVE", id: "arcane_power" });
    expect(s.passives.arcane_power).toBe(2);
    expect(getStats(s).dmgPct).toBeGreaterThan(getStats(endgame()).dmgPct);
    s = reducer(s, { type: "ATLAS_UP", id: "d1" });
    expect(s.atlas.d1).toBe(1);
    const next = reducer(s, { type: "PRESTIGE_DO" });
    expect(next.passives).toEqual({});
    // Ранги обязаны сгореть вместе со сбросом: они куплены за очки, которые
    // остаются (уровень героя вечен), иначе наследие первого цикла висит бесплатно.
    expect(next.atlas).toEqual({});
    // Несписанные 2 очка + полный возврат вложенных (2). Половина была бы верной
    // ценой при редком сбросе, но при суточном дерево вычиталось до нуля за неделю.
    expect(next.hero.skillPoints).toBe(4);
    // Ранги Алтаря — вечная прогрессия, и счётчик престижа больше не должен
    // притворяться ключом в той же записи.
    expect(next.meta.temper).toBe(3);
    expect(next.meta.prestigeCount).toBeUndefined();
  });
});

describe("призыв босса и звёзды питомца", () => {
  it("SUMMON_BOSS доводит волну до кратной 10 и возвращает главаря", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.battle.bossLocked = true;
    s.battle.wave = 17;
    const st = reducer(s, { type: "SUMMON_BOSS" });
    expect(st.battle.bossLocked).toBe(false);
    expect(st.battle.wave).toBe(20);
    expect(st.battle.enemy?.boss).toBe(true);
  });

  it("без «отбитого» босса призыв — пустое действие", () => {
    const s = newGame();
    expect(reducer(s, { type: "SUMMON_BOSS" })).toBe(s);
  });

  it("звезда питомца покупается за эссенцию и кровь, capped по PET_STAR_CAP", () => {
    let s = newGame();
    s.pet = { ...s.pet, unlocked: true, equipped: "imp", owned: ["imp"], pets: { imp: { level: 1, xp: 0, stars: 0 } } };
    s.prestige = { ...s.prestige, essence: 1e6 };
    s.blood = 1e6;
    const one = reducer(s, { type: "PET_STAR_UP", petId: "imp" });
    expect(one.pet.pets.imp.stars).toBe(1);
    expect(one.prestige.essence).toBeLessThan(1e6);
    expect(one.blood).toBeLessThan(1e6);
    expect(getStats(one).dmgPct).toBeGreaterThan(getStats(s).dmgPct);
    for (let i = 0; i < 10; i++) s = reducer(s, { type: "PET_STAR_UP", petId: "imp" });
    expect(s.pet.pets.imp.stars).toBe(PET_STAR_CAP);
  });

  it("звезду не купить без крови", () => {
    let s = newGame();
    s.pet = { ...s.pet, unlocked: true, equipped: "imp", owned: ["imp"], pets: { imp: { level: 1, xp: 0, stars: 0 } } };
    s.prestige = { ...s.prestige, essence: 1e6 };
    s.blood = 0;
    expect(reducer(s, { type: "PET_STAR_UP", petId: "imp" }).pet.pets.imp.stars).toBe(0);
  });
});

describe("ручной каст: гладиаторские кнопки реально работают", () => {
  it("CAST тратит готовый скил, второй подряд упирается в КД", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 10;
    s.battle.enemy = { ...spawnEnemy(0, 1), hp: 1e9 };
    const hp0 = s.battle.enemy.hp;
    const next = reducer(s, { type: "CAST", id: "fireball" });
    expect(next.battle.cds.fireball).toBeGreaterThan(0);
    expect(next.battle.enemy!.hp).toBeLessThan(hp0);
    expect(next.totals.casts).toBe(1);
    expect(reducer(next, { type: "CAST", id: "fireball" })).toBe(next);
  });

  it("RUN_CAST бьёт по готовности и молчит, пока открыт выбор дара", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 10;
    s.run = { ...s.run, active: true, kind: "exp", depth: 1, wave: 1, maxHp: 1e6, hp: 1e6, heroT: 0, enemyT: 0, dotT: 0, dotDps: 0, cds: {} };
    // Врага делаю неприступным: иначе удар его добивает, волна уходит вперёд,
    // и сравнение hp ниже hp0 проверяло бы уже следующий спаун.
    s.run.enemy = { ...spawnRunEnemy(1, "exp", 1), hp: 1e6, maxHp: 1e6 };
    const hp0 = s.run.enemy.hp;
    const cast = reducer(s, { type: "RUN_CAST", id: "fireball" });
    expect(cast.run.cds.fireball).toBeGreaterThan(0);
    expect(cast.run.enemy!.hp).toBeLessThan(hp0);
    const withModal = { ...cast, modal: { t: "runpick", options: [] } as any };
    const paused = reducer(withModal, { type: "RUN_CAST", id: "frost" });
    expect(paused).toBe(withModal);
    expect(paused.run.cds.frost ?? 0).toBe(0);
  });
});

describe("инвайт: награду назначает сервер, клиент лишь ограничен потолком", () => {
  const gemsOf = (st: ReturnType<typeof newGame>) => st.hero.gems;

  it("щедрый payload обрезается до INVITE_REWARD_GEMS", () => {
    const s = newGame();
    const before = gemsOf(s);
    const st = reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "1", gems: 1e9 });
    expect(gemsOf(st) - before).toBe(INVITE_REWARD_GEMS);
    expect(st.social.referred).toEqual(["1"]);
  });

  it("мусор в payload не печатает кристаллы", () => {
    const s = newGame();
    const before = gemsOf(s);
    expect(gemsOf(reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "1", gems: -50 }))).toBe(before);
    expect(gemsOf(reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "2", gems: NaN }))).toBe(before);
  });

  it("повторный инвайт того же ID не удваивает награду", () => {
    let s = newGame();
    s = reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "77", gems: INVITE_REWARD_GEMS });
    const after = gemsOf(s);
    expect(reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "77", gems: INVITE_REWARD_GEMS })).toBe(s);
    expect(gemsOf(reducer(s, { type: "SOCIAL_INVITE_FRIEND", friendId: "77", gems: INVITE_REWARD_GEMS }))).toBe(after);
  });
});

describe("боевой пропуск: опыт капает, сезон заканчивается", () => {
  const mageRun = (wave: number) => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 10;
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    s.run = { ...s.run, active: true, kind: "exp", depth: 1, wave, maxHp: 1e9, hp: 1e9, heroT: 0, enemyT: 0, dotT: 0, dotDps: 0, cds: {} };
    s.run.enemy = { ...spawnRunEnemy(wave, "exp", 1), hp: 1 };
    return s;
  };

  it("убийство в забеге даёт опыт пропуска", () => {
    const next = reducer(mageRun(1), { type: "TICK", dt: 0.1 } as any);
    expect(next.battlePass.xp).toBe(BP_XP_PER_KILL);
    expect(next.battlePass.level).toBe(1);
  });

  it("главарь даёт больше, чем рядовой монстр", () => {
    const next = reducer(mageRun(5), { type: "TICK", dt: 0.1 } as any);
    expect(next.battlePass.xp).toBe(BP_XP_PER_BOSS);
  });

  it("опыт переводит уровень и не переполняет его", () => {
    let s = mageRun(1);
    s.battlePass = { ...s.battlePass, xp: battlePassXpNeed(1) - BP_XP_PER_KILL };
    s = reducer(s, { type: "TICK", dt: 0.1 } as any);
    expect(s.battlePass.level).toBe(2);
    expect(s.battlePass.xp).toBe(0);
  });

  it("на потолке уровня опыт обнуляется, а не копится", () => {
    let s = mageRun(1);
    s.battlePass = { ...s.battlePass, level: BATTLE_PASS_CONFIG.maxLevel, xp: 999 };
    s = reducer(s, { type: "TICK", dt: 0.1 } as any);
    expect(s.battlePass.level).toBe(BATTLE_PASS_CONFIG.maxLevel);
    expect(s.battlePass.xp).toBe(0);
  });

  it("просроченный сезон сбрасывается, свежий — нет", () => {
    let s = newGame();
    s.battlePass = { ...s.battlePass, season: 3, level: 12, xp: 400, premium: true, claimedFree: [1], claimedPremium: [1], seasonEnd: Date.now() - 1000 };
    rollBattlePassSeason(s);
    expect(s.battlePass.season).toBe(4);
    expect(s.battlePass.level).toBe(1);
    expect(s.battlePass.premium).toBe(false);
    expect(s.battlePass.claimedFree).toEqual([]);

    const fresh = newGame();
    fresh.battlePass = { ...fresh.battlePass, seasonEnd: Date.now() + 86400000 };
    const before = fresh.battlePass;
    rollBattlePassSeason(fresh);
    expect(fresh.battlePass).toBe(before);
  });
});

describe("загрузка сейва: миграция применяется, мусор не доживает до боя", () => {
  const withStorage = (payload: string, fn: () => void) => {
    const g = globalThis as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = { getItem: () => payload, setItem: () => {}, removeItem: () => {} };
    try {
      fn();
    } finally {
      if (prev === undefined) delete g.localStorage;
      else g.localStorage = prev;
    }
  };

  it("сейв без новых систем получает их схему и рабочий сезон", () => {
    const legacy = { ...newGame() } as unknown as Record<string, unknown>;
    delete legacy.battlePass;
    delete legacy.tournament;
    delete legacy.social;
    delete legacy.afkRewards;
    withStorage(JSON.stringify(legacy), () => {
      const s = loadGame();
      expect(s.battlePass.level).toBe(1);
      // сезон обязан завестись именно при загрузке: без этого пропуска нет
      expect(s.battlePass.seasonEnd).toBeGreaterThan(Date.now());
      expect(s.tournament.seasonEndsAt).toBeGreaterThan(Date.now());
      expect(s.social).toEqual({ referred: [] });
      expect((s as unknown as { afkRewards?: unknown }).afkRewards).toBeUndefined();
    });
  });

  it("NaN, null и отрицательные числа правятся, а не уходят в интерфейс", () => {
    const broken = newGame();
    broken.hero.gold = NaN;
    broken.hero.gems = -50;
    broken.hero.level = null as unknown as number;
    broken.shards = Number.NaN;
    broken.zones = 999;
    broken.battle.wave = null as unknown as number;
    broken.battle.enemy = { ...spawnEnemy(0, 1), hp: NaN, maxHp: NaN };
    withStorage(JSON.stringify(broken), () => {
      const s = loadGame();
      expect(Number.isFinite(s.hero.gold)).toBe(true);
      expect(s.hero.gems).toBe(0);
      expect(s.hero.level).toBe(1);
      expect(Number.isFinite(s.shards)).toBe(true);
      expect(s.zones).toBe(ZONES.length);
      expect(s.battle.wave).toBeGreaterThanOrEqual(1);
      expect(s.battle.enemy).toBeNull();
    });
  });

  it("битый джейсон или чужой объект грузят новую игру", () => {
    withStorage("{не джейсон", () => expect(loadGame().v).toBe(1));
    withStorage("[]", () => expect(loadGame().battle).toBeTruthy());
    withStorage("{\"v\":1}", () => expect(loadGame().hero.level).toBe(1));
  });
});

describe("бестиарий: записи рождаются из реальных убийств", () => {
  // Ферма с подменой спауна: редьюсер сам решает, кого убить, а нам нужен
  // конкретный вид, чтобы проверить открытие, «изучено» и бонусы коллекции.
  const farmKeys = (keys: string[], perKey: number) => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "Тест" });
    s.hero.level = 30;
    s.modal = null;
    for (const key of keys) {
      const target = s.totals.kills + perKey;
      // Шаг 0.1, а не 1: за большой тик герой успевает убить и следующего, уже
      // не подменённого моба, и в бестиарий попадает чужой вид.
      for (let i = 0; i < 3000 && s.totals.kills < target; i++) {
        if (s.battle.enemy) s.battle.enemy = { ...s.battle.enemy, key, hp: 1, maxHp: 1 };
        s = reducer(s, { type: "TICK", dt: 0.1 } as any);
      }
    }
    return s;
  };

  it("убийство открывает вид и считает трупы", () => {
    const s = farmKeys(["slime"], 3);
    const entry = s.bestiary.entries.slime;
    // За тик герой успевает свалить больше одного врага, поэтому «ровно 3»
    // тут не проверить — важно, что счётчик идёт и вид открыт.
    expect(entry).toMatchObject({ discovered: true, claimed: false });
    expect(entry.kills).toBeGreaterThanOrEqual(3);
    expect(s.bestiary.collectionBonus).toEqual({});
  });

  it("пять уникальных видов дают бонус урона", () => {
    const s = farmKeys(["slime", "wolf", "bat", "rat", "skel"], 1);
    expect(Object.keys(s.bestiary.entries)).toHaveLength(5);
    expect(s.bestiary.collectionBonus.dmgPct).toBe(BESTIARY_BONUSES[0].bonus.dmgPct);
  });

  it("награда «изучено» требует BESTIARY_STUDY_KILLS и выдаётся один раз", () => {
    const withKills = (kills: number) => {
      const st = newGame();
      st.bestiary = {
        entries: { wolf: { key: "wolf", name: "Лютый волк", kills, firstSeen: Date.now(), discovered: true, claimed: false } },
        collectionBonus: {},
      };
      return st;
    };

    let s = withKills(BESTIARY_STUDY_KILLS - 1);
    expect(reducer(s, { type: "BESTIARY_CLAIM", mobKey: "wolf" })).toBe(s);

    s = withKills(BESTIARY_STUDY_KILLS);
    const goldBefore = s.hero.gold;
    const claimed = reducer(s, { type: "BESTIARY_CLAIM", mobKey: "wolf" });
    expect(claimed.hero.gold - goldBefore).toBe(BESTIARY_STUDY_GOLD);
    expect(claimed.totals.goldEarned - s.totals.goldEarned).toBe(BESTIARY_STUDY_GOLD);
    expect(claimed.bestiary.entries.wolf.claimed).toBe(true);
    expect(reducer(claimed, { type: "BESTIARY_CLAIM", mobKey: "wolf" })).toBe(claimed);
  });
});

describe("турнир: сезон считается по реальным дуэлям", () => {
  // До переделки турнир жил сам по себе: актив был false, бои не считались, а
  // валюта покупала кристаллы. Теперь источник очков один — окончание дуэли.
  const duelToEnd = () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "Тест" });
    s = reducer(s, { type: "DUEL_SEARCH" });
    s = reducer(s, { type: "DUEL_FOUND" });
    s = reducer(s, { type: "DUEL_CONFIRM" });
    if (s.duel.foe) s.duel.foe = { ...s.duel.foe, hp: 1 };
    s.duel.heroHp = 1e9;
    for (let i = 0; i < 40 && s.duel.state === "fight"; i++) s = reducer(s, { type: "TICK", dt: 0.1 } as any);
    return s;
  };

  it("законченная дуэль приносит очки сезона", () => {
    const s = duelToEnd();
    expect(s.duel.state).toBe("result");
    expect(s.tournament.duels).toBe(1);
    expect(s.tournament.wins).toBe(1);
    expect(s.tournament.points).toBe(TOURNAMENT_CONFIG.pointsPerWin);
  });

  it("сезон заводится при входе и обнуляется по сроку", () => {
    let s = newGame();
    rollTournamentSeason(s);
    expect(s.tournament.seasonEndsAt).toBeGreaterThan(Date.now());
    const before = s.tournament;
    rollTournamentSeason(s);
    expect(s.tournament).toBe(before);

    s.tournament = { ...s.tournament, season: 5, points: 40, duels: 15, wins: 12, claimed: [0, 1], seasonEndsAt: Date.now() - 1000 };
    rollTournamentSeason(s);
    expect(s.tournament.season).toBe(6);
    expect(s.tournament.points).toBe(0);
    expect(s.tournament.duels).toBe(0);
    expect(s.tournament.claimed).toEqual([]);
  });

  it("ступень требует очков, выдаётся один раз и не печёт кристаллы", () => {
    const tier = TOURNAMENT_TIERS[0];
    let s = newGame();
    expect(reducer(s, { type: "TOURNAMENT_CLAIM_TIER", index: 0 })).toBe(s);

    s = { ...s, tournament: { ...s.tournament, points: tier.points } };
    const before = { gold: s.hero.gold, gems: s.hero.gems, tokens: s.duel.tokens, earned: s.totals.goldEarned };
    const claimed = reducer(s, { type: "TOURNAMENT_CLAIM_TIER", index: 0 });
    expect(claimed.hero.gold - before.gold).toBe(tier.gold);
    expect(claimed.totals.goldEarned - before.earned).toBe(tier.gold);
    expect(claimed.hero.gems).toBe(before.gems);
    expect(claimed.duel.tokens).toBe(Math.min(DUEL_TOKENS_MAX, before.tokens + tier.tokens));
    expect(claimed.tournament.claimed).toEqual([0]);
    expect(reducer(claimed, { type: "TOURNAMENT_CLAIM_TIER", index: 0 })).toBe(claimed);
  });

  it("старый сейв теряет мёртвые поля турнира", () => {
    const raw = newGame();
    raw.tournament = {
      active: true, tickets: 10, wins: 4, losses: 2, fightsLeft: 5, bestWins: 4, currency: 900,
      endDate: 0, seasonEndsAt: 0, canClaimReward: true, lastSeasonRank: 3, leaderboard: [],
    } as unknown as typeof raw.tournament;
    // migrateState возвращает копию — проверять надо её, а не входной объект.
    expect(migrateState(raw).tournament).toEqual({ season: 1, seasonEndsAt: 0, points: 0, duels: 0, wins: 0, claimed: [] });

    // Уже переехавший на новую форму сейв сохраняет реальный прогресс.
    const kept = newGame();
    kept.tournament = { ...kept.tournament, season: 3, points: 12, duels: 5, wins: 4, claimed: [0] };
    expect(migrateState(kept).tournament).toEqual({ season: 3, seasonEndsAt: 0, points: 12, duels: 5, wins: 4, claimed: [0] });
  });
});

describe("Летопись: вечная линия прогрессии", () => {
  // Максимально «прокачанный по всем счётчикам» сейв: если запись ссылается на
  // несуществующую метрику (опечатка в имени), getMetric вернёт 0 и тест упадёт.
  const maxedCounters = (): GameState => {
    const s = newGame();
    s.totals = {
      ...s.totals, kills: 9, bosses: 9, crits: 9, items: 9, casts: 9, maxWave: 9,
      legendaries: 9, potions: 9, deaths: 9, goldEarned: 9, partyWins: 9, setPieces: 9, runWins: 9,
      blood: 9,
    };
    s.hero = { ...s.hero, level: MAX_HERO_LEVEL };
    s.zoneClears = { 0: 1 };
    s.slotLevel = { ...s.slotLevel, weapon: 1 };
    s.meta = { temper: 1 };
    s.expeditionDepth = 2;
    s.portalDepth = 2;
    s.atlas = { d2: 1 };
    s.prestige = { ...s.prestige, count: 1, essence: 9 };
    s.blood = 9;
    s.shards = 9;
    s.godstone = 9;
    s.bestiary = { ...s.bestiary, entries: { slime: { key: "slime", name: "Слизень", kills: 1, firstSeen: 0, claimed: false, discovered: true } } };
    s.runes = { ...s.runes, gear: { 1: { uid: 1, sockets: 1, runes: [{ runeId: RUNES[0].id, rank: 1 }] } } };
    return s;
  };

  it("каждая запись измеряется живой метрикой и привязана к существующей книге", () => {
    const s = maxedCounters();
    const books = new Set(JOURNAL_BOOKS.map(b => b.book));
    const ids = new Set<string>();
    for (const r of JOURNAL) {
      expect(ids.has(r.id), `двойной id ${r.id}`).toBe(false);
      ids.add(r.id);
      expect(books.has(r.book), `${r.id}: нет такой книги`).toBe(true);
      expect(r.target, `${r.id}: цель <= 0`).toBeGreaterThan(0);
      expect(getMetric(s, r.metric), `${r.id}: мёртвая метрика ${r.metric}`).toBeGreaterThan(0);
    }
    expect(JOURNAL.length).toBe(25);
  });

  it("кровь в Летописи — по добытому, а не по остатку в кошельке", () => {
    // Портал тратит кровь на каждом забеге; метрика по кошельку откатывалась
    // назад, и запись «Добудь 10 крови» не закрывалась даже за месяц (замер).
    const s = { ...maxedCounters(), blood: 0 };
    expect(getMetric(s, "blood")).toBe(9);
  });

  it("запись выдаётся один раз, только по выполненной метрике и навсегда меняет статы", () => {
    const def = JOURNAL.find(r => r.id === "j13")!;
    let s = newGame();
    expect(reducer(s, { type: "JOURNAL_CLAIM", id: def.id })).toBe(s);

    s = { ...s, totals: { ...s.totals, crits: def.target } };
    const before = getStats(s).crit;
    const done = reducer(s, { type: "JOURNAL_CLAIM", id: def.id });
    expect(done.journal.claimed).toEqual([def.id]);
    expect(getStats(done).crit).toBeGreaterThan(before);
    expect(reducer(done, { type: "JOURNAL_CLAIM", id: def.id })).toBe(done);
  });

  it("Летопись переживает престиж — в отличие от атласа и уровней слотов", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.zones = ZONES.length;
    s = reducer(s, { type: "JOURNAL_CLAIM", id: "j11" });
    s.totals = { ...s.totals, kills: 100 };
    s = reducer(s, { type: "JOURNAL_CLAIM", id: "j11" });
    expect(s.journal.claimed).toEqual(["j11"]);

    const after = reducer(s, { type: "PRESTIGE_DO" });
    expect(after.journal.claimed).toEqual(["j11"]);
    // Уровень героя вечный (иначе дневной опыт уходит на обратный подъём), а вот
    // вложения в атлас и зачистки — сгорают.
    expect(after.hero.level).toBe(s.hero.level);
    expect(after.hero.xp).toBe(0);
    expect(Object.keys(after.atlas)).toHaveLength(0);
    expect(after.zoneClears).toEqual({});
    // Счётчики Летописи вечные: иначе купленные моды обесценились бы при сбросе.
    expect(after.totals.kills).toBe(100);
    expect(getStats(after).dmgPct).toBeGreaterThan(getStats({ ...after, journal: { claimed: [] } }).dmgPct);
  });

  it("старый сейв получает пустую Летопись и счётчики зачисток", () => {
    const old = newGame();
    delete (old as unknown as Partial<GameState>).journal;
    delete (old as unknown as Partial<GameState>).zoneClears;
    const next = migrateState(old);
    expect(next.journal).toEqual({ claimed: [] });
    expect(next.zoneClears).toEqual({});
    expect(next.totals.runWins).toBe(0);
  });
});

describe("кампания: зона открывается зачистками, а не первым трупом босса", () => {
  // Убийство зонного босса с одного удара: хп 1, редьюсер сам досчитает смерть
  // и применит гейт открытия следующей зоны. Перед каждым тиком герой здоров и
  // бой не на паузе: главарь фермы снимает половину здоровья, и без этого он
  // уходит в респаун, волна откатывается — и ветка босса не срабатывает вовсе.
  const killBoss = (s: GameState): GameState => {
    const arm = (x: GameState): GameState => ({
      ...x,
      hero: { ...x.hero, hp: getStats(x).maxHp },
      battle: {
        ...x.battle,
        wave: 20,
        bossLocked: false,
        paused: false,
        respawnT: 0,
        enemy: { ...spawnEnemy(x.battle.zone, 20, false), boss: true, hp: 1 },
      },
    });
    const before = { zones: s.zones, clears: s.zoneClears[0] };
    let next: GameState = arm(s);
    for (let i = 0; i < 8 && next.zones === before.zones && next.zoneClears[0] === before.clears; i++) {
      next = reducer(arm(next), { type: "TICK", dt: 0.5 });
    }
    return next;
  };
  const hero = () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    return { ...s, hero: { ...s.hero, level: MAX_HERO_LEVEL } };
  };

  it("первая зачистка зоны не открывает следующую", () => {
    const s = killBoss(hero());
    expect(s.zoneClears[0]).toBe(1);
    expect(s.zones).toBe(1);
  });

  it("после ZONE_UNLOCK_CLEARS зачисток следующая зона открывается", () => {
    let s = hero();
    for (let i = 0; i < ZONE_UNLOCK_CLEARS; i++) {
      // Каждый зачётный проход — отдельный сутки: засчитанная сегодня зона
      // повторно очко зачистки не даёт.
      s = { ...s, zoneClears: { ...s.zoneClears, 0: i }, daily: { ...s.daily, date: `день-${i}`, clears: [] }, battle: { ...s.battle, wave: 1, bossLocked: false } };
      s = killBoss(s);
    }
    expect(s.zoneClears[0]).toBe(ZONE_UNLOCK_CLEARS);
    expect(s.zones).toBe(2);
  });

  it("зачётный проход зоны один на сутки", () => {
    let s = hero();
    s = killBoss(s);
    expect(s.zoneClears[0]).toBe(1);
    // Тот же день, тот же босс: вторая смерть уже не зачитывается.
    s = killBoss(s);
    expect(s.zoneClears[0]).toBe(1);
    expect(s.daily.clears).toEqual([0]);
    // На следующий день зачёт снова возможен.
    s = { ...s, daily: { ...s.daily, date: "завтра", clears: [] } };
    s = killBoss(s);
    expect(s.zoneClears[0]).toBe(2);
  });
});

describe("ферма за боссом: глубина меряется силой героя, а не числом хп", () => {
  const hero = { dps: 1000, hp: 5000 };

  it("тешка фермы бьётся за десятки секунд даже на 60-й волне", () => {
    let worst = 0;
    for (let w = 11; w <= 60; w++) {
      if (w % 10 === 0) continue; // главарь — отдельная проверка
      worst = Math.max(worst, spawnEnemy(8, w, false, hero).hp / hero.dps);
    }
    expect(worst).toBeLessThan(30);
  });

  it("урон фермы — доля здоровья за бой, и она растёт вдоль кольца", () => {
    const costOf = (w: number) => {
      const e = spawnEnemy(8, w, false, hero);
      return (e.dmg * e.as * (e.hp / hero.dps)) / hero.hp;
    };
    // Вход в кольцо дешевле регена: на 11-й волне автобой не умирает.
    expect(costOf(11)).toBeLessThan(0.1);
    expect(costOf(15)).toBeGreaterThan(costOf(11));
    // Верх кольца (19-я — последняя тешка перед главарём) — пятая часть пояса.
    // Больше не вытягивает: среднее по циклу из десяти убийств обязано влезать в
    // суточное снабжение (реген ~1 728 поясов + зелья ~950 при ~30 000 убийств),
    // иначе ферма уходит не в стену, а в цикл смерти (замер пояса до 0.30 +
    // главарь 0.55: 700-950 смертей в сутки на одном билде, 11 617 за месяц на
    // другом, и это при откате всего в три убийства после смерти).
    expect(costOf(19)).toBeGreaterThan(0.15);
    expect(costOf(19)).toBeLessThan(0.20);
    // Дальше кольца цены нет: на 511-й волне тот же потолок, а не лестница
    // (без него ферма уезжала за 13 000 волн и 500 смертей в сутки).
    expect(costOf(511)).toBeLessThan(0.20);
    // Волна главаря (кратно 10) — отдельная цена: ~40% здоровья за бой.
    expect(costOf(20)).toBeGreaterThan(0.4);
    expect(costOf(20)).toBeLessThan(0.45);
  });

  it("броня на кольце работает всё хуже: твари пробивают её с глубиной", () => {
    // Пояс цены боя задан ДО брони, и без пробития собранный сет съедал его
    // целиком: замер 5 сидами после потолка регена — 0 [0..1] смертей за месяц и
    // пояс зелий 40/40 на каждом сиде, то есть ферма снова была бесконечным
    // краном, а не бюджетом.
    expect(spawnEnemy(8, 5, false, hero).pierce ?? 0).toBe(0); // кампания: броня работает целиком
    const entry = spawnEnemy(8, 11, false, hero).pierce ?? 0;
    const top = spawnEnemy(8, 19, false, hero).pierce ?? 0;
    expect(entry).toBeGreaterThan(0);
    expect(top).toBeGreaterThan(entry);
    expect(spawnEnemy(8, 511, false, hero).pierce ?? 0).toBeLessThanOrEqual(0.45);
    // Потолок пробития оставляет от брони хоть что-то: миллион брони на твари
    // 49-го уровня — это −55%, а не неуязвимость.
    expect(mitigationVs(1e6, 49, 0.45)).toBeLessThan(0.56);
    expect(mitigationVs(1e6, 49, 0)).toBeGreaterThan(0.99);
    // В Портале пробитие слабее ферменного: его дно и без того стоит несколько
    // поясов, а Экспедиция остаётся краном ресурсов без проверки на выживаемость.
    expect(spawnRunEnemy(8, "portal", 20, hero).pierce ?? 0).toBeLessThanOrEqual(0.3);
    expect(spawnRunEnemy(8, "portal", 20, hero).pierce ?? 0).toBeGreaterThan(0);
    expect(spawnRunEnemy(8, "exp", 5, hero).pierce ?? 0).toBe(0);
  });

  it("пояс Бездны считается по снабжению, а не по толщине моба", () => {
    const costOf = (w: number) => {
      const e = spawnEnemy(4, w, false, hero);
      return (e.dmg * e.as * (e.hp / hero.dps)) / hero.hp;
    };
    // Кольцо Бездны втрое длиннее (до 40-й волны), поэтому и дорожает втрое
    // медленнее: верх стоит сопоставимо с верхом кампании, а не втрое дороже.
    expect(costOf(FARM_LOOP_START)).toBeLessThan(0.08);
    expect(costOf(19)).toBeLessThan(0.16);
    expect(costOf(FARM_LOOP_END_ABYSS - 1)).toBeGreaterThan(costOf(19));
    // Бюджет суток замерен в симуляторе: ~30 000 убийств ≈ 2 100 зелий по 45% хп
    // плюс реген ~1 728 поясов, то есть ~0.09 своего здоровья за бой после брони.
    // Верх пояса (20% до брони) намеренно чуть дороже середины кольца — там и
    // проходит граница. Прежний пояс до 100% давал не границу, а сломанный фарм:
    // 2 800 смертей за сутки, и это ещё втрое дешевле, чем выходило из-за
    // абсолютной кривой хп.
    expect(costOf(FARM_LOOP_END_ABYSS - 1)).toBeLessThan(0.21);
    expect(costOf(511)).toBeLessThan(0.21);
    // Толщина моба не уезжает вперёд ttk: иначе цена боя перестаёт быть той, что
    // заявлена поясом (замер: 6 781 хп на 30-й волне при бою в 4 с).
    expect(spawnEnemy(4, 29, false, hero).hp / hero.dps).toBeLessThan(4.5);
  });

  it("ферма — кольцо: после верхнего края счётчик волн возвращается на 11-ю", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = { ...s, hero: { ...s.hero, level: MAX_HERO_LEVEL }, zones: ZONES.length };
    for (let i = 0; i < 60 && s.battle.wave !== FARM_LOOP_START; i++) {
      const wave = s.battle.wave >= FARM_LOOP_END ? FARM_LOOP_END : s.battle.wave + 1;
      s = {
        ...s,
        hero: { ...s.hero, hp: getStats(s).maxHp },
        battle: { ...s.battle, wave, paused: false, respawnT: 0, enemy: { ...spawnEnemy(s.battle.zone, wave, false), hp: 1 } },
      };
      s = reducer(s, { type: "TICK", dt: 0.5 });
    }
    expect(s.battle.wave).toBe(FARM_LOOP_START);
    expect(s.totals.maxWave).toBeLessThan(200);
  });

  it("до десятой волны (кампания) сила героя не меняет мобов", () => {
    const weak = spawnEnemy(8, 5, false, { dps: 1, hp: 1 });
    const strong = spawnEnemy(8, 5, false, { dps: 1e6, hp: 1e6 });
    expect(weak.hp).toBe(strong.hp);
    expect(weak.dmg).toBe(strong.dmg);
  });
});

describe("забеги: глубина продаёт время и цену боя, а не толщину моба", () => {
  const hero = { dps: 1000, hp: 5000 };
  // 8-я волна — не главарь (RUN_BOSS_EVERY = 5), чтобы сравнивать тешку с тешкой.
  const costOf = (depth: number) => {
    const e = spawnRunEnemy(8, "portal", depth, hero);
    return (e.dmg * e.as * (e.hp / hero.dps)) / hero.hp;
  };

  it("глубина Портала остаётся проходимой: бой мерится секундами, а не степенями", () => {
    const shallow = spawnRunEnemy(8, "portal", 1, hero);
    const deep = spawnRunEnemy(8, "portal", 20, hero);
    // Абсолютная кривая (1.75^depth) на 20-й глубине давала мобу 50М хп.
    expect(deep.hp / shallow.hp).toBeLessThan(10);
    expect(deep.hp / hero.dps).toBeLessThan(60);
  });

  it("в забеге не больше RUN_POTION_CHARGES глотков", () => {
    // Полный пояс иначе отменяет цену лестницы: спуск лечится из фермы, а не из
    // билда (замер до лимита: Портал 20-й глубины — 426 забегов, 426 побед).
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = { ...s, hero: { ...s.hero, potions: POTION_CAP }, run: { ...s.run, active: true, hp: 1, maxHp: 1000 } };
    for (let i = 0; i < POTION_CAP; i++) {
      // Глоток восстанавливает 45% пояса, поэтому перед каждым глотком героя
      // «сбивают» вниз: иначе тест проверял бы условие hp < maxHp, а не заряды.
      s = reducer({ ...s, run: { ...s.run, hp: 1 } }, { type: "RUN_USE_POTION" } as any);
    }
    expect(s.run.potUses).toBe(RUN_POTION_CHARGES);
    expect(s.hero.potions).toBe(POTION_CAP - RUN_POTION_CHARGES);
  });

  it("цена забега растёт со ступенью и упирается в потолок", () => {
    expect(costOf(1)).toBeLessThan(0.12);
    expect(costOf(10)).toBeGreaterThan(costOf(1));
    // Дно лестницы обязано стоить запаса здоровья. Цена считается ДО брони: тварь
    // на 20-й глубине 60-го уровня, и mitigationAt оставляет от этих 58% примерно
    // пятую часть — ~11-12% пояса за бой. За 20 боёв это ~2.3 запаса против двух
    // (сам пояс + четыре лечения по 25% с боссов), то есть дно — монетка, а не
    // галочка (прежний наклон 0.015/ступень давал 33% запаса в остатке и 84 победы
    // из 84 забегов на дне).
    expect(costOf(20)).toBeGreaterThan(0.5);
    expect(costOf(20)).toBeLessThanOrEqual(0.6);
    expect(costOf(24)).toBeLessThanOrEqual(0.6); // потолок держит и хвост лестницы
    const exp = (tier: number) => {
      const e = spawnRunEnemy(8, "exp", tier, hero);
      return (e.dmg * e.as * (e.hp / hero.dps)) / hero.hp;
    };
    expect(exp(8)).toBeGreaterThan(exp(1));
    // Экспедиция остаётся краном ресурсов: её цена принципиально ниже портальной.
    expect(exp(8)).toBeLessThan(costOf(20) / 2);
  });
});

describe("опыт по разнице уровней: перерощенная зона не качает", () => {
  it("моб зоны держит уровень волны, а кольцо — потолок глубины", () => {
    expect(mobLevel(0, 1)).toBe(1);
    expect(mobLevel(0, 19)).toBe(19);
    expect(mobLevel(0, 900)).toBe(1 + FARM_LOOP_END - 1); // за верхним краем кольца уровня уже нет
    expect(mobLevel(8, 19)).toBeGreaterThanOrEqual(60); // последняя зона кормит до потолка
  });

  it("доля опыта: своя зона — целая, чужая — остаток не ниже пола", () => {
    expect(xpLevelCut(10, mobLevel(0, 10))).toBe(1);
    expect(xpLevelCut(60, mobLevel(8, 15))).toBe(1);
    const stale = xpLevelCut(30, mobLevel(0, 19));
    expect(stale).toBeLessThan(0.15);
    expect(stale).toBeGreaterThanOrEqual(XP_LEVEL_FLOOR);
  });

  it("убийство того же моба переросшей зоной даёт меньше опыта", () => {
    const gained = (lvl: number) => {
      let s = newGame();
      s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      s = { ...s, hero: { ...s.hero, level: lvl, xp: 0 }, zones: ZONES.length };
      s = reducer(s, { type: "SET_ZONE", zone: ZONES.length - 1 });
      s = {
        ...s,
        battle: { ...s.battle, wave: 3, paused: false, respawnT: 0, enemy: { ...spawnEnemy(ZONES.length - 1, 3), hp: 1 } },
      };
      const before = s.totals.kills;
      for (let i = 0; i < 6 && s.totals.kills === before; i++) s = reducer(s, { type: "TICK", dt: 0.5 });
      expect(s.totals.kills).toBe(before + 1);
      return s.hero.xp;
    };
    const fresh = gained(5); // ровесник волны — полный опыт
    const stale = gained(58); // та же волна, герой перерос её на 55 уровней
    expect(fresh).toBeGreaterThan(0);
    expect(stale).toBeGreaterThanOrEqual(1); // пол: убийство всё ещё что-то стоит
    expect(stale).toBeLessThan(fresh);
  });
});

describe("потолок уровня: опыт не уходит в космос", () => {
  const rand = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  // Один и тот же seed на оба прогона: бой детерминирован, разница — только в множителе опыта.
  const pathXpAfter = (clears: number) => {
    const real = Math.random;
    Math.random = rand(11);
    try {
      let s = newGame();
      s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
      s.hero = { ...s.hero, level: MAX_HERO_LEVEL };
      // Ферма — в последней зоне: там опыт с моба крупный, и округление мелких
      // порций не размывает разницу между прогонами (в первом же «Спрелом»
      // 0.15 от 3 xp превращается в 0 или 1 на глаз ролла).
      s = { ...s, zones: ZONES.length };
      s = reducer(s, { type: "SET_ZONE", zone: ZONES.length - 1 });
      s.zoneClears = Object.fromEntries(ZONES.map((_, i) => [i, clears]));
      for (let i = 0; i < 4000; i++) s = reducer(s, { type: "TICK", dt: 0.1 } as any);
      return { xp: s.pathXp, kills: s.totals.kills, lvl: s.hero.level, spare: s.hero.xp };
    } finally {
      Math.random = real;
    }
  };

  it("после 60-го уровня уровень стоит, а опыт конвертируется в Путь", () => {
    const fresh = pathXpAfter(0);
    expect(fresh.lvl).toBe(MAX_HERO_LEVEL);
    expect(fresh.kills).toBeGreaterThan(0);
    expect(fresh.xp).toBeGreaterThan(0);
    expect(fresh.spare).toBe(0);
  });

  it("полностью зачищенная зона перестаёт качать: опыт режется до ZONE_REPLAY_XP", () => {
    const fresh = pathXpAfter(0);
    const farmed = pathXpAfter(ZONE_FULL_CLEARS);
    expect(farmed.kills).toBe(fresh.kills);
    // Округление на мелких порциях опыта съедает часть множителя, поэтому граница
    // чуть шире самих 15%: важно, что зачищенная зона перестаёт быть источником прокачки.
    expect(farmed.xp).toBeGreaterThan(0);
    expect(farmed.xp).toBeLessThan(fresh.xp * (ZONE_REPLAY_XP + 0.1));
  });
});
