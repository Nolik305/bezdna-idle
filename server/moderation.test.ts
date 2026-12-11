import { describe, expect, it } from "vitest";
import {
  roleOf, isProtected, listReports, resolveReport, listBans, listModerators,
  dmThreads, dmMessages, dmInsert, dmDelete, dmDeleteThread, dmPurgeRead, dmForReport, playerExists,
} from "./moderation.ts";

/**
 * БД подставная: отвечает строками и записывает весь SQL. Так видно не только
 * результат, но и то, какими параметрами ушёл запрос — видимость жалоб и
 * защита модераторов держатся именно на условиях в SQL.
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
  return { calls, query: run };
}

const iso = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();
const OWNER = 835693694;

describe("модерация: роли и защита", () => {
  it("роль: владелец, модератор, игрок", async () => {
    expect(await roleOf(fakeDb([]), 1, true)).toBe("admin");
    const mod = fakeDb([{ re: /FROM moderators/, rows: [{ "?column?": 1 }] }]);
    expect(await roleOf(mod, 5, false)).toBe("moderator");
    expect(await roleOf(fakeDb([]), 5, false)).toBe("player");
  });

  it("модератор не трогает владельца и других модераторов", async () => {
    expect(await isProtected(fakeDb([]), OWNER, [OWNER])).toBe(true);
    const mod = fakeDb([{ re: /FROM moderators/, rows: [{ "?column?": 1 }] }]);
    expect(await isProtected(mod, 7, [OWNER])).toBe(true);
    expect(await isProtected(fakeDb([]), 7, [OWNER])).toBe(false);
  });
});

describe("модерация: жалобы", () => {
  const reportRow = {
    id: 3, kind: "dm", message_id: 9, reporter_vk_id: 7, author_vk_id: 42,
    content: "плохое", reason: "мат", created_at: iso(-60), resolved_at: null,
    first_name: "И", last_name: "К", author_is_moderator: true,
  };

  it("модератору уходит фильтр: без жалоб на модераторов и владельцев", async () => {
    const db = fakeDb([{ re: /FROM content_reports/, rows: [reportRow] }]);
    const items = await listReports(db, { id: 5, admin: false, adminIds: [OWNER] });
    expect(db.calls[0].params).toEqual([5, false, [OWNER]]);
    expect(db.calls[0].sql).toMatch(/m\.vk_user_id IS NULL/);
    expect(db.calls[0].sql).toMatch(/r\.author_vk_id = ANY/);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 3, kind: "dm", messageId: 9, reporterId: 7, authorId: 42,
      authorName: "И К", authorIsModerator: true, resolved: false,
    });
  });

  it("владельцу фильтр не нужен — он видит всё", async () => {
    const db = fakeDb([{ re: /FROM content_reports/, rows: [] }]);
    await listReports(db, { id: OWNER, admin: true, adminIds: [OWNER] });
    expect(db.calls[0].params).toEqual([OWNER, true, [OWNER]]);
  });

  it("чужое обращение модератору не закрыть: 0 строк = отказ", async () => {
    const ok = fakeDb([{ re: /UPDATE content_reports/, rows: [{ id: 3 }] }]);
    expect(await resolveReport(ok, 3, { id: 5, admin: false, adminIds: [OWNER] })).toBe(true);
    expect(ok.calls[0].params).toEqual([3, 5, false, [OWNER]]);
    expect(await resolveReport(fakeDb([]), 3, { id: 5, admin: false, adminIds: [OWNER] })).toBe(false);
  });
});

describe("модерация: баны и их история", () => {
  it("история отличается от активных и помечает истёкшие", async () => {
    const rows = [
      { id: 1, vk_user_id: 10, banned_until: null, reason: "мат", created_at: iso(-3600), admin_id: 5, first_name: "А", last_name: "Б", avatar_url: null },
      { id: 2, vk_user_id: 11, banned_until: iso(-60), reason: "", created_at: iso(-7200), admin_id: 5, first_name: null, last_name: null, avatar_url: "u" },
      { id: 3, vk_user_id: 12, banned_until: iso(3600), reason: "спам", created_at: iso(-30), admin_id: 5, first_name: "В", last_name: null, avatar_url: null },
    ];
    const db = fakeDb([{ re: /FROM chat_bans/, rows }]);
    const items = await listBans(db, true);
    expect(db.calls[0].params).toEqual([true]);
    expect(db.calls[0].sql).toMatch(/b\.banned_until > now\(\)/);
    expect(items.map(b => b.active)).toEqual([true, false, true]);
    expect(items[1].name).toBe("Бродяга");
    expect(items[0].admin_id).toBe(5);
    expect(await listBans(fakeDb([{ re: /FROM chat_bans/, rows: [] }]), false)).toEqual([]);
  });

  it("список модераторов", async () => {
    const joined = iso(-100);
    const db = fakeDb([{ re: /FROM moderators m/, rows: [{ vk_user_id: 5, created_at: joined, first_name: "М", last_name: null, avatar_url: "a" }] }]);
    expect(await listModerators(db)).toEqual([
      { vk_user_id: 5, name: "М", avatar_url: "a", created_at: new Date(joined).getTime() },
    ]);
  });
});

describe("личная почта", () => {
  it("диалоги: собеседник, последнее сообщение и непрочитанные", async () => {
    const db = fakeDb([{
      re: /FROM private_messages/,
      rows: [{ peer: 42, unread: 2, text: "привет", created_at: iso(-10), from_vk_id: 42, first_name: "И", last_name: "К", avatar_url: null }],
    }]);
    const [thread] = await dmThreads(db, 7);
    expect(db.calls[0].params).toEqual([7]);
    expect(thread).toMatchObject({ peerId: 42, name: "И К", lastText: "привет", lastFromMe: false, unread: 2 });
  });

  it("открыл диалог — он помечен прочитанным, сообщения по времени", async () => {
    const db = fakeDb([
      { re: /UPDATE private_messages/, rows: [] },
      {
        re: /SELECT id, from_vk_id/,
        rows: [
          { id: 2, from_vk_id: 7, to_vk_id: 42, text: "второе", created_at: iso(-5) },
          { id: 1, from_vk_id: 42, to_vk_id: 7, text: "первое", created_at: iso(-60) },
        ],
      },
    ]);
    const list = await dmMessages(db, 7, 42);
    expect(db.calls[0].sql).toMatch(/SET read_at = now\(\)/);
    expect(db.calls[0].params).toEqual([7, 42]);
    expect(list.map(m => m.text)).toEqual(["первое", "второе"]);
    expect(list.map(m => m.me)).toEqual([false, true]);
  });

  it("своё сообщение удаляет автор, чужое — только модератор", async () => {
    const own = fakeDb([{ re: /DELETE FROM private_messages/, rows: [{ id: 3 }] }]);
    expect(await dmDelete(own, 7, 3, false)).toBe(true);
    expect(own.calls[0].sql).toMatch(/from_vk_id = \$2/);
    expect(own.calls[0].params).toEqual([3, 7]);

    const mod = fakeDb([{ re: /DELETE FROM private_messages/, rows: [{ id: 3 }] }]);
    expect(await dmDelete(mod, 7, 3, true)).toBe(true);
    expect(mod.calls[0].sql).not.toMatch(/from_vk_id = \$2/);
    expect(mod.calls[0].params).toEqual([3]);

    expect(await dmDelete(fakeDb([]), 7, 3, false)).toBe(false);
  });

  it("удаление диалога бьёт в обе стороны и по обоим участникам", async () => {
    const db = fakeDb([{ re: /DELETE FROM private_messages/, rows: [] }]);
    await dmDeleteThread(db, 7, 42);
    expect(db.calls[0].sql).toMatch(/from_vk_id = \$1 AND to_vk_id = \$2/);
    expect(db.calls[0].sql).toMatch(/from_vk_id = \$2 AND to_vk_id = \$1/);
    expect(db.calls[0].params).toEqual([7, 42]);
  });

  it("суточная чистка берёт только прочитанное", async () => {
    const db = fakeDb([{ re: /DELETE FROM private_messages/, rows: [] }]);
    await dmPurgeRead(db);
    expect(db.calls[0].sql).toMatch(/read_at IS NOT NULL/);
    expect(db.calls[0].sql).toMatch(/read_at < now\(\) - interval '24 hours'/);
  });

  it("отправка, жалоба на сообщение и проверка получателя", async () => {
    const ins = fakeDb([{ re: /INSERT INTO private_messages/, rows: [{ id: 9, created_at: iso(0) }] }]);
    expect((await dmInsert(ins, 7, 42, "текст")).id).toBe(9);
    expect(ins.calls[0].params).toEqual([7, 42, "текст"]);

    const rep = fakeDb([{ re: /SELECT from_vk_id, to_vk_id, text/, rows: [{ from_vk_id: 42, to_vk_id: 7, text: "плохое" }] }]);
    expect(await dmForReport(rep, 9)).toEqual({ fromId: 42, toId: 7, text: "плохое" });
    expect(await dmForReport(fakeDb([]), 9)).toBeNull();

    expect(await playerExists(fakeDb([{ re: /FROM players/, rows: [{ "?column?": 1 }] }]), 42)).toBe(true);
    expect(await playerExists(fakeDb([]), 42)).toBe(false);
  });
});
