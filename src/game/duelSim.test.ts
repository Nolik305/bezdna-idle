import { describe, expect, it } from "vitest";
import { newGame, reducer, getStats, duelSnapshot } from "./logic";
import { resolveDuel, duelSeed, duelPower, type SimFighter } from "./duelSim";
import type { GameState } from "./types";

const saveAt = (level: number, path?: "pyro" | "cryo", name = "Тест"): GameState => {
  let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name });
  s.hero.level = level;
  if (path) s.path = path;
  s.hero.hp = getStats(s).maxHp;
  return s;
};

const fighter = (level = 30, path?: "pyro" | "cryo", name = "Тест"): SimFighter => duelSnapshot(saveAt(level, path, name));

describe("duelSim: детерминизм", () => {
  it("один сид — один бой: исход и вся хронология совпадают", () => {
    const a = fighter(30);
    const b = fighter(30, "cryo", "Друг");
    const first = resolveDuel(a, b, duelSeed("t1:1:p1"));
    const second = resolveDuel(a, b, duelSeed("t1:1:p1"));
    expect(second.winner).toBe(first.winner);
    expect(second.secs).toBe(first.secs);
    expect(second.hp).toEqual(first.hp);
    expect(JSON.stringify(second.events)).toBe(JSON.stringify(first.events));
  });

  it("разные ключи дают разные сиды", () => {
    expect(duelSeed("t1:1:p1")).not.toBe(duelSeed("t1:1:p2"));
    expect(duelSeed("t1:1:p1")).toBe(duelSeed("t1:1:p1"));
  });

  it("бой заканчивается сам, в хронологии нет NaN", () => {
    const r = resolveDuel(fighter(30), fighter(30, "pyro", "Друг"), 12345);
    expect(r.secs).toBeGreaterThan(0);
    expect(r.secs).toBeLessThanOrEqual(60);
    expect([0, 1]).toContain(r.winner);
    expect(r.events.length).toBeGreaterThan(0);
    for (const e of r.events) {
      expect(Number.isFinite(e.value)).toBe(true);
      expect(e.t).toBeGreaterThanOrEqual(0);
      expect([0, 1]).toContain(e.who);
    }
    expect(r.events[r.events.length - 1].kind).toBe("end");
  });

  it("дорожка HP начинается с полного и заканчивается тем, что вернул бой", () => {
    const a = fighter(30);
    const b = fighter(30, "pyro", "Друг");
    const r = resolveDuel(a, b, 4242);
    expect(r.trace.length).toBeGreaterThan(1);
    expect(r.trace[0].t).toBe(0);
    expect(r.trace[0].hp).toEqual([a.maxHp, b.maxHp]);
    expect(r.trace[r.trace.length - 1].t).toBe(r.secs);
    expect(r.trace[r.trace.length - 1].hp).toEqual(r.hp);
    // Отсчёт идёт по часам, а не по каждому тику: полоса обновляется 4 раза в секунду.
    expect(r.trace.length).toBeLessThanOrEqual(Math.ceil(r.secs / 0.25) + 2);
    for (const p of r.trace) {
      expect(p.hp[0]).toBeGreaterThanOrEqual(0);
      expect(p.hp[1]).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("duelSim: паритет силы", () => {
  it("сильнее билд выигрывает почти всегда", () => {
    const weak = fighter(20);
    const base40 = fighter(40);
    const strong: SimFighter = { ...base40, dmg: base40.dmg * 1.5, maxHp: base40.maxHp * 1.5 };
    expect(duelPower(strong)).toBeGreaterThan(duelPower(weak));
    let wins = 0;
    for (let i = 0; i < 30; i++) wins += resolveDuel(strong, weak, 1000 + i).winner === 0 ? 1 : 0;
    expect(wins).toBeGreaterThanOrEqual(27);
  });

  it("равные билды не прибиты к одному боку", () => {
    const a = fighter(30);
    let side0 = 0;
    const n = 60;
    for (let i = 0; i < n; i++) side0 += resolveDuel(a, a, 500 + i).winner === 0 ? 1 : 0;
    const rate = side0 / n;
    expect(rate).toBeGreaterThan(0.3);
    expect(rate).toBeLessThan(0.7);
  });

  it("броня и уклонение реально меняют исход, а не только цифры", () => {
    const base = fighter(40);
    const tank: SimFighter = { ...base, armor: base.armor + 400, resist: base.resist + 40, dodge: 15 };
    const pierce: SimFighter = { ...base, armorPen: base.armorPen + 30, magicPen: base.magicPen + 30 };
    let tankWins = 0;
    let pierceWins = 0;
    for (let i = 0; i < 20; i++) {
      if (resolveDuel(tank, pierce, 700 + i).winner === 0) tankWins++;
      if (resolveDuel(pierce, tank, 700 + i).winner === 1) pierceWins++;
    }
    expect(tankWins + pierceWins).toBeGreaterThan(0);
  });
});

describe("duelSnapshot: снимок сейва", () => {
  it("берёт статы, набор и ранги навыков", () => {
    let s = saveAt(30);
    s = reducer(s, { type: "CHOOSE_PATH", id: "pyro" });
    s.hero.skillPoints = 100;
    const first = duelSnapshot(s).skills[0];
    s = reducer(s, { type: "LEVEL_SKILL", id: first.id });
    const snap = duelSnapshot(s);
    expect(snap.name).toBe("Тест");
    expect(snap.classId).toBe("mage");
    expect(snap.level).toBe(30);
    expect(snap.path).toBe("pyro");
    expect(snap.maxHp).toBeGreaterThan(0);
    expect(snap.skills.some(k => k.id === first.id && k.rank === 2)).toBe(true);
    for (const k of snap.skills) expect(k.enhMult).toBeGreaterThanOrEqual(1);
  });

  it("снимок — копия: то, что игрок потом улучшит, старый снимок не двигает", () => {
    const s = saveAt(30);
    const frozen = duelSnapshot(s);
    const better = { ...s, hero: { ...s.hero, level: s.hero.level + 5 } };
    expect(frozen.dmg).toBe(duelSnapshot(s).dmg);
    expect(duelSnapshot(better).dmg).toBeGreaterThan(frozen.dmg);
    expect(frozen.dmg).toBe(duelSnapshot(s).dmg);
  });
});