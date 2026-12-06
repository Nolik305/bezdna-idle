import { describe, expect, it } from "vitest";
import { newGame, reducer, migrateState, getStats, spawnRunEnemy } from "./logic";
import { EXP_DAILY_FULL } from "./data";
import type { GameState, GuildBossS } from "./types";

const tick = (s: GameState, dt = 0.1) => reducer(s, { type: "TICK", dt });
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Игрок 60 уровня с активным рейдом гильдбосса. */
function raid(level = 60): GameState {
  let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
  s = reducer(s, { type: "CLAIM_ACTIVITY" });
  // Предмет этих тестов — механика рейда, а не его гейт (24-й уровень):
  // открываем систему флагом, чтобы слабый герой оставался слабым.
  s = { ...s, campaign: { ...s.campaign, opened: [...(s.campaign.opened || []), "guildboss"] } };
  s = { ...s, hero: { ...s.hero, level } };
  return reducer(s, { type: "GUILD_BOSS_START" });
}

function boss(s: GameState): GuildBossS {
  if (!s.guildBoss) throw new Error("рейд не начался");
  return s.guildBoss;
}

describe("guild boss: рейд и боевой цикл", () => {
  it("начинает рейд с живым боссом и полным HP героя", () => {
    const s = raid();
    expect(boss(s).active).toBe(true);
    expect(boss(s).hp).toBeGreaterThan(0);
    expect(boss(s).heroHp).toBe(getStats(s).maxHp);
  });

  it("тикает бой: герой бьёт босса, а босс — героя (регресс на мёртвый блок в tick)", () => {
    let s = raid();
    const startHp = boss(s).hp;
    const startHeroHp = boss(s).heroHp;

    // 30 секунд боя: босс бьёт каждые 5 сек, герой — по своей скорости атаки
    for (let i = 0; i < 300; i++) s = tick(s, 0.1);

    expect(boss(s).hp).toBeLessThan(startHp);
    expect(boss(s).personalDamage).toBeGreaterThan(0);
    expect(boss(s).guildDamage).toBe(boss(s).personalDamage);
    expect(boss(s).heroHp).toBeLessThan(startHeroHp);
    expect(boss(s).leaderboard).toHaveLength(1);
    expect(boss(s).timeElapsed).toBeGreaterThan(29);
  });

  it("редьюсер не мутирует предыдущее состояние", () => {
    const s = raid();
    const before = clone(boss(s));
    const attacked = reducer(s, { type: "GUILD_BOSS_ATTACK" });

    expect(clone(s.guildBoss)).toEqual(before); // прошлое состояние не тронуто
    expect(boss(attacked).personalDamage).toBeGreaterThan(before.personalDamage);
    expect(boss(attacked).leaderboard[0].damage).toBeGreaterThan(0);
  });

  it("тикает бой, не мутируя вход (чистый TICK)", () => {
    const s = raid();
    const before = clone(boss(s));
    tick(s, 0.1);
    expect(clone(s.guildBoss)).toEqual(before);
  });

  it("помечает награду доступной, когда босс убит", () => {
    const s = raid();
    const almost = { ...s, guildBoss: { ...boss(s), hp: 1, bossHp: 1 } };
    const killed = reducer(almost, { type: "GUILD_BOSS_ATTACK" });

    expect(boss(killed).hp).toBe(0);
    expect(boss(killed).rewardPending).toBe(true);
    expect(boss(killed).isFighting).toBe(false);
  });

  it("не выдаёт награду за смерть героя — рейд продолжается", () => {
    // Слабым героем босс «убивает» с одного удара, но рейд длится 24 часа:
    // награда не должна становиться доступной без убийства босса.
    let s = raid(10);
    for (let i = 0; i < 80; i++) s = tick(s, 0.1);

    expect(boss(s).isFighting).toBe(true);
    expect(boss(s).rewardPending).toBe(false);
    expect(boss(s).heroHp).toBeGreaterThan(0);
  });

  it("не уводит attacksLeft в минус (безлимитный рейд)", () => {
    let s = raid();
    for (let i = 0; i < 5; i++) s = reducer(s, { type: "GUILD_BOSS_ATTACK" });
    expect(boss(s).attacksLeft).toBe(-1);
  });

  it("продолжает тикать дуэли, пока идёт рейд (регресс на ранний return)", () => {
    const base = raid();
    const foe = { name: "Соперник", classId: "archer" as const, mmr: 1200, hp: 1e6, maxHp: 1e6, dmg: 10, as: 1, crit: 0, critDmg: 150, power: 100, isBot: true };
    let s: GameState = { ...base, duel: { ...base.duel, state: "fight", foe, heroHp: 1e6, heroT: 0, foeT: 0 } };

    const foeHpBefore = s.duel.foe!.hp;
    for (let i = 0; i < 50; i++) s = tick(s, 0.1);

    expect(s.duel.foe!.hp).toBeLessThan(foeHpBefore);
  });
});

describe("run: босс отдаёт осколки вместо выбора дара", () => {
  /** Забег на боссовой волне 5 со слабым боссом: первый же удар его добивает. */
  function bossReady(): GameState {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    // Забираем ежедневную награду: иначе модалка «новый день» ставит бой на паузу.
    s = reducer(s, { type: "CLAIM_ACTIVITY" });
    s = { ...s, hero: { ...s.hero, level: 40 } };
    // Гейт «Рогалик» (акт II) здесь не предмет теста — открываем флагом.
    s = { ...s, campaign: { ...s.campaign, opened: [...(s.campaign.opened || []), "run"] } };
    s = reducer(s, { type: "START_RUN", kind: "exp" });
    const weakBoss = { ...spawnRunEnemy(5, "exp", 1), hp: 1, maxHp: 1 };
    s = { ...s, run: { ...s.run, wave: 5, enemy: weakBoss } };
    return s;
  }

  /** Тикаем до смены волны: убийство босса — это конец 5-й волны. */
  const killBoss = (s: GameState) => {
    let cur = s;
    for (let i = 0; i < 50 && cur.run.wave === 5 && cur.run.active; i++) cur = tick(cur, 0.1);
    return cur;
  };

  it("не открывает модалку и продолжает забег", () => {
    const after = killBoss(bossReady());
    expect(after.modal).toBeNull();
    expect(after.run.wave).toBe(6);
    expect(after.run.active).toBe(true);
  });

  it("даёт 5 осколков, пока дневная щедрость не исчерпана", () => {
    const before = bossReady();
    expect(killBoss(before).shards - before.shards).toBe(5);
  });

  it("не даёт осколков после дневного потолка", () => {
    const before = bossReady();
    before.daily = { ...before.daily, expRuns: EXP_DAILY_FULL };
    expect(killBoss(before).shards).toBe(before.shards);
  });

  it("миграция снимает зависшую модалку выбора дара из старого сейва", () => {
    // Игрок мог закрыть вкладку с открытой модалкой: без чистки RUN_CAST
    // игнорирует любой modal, и забег висел бы на паузе вечно.
    const stale = { ...bossReady(), modal: { t: "runpick", options: ["fang"] } } as unknown as GameState;
    expect(migrateState(clone(stale)).modal).toBeNull();
  });

  it("миграция вычищает карту relics из старого сейва", () => {
    const s = bossReady();
    const stale = { ...s, run: { ...s.run, relics: { fang: 2 } } } as unknown as GameState;
    expect((migrateState(clone(stale)).run as { relics?: unknown }).relics).toBeUndefined();
  });
});
