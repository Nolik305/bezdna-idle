import { clientIpOf } from "./client-ip.ts";

/*---- Журнал действий админки ----
   Правка баланса, выдача предмета, бан и отзыв сессии меняют игру у живых
   людей. Без журнала такое действие нельзя ни разобрать, ни откатить: раньше
   единственным свидетельством был console.warn, а его после рестарта PM2 не
   вернуть. Пиются только записи — чтение баланса или поиск игрока утонули бы
   среди боевой сводки.

   Модуль отдельный потому, что весь остальной сервер устроен так же (moderation,
   arena, account-erase): логика живёт в модуле, а index.ts только зовёт. Так
   журнал можно проверить подставной БД, не поднимая Postgres. */

/**
 * Потолок снимка — 64 КБ, а не пара килобайт: конфиг баланса умеет весить до
 * 256 КБ и перезаписывается целиком, без истории, поэтому журнал — единственное
 * место, где хранится предыдущее значение, из которого потом откатывают числа.
 */
export const AUDIT_DETAIL_LIMIT = 64 * 1024;

type Db = { query(sql: string, params?: unknown[]): Promise<unknown> };
type Req = { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } };

/**
 * Снимок для колонки jsonb. Обрезать посередине нельзя: невалидный JSON не
 * вставится, и журнал потеряет именно то действие, которое хочется разобрать.
 * Поэтому что не влезло — пишется заметкой с длиной и началом.
 */
export function auditDetail(detail: unknown): string | null {
  if (detail === undefined) return null;
  try {
    const full = JSON.stringify(detail);
    if (full.length <= AUDIT_DETAIL_LIMIT) return full;
    return JSON.stringify({ truncated: true, bytes: full.length, preview: full.slice(0, 2000) });
  } catch {
    return null;
  }
}

/**
 * Пишет строку журнала. Никогда не бросает и не ждёт результата: пропущенная
 * запись лучше, чем отказ в выдаче предмета или бана, поэтому запрос уходит
 * без await, а ошибка только логируется.
 */
export function audit(
  db: Db,
  req: Req,
  adminId: number,
  action: string,
  target = "",
  detail?: unknown,
  trustProxy = (process.env.TRUST_PROXY || "1") !== "0",
): void {
  const ip = clientIpOf(req.headers || {}, req.socket?.remoteAddress, trustProxy).slice(0, 64);
  const params = [adminId, action, String(target).slice(0, 120), auditDetail(detail), ip];
  Promise.resolve(db.query(
    "INSERT INTO admin_audit (admin_id, action, target, detail, ip) VALUES ($1, $2, $3, $4::jsonb, $5)",
    params,
  )).catch((error) => console.warn(`[admin] журнал: не записано (${action}): ${error?.message || error}`));
}

/** Последние записи журнала, новые сверху. limit режется, чтобы таблицу нельзя
    было выкачать целиком одним запросом. */
export async function listAudit(db: Db, limit = 100): Promise<unknown[]> {
  const capped = Math.max(1, Math.min(500, Math.trunc(limit) || 100));
  const result = await db.query(
    "SELECT id, admin_id, action, target, detail, ip, created_at FROM admin_audit ORDER BY id DESC LIMIT $1",
    [capped],
  );
  return (result as { rows?: unknown[] }).rows ?? [];
}