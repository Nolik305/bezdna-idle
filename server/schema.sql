CREATE TABLE IF NOT EXISTS players (
  vk_user_id BIGINT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  mmr INTEGER NOT NULL DEFAULT 1000 CHECK (mmr >= 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  rank_reward_date DATE,        -- дата последней ежедневной награды за ранг
  mmr_season TEXT DEFAULT '',   -- текущий сезон MMR (напр. '2026-09')
  season_best_mmr INTEGER DEFAULT 0, -- лучший MMR в текущем сезоне
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  state_revision BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- миграция для существующих БД
ALTER TABLE players ADD COLUMN IF NOT EXISTS rank_reward_date DATE;
ALTER TABLE players ADD COLUMN IF NOT EXISTS mmr_season TEXT DEFAULT '';
ALTER TABLE players ADD COLUMN IF NOT EXISTS season_best_mmr INTEGER DEFAULT 0;
ALTER TABLE players ADD COLUMN IF NOT EXISTS state_revision BIGINT NOT NULL DEFAULT 0;
-- Когда игрока последний раз сожгли «в ноль». Держится на строке аккаунта, а не в
-- состоянии, потому что состояние как раз и вычищается: без отдельной колонки
-- удаление обнуляло бы собственную защиту от конвейера.
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_delete_at TIMESTAMPTZ;

-- Разрешение перезаписать облако локальным сейвом. Раньше это право объявлял сам
-- клиент флагом meta.cloudReset в блобе: подмешав ключ, игрок получал разом и
-- откат счётчиков, и окно догона по возрасту аккаунта, и клампы, считающиеся от
-- собственной подделки. Теперь сервер выдаёт одноразовый nonce с коротким сроком
-- и часовым кулдауном, и разрешает по нему только ОТКАТ вниз.
ALTER TABLE players ADD COLUMN IF NOT EXISTS reset_nonce TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS reset_issued_at TIMESTAMPTZ;
ALTER TABLE players ADD COLUMN IF NOT EXISTS reset_expires_at TIMESTAMPTZ;

-- Сколько «долечных» окон догона игрок получил за сутки. В памяти процесса держать
-- нельзя: рестарт PM2 обнулял счётчик, а окно печатает валюту.
ALTER TABLE players ADD COLUMN IF NOT EXISTS heal_claim_date DATE;
ALTER TABLE players ADD COLUMN IF NOT EXISTS heal_claims_today INTEGER NOT NULL DEFAULT 0;

-- Награда за активность. Дата живёт на строке аккаунта, а не в сейве: гейт
-- «уже сегодня забрали» читался из того же блоба, который игрок может переписать,
-- и /api/activity/claim платил золото с гемами в обход клампов сколько угодно раз.
ALTER TABLE players ADD COLUMN IF NOT EXISTS activity_claim_date DATE;
ALTER TABLE players ADD COLUMN IF NOT EXISTS activity_claim_day INTEGER NOT NULL DEFAULT 0;

-- Рейтинг арены. Калибровка и серия живут на строке аккаунта, а не в сейве:
-- иначе игрок переподписывает блоб и получает новые «первые бои сезона» с
-- увеличенным шагом K, либо сбрасывает серию поражений.
ALTER TABLE players ADD COLUMN IF NOT EXISTS placement_left INTEGER NOT NULL DEFAULT 4;
ALTER TABLE players ADD COLUMN IF NOT EXISTS streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN IF NOT EXISTS best_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_duel_at TIMESTAMPTZ;
-- Итоговое место прошлого сезона: выдаётся один раз при rollover и не меняется,
-- пока сезон не сменился снова.
ALTER TABLE players ADD COLUMN IF NOT EXISTS season_place INTEGER;
-- Сколько дней спада уже списано с текущего простоя. Без счётчика каждый вход в
-- арену снимал бы полную сумму за весь период молчания.
ALTER TABLE players ADD COLUMN IF NOT EXISTS decay_days INTEGER NOT NULL DEFAULT 0;

-- Журнал рейтинговых боёв: история MMR, лимит реваншей и суточный потолок.
-- In-memory счётчики переживают рестарт PM2 плохо, а этот же потолок печатает
-- награду — поэтому считаем по строкам, а не по памяти процесса.
CREATE TABLE IF NOT EXISTS duel_history (
  id BIGSERIAL PRIMARY KEY,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  season TEXT NOT NULL,
  opponent_id BIGINT NOT NULL,
  won BOOLEAN NOT NULL,
  mmr_before INTEGER NOT NULL,
  mmr_after INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  sim_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS duel_history_player_idx ON duel_history (vk_user_id, id DESC);
CREATE INDEX IF NOT EXISTS duel_history_recent_idx ON duel_history (vk_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS players_season_best_idx ON players (season_best_mmr DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS reward_events (
  event_id UUID PRIMARY KEY,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('rewarded_ad', 'game_event')),
  reward JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS players_mmr_idx ON players (mmr DESC, updated_at ASC);
CREATE INDEX IF NOT EXISTS players_updated_idx ON players (updated_at DESC);
CREATE INDEX IF NOT EXISTS players_profile_level_idx
  ON players (((state->'profile'->>'level')::integer))
  WHERE (state->'profile'->>'level') ~ '^[0-9]+$';
CREATE INDEX IF NOT EXISTS reward_events_user_idx ON reward_events (vk_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reward_events_kind_idx ON reward_events (vk_user_id, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS custom_content (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('item', 'set')),
  name TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  drop_chance REAL NOT NULL DEFAULT 0 CHECK (drop_chance >= 0 AND drop_chance <= 100),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inbox (
  id SERIAL PRIMARY KEY,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  item JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS inbox_user_idx ON inbox (vk_user_id, created_at DESC) WHERE claimed = false;

-- Серверный конфиг баланса игры (редкость/статы/шансы дропа/пулы дропа).
-- Одна строка (id=1). Правится из админки, клиент качает при старте —
-- чтобы менять баланс без пересборки/передеплоя фронтенда.
CREATE TABLE IF NOT EXISTS game_config (
  id INTEGER PRIMARY KEY DEFAULT 1,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO game_config (id, config) VALUES (1, '{}'::jsonb) ON CONFLICT (id) DO NOTHING;

-- Чат. Реальные сообщения игроков, хранимые на сервере.
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_created_idx ON chat_messages (created_at DESC);

-- Гильдии (кланы).
CREATE TABLE IF NOT EXISTS guilds (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  tag TEXT NOT NULL DEFAULT '',
  owner_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  xp BIGINT NOT NULL DEFAULT 0,                -- опыт гильдии
  goal_key TEXT NOT NULL DEFAULT 'kills',      -- метрика общей цели ('kills'|'gold')
  goal_value BIGINT NOT NULL DEFAULT 0,        -- накопленное значение цели (коллективное)
  goal_target BIGINT NOT NULL DEFAULT 0,       -- целевое значение (0 = цель не задана)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guilds_name_idx ON guilds (name);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'officer', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_kills BIGINT NOT NULL DEFAULT 0,   -- для расчёта прироста вклада в общую цель
  last_gold BIGINT NOT NULL DEFAULT 0,
  goal_claimed BOOLEAN NOT NULL DEFAULT false, -- забрал ли награду за текущую цель
  PRIMARY KEY (guild_id, vk_user_id)
);
CREATE INDEX IF NOT EXISTS guild_members_user_idx ON guild_members (vk_user_id);
-- Один игрок — одна гильдия. Проверка «уже в гильдии» в /api/guild/create и
-- /api/guild/join стоит отдельным запросом, поэтому два параллельных запроса
-- проходили её оба и игрок оказывался сразу в двух гильдиях: в турнире это
-- ломало тех-поражения, а вклад в цель считался дважды. Индекс ловит гонку в БД.
-- Перед индексом убираем уже накопленные дубликаты: у игрока остаётся самое
-- раннее членство, при равном joined_at — меньший guild_id, чтобы выбор был
-- однозначным. Игрок гильдию не теряет, но гильдия, чей owner_id указывал на
-- удалённую строку, останется без владельца.
DELETE FROM guild_members AS gm
 WHERE EXISTS (
   SELECT 1 FROM guild_members AS other
    WHERE other.vk_user_id = gm.vk_user_id
      AND (other.joined_at, other.guild_id) < (gm.joined_at, gm.guild_id)
 );
CREATE UNIQUE INDEX IF NOT EXISTS guild_members_one_guild_idx ON guild_members (vk_user_id);

-- Гилдейский чат (сообщения только внутри гильдии).
CREATE TABLE IF NOT EXISTS guild_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  guild_id INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guild_chat_created_idx ON guild_chat_messages (guild_id, created_at DESC);

-- Баны в чате (модерация). Забаненный не может писать, пока не истечёт срок.
CREATE TABLE IF NOT EXISTS chat_bans (
  id BIGSERIAL PRIMARY KEY,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  banned_until TIMESTAMPTZ,                   -- когда бан истекает (NULL = вечный)
  reason TEXT NOT NULL DEFAULT '',
  admin_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_bans_user_idx ON chat_bans (vk_user_id);
CREATE INDEX IF NOT EXISTS chat_bans_until_idx ON chat_bans (banned_until);
ALTER TABLE chat_bans ALTER COLUMN banned_until DROP NOT NULL;

-- Реферальная программа. Раньше награду за «инвайт» игрок объявлял сам:
-- в prompt() вводился любой ID, и сейв получал +50 кристаллов без проверки.
-- Теперь платит только сервер: приглашённый — реально новый игрок, его ещё
-- никто не заявил, и у пригласившего есть запас выплат.
CREATE TABLE IF NOT EXISTS referrals (
  invitee_vk_id BIGINT PRIMARY KEY REFERENCES players(vk_user_id) ON DELETE CASCADE,
  inviter_vk_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  gems INTEGER NOT NULL DEFAULT 0 CHECK (gems >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS referrals_inviter_idx ON referrals (inviter_vk_id, created_at DESC);

-- Жалобы игроков на пользовательский контент. Правила VK Mini Apps 2.5.2:
-- одной автоматики мало, нужна кнопка «Пожаловаться»; 2.5.3: разбор в срок.
-- Текст сохраняется снимком — сообщение живёт 3 дня, жалоба может прийти позже.
CREATE TABLE IF NOT EXISTS content_reports (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'guild', 'dm')),
  message_id BIGINT NOT NULL,
  reporter_vk_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  author_vk_id BIGINT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by BIGINT,
  UNIQUE (kind, message_id, reporter_vk_id)
);
CREATE INDEX IF NOT EXISTS content_reports_open_idx ON content_reports (resolved_at, created_at DESC);
-- База, созданная до личной почты, держит CHECK только на ('chat','guild'):
-- жалоба на личное сообщение в неё не попадала бы. Пересоздаём ограничение.
ALTER TABLE content_reports DROP CONSTRAINT IF EXISTS content_reports_kind_check;
ALTER TABLE content_reports ADD CONSTRAINT content_reports_kind_check CHECK (kind IN ('chat', 'guild', 'dm'));

-- Модераторы. Назначает владелец из админки по VK ID, без правки .env и рестарта.
-- Права: жалобы (кроме жалоб на модераторов и владельца), удаление сообщений,
-- баны чата. Баланс, реклама, подарки, поиск игроков и отзыв сессий — только владельцу.
CREATE TABLE IF NOT EXISTS moderators (
  vk_user_id BIGINT PRIMARY KEY REFERENCES players(vk_user_id) ON DELETE CASCADE,
  added_by BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Личная почта: диалоги 1:1 между игроками. На переписку действуют те же правила,
-- что на чат (фильтр мата и ссылок, троттлинг, бан чата) и та же кнопка жалобы.
CREATE TABLE IF NOT EXISTS private_messages (
  id BIGSERIAL PRIMARY KEY,
  from_vk_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  to_vk_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS private_messages_from_idx ON private_messages (from_vk_id, id DESC);
CREATE INDEX IF NOT EXISTS private_messages_to_idx ON private_messages (to_vk_id, id DESC);
-- Сутки после прочтения: чистка идёт по read_at, поэтому индекс только по прочитанным.
CREATE INDEX IF NOT EXISTS private_messages_read_idx ON private_messages (read_at) WHERE read_at IS NOT NULL;

-- Гильдейский турнир: сетка между гильдиями, внутри пары — личные «призрачные»
-- бои. Исход считает сервер по замороженному снимку билда, поэтому шмот, снятый
-- после регистрации, на уже розданную пару влияет только в следующем турнире.
CREATE TABLE IF NOT EXISTS guild_tournaments (
  id SERIAL PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'registration' CHECK (status IN ('registration', 'bracket', 'finished', 'cancelled')),
  sim_version INTEGER NOT NULL DEFAULT 1,
  round INTEGER NOT NULL DEFAULT 0,
  champion_guild_id INTEGER REFERENCES guilds(id) ON DELETE SET NULL,
  registration_ends_at TIMESTAMPTZ NOT NULL,
  round_ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS guild_tournaments_status_idx ON guild_tournaments (status, id DESC);

-- Состав гильдии на турнир: снимок статов и сила на момент регистрации.
CREATE TABLE IF NOT EXISTS guild_tournament_entries (
  tournament_id INTEGER NOT NULL REFERENCES guild_tournaments(id) ON DELETE CASCADE,
  guild_id INTEGER NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  vk_user_id BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL,
  power INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, vk_user_id)
);
CREATE INDEX IF NOT EXISTS guild_tournament_entries_guild_idx ON guild_tournament_entries (tournament_id, guild_id);

-- Пара гильдий в раунде. Пустой guild_b — тех-переход (bye): сетка с нечётным
-- числом гильдий, победитель проходит без боя.
CREATE TABLE IF NOT EXISTS guild_tournament_matches (
  id SERIAL PRIMARY KEY,
  tournament_id INTEGER NOT NULL REFERENCES guild_tournaments(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  guild_a INTEGER REFERENCES guilds(id) ON DELETE SET NULL,
  guild_b INTEGER REFERENCES guilds(id) ON DELETE SET NULL,
  score_a INTEGER NOT NULL DEFAULT 0,
  score_b INTEGER NOT NULL DEFAULT 0,
  winner_guild INTEGER REFERENCES guilds(id) ON DELETE SET NULL,
  bye BOOLEAN NOT NULL DEFAULT false,
  resolved_at TIMESTAMPTZ,
  UNIQUE (tournament_id, round, slot)
);
CREATE INDEX IF NOT EXISTS guild_tournament_matches_round_idx ON guild_tournament_matches (tournament_id, round);

-- Личная дуэль внутри пары: одна строка на каждого бойца отряда. seed задаёт бой
-- навсегда, поэтому пересчёт всегда даёт тот же исход и ту же хронологию.
CREATE TABLE IF NOT EXISTS guild_tournament_duels (
  id SERIAL PRIMARY KEY,
  match_id INTEGER NOT NULL REFERENCES guild_tournament_matches(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  vk_user_id_a BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  vk_user_id_b BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  seed BIGINT NOT NULL,
  winner_vk BIGINT REFERENCES players(vk_user_id) ON DELETE SET NULL,
  tech BOOLEAN NOT NULL DEFAULT false,
  resolved_at TIMESTAMPTZ,
  UNIQUE (match_id, idx)
);
CREATE INDEX IF NOT EXISTS guild_tournament_duels_match_idx ON guild_tournament_duels (match_id);

-- Друзья игры. Не VK-друзья: мини-приложение не умеет слать заявки в VK, а свой
-- список даёт то, ради чего он нужен — видеть своих в чате, топе и карточке.
CREATE TABLE IF NOT EXISTS player_friends (
  owner_vk BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  friend_vk BIGINT NOT NULL REFERENCES players(vk_user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_vk, friend_vk),
  CHECK (owner_vk <> friend_vk)
);
CREATE INDEX IF NOT EXISTS player_friends_owner_idx ON player_friends (owner_vk);

-- Журнал действий админки. Пишутся только записи: чтение баланса или поиск
-- игрока в журнале утонули бы среди боевой сводки. Без него правку конфига,
-- выдачу предмета или бан нельзя ни разобрать, ни откатить — единственное
-- свидетельство было бы console.warn, а его после рестарта PM2 не вернуть.
-- Пиается асинхронно и не ждёт ответа: журнал не должен уметь блокировать
-- админку, а пропущенная строка лучше, чем отказ в выдаче предмета.
CREATE TABLE IF NOT EXISTS admin_audit (
  id BIGSERIAL PRIMARY KEY,
  admin_id BIGINT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail JSONB,
  ip TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON admin_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_admin_idx ON admin_audit (admin_id, created_at DESC);
