import { describe, expect, it } from "vitest";
import { buildCard, PUBLIC_SLOTS } from "./player-card";

/**
 * Карточка — первый случай, когда сервер отдаёт кусок чужого сейва. Тест
 * держит единственную границу, которая тут имеет значение: из блока equip
 * наружу выходят только восемь названных полей, а всё остальное (золото,
 * сумка, Портал) не выходит ни при каких ключах в исходнике.
 */
const NOW = Date.parse("2026-12-11T12:00:00Z");
const opts = { isFriend: false, nowMs: NOW };

const row = (over: Record<string, unknown> = {}) => ({
  vk_user_id: 77,
  first_name: "Марфа",
  last_name: "Платьева",
  avatar_url: "https://sun99.userapi.com/a.jpg",
  mmr: 1450,
  wins: 30,
  losses: 12,
  updated_epoch: NOW - 60_000,
  profile: { classId: "mage", level: 42, power: 5000 },
  gear: {},
  ...over,
});

describe("публичная карточка игрока", () => {
  it("обычная строка собирается целиком", () => {
    const card = buildCard(row(), opts);
    expect(card).toMatchObject({ uid: 77, name: "Марфа Платьева", level: 42, classId: "mage", mmr: 1450, online: true, isFriend: false });
    expect(card.guild).toBeNull();
  });

  it("из equipment уходят только слот, имя, редкость, ilvl и уникальник", () => {
    const card = buildCard(row({
      gear: {
        weapon: {
          uid: "w1", base: "staff", name: "Посох Безмолвия", rarity: 4, ilvl: 118,
          stats: { dmg: 40, crit: 8 }, sell: 91_000, swaps: 3, abyss: true,
          gold: 9_999_999, gems: 400, secret: "подсказка",
        },
      },
    }), opts);
    expect(card.gear).toEqual([{ slot: "weapon", name: "Посох Безмолвия", rarity: 4, ilvl: 118, uniqueId: null }]);
    expect(JSON.stringify(card)).not.toContain("91");
    expect(JSON.stringify(card)).not.toContain("подсказка");
  });

  it("неизвестные ключи сейва не превращаются в поля карточки", () => {
    const hostile = row({
      state: '{"gold":123,"inv":[1,2,3]}',
      gear: { charm: { name: "такого слота нет" }, weapon: { name: "Меч", rarity: 2, ilvl: 30, uid: "x" } },
    }) as Record<string, unknown>;
    const card = buildCard(hostile, opts);
    expect(Object.keys(card).sort()).toEqual([
      "avatar", "classId", "gear", "guild", "isFriend", "lastSeen", "level",
      "losses", "mmr", "name", "online", "power", "uid", "wins",
    ]);
    expect(card.gear.map(g => g.slot)).toEqual(["weapon"]);
    expect(card.gear.map(g => g.slot)).not.toContain("charm");
  });

  it("только восемь слотов и не больше, порядок фиксированный", () => {
    const full = Object.fromEntries(PUBLIC_SLOTS.map(s => [s, { name: `вещь ${s}`, rarity: 1, ilvl: 10 }]));
    const card = buildCard(row({ gear: { ...full, ring1: { name: "Кольцо", rarity: 3, ilvl: 44 } } }), opts);
    expect(card.gear).toHaveLength(PUBLIC_SLOTS.length);
    expect(card.gear[0].slot).toBe("weapon");
    expect(card.gear.map(g => g.slot)).toEqual([...PUBLIC_SLOTS]);
  });

  it("ссылка на аватар принимает только https, имена чистятся от углов", () => {
    const card = buildCard(row({
      avatar_url: "http://evil/x.png",
      first_name: "<script>Марфа",
    }), opts);
    expect(card.avatar).toBeNull();
    expect(card.name).not.toContain("<");
  });

  it("офлайн считается по возрасту сейва, а сломанное время — это офлайн", () => {
    expect(buildCard(row({ updated_epoch: NOW - 40 * 60_000 }), opts).online).toBe(false);
    expect(buildCard(row({ updated_epoch: undefined }), opts).online).toBe(false);
    expect(buildCard(row({ profile: null, gear: null }), opts).level).toBe(1);
  });

  it("числа не уезжают за разумные пределы, что бы ни лежало в jsonb", () => {
    const card = buildCard(row({
      mmr: -50_000, wins: 1e12, profile: { classId: "paladin", level: 1e9, power: "много" },
      gear: { weapon: { name: "X", rarity: 99, ilvl: -7 } },
    }), opts);
    expect(card).toMatchObject({ mmr: 0, wins: 9_999_999, classId: null, level: 9999, power: 0 });
    expect(card.gear[0]).toMatchObject({ rarity: 5, ilvl: 0 });
  });
});
