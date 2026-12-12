import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAIN, CHAIN_ACT_STEPS, CONTRACT_BOARD_BONUS, CONTRACT_DAILY_COUNT, CONTRACT_POOL, CONTRACT_WEEK_BONUS,
  CONTRACT_WEEKLY_COUNT, DAILIES, FEATURE_NAMES,
} from "./data";
import {
  boardOf, campaignReach, chainStep, drawContracts, emptyCampaign, getMetric, migrateState,
  newGame, reducer, todayStr, weekKey,
} from "./logic";
import type { GameState } from "./types";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T10:00:00Z"));
  // Сид доски берётся из Math.random при создании персонажа: фиксируем, чтобы
  // тесты про «другой сид — другой набор» читались как детерминированные.
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Всё открыто и ярус высокий — чтобы пул не резался гейтами и ярусами. */
const opened = (s: GameState, reached = 6): GameState => ({
  ...s,
  campaign: emptyCampaign({ ...s.campaign, opened: Object.keys(FEATURE_NAMES), reached }),
  hero: { ...s.hero, level: 40 },
});

/** Все счётчики досок завышены: контракт можно забрать, не играя час. */
const fed = (s: GameState): GameState => ({
  ...s,
  daily: {
    ...s.daily, kills: 9_999, bosses: 99, gold: 9_999_999, resources: 9_999,
    items: 999, duels: 99, forge: 99, craft: 99, party: 99, portal: 99,
    expRuns: 99, clears: [1, 2, 3, 4, 5], bloodFarm: 99,
  },
  weekly: { ...s.weekly, kills: 99_999, bosses: 999, gold: 99_999_999, resources: 99_999, items: 9_999, duels: 99, forge: 99, craft: 99, party: 99, portal: 99, expRuns: 999 },
});

describe("доска контрактов: ротация", () => {
  it("один день и один сид дают один и тот же набор", () => {
    const s = opened(newGame());
    const a = drawContracts(s, "daily", "2026-12-11");
    const b = drawContracts(s, "daily", "2026-12-11");
    expect(a).toEqual(b);
    expect(a).toHaveLength(CONTRACT_DAILY_COUNT);
  });

  it("наборы разных сидов не сливаются в один", () => {
    const boards = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const s = opened(newGame());
      s.contractSeed = seed;
      boards.add(drawContracts(s, "daily", "2026-12-11").join(","));
    }
    expect(boards.size).toBeGreaterThan(1);
  });

  it("выбирает только из доступного пула и не больше Count", () => {
    const s = opened(newGame());
    const daily = drawContracts(s, "daily", "2026-12-11");
    const weekly = drawContracts(s, "weekly", weekKey());
    expect(new Set(daily).size).toBe(daily.length);
    expect(new Set(weekly).size).toBe(weekly.length);
    for (const id of [...daily, ...weekly]) {
      const def = CONTRACT_POOL.find(c => c.id === id);
      expect(def).toBeDefined();
      expect(!def!.need || FEATURE_NAMES[def!.need!]).toBeTruthy();
    }
  });
});

describe("доска контрактов: ярус и гейты", () => {
  it("первый акт не обещает Портал и Пати", () => {
    const s = opened(newGame(), 0);
    s.hero.level = 1;
    s.campaign.opened = [];
    const board = drawContracts(s, "daily", "2026-12-11").map(id => CONTRACT_POOL.find(c => c.id === id)!);
    expect(board.length).toBeGreaterThan(0);
    for (const c of board) {
      expect(c.tier).toBe(1);
      expect(c.need).toBeFalsy();
    }
    expect(campaignReach(s)).toBe(0);
  });

  it("четвёртый акт открывает третий ярус", () => {
    const s = opened(newGame(), 4);
    const pool = CONTRACT_POOL.filter(c => c.period === "daily" && c.tier === 3);
    expect(pool.length).toBeGreaterThan(0);
    let sawTier3 = false;
    for (let seed = 1; seed <= 20 && !sawTier3; seed++) {
      s.contractSeed = seed;
      sawTier3 = drawContracts(s, "daily", "2026-12-11").some(id => CONTRACT_POOL.find(c => c.id === id)!.tier === 3);
    }
    expect(sawTier3).toBe(true);
  });

  it("контракт на дуэли не выпадает, пока дуэли не открыты по уровню", () => {
    const s = opened(newGame(), 4);
    s.campaign.opened = [];
    s.hero.level = 5; // ярус высокий, но FEATURE_LEVELS.duel = 10
    expect(campaignReach(s)).toBe(4);
    let sawDuel = false;
    for (let seed = 1; seed <= 20 && !sawDuel; seed++) {
      s.contractSeed = seed;
      sawDuel = drawContracts(s, "daily", "2026-12-11").includes("c_duel2");
    }
    expect(sawDuel).toBe(false);
  });
});

describe("доска контрактов: стабильность внутри дня", () => {
  it("открытый акт посреди дня не перетасовывает доску", () => {
    const s = opened(newGame(), 0);
    const before = boardOf(s, "daily");
    const grown = opened(s, 4);
    expect(boardOf(grown, "daily").map(c => c.id)).toEqual(before.map(c => c.id));
  });

  it("старый сейв без доски получает набор при миграции", () => {
    const s = newGame();
    delete s.daily.contracts;
    delete s.weekly.contracts;
    const m = migrateState(s);
    expect(m.daily.contracts?.length).toBeGreaterThan(0);
    expect(m.weekly.contracts?.length).toBeGreaterThan(0);
  });

  it("доска старого сейва рисуется по догнанному ярусу, а не по записьному", () => {
    // Сейв помнит reached = 0, но герой давно перерос первый акт: миграция ставит
    // шаг цепочки по уровню (chainStartStep), и syncCampaignReach поднимает ярус
    // уже в миграции. Если доска тянулась бы раньше — все наборы подряд остались
    // бы первого яруса, и ветеран получил бы детскую доску на день.
    const act5 = CHAIN.findIndex(q => q.act === 5);
    let sawUpper = false;
    for (let seed = 1; seed <= 30 && !sawUpper; seed++) {
      const s = newGame();
      s.contractSeed = seed;
      // Уровень — пол первого шага пятого акта: цепочка встаёт на него, четвёртый
      // акт закрыт, пятый ещё нет.
      s.hero.level = CHAIN[act5].level;
      s.campaign = emptyCampaign({ ...s.campaign, reached: 0 });
      // Поля цепочки в сейве того времени не было вовсе: миграция ставит шаг по
      // уровню героя, а не по записи.
      delete (s as unknown as Partial<GameState>).chain;
      delete s.daily.contracts;
      const m = migrateState(s);
      const step = chainStep(m);
      expect(step).toBeGreaterThanOrEqual(CHAIN_ACT_STEPS[4]);
      expect(step).toBeLessThan(CHAIN_ACT_STEPS[5]);
      expect(campaignReach(m)).toBe(4);
      sawUpper = boardOf(m, "daily").some(c => c.tier >= 2);
    }
    expect(sawUpper).toBe(true);
  });

  it("новый день рисует доску заново и чистит заборы", () => {
    const s = fed(opened(newGame()));
    const yesterday = boardOf(s, "daily").map(c => c.id);
    s.daily.claimed = [...yesterday];
    s.daily.date = "2026-12-10";
    vi.setSystemTime(new Date("2026-12-11T00:00:01Z"));
    const next = reducer(s, { type: "TICK", dt: 0 });
    expect(next.daily.date).toBe(todayStr());
    expect(next.daily.claimed).toEqual([]);
    expect(next.daily.contracts?.length).toBeGreaterThan(0);
  });
});

describe("доска контрактов: выдача наград", () => {
  it("контракт платит один раз", () => {
    const s = fed(opened(newGame()));
    const [first] = boardOf(s, "daily");
    const gems0 = s.hero.gems;
    const gold0 = s.hero.gold;
    const one = reducer(s, { type: "CLAIM_CONTRACT", id: first.id, period: "daily" });
    expect(one.daily.claimed).toContain(first.id);
    expect(one.hero.gold).toBe(gold0 + (first.reward.gold ?? 0));
    expect(one.hero.gems).toBe(gems0 + (first.reward.gems ?? 0));
    const two = reducer(one, { type: "CLAIM_CONTRACT", id: first.id, period: "daily" });
    expect(two).toBe(one);
  });

  it("чужой контракт чужого периода не забирается", () => {
    const s = fed(opened(newGame()));
    const weeklyOnly = CONTRACT_POOL.find(c => c.period === "weekly")!;
    const after = reducer(s, { type: "CLAIM_CONTRACT", id: weeklyOnly.id, period: "daily" });
    expect(after).toBe(s);
  });

  it("невыполненный контракт не платит", () => {
    const s = opened(newGame());
    const [first] = boardOf(s, "daily");
    expect(getMetric(s, first.metric)).toBeLessThan(first.target);
    expect(reducer(s, { type: "CLAIM_CONTRACT", id: first.id, period: "daily" })).toBe(s);
  });

  it("бонус за всю доску приходит ровно один раз и на последнем контракте", () => {
    const s = fed(opened(newGame()));
    const board = boardOf(s, "daily");
    expect(board.length).toBe(CONTRACT_DAILY_COUNT);
    let cur = s;
    let gems = s.hero.gems;
    let shards = s.shards ?? 0;
    board.forEach((c, i) => {
      cur = reducer(cur, { type: "CLAIM_CONTRACT", id: c.id, period: "daily" });
      const last = i === board.length - 1;
      const expectGems = (c.reward.gems ?? 0) + (last ? CONTRACT_BOARD_BONUS.gems ?? 0 : 0);
      const expectShards = (c.reward.shards ?? 0) + (last ? CONTRACT_BOARD_BONUS.shards ?? 0 : 0);
      expect(cur.hero.gems - gems).toBe(expectGems);
      expect((cur.shards ?? 0) - shards).toBe(expectShards);
      gems = cur.hero.gems;
      shards = cur.shards ?? 0;
    });
    expect(cur.daily.claimed).toHaveLength(CONTRACT_DAILY_COUNT);
    expect(cur.toasts.some(t => t.text.includes("доска закрыта"))).toBe(true);
  });

  it("недельная доска платит бонус недели", () => {
    const s = fed(opened(newGame()));
    const board = boardOf(s, "weekly");
    let cur = s;
    for (const c of board) cur = reducer(cur, { type: "CLAIM_CONTRACT", id: c.id, period: "weekly" });
    expect(cur.weekly.claimed).toHaveLength(board.length);
    expect(cur.toasts.some(t => t.text.includes("доска закрыта"))).toBe(true);
    expect(CONTRACT_WEEK_BONUS.gems).toBeGreaterThan(0);
  });
});

describe("доска контрактов: бюджет наград", () => {
  it("золото дня ограничено и не является главной наградой доски", () => {
    const dailyGold = DAILIES.reduce((sum, q) => sum + (q.reward.gold ?? 0), 0);
    const best = CONTRACT_POOL.filter(c => c.period === "daily")
      .map(c => c.reward.gold ?? 0).sort((a, b) => b - a);
    const worstDay = best.slice(0, CONTRACT_DAILY_COUNT).reduce((sum, g) => sum + g, 0);
    // Контракты платят больше ежедневок — иначе они бессмысленны, — но четвёрка
    // не открывает новый кошелёк за вечер, а бонус за доску золотом не платит вовсе.
    expect(worstDay).toBeGreaterThan(dailyGold);
    expect(worstDay).toBeLessThanOrEqual(10_000);
    expect(CONTRACT_BOARD_BONUS.gold ?? 0).toBe(0);
  });

  it("платит прогрессией, а не только золотом", () => {
    const withShards = CONTRACT_POOL.filter(c => c.reward.shards).length;
    const withGold = CONTRACT_POOL.filter(c => c.reward.gold).length;
    expect(withShards).toBeGreaterThan(withGold);
    expect(withShards).toBeGreaterThan(8);
  });

  it("каждый контракт доски достижим своими счётчиками", () => {
    for (const c of CONTRACT_POOL) {
      const s = fed(opened(newGame(), 6));
      expect(getMetric(s, c.metric)).toBeGreaterThanOrEqual(c.target);
    }
  });
});