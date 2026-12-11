import { describe, expect, it } from "vitest";
import { buildGrant, type GrantRequest } from "./adminGrant";
import { newGame, reducer } from "../game/logic";
import type { GameState, Item } from "../game/types";

/**
 * Выдача проверяется не по форме тела, а по тому, что с ним делает редуктор:
 * именно INBOX_ADD решает, вещь это или валюта. Поэтому здесь прогон через
 * reducer, а не сверка полей — иначе тест подтвердил бы структуру, которую
 * клиент всё равно не читает.
 */
const apply = (payload: ReturnType<typeof buildGrant>): GameState =>
  reducer(newGame(), { type: "INBOX_ADD", items: [payload.item as unknown as Item] });

describe("выдача: валюта", () => {
  it("золото и кристаллы ложатся на героя, рюкзак не растёт", () => {
    const next = apply(buildGrant(42, { mode: "currency", gold: 5000, gems: 7 }));
    expect(next.hero.gold).toBe(newGame().hero.gold + 5000);
    expect(next.hero.gems).toBe(newGame().hero.gems + 7);
    expect(next.inv).toHaveLength(0);
  });

  it("цель — vk_user_id из формы, а не из тела предмета", () => {
    expect(buildGrant(42, { mode: "currency", gold: 1, gems: 0 }).vk_user_id).toBe(42);
  });

  it("отрицательная сумма не уходит в минус: начисляется ноль", () => {
    const next = apply(buildGrant(1, { mode: "currency", gold: -500, gems: -3 }));
    expect(next.hero.gold).toBe(newGame().hero.gold);
    expect(next.hero.gems).toBe(newGame().hero.gems);
  });
});

describe("выдача: предмет", () => {
  const item: Extract<GrantRequest, { mode: "item" }> = {
    mode: "item", base: "weapon", rarity: 3, ilvl: 40, sell: 180,
    name: "Клинок бездны", stats: [{ key: "dmg", value: 25 }, { key: "crit", value: 0 }],
  };

  it("попадает в рюкзак как вещь, а не как валюта", () => {
    const before = newGame();
    const next = apply(buildGrant(7, item));
    expect(next.inv).toHaveLength(before.inv.length + 1);
    expect(next.hero.gold).toBe(before.hero.gold);
    const granted = next.inv[next.inv.length - 1];
    expect(granted.name).toBe("Клинок бездны");
    expect(granted.stats.dmg).toBe(25);
  });

  it("uid обязателен: без него клиент счёл бы предмет валютой и выдал ноль", () => {
    const { item: built } = buildGrant(7, item);
    expect("uid" in built).toBe(true);
    expect(Number.isSafeInteger(built.uid)).toBe(true);
    // Ловушка молчаливой нулевой выдачи: если uid не собрать, INBOX_ADD уходит в
    // ветку gold/gems, а их в теле предмета нет — «Выдано ✓» при пустом рюкзаке.
    const noUid: Record<string, unknown> = { ...built };
    delete noUid.uid;
    const next = reducer(newGame(), { type: "INBOX_ADD", items: [noUid as unknown as Item] });
    expect(next.inv).toHaveLength(0);
    expect(next.hero.gold).toBe(newGame().hero.gold);
  });

  it("нулевой стат не уезжает на сервер, чтобы не раздувать снимок журнала", () => {
    const { item: built } = buildGrant(7, item);
    expect(built.stats).toEqual({ dmg: 25 });
  });

  it("пустое название заменяется на слот, чтобы вещь не была безымянной", () => {
    const { item: built } = buildGrant(7, { ...item, mode: "item", name: "   " });
    expect(built.name).toBe("Оружие владельца");
  });

  it("числа режутся до разумных границ", () => {
    // Значения заведомо вне границ: форма их не проверяет, поэтому режет сборщик.
    const broken = { ...item, mode: "item", ilvl: 0, sell: -5, rarity: 9 } as unknown as GrantRequest;
    const { item: built } = buildGrant(7, broken);
    expect(built.ilvl).toBe(1);
    expect(built.sell).toBe(1);
    expect(built.rarity).toBe(5);
  });
});