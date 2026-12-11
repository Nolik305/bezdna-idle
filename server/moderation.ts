/**
 * Модерация и личная почта: запросы к БД, не зависящие от HTTP-слоя.
 *
 * Роли: владелец (ADMIN_VK_IDS) видит всё; модератор — жалобы на обычных игроков,
 * удаление сообщений и баны чата. Жалобы на модераторов и на владельца уходят
 * только владельцу, и модератор не может ни забанить, ни разбанить их.
 */

type Query = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };
type Db = Query;

export type Role = "admin" | "moderator" | "player";

export interface Viewer {
  id: number;
  admin: boolean;
  /** Все VK ID владельцев: модератор не должен видеть жалобы и на них. */
  adminIds: number[];
}

const countOf = (res: { rows?: unknown[]; rowCount?: number | null }) => res.rowCount ?? res.rows?.length ?? 0;

export async function isModerator(db: Db, id: number): Promise<boolean> {
  const res = await db.query("SELECT 1 FROM moderators WHERE vk_user_id = $1", [id]);
  return countOf(res) > 0;
}

export async function roleOf(db: Db, id: number, admin: boolean): Promise<Role> {
  if (admin) return "admin";
  return (await isModerator(db, id)) ? "moderator" : "player";
}

/** Модератор не трогает владельцев и других модераторов — ни баном, ни разбаном. */
export async function isProtected(db: Db, targetId: number, adminIds: number[]): Promise<boolean> {
  if (adminIds.includes(targetId)) return true;
  return isModerator(db, targetId);
}

export interface ReportItem {
  id: number;
  kind: string;
  messageId: number;
  reporterId: number;
  authorId: number;
  authorName: string;
  authorIsModerator: boolean;
  content: string;
  reason: string;
  createdAt: number;
  resolved: boolean;
}

export async function listReports(db: Db, viewer: Viewer): Promise<ReportItem[]> {
  const result = await db.query(`
    SELECT r.id, r.kind, r.message_id, r.reporter_vk_id, r.author_vk_id, r.content, r.reason,
           r.created_at, r.resolved_at, p.first_name, p.last_name,
           (m.vk_user_id IS NOT NULL) AS author_is_moderator
      FROM content_reports r
      LEFT JOIN players p ON p.vk_user_id = r.author_vk_id
      LEFT JOIN moderators m ON m.vk_user_id = r.author_vk_id
     WHERE $2::boolean
        OR (m.vk_user_id IS NULL AND NOT (r.author_vk_id = ANY($3::bigint[])))
     ORDER BY (r.resolved_at IS NULL) DESC, r.created_at DESC
     LIMIT 100
  `, [viewer.id, viewer.admin, viewer.adminIds]);
  return result.rows.map(r => ({
    id: Number(r.id),
    kind: String(r.kind),
    messageId: Number(r.message_id),
    reporterId: Number(r.reporter_vk_id),
    authorId: Number(r.author_vk_id),
    authorName: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Бродяга",
    authorIsModerator: Boolean(r.author_is_moderator),
    content: String(r.content ?? ""),
    reason: String(r.reason ?? ""),
    createdAt: new Date(String(r.created_at)).getTime(),
    resolved: Boolean(r.resolved_at),
  }));
}

/** Закрыть обращение. Модератору чужое обращение не закрыть: 0 строк = отказ. */
export async function resolveReport(db: Db, reportId: number, viewer: Viewer): Promise<boolean> {
  const result = await db.query(`
    UPDATE content_reports r
       SET resolved_at = now(), resolved_by = $2
     WHERE r.id = $1 AND r.resolved_at IS NULL
       AND ($3::boolean OR NOT EXISTS (SELECT 1 FROM moderators m WHERE m.vk_user_id = r.author_vk_id))
       AND ($3::boolean OR NOT (r.author_vk_id = ANY($4::bigint[])))
     RETURNING r.id
  `, [reportId, viewer.id, viewer.admin, viewer.adminIds]);
  return countOf(result) > 0;
}

export interface BanItem {
  id: number;
  vk_user_id: number;
  until: number | null;
  reason: string;
  created_at: number;
  admin_id: number;
  name: string;
  avatar_url: string | null;
  active: boolean;
}

/** all = true — история (включая истёкшие), иначе только действующие баны. */
export async function listBans(db: Db, all: boolean): Promise<BanItem[]> {
  const result = await db.query(`
    SELECT b.id, b.vk_user_id, b.banned_until, b.reason, b.created_at, b.admin_id,
           p.first_name, p.last_name, p.avatar_url
      FROM chat_bans b LEFT JOIN players p ON p.vk_user_id = b.vk_user_id
     WHERE $1::boolean OR b.banned_until IS NULL OR b.banned_until > now()
     ORDER BY b.created_at DESC LIMIT 100
  `, [all]);
  const now = Date.now();
  return result.rows.map(r => {
    const until = r.banned_until == null ? null : new Date(String(r.banned_until)).getTime();
    return {
      id: Number(r.id),
      vk_user_id: Number(r.vk_user_id),
      until,
      reason: String(r.reason ?? ""),
      created_at: new Date(String(r.created_at)).getTime(),
      admin_id: Number(r.admin_id),
      name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Бродяга",
      avatar_url: r.avatar_url ?? null,
      active: until == null || until > now,
    };
  });
}

export interface ModeratorItem {
  vk_user_id: number;
  name: string;
  avatar_url: string | null;
  created_at: number;
}

export async function listModerators(db: Db): Promise<ModeratorItem[]> {
  const result = await db.query(`
    SELECT m.vk_user_id, m.created_at, p.first_name, p.last_name, p.avatar_url
      FROM moderators m LEFT JOIN players p ON p.vk_user_id = m.vk_user_id
     ORDER BY m.created_at DESC
  `);
  return result.rows.map(r => ({
    vk_user_id: Number(r.vk_user_id),
    name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Бродяга",
    avatar_url: r.avatar_url ?? null,
    created_at: new Date(String(r.created_at)).getTime(),
  }));
}

/* ---------------- Личная почта ---------------- */

export interface DmThread {
  peerId: number;
  name: string;
  avatar: string | null;
  lastText: string;
  lastTs: number;
  lastFromMe: boolean;
  unread: number;
}

export async function dmThreads(db: Db, id: number): Promise<DmThread[]> {
  const result = await db.query(`
    SELECT t.peer, t.unread, lm.text, lm.created_at, lm.from_vk_id,
           p.first_name, p.last_name, p.avatar_url
      FROM (
        SELECT CASE WHEN from_vk_id = $1 THEN to_vk_id ELSE from_vk_id END AS peer,
               MAX(id) AS last_id,
               COUNT(*) FILTER (WHERE to_vk_id = $1 AND read_at IS NULL)::int AS unread
          FROM private_messages
         WHERE from_vk_id = $1 OR to_vk_id = $1
         GROUP BY 1
      ) t
      JOIN private_messages lm ON lm.id = t.last_id
      LEFT JOIN players p ON p.vk_user_id = t.peer
     ORDER BY lm.id DESC
     LIMIT 50
  `, [id]);
  return result.rows.map(r => ({
    peerId: Number(r.peer),
    name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Бродяга",
    avatar: r.avatar_url ?? null,
    lastText: String(r.text ?? ""),
    lastTs: new Date(String(r.created_at)).getTime(),
    lastFromMe: Number(r.from_vk_id) === id,
    unread: Number(r.unread) || 0,
  }));
}

export interface DmMessage {
  id: number;
  fromId: number;
  toId: number;
  text: string;
  ts: number;
  me: boolean;
}

/** Отдаёт диалог и сразу помечает прочитанным: открыл — значит прочитал. */
export async function dmMessages(db: Db, id: number, peer: number): Promise<DmMessage[]> {
  await db.query(
    "UPDATE private_messages SET read_at = now() WHERE to_vk_id = $1 AND from_vk_id = $2 AND read_at IS NULL",
    [id, peer]
  );
  const result = await db.query(`
    SELECT id, from_vk_id, to_vk_id, text, created_at
      FROM private_messages
     WHERE (from_vk_id = $1 AND to_vk_id = $2) OR (from_vk_id = $2 AND to_vk_id = $1)
     ORDER BY id DESC LIMIT 100
  `, [id, peer]);
  return result.rows.reverse().map(r => {
    const fromId = Number(r.from_vk_id);
    return {
      id: Number(r.id),
      fromId,
      toId: Number(r.to_vk_id),
      text: String(r.text ?? ""),
      ts: new Date(String(r.created_at)).getTime(),
      me: fromId === id,
    };
  });
}

export async function playerExists(db: Db, id: number): Promise<boolean> {
  const res = await db.query("SELECT 1 FROM players WHERE vk_user_id = $1", [id]);
  return countOf(res) > 0;
}

export async function dmInsert(db: Db, from: number, to: number, text: string): Promise<{ id: number; ts: number }> {
  const res = await db.query(
    "INSERT INTO private_messages (from_vk_id, to_vk_id, text) VALUES ($1, $2, $3) RETURNING id, created_at",
    [from, to, text]
  );
  const row = res.rows[0];
  return { id: Number(row.id), ts: new Date(String(row.created_at)).getTime() };
}

export async function dmDelete(db: Db, id: number, messageId: number, canModerate: boolean): Promise<boolean> {
  const res = canModerate
    ? await db.query("DELETE FROM private_messages WHERE id = $1 RETURNING id", [messageId])
    : await db.query("DELETE FROM private_messages WHERE id = $1 AND from_vk_id = $2 RETURNING id", [messageId, id]);
  return countOf(res) > 0;
}

/**
 * Удалить диалог целиком. Строки уходят у обеих сторон — так же, как и удаление
 * одного сообщения выше: переписка хранится одной строкой на сообщение, и «свою
 * копию» без отдельной таблицы на владельца не отделить.
 */
export async function dmDeleteThread(db: Db, id: number, peer: number): Promise<number> {
  const res = await db.query(
    `DELETE FROM private_messages
      WHERE (from_vk_id = $1 AND to_vk_id = $2) OR (from_vk_id = $2 AND to_vk_id = $1)`,
    [id, peer],
  );
  return countOf(res);
}

/**
 * Стирает прочитанное, старше суток. Непрочитанные не трогает: для игрока, который
 * не открыл диалог, сообщение — новости, а не архив, и срок там ещё не пошёл.
 */
export async function dmPurgeRead(db: Db): Promise<number> {
  const res = await db.query(
    "DELETE FROM private_messages WHERE read_at IS NOT NULL AND read_at < now() - interval '24 hours'",
  );
  return countOf(res);
}

/** Сообщение для жалобы: жаловаться на чужую переписку могут только её участники. */
export async function dmForReport(db: Db, messageId: number): Promise<{ fromId: number; toId: number; text: string } | null> {
  const res = await db.query("SELECT from_vk_id, to_vk_id, text FROM private_messages WHERE id = $1", [messageId]);
  const row = res.rows[0];
  if (!row) return null;
  return { fromId: Number(row.from_vk_id), toId: Number(row.to_vk_id), text: String(row.text ?? "") };
}
