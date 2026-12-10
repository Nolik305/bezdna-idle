import { describe, expect, it } from "vitest";
import { duelSnapshot, emptyCampaign, getStats, newGame, reducer } from "./logic";
import { FEATURE_NAMES } from "./data";
import { applyDuel, duelReward, PLACEMENT_MATCHES, STREAK_STEP } from "./rating";
import { duelSeed, resolveDuel } from "./duelSim";
import type { GameState, RatedDuel } from "./types";

/**
 * Клиентская половина рейтингового боя. Сервер приносит уже решённый поединок,
 * поэтому здесь проверяется главное: цифры на экране берутся из ответа, а не из
 * того, что успеет накликать игрок, и ни один действия клиента не может двинуть MMR.
 */

const openAll = (s: GameState): GameState => ({
  ...s,
  campaign: emptyCampaign({ ...s.campaign, opened: Object.keys(FEATURE_NAMES) }),
});

const hero = (level: number, name: string): GameState => {
  const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name });
  s.hero.level = level;
  s.hero.hp = getStats(s).maxHp;
  return s;
};

const ME = 1000;
const FOE_MMR = 1120;

/** Развязка как от сервера: сим, elo, награда — всё по тем же модулям. */
function serverDuel(me: GameState, opts: { placementLeft?: number; streak?: number; foeLevel?: number } = {}): RatedDuel {
  const foe = hero(opts.foeLevel ?? 5, "Соперник");
  const fighters: [any, any] = [duelSnapshot(me), duelSnapshot(foe)];
  const sim = resolveDuel(fighters[0], fighters[1], duelSeed("test:duel"), { maxSecs: 60 });
  const won = sim.winner === 0;
  const out = applyDuel({ mmr: ME, placementLeft: opts.placementLeft ?? 0, streak: opts.streak ?? 0 }, FOE_MMR, won);
  return {
    won,
    delta: out.delta,
    mmr: out.mmr,
    place: 7,
    streak: out.streak,
    bestStreak: Math.max(0, out.streak),
    placementLeft: out.placementLeft,
    provisional: out.provisional,
    season: "2026-11",
    reward: duelReward(won, out.mmr, out.streak),
    result: sim,
    fighters,
    foe: { id: 501, name: foe.hero.name, mmr: out.mmr, before: FOE_MMR, after: out.mmr },
  };
}

const searching = () => reducer(openAll(hero(30, "Я")), { type: "DUEL_SEARCH" });

describe("рейтинговый бой в клиенте", () => {
  it("бой из search ставит серверные цифры и списывает жетон", () => {
    let s = searching();
    expect(s.duel.state).toBe("search");
    expect(s.duel.tokens).toBe(2);
    const duel = serverDuel(s);
    const gold0 = s.hero.gold;
    const earned0 = s.totals.goldEarned;
    s = reducer(s, { type: "DUEL_RESOLVED", duel });
    expect(s.duel.rated).toBe(true);
    expect(s.duel.state).toBe("confirm");
    expect(s.duel.mmr).toBe(duel.mmr);
    expect(s.duel.delta).toBe(duel.delta);
    expect(s.duel.place).toBe(7);
    expect(s.duel.streak).toBe(duel.streak);
    expect(s.duel.wins + s.duel.losses).toBe(1);
    expect(s.duel.reward).toBe(duel.reward.gold);
    expect(s.hero.gold - gold0).toBe(duel.reward.gold);
    expect(s.totals.goldEarned - earned0).toBe(duel.reward.gold);
    expect(s.tournament.duels).toBe(1);
    expect(s.tournament.points).toBeGreaterThan(0);
  });

  it("соперник берётся из снимка сервера, а не из генератора", () => {
    let s = searching();
    const duel = serverDuel(s, { foeLevel: 12 });
    s = reducer(s, { type: "DUEL_RESOLVED", duel });
    expect(s.duel.foe?.name).toBe("Соперник");
    expect(s.duel.foe?.isBot).toBe(false);
    expect(s.duel.foe?.serverId).toBe(501);
    expect(s.duel.foe?.maxHp).toBe(duel.fighters[1].maxHp);
    expect(s.duel.foe?.mmr).toBe(FOE_MMR);
  });

  it("вне поиска развязка не принимается", () => {
    const s = openAll(hero(30, "Я"));
    expect(reducer(s, { type: "DUEL_RESOLVED", duel: serverDuel(s) })).toBe(s);
  });

  it("калибровочный бой помечен provisional и тратит попытку", () => {
    let s = searching();
    const duel = serverDuel(s, { placementLeft: PLACEMENT_MATCHES });
    s = reducer(s, { type: "DUEL_RESOLVED", duel });
    expect(s.duel.provisional).toBe(true);
    expect(s.duel.placementLeft).toBe(PLACEMENT_MATCHES - 1);
    expect(Math.abs(s.duel.delta)).toBeGreaterThan(20);
  });

  it("жетон за серию возвращается серверной наградой", () => {
    let s = searching();
    s = { ...s, duel: { ...s.duel, tokens: 0 } };
    const duel = serverDuel(s, { streak: STREAK_STEP - 1 });
    s = reducer(s, { type: "DUEL_RESOLVED", duel });
    expect(duel.reward.tokens).toBe(duel.won ? 1 : 0);
    if (duel.won) expect(s.duel.tokens).toBe(1);
  });

  it("клиент не может ни задать MMR, ни отменить решение", () => {
    let s = searching();
    const duel = serverDuel(s);
    s = reducer(s, { type: "DUEL_RESOLVED", duel });
    // Действия, которым мы научились в старой версии, больше не в алфавите.
    expect(reducer(s, { type: "DUEL_MMR_SET", mmr: 999999 } as any)).toBe(s);
    expect(reducer(s, { type: "DUEL_RESULT", win: true } as any)).toBe(s);
    expect(reducer(s, { type: "DUEL_FOUND", opponent: null })).toBe(s);
    const before = { mmr: s.duel.mmr, delta: s.duel.delta, gold: s.hero.gold };
    s = reducer(s, { type: "DUEL_CONFIRM" });
    s = reducer(s, { type: "DUEL_SKIP" });
    expect(s.duel.mmr).toBe(before.mmr);
    expect(s.duel.delta).toBe(before.delta);
    expect(s.hero.gold).toBe(before.gold);
  });
});

describe("проигрывание серверной записи", () => {
  const inFight = () => {
    let s = searching();
    s = reducer(s, { type: "DUEL_RESOLVED", duel: serverDuel(s) });
    return reducer(s, { type: "DUEL_CONFIRM" });
  };

  it("руки не двигают счёт: скилы в рейтинговом бою игнорируются", () => {
    let s = inFight();
    expect(s.duel.state).toBe("fight");
    const snap = JSON.stringify(s.duel);
    for (const id of ["fireball", "frost", "arcane", "meteor"]) s = reducer(s, { type: "DUEL_CAST", id } as any);
    s = reducer(s, { type: "TICK", dt: 0.1 });
    expect(JSON.stringify({ ...s.duel, replayT: 0, heroHp: 0, foe: null, fx: [], log: [], skillFx: [] }))
      .toBe(JSON.stringify({ ...JSON.parse(snap), replayT: 0, heroHp: 0, foe: null, fx: [], log: [], skillFx: [] }));
  });

  it("полосы едут по дорожке сима", () => {
    let s = inFight();
    const sim = s.duel.replay!;
    s = reducer(s, { type: "TICK", dt: 1 });
    expect(s.duel.replayT).toBeCloseTo(1, 6);
    expect(s.duel.foe!.hp).toBeLessThan(sim.trace[sim.trace.length - 1].hp[1] + sim.trace[0].hp[1]);
    expect(s.duel.state).toBe("fight");
  });

  it("доигрывание до конца ничего не доначисляет", () => {
    let s = inFight();
    // Золото за фарм капает и во время боя, поэтому сравниваем только счёт боя.
    const before = { reward: s.duel.reward, gems: s.hero.gems, mmr: s.duel.mmr, delta: s.duel.delta,
      tokens: s.duel.tokens, duels: s.tournament.duels, wins: s.duel.wins, losses: s.duel.losses };
    const total = s.duel.replay!.secs + 1;
    for (let t = 0; t < total; t += 0.5) s = reducer(s, { type: "TICK", dt: 0.5 });
    expect(s.duel.state).toBe("result");
    expect(s.duel.reward).toBe(before.reward);
    expect(s.hero.gems).toBe(before.gems);
    expect(s.duel.tokens).toBe(before.tokens);
    expect(s.duel.mmr).toBe(before.mmr);
    expect(s.duel.delta).toBe(before.delta);
    expect(s.duel.wins).toBe(before.wins);
    expect(s.duel.losses).toBe(before.losses);
    expect(s.tournament.duels).toBe(before.duels);
    expect(s.duel.replayT).toBeGreaterThan(s.duel.replay!.secs);
  });

  it("промотка ведёт сразу к итогу", () => {
    let s = inFight();
    s = reducer(s, { type: "DUEL_SKIP" });
    expect(s.duel.state).toBe("result");
    expect(s.duel.replayT).toBeGreaterThan(s.duel.replay!.secs);
    // Спарринг промотать нельзя — там счёт ещё живой.
    let p = reducer(openAll(hero(30, "Я")), { type: "DUEL_SEARCH" });
    p = reducer(p, { type: "DUEL_FOUND" });
    p = reducer(p, { type: "DUEL_CONFIRM" });
    expect(reducer(p, { type: "DUEL_SKIP" })).toBe(p);
  });

  it("выход в лобби чистит запись", () => {
    let s = inFight();
    s = reducer(s, { type: "DUEL_CLOSE" });
    expect(s.duel.state).toBe("idle");
    expect(s.duel.rated).toBe(false);
    expect(s.duel.replay).toBeNull();
    expect(s.duel.fighters).toBeNull();
    expect(s.duel.foe).toBeNull();
  });
});

describe("статистика арены и письма", () => {
  it("DUEL_STATS правит только цифры рейтинга", () => {
    const s = openAll(hero(30, "Я"));
    const gold = s.hero.gold;
    const next = reducer(s, { type: "DUEL_STATS", mmr: 1440, place: 12, streak: 3, bestStreak: 7, placementLeft: 0, duelsToday: 4 });
    expect(next.duel).toMatchObject({ mmr: 1440, place: 12, streak: 3, bestStreak: 7, duelsToday: 4 });
    expect(next.hero.gold).toBe(gold);
    expect(next.tournament).toBe(s.tournament);
  });

  it("сезонный конверт с золотом и кристаллами зачитывается", () => {
    const s = openAll(hero(30, "Я"));
    const before = { gold: s.hero.gold, gems: s.hero.gems };
    const next = reducer(s, {
      type: "INBOX_ADD",
      items: [{ kind: "season_prize", season: "2026-10", place: 3, title: "Призёр сезона", gold: 36000, gems: 50, rank: "Чемпион" }],
    });
    expect(next.hero.gold - before.gold).toBe(36000);
    expect(next.hero.gems - before.gems).toBe(50);
    expect(next.totals.goldEarned - s.totals.goldEarned).toBe(36000);
    expect(next.inv).toEqual(s.inv);
  });

  it("предмет из письма идёт в рюкзак, а не в золото", () => {
    const s = openAll(hero(30, "Я"));
    const item = { uid: 4242, name: "Клинок", slot: "weapon", rarity: 2, ilvl: 10, sell: 50, stats: {}, sets: [] } as any;
    const next = reducer(s, { type: "INBOX_ADD", items: [item] });
    expect(next.inv.some(i => i.uid === 4242)).toBe(true);
    expect(next.hero.gold).toBe(s.hero.gold);
  });

  it("пустое письмо не трогает состояние", () => {
    const s = openAll(hero(30, "Я"));
    expect(reducer(s, { type: "INBOX_ADD", items: [] })).toBe(s);
  });
});
