import { describe, expect, it } from "vitest";
import {
  DECAY_AFTER_DAYS, DECAY_FLOOR, DECAY_STEP, DUEL_DAILY_LIMIT, MMR_BASE, MMR_FLOOR, MIN_DELTA,
  PLACEMENT_K, PLACEMENT_MATCHES, RANKS, REMATCH_DAILY, SEASON_PRIZES, STREAK_BONUS, STREAK_STEP,
  applyDuel, decayTarget, duelReward, eloDelta, expected, kFactor, nextRank, pairingBand, prizeForPlace,
  rankId, rankIndex, rankOf, rankProgress, seasonDaysLeft, seasonEndsAt, seasonId, softReset,
} from "./rating";

/**
 * Арифметика рейтинга — единственное место, где решается, сколько приносит бой.
 * Те же функции дергает сервер (`server/arena.ts`) и клиентская превьюха, так что
 * тест здесь закрывает обе стороны сразу.
 */

const st = (mmr: number, placementLeft = 0, streak = 0) => ({ mmr, placementLeft, streak });

describe("ранги", () => {
  it("лестница монотонна и начинается с нуля", () => {
    expect(RANKS[0].min).toBe(0);
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i].min).toBeGreaterThan(RANKS[i - 1].min);
      expect(RANKS[i].gold).toBeGreaterThan(RANKS[i - 1].gold);
    }
    expect(new Set(RANKS.map(r => r.color)).size).toBe(RANKS.length);
  });

  it("пороги рангов включительно", () => {
    expect(rankOf(899).name).toBe("Новичок");
    expect(rankOf(900).name).toBe("Боец");
    expect(rankOf(1900).name).toBe("Легенда Бездны");
    expect(rankIndex(10_000)).toBe(RANKS.length - 1);
    expect(rankId(1000)).toBe(1);
  });

  it("на вершине лестницы следующего ранга нет", () => {
    expect(nextRank(1000)?.name).toBe("Гладиатор");
    expect(nextRank(1000)?.at).toBe(1150);
    expect(nextRank(2500)).toBeNull();
  });

  it("прогресс внутри ранга зажат в 0..1", () => {
    expect(rankProgress(900).frac).toBe(0);
    expect(rankProgress(1149).frac).toBeGreaterThan(0.99);
    expect(rankProgress(1400).frac).toBe(0);
    expect(rankProgress(5000).frac).toBe(1);
    expect(rankProgress(100).frac).toBeCloseTo(100 / 900, 6);
  });

  it("награды сезона накрывают сотню и не пересекаются", () => {
    expect(SEASON_PRIZES[0].maxPlace).toBe(1);
    for (let i = 1; i < SEASON_PRIZES.length; i++) {
      expect(SEASON_PRIZES[i].maxPlace).toBeGreaterThan(SEASON_PRIZES[i - 1].maxPlace);
      expect(SEASON_PRIZES[i].gold).toBeLessThan(SEASON_PRIZES[i - 1].gold);
    }
    expect(prizeForPlace(1)?.title).toBe("Чемпион сезона");
    expect(prizeForPlace(2)?.title).toBe("Призёр сезона");
    expect(prizeForPlace(100)?.title).toBe("сотня");
    expect(prizeForPlace(101)).toBeNull();
    expect(prizeForPlace(0)).toBe(SEASON_PRIZES[0]);
  });
});

describe("сезон", () => {
  it("id — календарный месяц, конец — первое число следующего", () => {
    const now = new Date(2026, 10, 28, 13, 45);
    expect(seasonId(now)).toBe("2026-11");
    expect(seasonId(new Date(2026, 0, 1))).toBe("2026-01");
    expect(seasonEndsAt(now)).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).getTime());
    expect(seasonDaysLeft(now)).toBe(3);
  });

  it("последний день месяца даёт один день, граница — целый месяц", () => {
    expect(seasonDaysLeft(new Date(2026, 10, 30, 23, 59))).toBe(1);
    expect(seasonDaysLeft(new Date(2026, 11, 1, 0, 0))).toBe(31);
    expect(seasonDaysLeft(new Date(2026, 10, 1, 0, 0))).toBe(30);
  });

  it("мягкий сброс считается от лучшего рейтинга и не уводит из Новичка", () => {
    expect(softReset(MMR_BASE)).toBe(MMR_BASE);
    expect(softReset(700)).toBe(MMR_BASE);
    expect(softReset(1650)).toBe(Math.round(1650 * 0.6 + 400));
    expect(softReset(2400)).toBe(1800);
    expect(softReset(9999)).toBeLessThanOrEqual(1800);
    for (const best of [600, 900, 1200, 1900, 3000]) {
      expect(softReset(best)).toBeGreaterThanOrEqual(MMR_BASE);
      expect(softReset(best)).toBeLessThanOrEqual(Math.max(best, MMR_BASE));
    }
  });
});

describe("elo", () => {
  it("вероятность симметрична", () => {
    expect(expected(1000, 1000)).toBe(0.5);
    expect(expected(1400, 1000)).toBeCloseTo(1 / (1 + 10 ** -1), 6);
    expect(expected(1000, 1400) + expected(1400, 1000)).toBeCloseTo(1, 9);
  });

  it("шаг K: калибровка крупная, верх лестницы мелкий", () => {
    expect(kFactor(1000, PLACEMENT_MATCHES)).toBe(PLACEMENT_K);
    expect(kFactor(2400, 3)).toBe(PLACEMENT_K);
    expect(kFactor(1000, 0)).toBe(24);
    expect(kFactor(1700, 0)).toBe(16);
    expect(kFactor(1900, 0)).toBe(12);
  });

  it("равный бой приносит ровно половину шага", () => {
    expect(eloDelta(st(1000), 1000, true)).toBe(12);
    expect(eloDelta(st(1000), 1000, false)).toBe(-12);
    expect(eloDelta(st(1000, PLACEMENT_MATCHES), 1000, true)).toBe(30);
    expect(eloDelta(st(1950), 1950, true)).toBe(6);
    expect(eloDelta(st(1700), 1700, true)).toBe(8);
  });

  it("серия побед добавляет бонус, поражения — нет", () => {
    expect(eloDelta(st(1000, 0, STREAK_STEP), 1000, true)).toBe(12 + STREAK_BONUS);
    expect(eloDelta(st(1000, 0, 6), 1000, true)).toBe(12 + STREAK_BONUS * 2);
    expect(eloDelta(st(1000, 0, 12), 1000, true)).toBe(12 + STREAK_BONUS * 3);
    expect(eloDelta(st(1000, 0, 2), 1000, true)).toBe(12);
    expect(eloDelta(st(1000, 0, -6), 1000, true)).toBe(12);
    expect(eloDelta(st(1000, 0, 9), 1000, false)).toBe(-12);
  });

  it("избиение слабого и поражение от топа стоят половинного шага", () => {
    // 600 очков разрыва: без налога было бы существенно больше MIN_DELTA.
    const stomp = eloDelta(st(1600), 1000, true);
    const fair = eloDelta(st(1600), 1590, true);
    expect(stomp).toBe(MIN_DELTA);
    expect(fair).toBeGreaterThan(stomp);
    expect(eloDelta(st(1000), 1600, false)).toBe(-MIN_DELTA);
    expect(eloDelta(st(1000), 1010, false)).toBeLessThan(-MIN_DELTA);
  });

  it("бой никогда не стоит нуля очков", () => {
    for (const mmr of [600, 900, 1000, 1400, 1700, 1900, 2500]) {
      for (const foe of [600, 1000, 1600, 2500]) {
        for (const won of [true, false]) {
          expect(Math.abs(eloDelta(st(mmr), foe, won))).toBeGreaterThanOrEqual(MIN_DELTA);
          expect(Math.sign(eloDelta(st(mmr), foe, won))).toBe(won ? 1 : -1);
        }
      }
    }
  });
});

describe("применение боя", () => {
  it("пол рейтинга держит", () => {
    const out = applyDuel(st(MMR_FLOOR), 1000, false);
    expect(out.mmr).toBe(MMR_FLOOR);
    expect(out.delta).toBe(0);
    // Даже на полу серия поражений всё равно растёт.
    expect(out.streak).toBe(-1);
  });

  it("проигрыш у пола отнимает только то, что есть", () => {
    const out = applyDuel(st(610), 610, false);
    expect(out.mmr).toBe(MMR_FLOOR);
    expect(out.delta).toBe(-10);
  });

  it("калибровка тратится и выключается", () => {
    const first = applyDuel(st(1000, PLACEMENT_MATCHES), 1000, true);
    expect(first.provisional).toBe(true);
    expect(first.placementLeft).toBe(PLACEMENT_MATCHES - 1);
    const last = applyDuel(st(1000, 1), 1000, true);
    expect(last.provisional).toBe(true);
    expect(last.placementLeft).toBe(0);
    const after = applyDuel(st(1000, 0), 1000, true);
    expect(after.provisional).toBe(false);
    expect(after.placementLeft).toBe(0);
  });

  it("серия переключается знаками", () => {
    expect(applyDuel(st(1000, 0, 0), 1000, true).streak).toBe(1);
    expect(applyDuel(st(1000, 0, 4), 1000, true).streak).toBe(5);
    expect(applyDuel(st(1000, 0, -3), 1000, true).streak).toBe(1);
    expect(applyDuel(st(1000, 0, 0), 1000, false).streak).toBe(-1);
    expect(applyDuel(st(1000, 0, -3), 1000, false).streak).toBe(-4);
    expect(applyDuel(st(1000, 0, 5), 1000, false).streak).toBe(-1);
  });

  it("дельта всегда равна движению рейтинга", () => {
    for (const mmr of [600, 700, 1000, 1600, 2000]) {
      for (const foe of [600, 1200, 2400]) {
        for (const won of [true, false]) {
          const out = applyDuel(st(mmr), foe, won);
          expect(out.delta).toBe(out.mmr - mmr);
          expect(out.mmr).toBeGreaterThanOrEqual(MMR_FLOOR);
        }
      }
    }
  });
});

describe("награда за бой", () => {
  it("победа платит золотом, серия — кристаллами и жетоном", () => {
    expect(duelReward(true, 1000, 1)).toEqual({ gold: Math.round(120 + 150), gems: 0, tokens: 0 });
    expect(duelReward(true, 1000, STREAK_STEP).tokens).toBe(1);
    expect(duelReward(true, 1000, 6).tokens).toBe(1);
    expect(duelReward(true, 1000, 4).tokens).toBe(0);
    expect(duelReward(true, 1000, 10).gems).toBe(2);
    expect(duelReward(true, 1000, -3)).toEqual({ gold: 270, gems: 0, tokens: 0 });
    expect(duelReward(false, 1000, -3)).toEqual({ gold: Math.round(25 + 30), gems: 0, tokens: 0 });
  });

  it("чем выше рейтинг, тем дороже бой", () => {
    expect(duelReward(true, 2000, 1).gold).toBeGreaterThan(duelReward(true, 900, 1).gold);
    expect(duelReward(false, 2000, -1).gold).toBeGreaterThan(duelReward(false, 900, -1).gold);
  });
});

describe("спад за простой", () => {
  it("первые сутки тишины ничего не стоят", () => {
    for (let d = 0; d < DECAY_AFTER_DAYS; d++) expect(decayTarget(1500, d)).toBe(1500);
    expect(decayTarget(1500, DECAY_AFTER_DAYS)).toBe(1500 - DECAY_STEP);
    expect(decayTarget(1500, DECAY_AFTER_DAYS + 3)).toBe(1500 - DECAY_STEP * 4);
  });

  it("спад останавливается на полу и не трогает тех, кто уже ниже", () => {
    expect(decayTarget(1000, 60)).toBe(DECAY_FLOOR);
    expect(decayTarget(850, 60)).toBe(850);
    expect(decayTarget(DECAY_FLOOR, 30)).toBe(DECAY_FLOOR);
    for (const days of [5, 10, 40, 400]) expect(decayTarget(1200, days)).toBeGreaterThanOrEqual(DECAY_FLOOR);
  });
});

describe("подбор соперника", () => {
  it("на верху лестницы окно шире, но честнее по смыслу", () => {
    expect(pairingBand(MMR_BASE)).toBe(250);
    expect(pairingBand(1649)).toBe(250);
    expect(pairingBand(1650)).toBe(350);
  });

  it("лимиты на антифарм заданы", () => {
    expect(DUEL_DAILY_LIMIT).toBeGreaterThan(REMATCH_DAILY);
    expect(REMATCH_DAILY).toBeGreaterThan(0);
  });
});
