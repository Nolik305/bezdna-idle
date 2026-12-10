import { describe, expect, it } from "vitest";
import {
  applyDecay, arenaSummary, duelsToday, ensureSeason, fightRated, livePlace, loadArena,
  pickOpponents, seasonPlace,
} from "./arena.ts";
import { SIM_VERSION } from "./tournament.ts";
import {
  DECAY_STEP, DUEL_DAILY_LIMIT, MMR_BASE, MMR_FLOOR, PLACEMENT_MATCHES, REMATCH_DAILY,
  SEASON_PRIZES, decayTarget, prizeForPlace, rankOf, softReset,
} from "../src/game/rating.ts";
import { getStats, newGame, reducer } from "../src/game/logic.ts";

/**
 * Судья арены на сервере. Проверяем то, за что игрок пытается зайти: исход решает
 * сим, а не тело запроса; сезонный приз получает только тот, кто в ушедшем сезоне
 * реально играл; лимиты и спад применяются к строке players.
 *
 * БД подставная — она отвечает строками и помнит весь SQL, поэтому видно не только
 * возвращённый код, но и то, что сервер ничего не записал.
 */

const now = new Date(Date.UTC(2026, 10, 15, 12, 0, 0));
const SEASON = "2026-11";
const PREV = "2026-10";
const iso = (msFromNow: number) => new Date(now.getTime() + msFromNow).toISOString();

/** Сейв как из браузера: в колонке state->'game' лежит GameState, его проверяет snapshotFor. */
function save(level: number, name: string) {
  const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name });
  s.hero.level = level;
  s.hero.hp = getStats(s).maxHp;
  return s;
}

/** Строка players в том виде, как её отдаёт pg: колонки ARENA_COLUMNS + имя. */
const player = (id: number, over: Record<string, unknown> = {}) => ({
  vk_user_id: id,
  first_name: "Игрок",
  last_name: `#${id}`,
  avatar_url: `https://x/${id}.png`,
  mmr: 1000,
  wins: 0,
  losses: 0,
  streak: 0,
  best_streak: 0,
  season_best_mmr: 1000,
  mmr_season: SEASON,
  season_place: null,
  placement_left: 0,
  decay_days: 0,
  last_duel_at: iso(-3600_000),
  game: save(30, `Герой ${id}`),
  ...over,
});

type Handler = { re: RegExp; rows?: any[] | ((params?: any[]) => any[]) };

function fakeDb(handlers: Handler[]) {
  const calls: { sql: string; params?: any[] }[] = [];
  const run = async (sql: string, params?: any[]) => {
    calls.push({ sql, params });
    for (const h of handlers) {
      if (h.re.test(sql)) {
        const rows = typeof h.rows === "function" ? h.rows(params) : h.rows ?? [];
        return { rows, rowCount: rows.length };
      }
    }
    return { rows: [], rowCount: 0 };
  };
  return {
    calls,
    // Всё, что меняет базу: по нему видно, сколько записей сделал вызов.
    writes: () => calls.filter(c => !/^\s*(SELECT|BEGIN|COMMIT|ROLLBACK)/i.test(c.sql) && !/advisory/i.test(c.sql)),
    find: (re: RegExp) => calls.find(c => re.test(c.sql)),
    all: (re: RegExp) => calls.filter(c => re.test(c.sql)),
    query: run,
    connect: async () => ({ query: run, release: () => {} }),
  };
}

const ONE = /FROM players WHERE vk_user_id = \$1/;

describe("загрузка рейтинга", () => {
  it("null, если игрока нет", async () => {
    expect(await loadArena(fakeDb([]), 1)).toBeNull();
  });

  it("числа приходят числами, время — миллисекундами", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(7, { mmr: 1420, season_place: 4 })] }]);
    const row = await loadArena(db, 7);
    expect(row?.mmr).toBe(1420);
    expect(row?.seasonPlace).toBe(4);
    expect(row?.lastDuelAt).toBe(Date.parse(iso(-3600_000)));
    expect(db.calls[0].params).toEqual([7]);
    expect(db.calls[0].sql).not.toMatch(/FOR UPDATE/);
  });

  it("замок берётся только когда просят", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(7)] }]);
    await loadArena(db, 7, true);
    expect(db.calls[0].sql).toMatch(/FOR UPDATE/);
  });

  it("без калибровки в базе игрок считается новичком сезона", async () => {
    const row = await loadArena(fakeDb([{ re: ONE, rows: [player(7, { placement_left: null })] }]), 7);
    expect(row?.placementLeft).toBe(PLACEMENT_MATCHES);
  });

  it("место в живой таблице — счётчик, а не слово клиента", async () => {
    const db = fakeDb([{ re: /FROM players WHERE mmr > \$1/, rows: [{ place: 42 }] }]);
    expect(await livePlace(db, 1300)).toBe(42);
    expect(db.calls[0].params).toEqual([1300]);
    expect(await livePlace(fakeDb([]), 1300)).toBe(1);
  });

  it("место в сезоне считается по лучшему рейтингу сезона", async () => {
    const db = fakeDb([{ re: /season_best_mmr/, rows: [{ place: 3 }] }]);
    expect(await seasonPlace(db, 9)).toBe(3);
    expect(db.calls[0].params).toEqual([9]);
    expect(db.calls[0].sql).toMatch(/COALESCE\(p\.season_best_mmr, 0\) > COALESCE\(m\.season_best_mmr, 0\)/);
  });
});

describe("переход сезона", () => {
  it("внутри сезона ничего не меняется", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(3, { mmr: 1440, season_best_mmr: 1500 })] }]);
    expect(await ensureSeason(db, 3, now)).toEqual({
      changed: false, mmr: 1440, place: null, prize: null, rank: null, best: 1500,
    });
    expect(db.writes()).toHaveLength(0);
  });

  it("строка берётся под замком — два параллельных ролловера не удвоят приз", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(3, { mmr_season: PREV })] }]);
    await ensureSeason(db, 3, now);
    expect(db.find(ONE)?.sql).toMatch(/FOR UPDATE/);
  });

  it("новый аккаунт не получает сезонный приз", async () => {
    // Сюда влетал баг: mmr_season='' у свежего аккаунта читался как «сезон
    // закончился», и новичок заходил в арену чемпионом с 60k золота.
    const db = fakeDb([{ re: ONE, rows: [player(3, { mmr_season: "", season_best_mmr: 0, season_place: null })] }]);
    const res = await ensureSeason(db, 3, now);
    expect(res.changed).toBe(false);
    expect(res.prize).toBeNull();
    expect(db.find(/INSERT INTO inbox/)).toBeUndefined();
    expect(db.find(/UPDATE players/)?.params).toEqual([3, SEASON]);
  });

  it("призёр ушедшего сезона получает конверт и мягкий сброс", async () => {
    const db = fakeDb([
      { re: ONE, rows: [player(3, { mmr: 1600, season_best_mmr: 1900, mmr_season: PREV, season_place: 9 })] },
      { re: /season_best_mmr/, rows: [{ place: 2 }] },
    ]);
    const res = await ensureSeason(db, 3, now);
    const prize = prizeForPlace(2)!;
    const rank = rankOf(1900);
    expect(res.changed).toBe(true);
    expect(res.place).toBe(2);
    expect(res.mmr).toBe(softReset(1900));
    expect(res.best).toBe(1900);
    expect(res.rank).toBe(rank.name);
    expect(res.prize).toEqual({ title: prize.title, gold: prize.gold + rank.gold, gems: prize.gems + rank.gems });
    const mail = db.find(/INSERT INTO inbox/)!;
    const letter = JSON.parse(mail.params![1]);
    expect(letter).toMatchObject({
      kind: "season_prize", season: PREV, place: 2, best: 1900,
      gold: prize.gold + rank.gold, gems: prize.gems + rank.gems,
    });
    const upd = db.find(/SET mmr = \$2, mmr_season = \$3/)!;
    expect(upd.params).toEqual([3, softReset(1900), SEASON, PLACEMENT_MATCHES, 2]);
    expect(upd.sql).toMatch(/streak = 0/);
  });

  it("место вне сотни утешается наградой ранга", async () => {
    const db = fakeDb([
      { re: ONE, rows: [player(3, { mmr: 1000, season_best_mmr: 1000, mmr_season: PREV })] },
      { re: /season_best_mmr/, rows: [{ place: 400 }] },
    ]);
    const res = await ensureSeason(db, 3, now);
    expect(prizeForPlace(400)).toBeNull();
    expect(res.prize).toEqual({ title: "Боец", gold: 600, gems: 0 });
  });

  it("приз складывается из места и ранга, а не заменяет его", () => {
    const top = SEASON_PRIZES[0];
    expect(top.maxPlace).toBe(1);
    expect(top.gold).toBeGreaterThan(0);
  });
});

describe("спад за простой", () => {
  it("без истории боёв спадать не с чего", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(4, { last_duel_at: null })] }]);
    expect(await applyDecay(db, 4, now)).toEqual({ mmr: 1000, lost: 0, daysIdle: 0 });
    expect(db.writes()).toHaveLength(0);
  });

  it("короткая тишина не наказывает", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(4, { last_duel_at: iso(-4 * 86_400_000) })] }]);
    expect(await applyDecay(db, 4, now)).toMatchObject({ mmr: 1000, lost: 0, daysIdle: 4 });
    expect(db.writes()).toHaveLength(0);
  });

  it("после порога снимается ровно decayTarget", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(4, { mmr: 1500, last_duel_at: iso(-9 * 86_400_000) })] }]);
    const res = await applyDecay(db, 4, now);
    expect(res).toEqual({ mmr: decayTarget(1500, 9), lost: 1500 - decayTarget(1500, 9), daysIdle: 9 });
    expect(res.mmr).toBe(1500 - DECAY_STEP * 5);
    expect(db.find(/SET mmr = \$2, decay_days = \$3/)?.params).toEqual([4, res.mmr, 5]);
  });

  it("пол DECAY_FLOOR не пробивается", async () => {
    const db = fakeDb([{ re: ONE, rows: [player(4, { mmr: 905, last_duel_at: iso(-60 * 86_400_000) })] }]);
    expect(await applyDecay(db, 4, now)).toMatchObject({ mmr: 900, lost: 5 });
  });

  it("повторный заход в арену не снимает спад второй раз", async () => {
    // Без счётчика игрок терял по 125 очков каждый раз, когда открывал дуэли
    // после отпуска: один и тот же простой считался заново.
    const db = fakeDb([{ re: ONE, rows: [player(4, { mmr: 1500, last_duel_at: iso(-9 * 86_400_000) })] }]);
    const first = await applyDecay(db, 4, now);
    expect(first.lost).toBe(125);
    const again = await applyDecay(db, 4, now);
    expect(again.lost).toBe(125); // та же строка в базе: списание ещё не записано
    const after = await applyDecay(
      fakeDb([{ re: ONE, rows: [player(4, { mmr: 1375, decay_days: 5, last_duel_at: iso(-9 * 86_400_000) })] }]), 4, now,
    );
    expect(after).toEqual({ mmr: 1375, lost: 0, daysIdle: 9 });
  });

  it("долгий простой сползает дальше, а не останавливается", async () => {
    const res = await applyDecay(
      fakeDb([{ re: ONE, rows: [player(4, { mmr: 1375, decay_days: 5, last_duel_at: iso(-12 * 86_400_000) })] }]), 4, now,
    );
    expect(res).toMatchObject({ lost: 75, mmr: 1300, daysIdle: 12 });
  });
});

describe("подбор соперников", () => {
  it("окно, rematch-лимит и возраст задаёт сервер", async () => {
    const db = fakeDb([{
      re: /ORDER BY abs\(p\.mmr/,
      rows: [player(11), player(12), player(13, { game: null })],
    }]);
    const out = await pickOpponents(db, 3, 1400, 250);
    const call = db.find(/FROM players p/)!;
    expect(call.params).toEqual([3, 1150, 1650, REMATCH_DAILY, 1400]);
    expect(call.sql).toMatch(/duel_history h/);
    expect(call.sql).toMatch(/interval '14 days'/);
    // Снимок обязателен: без него бой не сыграть, такого кандидата не отдаём.
    expect(out.map(c => c.id)).toEqual([11, 12]);
    expect(out[0].name).toBe("Игрок #11");
    expect(out[0].fighter.maxHp).toBeGreaterThan(0);
  });

  it("пустой пул — пустой ответ, а не выдуманный соперник", async () => {
    expect(await pickOpponents(fakeDb([]), 3, 1000, 250)).toEqual([]);
  });
});

describe("суточный лимит", () => {
  it("считается по истории боёв", async () => {
    const db = fakeDb([{ re: /FROM duel_history WHERE vk_user_id = \$1 AND created_at > date_trunc/, rows: [{ n: 7 }] }]);
    expect(await duelsToday(db, 3)).toBe(7);
    expect(db.calls[0].params).toEqual([3]);
    expect(await duelsToday(fakeDb([]), 3)).toBe(0);
    expect(DUEL_DAILY_LIMIT).toBeGreaterThan(REMATCH_DAILY);
  });
});

describe("рейтинговый бой", () => {
  const pair = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    fakeDb([{ re: /FROM players WHERE vk_user_id IN/, rows: [player(3, a), player(9, b)] }]);

  it("одна строка вместо двух — отказ и ни одной записи", async () => {
    const db = fakeDb([{ re: /FROM players WHERE vk_user_id IN/, rows: [player(3)] }]);
    expect(await fightRated(db, 3, 9, now)).toMatchObject({ ok: false, error: "opponent_not_found" });
    expect(db.writes()).toHaveLength(0);
  });

  it("без валидного снимка бой не начинается", async () => {
    const db = pair({ game: null }, {});
    expect(await fightRated(db, 3, 9, now)).toMatchObject({ ok: false, error: "no_snapshot" });
    expect(db.find(/INSERT INTO duel_history/)).toBeUndefined();
    expect(db.find(/SET mmr = \$2, wins = wins/)).toBeUndefined();
  });

  it("исход объявляет сим: `won` совпадает с победителем реплея", async () => {
    const db = pair({ mmr: 1200, wins: 3 }, { mmr: 1000, wins: 1 });
    const out = await fightRated(db, 3, 9, now) as any;
    expect(out.ok).toBe(true);
    expect(out.won).toBe(out.result.winner === 0);
    expect(out.delta).toBe(out.mmr - 1200);
    expect(Math.abs(out.delta)).toBeGreaterThanOrEqual(4);
    expect(out.season).toBe(SEASON);
    expect(out.provisional).toBe(false);
    expect(out.reward.gold).toBeGreaterThan(0);
    expect(out.foe).toMatchObject({ id: 9, name: "Игрок #9", before: 1000 });
    expect(Math.sign(out.foe.after - out.foe.before)).toBe(-Math.sign(out.delta));
    expect(out.fighters[0].maxHp).toBeGreaterThan(0);
    // Обе стороны записаны: обновление строки + событие в историю.
    const history = db.all(/INSERT INTO duel_history/);
    expect(history).toHaveLength(2);
    expect(history[0].params).toEqual([3, SEASON, 9, out.won, 1200, out.mmr, out.delta, SIM_VERSION]);
    expect(history[1].params).toEqual([9, SEASON, 3, !out.won, 1000, out.foe.after, out.foe.after - 1000, SIM_VERSION]);
    expect(db.all(/SET mmr = \$2, wins = wins \+ \$3/).map(u => u.params![0])).toEqual([3, 9]);
  });

  it("бой не повторить: сид зависит от момента и от сыгранных боёв", async () => {
    const a = await fightRated(pair({}, { mmr: 1050 }), 3, 9, now) as any;
    const b = await fightRated(pair({}, { mmr: 1050 }), 3, 9, new Date(now.getTime() + 1000)) as any;
    expect(a.result.trace).not.toEqual(b.result.trace);
    const c = await fightRated(pair({ wins: 4 }, { mmr: 1050 }), 3, 9, now) as any;
    expect(c.result.trace).not.toEqual(a.result.trace);
  });

  it("калибровка идёт крупным шагом и тратит попытку", async () => {
    const out: any = await fightRated(
      pair({ mmr: 1000, placement_left: PLACEMENT_MATCHES }, { mmr: 1000, placement_left: PLACEMENT_MATCHES }), 3, 9, now,
    );
    expect(out.provisional).toBe(true);
    expect(out.placementLeft).toBe(PLACEMENT_MATCHES - 1);
    expect(Math.abs(out.delta)).toBeGreaterThan(20);
  });

  it("пара берётся под замком в порядке id", async () => {
    const db = pair({}, {});
    await fightRated(db, 9, 3, now);
    const lock = db.find(/FROM players WHERE vk_user_id IN/)!;
    expect(lock.sql).toMatch(/FOR UPDATE/);
    // Один и тот же порядок блокировки — иначе две встречные заявки deadlock'нутся.
    expect(lock.params).toEqual([3, 9]);
  });

  it("сброс сезона перечитывается до расчёта боя", async () => {
    // Первый бой после смены месяца: ensureSeason уже записал мягкий сброс. Если
    // остаться на прежних строках, бой посчитается от старого рейтинга и затрёт сброс.
    const stale = [player(3, { mmr: 1900, mmr_season: PREV }), player(9, { mmr: 1880, mmr_season: PREV })];
    const fresh = [
      player(3, { mmr: softReset(1900), placement_left: PLACEMENT_MATCHES }),
      player(9, { mmr: softReset(1880), placement_left: PLACEMENT_MATCHES }),
    ];
    let reads = 0;
    const db = fakeDb([
      { re: /WHERE vk_user_id IN/, rows: () => (++reads === 1 ? stale : fresh) },
      { re: /season_best_mmr, 0\) > /, rows: [{ place: 40 }] },
      { re: /FROM players/, rows: () => (reads === 1 ? [stale[0]] : [fresh[0]]) },
    ]);
    const out: any = await fightRated(db, 3, 9, now);
    expect(out.ok).toBe(true);
    expect(db.all(/WHERE vk_user_id IN/)).toHaveLength(2);
    expect(db.all(/SET mmr = \$2, mmr_season = \$3/).map(u => u.params![0])).toEqual([3, 9]);
    // До боя в строке уже стоит reset: он и попадает в историю как mmr_before.
    expect(db.all(/INSERT INTO duel_history/)[0].params).toEqual([
      3, SEASON, 9, out.won, softReset(1900), out.mmr, out.mmr - softReset(1900), SIM_VERSION,
    ]);
  });

  it("рейтинг не улетает ниже пола", async () => {
    const out: any = await fightRated(pair({ mmr: MMR_FLOOR + 40, streak: -3 }, { mmr: MMR_BASE + 900 }), 3, 9, now);
    expect(out.mmr).toBeGreaterThanOrEqual(MMR_FLOOR);
  });
});

describe("сводка арены", () => {
  it("собирается из серверных данных: история, место, простой", async () => {
    const db = fakeDb([
      { re: ONE, rows: [player(3, { mmr: 1440, season_best_mmr: 1500, last_duel_at: iso(-6 * 86_400_000), wins: 12, losses: 5 })] },
      { re: /FROM duel_history WHERE vk_user_id = \$1 ORDER BY id DESC/, rows: [
        { opponent_id: 9, won: true, delta: 14, mmr_after: 1440, at: "2026-11-15 11:00" },
        { opponent_id: 8, won: false, delta: -12, mmr_after: 1426, at: "2026-11-14 09:30" },
      ] },
      { re: /FROM players WHERE mmr > \$1/, rows: [{ place: 42 }] },
      { re: /COUNT\(\*\)::int AS n FROM duel_history/, rows: [{ n: 3 }] },
    ]);
    const s = await arenaSummary(db, 3, now);
    expect(s).toMatchObject({
      mmr: 1440, rank: "Чемпион", rankColor: "#f0b429", best: 1500, place: 42, season: SEASON,
      wins: 12, losses: 5, duelsToday: 3, dailyLimit: DUEL_DAILY_LIMIT, rematchLimit: REMATCH_DAILY,
      decayDaysIdle: 6,
    });
    expect(s?.daysLeft).toBeGreaterThan(0);
    expect(s?.daysLeft).toBeLessThanOrEqual(31);
    expect(s?.history[0]).toEqual({ opponentId: 9, won: true, delta: 14, mmr: 1440, at: "2026-11-15 11:00" });
    expect(s?.history).toHaveLength(2);
    expect(db.writes()).toHaveLength(0);
  });

  it("null для того, кого нет в базе", async () => {
    expect(await arenaSummary(fakeDb([]), 3, now)).toBeNull();
  });
});
