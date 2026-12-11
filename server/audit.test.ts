import { describe, expect, it, vi } from "vitest";
import { audit, auditDetail, listAudit, AUDIT_DETAIL_LIMIT } from "./audit.ts";

/**
 * БД подставная, как в moderation.test.ts: отвечает строками и записывает весь
 * SQL с параметрами. Журнал проверяется именно по параметрам — кто, что и куда
 * записал, а не по факту «запрос ушёл».
 */

type Handler = { re: RegExp; rows?: any[] | ((params?: any[]) => any[]) };

function fakeDb(handlers: Handler[] = []) {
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

const req = (headers: Record<string, string> = {}, remoteAddress = "10.0.0.1") =>
  ({ headers, socket: { remoteAddress } }) as any;

const OWNER = 835693694;

describe("журнал: снимок detail", () => {
  it("без снимка — null, а не строка \"undefined\"", () => {
    expect(auditDetail(undefined)).toBeNull();
  });

  it("маленький снимок уходит как есть", () => {
    expect(auditDetail({ enemyDmgBase: 5 })).toBe('{"enemyDmgBase":5}');
  });

  it("что не влезло в потолок — заметка, а не обрезок посередине", () => {
    const big = "x".repeat(AUDIT_DETAIL_LIMIT + 10);
    const full = JSON.stringify({ blob: big });
    const out = JSON.parse(auditDetail({ blob: big })!);
    // Обрезанный посередине JSON не вставился бы в колонку jsonb, и запись
    // потерялась бы именно тогда, когда её больше всего нужно разобрать.
    expect(out.truncated).toBe(true);
    expect(out.bytes).toBe(full.length);
    expect(full.startsWith(out.preview)).toBe(true);
    expect(out.preview.length).toBeLessThanOrEqual(2000);
  });

  it("нессириализуемое не роняет журнал", () => {
    const cyclic: any = {};
    cyclic.self = cyclic;
    expect(auditDetail(cyclic)).toBeNull();
  });
});

describe("журнал: запись действия", () => {
  it("пишет админа, действие, цель и IP", () => {
    const db = fakeDb();
    audit(db, req({ "x-real-ip": "1.2.3.4" }), OWNER, "grant.item", "42", { gem: 100 });
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toMatch(/INSERT INTO admin_audit/);
    expect(db.calls[0].params).toEqual([OWNER, "grant.item", "42", '{"gem":100}', "1.2.3.4"]);
  });

  it("цель режется до 120 символов, чтобы одна запись не раздувала таблицу", () => {
    const db = fakeDb();
    audit(db, req(), OWNER, "ban", "y".repeat(300));
    expect(db.calls[0].params![2]).toBe("y".repeat(120));
  });

  it("берёт последний элемент X-Forwarded-For, а не первый", () => {
    // Первый элемент пишет клиент, поэтому первый = подделываемый. Если журнал
    // уйдёт на него, запись «кто это сделал» будет ложной.
    const db = fakeDb();
    audit(db, req({ "x-forwarded-for": "1.1.1.1, 9.9.9.9" }), OWNER, "act");
    expect(db.calls[0].params![4]).toBe("9.9.9.9");
  });

  it("при TRUST_PROXY=0 пишет сокет, а не заголовок", () => {
    const db = fakeDb();
    audit(db, req({ "x-real-ip": "1.2.3.4" }, "10.0.0.7"), OWNER, "act", "", undefined, false);
    expect(db.calls[0].params![4]).toBe("10.0.0.7");
  });

  it("отказ БД не бросает и не роняет запрос", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = { query: async () => { throw new Error("dbaas down"); } };
    expect(() => audit(db as any, req(), OWNER, "act", "1")).not.toThrow();
    await new Promise(r => setTimeout(r, 0));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("dbaas down"));
    warn.mockRestore();
  });
});

describe("журнал: чтение", () => {
  it("отдаёт строки новыми сверху", async () => {
    const rows = [{ id: 2 }, { id: 1 }];
    const db = fakeDb([{ re: /FROM admin_audit/, rows }]);
    expect(await listAudit(db, 50)).toEqual(rows);
    expect(db.calls[0].params).toEqual([50]);
  });

  it("limit режется сверху и по умолчанию", async () => {
    const rows = [{ id: 1 }];
    const huge = fakeDb([{ re: /FROM admin_audit/, rows }]);
    await listAudit(huge, 99999);
    expect(huge.calls[0].params).toEqual([500]);

    const zero = fakeDb([{ re: /FROM admin_audit/, rows }]);
    await listAudit(zero, 0);
    expect(zero.calls[0].params).toEqual([100]);

    const junk = fakeDb([{ re: /FROM admin_audit/, rows }]);
    await listAudit(junk, Number.NaN);
    expect(junk.calls[0].params).toEqual([100]);
  });
});