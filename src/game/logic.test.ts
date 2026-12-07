import { afterEach, describe, expect, it } from "vitest";
import { LOGIN_REWARDS, CRAFT_RECIPES, FEATURE_NAMES, ZONE_RESOURCES, ACTS, ACT_DONE_CLEARS, UNLOCK, FEATURE_LEVELS, UNLOCK_SCHEMA, PATH_XP_KEEP, ZONE_MOB_LEVEL, activeSeasonalEvent, SEASONAL_EVENTS, sharpenChance, skillCost, EXPEDITION_MAX_TIER, EXPEDITION_RUNE_RECIPES, RUNES, expeditionDef, expeditionHpMult, expeditionDmgMult, expeditionGoldMult, expeditionXpMult, expeditionShardMult, rollSockets, GEAR_SOCKET_SLOTS, PETS, petPowerMult, PET_LEVEL_CAP, PET_STAR_CAP, RARITY, affixCapAt, RUN_WAVES, RUN_POTION_CHARGES, ZONES, PRESTIGE_CONFIG, PRESTIGE_BONUSES, INVITE_REWARD_GEMS, BP_XP_PER_KILL, BP_XP_PER_BOSS, battlePassXpNeed, BATTLE_PASS_CONFIG, TOURNAMENT_CONFIG, TOURNAMENT_TIERS, DUEL_TOKENS_MAX, BESTIARY_BONUSES, BESTIARY_STUDY_KILLS, BESTIARY_STUDY_GOLD, EXP_DAILY_FULL, EXP_DAILY_SOFT, PARTY_TICKETS_DAILY, JOURNAL, JOURNAL_BOOKS, MAX_HERO_LEVEL, ZONE_FULL_CLEARS, ZONE_REPLAY_XP, ZONE_UNLOCK_CLEARS, RAID_ZONE_CLEARS, RAID_POINTS, RAID_HP_MULT, RAID_GOLD_CAP, ABYSS_ZONE, ABYSS_PASS_DAILY_CAP, abyssPassChance, raidMods, FARM_LOOP_START, FARM_LOOP_END, FARM_LOOP_END_ABYSS, POTION_CAP, XP_LEVEL_FLOOR, CLASSES, SLOT_UP_MAX, PORTAL_MAX_DEPTH, POISON_T, OFFLINE_SHARE, OFFLINE_MIN_SEC, OFFLINE_CAP_SEC, sharpenGoldCost, sharpenStones, SETS, ABYSS_SET, INV_CAP, PORTAL_SET_DROP_CHANCE, ABYSS_DEPTH_BASE, ABYSS_DEPTH_PER_PIECE, ABYSS_PRESSURE_CAP, ABYSS_PRESSURE_FLOOR, ABYSS_PRESSURE_SLOPE, ABYSS_PRESSURE_DEPTH_SLOPE, ABYSS_SUSTAIN_DEPTH_SLOPE, ABYSS_SUSTAIN_FLOOR, PORTAL_RETREAT_PAY, PORTAL_DEATH_PAY, PORTAL_PRESSURE_SHARDS, PORTAL_PRESSURE_SHARD_STEPS, PORTAL_BLOOD_STEP, PORTAL_RECORD_GEMS, PORTAL_FOCUS_PAY } from "./data";
import { newGame, reducer, emptyCampaign, getStats, migrateState, loadGame, saveGame, setSaveScope, getSaveKey, accrueOffline, mobLevel, xpLevelCut, actCleared, actClaimable, actLevelGain, campaignReach, clearedActs, currentAct, featureLockLabel, featureUnlocked, newFeatureUnlocks, itemPower, equipDelta, DEATH_WAVE_ROLLBACK, respawnTime, RESPAWN_PENALTY_CAP, spawnEnemy, spawnRunEnemy, runStats, genItem, genSetItem, genAbyssItem, portalIlvl, progressIlvl, todayStr, prestigeInfo, rollBattlePassSeason, rollTournamentSeason, getMetric, mitigationAt, mitigationVs, SATURATION, SLOTS, farmRates, offlineRates, raidBossKill, raidTier, abyssNeedsPass, abyssHeldDepth, abyssPressure, abyssSustain, portalPull, portalSustain, portalEntryCost, portalBloodChance, portalFocusDepth } from "./logic";
import type { BaseSlot, GameState } from "./types";

/**
 * Редьюсер теперь сам держит гейты систем, поэтому тестам механики не нужно
 * репетировать прогрессию: одной строкой открываем всё, что открываемось бы
 * актами и уровнями. Сами замки проверяет блок «редьюсер сам держит гейты
 * систем» ниже — он работает без этой подставки.
 * Уровень не трогаем: он является частью фикстур (капы скилов, резы опыта).
 */
const openAll = (s: GameState): GameState => ({
  ...s,
  campaign: emptyCampaign({ ...s.campaign, opened: Object.keys(FEATURE_NAMES) }),
});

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

    it("replaces the weaker ring even when it lies in the second slot", () => {
      const strong = { uid: 1, base: "ring" as const, name: "Сильное", rarity: 2 as const, ilvl: 2, stats: { dmg: 20 }, sell: 1 };
      const white = { uid: 2, base: "ring" as const, name: "Белое", rarity: 0 as const, ilvl: 1, stats: { dmg: 1 }, sell: 1 };
      const fresh = { uid: 3, base: "ring" as const, name: "Кандидат", rarity: 1 as const, ilvl: 1, stats: { dmg: 8 }, sell: 1 };
      const state = { ...newGame(), equip: { ...newGame().equip, ring1: strong, ring2: white }, inv: [fresh] };
      expect(equipDelta(state, fresh)).toBeGreaterThan(0);
      const result = reducer(state, { type: "EQUIP", uid: fresh.uid });
      expect(result.equip.ring1?.uid).toBe(strong.uid);
      expect(result.equip.ring2?.uid).toBe(fresh.uid);
      // вытесненное кольцо возвращается в рюкзак, а не исчезает
      expect(result.inv.map(i => i.uid)).toEqual([white.uid]);
    });

    it("does not allow starting an unlocked portal depth", () => {
      // Портал теперь гейтится походом, поэтому сейв «проходит» акт IV, а не только копит кровь.
      const state = { ...newGame(), blood: 1, portalDepth: 2, campaign: { ...newGame().campaign, claimed: [], reached: UNLOCK.portal } };
      const result = reducer(openAll(state), { type: "START_RUN", kind: "portal", depth: 99 });
      expect(result.run.depth).toBe(2);
    });

    it("refuses a portal run before the campaign opens the gate", () => {
      const state = { ...newGame(), blood: 3, portalDepth: 2 };
      const result = reducer(state, { type: "START_RUN", kind: "portal", depth: 1 });
      expect(result.run.active).toBe(false);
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
      const opened = reducer(openAll(newGame()), { type: "START_RUN", kind: "exp", depth: 1 });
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
    const crafted = reducer(openAll(rich), { type: "CRAFT", id: "c_potion" });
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
    const result = reducer(openAll(rich), { type: "CRAFT", id: "c_potion" });
    expect(result.hero.potions).toBe(potionsBefore + 1);
    expect(result.resources.herb).toBe(100 - 5);
  });

  it("refuses craft when resources are insufficient", () => {
    const state = { ...newGame(), resources: { herb: 2 } };
    const result = reducer(openAll(state), { type: "CRAFT", id: "c_potion" });
    expect(result.resources.herb).toBe(2);
    expect(result.hero.potions).toBe(state.hero.potions);
  });

  it("crafts a legendary item from the smithy", () => {
    const recipe = CRAFT_RECIPES.find(r => r.id === "c_legend")!;
    const state = {
      ...newGame(),
      resources: { gem: 50, darkmatter: 50, essence: 50 },
    };
    const result = reducer(openAll(state), { type: "CRAFT", id: "c_legend" });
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
    const result = reducer(openAll(state), { type: "CRAFT", id: "c_stone0" });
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
    const result = reducer(openAll(state), { type: "CRAFT", id: recipe.id });
    expect(result.runes.inventory.length).toBe(1);
    expect(result.runes.inventory[0].tier).toBe(3);
    expect(result.runes.inventory[0].count).toBe(1);
    // ресурсы этапа списаны
    expect(result.resources.herb).toBe(100 - 40);
    expect(result.resources.essence).toBe(100 - 15);
  });

  it("refuses to craft a rune without reagents", () => {
    const recipe = EXPEDITION_RUNE_RECIPES[0];
    const state = openAll({ ...newGame(), resources: {} });
    const result = reducer(state, { type: "CRAFT", id: recipe.id });
    expect(result.runes.inventory.length).toBe(0);
    expect(result).toBe(state); // отказ без изменений — редьюсер чистый
  });

  it("opens expedition stage I free, but demands a rune for stage II+", () => {
    const open = reducer(openAll(newGame()), { type: "START_RUN", kind: "exp", depth: 1 });
    expect(open.run.active).toBe(true);
    expect(open.run.depth).toBe(1);
    // этап II без руны — отказ с подсказкой
    const locked = reducer(openAll({ ...newGame(), expeditionDepth: 2 }), { type: "START_RUN", kind: "exp", depth: 2 });
    expect(locked.run.active).toBe(false);
    // этап II с руной тира 2 — вход, руна сгорает как ключ
    const withKey = reducer(openAll({
      ...newGame(),
      expeditionDepth: 2,
      runes: { gear: {}, inventory: [{ runeId: RUNES[0].id, count: 1, tier: 2 }] },
    }), { type: "START_RUN", kind: "exp", depth: 2 });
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
            const cap = affixCapAt(key as never, it.ilvl, it.rarity);
            if (!Number.isFinite(cap)) continue;
            expect(v ?? 0).toBeLessThanOrEqual(cap + 1e-6);
          }
        }
      }
    }
  });

  it("потолок процентной аффиксы растёт с редкостью", () => {
    // Иначе rarityMult работает только на флэте: синь, фиол и легенда на полном
    // ilvl упорались в одну цифру, и редкость в характеристиках не читалась.
    for (const key of ["dmgPct", "crit", "as", "critDmg"] as const) {
      const at = (r: number) => affixCapAt(key, 160, r as never);
      expect(at(2)).toBeGreaterThan(at(0));
      expect(at(3)).toBeGreaterThan(at(2));
      expect(at(4)).toBeGreaterThan(at(3));
      expect(at(5)).toBeGreaterThan(at(4));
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
    const cap = (key: string) => affixCapAt(key as never, junk.ilvl, junk.rarity as never);
    expect(inv.stats.as!).toBeLessThanOrEqual(cap("as"));
    expect(inv.stats.dmgPct!).toBeLessThanOrEqual(cap("dmgPct"));
    expect(worn.stats.crit!).toBeLessThanOrEqual(cap("crit"));
    expect(worn.stats.dmgPct!).toBeLessThanOrEqual(cap("dmgPct"));
    // Флэт не режется: он и есть шкала ilvl.
    expect(worn.stats.dmg).toBeGreaterThan(200);
    expect(getStats(out as never).dps).toBeLessThan(4000);
  });

  it("abyss items scale with wave (endgame cap without runaway inflation)", () => {
    // Слот фиксируем: без forceBase редкий бросок выбивал амулет против сапог,
    // и тест падал на разбросе слотов, а не на масштабе волны. Один бросок тоже
    // ничего не доказывает (разброс ±15%), поэтому сравниваем средние по выборке.
    const roll = (wave: number) => {
      let sum = 0;
      for (let i = 0; i < 200; i++) {
        sum += itemPower({ ...genAbyssItem(50, 2, "mage", wave, "weapon"), rarity: 5 } as any);
      }
      return sum / 200;
    };
    const early = roll(1);
    const late = roll(60);
    expect(late).toBeGreaterThan(early);
    // Рост ≤ ×20 за 59 волн — иначе инфляция убивает смысл тиров.
    expect(late / Math.max(1, early)).toBeLessThan(20);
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
    s = reducer(openAll(s), { type: "CRAFT", id: "c_drill" });
    const drill = s.inv.find(i => i.name.startsWith("Сверло"));
    expect(drill).toBeDefined();
    const s2in = { ...s, inv: [...s.inv, { uid: 777, base: "armor" as const, name: "Тест", rarity: 2 as const, ilvl: 10, stats: {}, sell: 1 }] };
    const s2 = reducer(openAll(s2in), { type: "SOCKET_DRILL", itemUid: 777 });
    expect(s2.inv.find(i => i.uid === 777)?.sockets).toBe(1);
    expect(s2.inv.some(i => i.name.startsWith("Сверло"))).toBe(false);
    // Второй раз без сверла — отказ.
    const s3 = reducer(openAll(s2), { type: "SOCKET_DRILL", itemUid: 777 });
    expect(s3.inv.find(i => i.uid === 777)?.sockets).toBe(1);
  });

  it("RUNE_INSERT requires an existing socket, RUNE_REMOVE keeps tier", () => {
    const base = newGame();
    const noSockets = { ...base, inv: [{ uid: 555, base: "armor" as const, name: "Без гнёзд", rarity: 2 as const, ilvl: 5, stats: {}, sell: 1 }], runes: { gear: {}, inventory: [{ runeId: RUNES[0].id, count: 1, tier: 2 }] } };
    const denied = reducer(openAll(noSockets), { type: "RUNE_INSERT", gearUid: 555, slotIndex: 0, runeId: RUNES[0].id, tier: 2 });
    expect(denied.runes.gear[555]).toBeUndefined();
    // Со сверлёным гнездом — вставка проходит.
    const withSocket = { ...noSockets, inv: [{ uid: 555, base: "armor" as const, name: "С гнездом", rarity: 2 as const, ilvl: 5, stats: {}, sell: 1, sockets: 1 }] };
    const ok = reducer(openAll(withSocket), { type: "RUNE_INSERT", gearUid: 555, slotIndex: 0, runeId: RUNES[0].id, tier: 2 });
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
    const result = reducer(openAll(state), { type: "CRAFT_SLOT", id: "c_item", slot: "gloves" });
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
    const result = reducer(openAll(state), { type: "CRAFT_SLOT", id: "c_item", slot: "ring1" });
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
    const result = reducer(openAll(state), { type: "CRAFT", id: "c_stone0" });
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
    s = reducer(openAll(s), { type: "CRAFT", id: "c_potion5" });
    expect(s.hero.potions).toBe(POTION_CAP);
    // ресурсы списались: зелья просто некуда положить, а не «крафт запрещён»
    expect(s.resources.herb).toBeLessThan(500);
  });
});

describe("shop boosts", () => {
  it("adds a gold boost buff on purchase", () => {
    const state = newGame();
    state.hero.gems = 500;
    const result = reducer(openAll(state), { type: "BUY_SHOP", id: "boost_gold" });
    const buff = result.buffs.find(b => b.id === "boost_gold");
    expect(buff).toBeDefined();
    expect(buff!.goldMult).toBe(2);
    expect(buff!.t).toBe(300);
  });

  it("buying the same boost replaces rather than stacks", () => {
    const state = newGame();
    state.hero.gems = 500;
    const once = reducer(openAll(state), { type: "BUY_SHOP", id: "boost_xp" });
    const twice = reducer(openAll(once), { type: "BUY_SHOP", id: "boost_xp" });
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
    const result = reducer(openAll(state), { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).toContain(0);
    expect(result.hero.gold).toBe(goldBefore + (tier.reward.gold ?? 0));
  });

  it("refuses a tier claim when points are insufficient", () => {
    const ev = activeSeasonalEvent()!;
    const tier = ev.tiers[0];
    const state = { ...newGame(), seasonal: { id: ev.id, points: tier.pts - 1, claimed: [] } };
    const result = reducer(openAll(state), { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).not.toContain(0);
  });

  it("does not claim a tier when the event id does not match the active one", () => {
    const state = { ...newGame(), seasonal: { id: "some_old_event", points: 99999, claimed: [] } };
    const result = reducer(openAll(state), { type: "CLAIM_SEASON_TIER", idx: 0 });
    expect(result.seasonal.claimed).toEqual([]);
  });

  it("does not claim the same tier twice", () => {
    const ev = activeSeasonalEvent()!;
    const tier = ev.tiers[0];
    const state = { ...newGame(), seasonal: { id: ev.id, points: tier.pts + 5, claimed: [0] } };
    const goldBefore = state.hero.gold;
    const result = reducer(openAll(state), { type: "CLAIM_SEASON_TIER", idx: 0 });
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
    s = reducer(openAll(s), { type: "START_RUN", depth: 1 } as any);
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
    // Пока одно место свободно, менять нечего — кольцо просто встанет в пустой слот.
    const one = newGame();
    one.equip.ring1 = baseItem({ dmgPct: 10 }, "ring") as any;
    expect(equipDelta(one, weakerRing)).toBeNull();
  });
});

// Регресс на авто-каст внутри одного тика: runKill меняет волну, спавнит нового
// врага или завершает забег — все это прямо во время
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

  it("после босса даёт осколки и не открывает модалку выбора дара", () => {
    const s = mageRun(5);
    const next = reducer(s, { type: "TICK", dt: 0.1 } as any);
    expect(next.modal).toBeNull();
    expect(next.run.wave).toBe(6);
    expect(next.shards).toBe(s.shards + 5);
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
    const once = reducer(openAll(endgame()), { type: "PRESTIGE_DO" });
    expect(once.daily.prestigeDate).toBe(todayStr());
    // Тот же день, та же вершина: второй сброс не проходит, награда не печатается.
    const backOnTop = { ...once, zones: ZONES.length };
    expect(prestigeInfo(backOnTop).usedToday).toBe(true);
    expect(prestigeInfo(backOnTop).ready).toBe(false);
    expect(reducer(openAll(backOnTop), { type: "PRESTIGE_DO" }).prestige.count).toBe(1);
    // На следующий день (daily переехал) сброс снова доступен.
    const tomorrow = reducer({ ...backOnTop, daily: { ...backOnTop.daily, date: "2000-01-01", prestigeDate: "2000-01-01" } }, { type: "TICK", dt: 0.5 });
    expect(prestigeInfo(tomorrow).ready).toBe(true);
    expect(reducer(openAll(tomorrow), { type: "PRESTIGE_DO" }).prestige.count).toBe(2);
  });

  it("сброс даёт эссенцию и требует снова добить босса перед следующим", () => {
    const next = reducer(openAll(endgame()), { type: "PRESTIGE_DO" });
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
    let s = reducer(openAll(endgame()), { type: "PRESTIGE_DO" });
    s.prestige = { ...s.prestige, essence: 1e6 };
    expect(reducer(openAll(s), { type: "PRESTIGE_BUY_BONUS", stat: "0" }).prestige.bonuses["0"]).toBeUndefined();
    const max = PRESTIGE_BONUSES.find(b => b.id === "dmgPct")!.maxLevel;
    for (let i = 0; i < max + 5; i++) s = reducer(openAll(s), { type: "PRESTIGE_BUY_BONUS", stat: "dmgPct" });
    expect(s.prestige.bonuses.dmgPct).toBe(max);
  });

  it("таланты тратят очки талантов, а не эссенцию", () => {
    let s = reducer(openAll(endgame()), { type: "PRESTIGE_DO" }); // 1 престиж = 3 очка
    s.prestige = { ...s.prestige, essence: 0 };
    for (let i = 0; i < 4; i++) s = reducer(openAll(s), { type: "PRESTIGE_BUY_TALENT", talentId: "essence_boost" });
    expect(s.prestige.talents.essence_boost).toBe(2); // 1 + 2 очка, на третий ранг не хватает
  });

  it("сброс сохраняет класс, имя и кристаллы", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "archer", name: "Лучник" });
    s = { ...s, zones: ZONES.length, hero: { ...s.hero, gems: 340 } };
    const next = reducer(openAll(s), { type: "PRESTIGE_DO" });
    expect(next.hero.classId).toBe("archer");
    expect(next.hero.name).toBe("Лучник");
    expect(next.hero.gems).toBe(340);
    expect(getStats(next).as).toBeGreaterThan(getStats({ ...next, hero: { ...next.hero, classId: "mage" } }).as);
  });

  it("сброс не оставляет ферму без врага", () => {
    // PRESTIGE_DO отдаёт бой из newGame(): врага там нет, а farmTick при пустом
    // враге выходил раньше спавна — игра замирала навсегда (ни смертей, ни золота).
    let s = reducer(openAll(endgame()), { type: "PRESTIGE_DO" });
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
    s = reducer(openAll(s), { type: "ATLAS_UP", id: "d1" });
    expect(s.atlas.d1).toBe(1);
    const next = reducer(openAll(s), { type: "PRESTIGE_DO" });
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
    const one = reducer(openAll(s), { type: "PET_STAR_UP", petId: "imp" });
    expect(one.pet.pets.imp.stars).toBe(1);
    expect(one.prestige.essence).toBeLessThan(1e6);
    expect(one.blood).toBeLessThan(1e6);
    expect(getStats(one).dmgPct).toBeGreaterThan(getStats(s).dmgPct);
    for (let i = 0; i < 10; i++) s = reducer(openAll(s), { type: "PET_STAR_UP", petId: "imp" });
    expect(s.pet.pets.imp.stars).toBe(PET_STAR_CAP);
  });

  it("звезду не купить без крови", () => {
    let s = newGame();
    s.pet = { ...s.pet, unlocked: true, equipped: "imp", owned: ["imp"], pets: { imp: { level: 1, xp: 0, stars: 0 } } };
    s.prestige = { ...s.prestige, essence: 1e6 };
    s.blood = 0;
    expect(reducer(openAll(s), { type: "PET_STAR_UP", petId: "imp" }).pet.pets.imp.stars).toBe(0);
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

  it("RUN_CAST бьёт по готовности и молчит, пока открыта любая модалка", () => {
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
    const withModal = { ...cast, modal: { t: "levelup", level: 10 } as const };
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
    const st = reducer(openAll(s), { type: "SOCIAL_INVITE_FRIEND", friendId: "1", gems: 1e9 });
    expect(gemsOf(st) - before).toBe(INVITE_REWARD_GEMS);
    expect(st.social.referred).toEqual(["1"]);
  });

  it("мусор в payload не печатает кристаллы", () => {
    const s = newGame();
    const before = gemsOf(s);
    expect(gemsOf(reducer(openAll(s), { type: "SOCIAL_INVITE_FRIEND", friendId: "1", gems: -50 }))).toBe(before);
    expect(gemsOf(reducer(openAll(s), { type: "SOCIAL_INVITE_FRIEND", friendId: "2", gems: NaN }))).toBe(before);
  });

  it("повторный инвайт того же ID не удваивает награду", () => {
    let s = openAll(newGame());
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

describe("офлайн-доход", () => {
  const withStorage = (payload: string, fn: () => void) => {
    const g = globalThis as unknown as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = { getItem: () => payload, setItem: () => {}, removeItem: () => {} };
    try {
      fn();
    } finally {
      if (prev === undefined) delete g.localStorage;
      else g.localStorage = prev;
    }
  };

  /** Глубокое кольцо фермы — ровно то место, где возврат уезжал в плюс. */
  const farmLoop = (): GameState => {
    const s = newGame();
    s.battle.zone = 6;
    s.battle.wave = 15;
    return s;
  };
  const bigWeapon = { uid: 1, base: "weapon", name: "Клинок", rarity: 3, ilvl: 120, sell: 10,
    stats: { dmg: 900, dmgPct: 200 } } as never;

  it("офлайн = доля притока фермы на текущей глубине", () => {
    const stats = getStats(farmLoop());
    expect(stats.offline).toBeCloseTo(farmRates(6, 15).gold * OFFLINE_SHARE * (1 + stats.goldPct / 100), 6);
  });

  it("сила билда не двигает офлайн: награда за убийство ограничена полосой волн", () => {
    const s = farmLoop();
    const bare = getStats(s);
    s.equip.weapon = bigWeapon;
    const buffed = getStats(s);
    expect(buffed.dps).toBeGreaterThan(bare.dps * 3);
    expect(buffed.offline).toBeCloseTo(bare.offline, 6);
  });

  it("глубина дорожает, а дальние волны цикла — нет", () => {
    expect(farmRates(8, 15).gold).toBeGreaterThan(farmRates(0, 15).gold);
    // За десятой волной растёт только длительность боя, поэтому 400-я волна
    // приносит меньше в секунду, чем 15-я, а не в сотни раз больше.
    expect(farmRates(8, 400).gold).toBeLessThan(farmRates(8, 15).gold);
  });

  it("перефармленная зона режет офлайн-опыт так же, как опыт в бою", () => {
    const s = farmLoop();
    const plain = offlineRates(s).xp;
    s.zoneClears = { ...s.zoneClears, 6: ZONE_FULL_CLEARS };
    expect(offlineRates(s).xp).toBeCloseTo(plain * ZONE_REPLAY_XP, 6);
  });

  it("возврат за два часа — меньше четверти того, что давала формула dps/10", () => {
    const s = farmLoop();
    s.equip.weapon = bigWeapon;
    s.battle.enemy = spawnEnemy(6, 15, false, { dps: 3000, hp: 3000 });
    s.lastSeen = Date.now() - 2 * 3600 * 1000;
    withStorage(JSON.stringify(s), () => {
      const out = loadGame();
      expect(out.modal?.t).toBe("offline");
      const gold = out.modal?.t === "offline" ? out.modal.gold : 0;
      expect(gold).toBeGreaterThan(0);
      expect(gold).toBeLessThan((getStats(out).dps / 10) * 2 * 3600 * 0.25);
      expect(out.meta.lastOfflineSec).toBe(2 * 3600);
    });
  });
});

describe("сейвы по аккаунтам: общий ключ больше не примешивается", () => {
  const LEGACY = "bezdna-idle-save-v1";
  const store = new Map<string, string>();

  const withStore = (fn: () => void) => {
    const g = globalThis as unknown as { localStorage?: unknown };
    const prev = g.localStorage;
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    try {
      fn();
    } finally {
      if (prev === undefined) delete g.localStorage;
      else g.localStorage = prev;
    }
  };

  const sleepingFarmer = (agoSec: number): string => {
    const s = newGame();
    s.battle.zone = 6;
    s.battle.wave = 15;
    s.battle.enemy = spawnEnemy(6, 15, false, { dps: 3000, hp: 3000 });
    s.hero = { ...s.hero, gold: 4200 };
    s.lastSeen = Date.now() - agoSec * 1000;
    return JSON.stringify(s);
  };

  afterEach(() => setSaveScope({ inVk: false }));

  it("в VK без vk_user_id локального сейва нет вообще", () => {
    setSaveScope({ inVk: true });
    expect(getSaveKey()).toBeNull();
    withStore(() => {
      const legacy = sleepingFarmer(7200);
      store.set(LEGACY, legacy);
      const s = loadGame();
      // Старый безымянный blob (чужой прогресс или намеренно перемотанный) не должен
      // ни читаться, ни начисляться.
      expect(s.hero.level).toBe(1);
      expect(s.hero.gold).toBe(newGame().hero.gold);
      expect(s.modal?.t).toBe("class");
      saveGame(s);
      expect(store.get(LEGACY)).toBe(legacy);
    });
  });

  it("каждый аккаунт читает и пишет только свой ключ", () => {
    setSaveScope({ inVk: true, vkUserId: 111 });
    expect(getSaveKey()).toBe(`${LEGACY}-111`);
    withStore(() => {
      store.set(LEGACY, sleepingFarmer(7200));
      store.set(`${LEGACY}-222`, sleepingFarmer(7200));
      const mine = newGame();
      mine.hero = { ...mine.hero, gold: 777 };
      saveGame(mine);
      expect(JSON.parse(store.get(`${LEGACY}-111`)!).hero.gold).toBe(777);
      expect(JSON.parse(store.get(`${LEGACY}-222`)!).hero.gold).toBe(4200);
      expect(JSON.parse(store.get(LEGACY)!).hero.gold).toBe(4200);
      expect(loadGame().hero.gold).toBe(777);
    });
  });

  it("сброс объявляет перенос, но в локальной копии флаг не остаётся", () => {
    setSaveScope({ inVk: true, vkUserId: 111 });
    withStore(() => {
      const fresh = reducer(newGame(), { type: "RESET" } as any);
      // Первый сейв обязан объявить перенос: без флага сервер отклонит пустой
      // сейв как случайное затирание прогресса (409 empty_save_conflict).
      expect(Number(fresh.meta.cloudReset) > 0).toBe(true);
      saveGame(fresh);
      const persisted = JSON.parse(store.get(`${LEGACY}-111`)!);
      // Переживать перезагрузку флагу нельзя: осев в сейве, он выключал бы сверку
      // с прошлым принятым сейвом на каждом сохранении — то есть давал бы окно по
      // возрасту аккаунта и полное отсутствие отказов по дельте.
      expect(persisted.meta.cloudReset).toBeUndefined();
      expect(Number(persisted.meta.savedAt) > 0).toBe(true);
    });
  });

  it("в VK офлайн не начисляется по локальному lastSeen", () => {
    setSaveScope({ inVk: true, vkUserId: 111 });
    withStore(() => {
      store.set(`${LEGACY}-111`, sleepingFarmer(7200));
      const out = loadGame();
      expect(out.modal?.t).not.toBe("offline");
      expect(out.hero.gold).toBe(4200);
      expect(out.meta.lastOfflineSec ?? 0).toBe(0);
    });
  });

  it("браузер без VK начисляет как раньше", () => {
    setSaveScope({ inVk: false });
    withStore(() => {
      store.set(LEGACY, sleepingFarmer(7200));
      const out = loadGame();
      expect(out.modal?.t).toBe("offline");
      expect(out.hero.gold).toBeGreaterThan(4200);
    });
  });

  it("accrueOffline: короче порога — ноль, длиннее капа — кап", () => {
    setSaveScope({ inVk: false });
    const base = (() => {
      const s = newGame();
      s.battle.zone = 6;
      s.battle.wave = 15;
      s.battle.enemy = spawnEnemy(6, 15, false, { dps: 3000, hp: 3000 });
      return s;
    })();

    const quick = accrueOffline(JSON.parse(JSON.stringify(base)), OFFLINE_MIN_SEC - 1);
    expect(quick.modal?.t).toBe("class");
    expect(quick.hero.gold).toBe(base.hero.gold);

    const huge = accrueOffline(JSON.parse(JSON.stringify(base)), 40 * 3600);
    expect(huge.meta.lastOfflineSec).toBe(OFFLINE_CAP_SEC);
    expect(huge.hero.gold).toBeGreaterThan(base.hero.gold);
    // Окно никогда не больше капа, каким бы большим ни прислал его вызывающий.
    expect(huge.meta.lastOfflineGold).toBe(Math.round(offlineRates(base).gold * OFFLINE_CAP_SEC));

    // useGame передаёт секунды, пришедшие с сервера: мусор не должен превратиться в награду.
    for (const bad of [NaN, -3600, undefined]) {
      const s = accrueOffline(JSON.parse(JSON.stringify(base)), bad as number);
      expect(s.hero.gold).toBe(base.hero.gold);
      expect(s.modal?.t).toBe("class");
    }
  });

  it("бой на паузе не спит и не растёт", () => {
    setSaveScope({ inVk: false });
    const s = newGame();
    s.battle.zone = 6;
    s.battle.wave = 15;
    s.battle.enemy = spawnEnemy(6, 15, false, { dps: 3000, hp: 3000 });
    s.battle.paused = true;
    const gold = s.hero.gold;
    expect(accrueOffline(s, 3600).hero.gold).toBe(gold);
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

    let s = openAll(withKills(BESTIARY_STUDY_KILLS - 1));
    expect(reducer(s, { type: "BESTIARY_CLAIM", mobKey: "wolf" })).toBe(s);

    s = openAll(withKills(BESTIARY_STUDY_KILLS));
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
    s = reducer(openAll(s), { type: "DUEL_SEARCH" });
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
    let s = openAll(newGame());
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
    let s = openAll(newGame());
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
    s = reducer(openAll(s), { type: "JOURNAL_CLAIM", id: "j11" });
    s.totals = { ...s.totals, kills: 100 };
    s = reducer(openAll(s), { type: "JOURNAL_CLAIM", id: "j11" });
    expect(s.journal.claimed).toEqual(["j11"]);

    const after = reducer(openAll(s), { type: "PRESTIGE_DO" });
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

  it("убийство босса больше не выбрасывает случайную встречу", () => {
    // Случайные встречи удалены из игры целиком. Раньше каждое убийство босса
    // с шансом 65% открывало модалку с вариантами — она вставала поверх зачёта
    // прохода и ломала паузу боя, поэтому проверяем, что modal остаётся пустым.
    let s = hero();
    for (let i = 0; i < 12; i++) {
      s = killBoss(s);
      // «Новый день» — своя легальная модалка: двенадцать убийств по 0.5 с уже
      // переворачивают сутки. Проверяем, что кроме неё поверх зачистки ничего.
      if (s.modal?.t === "activity") s = reducer(s, { type: "CLAIM_ACTIVITY" });
      else expect(s.modal).toBeNull();
    }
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
  // held — что держит надетый Сет Бездны; по умолчанию герой без сета.
  const costOf = (depth: number, held = ABYSS_DEPTH_BASE) => {
    const e = spawnRunEnemy(8, "portal", depth, hero, held);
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

  it("цена забега растёт с переростом глубины и упирается в страховку", () => {
    // Портал берёт здоровьем не номер ступени, а разницу между глубиной и тем,
    // что держит надетый сет: ниже держателя ступень стоит пола, выше — здоровье.
    expect(costOf(1)).toBeLessThan(0.07);
    expect(costOf(5)).toBeGreaterThan(0.25);
    expect(costOf(7)).toBeGreaterThan(costOf(5));
    // Тот же перерост дешевле, если сет держит глубину: Бездна VII с четырьмя
    // кусками стоит втрое меньше, чем VII в походном луте.
    expect(costOf(7, 6.7)).toBeLessThan(costOf(7) / 3);
    // Страховка держит и хвост лестницы: выше неё Портал не ударивает никогда,
    // иначе забег кончается на второй волне и ступени неотличимы (замер с
    // потолком 0.17: Бездна XI и Бездна XX давали одно и то же 0% побед).
    expect(costOf(20)).toBeGreaterThan(0.4);
    expect(costOf(20)).toBeLessThanOrEqual(0.5);
    expect(costOf(24)).toBeLessThanOrEqual(0.5); // потолок держит и хвост лестницы
    const exp = (tier: number) => {
      const e = spawnRunEnemy(8, "exp", tier, hero);
      return (e.dmg * e.as * (e.hp / hero.dps)) / hero.hp;
    };
    expect(exp(8)).toBeGreaterThan(exp(1));
    // Экспедиция остаётся краном ресурсов: её цена принципиально ниже портальной.
    expect(exp(8)).toBeLessThan(costOf(20) / 2);
  });
});

describe("Давление Бездны: Портал держит надетый сет, а платит за дистанцию", () => {
  const BASES = Object.keys(ABYSS_SET) as BaseSlot[];

  /** Герой с `worn` кусками Сета Бездны (base = ilvl 45, если не указано другое). */
  const geared = (worn: number, ilvl = 45): GameState => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 24;
    s.portalDepth = 20;
    s.blood = 99;
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    // Фокус дня глушит выплату кристаллами, поэтому в фикстурах он снят заранее:
    // иначе проверка точной платы за дистанцию зависела бы от даты прогона.
    s.daily = { ...s.daily, portalFocusDate: todayStr() };
    let uid = 2000;
    for (const b of BASES.slice(0, worn)) {
      (s.equip as Record<string, unknown>)[b === "ring" ? "ring1" : b] = genAbyssItem(ilvl, ++uid, "mage", 17, b);
    }
    return s;
  };

  /** Забег на готовом состоянии: волна и здоровье выставляются вручную. */
  const dive = (s0: GameState, depth: number, wave: number, hp: number, lethal: boolean): GameState => {
    const rs = runStats(s0);
    const st: GameState = {
      ...s0,
      modal: null,
      run: {
        ...s0.run, active: true, kind: "portal", depth, wave, bosses: 2, heroT: 99, enemyT: 0,
        cds: {}, dotT: 0, dotDps: 0, hp, maxHp: rs.maxHp, goldEarned: 0, potUses: 0,
        enemy: { key: "slime", name: "Тварь", hp: lethal ? 1e12 : 1, maxHp: 1e12, dmg: lethal ? 1e12 : 1, as: lethal ? 10 : 1, boss: false, gold: 0, xp: 0, lvl: 50, pierce: 0 },
      },
    };
    if (!lethal) return reducer(st, { type: "ABANDON_RUN" } as any);
    // Удар твари приходит не в первый же тик (и может уйти в уклон), поэтому
    // крутим тики до границы смерти, а не надеемся на один.
    let out = st;
    for (let i = 0; i < 20 && out.run.active; i++) out = reducer(out, { type: "TICK", dt: 0.1 });
    return out;
  };

  it("держатель глубины = надетый сет: база, куски и перерост", () => {
    expect(abyssHeldDepth(geared(0))).toBeCloseTo(ABYSS_DEPTH_BASE, 6);
    // Кусок снимает ступень с хвостом; два одинаковых base (кольца) — одну.
    const one = abyssHeldDepth(geared(1));
    const two = abyssHeldDepth(geared(2));
    expect(two - one).toBeCloseTo(ABYSS_DEPTH_PER_PIECE * (1 + (45 - 30) / 150), 6);
    let rings = geared(0);
    rings.equip.ring1 = genAbyssItem(45, 11, "mage", 17, "ring");
    rings.equip.ring2 = genAbyssItem(45, 12, "mage", 17, "ring");
    expect(abyssHeldDepth(rings)).toBeCloseTo(one, 6);
    // Прокачанный кусок держит глубже лутового: лестницу до дна замыкает апгрейд.
    expect(abyssHeldDepth(geared(7, 300))).toBeGreaterThan(abyssHeldDepth(geared(7)));
  });

  it("цена боя считается от перероста, а не от номера ступени", () => {
    const naked = geared(0);
    expect(abyssPressure(naked, 1).pull).toBeCloseTo(0.05, 6);
    expect(abyssPressure(naked, 9).pull).toBeGreaterThan(abyssPressure(naked, 5).pull);
    expect(abyssPressure(naked, 20).pull).toBeLessThanOrEqual(ABYSS_PRESSURE_CAP);
    // Та же VII в половинке комплекта стоит меньше половины, и сет прямо говорит,
    // сколько кусков доести (need) — это подсказка в интерфейсе, а не догадка.
    const half = geared(4);
    expect(abyssPressure(half, 7).pull).toBeLessThan(abyssPressure(naked, 7).pull / 3);
    expect(abyssPressure(naked, 7).need).toBeGreaterThan(abyssPressure(half, 7).need);
    expect(abyssPressure(half, 20).need).toBeGreaterThan(0);
  });

  it("ступень под держателем остаётся лестницей, а не полом", () => {
    const full = geared(7);
    const held = abyssHeldDepth(full);
    expect(held).toBeGreaterThan(10);
    // Держатель закрывает перерост, но свою цену ступень всё равно берёт — и
    // растущую: раньше V, VII и XIII стоили identical 5% пояса за бой.
    expect(portalPull(1, held)).toBeCloseTo(ABYSS_PRESSURE_FLOOR, 6);
    expect(portalPull(5, held)).toBeGreaterThan(portalPull(1, held));
    expect(portalPull(9, held)).toBeCloseTo(ABYSS_PRESSURE_FLOOR + 8 * ABYSS_PRESSURE_DEPTH_SLOPE, 6);
    // Сет при этом остаётся скидкой: та же ступень без комплекта дороже.
    expect(portalPull(9, held)).toBeLessThan(portalPull(9, ABYSS_DEPTH_BASE));
    // Берётся большая из веток, а не сумма: на голом герое перерост сам по себе
    // больше абсолютной цены, и держатель ниже лестницы её не удваивает.
    expect(portalPull(7, ABYSS_DEPTH_BASE)).toBeCloseTo(ABYSS_PRESSURE_FLOOR + 6 * ABYSS_PRESSURE_SLOPE, 6);
    expect(portalPull(20, ABYSS_DEPTH_BASE)).toBeCloseTo(ABYSS_PRESSURE_CAP, 6);
    // Лечение: дно лестницы лечится до пояса, глубокая ступень под держателем — нет.
    expect(portalSustain(1, held)).toBe(1);
    const midHeld = portalSustain(13, held);
    expect(midHeld).toBeLessThan(1);
    expect(midHeld).toBeGreaterThan(ABYSS_SUSTAIN_FLOOR);
    expect(portalSustain(20, ABYSS_DEPTH_BASE)).toBeCloseTo(ABYSS_SUSTAIN_FLOOR, 6);
    // Тварь на глубине обязана бить ощутимее, чем на Бездне I: с растущим
    // временем боя прежняя плоская цена давала обратный эффект — чем глубже,
    // тем слабее удар.
    const low = spawnRunEnemy(1, "portal", 1, { dps: 900, hp: 4000, armor: 300 }, held);
    const deep = spawnRunEnemy(1, "portal", 11, { dps: 900, hp: 4000, armor: 300 }, held);
    expect(deep.dmg).toBeGreaterThan(low.dmg);
  });

  it("перерост глушит лечение, но не отнимает его целиком", () => {
    const s = geared(0);
    // Ниже держателя лечение полное: Портал не наказывает за безопасный спуск.
    expect(abyssSustain({ ...s, run: { ...s.run, active: true, kind: "portal", depth: 1 } })).toBe(1);
    const mid = abyssSustain({ ...s, run: { ...s.run, active: true, kind: "portal", depth: 5 } });
    const deep = abyssSustain({ ...s, run: { ...s.run, active: true, kind: "portal", depth: 20 } });
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(deep);
    expect(deep).toBeCloseTo(ABYSS_SUSTAIN_FLOOR, 6);
    // Экспедиция под давление не попадает.
    expect(abyssSustain({ ...s, run: { ...s.run, active: true, kind: "exp", depth: 5 } })).toBe(1);
  });

  it("спуск платит за дистанцию: отступление дороже гибели, кусок — только за победу", () => {
    const s = geared(0);
    const before = { gems: s.hero.gems, shards: s.shards, inv: s.inv.length, depth: s.portalDepth };
    const out = dive(s, 12, 10, runStats(s).maxHp, false);
    const ratio = 10 / RUN_WAVES;
    expect(out.hero.gems - before.gems).toBe(Math.round((12 + 12 * 3) * ratio * PORTAL_RETREAT_PAY));
    // Премия за давление: перерост в 11 ступеней обрезается шестью.
    expect(out.shards - before.shards).toBe(Math.round(PORTAL_PRESSURE_SHARD_STEPS * PORTAL_PRESSURE_SHARDS * ratio));
    expect(out.inv.length).toBe(before.inv);
    expect(out.portalDepth).toBe(before.depth);

    const died = dive(s, 12, 10, runStats(s).maxHp, true);
    expect(died.run.active).toBe(false);
    expect(died.hero.gems - before.gems).toBe(Math.round((12 + 12 * 3) * ratio * PORTAL_DEATH_PAY));
    expect(died.hero.gems).toBeLessThan(out.hero.gems);
  });

  it("безопасный спуск под держателем не платит премией за давление", () => {
    const out = dive(geared(7), 7, 20, 1e9, false);
    expect(out.shards).toBe(0);
    const risky = dive(geared(0), 7, 20, 1e9, false);
    expect(risky.shards).toBeGreaterThan(0);
  });
});

describe("Портал стоит крови по глубине, а первопрохождение платит один раз", () => {
  /** Лестница открыта ровно до `top`, сета нет, крови столько, сколько нужно. */
  const ladder = (top: number, blood = 99): GameState => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 24;
    s.zones = 8;
    s.blood = blood;
    s.portalDepth = top;
    s.campaign = { ...s.campaign, reached: UNLOCK.portal };
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    s.daily = { ...s.daily, portalFocusDate: todayStr() };
    return s;
  };

  /** Победа без прогона всего забега: волна финишная, у твари 1 хп — один тик. */
  const clear = (s0: GameState, depth: number): GameState => {
    const rs = runStats(s0);
    const st: GameState = {
      ...s0,
      modal: null,
      run: {
        ...s0.run, active: true, kind: "portal", depth, wave: RUN_WAVES, bosses: 3, heroT: 99, enemyT: 0,
        cds: {}, dotT: 0, dotDps: 0, hp: rs.maxHp, maxHp: rs.maxHp, goldEarned: 0, potUses: 0,
        enemy: { key: "slime", name: "Тварь", hp: 1, maxHp: 1, dmg: 1, as: 1, boss: false, gold: 0, xp: 0, lvl: 50, pierce: 0 },
      },
    };
    return reducer(st, { type: "TICK", dt: 0.1 });
  };

  it("ступени VIII и XV дороже на каплю и на две", () => {
    expect(portalEntryCost(1)).toBe(1);
    expect(portalEntryCost(PORTAL_BLOOD_STEP)).toBe(1);
    expect(portalEntryCost(PORTAL_BLOOD_STEP + 1)).toBe(2);
    expect(portalEntryCost(PORTAL_MAX_DEPTH)).toBe(3);
    // Шанс крови обязан расти вместе с ценой, иначе глубокий спуск не кормит сам себя.
    expect(portalBloodChance(PORTAL_MAX_DEPTH)).toBeGreaterThan(portalBloodChance(1) * 2);
  });

  it("со старта списывается цена ступени, а не одна капля", () => {
    const rich = reducer(ladder(20, 5), { type: "START_RUN", kind: "portal", depth: 15 } as any);
    expect(rich.run.active).toBe(true);
    expect(rich.blood).toBe(5 - portalEntryCost(15));
    // Двух капель на три не хватает: отказ, а не бесплатный вход в дорогой спуск.
    const poor = reducer(ladder(20, 2), { type: "START_RUN", kind: "portal", depth: 15 } as any);
    expect(poor.run.active).toBe(false);
    expect(poor.blood).toBe(2);
  });

  it("первопрохождение ступени оплачивается один раз и не повторяется", () => {
    const d = 5;
    const before = ladder(d);
    const won = clear(before, d);
    expect(won.portalDepth).toBe(d + 1);
    expect((won.modal as { record?: number } | null)?.record).toBe(PORTAL_RECORD_GEMS * d);
    // Та же ступень при открытой выше лестнице — рекорд снят, остаётся база прохода.
    const opened = ladder(d + 1);
    const again = clear(opened, d);
    expect(again.portalDepth).toBe(d + 1);
    expect((again.modal as { record?: number } | null)?.record ?? 0).toBe(0);
    expect((won.hero.gems ?? 0) - (before.hero.gems ?? 0))
      .toBe((again.hero.gems ?? 0) - (opened.hero.gems ?? 0) + PORTAL_RECORD_GEMS * d);
  });

  it("каплю крови Портал возвращает за каждую четвёртую рекордную ступень", () => {
    const four = ladder(4);
    expect(four.totals.blood - clear(four, 4).totals.blood).toBe(-1);
    const five = ladder(5);
    expect(clear(five, 5).totals.blood - five.totals.blood).toBe(0);
  });

  it("дно лестницы рекорда не даёт: дальше открывать нечего", () => {
    const bottom = ladder(PORTAL_MAX_DEPTH);
    const won = clear(bottom, PORTAL_MAX_DEPTH);
    expect(won.portalDepth).toBe(PORTAL_MAX_DEPTH);
    expect((won.modal as { record?: number } | null)?.record ?? 0).toBe(0);
  });
});

describe("Фокус Бездны: ступень дня платит вдвое и только один раз", () => {
  /** Лестница до дна, фокус не снят: ступень дня берём из реальной даты. */
  const stand = (): GameState => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 24;
    s.zones = 8;
    s.blood = 99;
    s.portalDepth = PORTAL_MAX_DEPTH;
    s.campaign = { ...s.campaign, reached: UNLOCK.portal };
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    return s;
  };

  /** Доведённый до финала забег: волна финишная, у твари 1 хп — один тик. */
  const clear = (s0: GameState, depth: number): GameState => {
    const rs = runStats(s0);
    const st: GameState = {
      ...s0,
      modal: null,
      run: {
        ...s0.run, active: true, kind: "portal", depth, wave: RUN_WAVES, bosses: 3, heroT: 99, enemyT: 0,
        cds: {}, dotT: 0, dotDps: 0, hp: rs.maxHp, maxHp: rs.maxHp, goldEarned: 0, potUses: 0,
        enemy: { key: "slime", name: "Тварь", hp: 1, maxHp: 1, dmg: 1, as: 1, boss: false, gold: 0, xp: 0, lvl: 50, pierce: 0 },
      },
    };
    return reducer(st, { type: "TICK", dt: 0.1 });
  };

  /** Отступление с середины спуска: платит доля пройденных волн. */
  const retreat = (s0: GameState, depth: number, wave: number): GameState => {
    const rs = runStats(s0);
    const st: GameState = {
      ...s0,
      modal: null,
      run: {
        ...s0.run, active: true, kind: "portal", depth, wave, bosses: 1, heroT: 99, enemyT: 0,
        cds: {}, dotT: 0, dotDps: 0, hp: rs.maxHp, maxHp: rs.maxHp, goldEarned: 0, potUses: 0,
        enemy: { key: "slime", name: "Тварь", hp: 1, maxHp: 1, dmg: 1, as: 1, boss: false, gold: 0, xp: 0, lvl: 50, pierce: 0 },
      },
    };
    return reducer(st, { type: "ABANDON_RUN" } as any);
  };

  const paid = (m: unknown) => (m as { focus?: number } | null)?.focus ?? 0;

  it("ступень дня считается по дате и не выходит за открытую лестницу", () => {
    const day = todayStr();
    expect(portalFocusDepth(PORTAL_MAX_DEPTH, day)).toBe(portalFocusDepth(PORTAL_MAX_DEPTH, day));
    for (const top of [1, 3, 7, PORTAL_MAX_DEPTH, 59]) {
      const d = portalFocusDepth(top, day);
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(Math.min(Math.max(1, top), PORTAL_MAX_DEPTH));
    }
    expect(portalFocusDepth(0, day)).toBe(1);
    expect(portalFocusDepth(PORTAL_MAX_DEPTH, "это не дата")).toBe(1);
    // Ротация обязана ходить по лестнице: восемь подряд идущих суток при двадцати
    // ступенях дают восемь разных ступеней, иначе «фокус» выродился бы в одну.
    const seen = new Set<number>();
    for (let i = 0; i < 8; i++) {
      const key = new Date(Date.parse(`${day}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      seen.add(portalFocusDepth(PORTAL_MAX_DEPTH, key));
    }
    expect(seen.size).toBe(8);
  });

  it("первый завершённый забег на фокусной ступени платит кристаллами вдвое", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const base = 12 + focus * 3;
    const won = clear(s, focus);
    expect(won.hero.gems - s.hero.gems).toBe(base * PORTAL_FOCUS_PAY);
    expect(paid(won.modal)).toBe(base * (PORTAL_FOCUS_PAY - 1));
    expect(won.daily.portalFocusDate).toBe(todayStr());
  });

  it("вторая зачистка той же ступени в тот же день надбавки не даёт", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const base = 12 + focus * 3;
    const once = clear(s, focus);
    const twice = clear(once, focus);
    expect(twice.hero.gems - once.hero.gems).toBe(base);
    expect(paid(twice.modal)).toBe(0);
  });

  it("ступень вне фокуса платит базу, а надбавка ждёт свою ступень", () => {
    const s = stand();
    const other = portalFocusDepth(s.portalDepth, todayStr()) === 1 ? 2 : 1;
    const won = clear(s, other);
    expect(won.hero.gems - s.hero.gems).toBe(12 + other * 3);
    expect(paid(won.modal)).toBe(0);
    expect(won.daily.portalFocusDate).toBeUndefined();
  });

  it("отступление от фокусной ступени тоже платит вдвое: считается дистанция", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const ratio = 10 / RUN_WAVES;
    const base = Math.round((12 + focus * 3) * ratio * PORTAL_RETREAT_PAY);
    const out = retreat(s, focus, 10);
    expect(out.hero.gems - s.hero.gems).toBe(base * PORTAL_FOCUS_PAY);
    expect(paid(out.modal)).toBe(base);
  });

  it("надбавка не трогает премию за давление: осколки считаются как раньше", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const over = Math.max(0, focus - abyssHeldDepth(s));
    const out = retreat(s, focus, 10);
    expect(out.shards - s.shards)
      .toBe(Math.round(Math.min(PORTAL_PRESSURE_SHARD_STEPS, over) * PORTAL_PRESSURE_SHARDS * (10 / RUN_WAVES)));
  });

  it("дата выплаты переживает перезагрузку: надбавку нельзя снять дважды за сутки", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const once = clear(s, focus);
    const reloaded = migrateState(JSON.parse(JSON.stringify(once)));
    expect(reloaded.daily.portalFocusDate).toBe(todayStr());
    const again = clear(reloaded, focus);
    expect(again.hero.gems - reloaded.hero.gems).toBe(12 + focus * 3);
    expect(paid(again.modal)).toBe(0);
  });

  it("смена суток возвращает фокус: маркер живёт в дневном сбросе", () => {
    const s = stand();
    const focus = portalFocusDepth(s.portalDepth, todayStr());
    const once = clear(s, focus);
    const stale: GameState = {
      ...once,
      daily: { ...once.daily, date: "2020-01-01", portalFocusDate: "2020-01-01" },
    };
    const next = reducer(stale, { type: "TICK", dt: 1 });
    expect(next.daily.date).toBe(todayStr());
    expect(next.daily.portalFocusDate).toBeUndefined();
    const fresh = portalFocusDepth(next.portalDepth, todayStr());
    const nextDay = clear(next, fresh);
    expect(nextDay.hero.gems - next.hero.gems).toBe((12 + fresh * 3) * PORTAL_FOCUS_PAY);
  });
});

describe("красный лут Портала: кусок Сета Бездны — событие, а не выдача", () => {
  const ABYSS_BASES = Object.keys(ABYSS_SET) as BaseSlot[];

  /**
   * Портал с надетым комплектом: `worn` — сколько слотов сета надето, `filled` —
   * сколько мусора в рюкзаке. Даты и модальное окно выставлены вручную, иначе
   * тик сбивает дневной сброс и бой не считается.
   */
  const portal = (depth: number, worn = 0, opts: { ilvl?: number; filled?: number } = {}): GameState => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 24;
    s.zones = 8;
    s.blood = 99;
    s.portalDepth = depth;
    s.campaign = { ...s.campaign, reached: UNLOCK.portal };
    s.activity = { ...s.activity, lastClaimDate: todayStr() };
    s.modal = null;
    let uid = 1000;
    for (const b of ABYSS_BASES.slice(0, worn)) {
      (s.equip as Record<string, unknown>)[b === "ring" ? "ring1" : b] = genAbyssItem(opts.ilvl ?? 45, ++uid, "mage", 17, b);
    }
    for (let i = 0; i < (opts.filled ?? 0); i++) {
      s.uidSeq = 5000 + i;
      s.inv = [...s.inv, genItem(20, 1, "mage", 0, 5000 + i)];
    }
    return s;
  };

  /**
   * Убийство главаря без прогона всего забега: у твари остаётся 1 хп, а у героя
   * уже накоплена атака — один тик снимает волну, и в расчёт идёт только лут-
   * ветка босса. `bosses` — сколько главарей погибло ДО этого: при нуле работает
   * милосердие к незакрытому слоту, при единице и больше чистый бросок удачи.
   */
  const killBoss = (s0: GameState, depth: number, wave: number, bosses = 0): GameState => {
    const st: GameState = {
      ...s0,
      modal: null,
      run: { ...s0.run, active: true, kind: "portal", depth, wave, bosses, heroT: 1, enemyT: 0, cds: {}, dotT: 0, dotDps: 0, enemy: null },
    };
    const rs = runStats(st);
    const e = spawnRunEnemy(wave, "portal", depth, { dps: rs.dps, hp: rs.maxHp });
    st.run.enemy = { ...e, hp: 1, maxHp: 1, boss: true };
    return reducer(st, { type: "TICK", dt: 0.1 });
  };

  const pieces = (before: GameState, after: GameState) => (after.totals.setPieces ?? 0) - (before.totals.setPieces ?? 0);

  it("первый босс забега закрывает незакрытый слот без броска удачи", () => {
    // Иначе комплект висел бы на рандоме: 5% на босса — это вечная недобранная
    // семёрка. Волна 5 не последняя, так что награда за проход тут ни при чём.
    const s = portal(3);
    const after = killBoss(s, 3, 5);
    expect(pieces(s, after)).toBe(1);
    expect(after.inv.some(i => i.abyss)).toBe(true);
  });

  it("второй и дальше боссы того же забега бросают удачу, а не дарят", () => {
    // Потолок константы — страховка от возврата к «красное пачками».
    expect(PORTAL_SET_DROP_CHANCE).toBeLessThanOrEqual(0.08);
    const base = portal(20, 7); // глубина 20 перебивает порог +4, так что пул пуст не бывает
    let hits = 0;
    const N = 400;
    for (let i = 0; i < N; i++) hits += pieces(base, killBoss(base, 20, 5, 1));
    const rate = hits / N;
    // Ожидаем ~5%: нижняя граница отсекает «бросок всегда мимо», верхняя — флуд
    // (до правки каждый босс гарантированно отдавал кусок, то есть 100%).
    expect(rate).toBeGreaterThan(0.01);
    expect(rate).toBeLessThan(0.12);
  });

  it("проход Портала до 20-й волны всегда отдаёт свой кусок", () => {
    // Это и есть праздник: забег закрыт — красный шмот в кармане, независимо от
    // удачи на боссах.
    const s = portal(20, 7);
    const after = killBoss(s, 20, RUN_WAVES, 1);
    expect(after.modal?.t).toBe("runover");
    expect((after.modal as unknown as { win?: boolean }).win).toBe(true);
    expect(pieces(s, after)).toBeGreaterThanOrEqual(1);
  });

  it("рюкзак, забитый мусором, не съедает красный кусок", () => {
    // Раньше добыча молча продавалась за золото на пороге INV_CAP, и «редко»
    // превращалось в «никогда» для тех, кто не чистит инвентарь перед спуском.
    const s = portal(3, 0, { filled: INV_CAP });
    expect(s.inv.length).toBeGreaterThanOrEqual(INV_CAP);
    const after = killBoss(s, 3, 5);
    expect(after.inv.some(i => i.abyss)).toBe(true);
    expect(after.inv.length).toBeLessThanOrEqual(INV_CAP);
  });

  it("худшая копия того же слота переплавляется в осколки, а не гниёт в рюкзаке", () => {
    const s = portal(20, 7);
    let uid = 9000;
    for (const b of ABYSS_BASES) {
      const dup = genAbyssItem(10, ++uid, "mage", 5, b);
      dup.sockets = 0; // без гнёзд — чтобы плавка не зависела от ролла гнёзд
      s.uidSeq = uid;
      s.inv = [...s.inv, dup];
    }
    // Считаем именно хлам: выпавший кусок ложится в рюкзак, поэтому общий
    // размер почти не меняется, а копия заведомо хуже должна исчезнуть.
    const after = killBoss(s, 20, RUN_WAVES, 1);
    const dups = (st: GameState) => st.inv.filter(i => i.abyss && i.ilvl <= 10).length;
    expect(dups(s)).toBe(ABYSS_BASES.length);
    expect(dups(after)).toBeLessThan(dups(s));
    expect(after.shards).toBeGreaterThan(s.shards);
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

describe("поход: акты, награды и гейты вкладок", () => {
  const hero = (level = 1): GameState => {
    const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    return { ...s, hero: { ...s.hero, level } };
  };
  // «Пройден» = босс снят и зона зачищена ACT_DONE_CLEARS раз.
  const clearZones = (s: GameState, zones: number[]): GameState => {
    const bossDone = [...s.bossDone];
    const zoneClears = { ...s.zoneClears };
    for (const z of zones) {
      bossDone[z] = true;
      zoneClears[z] = Math.max(zoneClears[z] || 0, ACT_DONE_CLEARS);
    }
    return { ...s, bossDone, zoneClears, zones: Math.max(s.zones, Math.max(...zones) + 2) };
  };
  const walkCampaign = (s: GameState): GameState => {
    let st = s;
    for (const act of ACTS) st = clearZones(st, act.zones);
    return st;
  };

  it("на старте открыт только первый акт и вечные вкладки", () => {
    const s = hero();
    expect(currentAct(s)).toBe(1);
    expect(actCleared(s, ACTS[0])).toBe(false);
    expect(featureUnlocked(s, "battle")).toBe(true);
    expect(featureUnlocked(s, "chat")).toBe(true);
    expect(featureUnlocked(s, "run")).toBe(false);
    expect(featureUnlocked(s, "prestige")).toBe(false);
  });

  it("закрытый акт сдаётся один раз и выдаёт награду с уровнем-полом", () => {
    const base = clearZones(hero(), ACTS[0].zones);
    expect(actClaimable(base, ACTS[0])).toBe(true);
    const gold = base.hero.gold;
    const after = reducer(base, { type: "CLAIM_ACT", id: ACTS[0].id });
    expect(after.hero.gold).toBe(gold + ACTS[0].reward.gold!);
    expect(after.totals.goldEarned).toBe(base.totals.goldEarned + ACTS[0].reward.gold!);
    expect(after.hero.gems).toBe(base.hero.gems + ACTS[0].reward.gems!);
    expect(after.hero.level).toBe(ACTS[0].levelFloor);
    expect(after.hero.skillPoints).toBe(base.hero.skillPoints + actLevelGain(base, ACTS[0]));
    expect(after.campaign.claimed).toEqual([ACTS[0].id]);
    // Повторная сдача не печатает ни валюту, ни уровни.
    const twice = reducer(after, { type: "CLAIM_ACT", id: ACTS[0].id });
    expect(twice.hero.gold).toBe(after.hero.gold);
    expect(twice.hero.level).toBe(after.hero.level);
    expect(twice.campaign.claimed).toEqual([ACTS[0].id]);
  });

  it("награда не снимает уровень ветерана: пол работает как пол", () => {
    const veteran = clearZones(hero(MAX_HERO_LEVEL), ACTS[0].zones);
    expect(actLevelGain(veteran, ACTS[0])).toBe(0);
    const after = reducer(veteran, { type: "CLAIM_ACT", id: ACTS[0].id });
    expect(after.hero.level).toBe(MAX_HERO_LEVEL);
  });

  it("несданный, но закрытый акт уже открывает вкладки", () => {
    const s = clearZones(clearZones(hero(), ACTS[0].zones), ACTS[1].zones);
    expect(currentAct(s)).toBe(3);
    expect(featureUnlocked(s, "pet")).toBe(true);
    expect(featureUnlocked(s, "atlas")).toBe(false);
  });

  it("пройдённый до конца поход открывает всё и остаётся открытым после престижа", () => {
    let s = walkCampaign(hero(MAX_HERO_LEVEL));
    for (const act of ACTS) s = reducer(s, { type: "CLAIM_ACT", id: act.id });
    expect(clearedActs(s)).toEqual(ACTS.map(a => a.id));
    for (const id of ["bestiary", "pet", "atlas", "run", "portal", "runes", "prestige", "base"]) {
      expect(featureUnlocked(s, id)).toBe(true);
    }
    expect(s.base.unlocked).toBe(true);
    const done = s;
    // Реальный сброс: зоны и зачистки обнуляются, поход — нет.
    const reset = reducer(openAll(done), { type: "PRESTIGE_DO" });
    expect(reset.prestige.count).toBe(done.prestige.count + 1);
    expect(reset.zoneClears).toEqual({});
    expect(reset.bossDone.every(Boolean)).toBe(false);
    expect(currentAct(reset)).toBe(1);
    expect(campaignReach(reset)).toBe(ACTS.length);
    for (const id of ["run", "portal", "prestige", "base"]) {
      expect(featureUnlocked(reset, id)).toBe(true);
    }
  });

  it("старый сейв без похода догоняется по фактическим зачисткам", () => {
    const legacy = { ...hero(), campaign: undefined } as unknown as GameState;
    const migrated = migrateState(legacy)!;
    expect(migrated.campaign.reached).toBe(0);
    expect(migrated.campaign.claimed).toEqual([]);
    expect(migrated.campaign.raidTop).toBe(0);
    expect(migrated.campaign.raid).toBe(0);
    expect(migrated.campaign.passes).toBe(0);

    const veteranLegacy = { ...walkCampaign(hero()), campaign: undefined } as unknown as GameState;
    const veteran = migrateState(veteranLegacy)!;
    expect(veteran.campaign.reached).toBe(ACTS.length);
    expect(featureUnlocked(veteran, "prestige")).toBe(true);
  });

  it("потраченный ветеранский прогресс не закрывает вкладки", () => {
    // Сейв после престижа: зон нет, но Портал глубины 2 и одна капля крови в жизни.
    const spent = {
      ...hero(60),
      campaign: undefined,
      zoneClears: {},
      bossDone: ZONES.map(() => false),
      portalDepth: 2,
      blood: 0,
      totals: { ...hero(60).totals, blood: 1 },
      expeditionDepth: 3,
      atlas: { "core-1": 1 },
      base: { ...hero(60).base, unlocked: true },
      prestige: { ...hero(60).prestige, count: 1 },
    } as unknown as GameState;
    const migrated = migrateState(spent)!;
    for (const id of ["run", "portal", "atlas", "base", "prestige"]) {
      expect(featureUnlocked(migrated, id), id).toBe(true);
    }
    expect(clearedActs(migrated)).toEqual([]);
    expect(currentAct(migrated)).toBe(1);
  });

  it("открытие зоны само ведёт героя вперёд", () => {
    const real = Math.random;
    Math.random = ((seed => () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    })(7)) as unknown as () => number;
    try {
      let s = hero(MAX_HERO_LEVEL);
      s = {
        ...s,
        zones: 1,
        zoneClears: { 0: ZONE_UNLOCK_CLEARS - 1 },
        daily: { ...s.daily, clears: [] },
        battle: { ...s.battle, zone: 0, wave: 10, bossLocked: false },
      };
      for (let i = 0; i < 6000 && s.zones < 2; i++) s = reducer(s, { type: "TICK", dt: 0.1 } as any);
      expect(s.bossDone[0]).toBe(true);
      expect(s.zones).toBe(2);
      // Уровень 80 над mob level 7 — героя пускает вперёд без ручного SET_ZONE.
      expect(s.battle.zone).toBe(1);
    } finally {
      Math.random = real;
    }
  });
});

describe("эндгейм: тир похода, проходка в Бездну и множители", () => {
  const base = (tier: number, top: number, over: Partial<GameState> = {}): GameState => {
    const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    return {
      ...s,
      ...over,
      hero: { ...s.hero, level: MAX_HERO_LEVEL },
      campaign: { ...s.campaign, raidTop: top, raid: tier },
    };
  };
  // Полный проход тира: RAID_ZONE_CLEARS главарей с каждой зоны.
  const walkRaid = (input: GameState): GameState => {
    let st = { ...input };
    for (let zone = 0; zone < ZONES.length; zone++) {
      for (let n = 0; n < RAID_ZONE_CLEARS; n++) {
        st = { ...st, battle: { ...st.battle, zone } };
        raidBossKill(st);
      }
    }
    return st;
  };

  it("тир выше открытого не выбирается, любой доступный — выбирается", () => {
    const s = base(0, 2);
    expect(reducer(s, { type: "SET_RAID", tier: 3 }).campaign.raid).toBe(0);
    const on = reducer(s, { type: "SET_RAID", tier: 2 });
    expect(on.campaign.raid).toBe(2);
    expect(on.campaign.raidZoneKills).toEqual({});
  });

  it("первый проход тира платит очко и открывает следующий", () => {
    const s = base(1, 1);
    const done = walkRaid(s);
    expect(done.campaign.points).toBe(s.campaign.points + RAID_POINTS);
    expect(done.campaign.raidTop).toBe(2);
    expect(done.campaign.raidPaid).toEqual([1]);
    expect(done.campaign.raidZoneKills).toEqual({});
  });

  it("повторный проход того же тира очков не даёт", () => {
    const twice = walkRaid(walkRaid(base(1, 1)));
    expect(twice.campaign.points).toBe(RAID_POINTS);
    expect(twice.campaign.raidPaid).toEqual([1]);
  });

  it("множители тира: тир 1 = база, дальше хп/урон/уровень моба растут", () => {
    expect(raidMods(0)).toEqual({ hp: 1, dmg: 1, gold: 1, lvl: 0, ilvl: 0 });
    expect(raidMods(1).hp).toBe(1);
    expect(raidMods(3).hp).toBeCloseTo(Math.pow(RAID_HP_MULT, 2), 6);
    // Награда растёт медленнее времени боя — в этом смысл выбора тира.
    expect(raidMods(9).gold).toBeLessThanOrEqual(RAID_GOLD_CAP);
    const s = base(5, 5);
    const plain = spawnEnemy(8, 5, false, undefined, 0);
    const raid = spawnEnemy(8, 5, false, undefined, raidTier(s));
    expect(raid.lvl).toBe((plain.lvl ?? 0) + raidMods(5).lvl);
    expect(raid.hp).toBeCloseTo(plain.hp * raidMods(5).hp, 3);
    expect(raid.gold).toBeGreaterThan(plain.gold);
  });

  it("проходка падает с тира ≥2, но не больше суточного лимита", () => {
    const real = Math.random;
    Math.random = () => 0;
    try {
      expect(abyssPassChance(1)).toBe(0);
      expect(abyssPassChance(2)).toBeGreaterThan(0);
      let s = walkRaid(base(2, 2));
      expect(s.campaign.passes).toBe(1);
      s = walkRaid({ ...s, campaign: { ...s.campaign, raid: 3, raidTop: 3 } });
      expect(s.campaign.passToday).toBe(ABYSS_PASS_DAILY_CAP);
      s = walkRaid({ ...s, campaign: { ...s.campaign, raid: 4, raidTop: 4 } });
      expect(s.campaign.passes).toBe(ABYSS_PASS_DAILY_CAP);
    } finally {
      Math.random = real;
    }
  });

  it("Бездна после маршрута стоит проходку и сжигает её на входе", () => {
    const gated = base(1, 1, {
      zones: ZONES.length,
      zoneClears: { [ABYSS_ZONE]: ZONE_UNLOCK_CLEARS },
    });
    expect(abyssNeedsPass({ ...gated, zoneClears: {} })).toBe(false);
    expect(abyssNeedsPass(gated)).toBe(true);
    const withPass = { ...gated, campaign: { ...gated.campaign, passes: 1 } };
    const entered = reducer(withPass, { type: "SET_ZONE", zone: ABYSS_ZONE });
    expect(entered.battle.zone).toBe(ABYSS_ZONE);
    expect(entered.campaign.passes).toBe(0);
    // Пустой склад — тот же вход отвергнут, зона осталась прежней.
    const back = reducer({ ...entered, battle: { ...entered.battle, zone: 0 } }, { type: "SET_ZONE", zone: ABYSS_ZONE });
    expect(back.battle.zone).toBe(0);
    expect(back.campaign.passes).toBe(0);
  });
});

describe("уровень-полюс: вкладки «Ещё» открываются постепенно", () => {
  const hero = (level: number): GameState => {
    const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    return { ...s, hero: { ...s.hero, level } };
  };

  it("первый акт не завален сервисами: лавка, гильдия и дуэли заперты", () => {
    const s = hero(1);
    for (const id of ["shop", "ach", "duel", "guild", "guildboss", "tournament", "battlepass", "social", "event"]) {
      expect(featureUnlocked(s, id), id).toBe(false);
    }
    for (const id of ["campaign", "battle", "hero", "inv", "skills", "more", "quests", "chat", "afk", "opt"]) {
      expect(featureUnlocked(s, id), id).toBe(true);
    }
  });

  it("замок называет тот полюс, который ещё не пройден", () => {
    const s = hero(9);
    expect(featureLockLabel(s, "shop")).toBeNull();
    // Гильдия спущена на пол акта I: на 9-м уровне она уже своя, а вот соцсети ещё нет.
    expect(featureLockLabel(s, "guild")).toBeNull();
    expect(featureLockLabel(s, "social")).toBe("ур. 16");
    // Акт важнее уровня: у закрытой системы сначала называем акт.
    expect(featureLockLabel(s, "portal")).toBe("акт IV");
    expect(featureLockLabel(s, "prestige")).toBe("акт VI");
  });

  it("актные фичи не получают второго замка — сдал акт, получил вкладку", () => {
    for (const act of ACTS) for (const id of act.unlock) {
      expect(FEATURE_LEVELS[id] ?? 0, id).toBe(0);
    }
  });

  it("уровень открывает систему без похода, а поход — без уровня", () => {
    expect(featureUnlocked(hero(FEATURE_LEVELS.guild), "guild")).toBe(true);
    expect(featureUnlocked(hero(FEATURE_LEVELS.shop), "shop")).toBe(true);
    // Рогалик привязан к акту II, чей пол — 15: на 12-м уровне он ещё закрыт.
    const early = hero(12);
    expect(featureUnlocked(early, "run")).toBe(false);
    const cleared = { ...early, bossDone: [true, true, true], zoneClears: { 0: ACT_DONE_CLEARS, 1: ACT_DONE_CLEARS, 2: ACT_DONE_CLEARS } };
    expect(featureUnlocked(cleared, "run")).toBe(true);
  });

  it("пересечение порога само объявляет новую систему", () => {
    expect(newFeatureUnlocks(4, 5)).toEqual(["shop"]);
    expect(newFeatureUnlocks(1, 30)).toEqual(["shop", "ach", "guild", "duel", "event", "battlepass", "social", "guildboss", "tournament"]);
    const gate = FEATURE_LEVELS.shop;
    const s = hero(gate - 1);
    // Один выстрел — гора опыта: проверяется не прокачка, а анонс за порогом.
    let st: GameState = {
      ...s,
      hero: { ...s.hero, level: gate - 1, xp: 0 },
      battle: { ...s.battle, enemy: { ...spawnEnemy(0, 1, false, undefined, 0), hp: 1, maxHp: 1, xp: 5_000_000 } },
    };
    for (let i = 0; i < 40 && st.hero.level < gate; i++) st = reducer(st, { type: "TICK", dt: 0.1 } as never);
    expect(st.hero.level).toBeGreaterThanOrEqual(gate);
    expect(st.toasts.some(t => t.text.includes("Открылось: Лавка"))).toBe(true);
  });

  it("сейв до появления полюса не теряет вкладки, в которых игрок уже жил", () => {
    const legacy = { ...hero(6), campaign: undefined, meta: {} } as unknown as GameState;
    const migrated = migrateState(legacy)!;
    expect(migrated.meta.unlockV).toBe(UNLOCK_SCHEMA);
    for (const id of Object.keys(FEATURE_LEVELS)) {
      expect(featureUnlocked(migrated, id), id).toBe(true);
    }
    // А вот сейв, созданный этим билдом, получает полюс честно: на 6-м уровне гильдии нет.
    const fresh = migrateState(hero(6))!;
    expect(featureUnlocked(fresh, "guild")).toBe(false);
    expect(featureUnlocked(fresh, "shop")).toBe(true);
  });
});

/**
 * Вкладки уже рисуют замок, но dispatch живёт и в консоли, и в чужом сейве.
 * Редьюсер обязан проверять тот же featureUnlocked: иначе «открыть всё» — это
 * одна строка в devtools, а не прогресс.
 */
describe("редьюсер сам держит гейты систем", () => {
  const fresh = (): GameState => {
    const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    return { ...s, hero: { ...s.hero, gold: 1_000_000, gems: 1_000 }, toasts: [] };
  };
  /** Единственное, что имеет право измениться при отказе, — тост и его счётчик. */
  const withoutToasts = (s: GameState) => ({ ...s, toasts: [], toastSeq: 0 });

  const blocked: { a: unknown; name: string }[] = [
    { a: { type: "BUY_SHOP", id: "potion" }, name: "Лавка" },
    { a: { type: "CLAIM_ACH", id: "a1" }, name: "Свершения" },
    { a: { type: "DUEL_SEARCH" }, name: "Дуэли" },
    { a: { type: "CLAIM_SEASON_TIER", idx: 0 }, name: "Ивенты" },
    { a: { type: "BATTLE_PASS_CLAIM_FREE", tier: 1 }, name: "Боевой пропуск" },
    { a: { type: "GUILD_BOSS_START" }, name: "Босс ГВ" },
    { a: { type: "TOURNAMENT_CLAIM_TIER", index: 1 }, name: "Турнир" },
    { a: { type: "SOCIAL_INVITE_FRIEND", friendId: "friend", gems: 0 }, name: "Соцсети" },
    { a: { type: "CRAFT", id: CRAFT_RECIPES[0].id }, name: "Крафт" },
    { a: { type: "BESTIARY_CLAIM", mobKey: "шляп" }, name: "Бестиарий" },
    { a: { type: "PET_UNLOCK", petId: PETS[0].id }, name: "Питомец" },
    { a: { type: "JOURNAL_CLAIM", id: "t1" }, name: "Летопись" },
    { a: { type: "PARTY_START", tier: 1 }, name: "Пати" },
    { a: { type: "START_RUN", kind: "exp" }, name: "Рогалик" },
    { a: { type: "ATLAS_UP", id: "d1" }, name: "Атлас" },
    { a: { type: "RUNE_INSERT", gearUid: 1, slotIndex: 0, runeId: Object.keys(RUNES)[0], tier: 1 }, name: "Руны" },
    { a: { type: "BASE_COLLECT" }, name: "База" },
    { a: { type: "PRESTIGE_DO" }, name: "Престиж" },
  ];

  it("действие из закрытой системы не меняет ничего, кроме тоста с причиной", () => {
    const s = fresh();
    for (const { a, name } of blocked) {
      const next = reducer(s, a as never);
      const warn = next.toasts.find(t => t.kind === "warn");
      expect(warn?.text, JSON.stringify(a)).toContain(`«${name}» ещё закрыта`);
      expect(withoutToasts(next), JSON.stringify(a)).toEqual(withoutToasts(s));
    }
  });

  it("тот же запрос после разблокировки проходит", () => {
    const s = fresh();
    const open = { ...s, hero: { ...s.hero, level: 30 } };
    const bought = reducer(openAll(open), { type: "BUY_SHOP", id: "potion" });
    expect(bought.hero.gold).toBeLessThan(open.hero.gold);
    expect(bought.hero.potions).toBeGreaterThan(open.hero.potions);
  });

  it("замок не держит в заложниках то, что уже запущено", () => {
    const s = fresh();
    // «Рогалик» заперт актом II, но начатый забег можно бросить в любой момент.
    const stuck: GameState = { ...s, run: { ...s.run, active: true, kind: "exp" } };
    const left = reducer(stuck, { type: "ABANDON_RUN" });
    expect(left.run.active).toBe(false);
    expect(left.toasts.some(t => t.text.includes("ещё закрыта"))).toBe(false);
  });
});

describe("яд: одна тварь — один таймер", () => {
  const archer = (patch?: Partial<GameState["battle"]>): GameState => {
    const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "archer", name: "Тест" });
    return {
      ...s,
      hero: { ...s.hero, level: 10 },
      skills: { ...s.skills, poison: 1 },
      battle: {
        ...s.battle,
        enemy: { ...spawnEnemy(0, 1, false, undefined, 0), hp: 1e9, maxHp: 1e9 },
        cds: { triple: 99, poison: 0, rain: 99 },
        ...patch,
      },
    };
  };

  it("каст по активному яду не продлевает его", () => {
    let st = archer();
    st = reducer(st, { type: "CAST", id: "poison" });
    expect(st.battle.dotT).toBe(POISON_T);
    for (let i = 0; i < 30; i++) st = reducer(st, { type: "TICK", dt: 0.1 });
    const left = st.battle.dotT;
    expect(left).toBeLessThan(POISON_T);
    st = { ...st, battle: { ...st.battle, cds: { ...st.battle.cds, poison: 0 } } };
    st = reducer(st, { type: "CAST", id: "poison" });
    expect(st.battle.dotT).toBeCloseTo(left, 5);
  });

  it("пассивная отрава не обновляется каждым ударом", () => {
    const s = archer({ dotT: 4, dotDps: 100_000 });
    let st: GameState = { ...s, passives: { ...s.passives, venomcraft: 10 } };
    expect(getStats(st).dotPct).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) st = reducer(st, { type: "TICK", dt: 0.1 });
    // Секунда боя и десятки ударов: таймер счёл секунды, а не прыгнул обратно к 5.
    expect(st.battle.dotT).toBeCloseTo(3, 5);
    expect(st.battle.dotDps).toBe(100_000);
  });

  it("на чистой тваре яд садится снова", () => {
    const s = archer({ dotT: 0.05, heroT: 0.99 });
    const st = reducer({ ...s, passives: { ...s.passives, venomcraft: 10 } }, { type: "TICK", dt: 0.1 });
    expect(st.battle.dotT).toBe(POISON_T);
  });

  it("смерть твары обнуляет яд: у следующей — свой таймер", () => {
    const dying = archer({
      dotT: 4, dotDps: 100_000, heroT: 1,
      // КД яда замотан: иначе авто-каст в этом же тике повесил бы яд на новую тварь,
      // и проверить именно сброс таймера было бы нельзя.
      cds: { triple: 99, poison: 99, rain: 99 },
      enemy: { ...spawnEnemy(0, 1, false, undefined, 0), hp: 1, maxHp: 100 },
    });
    const st = reducer(dying, { type: "TICK", dt: 0.1 });
    expect(st.battle.wave).toBe(2);
    expect(st.battle.dotT).toBe(0);
    expect(st.battle.dotDps).toBe(0);
    expect(st.battle.enemy!.hp).toBeGreaterThan(0);
  });
});

describe("ферма: за тик гибнет одна волна", () => {
  // Ощущение «сильный скилл забрал сразу следующих мобов» рождалось в редьюсере:
  // killEnemy тут же спавнит новую тварь, и остаток тика — автоатака из накопленного
  // heroT, яд, скил на готовом КД — дожимал уже её. Замер до правки: при dt=2 с
  // каждой новой волны съедалось до 66.9% здоровья (61 369 хп), при dt=0.5 один тик
  // убивал две волны. Граница sameKillWindow() в tickBattle это закрывает.
  const farm = (lvl: number, dmg: number, as: number): GameState => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = {
      ...s,
      hero: { ...s.hero, level: lvl },
      activity: { ...s.activity, lastClaimDate: todayStr() },
      modal: null,
    };
    s.equip.weapon = {
      ...s.equip.weapon!, uid: 999, name: "Меч", base: "weapon", icon: "sword",
      rarity: 5, ilvl: lvl, mods: [], sockets: 0, sell: 1, stats: { dmg, as },
    } as GameState["equip"]["weapon"];
    return s;
  };

  it("убийство закрывает тик: следующая волна встречает героя полным здоровьем", () => {
    let s = farm(83, 40_000, 3);
    // Волна умирает с первого удара, а в остатке тика ещё полтора удара и скил.
    s = { ...s, battle: { ...s.battle, enemy: { ...spawnEnemy(0, 1), hp: 1, maxHp: 1 } } };
    const r = reducer(s, { type: "TICK", dt: 0.5 });
    expect(r.totals.kills - s.totals.kills).toBe(1);
    expect(r.battle.enemy!.hp).toBe(r.battle.enemy!.maxHp);
  });

  it("на лаге в две секунды за тик падает не больше одной волны", () => {
    // Кадр в редьюсере и так режется до 0.5 с, здесь потолок вдвое больше:
    // граница должна держать при любом размере тика.
    let s = farm(83, 40_000, 3);
    s = { ...s, battle: { ...s.battle, enemy: { ...spawnEnemy(0, 1), hp: 1, maxHp: 1 } } };
    let killed = 0;
    for (let i = 0; i < 200; i++) {
      const before = s.totals.kills;
      const r = reducer(s, { type: "TICK", dt: 2 });
      expect(r.totals.kills - before).toBeLessThanOrEqual(1);
      if (r.totals.kills > before && r.battle.enemy) {
        killed++;
        expect(r.battle.enemy.hp).toBe(r.battle.enemy.maxHp);
      }
      s = r;
    }
    expect(killed).toBeGreaterThan(1);
  });

  it("страж на волне отбитого босса помечен элитой", () => {
    // На нём держится зелёный шар: без флага у сцены не было бы способа
    // отличить стража от обычной твари — боссом он уже не считается.
    expect(spawnEnemy(0, 10, true).elite).toBe(true);
    expect(spawnEnemy(0, 10, true).boss).toBe(false);
    expect(spawnEnemy(0, 10, false).elite).toBe(false);
    expect(spawnEnemy(0, 10, false).boss).toBe(true);
    expect(spawnEnemy(0, 7, true).elite).toBe(false);
  });
});

describe("опыт на потолке уровней: Путь не должен умирать", () => {
  it("на капе «перерост» зоны режет опыт мягче, чем ниже капа", () => {
    // Зоны кампании заканчиваются 49-м уровнем мобов, а кап — 80-й: без
    // PATH_XP_KEEP ветеран получал 8% опыта ровно там, где растёт только Путь.
    expect(xpLevelCut(MAX_HERO_LEVEL, ZONE_MOB_LEVEL[8])).toBeCloseTo(PATH_XP_KEEP, 5);
    expect(xpLevelCut(MAX_HERO_LEVEL - 1, ZONE_MOB_LEVEL[8])).toBe(XP_LEVEL_FLOOR);
    expect(xpLevelCut(20, 40)).toBe(1);
  });
});

describe("анти-чит на стороне клиента: сейв не должен печатать игру", () => {
  it("SELL игнорирует нарисованное поле sell", () => {
    const save = newGame() as any;
    save.hero.gold = 0;
    save.inv = [{ uid: 777, base: "ring", name: "Фальшивая legenda", rarity: 5, ilvl: 200, stats: {}, sell: 1e12 }];
    const migrated = migrateState(save);
    const sold = reducer(migrated, { type: "SELL", uid: 777 } as any);
    // Потолок = формула × FLAT_CAP_MARGIN: печать золота выключена, честная цена осталась.
    expect(sold.hero.gold).toBeGreaterThan(100);
    expect(sold.hero.gold).toBeLessThan(50_000);
  });

  it("migrateState режет уровень, билды и поле боя", () => {
    const save = newGame() as any;
    save.hero = { ...save.hero, level: 999, skillPoints: 1e6, potions: 1e6 };
    save.battle = { ...save.battle, zone: 9999, wave: 1e6 };
    save.slotLevel = Object.fromEntries(SLOTS.map(sl => [sl, 1e6]));
    save.passives = { power: 1000, unknown_tree: 50 };
    const s = migrateState(save);
    expect(s.hero.level).toBe(MAX_HERO_LEVEL);
    expect(s.hero.skillPoints).toBeLessThanOrEqual(MAX_HERO_LEVEL);
    expect(s.hero.potions).toBe(POTION_CAP);
    expect(s.battle.zone).toBe(ZONES.length - 1);
    expect(s.battle.wave).toBe(FARM_LOOP_END_ABYSS);
    expect(Math.max(...SLOTS.map(sl => s.slotLevel[sl]))).toBe(SLOT_UP_MAX);
    expect(s.passives.power).toBeLessThanOrEqual(20);
    expect(s.passives.unknown_tree).toBeUndefined();
  });

  it("потолок флэта не трогает честный дроп и режет подделку", () => {
    const legit = genAbyssItem(200, 5, "mage", 20);
    const kept = migrateState({ ...newGame(), inv: [legit] } as any).inv[0];
    // Гнёзда миграция раздаёт случайно, поэтому сверяем то, что детерминировано.
    expect(kept.stats).toEqual(legit.stats);
    expect(kept.rarity).toBe(legit.rarity);
    expect(kept.ilvl).toBe(legit.ilvl);
    expect(kept.sell).toBe(legit.sell);
    const fake = { ...legit, stats: { ...legit.stats, dmg: 1e12, armor: 1e12 } };
    const clamped = migrateState({ ...newGame(), inv: [fake] } as any).inv[0];
    expect(clamped.stats.dmg).toBeLessThan(1e6);
    expect(clamped.stats.armor).toBeLessThan(1e6);
    expect(getStats(migrateState({ ...newGame(), equip: { ...newGame().equip, weapon: fake } } as any)).dps).toBeLessThan(1e6);
  });

  it("билды из чужого сейва не добавляют больше PASSIVES[].max", () => {
    const base = getStats(newGame()).dps;
    const cheated = migrateState({ ...newGame(), passives: { power: 1000 } } as any);
    expect(cheated.passives.power).toBe(10);
    expect(getStats(cheated).dps).toBeCloseTo(getStats({ ...newGame(), passives: { power: 10 } } as any).dps, 3);
    expect(getStats(cheated).dps).toBeGreaterThan(base);
  });
});
