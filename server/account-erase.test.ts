import { describe, expect, it } from "vitest";
import { erasePersonalData } from "./account-erase.ts";

/**
 * БД подставная: записывает весь SQL. Для стирания данных важны не только те
 * таблицы, которых коснулись, но и те, до которых не дошли — бан и бюджет
 * рекламы переживают удаление по умыслу, а не по забывчивости.
 */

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
  return { calls, query: run, sql: () => calls.map((c) => c.sql.replace(/\s+/g, " ").trim()).join(" | ") };
}

const ME = 835693694;

describe("стирание данных: персональные поля", () => {
  it("обезличивает игрока вместо удаления строки", async () => {
    const db = fakeDb([]);
    await erasePersonalData(db, ME);
    const player = db.calls.find((c) => /UPDATE players/.test(c.sql));
    expect(player?.sql).toContain("first_name = ''");
    expect(player?.sql).toContain("last_name = ''");
    expect(player?.sql).toContain("avatar_url = NULL");
    expect(player?.sql).toContain("state = '{}'::jsonb");
    expect(player?.sql).toContain("last_delete_at = now()");
    expect(player?.sql).toContain("state_revision = state_revision + 1");
    expect(player?.params).toEqual([ME]);
  });

  it("удаляет всё написанное игроком", async () => {
    const db = fakeDb([]);
    await erasePersonalData(db, ME);
    for (const table of ["chat_messages", "guild_chat_messages", "private_messages", "inbox", "player_friends", "moderators"]) {
      expect(db.sql(), table).toContain(`DELETE FROM ${table}`);
    }
    expect(db.sql()).toContain("DELETE FROM content_reports WHERE reporter_vk_id = $1");
    expect(db.sql()).toContain("UPDATE content_reports SET content = '' WHERE author_vk_id = $1");
    expect(db.sql()).toContain("UPDATE guild_tournament_entries SET name = '' WHERE vk_user_id = $1");
  });

  it("сообщения и друзья чистятся в обе стороны переписки", async () => {
    const db = fakeDb([]);
    await erasePersonalData(db, ME);
    expect(db.sql()).toContain("WHERE from_vk_id = $1 OR to_vk_id = $1");
    expect(db.sql()).toContain("WHERE owner_vk = $1 OR friend_vk = $1");
  });
});

describe("стирание данных: что обязано выжить", () => {
  const survivors = ["chat_bans", "reward_events", "referrals", "duel_history", "guild_xp"];

  it("не трогает баны, рекламный бюджет, рефералов и историю дуэлей", async () => {
    const db = fakeDb([]);
    await erasePersonalData(db, ME);
    for (const table of survivors) {
      expect(db.sql(), table).not.toMatch(new RegExp(`(DELETE FROM|UPDATE)\\s+${table}\\b`));
    }
    expect(db.sql()).not.toMatch(/DELETE FROM players/);
  });

  it("не выдаёт в SQL ничего, кроме VK ID", async () => {
    const db = fakeDb([]);
    await erasePersonalData(db, ME);
    expect(db.calls.every((c) => (c.params ?? []).every((p) => p === ME || typeof p === "number"))).toBe(true);
  });
});

describe("стирание данных: гильдия", () => {
  it("состав получает старейшего, а не остаётся без владельца", async () => {
    const db = fakeDb([
      { re: /FROM guilds WHERE owner_id/, rows: [{ id: 7 }] },
      { re: /FROM guild_members WHERE guild_id/, rows: [{ vk_user_id: 111 }] },
    ]);
    const res = await erasePersonalData(db, ME);
    expect(res.guildsHanded).toBe(1);
    expect(res.guildsDissolved).toBe(0);
    expect(db.sql()).toContain("UPDATE guild_members SET role = 'owner'");
    expect(db.sql()).toContain("UPDATE guilds SET owner_id = $1");
    expect(db.sql()).not.toContain("DELETE FROM guilds");
  });

  it("одиночка уносит гильдию с собой", async () => {
    const db = fakeDb([{ re: /FROM guilds WHERE owner_id/, rows: [{ id: 7 }] }]);
    const res = await erasePersonalData(db, ME);
    expect(res.guildsHanded).toBe(0);
    expect(res.guildsDissolved).toBe(1);
    expect(db.sql()).toContain("DELETE FROM guilds WHERE id = $1");
  });

  it("счётчики стёртых строк приходят из rowCount", async () => {
    const db = fakeDb([{ re: /DELETE FROM chat_messages/, rows: [{ id: 1 }, { id: 2 }, { id: 3 }] }]);
    const res = await erasePersonalData(db, ME);
    expect(res.wiped.chat_messages).toBe(3);
    expect(res.wiped.player).toBe(0);
  });
});
