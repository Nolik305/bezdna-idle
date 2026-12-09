import { describe, expect, it } from "vitest";
import { AD_DAILY_TOTAL, AD_SLOTS, OFFLINE_CAP_SEC, ONLINE_BONUS, PARTY_TICKETS_DAILY, PARTY_TICKETS_MAX, POTION_CAP } from "./data";
import { newGame, reducer, todayStr } from "./logic";
import type { GameState } from "./types";

/** Окно простоя, которое клиент запомнил при начислении: его и удваивает слот. */
const rested = (over: Partial<GameState> = {}): GameState => ({
  ...newGame(),
  meta: { lastOfflineAt: Date.now(), lastOfflineSec: 3600, lastOfflineGold: 1000, lastOfflineXp: 200 },
  ...over,
});

const claim = (s: GameState, a: { kind: string; gold?: number; xp?: number; potions?: number; blood?: number; ticket?: number }) =>
  reducer(s, { type: "CLAIM_AD", ...a });

describe("rewarded ads", () => {
  it("doubles the recorded offline window once per day", () => {
    const s = rested();
    const next = claim(s, { kind: "offline_bonus", gold: 1000, xp: 200 });
    expect(next.hero.gold).toBe(s.hero.gold + 1000);
    expect(next.totals.goldEarned).toBe(s.totals.goldEarned + 1000);
    expect(next.adClaims).toEqual({ day: todayStr(), kinds: { offline_bonus: 1 } });
    const again = claim(next, { kind: "offline_bonus", gold: 1000, xp: 200 });
    expect(again.hero.gold).toBe(next.hero.gold);
    expect(again.adClaims?.kinds.offline_bonus).toBe(1);
  });

  it("closes the offline modal when the double is taken from it", () => {
    const s = rested({ modal: { t: "offline", gold: 1000, xp: 200, sec: 3600 } });
    const next = claim(s, { kind: "offline_bonus", gold: 1000, xp: 200 });
    expect(next.modal).toBe(null);
  });

  it("never pays more than the window the player actually slept through", () => {
    const s = rested();
    const next = claim(s, { kind: "offline_bonus", gold: 9_999_999, xp: 9_999_999 });
    expect(next.hero.gold).toBe(s.hero.gold + 1000);
    expect(next.hero.xp).toBeLessThan(9_999_999);
  });

  it("refuses the offline slot without a fresh recorded window", () => {
    const plain = { ...newGame(), modal: null };
    expect(claim(plain, { kind: "offline_bonus", gold: 1000, xp: 200 }).hero.gold).toBe(plain.hero.gold);
    const stale = rested({ meta: { lastOfflineAt: Date.now() - 3 * 86_400_000, lastOfflineSec: 3600, lastOfflineGold: 1000, lastOfflineXp: 200 } });
    expect(claim(stale, { kind: "offline_bonus", gold: 1000, xp: 200 }).hero.gold).toBe(stale.hero.gold);
    const tooShort = rested({ meta: { lastOfflineAt: Date.now(), lastOfflineSec: 5, lastOfflineGold: 3, lastOfflineXp: 1 } });
    expect(claim(tooShort, { kind: "offline_bonus", gold: 3, xp: 1 }).hero.gold).toBe(tooShort.hero.gold);
  });

  it("caps the offline window at what the client could have earned", () => {
    expect(OFFLINE_CAP_SEC).toBeGreaterThan(0);
    const s = rested({ meta: { lastOfflineAt: Date.now(), lastOfflineSec: 28_800, lastOfflineGold: 5000, lastOfflineXp: 900 } });
    const next = claim(s, { kind: "offline_bonus", gold: 5000, xp: 900 });
    expect(next.hero.gold).toBe(s.hero.gold + 5000);
  });

  it("grants potions and blood only up to the slot definition", () => {
    const s = { ...newGame(), modal: null };
    const potions = claim(s, { kind: "potions", potions: 99 });
    expect(potions.hero.potions).toBe(Math.min(POTION_CAP, s.hero.potions + (AD_SLOTS.potions.potions || 0)));
    const blood = claim(s, { kind: "blood", blood: 99 });
    expect(blood.blood).toBe(s.blood + (AD_SLOTS.blood.blood || 0));
    expect(blood.shards).toBe(s.shards);
  });

  it("party ticket from an ad stacks above the daily free three but stops at the cap", () => {
    let s: GameState = { ...newGame(), modal: null };
    for (let i = 0; i < AD_SLOTS.party_ticket.daily; i++) s = claim(s, { kind: "party_ticket", ticket: 99 });
    expect(s.daily.tickets).toBe(Math.min(PARTY_TICKETS_MAX, PARTY_TICKETS_DAILY + AD_SLOTS.party_ticket.daily));
    expect(claim(s, { kind: "party_ticket", ticket: 99 }).daily.tickets).toBe(s.daily.tickets);
  });

  it("caps a slot at its own daily limit", () => {
    let s: GameState = { ...newGame(), modal: null };
    for (let i = 0; i < AD_SLOTS.potions.daily; i++) s = claim(s, { kind: "potions", potions: 3 });
    const full = newGame().hero.potions + 3 * AD_SLOTS.potions.daily;
    expect(s.hero.potions).toBe(full);
    expect(claim(s, { kind: "potions", potions: 3 }).hero.potions).toBe(full);
  });

  it("holds the global daily budget across slots", () => {
    const s: GameState = { ...newGame(), modal: null, adClaims: { day: todayStr(), kinds: { probe: AD_DAILY_TOTAL } } };
    expect(claim(s, { kind: "blood", blood: 3 }).blood).toBe(s.blood);
  });

  it("resets the budget on a new day", () => {
    const s: GameState = { ...newGame(), modal: null, adClaims: { day: "2000-01-01", kinds: { blood: 9 } } };
    const next = claim(s, { kind: "blood", blood: 3 });
    expect(next.blood).toBe(s.blood + 3);
    expect(next.adClaims).toEqual({ day: todayStr(), kinds: { blood: 1 } });
  });

  it("rejects a kind that is not on the list", () => {
    const s = { ...newGame(), modal: null };
    const next = claim(s, { kind: "gold_factory", gold: 1e9, xp: 1e9, potions: 99 });
    expect(next.hero.gold).toBe(s.hero.gold);
    expect(next.blood).toBe(s.blood);
    expect(next.adClaims).toBeUndefined();
  });

  describe("бонус за онлайн", () => {
    it("не платит раньше времени и не платит дважды за сутки", () => {
      const s: GameState = { ...newGame(), modal: null, online: { date: todayStr(), sec: 0, claimed: false, at: Date.now() } };
      expect(reducer(s, { type: "ONLINE_CLAIM" })).toBe(s);
      const ready = { ...s, online: { ...s.online!, sec: ONLINE_BONUS.sec } };
      const got = reducer(ready, { type: "ONLINE_CLAIM" });
      expect(got.hero.gems).toBe(ready.hero.gems + ONLINE_BONUS.gems);
      expect(got.blood).toBe(ready.blood + ONLINE_BONUS.blood);
      expect(got.totals.blood).toBe(ready.totals.blood + ONLINE_BONUS.blood);
      expect(got.campaign.passes).toBe((ready.campaign.passes ?? 0) + ONLINE_BONUS.passes);
      expect(got.daily.tickets).toBe(Math.min(PARTY_TICKETS_MAX, ready.daily.tickets + ONLINE_BONUS.tickets));
      expect(got.online!.claimed).toBe(true);
      expect(reducer(got, { type: "ONLINE_CLAIM" })).toBe(got);
    });

    it("вчерашний прогресс сгорает, а тики заводят счётчик заново", () => {
      const stale: GameState = { ...newGame(), modal: null, online: { date: "2000-01-01", sec: 1e9, claimed: false, at: 0 } };
      expect(reducer(stale, { type: "ONLINE_CLAIM" })).toBe(stale);
      const after = reducer(stale, { type: "TICK", dt: 0.1 });
      expect(after.online?.date).toBe(todayStr());
      expect(after.online!.sec).toBeLessThan(ONLINE_BONUS.sec);
    });
  });
});
