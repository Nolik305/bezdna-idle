import { describe, expect, it } from "vitest";
import { isProgressSafe, getOfflineIncome, maxGains, chainGrant, chainStepsForKills, confirmedActClaims, sanitizeRaid, auditProgress, saveWindowSec, HEAL_CATCHUP_SEC } from "./state-simulator.ts";
import { newGame, reducer, getStats, farmRates } from "../src/game/logic.ts";
import { ACTS, CHAIN, CHAIN_ACT_STEPS, CHAIN_KILLS_PER_STEP, CHAIN_LOOP_REWARD_DIVISOR, MAX_HERO_LEVEL, RAID_MAX_TIER, RAID_TIERS_PER_DAY, RAID_POINTS, ABYSS_PASS_DAILY_CAP, POTION_CAP, ZONES } from "../src/game/data.ts";
import type { GameState } from "../src/game/types.ts";

function tick(s: GameState, dt = 0.1): GameState {
  return reducer(s, { type: "TICK", dt } as any);
}

function initState(): GameState {
  return reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
}

describe("isProgressSafe", () => {
  it("returns true for first state (no previous)", () => {
    const state = newGame();
    expect(isProgressSafe(state, undefined)).toBe(true);
  });

  it("returns true for normal progression", () => {
    const base = initState();
    const previous = tick(base, 0.1);
    expect(isProgressSafe(base, previous)).toBe(true);
  });

  it("returns false when level jumps too far", () => {
    const base = initState();
    const previous = { ...base, hero: { ...base.hero, level: 5 } };
    const current = { ...base, hero: { ...base.hero, level: 100 } };
    expect(isProgressSafe(current, previous)).toBe(false);
  });
});

describe("saveWindowSec: перенос сейва не должен спорить с облаком по кругу", () => {
  const AGE = 3 * 86400;

  it("обычный автосейв ограничен временем с прошлого принятого сейва", () => {
    expect(saveWindowSec({ hasCloud: true, elapsedSec: 15, ageSec: AGE })).toBe(15);
  });

  it("первый сейв в облако берёт возраст аккаунта", () => {
    expect(saveWindowSec({ hasCloud: false, elapsedSec: 2, ageSec: AGE })).toBe(AGE);
  });

  it("отрицательное время не превращается в награду", () => {
    expect(saveWindowSec({ hasCloud: true, elapsedSec: -50, ageSec: 10 })).toBe(0);
    expect(saveWindowSec({ hasCloud: false, elapsedSec: 5, ageSec: -1 })).toBe(0);
    // Долечение не изобретает время: аккаунт создан минуту назад — окно минуту.
    expect(saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: -1, heal: true })).toBe(0);
  });

  it("долечное окно ограничено сутками догона, а не возрастом аккаунта", () => {
    // Потолок окна был равен возрасту аккаунта и умножался на якорь до ×120, а
    // выдавалось окно за каждую поправку клампа. Итог: подделал раздутое золото →
    // получил кламп → получил окно → следующим сейвом забрал уже клампнутый
    // потолок, умноженный на возраст. Теперь догон — не больше суток дохода.
    expect(saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: AGE, heal: true })).toBe(2 + HEAL_CATCHUP_SEC);
    // Ветерану это не мешает: разрыв, из-за которого сервер отказал, измеряется
    // временем между сейвами, а не ста днями жизни аккаунта.
    expect(saveWindowSec({ hasCloud: true, elapsedSec: 10, ageSec: 60, heal: true })).toBe(60);
  });

  it("откат счётчиков чинит серверный nonce, а не окно", () => {
    // Долечение опору не меняет: прошлый принятый сейв остаётся опорой, поэтому
    // откат вниз по-прежнему отклоняется. Разрешение переноса — отдельное право,
    // и снимает оно только эту проверку.
    const ahead = { ...initState(), totals: { ...initState().totals, kills: 500 } };
    const behind = { ...initState(), totals: { ...initState().totals, kills: 10 } };
    expect(isProgressSafe(behind, ahead, 999)).toBe(false);
    expect(isProgressSafe(behind, null, 999)).toBe(true);
    // Отказ чинится долечением только если упирался в потолок уровня. Сервер
    // проверяет это повтором на бесконечном потолке: откат счётчиков и +3 зоны за
    // два секунды не починит никакое окно, и обещать игроку «догоняем облако…»
    // было бы обманом.
    const tooHigh = { ...ahead, hero: { ...ahead.hero, level: ahead.hero.level + 500 } };
    expect(isProgressSafe(tooHigh, ahead, ahead.hero.level + 1)).toBe(false);
    expect(isProgressSafe(tooHigh, ahead, Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(isProgressSafe(behind, ahead, Number.MAX_SAFE_INTEGER)).toBe(false);
  });

  it("отказ кормил сам себя; долечное окно закрывает разрыв за один повтор", () => {
    const cloud = initState();
    cloud.hero.level = 1;
    const device = { ...cloud, hero: { ...cloud.hero, level: 30 } };
    // 1) Честное окно = 2 секунды автосейва. Уровень режется почти до облачного,
    //    поправка принята, но облако осталось беднее устройства.
    const trickle = saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: AGE });
    const clamped = Math.max(1, Math.floor(1 + maxGains(device, trickle, cloud).levels));
    expect(clamped).toBeLessThan(30);
    // 2) Без долечения следующий сейв приходит в такое же окно: догон снова
    //    измеряется двумя секундами, разрыв не закрывается никогда. Именно этот
    //    цикл и поднимал листовку после любой кнопки.
    const nextBasis = { ...cloud, hero: { ...cloud.hero, level: clamped } };
    expect(1 + maxGains(device, trickle, nextBasis).levels).toBeLessThan(30);
    // 3) Отказ выдаёт окно догона: разрыв закрывается сутками честного дохода, а
    //    не возрастом аккаунта. Прежняя щедрость (окно = возраст, якорь ×120)
    //    превращала собственную поправку сервера в печатный станок.
    const healed = saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: AGE, heal: true });
    const levelMax = 1 + maxGains(device, healed, cloud).levels;
    expect(levelMax).toBeGreaterThan(clamped);
    expect(levelMax).toBeLessThan(1 + maxGains(device, AGE, cloud).levels * 120);
    // Остаток сверх окна режет кламп, а не отказ: сейв принимается, и листовка
    // «облако или устройство» не всплывает повторно.
    const stored = { ...device, hero: { ...device.hero, level: Math.floor(levelMax) } };
    expect(isProgressSafe(stored, cloud, levelMax)).toBe(true);
  });

  it("лишний уровень режет кламп, а не отклонение сейва", () => {
    // Замер 07.12: облако на 1-м уровне, автосейв каждые 2 секунды. Догон по
    // такому окну — ноль уровней, и «лишний» уровень означал 400
    // invalid_progress_delta: игрок жал любую кнопку, а через 15 секунд окно
    // «облако или устройство» всплывало снова.
    const cloud = initState();
    cloud.hero.level = 1;
    const device = { ...cloud, hero: { ...cloud.hero, level: 2 } };
    const caps = maxGains(device, saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: AGE }), cloud);
    const levelMax = cloud.hero.level + caps.levels;
    expect(isProgressSafe(device, cloud, levelMax)).toBe(false);
    // Сервер теперь сперва отрезает уровень до потолка, и сейв проходит.
    const stored = { ...device, hero: { ...device.hero, level: Math.max(1, Math.floor(levelMax)) } };
    expect(isProgressSafe(stored, cloud, levelMax)).toBe(true);
  });

  it("щедрый перенос остаётся у первого сейва в пустое облако", () => {
    // Прокачанный локальный сейв при отсутствии облака — миграция: бюджет опыта
    // считается от новичка и растягивается на возраст аккаунта. Старая формула
    // (уровни от самого сейва) резала 30-й уровень до 13-го.
    const device = { ...initState(), hero: { ...initState().hero, level: 30 }, battle: { ...initState().battle, zone: 3 } };
    const windowSec = saveWindowSec({ hasCloud: false, elapsedSec: 2, ageSec: AGE });
    const anchor = Math.min(120, Math.max(1, Math.ceil(windowSec / 86400)));
    const levelMax = 1 + maxGains(device, windowSec, { ...device, hero: { ...device.hero, level: 1 } }).levels * anchor;
    expect(levelMax).toBeGreaterThanOrEqual(30);
    expect(isProgressSafe(device, null, levelMax)).toBe(true);
    // С облаком-опорой тот же сейв в двухсекундное окно не влезает: разрешение
    // переноса nonce ставок не меняет.
    const cloud = initState();
    cloud.hero.level = 1;
    expect(1 + maxGains(device, saveWindowSec({ hasCloud: true, elapsedSec: 2, ageSec: AGE }), cloud).levels).toBeLessThan(30);
  });

  it("сейв из замера 07.12: аудит работает и при переносе", () => {
    // 905 ревизий подряд облако жило на 19к золота и 157 осколках: догон
    // считался от 10-секундного окна автосейва, поэтому каждая поправка опускала
    // базу всё ниже, а следующий автосейв приносил те же самые цифры.
    const cloud = initState();
    cloud.hero.level = 1;
    cloud.hero.gold = 18_929;
    cloud.shards = 157;
    cloud.totals.goldEarned = 18_929;
    cloud.totals.kills = 629;
    const device = structuredClone(cloud) as GameState;
    device.hero.level = 2;
    device.hero.gold = 44_486;
    device.shards = 368;
    device.totals.goldEarned = 44_486;

    const trickle = structuredClone(device) as GameState;
    expect(auditProgress(trickle, cloud, saveWindowSec({ hasCloud: true, elapsedSec: 10, ageSec: AGE }))
      .some(c => c.startsWith("shards 368→"))).toBe(true);
    expect(trickle.shards).toBeLessThan(368);

    // Перенос поверх облака аудит не отменяет: опора — прошлый принятый сейв,
    // иначе «разрешение откатиться» стало бы разрешением напечатать валюту.
    const withNonce = structuredClone(device) as GameState;
    expect(auditProgress(withNonce, cloud, saveWindowSec({ hasCloud: true, elapsedSec: 10, ageSec: AGE }))
      .some(c => c.startsWith("shards 368→"))).toBe(true);
    expect(withNonce.totals.kills).toBe(cloud.totals.kills);
    // Сам откат nonce разрешает (опора снимается только у проверки вниз), а
    // долечное окно ещё и пропускает честный прогресс устройства целиком.
    expect(isProgressSafe({ ...device, totals: { ...device.totals, kills: 10 } }, null, 999)).toBe(true);
    const healed = saveWindowSec({ hasCloud: true, elapsedSec: 10, ageSec: AGE, heal: true });
    const caps = maxGains(device, healed, cloud);
    expect(device.hero.gold).toBeLessThanOrEqual(cloud.hero.gold + caps.gold);
    expect(auditProgress(structuredClone(device) as GameState, cloud, healed)).toEqual([]);
  });
});

describe("getOfflineIncome", () => {
  it("returns income object with gold and xp for offline time", () => {
    const state = initState();
    const income = getOfflineIncome(state, 3600);
    expect(income).toHaveProperty("gold");
    expect(income).toHaveProperty("xp");
    expect(typeof income.gold).toBe("number");
    expect(typeof income.xp).toBe("number");
  });

  it("returns numeric values for zero offline time", () => {
    const state = initState();
    const income = getOfflineIncome(state, 0);
    expect(typeof income.gold).toBe("number");
    expect(typeof income.xp).toBe("number");
  });
});

describe("maxGains: серверные секунды задают потолок", () => {
  // Глубокое кольцо — там, где «сейв каждые 15 секунд» приносило больше всего.
  const farmer = (): GameState => {
    const s = initState();
    s.battle.zone = 6;
    s.battle.wave = 15;
    return s;
  };

  it("автопейджер не печатает золото: потолок зависит от секунд, а не от числа запросов", () => {
    const s = farmer();
    // Четыре сейва по 15с ≈ один сейв за минуту (с точностью округления вверх).
    expect(4 * maxGains(s, 15).gold).toBeLessThanOrEqual(maxGains(s, 60).gold + 4);
    // Час реального отсутствия приносит больше, чем минута — честный игрок не теряет.
    expect(maxGains(s, 3600).gold).toBeGreaterThan(maxGains(s, 60).gold);
  });

  it("спам автосейвов ограничен ставкой за время, а не числом запросов", () => {
    const s = farmer();
    const per = maxGains(s, 15);
    const hour = 3600 / 15; // 240 сейвов по 15 секунд = час реального времени
    const honestHour = farmRates(6, 15).gold * (1 + getStats(s).goldPct / 100) * 3600;
    // Константа «на запрос» (бывшие +50 гема) дала бы 13 680 гемов в час.
    expect(per.gems * hour).toBeLessThan(3_000);
    // Потолок золота = RATE_MARGIN честного часа плюс пропорциональная суточная
    // выдача; кратных числу сохранений слагаемых в нём нет.
    expect(per.gold * hour).toBeLessThan(honestHour * 4 + 1_000);
  });

  it("короткий интервал не покрывает часа честного фарма", () => {
    const s = farmer();
    const activeHour = farmRates(6, 15).gold * (1 + getStats(s).goldPct / 100) * 3600;
    expect(maxGains(s, 15).gold).toBeLessThan(activeHour);
  });

  it("восьмичасовая сессия проходит кламп при обычном автосохранении", () => {
    const s = farmer();
    const honest = farmRates(6, 15).gold * (1 + getStats(s).goldPct / 100) * 8 * 3600;
    expect(maxGains(s, 15).gold * (8 * 3600 / 15)).toBeGreaterThanOrEqual(Math.ceil(honest));
  });

  it("возврат после восьми часов покрывает честный офлайн даже слабого билда", () => {
    const s = farmer();
    expect(maxGains(s, 8 * 3600).gold).toBeGreaterThanOrEqual(getOfflineIncome(s, 8 * 3600).gold);
  });

  it("уровни считаются по кривой опыта, а не на глаз", () => {
    const s = farmer();
    // Ранние уровни дешёвые: честный час фермы обязан проходить.
    expect(maxGains(s, 3600).levels).toBeGreaterThan(0);
    // Потолок растёт со временем монотонно и упирается в MAX_HERO_LEVEL.
    expect(maxGains(s, 86400).levels).toBeGreaterThanOrEqual(maxGains(s, 3600).levels);
    const veteran = { ...s, hero: { ...s.hero, level: MAX_HERO_LEVEL } };
    expect(maxGains(veteran, 30 * 86400).levels).toBe(0);
  });

  it("перемотка дальше суток ничего не добавляет", () => {
    const s = farmer();
    // День — это потолок и активного окна, и сна, и бюджета наград, поэтому
    // «я отсутствовал месяц» даёт ровно столько же, сколько честные сутки.
    expect(maxGains(s, 30 * 86400).gold).toBe(maxGains(s, 86400).gold);
    expect(maxGains(s, 30 * 86400).gems).toBe(maxGains(s, 86400).gems);
  });

  it("нулевое и отрицательное окно не дают разгона", () => {
    const s = farmer();
    expect(maxGains(s, 0).gold).toBeLessThanOrEqual(maxGains(s, 60).gold);
    expect(maxGains(s, -9999).gold).toBe(maxGains(s, 0).gold);
  });
});

describe("chainGrant: пол уровня выдаёт сервер, а не сейв", () => {
  // Прошлый принятый сейв: N сданных шагов цепочки и банк убийств. Шаг платят
  // убийствами, а убийства сверяет аудит, поэтому банк — единственное, чем сервер
  // может подтвердить пол уровня.
  const steppedPrev = (step: number, kills: number): GameState => {
    const s = initState();
    s.chain = { step, kills: {} };
    s.totals = { ...s.totals, kills };
    return s;
  };
  const claimed = (prev: GameState, step: number, level: number): GameState => ({
    ...structuredClone(prev),
    chain: { step, kills: {} },
    hero: { ...prev.hero, level },
  });
  /** Тот же сейв, но уже после N престижей: цепочка идёт повторным кругом. */
  const looped = (prev: GameState, count: number): GameState => ({
    ...prev, prestige: { ...prev.prestige, count },
  });
  const goldOf = (steps: number): number =>
    CHAIN.slice(0, steps).reduce((n, q) => n + (q.reward.gold ?? 0), 0);

  it("бюджет убийств покрывает шаг: пол уровня и награда признаются", () => {
    const prev = steppedPrev(0, CHAIN_KILLS_PER_STEP);
    const incoming = claimed(prev, 1, CHAIN[0].level);
    expect(chainGrant(prev, incoming)).toEqual({
      level: CHAIN[0].level,
      gold: CHAIN[0].reward.gold ?? 0,
      gems: CHAIN[0].reward.gems ?? 0,
    });
    expect(goldOf(1)).toBe(CHAIN[0].reward.gold ?? 0);
  });

  it("убийств в прошлом сейве не лежало — пола нет", () => {
    const prev = steppedPrev(0, 0);
    expect(chainGrant(prev, claimed(prev, 1, CHAIN[0].level)).level).toBe(0);
  });

  it("один PUT не меняет бюджет убийств и не задваивает пол", () => {
    // Нафальшивить убийства и тут же обменять их на пол в одном запросе нельзя:
    // банк берётся из ПРОШЛОГО принятого сейва, поэтому за PUT признаётся только
    // floor(kills / CHAIN_KILLS_PER_STEP) шагов — даже если сейв принёс весь хвост.
    const prev = steppedPrev(0, CHAIN_KILLS_PER_STEP * 3);
    const grant = chainGrant(prev, claimed(prev, CHAIN.length, MAX_HERO_LEVEL));
    expect(grant.level).toBe(CHAIN[2].level);
    expect(grant.gold).toBe(goldOf(3));
  });

  it("престиж не откатывает потолок: уровень герой не теряет", () => {
    const prev = steppedPrev(CHAIN.length, CHAIN_KILLS_PER_STEP * CHAIN.length);
    expect(chainGrant(prev, claimed(prev, 0, 1))).toEqual({ level: 0, gold: 0, gems: 0 });
  });

  it("повторный круг: потолок золота следует за урезанной выдачей", () => {
    // На повторном круге клиент получает половину (CHAIN_LOOP_REWARD_DIVISOR).
    // Потолок, посчитанный по полной ставке, разрешал бы сейву золота больше, чем
    // цепочка реально выдала, — две формулы обязаны совпадать.
    const first = steppedPrev(0, CHAIN_KILLS_PER_STEP);
    const full = chainGrant(first, claimed(first, 1, CHAIN[0].level));
    const again = looped(first, 1);
    const half = chainGrant(again, claimed(again, 1, CHAIN[0].level));
    expect(half.gold).toBe(Math.round((CHAIN[0].reward.gold ?? 0) / CHAIN_LOOP_REWARD_DIVISOR));
    expect(half.gems).toBe(Math.round((CHAIN[0].reward.gems ?? 0) / CHAIN_LOOP_REWARD_DIVISOR));
    expect(half.gold).toBeLessThan(full.gold);
    // Пол уровня от круга не зависит: его авторизуют убийства, а не престиж.
    expect(half.level).toBe(full.level);
  });

  it("chainStepsForKills растёт с банком убийств и упирается в конец цепочки", () => {
    expect(chainStepsForKills(0)).toBe(0);
    expect(chainStepsForKills(-5)).toBe(0);
    expect(chainStepsForKills(CHAIN_KILLS_PER_STEP - 1)).toBe(0);
    expect(chainStepsForKills(CHAIN_KILLS_PER_STEP)).toBe(1);
    expect(chainStepsForKills(CHAIN_KILLS_PER_STEP * CHAIN.length * 2)).toBe(CHAIN.length);
  });

  it("confirmedActClaims подтверждает только акт, закрытый по серверной копии", () => {
    const steps = CHAIN_ACT_STEPS[ACTS[0].id];
    const prev = steppedPrev(steps, CHAIN_KILLS_PER_STEP * steps);
    const fresh = { ...structuredClone(prev), campaign: { ...prev.campaign, claimed: [ACTS[0].id] } };
    expect(confirmedActClaims(prev, fresh).map(a => a.id)).toEqual([ACTS[0].id]);
    // Акт не закрыт по прошлому сейву — награда не подтверждается, даже если
    // убийств в банке хватит: иначе один PUT закрывал бы акт и забирал очки.
    expect(confirmedActClaims(steppedPrev(0, 1e9), fresh)).toEqual([]);
    // Забрано раньше — повторной выдачи нет.
    expect(confirmedActClaims(prev, prev)).toEqual([]);
  });

  it("isProgressSafe с потолком цепочки пропускает скачок, без него — нет", () => {
    const prev = steppedPrev(0, CHAIN_KILLS_PER_STEP);
    const incoming = claimed(prev, 1, CHAIN[0].level);
    const ceiling = chainGrant(prev, incoming).level;
    expect(isProgressSafe(incoming, prev, ceiling)).toBe(true);
    expect(isProgressSafe({ ...incoming, hero: { ...incoming.hero, level: 80 } }, prev, ceiling)).toBe(false);
    expect(isProgressSafe(incoming, prev)).toBe(true);
  });
});

describe("sanitizeRaid: тиры, очки и проходки подтверждает сервер", () => {
  const DAY = 86400;
  // Прошлый принятый сейв: поход окончен — цепочка сдана до конца и банк убийств
  // покрывает все шаги, — награды актов забраны, открыт первый тир.
  const finishedPrev = (): GameState => {
    const s = initState();
    s.chain = { step: CHAIN.length, kills: {} };
    s.totals = { ...s.totals, kills: CHAIN_KILLS_PER_STEP * CHAIN.length };
    for (const act of ACTS) for (const z of act.zones) s.bossDone[z] = true;
    s.campaign = { ...s.campaign, claimed: ACTS.map(a => a.id), reached: ACTS.length, raidTop: 1, raid: 1 };
    return s;
  };
  const clone = (s: GameState): GameState => structuredClone(s);

  it("без пройденного похода тиров не существует", () => {
    const prev = initState();
    const incoming = { ...clone(prev), campaign: { ...prev.campaign, raidTop: 7, raid: 7 } };
    expect(sanitizeRaid(prev, incoming, 10 * DAY)).toContain("raidTop 7→0");
    expect(incoming.campaign.raid).toBe(0);
  });

  it("raidTop не обгоняет возраст аккаунта", () => {
    const prev = finishedPrev();
    const greedy = { ...clone(prev), campaign: { ...prev.campaign, raidTop: RAID_MAX_TIER } };
    sanitizeRaid(prev, greedy, 4 * DAY);
    expect(greedy.campaign.raidTop).toBe(1 + 4 * RAID_TIERS_PER_DAY);
    // Аккаунт младше суток не имеет права быть глубже первого тира.
    const young = { ...clone(prev), campaign: { ...prev.campaign, raidTop: 5, raid: 5 } };
    sanitizeRaid(prev, young, 12 * 3600);
    expect(young.campaign.raidTop).toBe(1);
    expect(young.campaign.raid).toBe(1);
  });

  it("активный тир не выше открытого", () => {
    const prev = finishedPrev();
    const incoming = { ...clone(prev), campaign: { ...prev.campaign, raidTop: 2, raid: 9 } };
    sanitizeRaid(prev, incoming, 30 * DAY);
    expect(incoming.campaign.raid).toBe(2);
  });

  it("проходки ограничены суточным лимитом дропа за жизнь аккаунта", () => {
    const prev = finishedPrev();
    const incoming = { ...clone(prev), campaign: { ...prev.campaign, passes: 50 } };
    sanitizeRaid(prev, incoming, 3 * DAY);
    expect(incoming.campaign.passes).toBe((1 + 3) * ABYSS_PASS_DAILY_CAP);
  });

  it("ферма тира считается в потолке приростов", () => {
    const prev = finishedPrev();
    const flat = maxGains({ ...clone(prev), campaign: { ...prev.campaign, raid: 1 } }, 3600);
    const deep = maxGains({ ...clone(prev), campaign: { ...prev.campaign, raid: 5 } }, 3600);
    expect(flat.gold).toBeGreaterThan(0);
    expect(deep.gold).toBeGreaterThan(0);
    // Тир дороже по времени боя, поэтому доход в секунде не уезает в космос.
    expect(deep.gold).toBeLessThan(flat.gold * 3);
  });

  it("очки признаются только за подтверждённые выдачи", () => {
    // Подделка одним PUT: все акты «сданы», тиры «пройдены», 999 очков.
    const empty = initState();
    const fake = { ...clone(empty), campaign: { ...empty.campaign, claimed: ACTS.map(a => a.id), raidTop: 6, raidPaid: [1, 2, 3], points: 999 } };
    sanitizeRaid(empty, fake, 100 * DAY);
    expect(fake.campaign.raidPaid).toEqual([]);
    expect(fake.campaign.points).toBe(0);
    // Честно: пройденный поход + первое подтверждённое прохождение тира.
    const prev = finishedPrev();
    const honest = { ...clone(prev), campaign: { ...prev.campaign, raidTop: 2, raidPaid: [1], points: 99 } };
    expect(sanitizeRaid(prev, honest, 20 * DAY)).toContain("points 99→1");
    // Тот же сейв вторым запросом уже ничего не добавляет.
    expect(sanitizeRaid(honest, clone(honest), 20 * DAY)).toEqual([]);
  });
});

describe("auditProgress: сервер пересчитывает персонажа", () => {
  const DAY = 86400;
  const clone = (s: GameState): GameState => structuredClone(s);
  // Принятый сейв середина_path: уровень 40, пройдено несколько зон.
  const prev = (): GameState => {
    const s = initState();
    s.hero.level = 40;
    s.battle.zone = 6;
    s.zones = 6;
    s.totals = { ...s.totals, kills: 10_000, items: 500, goldEarned: 500_000 };
    s.equip.weapon = s.inv[0] ?? s.equip.weapon;
    return s;
  };
  const statsOf = (s: GameState) => getStats(s);

  it("зона выше списка не разгоняет потолок", () => {
    const base = prev();
    const honest = maxGains(base, 60, base);
    const cheat = clone(base);
    cheat.battle.zone = 9999;
    expect(auditProgress(cheat, base, 60)).toContain("battle.zone 9999→8");
    expect(maxGains(cheat, 60, cheat)).toEqual(honest);
  });

  it("шаг цепочки и счётчики целей режутся до списка", () => {
    const base = prev();
    // Шаг вне списка открыл бы все акты сразу (campaignReach считает actCleared
    // по chainStep), а счётчик цели важнее самой цели — пол уровня пошёл бы мимо
    // бюджета убийств.
    const over = clone(base);
    over.chain = { step: 9999, kills: {} };
    expect(auditProgress(over, base, 60)).toContain(`chain.step 9999→${CHAIN.length}`);
    expect(over.chain.step).toBe(CHAIN.length);

    const target = CHAIN[10].goals[0].target;
    const cheat = clone(base);
    cheat.chain = { step: 10, kills: { 0: 1e9, 7: 3 } };
    const fix = auditProgress(cheat, base, 60);
    expect(cheat.chain.step).toBe(10);
    expect(fix).not.toContain("chain.step");
    expect(cheat.chain.kills["0"]).toBe(target);
    expect(fix).toContain(`chain.kills.0→${target}`);
    // Индекса 7 у шага нет: цель закрыта быть не может.
    expect(cheat.chain.kills["7"]).toBe(0);
  });

  it("ранг пассивки не выше PASSIVES[].max", () => {
    const base = prev();
    const cheat = clone(base);
    cheat.passives = { ...cheat.passives, power: 1000 };
    // getStats уже держит потолок сам (зеркало клиента), поэтому урон не меняется;
    // важно, что в сейве не остаётся 1000 — иначе любой подсчёт вложений врёт.
    const honestDps = statsOf(base).dps;
    expect(statsOf(cheat).dps).toBeCloseTo(honestDps * 1.2, 1);
    expect(auditProgress(cheat, base, 60)).toContain("passive power 1000→10");
    expect(cheat.passives.power).toBe(10);
    expect(statsOf(cheat).dps).toBeCloseTo(honestDps * 1.2, 1);
  });

  it("флэт-стат предмета режется, а не уезжает в 1e12", () => {
    const base = prev();
    const cheat = clone(base);
    cheat.equip.weapon = { name: "Подделка", slot: "weapon", rarity: 5, ilvl: 300, stats: { dmg: 1e12 } } as never;
    expect(auditProgress(cheat, base, 60)).toContain("equip.weapon раздут");
    expect(cheat.equip.weapon!.stats.dmg).toBeLessThan(1e6);
    expect(statsOf(cheat).dps).toBeLessThan(1e5);
  });

  it("валюты и счётчики растут только в рамках суточного бюджета", () => {
    const base = prev();
    const cheat = clone(base);
    cheat.shards = 1e12;
    cheat.blood = 1e12;
    cheat.godstone = 1e12;
    cheat.pathXp = 1e12;
    cheat.totals = { ...cheat.totals, kills: 1e12, casts: 1e12 };
    cheat.hero = { ...cheat.hero, level: 999, skillPoints: 1e9, potions: 1e9 };
    auditProgress(cheat, base, 60);
    expect(cheat.shards).toBeLessThanOrEqual(base.shards + 2_000);
    expect(cheat.godstone).toBeLessThanOrEqual(5);
    expect(cheat.hero.level).toBe(MAX_HERO_LEVEL);
    expect(cheat.hero.potions).toBeLessThanOrEqual(40);
    expect(cheat.totals.kills).toBeLessThanOrEqual(base.totals.kills + 200_000);
    // и это всё ещё отказ: уровень 80 из 40-го за минуту сервер не принимает
    expect(isProgressSafe(cheat, base, base.hero.level + maxGains(cheat, 60, cheat).levels)).toBe(false);
  });

  it("первые сутки после миграции дают дневной бюджет, а не ноль", () => {
    const fresh = initState();
    const legacy = clone(fresh);
    legacy.shards = 1500;
    legacy.totals = { ...legacy.totals, kills: 90_000 };
    // Прошлого принятого сейва нет (облако пустое) — окно = возраст аккаунта.
    expect(auditProgress(legacy, null, 3 * DAY)).toEqual([]);
    expect(legacy.shards).toBe(1500);
    // А вот на втором PUT подряд щедрость уже не повторяется.
    legacy.shards = 9_000;
    expect(auditProgress(legacy, fresh, 10)).toContain("shards 9000→1");
  });

  it("Летопись принимает только существующие награды", () => {
    const base = prev();
    const cheat = clone(base);
    cheat.journal = { ...cheat.journal, claimed: Array.from({ length: 60 }, (_, i) => `m${i}`) as never };
    expect(auditProgress(cheat, base, 60)).toContain("journal 60→0");
    expect(cheat.journal.claimed).toEqual([]);
  });

  it("честный сейв не получает никаких поправок", () => {
    const base = prev();
    let s = clone(base);
    for (let i = 0; i < 40; i++) s = tick(s, 15);
    expect(auditProgress(s, base, 600)).toEqual([]);
  });
});
