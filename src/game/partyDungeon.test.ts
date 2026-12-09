import { describe, expect, it, vi } from "vitest";
import { genItem, PARTY_TIME } from "./data";
import { portalItemLevel } from "./equipment";
import { combatDps, getStats, newGame, reducer, SLOTS, todayStr } from "./logic";
import type { BaseSlot, GameState } from "./types";

function randomFrom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

// Фарм-комплектация как в combatBalance: акт-гейт пати снимается напрямую.
function partyReady(level: number): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level };
  s.modal = null;
  s.activity.lastClaimDate = todayStr();
  s.totals.partyWins = 99;
  s.daily.tickets = 1;
  s.campaign = { ...s.campaign, opened: [...(s.campaign.opened || []), "party"] };
  for (const [i, slot] of SLOTS.entries()) {
    const base: BaseSlot = slot.startsWith("ring") ? "ring" : slot as BaseSlot;
    s.equip[slot] = genItem(portalItemLevel(20), 3, "mage", 0, i + 10, base, 20);
    s.slotLevel[slot] = 5;
  }
  s.passives = { power: 10, vitality: 10, arcane_power: 10, arcane_barrier: 10 };
  s.path = "pyro";
  s.atlas = { d1: 5, l1: 5, l2: 5, l3: 5 };
  s.hero.hp = getStats(s).maxHp;
  return s;
}

function fightSeconds(s0: GameState): { s: GameState; t: number } {
  let s = s0;
  let t = 0;
  for (let i = 0; i < Math.ceil((PARTY_TIME + 10) / 0.1); i++) {
    s = reducer(s, { type: "TICK", dt: 0.1 });
    t += 0.1;
    if (s.party && s.party.state !== "fight") break;
  }
  return { s, t };
}

describe("пати-подземелья: босс сложный, пати бьёт", () => {
  it("полная пати укладывает босса T5 лишь к самому концу таймера", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(12345));
    try {
      let s = reducer(partyReady(90), { type: "PARTY_START", tier: 5, bots: [] });
      expect(s.party).not.toBeNull();
      // Хп-пул привязан к дпсу: на фиксированных «6000·tier^1.8» бой кончался за секунды.
      expect(s.party!.bossMaxHp).toBeGreaterThanOrEqual(6000 * Math.pow(5, 1.8) * 0.9);
      const { s: end, t } = fightSeconds(s);
      expect(end.party!.state).toBe("win");
      expect(t).toBeGreaterThanOrEqual(PARTY_TIME * 0.6);
    } finally {
      random.mockRestore();
    }
  });

  it("помощники наносят заметный урон, а не просто стоят в составе", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(777));
    try {
      const s = reducer(partyReady(90), { type: "PARTY_START", tier: 5, bots: [] });
      const heroDps = combatDps(s, getStats(s), { armor: 5 * 55, resist: 5 * 4, lvl: 50 });
      for (const mate of s.party!.mates) expect(mate.dps).toBeGreaterThan(heroDps * 0.1);
    } finally {
      random.mockRestore();
    }
  });

  it("бой показан числами: по боссу и по пати летят урон-тэги", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(4242));
    try {
      let s = reducer(partyReady(90), { type: "PARTY_START", tier: 5, bots: [] });
      for (let i = 0; i < 30; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
      expect(s.party!.fx.length).toBeGreaterThan(0);
      expect(s.party!.fx.some(f => f.kind === "dmg" && f.text.startsWith("-"))).toBe(true);
    } finally {
      random.mockRestore();
    }
  });

  it("босс лупит чаще, чем раз в секунду: за 3 с пати теряет здоровье", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(randomFrom(999));
    try {
      let s = reducer(partyReady(90), { type: "PARTY_START", tier: 5, bots: [] });
      const before = s.party!.heroHp + s.party!.mates.reduce((x, m) => x + m.hp, 0);
      for (let i = 0; i < 30; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
      const after = s.party!.heroHp + s.party!.mates.reduce((x, m) => x + m.hp, 0);
      expect(after).toBeLessThan(before);
    } finally {
      random.mockRestore();
    }
  });
});
