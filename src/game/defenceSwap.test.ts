import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SIGIL_PITY, SWAP_SIGIL_STEPS, emptyCampaign, getStats, mobLevel, mitigationProfile, raidBossKill,
  reducer, newGame, spawnRunEnemy, swapArchetype, swapCost, swapPreview, todayStr,
} from "./logic";
import { itemDefenseKey, itemStatRange, normalizeEquipment } from "./equipment";
import type { DefKey } from "./equipment";
import type { GameState, Item, Slot, StatKey } from "./types";

/* =========================================================================
   Печати архетипов: переливка защиты броневой вещи. Половина проверок держит
   инвариант «своё место в ролле сохраняется» и потолок на то, насколько своп
   двигает снижение сетом — если переливка начнёт дарить мощность, это видно тут,
   а не в калиброванных гейтах combatBalance.
   ========================================================================= */

const KEYS: DefKey[] = ["armor", "dodge", "block"];
const ARM: Slot[] = ["helm", "armor", "boots"];

/** Вещь с заданным архетипом и качеством ролла, прогнанная через нормализацию. */
function armour(slot: Slot, depth: number, key: DefKey, q = 0.6, uid = 11): Item {
  const src = { base: slot, ilvl: 1, lootDepth: depth, stats: { [key]: 1 } } as never;
  const stats: Record<string, number> = {};
  for (const k of [key, "defFlat", "defPct"] as StatKey[]) {
    const [lo, hi] = itemStatRange(src, k);
    stats[k] = Math.round((lo + (hi - lo) * q) * 10) / 10;
  }
  return normalizeEquipment({ uid, base: slot, name: `${slot} пробы`, rarity: 3, ilvl: 1, lootDepth: depth, stats, sell: 1 } as Item);
}

const pure = (slot: Slot, key: DefKey, uid: number) => armour(slot, 11, key, 0.6, uid);

/**
 * Крафт открыт, кошелёк толстый, «бонус за онлайн» не выставлен — иначе tick
 * открывает модалку активности, и любой прогон боя упирается в неё.
 */
function rich(over: Partial<GameState> = {}): GameState {
  const s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Проба" });
  return {
    ...s,
    ...over,
    campaign: emptyCampaign({ ...s.campaign, opened: [...(s.campaign.opened || []), "craft"] }),
    activity: { ...s.activity, lastClaimDate: todayStr() },
    hero: { ...s.hero, gold: 20_000_000 },
    resources: { ...s.resources, sigil_iron: 20, sigil_wind: 20, sigil_oath: 20, leather: 900, crystal: 900, darkmatter: 900 },
  };
}

const gear = (s: GameState, items: Item[]): GameState => ({
  ...s,
  equip: { ...s.equip, ...Object.fromEntries(items.map(i => [i.base, i])) } as GameState["equip"],
});

afterEach(() => vi.restoreAllMocks());

describe("swapArchetype: переливка сохраняет ролл", () => {
  it("не бросает кость", () => {
    const spy = vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("RNG в переливке"); });
    for (const slot of ARM) {
      for (const key of KEYS) {
        for (const to of KEYS) expect(() => swapArchetype(pure(slot, key, 3), to)).not.toThrow();
      }
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it("старый архетип исчезает, новый встаёт в свои границы", () => {
    for (const depth of [2, 9, 17]) {
      for (const slot of ARM) {
        for (const from of KEYS) {
          const it0 = armour(slot, depth, from, 0.55);
          for (const to of KEYS.filter(k => k !== from)) {
            const next = swapArchetype(it0, to);
            expect(next.stats?.[from], `${slot}/${depth}/${from}→${to}`).toBeUndefined();
            expect(itemDefenseKey(next), `${slot}/${depth}`).toBe(to);
            const src = { base: slot, ilvl: next.ilvl, lootDepth: depth, stats: { [to]: 1 } } as never;
            const [lo, hi] = itemStatRange(src, to);
            const v = next.stats?.[to] ?? -1;
            expect(v, `значение ${to}`).toBeGreaterThanOrEqual(lo - 0.01);
            expect(v, `значение ${to}`).toBeLessThanOrEqual(hi + 0.01);
          }
        }
      }
    }
  });

  it("качество ролла переезжает: вещь встаёт в свою точку нового ряда", () => {
    // Ряды уклонения и блока шириной в пару очков и с шагом 1 (FLAT в
    // equipment.ts), поэтому процент сохраняется ровно на величину кванта —
    // проверяем ошибку в очках защиты, а не в процентах.
    const at = (it: Item, key: StatKey) => {
      const sig = itemDefenseKey(it) as DefKey;
      const src = { base: it.base, ilvl: it.ilvl, lootDepth: it.lootDepth, stats: { [sig]: 1 } } as never;
      const [lo, hi] = itemStatRange(src, key);
      return { q: ((it.stats?.[key] ?? 0) - lo) / (hi - lo), lo, hi };
    };
    for (const q of [0.12, 0.5, 0.88]) {
      for (const slot of ARM) {
        for (const from of KEYS) {
          const it0 = armour(slot, 13, from, q);
          for (const to of KEYS.filter(k => k !== from)) {
            const next = swapArchetype(it0, to);
            for (const key of [from, "defFlat"] as StatKey[]) {
              const before = at(it0, key);
              const after = at(next, key === from ? to : "defFlat");
              const err = Math.abs(after.q - before.q) * (after.hi - after.lo);
              expect(err, `${slot}/${key} ${from}→${to} (было q=${before.q.toFixed(2)}, стало q=${after.q.toFixed(2)})`).toBeLessThanOrEqual(1);
            }
          }
        }
      }
    }
  });

  it("уровень, редкость и чужие аффиксы не двигаются, счётчик смен растёт", () => {
    const src = armour("armor", 11, "armor", 0.6);
    // Аффикс берём из своего ряда: normalizeEquipment притягивает любое значение
    // ниже floor, и «не тронуто» превратилось бы в «поднято».
    const [hpLo, hpHi] = itemStatRange({ base: src.base, ilvl: src.ilvl, lootDepth: src.lootDepth, stats: { armor: 1 } } as never, "hp");
    const hp = Math.round(hpLo + (hpHi - hpLo) * 0.4);
    const it0 = { ...src, rarity: 4, plus: 2, swaps: 1, stats: { ...src.stats, hp } } as Item;
    const next = swapArchetype(it0, "block");
    expect(next.ilvl).toBe(it0.ilvl);
    expect(next.lootDepth).toBe(it0.lootDepth);
    expect(next.rarity).toBe(4);
    expect(next.plus).toBe(2);
    expect(next.stats?.hp).toBe(hp);
    expect(next.stats?.defPct).toBe(it0.stats?.defPct);
    expect(next.swaps).toBe(2);
  });

  it("legacy-предмет с устаревшим ilvl переливается по своим же диапазонам", () => {
    const honest = pure("helm", "armor", 4);
    const stale = { ...honest, ilvl: 7 } as Item;
    const next = swapArchetype(stale, "dodge");
    expect(next.ilvl).toBe(honest.ilvl);
    const src = { base: next.base, ilvl: next.ilvl, lootDepth: next.lootDepth, stats: { dodge: 1 } } as never;
    const [lo, hi] = itemStatRange(src, "dodge");
    expect(next.stats?.dodge).toBeGreaterThanOrEqual(lo);
    expect(next.stats?.dodge).toBeLessThanOrEqual(hi);
  });

  it("не броня, свой архетип — тот же объект", () => {
    const ring = { uid: 5, base: "ring", name: "Кольцо", rarity: 2, ilvl: 30, stats: { hp: 10 }, sell: 1 } as Item;
    expect(swapArchetype(ring, "armor")).toBe(ring);
    const helm = pure("helm", "dodge", 6);
    expect(swapArchetype(helm, "dodge")).toBe(helm);
  });
});

describe("цена переливки", () => {
  it("печати дорожают по сменам 1→3→6 и держат потолок", () => {
    const it = pure("armor", "armor", 7);
    expect(SWAP_SIGIL_STEPS).toEqual([1, 3, 6]);
    expect([0, 1, 2, 3, 9].map(n => swapCost(it, "dodge", n).sigil.amount)).toEqual([1, 3, 6, 6, 6]);
  });

  it("под каждый архетип своя печать", () => {
    const keys = KEYS.map(to => swapCost(pure("boots", "block", 8), to, 0).sigil.key);
    expect(new Set(keys).size).toBe(3);
  });

  it("дорогая вещь стоит дороже: редкость и глубина зоны", () => {
    const cheap = swapCost(pure("helm", "armor", 9), "dodge", 0);
    const deep = swapCost({ ...pure("helm", "armor", 9), lootDepth: 19 }, "dodge", 0);
    const mythic = swapCost({ ...pure("helm", "armor", 9), rarity: 5 }, "dodge", 0);
    expect(deep.gold).toBeGreaterThan(cheap.gold);
    expect(mythic.gold).toBeGreaterThan(cheap.gold);
    expect(deep.mats.reduce((a, m) => a + m.amount, 0)).toBeGreaterThan(cheap.mats.reduce((a, m) => a + m.amount, 0));
  });
});

describe("reducer SWAP_DEFENCE", () => {
  const bag = (it: Item) => rich({ inv: [it] });

  it("закрыто до крафта: вещь не тронута", () => {
    const it = pure("armor", "armor", 21);
    const s = reducer({ ...rich({ inv: [it] }), campaign: emptyCampaign({}) }, { type: "SWAP_DEFENCE", uid: 21, to: "dodge" });
    expect(s.inv[0].stats?.armor).toBe(it.stats?.armor);
    expect(s.resources.sigil_wind).toBe(20);
    expect(s.toasts.some(t => t.text.includes("крафт"))).toBe(true);
  });

  it("без печатей отказ: инвентарь, ресурсы и золото целы", () => {
    const it = pure("armor", "armor", 22);
    const s0 = rich({ inv: [it] });
    const broke = { ...s0, resources: { ...s0.resources, sigil_wind: 0 }, hero: { ...s0.hero, gold: 99 } };
    const s = reducer(broke, { type: "SWAP_DEFENCE", uid: 22, to: "dodge" });
    expect(s.inv).toHaveLength(1);
    expect(s.inv[0]).toEqual(it);
    expect(s.hero.gold).toBe(99);
    expect(s.toasts.some(t => t.text.includes("Печать Ветра"))).toBe(true);
  });

  it("не хватает материала — тот же инвентарь", () => {
    const it = pure("boots", "block", 23);
    const s0 = rich({ inv: [it] });
    const s = reducer({ ...s0, resources: { ...s0.resources, crystal: 0 } }, { type: "SWAP_DEFENCE", uid: 23, to: "armor" });
    expect(s.inv[0]).toEqual(it);
    expect(s.resources.sigil_iron).toBe(20);
    expect(s.toasts.some(t => t.text.includes("Не хватает"))).toBe(true);
  });

  it("списывает печать, материалы и золото и меняет архетип в сумке", () => {
    const it = pure("helm", "dodge", 24);
    const cost = swapCost(it, "block", 0);
    const s0 = rich({ inv: [it] });
    const s = reducer(s0, { type: "SWAP_DEFENCE", uid: 24, to: "block" });
    const next = s.inv[0];
    expect(itemDefenseKey(next)).toBe("block");
    expect(next.swaps).toBe(1);
    expect(s.resources.sigil_oath).toBe(20 - cost.sigil.amount);
    for (const m of cost.mats) expect(s.resources[m.type], m.type).toBe(s0.resources[m.type] - m.amount);
    expect(s.hero.gold).toBe(20_000_000 - cost.gold);
    expect(s.battle.log[0]).toContain("Расковка");
  });

  it("экипированная вещь остаётся в своём слоте", () => {
    const s = reducer(gear(rich(), [pure("armor", "armor", 25)]), { type: "SWAP_DEFENCE", uid: 25, to: "dodge" });
    expect(s.equip.armor?.uid).toBe(25);
    expect(itemDefenseKey(s.equip.armor!)).toBe("dodge");
  });

  it("три переливки подряд стоят 1+3+6 печатей", () => {
    let s = gear(rich(), [pure("boots", "armor", 26)]);
    for (const to of ["dodge", "block", "dodge"] as DefKey[]) s = reducer(s, { type: "SWAP_DEFENCE", uid: 26, to });
    expect(s.equip.boots?.swaps).toBe(3);
    expect(s.resources.sigil_wind).toBe(20 - (1 + 6));
    expect(s.resources.sigil_oath).toBe(20 - 3);
    expect(itemDefenseKey(s.equip.boots!)).toBe("dodge");
  });

  it("уникалка держит свой архетип", () => {
    const it = { ...pure("helm", "armor", 27), uniqueId: "u1" } as unknown as Item;
    const s = reducer(bag(it), { type: "SWAP_DEFENCE", uid: 27, to: "block" });
    expect(s.inv[0]).toEqual(it);
    expect(s.toasts.some(t => t.text.includes("Уникальная"))).toBe(true);
  });

  it("свой архетип — состояние не меняется вовсе", () => {
    const s = bag(pure("boots", "block", 28));
    expect(reducer(s, { type: "SWAP_DEFENCE", uid: 28, to: "block" })).toBe(s);
  });

  it("кольцо получает подсказку, несуществующий uid молчит", () => {
    const ring = { uid: 29, base: "ring", name: "Кольцо", rarity: 2, ilvl: 30, stats: { hp: 10 }, sell: 1 } as Item;
    const s = bag(ring);
    const warn = reducer(s, { type: "SWAP_DEFENCE", uid: 29, to: "armor" });
    expect(warn.inv[0]).toEqual(ring);
    expect(warn.toasts.some(t => t.text.includes("шлеме"))).toBe(true);
    expect(reducer(s, { type: "SWAP_DEFENCE", uid: 999, to: "armor" })).toBe(s);
  });
});

describe("сет против переливки", () => {
  it("переливка одной вещи двигает снижение сетом не дальше 15 п.п.", () => {
    for (const depth of [1, 6, 12, 20]) {
      const lvl = 35 + depth * 2;
      for (const q of [0.25, 0.65, 0.95]) {
        const s = gear(rich(), ARM.map((slot, i) => armour(slot, depth, KEYS[i], q, 40 + i)));
        for (const slot of ARM) {
          const it = s.equip[slot]!;
          for (const to of KEYS) {
            const { before, after } = swapPreview(s, it, to, lvl);
            expect(Math.abs(after - before) * 100, `d=${depth} q=${q} ${slot}→${to}`).toBeLessThan(15);
          }
        }
      }
    }
  });

  it("награда за переливку — диверсификация: смешанный сет держит лучше чистого", () => {
    for (const depth of [12, 20]) {
      const lvl = 35 + depth * 2;
      const mixed = mitigationProfile(gear(rich(), ARM.map((slot, i) => armour(slot, depth, KEYS[i], 0.65, 60 + i))), lvl);
      for (const key of KEYS) {
        const pureSet = mitigationProfile(gear(rich(), ARM.map((slot, i) => armour(slot, depth, key, 0.65, 70 + i))), lvl);
        expect(mixed, `d=${depth} против чистого ${key}`).toBeGreaterThan(pureSet);
      }
    }
  });

  it("mitigationProfile считает уклон и блок, а не только броню", () => {
    const s = gear(rich(), [armour("armor", 11, "dodge", 0.9, 41), armour("helm", 11, "block", 0.9, 42)]);
    const lvl = mobLevel(s.battle.zone, s.battle.wave, 0);
    const bare = mitigationProfile({ ...s, equip: { ...s.equip, armor: null, helm: null } }, lvl);
    expect(mitigationProfile(s, lvl)).toBeGreaterThan(bare + 0.1);
    const g = getStats(s);
    expect(g.dodge).toBeGreaterThan(0);
    expect(g.block).toBeGreaterThan(0);
  });
});

describe("печати с боссов", () => {
  const raid = () => {
    const s = rich();
    return { ...s, campaign: { ...s.campaign, raid: 1 }, battle: { ...s.battle, zone: 0 } };
  };

  it("восемь сухих главари похода отдают Печать Обета гарантированно", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const s = raid();
    for (let n = 0; n < SIGIL_PITY; n++) {
      s.battle = { ...s.battle, zone: n % 4 };
      raidBossKill(s, 0);
    }
    expect(s.resources.sigil_oath).toBe(20);
    expect(s.sigilDry?.raid).toBe(SIGIL_PITY);
    raidBossKill(s, 0);
    expect(s.resources.sigil_oath).toBe(21);
    expect(s.sigilDry?.raid).toBe(0);
  });

  it("удача работает только в выпадении", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.45);
    const unlucky = raid();
    raidBossKill(unlucky, 0);
    expect(unlucky.resources.sigil_oath).toBe(20);
    expect(unlucky.sigilDry?.raid).toBe(1);
    const lucky = raid();
    raidBossKill(lucky, 60);
    expect(lucky.resources.sigil_oath).toBe(21);
    expect(lucky.sigilDry?.raid).toBe(0);
  });

  /** Главарь погибает одним тиком: волна не последняя, иначе забег кончится до броска. */
  const killBoss = (s0: GameState, kind: "portal" | "exp", wave = 5): GameState => {
    const st: GameState = {
      ...s0,
      modal: null,
      run: { ...s0.run, active: true, kind, depth: 2, wave, bosses: 1, heroT: 1, enemyT: 0, spawnT: 0, cds: {}, vulnPct: 0, vulnT: 0, enemy: null },
    };
    st.run.enemy = { ...spawnRunEnemy(wave, kind, 2), hp: 1, maxHp: 1, boss: true };
    return reducer(st, { type: "TICK", dt: 0.1 });
  };

  it("главарь Портала несёт сталь, Экспедиции — ветер", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const p = killBoss(rich(), "portal");
    expect(p.run.bosses, "главарь должен пасть в этом тике").toBe(2);
    expect(p.resources.sigil_iron).toBe(21);
    expect(p.resources.sigil_wind).toBe(20);
    const e = killBoss(rich(), "exp");
    expect(e.resources.sigil_wind).toBe(21);
    expect(e.resources.sigil_iron).toBe(20);
  });

  it("сухая серия забега копится по своему источнику", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const s = killBoss(rich(), "portal");
    expect(s.resources.sigil_iron).toBe(20);
    expect(s.sigilDry?.portal).toBe(1);
    expect(s.sigilDry?.exp).toBeUndefined();
  });
});
