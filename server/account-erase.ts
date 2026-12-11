/**
 * Счистка данных игрока при удалении персонажа (POST /api/account/delete).
 *
 * Правила VK Mini Apps 1.1.10 требуют по требованию пользователя удалить всё,
 * что он о себе оставил в Приложении: имя, фамилию, аватар, написанные сообщения,
 * жалобы, снятые с него жалобы, имена в турнирной сетке. Строка аккаунта при этом
 * остаётся с одним лишь VK ID: на ней держатся бан и суточный бюджет рекламы, и,
 * уехав вместе с персонажем, они превратили бы удаление в кнопку обхода
 * модерации и в конвейер валюты.
 */

type Query = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };
type Db = Query;

const countOf = (res: { rows?: unknown[]; rowCount?: number | null }) => res.rowCount ?? res.rows?.length ?? 0;

export interface EraseResult {
  guildsHanded: number;
  guildsDissolved: number;
  /** Сколько строк задето по каждой таблице. */
  wiped: Record<string, number>;
}

/**
 * Всё, что делает удаление, кроме проверки кулдауна и уровня. Вызывается внутри
 * транзакции: половина стирания без второй половины оставляет игрока владельцем
 * гильдии с пустым составом.
 */
export async function erasePersonalData(db: Db, vkUserId: number): Promise<EraseResult> {
  // Гильдия переживает владельца: состав получает старейшего, одиночка уносит её
  // с собой. Остальные члены остаются — их данные удалять не за что.
  const owned = await db.query("SELECT id FROM guilds WHERE owner_id = $1", [vkUserId]);
  let guildsHanded = 0;
  let guildsDissolved = 0;
  for (const guild of owned.rows) {
    const next = await db.query(
      `SELECT vk_user_id FROM guild_members WHERE guild_id = $1 AND vk_user_id <> $2 ORDER BY joined_at ASC LIMIT 1`,
      [guild.id, vkUserId]
    );
    const heir = next.rows[0]?.vk_user_id;
    if (heir != null) {
      await db.query(`UPDATE guild_members SET role = 'owner' WHERE guild_id = $1 AND vk_user_id = $2`, [guild.id, heir]);
      await db.query("UPDATE guilds SET owner_id = $1 WHERE id = $2", [heir, guild.id]);
      guildsHanded += 1;
    } else {
      await db.query("DELETE FROM guilds WHERE id = $1", [guild.id]);
      guildsDissolved += 1;
    }
  }

  const wiped: Record<string, number> = {};
  const run = async (label: string, sql: string) => {
    wiped[label] = countOf(await db.query(sql, [vkUserId]));
  };

  // Переписка и чат: это UGC автора, а не архив игры. В чате сообщения и так
  // живут три дня, а user_name дублирует имя из VK.
  await run("chat_messages", "DELETE FROM chat_messages WHERE vk_user_id = $1");
  await run("guild_chat_messages", "DELETE FROM guild_chat_messages WHERE vk_user_id = $1");
  await run("private_messages", "DELETE FROM private_messages WHERE from_vk_id = $1 OR to_vk_id = $1");
  await run("inbox", "DELETE FROM inbox WHERE vk_user_id = $1");
  await run("guild_members", "DELETE FROM guild_members WHERE vk_user_id = $1");

  // Жалобы: собственное заявление удаляем вместе с автором, чужую жалобу на
  // меня оставляем как факт модерации, но снимаем текст моего сообщения.
  await run("reports_mine", "DELETE FROM content_reports WHERE reporter_vk_id = $1");
  await run("reports_content", "UPDATE content_reports SET content = '' WHERE author_vk_id = $1");

  // Друзья игры: список читается в обе стороны, поэтому и чистится в обе.
  await run("player_friends", "DELETE FROM player_friends WHERE owner_vk = $1 OR friend_vk = $1");
  await run("moderators", "DELETE FROM moderators WHERE vk_user_id = $1");

  // Снимок билда в турнире остаётся по двум причинам: по строке считается состав
  // и тех-поражения, а внутри — статы, а не данные человека. Стирание имени
  // превращает бойца в «Бойца» без изменения сетки.
  await run("tournament_entries", "UPDATE guild_tournament_entries SET name = '' WHERE vk_user_id = $1");

  /* duel_history не трогаем намеренно, как и reward_events с referrals: строки
     содержат пару VK ID и цифры MMR, а лимит реваншей и суточный потолок наград
     считаются именно по ним. Их обнуление — тот самый конвейер награды за
     удаление. */

  await run("player", `
    UPDATE players
    SET first_name = '', last_name = '', avatar_url = NULL,
        state = '{}'::jsonb,
        mmr = 1000, wins = 0, losses = 0,
        rank_reward_date = NULL, mmr_season = '', season_best_mmr = 0,
        activity_claim_date = NULL, activity_claim_day = 0,
        reset_nonce = NULL, reset_expires_at = NULL,
        state_revision = state_revision + 1,
        last_delete_at = now(),
        updated_at = now()
    WHERE vk_user_id = $1
  `);

  return { guildsHanded, guildsDissolved, wiped };
}
