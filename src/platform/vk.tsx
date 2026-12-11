import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import bridge from "@vkontakte/vk-bridge";
import type { ClassId, GameState, InboxReward, Item, PartyBotProfile, RatedDuel } from "../game/types";
import type { SimFighter, SimResult } from "../game/duelSim";
import { AD_UNLOCK_MS } from "../game/data";
import { readSkillAttempt, skillAttemptKey, SkillMutationBarrier, type PendingSkillAttempt } from "./skill-transaction";
import { addFriendDev, friendsDev, guildMineDev, playerCardDev, removeFriendDev, tournamentFightDev, tournamentRegisterDev, tournamentStartDev, tournamentStateDev } from "./devGuildWorld";

export interface SkillEnhancementResult {
  state?: GameState | null;
  revision?: number;
  error?: string;
  outcome?: { eventId: string; skillId: string; success: boolean; rankBefore: number; rankAfter: number; cost: number };
}

type SkillHydrate = (state: GameState) => Promise<void>;

export interface VkUser {
  id: number;
  first_name: string;
  last_name: string;
  photo_100?: string;
  photo_200?: string;
}

export interface VkFriend extends VkUser {
  online?: number;
}

export interface VkLeaderboardItem {
  vk_user_id: number;
  first_name: string;
  last_name: string;
  name?: string;
  avatar_url?: string;
  mmr: number;
  wins: number;
  losses: number;
  place?: number;
  rank?: string;
  rank_color?: string;
  streak?: number;
  best?: number;
  /** Движение рейтинга за сутки — из истории боёв, а не со слов клиента. */
  delta_day?: number;
}

export interface VkServerProfile {
  classId: ClassId;
  level: number;
  power: number;
}

export interface RewardGrant {
  gold?: number;
  xp?: number;
  potions?: number;
  blood?: number;
  ticket?: number;
  bpXp?: number;
  mats?: Record<string, number>;
  remaining?: number;
}

export interface ActivityClaimResult {
  state: GameState | null;
  revision?: number;
  error?: string;
}

export interface DuelOpponent {
  id: number;
  name: string;
  avatar?: string | null;
  classId: ClassId;
  level: number;
  power: number;
  mmr: number;
  wins: number;
  losses: number;
}

/** Короткий срез арены, который сервер возвращает вместе с боем. */
export interface ArenaState {
  mmr: number;
  place: number;
  streak: number;
  placementLeft: number;
  duelsToday: number;
  dailyLimit: number;
}

/** Ответ `/api/duel/opponent`: исход уже посчитан, `duel === null` — боя нет. */
export interface DuelDraw {
  duel: RatedDuel | null;
  opponent?: DuelOpponent | null;
  reason?: string;
  arena?: ArenaState | null;
  error?: string;
}

export interface ArenaSummary {
  mmr: number;
  rank: string;
  rankColor: string;
  wins: number;
  losses: number;
  streak: number;
  bestStreak: number;
  best: number;
  place: number;
  seasonPlace: number | null;
  season: string;
  daysLeft: number;
  placementLeft: number;
  duelsToday: number;
  dailyLimit: number;
  rematchLimit: number;
  decayDaysIdle: number;
  history: { opponentId: number; won: boolean; delta: number; mmr: number; at: string }[];
}

export type CloudStatus = "offline" | "syncing" | "saved" | "error" | "conflict";

// Кастомный контент, созданный админом. Может быть отдельным предметом ('item')
// или целым сетом ('set'). Поля data — в терминах типов игры (Item / SetDef).
export interface AdminContent {
  id: string;
  kind: "item" | "set";
  name: string;
  data: Record<string, unknown>;
  drop_chance: number; // 0..100, шанс выпасть в пуле дропа
  enabled: boolean;
  updated_at?: string;
}

/** Строка журнала действий админки (пишет server/audit.ts). */
export interface AdminAuditRow {
  id: number;
  admin_id: number;
  action: string;
  target: string;
  detail: unknown;
  ip: string;
  created_at: string;
}

/** Игрок из поиска админки: ровно то, по чему его находят и выбирают целью. */
export interface AdminPlayerRow {
  vk_user_id: number;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  mmr: number;
  wins: number;
  losses: number;
}

interface VkContextValue {
  ready: boolean;
  inVk: boolean;
  launchParams: string;
  user: VkUser | null;
  friends: VkFriend[];
  serverMmr: number | null;
  serverProfile: VkServerProfile | null;
  leaderboard: VkLeaderboardItem[];
  cloudStatus: CloudStatus;
  cloudDetail: string;
  /** Причина, по которой облако отказалось принимать сейв этого устройства: "" — конфликта нет. */
  cloudConflict: "" | "revision" | "progress";
  /** Взять сейв из облака и играть дальше от него (несинхронизированный локальный прогресс теряется). */
  pullCloudState: () => Promise<GameState | null>;
  /** Разово перезаписать облако сейвом этого устройства: сервер даёт по этому праву только откат вниз, клампы остаются. */
  pushLocalOverCloud: (state: GameState) => Promise<boolean>;
  diag: string;
  initStage: string;
  showRewardedAd: (rewardKind: string) => Promise<RewardGrant | null>;
  /** Есть ли сейчас в каталоге VK вознаграждаемый ролик (VKWebAppCheckNativeAds). */
  adReady: boolean;
  checkRewardedAds: () => Promise<boolean>;
  /** Момент запуска приложения: реклама до истечения паузы не показывается нигде. */
  bootAt: number;
  /** До этого момента слоты молчат: сервер отбил выдачу или бюджет выбран весь. */
  adMutedUntil: number;
  syncProfile: (profile: { classId: ClassId; level: number; power: number }) => Promise<void>;
  loadGameState: (signal?: AbortSignal) => Promise<{ ok: boolean; state: GameState | null; revision?: number; offlineSec?: number; serverNow?: number }>;
  saveGameState: (state: GameState) => Promise<boolean>;
  deleteAccount: (expectedLevel: number) => Promise<{ ok: boolean; error?: string; retryAfterSec?: number }>;
  claimActivity: () => Promise<ActivityClaimResult>;
  enhancementPending: boolean;
  enhancementBusy: boolean;
  pendingSkillId: string | null;
  isEnhancementLocked: () => boolean;
  canStartEnhancement: () => boolean;
  enhanceSkill: (state: GameState, skillId: string, hydrate: SkillHydrate) => Promise<SkillEnhancementResult>;
  /** Снять паузу зависшей попытки усиления: серверные ранги и траты это не меняет. */
  abandonEnhancementAttempt: () => Promise<void>;
  getPartyBots: (tier: number) => Promise<PartyBotProfile[]>;
  /** Один вызов = один бой, уже разрешённый сервером (рейтинг двигается там же). */
  drawDuel: () => Promise<DuelDraw | null>;
  arenaSummary: () => Promise<ArenaSummary | null>;
  /** Таблица: глобальная или только своя гильдия; null — запрос не прошёл. */
  fetchLeaderboard: (scope?: "global" | "guild") => Promise<{ items: VkLeaderboardItem[]; me: VkLeaderboardItem | null } | null>;
  share: (text: string) => Promise<void>;
  /** Скопировать контакт/текст: в VK через мост, в превью — через clipboard API. */
  copyText: (text: string) => Promise<boolean>;
  loadFriends: () => Promise<number>;
  claimInvite: (inviteeVkId: number) => Promise<{ ok: boolean; gems?: number; error?: string }>;
  isAdmin: boolean;
  fetchCustomItems: () => Promise<AdminContent[]>;
  fetchInbox: () => Promise<Item[]>;
  claimInbox: () => Promise<Item[]>;
  fetchBalance: () => Promise<Record<string, unknown> | null>; // публичный конфиг баланса
  adminGetBalance: () => Promise<Record<string, unknown> | null>;
  adminSaveBalance: (config: Record<string, unknown>) => Promise<boolean>;
  adminAdsStats: () => Promise<AdStats | null>;
  // ---- Админка: игроки, выдача, контент, журнал ----
  // Везде null = «запрос не удался», пустой массив = «строк нет». Панель по
  // этому различию рисует ошибку, а не пустой список: иначе на сетевом сбое
  // админ видит «игроков нет» и вместо повтора запроса уходит выдавать предмет
  // не туда.
  adminAudit: (limit?: number) => Promise<AdminAuditRow[] | null>;
  adminPlayers: (q: string) => Promise<AdminPlayerRow[] | null>;
  adminGrantItem: (vkUserId: number, item: Record<string, unknown>) => Promise<boolean>;
  adminRevokeSessions: (vkUserId: number) => Promise<boolean>;
  adminContentList: () => Promise<AdminContent[] | null>;
  adminContentSave: (entry: AdminContent) => Promise<boolean>;
  adminContentDelete: (id: string) => Promise<boolean>;
  // null — запрос не удался (пустой массив — что сообщений действительно нет).
  // Без этого различия панель на сетевой ошибке чистила историю.
  fetchChatMessages: () => Promise<ChatMessage[] | null>;
  sendChatMessage: (text: string) => Promise<ChatSendResult>;
  deleteChatMessage: (id: number) => Promise<boolean>;
  /** Жалоба на сообщение игрока: общий чат, чат гильдии или личная почта. */
  reportMessage: (kind: "chat" | "guild" | "dm", messageId: number, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  // Гильдии
  guildMine: () => Promise<{ ok: boolean; guild: GuildInfo | null }>;
  guildSearch: (q: string) => Promise<GuildSummary[]>;
  guildCreate: (name: string, tag: string) => Promise<{ ok: boolean; error?: string }>;
  guildJoin: (guildId: number) => Promise<{ ok: boolean; error?: string }>;
  guildLeave: () => Promise<{ ok: boolean; disbanded?: boolean }>;
  guildProgress: (kills: number, gold: number) => Promise<boolean>;
  guildGoalSet: (goalKey: "kills" | "gold", target: number) => Promise<boolean>;
  guildGoalClaim: () => Promise<{ ok: boolean; gold?: number; gems?: number; renewed?: { key: "kills" | "gold"; target: number } | null; error?: string }>;
  fetchGuildChat: () => Promise<ChatMessage[] | null>;
  sendGuildChat: (text: string) => Promise<ChatSendResult>;
  deleteGuildChatMessage: (id: number) => Promise<boolean>;
  guildKick: (vkUserId: number) => Promise<{ ok: boolean; error?: string }>;
  // Гильдейский турнир
  tournamentState: () => Promise<TournState | null>;
  tournamentRegister: () => Promise<{ ok: boolean; error?: string }>;
  tournamentStart: () => Promise<{ ok: boolean; error?: string }>;
  tournamentFight: (duelId: number) => Promise<TournFightResult>;
  // Дуэли: сезон и награды
  duelSeasonCheck: () => Promise<{
    seasonChanged: boolean;
    reward?: { title: string; gold: number; gems: number } | null;
    rank?: string | null;
    mmr: number;
    season: string;
    best: number;
    daysLeft?: number;
    decayed?: number;
    placementLeft?: number;
  } | null>;
  duelRankReward: () => Promise<{ ok: boolean; rank?: string; gold?: number; gems?: number; error?: string } | null>;
  /** Модератор: жалобы, удаление сообщений и баны чата. Права всё равно проверяет сервер. */
  isModerator: boolean;
  /** Владелец или модератор: можно удалять чужие сообщения и разбирать жалобы. */
  canModerate: boolean;
  // Личная почта: диалоги 1:1 между игроками
  dmThreads: () => Promise<DmThread[] | null>;
  dmMessages: (peer: number) => Promise<DmMessage[] | null>;
  dmSend: (to: number, text: string) => Promise<DmSendResult>;
  dmDelete: (id: number) => Promise<boolean>;
  /** Удалить диалог целиком: переписка обеих сторон стирается. */
  dmDeleteDialog: (peer: number) => Promise<boolean>;
  // Модерация: удаление сообщений из любого чата и из личной почты
  adminDeleteChatMessage: (id: number) => Promise<boolean>;
  adminDeleteGuildChatMessage: (id: number) => Promise<boolean>;
  adminDeleteDmMessage: (id: number) => Promise<boolean>;
  // Админ: баны в чате
  adminListBans: (all?: boolean) => Promise<ChatBan[]>;
  adminBanUser: (vk_user_id: number, days: number, reason?: string) => Promise<boolean>;
  adminUnbanUser: (vk_user_id: number) => Promise<boolean>;
  adminReports: () => Promise<ContentReport[] | null>;
  adminResolveReport: (id: number) => Promise<boolean>;
  // Админ: модераторы (только владелец)
  adminModerators: () => Promise<Moderator[]>;
  adminAddModerator: (vkUserId: number) => Promise<{ ok: boolean; error?: string }>;
  adminRemoveModerator: (vkUserId: number) => Promise<boolean>;
  // Карточка игрока: то, что сервер считает публичным, и свой список друзей.
  playerCard: (uid: number) => Promise<PlayerCardData | null>;
  gameFriends: () => Promise<FriendRow[]>;
  addFriend: (uid: number) => Promise<{ ok: boolean; error?: string }>;
  removeFriend: (uid: number) => Promise<boolean>;
}

/** Надетая вещь в чужой карточке — только те поля, что сервер пускает наружу. */
export interface PlayerGearRow {
  slot: string;
  name: string;
  rarity: number;
  ilvl: number;
  uniqueId: string | null;
}

/** Ответ GET /api/player: анкета, гильдия, онлайн и экипировка. */
export interface PlayerCardData {
  uid: number;
  name: string;
  avatar: string | null;
  level: number;
  classId: "mage" | "archer" | null;
  power: number;
  online: boolean;
  lastSeen: number;
  guild: { name: string; tag: string; role: string } | null;
  mmr: number;
  wins: number;
  losses: number;
  gear: PlayerGearRow[];
  isFriend: boolean;
}

/** Строка GET /api/friends — компактно, для подсветки своих и списка. */
export interface FriendRow {
  uid: number;
  name: string;
  avatar: string | null;
  level: number;
  online: boolean;
}

/** Обращение игрока на неприемлемый контент (жалоба в чате или в личной почте). */
export interface ContentReport {
  id: number;
  kind: "chat" | "guild" | "dm";
  messageId: number;
  reporterId: number;
  authorId: number;
  authorName: string;
  /** Автор — модератор: такую жалобу видит только владелец. */
  authorIsModerator: boolean;
  content: string;
  reason: string;
  createdAt: number;
  resolved: boolean;
}

/** Счётчик наградо-рекламы: выдачи по слотам (kind) и по суткам, сутки — UTC. */
export interface AdStats {
  kinds: { kind: string; claims: number; players: number; gold: number; xp: number; potions: number; shards: number; last: string | null }[];
  days: { day: string; kind: string; claims: number; players: number }[];
  last24: { claims: number; players: number };
}

export interface ChatBan {
  id: number;
  vk_user_id: number;
  until: number | null;
  reason: string;
  created_at: number;
  admin_id: number;
  name: string;
  avatar_url: string | null;
  /** Бан ещё действует: вечный или срок не вышел. */
  active: boolean;
}

export interface ChatMessage {
  id: number;
  userId: number;
  userName: string;
  /** Аватар из профиля players: в чате без лиц сообщения неотличимы. */
  avatar?: string | null;
  text: string;
  ts: number;
  me: boolean;
  admin: boolean;
  /** Автор — модератор (значок рядом с именем). */
  mod?: boolean;
}

export interface Moderator {
  vk_user_id: number;
  name: string;
  avatar_url: string | null;
  created_at: number;
}

export interface DmThread {
  peerId: number;
  name: string;
  avatar: string | null;
  lastText: string;
  lastTs: number;
  lastFromMe: boolean;
  unread: number;
}

export interface DmMessage {
  id: number;
  fromId: number;
  toId: number;
  text: string;
  ts: number;
  me: boolean;
}

export interface DmSendResult {
  ok: boolean;
  msg?: DmMessage;
  error?: string;
  bannedUntil?: number | null;
}

export interface ChatSendResult {
  ok: boolean;
  msg?: ChatMessage;
  error?: string;
  bannedUntil?: number | null;
}

export interface GuildMember {
  vk_user_id: number;
  name: string;
  avatar_url: string | null;
  role: "owner" | "officer" | "member";
  level: number;
}

export interface GuildInfo {
  id: number;
  name: string;
  tag: string;
  ownerId: number;
  xp: number;
  level: number;
  goalKey: "kills" | "gold";
  goalValue: number;
  goalTarget: number;
  goalClaimed: boolean;
  myRole: "owner" | "officer" | "member";
  members: GuildMember[];
}

export interface GuildSummary {
  id: number;
  name: string;
  tag: string;
  level: number;
  members: number;
  goalKey: "kills" | "gold";
}

/** Гильдия в сетке турнира: состав, снятый на регистрации. */
export interface TournGuild {
  id: number;
  name: string;
  tag: string;
  members: number;
  power: number;
}

export interface TournMatch {
  id: number;
  round: number;
  slot: number;
  guildA: number | null;
  guildB: number | null;
  scoreA: number;
  scoreB: number;
  winnerGuild: number | null;
  bye: boolean;
  resolved: boolean;
}

/** Мой бой в паре. snapshot — билды обоих бойцов на момент регистрации. */
export interface TournDuel {
  id: number;
  idx: number;
  round: number;
  matchId: number;
  seed: number;
  /** 0 — я боец A, 1 — боец B. */
  mySide: 0 | 1;
  me: SimFighter | null;
  foe: { vk: number | null; name: string; power: number; snapshot: SimFighter | null };
  resolved: boolean;
  winnerVk: number | null;
  /** Победил ли этот бой я — считает сервер, своего vk id вне профиля VK клиент не знает. */
  won: boolean;
  tech: boolean;
}

export interface TournState {
  tournament: {
    id: number;
    status: "registration" | "bracket" | "finished" | "cancelled";
    round: number;
    simVersion: number;
    championGuildId: number | null;
    registrationEndsAt: string;
    roundEndsAt: string | null;
    myGuildId: number | null;
    rosterCap: number;
  } | null;
  guilds: TournGuild[];
  matches: TournMatch[];
  myDuels: TournDuel[];
}

export type TournFightResult = {
  ok: boolean;
  error?: string;
  duel?: { winnerVk: number; tech: boolean; resolved: boolean; mySide: 0 | 1; won: boolean } | null;
  result?: SimResult | null;
  /** Снимки обоих боёв в порядке сторон сима: [A, B]. */
  fighters?: [SimFighter, SimFighter] | null;
};

const VkContext = createContext<VkContextValue | null>(null);
// Единая точка конфигурации API-URL (и для серверных вызовов, и для отображения в UI).
export const API_URL = import.meta.env.VITE_API_URL || "https://195.208.93.20.nip.io";
// VK ID разработчика: доступ к админке и публичный контакт поддержки (2.4.1).
export const DEV_VK_ID = Number(import.meta.env.VITE_ADMIN_VK_ID || 835693694);

/*---- Сессионный токен ----
   Подпись VK живёт сутки и повторяется в каждом запросе, поэтому её копирование
   (логи, история ссылок) даёт доступ к аккаунту до конца срока и отозвать её
   нельзя. Сервер в ответе отдаёт x-session-token — наш, коротко живущий и
   отзываемый. Держим в sessionStorage: перезагрузка страницы внутри VK токен
   сохраняет, а закрытие приложения — нет.
*/
const SESSION_KEY = "bezdna-session-token";
let sessionToken = "";
try {
  sessionToken = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SESSION_KEY) || "" : "";
} catch {
  sessionToken = "";
}

// Подпись для перевыпуска токена: в памяти, не в storage — она и так живёт в URL
// приложения, а лишний раз класть credential на диск незачем.
let knownLaunchParams = "";

async function sendApi(url: string, init?: RequestInit): Promise<Response> {
  const headers = { ...(init?.headers as Record<string, string> | undefined) };
  if (sessionToken) headers["x-session-token"] = sessionToken;
  const lp = headers["x-vk-launch-params"];
  if (lp) knownLaunchParams = lp;
  return fetch(url, { ...init, headers });
}

function takeSessionToken(response: Response) {
  const issued = response.headers.get("x-session-token");
  if (issued && issued !== sessionToken) {
    sessionToken = issued;
    try { sessionStorage.setItem(SESSION_KEY, issued); } catch { /* storage может быть заблокирован WebView */ }
  }
}

/** Любой запрос к API уходит с токеном, а новый токен забирается из ответа.*/
const skillBarrier = new SkillMutationBarrier();

async function apiFetch(url: string, init?: RequestInit, privileged = false): Promise<Response> {
  const mutation = init?.method && init.method !== "GET";
  if (!mutation) return authenticatedFetch(url, init);
  return skillBarrier.run(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await authenticatedFetch(url, { ...init, signal: controller.signal });
      const bytes = await response.arrayBuffer();
      return new Response(response.status === 204 ? null : bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
    } finally { clearTimeout(timer); }
  }, privileged);
}

async function authenticatedFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = await sendApi(url, init);
  takeSessionToken(response);
  if (response.status === 401) {
    const code = await response.clone().json().catch(() => null) as { error?: string } | null;
    if (code?.error === "session_required") {
      // Токен истёк или его отозвали: берём новый по подписи VK и повторяем
      // исходный запрос ровно один раз.
      sessionToken = "";
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
      takeSessionToken(await sendApi(`${API_URL}/api/session`, {
        method: "POST",
        signal: init?.signal,
        headers: { "x-vk-launch-params": knownLaunchParams || launchParamsFromUrl() },
      }).catch(() => response));
      return sendApi(url, init);
    }
  }
  return response;
}

// Сервер принимает event_id только в форме UUID (8-4-4-4-12), а crypto.randomUUID
// существует лишь в защищённом контексте. Вне его (http без TLS) вызов падал, и
// отчёт прогресса гильдии умирал молча — генерируем формат сами.
function eventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${"89ab"[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

// VK передаёт launch-параметры в URL: #vk_app_id=...&vk_user_id=...&sign=...
// (в части webview — в query-string, в нативном клиенте — во фрагменте). VKWebAppGetLaunchParams
// в части webview возвращает пусто, поэтому берём их из URL как резерв.
function launchParamsFromUrl(): string {
  if (typeof window === "undefined") return "";
  const search = window.location.search.replace(/^\?/, "");
  if (/vk_app_id=/.test(search) && /(?:^|&)sign=/.test(search)) return search;
  const hash = window.location.hash.replace(/^#/, "");
  return /vk_app_id=/.test(hash) && /(?:^|&)sign=/.test(hash) ? hash : "";
}

function normalizeLaunchParams(value: unknown): string {
  if (typeof value === "string") {
    const raw = value.replace(/^[?#]/, "");
    return /vk_app_id=/.test(raw) && /(?:^|&)sign=/.test(raw) ? raw : "";
  }

  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  if (record.data && typeof record.data === "object") {
    const nested = normalizeLaunchParams(record.data);
    if (nested) return nested;
  }
  if (record.response && typeof record.response === "object") {
    const nested = normalizeLaunchParams(record.response);
    if (nested) return nested;
  }
  const params = new URLSearchParams();
  for (const [key, item] of Object.entries(record)) {
    if (item !== undefined && item !== null) params.set(key, String(item));
  }
  const raw = params.toString();
  return /vk_app_id=/.test(raw) && /(?:^|&)sign=/.test(raw) ? raw : "";
}

function launchResponseShape(value: unknown): string {
  if (value == null) return "пустой ответ";
  if (typeof value === "string") return `строка (${value.length} симв.)`;
  if (typeof value !== "object") return typeof value;
  const record = value as Record<string, unknown>;
  const nested = record.data && typeof record.data === "object" ? record.data as Record<string, unknown> : null;
  const keys = Object.keys(nested ?? record).slice(0, 8);
  return `объект: ${keys.join(", ") || "без ключей"}`;
}

// Не даёт зависшему promise (сеть без ответа) заблокировать игру навсегда.
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}

export function VkProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [inVk, setInVk] = useState(false);
  const [user, setUser] = useState<VkUser | null>(null);
  const [friends, setFriends] = useState<VkFriend[]>([]);
  const [serverMmr, setServerMmr] = useState<number | null>(null);
  const [serverProfile, setServerProfile] = useState<VkServerProfile | null>(null);
  const [leaderboard, setLeaderboard] = useState<VkLeaderboardItem[]>([]);
  const [launchParams, setLaunchParams] = useState("");
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>("offline");
  const [cloudDetail, setCloudDetail] = useState("");
  const [diag, setDiag] = useState("");
  const [initStage, setInitStage] = useState("Запуск приложения…");
  const [adReady, setAdReady] = useState(false);
  const [adMutedUntil, setAdMutedUntil] = useState(0);
  const [bootAt] = useState(() => Date.now());
  const stateRevision = useRef(0);
  const stateLoading = useRef(0);
  const saveQueue = useRef<{ state: GameState; waiters: Array<(saved: boolean) => void> } | null>(null);
  const saveRunning = useRef(false);
  const saveTask = useRef<Promise<void>>(Promise.resolve());
  const [enhancementPending, setEnhancementPending] = useState(false);
  const [enhancementBusy, setEnhancementBusy] = useState(false);
  const [pendingSkillId, setPendingSkillId] = useState<string | null>(null);
  const enhancementRunning = useRef(false);
  const pendingAttempt = useRef<PendingSkillAttempt | null>(null);
  const pendingAccount = useRef(0);
  const pendingStorageError = useRef(false);
  const [cloudConflict, setCloudConflict] = useState<"" | "revision" | "progress">("");
  // saveGameState вызывают таймеры, у которых в замыкании старый рендер провайдера,
  // поэтому признак конфликта держим в ref, а не в state.
  const conflictRef = useRef<"" | "revision" | "progress">("");
  // Разрешение перезаписать облако локальным сейвом («записать поверх облака»)
  // выдаёт сервер: флаг внутри состояния (`meta.cloudReset`) игрок подставил бы
  // сам, а вместе с ним получил бы откат счётчиков и снисходительные клампы.
  // Нonce одноразовый — сгорает в том же PUT, который его использовал.
  const resetNonce = useRef("");
  // На время удаления персонажа автосейвы ставятся на паузу: облако в этот момент
  // пустеет на сервере, и опоздавший PUT с жирным состоянием выглядел бы как
  // конфликт второго устройства.
  const savePaused = useRef(false);
  const accountId = Number(new URLSearchParams(launchParams || launchParamsFromUrl()).get("vk_user_id")) || 0;
  if (accountId && pendingAccount.current !== accountId && !enhancementRunning.current) {
    pendingAccount.current = accountId;
    pendingStorageError.current = false;
    pendingAttempt.current = null;
    try { pendingAttempt.current = readSkillAttempt(localStorage, accountId); }
    catch { pendingStorageError.current = true; }
    skillBarrier.locked = Boolean(pendingAttempt.current);
    savePaused.current = skillBarrier.locked;
    setEnhancementPending(skillBarrier.locked);
    setPendingSkillId(pendingAttempt.current?.skill_id ?? null);
  }
  const isEnhancementLocked = () => skillBarrier.locked;
  const canStartEnhancement = () => !enhancementRunning.current && stateLoading.current === 0
    && !skillBarrier.otherMutationRunning && (!savePaused.current || Boolean(pendingAttempt.current));
  // VK ID админа (владельца) — доступ к админке. Открыт только ему.
  const isAdmin = Boolean(user && user.id === DEV_VK_ID);
  const [isModerator, setIsModerator] = useState(false);
  const canModerate = isAdmin || isModerator;

  useEffect(() => {
    let cancelled = false;
    // Гарантированно снимаем заставку, даже если какой-то запрос завис навсегда.
    const failSafe = window.setTimeout(() => {
      if (!cancelled) setReady(true);
    }, 6000);

    const init = async () => {
      let isVk = false;
      let profile: VkUser | null = null;
      let earlyLaunchParams = "";
      const earlyLaunchListener = (event: { detail?: { type?: string; data?: unknown } }) => {
        if (event?.detail?.type !== "VKWebAppGetLaunchParamsResult") return;
        const normalized = normalizeLaunchParams(event.detail.data);
        if (normalized) earlyLaunchParams = normalized;
      };
      bridge.subscribe(earlyLaunchListener);
      setInitStage("Проверяем VK WebView…");
      try {
        // VKWebAppInit не должен блокировать облако: если bridge молчит (бывает в
        // нативном клиенте VK), launch-параметры всё равно приходят во фрагменте URL.
        try {
          await withTimeout(bridge.send("VKWebAppInit"), 5000);
          isVk = true;
          setInitStage("VK WebView подключён, проверяем контекст Mini App…");
        } catch {
          isVk = false;
          setInitStage("VK WebView не ответил, пробуем резервный способ…");
        }
        if (cancelled) return;
        if (isVk) setInVk(true);
        // Запрашиваем launch-параметры сразу после VKWebAppInit. На мобильном
        // bridge поздний запрос после профиля/друзей иногда возвращает пустой ответ.
        if (!earlyLaunchParams) {
          try {
            const response = await withTimeout(bridge.send("VKWebAppGetLaunchParams"), 3000).catch(() => null);
            earlyLaunchParams = normalizeLaunchParams(response);
          } catch { /* повторим ниже после подготовки авторизации */ }
        }
        // VKWebAppSetViewSettings может быть недоступен в старых клиентах VK или
        // вызывать ошибки в некоторых окружениях. Вызываем его в фоне, не блокируя
        // инициализацию — это только визуальные настройки (статус-бар, action bar).
        bridge.send("VKWebAppSetViewSettings", {
          status_bar_style: "light",
          action_bar_color: "#0b0e13",
        }).catch(() => undefined);

        profile = await withTimeout(
          bridge.send("VKWebAppGetUserInfo").catch(() => null) as Promise<VkUser | null>,
          3000
        ).catch(() => null);
        setInitStage(profile?.id ? "Профиль VK получен" : "Профиль VK не получен");
        if (cancelled) return;
        if (profile?.id) setUser(profile);

        // Launch-параметры: в нативном клиенте VK они приходят ТОЛЬКО через bridge
        // (не в URL). ВАЖНО: получаем их через bridge независимо от isVk, потому что
        // в нативном клиенте VKWebAppInit может виснуть (isVk=false), но мост при этом
        // рабочий и VKWebAppGetLaunchParams отвечает. Опора на isVk приводила к тому,
        // что облако на телефоне просто не включалось (нет launch-параметров).
        // Авторизация и загрузка лидерборда — отдельной функцией, чтобы вызывать её и
        // из прямого пути (launchParams из URL/send), и из события (параметры пришли
        // асинхронно как VKWebAppGetLaunchParamsResult).
        let authDone = false;
        let authInFlight = "";
        const checkApiHealth = async () => {
          try {
            const response = await withTimeout(fetch(`${API_URL}/health`, { cache: "no-store" }), 5000);
            if (!response.ok) {
              setInitStage(`API отвечает с ошибкой HTTP ${response.status}`);
              return false;
            }
            return true;
          } catch (error) {
            const message = error instanceof Error ? error.message : "ошибка сети";
            setInitStage(`API недоступен: ${message}`);
            return false;
          }
        };
        const authorize = async (lp: string) => {
          if (cancelled || authDone || authInFlight === lp) return;
          authInFlight = lp;
          if (!await checkApiHealth()) {
            authInFlight = "";
            setCloudStatus("error");
            setCloudDetail("проверка /health не пройдена");
            return;
          }
          const authResponse = await withTimeout(apiFetch(`${API_URL}/api/auth/vk`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-vk-launch-params": lp },
            body: JSON.stringify({
              first_name: profile?.first_name ?? "",
              last_name: profile?.last_name ?? "",
              avatar_url: profile?.photo_200 ?? profile?.photo_100 ?? null,
            }),
          }), 8000).catch(() => null);
          if (authResponse?.ok) {
            authDone = true;
            const account = await authResponse.json() as { mmr?: number; state?: { profile?: VkServerProfile } };
            if (typeof account.mmr === "number") setServerMmr(account.mmr);
            if (account.state?.profile) setServerProfile(account.state.profile);
            const leaderboardResponse = await withTimeout(apiFetch(`${API_URL}/api/leaderboard`, {
              headers: { "x-vk-launch-params": lp },
            }), 6000).catch(() => null);
            if (leaderboardResponse?.ok) {
              const result = await leaderboardResponse.json() as { items?: VkLeaderboardItem[] };
              if (!cancelled) setLeaderboard(result.items ?? []);
            }
          } else if (!cancelled) {
            authInFlight = "";
            if (authResponse) {
              const errorBody = await authResponse.json().catch(() => null) as { error?: string } | null;
              setInitStage(`API отклонил авторизацию: HTTP ${authResponse.status}${errorBody?.error ? ` (${errorBody.error})` : ""}`);
            } else {
              setInitStage("API /health работает, но запрос авторизации не завершился");
            }
            setCloudStatus("error");
            setCloudDetail(authResponse ? `авторизация HTTP ${authResponse.status}` : "таймаут авторизации");
          }
        };

        // Launch-параметры: в нативном клиенте VK они приходят ТОЛЬКО через bridge
        // (не в URL). ВАЖНО: получаем их через bridge независимо от isVk, потому что
        // в нативном клиенте VKWebAppInit может виснуть (isVk=false), но мост при этом
        // рабочий и VKWebAppGetLaunchParams отвечает. Опора на isVk приводила к тому,
        // что облако на телефоне просто не включалось (нет launch-параметров).
        let launchParams = launchParamsFromUrl() || earlyLaunchParams; // URL или раннее событие bridge
        let launchResponseDetail = "";
        setInitStage(launchParams ? "Параметры запуска найдены в URL" : "Запрашиваем параметры запуска VK…");
        if (!launchParams) {
          // Подписываемся до запроса: в мобильном VK ответ иногда приходит событием
          // раньше, чем возвращается promise от bridge.send.
          const listener = (event: { detail?: { type?: string; data?: unknown } }) => {
            const t = event?.detail?.type;
            const data = event?.detail?.data;
            if (t === "VKWebAppGetLaunchParamsResult" && data) {
              const lp = normalizeLaunchParams(data);
              if (lp && !cancelled) {
                setInVk(true);
                setLaunchParams(lp);
                void authorize(lp);
              }
            }
          };
          bridge.subscribe(listener);

          // Пробуем получить параметры независимо от результата VKWebAppInit.
          // Иначе зависший init ошибочно переводит мобильное приложение в offline.
          for (let i = 0; i < 3 && !launchParams; i++) {
            try {
              const response = await withTimeout(bridge.send("VKWebAppGetLaunchParams"), 3000).catch(() => null);
              launchParams = normalizeLaunchParams(response);
              if (!launchParams && response && !cancelled) {
                launchResponseDetail = `VK ответил без подписанных параметров (${launchResponseShape(response)})`;
                setInitStage(launchResponseDetail);
              }
            } catch { /* retry */ }
          }
          bridge.unsubscribe(listener);
        }
        if (launchParams) setInitStage("Проверяем соединение с сервером…");
        else if (!launchResponseDetail) setInitStage("VK не передал параметры запуска");
        // Не затираем значение, уже установленное событием: setLaunchParams вызываем
        // только если у нас есть непустые параметры (из URL или из прямого send).
        if (!cancelled && launchParams) {
          // Не отключаем облако, если VKWebAppInit завершился таймаутом:
          // launch-параметры позволяют безопасно авторизовать API напрямую.
          setInVk(true);
          setLaunchParams(launchParams);
        }
        if (!launchParams && isVk) {
          setCloudStatus("error");
          setCloudDetail("нет launch-параметров VK");
        }
        if (launchParams) await authorize(launchParams);
        if (authDone) setInitStage("Сервер подключён");
        if (!cancelled) {
          const bridgeStatus = (() => {
            try {
              return `wv=${!!bridge.isWebView?.()} emb=${!!bridge.isEmbedded?.()} url=${launchParamsFromUrl().length > 0}`;
            } catch { return "wv=err"; }
          })();
          setDiag(`isVk=${isVk} lp=${launchParams.length} ${bridgeStatus} host=${window.location.hostname}`);
        }
      } catch {
        // Standalone web preview has no VK bridge and remains usable.
      } finally {
        bridge.unsubscribe(earlyLaunchListener);
        window.clearTimeout(failSafe);
        if (!cancelled) setReady(true);
      }
    };
    void init();
    return () => { cancelled = true; window.clearTimeout(failSafe); };
  }, []);

  const share = async (text: string) => {
    if (navigator.share) await navigator.share({ title: "Бездна Idle", text }).catch(() => undefined);
  };

  const copyText = async (text: string) => {
    if (inVk) {
      const ok = await bridge.send("VKWebAppCopyText", { text }).then(() => true).catch(() => false);
      if (ok) return true;
    }
    try {
      await navigator.clipboard?.writeText(text);
      return true;
    } catch {
      return false;
    }
  };

  /* Каталог вознаграждаемых роликов VK отдаёт только по запросу, поэтому доступность
     проверяем сами: до паузы после запуска — тишина (ролик на старте не приносит
     денег), потом раз в минуту, чтобы кнопка погасла, когда пул пуст. */
  const checkRewardedAds = async (): Promise<boolean> => {
    if (!inVk) return false;
    const res = await bridge.send("VKWebAppCheckNativeAds", { ad_format: "reward" }).catch(() => null) as { result?: boolean } | null;
    const ok = Boolean(res?.result);
    setAdReady(ok);
    return ok;
  };

  useEffect(() => {
    if (!inVk) return undefined;
    const wait = Math.max(1000, bootAt + AD_UNLOCK_MS - Date.now());
    const t = window.setTimeout(() => void checkRewardedAds(), wait);
    return () => window.clearTimeout(t);
  }, [inVk, bootAt]);

  useEffect(() => {
    if (!inVk) return undefined;
    const t = window.setInterval(() => {
      if (Date.now() - bootAt >= AD_UNLOCK_MS) void checkRewardedAds();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [inVk, bootAt]);

  // Модератора назначает владелец из панели, поэтому роль спрашиваем у сервера:
  // клиент сам о ней не знает. Права всё равно проверяются на каждом запросе.
  useEffect(() => {
    if (!launchParams) return undefined;
    let cancelled = false;
    void withTimeout(apiFetch(`${API_URL}/api/role`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000)
      .then(r => (r?.ok ? r.json() as Promise<{ role?: string } | null> : null))
      .then(p => { if (!cancelled) setIsModerator(p?.role === "moderator"); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [launchParams]);

  // Пауза слота живёт минуту, а React сам не перерисовывается: без этого таймера
  // кнопка рекламы оставалась спрятанной и после того, как срок вышел.
  useEffect(() => {
    if (!adMutedUntil) return undefined;
    const left = adMutedUntil - Date.now();
    if (left <= 0) { setAdMutedUntil(0); return undefined; }
    const t = window.setTimeout(() => setAdMutedUntil(0), left + 50);
    return () => window.clearTimeout(t);
  }, [adMutedUntil]);

  const showRewardedAd = async (rewardKind: string): Promise<RewardGrant | null> => {
    if (!inVk || !launchParams) return null;
    // Резервируем и показ: иначе усиление может заблокировать уже обещанную награду.
    return skillBarrier.run(async () => {
      const result = await bridge.send("VKWebAppShowNativeAds", { ad_format: "reward" }).catch(() => null);
      if (!result) return null;
      const claim = await apiFetch(`${API_URL}/api/rewards/claim`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
        body: JSON.stringify({ event_id: eventId(), reward_kind: rewardKind }),
      }).catch(() => null);
      if (!claim?.ok) {
        // «Лимит выбран» или «удваивать нечего»: гасим слоты на минуту, иначе игрок
        // крутит ролик впустую и получает пустоту вместо награды.
        if (claim?.status === 429 || claim?.status === 409) setAdMutedUntil(Date.now() + 60_000);
        return null;
      }
      const payload = await claim.json().catch(() => null) as { granted?: boolean; reward?: RewardGrant | null; remaining?: number } | null;
      if (!payload?.granted || !payload.reward) return null;
      // Сервер сказал, что лимит выбран весь, — прячем слоты, не дожидаясь отказа.
      if (payload.remaining === 0) setAdMutedUntil(Date.now() + 60_000);
      // Пул роликов после показа мог опустеть — обновляем доступность сразу.
      void checkRewardedAds();
      return { ...payload.reward, remaining: payload.remaining };
    }).catch(() => null);
  };

  const syncProfile = async (profile: { classId: ClassId; level: number; power: number }) => {
    if (!inVk || !launchParams) return;
    const response = await apiFetch(`${API_URL}/api/profile/sync`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({ class_id: profile.classId, level: profile.level, power: profile.power }),
    }).catch(() => null);
    if (response?.ok) {
      const payload = await response.json().catch(() => null) as { profile?: VkServerProfile } | null;
      if (payload?.profile) setServerProfile(payload.profile);
    }
  };

  const getPartyBots = async (tier: number): Promise<PartyBotProfile[]> => {
    if (!inVk || !launchParams) return [];
    const response = await withTimeout(apiFetch(`${API_URL}/api/party/bots?tier=${encodeURIComponent(tier)}`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { bots?: PartyBotProfile[] } | null;
    return payload?.bots ?? [];
  };

  const loadGameState = async (signal?: AbortSignal): Promise<{ ok: boolean; state: GameState | null; revision?: number; offlineSec?: number; serverNow?: number }> => {
    if (!inVk || !launchParams || enhancementRunning.current || signal?.aborted) return { ok: false, state: null };
    stateLoading.current++;
    try {
      const response = await withTimeout(apiFetch(`${API_URL}/api/state`, {
        headers: { "x-vk-launch-params": launchParams },
        signal,
      }), 8000).catch(() => null);
      if (!response?.ok || signal?.aborted) return { ok: false, state: null };
      const payload = await response.json().catch(() => null) as
        { state?: GameState | null; revision?: number; server_now?: number; saved_at?: number | null } | null;
      if (signal?.aborted) return { ok: false, state: null };
      stateRevision.current = Number.isSafeInteger(payload?.revision) ? Number(payload?.revision) : 0;
      // Офлайн-окно считается по серверным часам: server_now и saved_at оба приходят
      // с сервера, поэтому локальное время игрока на награду не влияет.
      const serverNow = Number(payload?.server_now);
      const savedAt = payload?.saved_at == null ? NaN : Number(payload.saved_at);
      const offline = Number.isFinite(serverNow) && Number.isFinite(savedAt)
        ? { offlineSec: Math.max(0, (serverNow - savedAt) / 1000), serverNow }
        : {};
      return { ok: true, state: payload?.state ?? null, revision: stateRevision.current, ...offline };
    } finally { stateLoading.current--; }
  };

  const performSave = async (state: GameState): Promise<boolean> => {
    if (!inVk || !launchParams) return false;
    setCloudStatus(conflictRef.current ? "conflict" : "syncing");
    setCloudDetail("Сохранение…");
    // Разрешение переноса держим в ref, а не в сейве: сервер выдаёт одноразовый
    // nonce, и тот же PUT его сжигает. Автосейвы идут без него.
    const nonce = resetNonce.current;
    const stamped = { ...state, meta: { ...(state.meta || {}), savedAt: Date.now() } };
    const put = async () => {
      const response = await apiFetch(`${API_URL}/api/state`, {
        method: "PUT",
        headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
        body: JSON.stringify({
          state: stamped,
          baseRevision: stateRevision.current,
          ...(nonce ? { resetNonce: nonce } : {}),
        }),
      }, true).catch(() => null);
      const payload = await response?.json().catch(() => null) as
        { revision?: number; error?: string; detail?: string; heal?: boolean } | null;
      return { response, payload };
    };
    let { response, payload } = await put();
    // 400 с меткой heal = сервер сам оставил облако беднее устройства своей
    // прошлой поправкой и теперь даёт один полный догон. Повторяем этот же сейв
    // молча: раньше здесь игрок получал листовку «облако или устройство», и оба
    // её варианта цикл только возобновляли.
    if (response?.status === 400 && payload?.heal && !nonce) {
      setCloudDetail("Догоняем облако…");
      await new Promise(resolve => setTimeout(resolve, 1200));
      ({ response, payload } = await put());
    }
    if (response?.ok) {
      const revision = payload?.revision;
      if (!Number.isSafeInteger(revision)) {
        setCloudStatus("error");
        setCloudDetail("Сервер не вернул ревизию сейва");
        return false;
      }
      stateRevision.current = Number(revision);
      // Нonce потрачен: следующий сейв проверяется на общих основаниях.
      if (nonce) resetNonce.current = "";
      conflictRef.current = "";
      setCloudConflict("");
      setCloudStatus("saved");
      setCloudDetail("Сохранено ✓");
    } else {
      // 409 — ревизия облака ушла вперёд; 400 invalid_progress_delta — в облаке
      // больше прогресса, чем в сейве этого устройства. Сервер сам долечивает
      // расхождение, которое породила его же поправка (ветка heal выше), так что
      // листовка остаётся для настоящего второго устройства и для старых серверов,
      // где долечного окна ещё нет.
      const isRevision = response?.status === 409;
      const isBehind = response?.status === 400 && payload?.error === "invalid_progress_delta";
      if ((isRevision || isBehind) && !nonce) {
        if (Number.isSafeInteger(payload?.revision)) stateRevision.current = Number(payload?.revision);
        const why: "revision" | "progress" = isRevision ? "revision" : "progress";
        conflictRef.current = why;
        setCloudConflict(why);
        setCloudStatus("conflict");
        setCloudDetail(why === "revision" ? "Сейв этого устройства устарел" : "В облаке больше прогресса");
        return false;
      }
      setCloudStatus("error");
      const reason = isRevision
        ? `конфликт версии (${payload?.error || "state_revision_conflict"})`
        : response
        ? `HTTP ${response.status}: ${payload?.error || "ошибка сервера"}${payload?.detail ? ` (${payload.detail})` : ""}`
        : "нет соединения";
      setCloudDetail(`Не сохранено (${reason})`);
    }
    return Boolean(response?.ok);
  };

  // Разрешение конфликта «в пользу облака»: тянем сейв с сервера и отдаём его
  // игре; облачная линия становится локальной, сохранение снова работает.
  const pullCloudState = async (): Promise<GameState | null> => {
    if (skillBarrier.locked) return null;
    const res = await loadGameState();
    if (!res.ok || !res.state) return null;
    // Раз игрок выбрал облако, перенос вниз больше не нужен.
    resetNonce.current = "";
    conflictRef.current = "";
    setCloudConflict("");
    setCloudStatus("saved");
    setCloudDetail("Сохранено ✓");
    return res.state;
  };

  // Разрешение перенести локальный сейв поверх облака выдаёт сервер: игрок нажимает
  // кнопку в диалоге конфликта, и только тогда приходит одноразовый nonce. Флаг
  // внутри состояния он подставил бы сам. Неразобранный nonce сервер отдаёт
  // повторно, поэтому второй вызов из того же диалога не упирается в кулдаун.
  const requestResetIntent = async (): Promise<string | null> => {
    if (!inVk || !launchParams) return null;
    if (resetNonce.current) return resetNonce.current;
    const response = await withTimeout(apiFetch(`${API_URL}/api/state/reset-intent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: "{}",
    }), 8000).catch(() => null);
    if (!response) {
      setCloudDetail("Перенос недоступен: нет соединения");
      return null;
    }
    const payload = await response.json().catch(() => null) as
      { nonce?: string; retry_after_sec?: number } | null;
    if (!response.ok || typeof payload?.nonce !== "string") {
      const wait = Math.ceil(Number(payload?.retry_after_sec) || 0);
      setCloudDetail(wait >= 60 ? "Перенос будет доступен через час" : `Перенос через ${wait || 1} с`);
      return null;
    }
    resetNonce.current = payload.nonce;
    return payload.nonce;
  };

  // Разрешение конфликта «в пользу этого устройства». Сервер разрешает переносу
  // только ОТКАТ (уровень, счётчики, пустой сейв): ресурсы и структуру всё равно
  // сверяет с часами сервера. Ревизию берём из облака прямо перед записью — иначе
  // PUT упрётся в 409 «устаревшая ревизия», и выбор игрока молча пропадёт.
  const pushLocalOverCloud = async (state: GameState): Promise<boolean> => {
    if (skillBarrier.locked) return false;
    const wasConflict = conflictRef.current;
    const head = await loadGameState();
    if (!head.ok) return false;
    if (!await requestResetIntent()) return false;
    conflictRef.current = "";
    setCloudConflict("");
    const ok = await saveGameState(state);
    if (!ok) {
      conflictRef.current = wasConflict || "revision";
      setCloudConflict(conflictRef.current);
      setCloudStatus("conflict");
    }
    return ok;
  };

  // Сохраняем только последний актуальный снимок: фоновые таймеры не должны
  // ставить в очередь устаревшие состояния и откатывать прогресс.
  const saveGameState = (state: GameState): Promise<boolean> => {
    // Пока конфликт не разрешён, PUT бессмысленны: сервер отклоняет каждую
    // попытку, а фоновая вкладка делает это раз в минуту бесконечно.
    if (conflictRef.current || savePaused.current) return Promise.resolve(false);
    const promise = new Promise<boolean>(resolve => {
      if (saveQueue.current) {
        saveQueue.current.state = state;
        saveQueue.current.waiters.push(resolve);
      } else {
        saveQueue.current = { state, waiters: [resolve] };
      }
    });
    if (!saveRunning.current) {
      saveRunning.current = true;
      saveTask.current = (async () => {
        while (saveQueue.current && !savePaused.current && !conflictRef.current) {
          const batch = saveQueue.current;
          saveQueue.current = null;
          const saved = await performSave(batch.state);
          batch.waiters.forEach(resolve => resolve(saved));
        }
        saveQueue.current?.waiters.forEach(resolve => resolve(false));
        saveQueue.current = null;
        saveRunning.current = false;
      })();
    }
    return promise;
  };

  const enhanceSkill = async (state: GameState, skillId: string, hydrate: SkillHydrate): Promise<SkillEnhancementResult> => {
    if (!canStartEnhancement()) return { error: "busy" };
    if (!inVk || !launchParams || !accountId || (typeof navigator !== "undefined" && !navigator.onLine)) return { error: "online_required" };
    if (pendingStorageError.current) return { error: "pending_storage_unavailable" };
    try {
      const durable = readSkillAttempt(localStorage, accountId);
      if (!pendingAttempt.current && durable) {
        pendingAttempt.current = durable;
        skillBarrier.locked = true;
        savePaused.current = true;
        setEnhancementPending(true);
        setPendingSkillId(durable.skill_id);
      }
    } catch { return { error: "pending_storage_unavailable" }; }
    if (conflictRef.current && !pendingAttempt.current) return { error: "save_conflict" };
    if (pendingAttempt.current && pendingAttempt.current.skill_id !== skillId) return { error: "pending_other_skill" };
    enhancementRunning.current = true;
    skillBarrier.locked = true;
    savePaused.current = true;
    setEnhancementPending(true);
    setEnhancementBusy(true);
    saveQueue.current?.waiters.forEach(resolve => resolve(false));
    saveQueue.current = null;
    try {
      // Сначала заканчиваем реальный PUT, а не только его таймер ожидания.
      await saveTask.current;
      await skillBarrier.drain();
      if (conflictRef.current && !pendingAttempt.current) return { error: "save_conflict" };
      if (!pendingAttempt.current) {
        if (!await performSave(state)) return { error: "save_failed" };
        const durable = readSkillAttempt(localStorage, accountId);
        const attempt = durable ?? { event_id: eventId(), skill_id: skillId, baseRevision: stateRevision.current };
        if (!durable) localStorage.setItem(skillAttemptKey(accountId), JSON.stringify(attempt));
        pendingAttempt.current = attempt;
        setPendingSkillId(attempt.skill_id);
        if (attempt.skill_id !== skillId) return { error: "pending_other_skill" };
      }
      const response = await apiFetch(`${API_URL}/api/skills/enhance`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
        body: JSON.stringify(pendingAttempt.current),
      }, true).catch(() => null);
      const result = await response?.json().catch(() => null) as SkillEnhancementResult | null;
      // После неопределённого исхода хранится тот же UUID и то же тело, даже после перезагрузки.
      if (!response || !result || !Number.isSafeInteger(result.revision) || !("state" in result)) return { error: result?.error || "outcome_unknown" };
      if (result.error === "state_revision_conflict") {
        conflictRef.current = "revision";
        setCloudConflict("revision");
        setCloudStatus("conflict");
        setCloudDetail("Сейв изменился. Загрузите облако перед новой попыткой.");
      } else {
        stateRevision.current = Number(result.revision);
        // Состояние может не прийти (старый сервер, сжатый ответ). Пустое состояние
        // hydrate растиражировал бы по игре и локальному сейву: герой исчез на
        // глазах. Усиление при этом живёт в серверной копии и PUT его вернёт.
        if (result.state) await hydrate(result.state);
        else setCloudDetail("Усиление подтверждено, обновим цифры при следующем сейве");
        conflictRef.current = "";
        setCloudConflict("");
        setCloudStatus("saved");
        setCloudDetail("Результат усиления подтверждён сервером");
      }
      const stored = readSkillAttempt(localStorage, accountId);
      if (stored?.event_id === pendingAttempt.current?.event_id) localStorage.removeItem(skillAttemptKey(accountId));
      pendingAttempt.current = null;
      setPendingSkillId(null);
      return result;
    } catch {
      return { error: pendingAttempt.current ? "outcome_unknown" : "pending_storage_unavailable" };
    } finally {
      enhancementRunning.current = false;
      setEnhancementBusy(false);
      const pending = Boolean(pendingAttempt.current);
      skillBarrier.locked = pending;
      savePaused.current = pending;
      setEnhancementPending(pending);
    }
  };

  /* Зависшая попытка усиления блокировала игру навсегда: ключ лежит в
     localStorage, перезагрузка восстанавливает его, а «проверить ту же попытку»
     требует облака, которого как раз и нет. Отказ безопасен: серверные
     skillEnhancements PUT возвращает обратно, а списанные кристаллы уже списаны в
     облачной копии — отменить значит перестать ждать ответ, а не развидеть то, что
     сервер успел сделать. */
  const abandonEnhancementAttempt = async (): Promise<void> => {
    if (enhancementRunning.current) return;
    if (accountId) {
      try { localStorage.removeItem(skillAttemptKey(accountId)); } catch { /* хранилище закрыто — снимаем паузу хотя бы в памяти */ }
    }
    pendingAttempt.current = null;
    pendingStorageError.current = false;
    skillBarrier.locked = false;
    savePaused.current = false;
    setEnhancementPending(false);
    setPendingSkillId(null);
    setEnhancementBusy(false);
    setCloudStatus(conflictRef.current ? "conflict" : "offline");
    setCloudDetail("Пауза снятия: играем дальше");
  };

  /* Полное удаление персонажа на сервере. Отличие от RESET в том, что RESET —
     это локальная жизнь без облака, а здесь сервер сам вычищает гильдию, почту,
     прогресс и персональные данные (имя, фото, сообщения), чтобы «начать заново»
     не означало «остаться владельцем гильдии с пустым составом» или «оставить в
     чате своё имя». Бан и бюджет рекламы при этом не трогаются. */
  const deleteAccount = async (expectedLevel: number): Promise<{ ok: boolean; error?: string; retryAfterSec?: number }> => {
    if (!inVk || !launchParams) return { ok: false, error: "vk_unavailable" };
    if (skillBarrier.locked) return { ok: false, error: "skill_transaction_pending" };
    savePaused.current = true;
    saveQueue.current?.waiters.forEach(resolve => resolve(false));
    saveQueue.current = null;
    await saveTask.current;
    const response = await withTimeout(apiFetch(`${API_URL}/api/account/delete`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({ expectedLevel }),
    }), 8000).catch(() => null);
    if (!response?.ok) {
      savePaused.current = false;
      const payload = await response?.json().catch(() => null) as { error?: string; retry_after_sec?: number } | null;
      return { ok: false, error: payload?.error ?? "error", retryAfterSec: Number(payload?.retry_after_sec) || undefined };
    }
    try {
      // Сервер при удалении поднял ревизию. Без свежего номера первый же автосейв
      // упёрся бы в 409 «устаревшая ревизия», и игрок получил бы листовку конфликта
      // сразу после того, как собственноручно всё сжёг.
      await loadGameState();
      resetNonce.current = "";
      conflictRef.current = "";
      setCloudConflict("");
      setCloudStatus("saved");
      setCloudDetail("Персонаж удалён ✓");
      return { ok: true };
    } finally {
      savePaused.current = false;
    }
  };

  const claimActivity = async (): Promise<ActivityClaimResult> => {
    if (!inVk || !launchParams) return { state: null, error: "vk_unavailable" };
    const response = await withTimeout(apiFetch(`${API_URL}/api/activity/claim`, {
      method: "POST",
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response) return { state: null, error: "network_error" };
    const payload = await response.json().catch(() => null) as { state?: GameState; revision?: number; error?: string } | null;
    if (!response.ok) return { state: null, error: payload?.error || "claim_failed" };
    const revision = payload?.revision;
    if (Number.isSafeInteger(revision)) stateRevision.current = Number(revision);
    return { state: payload?.state ?? null, revision };
  };

  const drawDuel = async (): Promise<DuelDraw | null> => {
    if (!inVk || !launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/duel/opponent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({}),
    }), 9000).catch(() => null);
    if (!response) return null;
    const payload = await response.json().catch(() => null) as (DuelDraw & { error?: string }) | null;
    // Ограничения сервера (лимит боёв, пауза между ними) — тоже штатный ответ.
    if (!response.ok) return { duel: null, reason: payload?.error || "unavailable" };
    return payload;
  };

  const arenaSummary = async (): Promise<ArenaSummary | null> => {
    if (!inVk || !launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/arena/summary`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { arena?: ArenaSummary | null } | null;
    return payload?.arena ?? null;
  };

  const fetchLeaderboard = async (scope: "global" | "guild" = "global"): Promise<{ items: VkLeaderboardItem[]; me: VkLeaderboardItem | null } | null> => {
    if (!inVk || !launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/leaderboard?scope=${scope}`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { items?: VkLeaderboardItem[]; me?: VkLeaderboardItem | null } | null;
    return { items: payload?.items ?? [], me: payload?.me ?? null };
  };

  // Публичный кастомный контент (для пула дропа игры)
  const fetchCustomItems = async (): Promise<AdminContent[]> => {
    const response = await withTimeout(apiFetch(`${API_URL}/api/custom/items`), 8000).catch(() => null);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: AdminContent[] } | null;
    return payload?.items ?? [];
  };

  // Выданные игроку предметы
  const fetchInbox = async (): Promise<Item[]> => {
    if (!inVk || !launchParams) return [];
    const response = await withTimeout(apiFetch(`${API_URL}/api/inbox`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: Item[] } | null;
    return payload?.items ?? [];
  };

  const claimInbox = async (): Promise<Item[]> => {
    if (!inVk || !launchParams) return [];
    const response = await withTimeout(apiFetch(`${API_URL}/api/inbox/claim`, {
      method: "POST",
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: Item[] } | null;
    return payload?.items ?? [];
  };

  // Публичный конфиг баланса (клиент качает при старте)
  const fetchBalance = async (): Promise<Record<string, unknown> | null> => {
    const response = await withTimeout(apiFetch(`${API_URL}/api/balance`), 8000).catch(() => null);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { config?: Record<string, unknown> } | null;
    return payload?.config ?? null;
  };

  const adminGetBalance = async (): Promise<Record<string, unknown> | null> => {
    if (!isAdmin || !launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/admin/balance`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { config?: Record<string, unknown> } | null;
    return payload?.config ?? null;
  };

  const adminSaveBalance = async (config: Record<string, unknown>): Promise<boolean> => {
    if (!isAdmin || !launchParams) return false;
    const response = await withTimeout(apiFetch(`${API_URL}/api/admin/balance`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({ config }),
    }), 8000).catch(() => null);
    return Boolean(response?.ok);
  };

  const adminAdsStats = async (): Promise<AdStats | null> => {
    if (!isAdmin || !launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/admin/ads`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return null;
    return await response.json().catch(() => null) as AdStats | null;
  };

  // ---- Чат ----
  const fetchChatMessages = async (): Promise<ChatMessage[] | null> => {
    if (!launchParams) return null;
    const response = await withTimeout(apiFetch(`${API_URL}/api/chat/messages`, {
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { messages?: ChatMessage[] } | null;
    return payload?.messages ?? [];
  };

  const sendChatMessage = async (text: string): Promise<ChatSendResult> => {
    if (!launchParams) return { ok: false, error: "offline" };
    const response = await withTimeout(apiFetch(`${API_URL}/api/chat/send`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({ text }),
    }), 8000).catch(() => null);
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null) as { error?: string; until?: number | null } | null;
      return { ok: false, error: payload?.error ?? "error", bannedUntil: payload?.until ?? null };
    }
    const payload = await response.json().catch(() => null) as ChatMessage | null;
    return payload?.id ? { ok: true, msg: payload } : { ok: false, error: "error" };
  };

  const deleteChatMessage = async (id: number): Promise<boolean> => {
    if (!launchParams) return false;
    const response = await withTimeout(apiFetch(`${API_URL}/api/chat/message?id=${id}`, {
      method: "DELETE",
      headers: { "x-vk-launch-params": launchParams },
    }), 8000).catch(() => null);
    return Boolean(response?.ok);
  };

  const reportMessage = async (kind: "chat" | "guild" | "dm", messageId: number, reason?: string) => {
    if (!launchParams) return { ok: false, error: "offline" };
    const response = await withTimeout(apiFetch(`${API_URL}/api/chat/report`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams },
      body: JSON.stringify({ kind, messageId, reason: reason ?? "" }),
    }), 8000).catch(() => null);
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null) as { error?: string } | null;
      return { ok: false, error: payload?.error ?? "error" };
    }
    return { ok: true };
  };

  // ---- Личная почта ----
  // null — запрос не прошёл: список диалогов не должен притворяться пустым.
  const dmThreads = async (): Promise<DmThread[] | null> => {
    const response = await guildReq("/api/dm/threads");
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { threads?: DmThread[] } | null;
    return payload?.threads ?? [];
  };

  const dmMessages = async (peer: number): Promise<DmMessage[] | null> => {
    const response = await guildReq(`/api/dm/messages?with=${peer}`);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { messages?: DmMessage[] } | null;
    return payload?.messages ?? [];
  };

  const dmSend = async (to: number, text: string): Promise<DmSendResult> => {
    const response = await guildReq("/api/dm/send", { method: "POST", body: JSON.stringify({ to, text }) });
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null) as { error?: string; until?: number | null } | null;
      return { ok: false, error: payload?.error ?? "error", bannedUntil: payload?.until ?? null };
    }
    const payload = await response.json().catch(() => null) as DmMessage | null;
    return payload?.id ? { ok: true, msg: payload } : { ok: false, error: "error" };
  };

  const dmDelete = async (id: number): Promise<boolean> => {
    const response = await guildReq(`/api/dm/message?id=${id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  const dmDeleteDialog = async (peer: number): Promise<boolean> => {
    const response = await guildReq(`/api/dm/dialog?with=${peer}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  // ---- Карточка игрока и свои друзья ----
  // Чужой сейв наружу отдаёт только сервер своей проекцией. Клиент не собирает
  // уровень или шмот из кэшей: там лежат чужие строки топа, где этих данных нет.
  const playerCard = async (uid: number): Promise<PlayerCardData | null> => {
    if (devGuild) return playerCardDev(uid);
    const response = await guildReq(`/api/player?uid=${uid}`);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { card?: PlayerCardData } | null;
    return payload?.card ?? null;
  };

  const gameFriends = async (): Promise<FriendRow[]> => {
    if (devGuild) return friendsDev();
    const response = await guildReq("/api/friends");
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { friends?: FriendRow[] } | null;
    return payload?.friends ?? [];
  };

  const addFriend = async (uid: number): Promise<{ ok: boolean; error?: string }> => {
    if (devGuild) return addFriendDev(uid);
    const response = await guildReq("/api/friends", { method: "POST", body: JSON.stringify({ uid }) });
    if (!response) return { ok: false, error: "network_error" };
    if (response.ok) return { ok: true };
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    return { ok: false, error: payload?.error ?? "error" };
  };

  const removeFriend = async (uid: number): Promise<boolean> => {
    if (devGuild) return removeFriendDev(uid);
    const response = await guildReq(`/api/friends?uid=${uid}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  // ---- Гильдии ----
  // Вне VK гильдии недоступны: запросы требуют подписанные launch params. В
  // dev-сборке их заменяет тестовый мир (src/platform/devGuildWorld.ts), иначе
  // гильдейский турнир нельзя было бы проверить нигде, кроме прода.
  const devGuild = !inVk && import.meta.env.DEV;
  const guildReq = async (path: string, init?: RequestInit): Promise<Response | null> => {
    if (!inVk || !launchParams) return null;
    return withTimeout(apiFetch(`${API_URL}${path}`, {
      ...init,
      headers: { "content-type": "application/json", "x-vk-launch-params": launchParams, ...(init?.headers ?? {}) },
    }), 8000).catch(() => null);
  };

  // ok=false означает «запрос не удался», а не «игрок без гильдии»: раньше эти
  // два случая путались, и при сетевой ошибке вкладка предлагала создать вторую
  // гильдию вместо того чтобы просто повторить запрос.
  const guildMine = async (): Promise<{ ok: boolean; guild: GuildInfo | null }> => {
    if (devGuild) return guildMineDev();
    const response = await guildReq("/api/guild/mine");
    if (!response?.ok) return { ok: false, guild: null };
    const payload = await response.json().catch(() => null) as { guild?: GuildInfo | null } | null;
    return { ok: true, guild: payload?.guild ?? null };
  };

  const guildSearch = async (q: string): Promise<GuildSummary[]> => {
    const response = await guildReq(`/api/guild/search?q=${encodeURIComponent(q)}`);
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: GuildSummary[] } | null;
    return payload?.items ?? [];
  };

  const guildCreate = async (name: string, tag: string): Promise<{ ok: boolean; error?: string }> => {
    const response = await guildReq("/api/guild/create", { method: "POST", body: JSON.stringify({ name, tag }) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    return { ok: true };
  };

  const guildJoin = async (guildId: number): Promise<{ ok: boolean; error?: string }> => {
    const response = await guildReq("/api/guild/join", { method: "POST", body: JSON.stringify({ guildId }) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    return { ok: true };
  };

  const guildLeave = async (): Promise<{ ok: boolean; disbanded?: boolean }> => {
    const response = await guildReq("/api/guild/leave", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) return { ok: false };
    const payload = await response.json().catch(() => null) as { disbanded?: boolean } | null;
    return { ok: true, disbanded: payload?.disbanded };
  };

  const guildKick = async (vkUserId: number): Promise<{ ok: boolean; error?: string }> => {
    const response = await guildReq("/api/guild/kick", { method: "POST", body: JSON.stringify({ vkUserId }) });
    if (!response?.ok) {
      const p = await response?.json().catch(() => null) as { error?: string } | null;
      return { ok: false, error: p?.error };
    }
    return { ok: true };
  };

  const guildProgress = async (kills: number, gold: number): Promise<boolean> => {
    const response = await guildReq("/api/guild/progress", { method: "POST", body: JSON.stringify({ kills, gold, event_id: eventId() }) });
    return Boolean(response?.ok);
  };

  const guildGoalSet = async (goalKey: "kills" | "gold", target: number): Promise<boolean> => {
    const response = await guildReq("/api/guild/goal/set", { method: "POST", body: JSON.stringify({ goalKey, target }) });
    return Boolean(response?.ok);
  };

  const guildGoalClaim = async (): Promise<{ ok: boolean; gold?: number; gems?: number; renewed?: { key: "kills" | "gold"; target: number } | null; error?: string }> => {
    const response = await guildReq("/api/guild/goal/claim", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    const payload = await response.json().catch(() => null) as { gold?: number; gems?: number; renewed?: { key: "kills" | "gold"; target: number } | null } | null;
    return { ok: true, gold: payload?.gold, gems: payload?.gems, renewed: payload?.renewed ?? null };
  };

  const fetchGuildChat = async (): Promise<ChatMessage[] | null> => {
    const response = await guildReq("/api/guild/chat/messages");
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { messages?: ChatMessage[] } | null;
    return payload?.messages ?? [];
  };

  const sendGuildChat = async (text: string): Promise<ChatSendResult> => {
    const response = await guildReq("/api/guild/chat/send", { method: "POST", body: JSON.stringify({ text }) });
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null) as { error?: string; until?: number | null } | null;
      return { ok: false, error: payload?.error ?? (response ? "error" : "offline"), bannedUntil: payload?.until ?? null };
    }
    const payload = await response.json().catch(() => null) as ChatMessage | null;
    return payload?.id ? { ok: true, msg: payload } : { ok: false, error: "error" };
  };

  const deleteGuildChatMessage = async (id: number): Promise<boolean> => {
    const response = await guildReq(`/api/guild/chat/message?id=${id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  // ---- Гильдейский турнир ----
  const tournamentState = async (): Promise<TournState | null> => {
    if (devGuild) return tournamentStateDev();
    const response = await guildReq("/api/tournament/state");
    if (!response?.ok) return null;
    return await response.json().catch(() => null) as TournState | null;
  };

  const tournamentRegister = async (): Promise<{ ok: boolean; error?: string }> => {
    if (devGuild) return tournamentRegisterDev();
    const response = await guildReq("/api/tournament/register", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    return { ok: true };
  };

  const tournamentStart = async (): Promise<{ ok: boolean; error?: string }> => {
    if (devGuild) return tournamentStartDev();
    const response = await guildReq("/api/tournament/start", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    return { ok: true };
  };

  const tournamentFight = async (duelId: number): Promise<TournFightResult> => {
    if (devGuild) return tournamentFightDev(duelId);
    const response = await guildReq("/api/tournament/fight", { method: "POST", body: JSON.stringify({ duelId }) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    const payload = await response.json().catch(() => null) as { duel?: TournFightResult["duel"]; result?: SimResult | null; fighters?: [SimFighter, SimFighter] | null } | null;
    return { ok: true, duel: payload?.duel ?? null, result: payload?.result ?? null, fighters: payload?.fighters ?? null };
  };

  // ---- Дуэли: сезон и награды ----
  const duelSeasonCheck = async (): Promise<{
    seasonChanged: boolean;
    reward?: { title: string; gold: number; gems: number } | null;
    rank?: string | null;
    mmr: number;
    season: string;
    best: number;
    daysLeft?: number;
    decayed?: number;
    placementLeft?: number;
  } | null> => {
    const response = await guildReq("/api/duel/season-check", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) return null;
    return await response.json().catch(() => null) as {
      seasonChanged: boolean; reward?: { title: string; gold: number; gems: number } | null; rank?: string | null;
      mmr: number; season: string; best: number; daysLeft?: number; decayed?: number; placementLeft?: number;
    } | null;
  };

  const duelRankReward = async () => {
    const response = await guildReq("/api/duel/rank-reward", { method: "POST", body: JSON.stringify({}) });
    if (!response?.ok) { const p = await response?.json().catch(() => null) as { error?: string } | null; return { ok: false, error: p?.error }; }
    const payload = await response.json().catch(() => null) as { rank?: string; gold?: number; gems?: number } | null;
    return { ok: true, rank: payload?.rank, gold: payload?.gold, gems: payload?.gems };
  };

  // ---- Админ: модерация чата и личной почты ----
  const adminListBans = async (all = false): Promise<ChatBan[]> => {
    const response = await guildReq(all ? "/api/admin/bans?all=1" : "/api/admin/bans");
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: ChatBan[] } | null;
    return payload?.items ?? [];
  };

  const adminBanUser = async (vk_user_id: number, days: number, reason?: string): Promise<boolean> => {
    const response = await guildReq("/api/admin/ban", { method: "POST", body: JSON.stringify({ vk_user_id, days, reason }) });
    return Boolean(response?.ok);
  };

  const adminUnbanUser = async (vk_user_id: number): Promise<boolean> => {
    const response = await guildReq(`/api/admin/ban?vk_user_id=${vk_user_id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  const adminReports = async (): Promise<ContentReport[] | null> => {
    const response = await guildReq("/api/admin/reports");
    // null — запрос не прошёл: очередь не должна притворяться пустой.
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { items?: ContentReport[] } | null;
    return payload?.items ?? [];
  };

  const adminResolveReport = async (id: number): Promise<boolean> => {
    const response = await guildReq("/api/admin/reports/resolve", {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    return Boolean(response?.ok);
  };

  // Модератор может не состоять в гильдии и не быть участником диалога, поэтому
  // удаление нарушения идёт через админ-роуты, а не через игровые.
  const adminDeleteChatMessage = async (id: number): Promise<boolean> => {
    const response = await guildReq(`/api/admin/chat?id=${id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  const adminDeleteGuildChatMessage = async (id: number): Promise<boolean> => {
    const response = await guildReq(`/api/admin/guild-chat?id=${id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  const adminDeleteDmMessage = async (id: number): Promise<boolean> => {
    const response = await guildReq(`/api/admin/dm?id=${id}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  // ---- Админ: модераторы (только владелец) ----
  const adminModerators = async (): Promise<Moderator[]> => {
    const response = await guildReq("/api/admin/moderators");
    if (!response?.ok) return [];
    const payload = await response.json().catch(() => null) as { items?: Moderator[] } | null;
    return payload?.items ?? [];
  };

  const adminAddModerator = async (vkUserId: number): Promise<{ ok: boolean; error?: string }> => {
    const response = await guildReq("/api/admin/moderators", { method: "POST", body: JSON.stringify({ vk_user_id: vkUserId }) });
    if (!response?.ok) {
      const payload = await response?.json().catch(() => null) as { error?: string } | null;
      return { ok: false, error: payload?.error ?? "error" };
    }
    return { ok: true };
  };

  const adminRemoveModerator = async (vkUserId: number): Promise<boolean> => {
    const response = await guildReq(`/api/admin/moderators?vk_user_id=${vkUserId}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  // ---- Админ-консоль: игроки, выдача, контент, журнал ----
  // null здесь означает «запрос не удался», пустой массив — «строк нет». Панель
  // по этому различию рисует ошибку, а не пустой список: иначе на сетевом сбое
  // админ видит «игроков не найдено» и вместо повтора поиска уходит выдавать
  // предмет по чужому или пустому vk_user_id.
  const adminItems = async <T,>(path: string): Promise<T[] | null> => {
    const response = await guildReq(path);
    if (!response?.ok) return null;
    const payload = await response.json().catch(() => null) as { items?: T[] } | null;
    return Array.isArray(payload?.items) ? payload!.items! : [];
  };

  const adminAudit = (limit = 100): Promise<AdminAuditRow[] | null> =>
    adminItems<AdminAuditRow>(`/api/admin/audit?limit=${Math.max(1, Math.min(500, Math.trunc(limit) || 100))}`);

  // Короче двух символов сервер не ищет и сразу отдаёт пустой список, поэтому
  // запрос не уходит: поиск по обрывку имени только тратил бы лимит 10 строк.
  const adminPlayers = (q: string): Promise<AdminPlayerRow[] | null> => {
    const needle = q.trim();
    if (needle.length < 2) return Promise.resolve([]);
    return adminItems<AdminPlayerRow>(`/api/admin/players?q=${encodeURIComponent(needle)}`);
  };

  const adminContentList = (): Promise<AdminContent[] | null> => adminItems<AdminContent>("/api/admin/content");

  const adminGrantItem = async (vkUserId: number, item: Record<string, unknown>): Promise<boolean> => {
    const response = await guildReq("/api/admin/grant", {
      method: "POST",
      body: JSON.stringify({ vk_user_id: vkUserId, item }),
    });
    return Boolean(response?.ok);
  };

  const adminRevokeSessions = async (vkUserId: number): Promise<boolean> => {
    const response = await guildReq("/api/admin/sessions/revoke", {
      method: "POST",
      body: JSON.stringify({ vk_user_id: vkUserId }),
    });
    return Boolean(response?.ok);
  };

  const adminContentSave = async (entry: AdminContent): Promise<boolean> => {
    const response = await guildReq("/api/admin/content", { method: "POST", body: JSON.stringify(entry) });
    return Boolean(response?.ok);
  };

  const adminContentDelete = async (id: string): Promise<boolean> => {
    const response = await guildReq(`/api/admin/content?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    return Boolean(response?.ok);
  };

  /**
   * VK отдаёт друзей только через нативный диалог выбора по явному тапу игрока,
   * поэтому не зовём их при старте: молчаливый запрос без жеста в клиенте висит.
   */
  const loadFriends = async (): Promise<number> => {
    if (!inVk) return 0;
    const result = await withTimeout(
      bridge.send("VKWebAppGetFriends", { multi: true }).catch(() => null) as Promise<{ users?: VkFriend[] } | null>,
      15000
    ).catch(() => null);
    const users = Array.isArray(result?.users) ? result.users : [];
    setFriends(users);
    return users.length;
  };

  /** Серверное подтверждение инвайта: награду начисляет только этот вызов. */
  const claimInvite = async (inviteeVkId: number): Promise<{ ok: boolean; gems?: number; error?: string }> => {    const response = await guildReq("/api/social/invite", { method: "POST", body: JSON.stringify({ invitee_vk_id: inviteeVkId }) });
    if (!response) return { ok: false, error: "network_error" };
    const payload = await response.json().catch(() => null) as { ok?: boolean; gems?: number; error?: string } | null;
    if (!response.ok) return { ok: false, error: payload?.error || "invite_failed" };
    return { ok: true, gems: payload?.gems ?? 0 };
  };

  return <VkContext.Provider value={{ ready, inVk, launchParams, user, friends, serverMmr, serverProfile, leaderboard, cloudStatus, cloudDetail, cloudConflict, pullCloudState, pushLocalOverCloud, diag, initStage, showRewardedAd, adReady, checkRewardedAds, bootAt, adMutedUntil, syncProfile, loadGameState, saveGameState, deleteAccount, claimActivity, enhancementPending, enhancementBusy, pendingSkillId, isEnhancementLocked, canStartEnhancement, enhanceSkill, abandonEnhancementAttempt, getPartyBots, drawDuel, arenaSummary, fetchLeaderboard, share, copyText, loadFriends, claimInvite, isAdmin, isModerator, canModerate, fetchCustomItems, fetchInbox, claimInbox, fetchBalance, adminGetBalance, adminSaveBalance, adminAdsStats, fetchChatMessages, sendChatMessage, deleteChatMessage, reportMessage, dmThreads, dmMessages, dmSend, dmDelete, dmDeleteDialog, playerCard, gameFriends, addFriend, removeFriend, guildMine, guildSearch, guildCreate, guildJoin, guildLeave, guildKick, guildProgress, guildGoalSet, guildGoalClaim, fetchGuildChat, sendGuildChat, deleteGuildChatMessage, tournamentState, tournamentRegister, tournamentStart, tournamentFight, duelSeasonCheck, duelRankReward, adminListBans, adminBanUser, adminUnbanUser, adminReports, adminResolveReport, adminDeleteChatMessage, adminDeleteGuildChatMessage, adminDeleteDmMessage, adminModerators, adminAddModerator, adminRemoveModerator, adminAudit, adminPlayers, adminGrantItem, adminRevokeSessions, adminContentList, adminContentSave, adminContentDelete }}>{children}</VkContext.Provider>;
}

export function useVk() {
  const context = useContext(VkContext);
  if (!context) throw new Error("useVk outside VkProvider");
  return context;
}
