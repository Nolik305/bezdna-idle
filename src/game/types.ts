import type { SimFighter, SimResult } from "./duelSim";

export type ClassId = "mage" | "archer";

export type BaseSlot = "weapon" | "helm" | "amulet" | "armor" | "gloves" | "boots" | "ring";
export type Slot = Exclude<BaseSlot, "ring"> | "ring1" | "ring2";
export type Rarity = 0 | 1 | 2 | 3 | 4 | 5;
export type UniqueId = "venom_oath" | "ember_clock" | "iron_covenant";
export type DamageType = "physical" | "magic";

export type StatKey =
  | "dmg" | "dmgPct" | "hp" | "hpPct" | "armor" | "crit" | "critDmg"
  | "as" | "goldPct" | "xpPct" | "luck" | "regen" | "resist" | "armorPen" | "magicPen"
  // Защита броневых слотов (gear v3): база архетипа — armor|dodge|block,
  // плоский и процентный аффиксы умножают вклад своего предмета.
  | "dodge" | "block" | "defFlat" | "defPct";

export interface Item {
  uid: number;
  base: BaseSlot;
  name: string;
  rarity: Rarity;
  ilvl: number;
  stats: Partial<Record<StatKey, number>>;
  sell: number;
  abyss?: boolean;
  gearVersion?: number;
  lootDepth?: number;
  uniqueId?: UniqueId;
  set?: string; // id сета (атлас)
  isTool?: boolean; // инструмент, защищенный от автопродажи
  plus?: number; // точка предмета (0..ITEM_PLUS_MAX), множит собственные статы
  /** Сколько раз защиту вещи меняли печатью: от этого растёт цена свопа. */
  swaps?: number;
}

export interface Enemy {
  key: string;
  name: string;
  hp: number;
  maxHp: number;
  dmg: number;
  as: number;
  boss: boolean;
  /** Страж на волне отбитого босса (хп ×2.2): на арене отличается своим шаром. */
  elite?: boolean;
  gold: number;
  xp: number;
  /**
   * Уровень моба: по нему режется опыт, если герой зону уже перерос (см.
   * XP_LEVEL_GAP). У мобов забегов, дуэлей и пати уровня нет — там награда
   * считается от глубины, а не от разницы в уровнях.
   */
  lvl?: number;
  /**
   * Доля брони (0..0.9), которую тварь игнорирует. Растёт с глубиной фермы и
   * Портала: иначе пояс цены боя, заданный ДО брони, исчезает вместе с собранной
   * бронёй. Отсутствует у старых сейвов и у мобов дуэлей/пати — читается как 0.
   */
  pierce?: number;
  armor?: number;
  resist?: number;
  damageType?: DamageType;
}

export interface SkillFx {
  id: number;
  name: string;
  icon: string;
  path: string | null;
  effect: "fire" | "ice" | "arrow" | "nature" | "arcane";
  motion: "strike" | "salvo" | "barrage";
  /** Идентичность навыка или прока: по ней подбирается снаряд и траектория. */
  skill: string;
  /** Прок сработал сам от руки: у него свой темп и свой снаряд, не каст из ротации. */
  proc?: boolean;
  x: number;
  y: number;
  life: number;
}

export interface Fx {
  id: number;
  text: string;
  kind: "dmg" | "crit" | "skill" | "hurt" | "heal" | "gold" | "xp" | "combo";
  x: number; // 0..100
  y: number; // 0..100
  life: number;
}

export interface Buff {
  id: string;
  label: string;
  t: number;
  dmgMult?: number;
  luckAdd?: number;
  goldMult?: number;
  xpMult?: number;
}

export interface CombatStatus {
  id: string;
  label: string;
  icon: string;
  t: number;
  side: "hero" | "enemy";
  color: string;
}

export interface HeroS {
  classId: ClassId;
  name: string;
  level: number;
  xp: number;
  skillPoints: number;
  gold: number;
  gems: number;
  potions: number;
  hp: number;
}

/**
 * Состояние проков бойца (см. SkillProcDef в data.ts): общий навык, ушедший из
 * ротации, срабатывает сам и держит на цели окно или горение.
 */
export interface ProcState {
  /** Секунды, в которые автоатака может игнорировать защиту («Ледяные осколки»). */
  shardsT: number;
  /** Секунды горения и % урона атаки в секунду. */
  burnT: number;
  burnPct: number;
  /** Дробный остаток урона горения: копится, чтобы тик не терял и не накручивал. */
  burnAcc: number;
}

export interface BattleS {
  zone: number;
  wave: number;
  enemy: Enemy | null;
  heroT: number;
  enemyT: number;
  /** «Уязвимость»: на сколько процентов цель получает больше урона (см. SkillDef.vuln). */
  vulnPct: number;
  vulnT: number;
  /** «Абсолютный ноль»: секунд, в которые цель не замахивается (см. SkillDef.freeze). */
  frozenT: number;
  skillT: number; // таймер авто-каста скила
  /** Секунды глобальной перезарядки навыка: пока > 0, не бьёт ни скил, ни автоатака (см. SKILL_GCD). */
  gcdT?: number;
  /** Секунды замка после тапа игрока (см. SKILL_TAP_LOCK): следующие активные навыки, включая авто-каст, не выходят. */
  tapLockT?: number;
  cds: Record<string, number>;
  fx: Fx[];
  skillFx: SkillFx[];
  statuses: CombatStatus[]; // активные статусы (баффы/дебаффы)
  log: string[];
  paused: boolean;
  respawnT: number; // автовоскрешение: сек до возрождения (0 = не мёртв)
  spawnT: number; // сек до входа новой волны: пауза и плашка «ВОЛНА N» (см. FARM_SPAWN_GAP)
  /** Смерти подряд на волне, которая тебе не по зубам: разгоняет отлёжку (см. RESPAWN_PENALTY_CAP). */
  deathStreak?: number;
  /** Волна последней смерти: сброс streak — когда она всё-таки пройдена. */
  deathWave?: number;
  bossLocked: boolean; // босс отбил атаку — нужен ручной призыв
  combo: number; // счётчик комбо-ударов (криты подряд)
}

export interface TotalsS {
  kills: number;
  bosses: number;
  crits: number;
  goldEarned: number;
  dmgDealt: number;
  items: number;
  legendaries: number;
  maxWave: number;
  deaths: number;
  casts: number;
  potions: number;
  questsDone: number;
  partyWins: number; // победы в пати-подземельях
  setPieces: number; // добыто сетовых вещей
  runWins: number; // успешно законченные походы (Экспедиция/Портал)
  // Добыто крови за всё время. Кошелёк (s.blood) для метрики не годится: Портал
  // её расходует, и счётчик откатывался назад вместо роста.
  blood: number;
}

export interface DailyS {
  date: string;
  kills: number;
  bosses: number;
  gold: number;
  resources: number; // собранные ресурсы за день (квесты крафта)
  claimed: string[];
  tickets: number; // билеты пати-подземелий (восполняются ежедневно)
  expRuns: number; // завершённые экспедиции за день (после лимита награды мягче)
  craftGems?: number;
  expBlood?: number;
  portalGems?: number;
  /** Искры Пустоты, найденные сегодня: фарм, Портал, Экспедиция (у каждого свой потолок). */
  sparkFarm?: number;
  portalSparks?: number;
  expSparks?: number;
  /**
   * Счётчики досок контрактов. Контракты тянут в системы, которые игрок обходит,
   * поэтому им нужны свои «сегодняшние» метрики, а не только убийства и золото.
   */
  items?: number; // поднято предметов
  duels?: number; // побед в дуэлях
  forge?: number; // уровней заточки слотов
  craft?: number; // скрафчено предметов
  party?: number; // побед в пати-подземельях
  portal?: number; // пройденных глубин Портала
  /** Набор контрактов дня, вытянутый по дате и сиду сейва: хранится, чтобы
   *  доска не менялась посреди дня, даже если позже приедут данные VK. */
  contracts?: string[];
  /** Дата последнего сброса: престиж — решение не чаще одного раза в сутки. */
  prestigeDate?: string;
  /** Кровь Демона, найденная на повторных зачистках зон сегодня (BLOOD_DAILY_CAP). */
  bloodFarm?: number;
  /** Осколки со второй и последующих зачисток зон сегодня (FARM_SHARD_DAILY_CAP). */
  shardFarm?: number;
  /**
   * Зоны, чей проход уже засчитан сегодня. Зачётный проход один в сутки: иначе
   * автобой (≈3 800 убийств босса в день) открывал всю кампанию за первый день.
   */
  clears?: number[];
  /**
   * Дата, когда фокус Бездны уже оплачен. Ступень считается по дате, а поле
   * хранит только факт выплаты, поэтому сместить фокус сейвом нельзя: надбавка
   * снимается один раз в сутки при любой лестнице.
   */
  portalFocusDate?: string;
}

export interface ActivityS {
  day: number;
  claimed: number[];
  lastClaimDate: string;
}

export interface WeeklyS {
  week: string;
  kills: number;
  bosses: number;
  gold: number;
  casts: number;
  resources: number;
  claimed: string[];
  /** Те же «сегодняшние» метрики, но за неделю: недельная доска длиннее дневной. */
  items?: number;
  duels?: number;
  forge?: number;
  craft?: number;
  party?: number;
  portal?: number;
  expRuns?: number;
  /** Набор контрактов недели, вытянутый по ключу недели и сиду сейва. */
  contracts?: string[];
}

// Прогресс сезонного ивента (ограничен по времени).
export interface SeasonalS {
  id: string;          // id текущего активного ивента ("" — нет)
  points: number;      // накопленные очки события
  claimed: number[];   // индексы забранных наград-ступеней
}

export interface DuelFoe {
  name: string;
  classId: ClassId;
  mmr: number;
  hp: number;
  maxHp: number;
  dmg: number;
  as: number;
  crit: number;
  critDmg: number;
  power: number;
  serverId?: number; // id реального игрока с сервера (если соперник реальный)
  isBot?: boolean;   // true — локальный бот (нет реального противника)
}

export interface DuelS {
  state: "idle" | "search" | "confirm" | "fight" | "result";
  mmr: number;
  tokens: number;
  wins: number;
  losses: number;
  searchT: number;
  foe: DuelFoe | null;
  /** true — бой решён сервером (рейтинговый), false — локальный спарринг. */
  rated: boolean;
  /** Готовая развязка серверного боя: клиент её только проигрывает. */
  replay: SimResult | null;
  replayT: number;
  fighters: [SimFighter, SimFighter] | null;
  place: number;
  streak: number;
  bestStreak: number;
  placementLeft: number;
  provisional: boolean;
  duelsToday: number;
  heroHp: number;
  heroT: number;
  foeT: number;
  skillT: number;
  foeSkillT: number;
  vulnPct: number;
  vulnT: number;
  /** Секунды, в которые соперник не атакует («Абсолютный ноль»). */
  frozenT: number;
  /** Секунды глобальной перезарядки навыка (см. SKILL_GCD): блокирует и автоатаку. */
  gcdT?: number;
  /** Секунды замка после тапа игрока (см. SKILL_TAP_LOCK): следующие активные навыки, включая авто-каст, не выходят. */
  tapLockT?: number;
  cds: Record<string, number>;
  /** Проки героя в локальном спарринге: дуэль идёт поверх фарма, состояние своё. */
  procs?: ProcState;
  fx: Fx[];
  skillFx: SkillFx[];
  log: string[];
  result: "win" | "lose" | null;
  delta: number;
  reward: number;
  rankClaimed: boolean; // забрана ли ежедневная награда за ранг сегодня
}

/** Ответ `/api/duel/opponent`: бой уже сыгран сервером, клиент его проигрывает. */
export interface RatedDuel {
  won: boolean;
  delta: number;
  mmr: number;
  place: number;
  streak: number;
  bestStreak: number;
  placementLeft: number;
  provisional: boolean;
  season: string;
  reward: { gold: number; gems: number; tokens: number };
  result: SimResult;
  fighters: [SimFighter, SimFighter];
  foe: { id: number; name: string; mmr: number; before: number; after: number };
}

/** Конверт в inbox с валютой вместо предмета (сезонный приз, награда ранга). */
export interface InboxReward {
  kind: string;
  gold?: number;
  gems?: number;
  title?: string;
  rank?: string;
  place?: number;
  season?: string;
  best?: number;
}

export interface PartyMate {
  name: string;
  classId: ClassId;
  level: number;
  bot: boolean;
  source: "server" | "local";
  /** vk id серверного напарника: по нему открывается карточка. У локального бота его нет. */
  uid?: number;
  hp: number;
  maxHp: number;
  dps: number;
  reviveT: number;
}

export interface PartyBotProfile {
  uid?: number;
  name: string;
  classId: ClassId;
  level: number;
  power: number;
  source?: "server" | "local";
}

export interface PartyS {
  tier: number;
  bossKey: string;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  bossDmg: number;
  /** Уровень хозяйина подземелья: по нему считается реальная польза брони (mitigationAt). */
  bossLvl: number;
  t: number; // оставшееся время
  atkT: number;
  fx: Fx[]; // числа урона: удары пати по боссу и замахи босса по пати
  heroHp: number;
  heroMaxHp: number;
  heroReviveT: number;
  mates: PartyMate[];
  state: "fight" | "win" | "fail";
  reward: { gold: number; gems: number; pathXp: number; setItem: string | null };
}

export interface RunS {
  active: boolean;
  kind: "exp" | "portal"; // экспедиция или Портал Бездны
  depth: number; // глубина Портала (1 = Бездна I)
  wave: number; // 1..20
  enemy: Enemy | null;
  heroT: number;
  enemyT: number;
  skillT: number;
  vulnPct: number;
  vulnT: number;
  /** Секунды, в которые враг в забеге не атакует («Абсолютный ноль»). */
  frozenT: number;
  /** Секунды глобальной перезарядки навыка (см. SKILL_GCD): блокирует и автоатаку. */
  gcdT?: number;
  /** Секунды замка после тапа игрока (см. SKILL_TAP_LOCK): следующие активные навыки, включая авто-каст, не выходят. */
  tapLockT?: number;
  skillFx: SkillFx[];
  /** Числа урона по той же схеме, что на ферме: без канала непонятно, что снимает хп твари. */
  fx: Fx[];
  /** Пауза на смене волны (RUN_SPAWN_GAP): труп доигрывает, новая тварь входит. */
  spawnT: number;
  hp: number;
  maxHp: number;
  cds: Record<string, number>;
  bosses: number;
  /** Сколько зелий из пояса уже выпито в этом забеге (RUN_POTION_CHARGES). */
  potUses: number;
  goldEarned: number;
  /** Модификаторы, сгоревшие при входе: живы ровно пока идёт этот забег. */
  mods: Record<string, number>;
}

export type Modal =
  | { t: "class" }
  | { t: "offline"; gold: number; xp: number; sec: number }
  | { t: "levelup"; level: number }
  | { t: "activity" }
  | { t: "runover"; wave: number; shards: number; win: boolean; fled?: boolean; record?: number; focus?: number };

export interface Toast { id: number; text: string; kind: "info" | "gold" | "loot" | "warn" | "gem"; }

export interface PrestigeBonusDef {
  id: string;
  name: string;
  icon: string;
  desc: string;
  costBase: number;
  costMult: number;
  baseCost: number;
  maxLevel: number;
  valuePerLevel: number;
  description: string;
}

export interface PrestigeTalentDef {
  id: string;
  name: string;
  icon: string;
  max: number;
  desc: (level: number) => string;
  costBase: number;
  cost: number;
  minPrestiges: number;
  description: string;
}

export interface PrestigeS {
  count: number; // количество престижей
  essence: number; // Эссенция Бездны — валюта престижа
  bonuses: Record<string, number>; // постоянные бонусы (dmgPct, hpPct, goldPct, xpPct)
  talents: Record<string, number>; // очки в дереве престиж-талантов
}

/** Летопись — постоянный трек прогресса: записи дают «% увеличено» к статам. */
export interface JournalS {
  claimed: string[];
}

export interface BestiaryEntry {
  key: string;
  name: string;
  kills: number;
  firstSeen: number;
  discovered: boolean;
  claimed: boolean; // разовая награда за «изучено» выдана
}

export interface BestiaryS {
  entries: Record<string, BestiaryEntry>;
  // Свёрнутые бонусы коллекции (BESTIARY_BONUSES по числу открытых видов) —
  // их читает getStats. Поля bonuses/maxKills/milestones редьюсер никогда не
  // заполнял, а экран выдавал за них выдуманные награды.
  collectionBonus: Partial<Record<StatKey, number>>;
}

export interface GuildBossS {
  active: boolean;
  bossKey: string;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  bossDmg: number;
  hp: number;
  maxHp: number;
  name: string;
  level: number;
  timeElapsed: number; // секунд с начала рейда
  personalDamage: number;
  attacksLeft: number;
  expiresAt: number; // timestamp окончания (24 часа)
  damageDealt: number; // урон игрока
  guildDamage: number; // общий урон гильдии
  rewardPending: boolean;
  rewardClaimed: boolean;
  claimed: boolean; // награда получена
  leaderboard: { name: string; damage: number; losses: number }[];
  // === БОЕВОЙ ЦИКЛ ===
  heroHp: number; // HP героя во время рейда
  heroMaxHp: number;
  bossAttackT: number; // таймер ударов босса (сек)
  playerAttackT: number; // таймер атак героя (сек)
  isFighting: boolean; // идёт ли бой (босс активен и HP > 0)
  bossLocked: boolean; // босс отбит — нужен ручной ревив
  rewardRuneId: string | null; // ключ этапа из награды рейда
  fx: Fx[];
  log: string[];
}


export interface BattlePassS {
  season: number; // номер сезона
  level: number; // текущий уровень BP (1-50)
  xp: number; // опыт до следующего уровня
  premium: boolean; // премиум куплен на этот сезон
  seasonEnd: number; // timestamp окончания сезона
  claimedFree: number[]; // забранные награды (бесплатная ветка)
  claimedPremium: number[]; // забранные награды (премиум ветка)
}

export interface PetS {
  unlocked: boolean;
  equipped: string | null; // экипированный питомец
  petId: string | null; // legacy (совместимость)
  owned: string[]; // коллекция питомцев
  pets: Record<string, { level: number; xp: number; stars: number }>; // прогресс питомцев
  canLevelUp: boolean;
  level: number;
  xp: number;
  levelUpCost: number;
}

// Сезон дуэлей: очки растут от реальных окончаний дуэлей, ступени забираются
// вручную до конца сезона. Старые поля (active/tickets/currency/leaderboard)
// никогда не заполнялись редьюсером и были удалены вместе с фейковой витриной.
export interface TournamentS {
  season: number;
  seasonEndsAt: number;
  points: number;
  duels: number;
  wins: number;
  claimed: number[]; // индексы ступеней из TOURNAMENT_TIERS
}

export interface RunesS {
  // Только ключи этапов Экспедиции: в шмотку руны не вставляются с 09.12 —
  // ролл статов на предмете был чистым рандомом в билде. `gear` из старых сейвов
  // снимает миграция.
  inventory: { runeId: string; count: number; tier?: number }[]; // tier = уровень ключа (1..8)
}

export interface BaseBuilding {
  id: string;
  level: number;
  productionRate: number; // ресурсов в час
  assignedHero: ClassId | null;
}

export interface BaseS {
  unlocked: boolean;
  buildings: Record<string, BaseBuilding>;
  resources: Record<string, number>;
  lastCollectTime: number;
}

/**
 * Социал живёт на сервере и в VK: друзья тянутся из VK, награда за инвайт —
 * из /api/social/invite. В сейве храним только подтверждённые приглашения,
 * иначе панель обещала бы «подарки», которых ни одна система не выдаёт.
 */
export interface SocialS {
  referred: string[]; // vk_id приглашённых, за которых сервер заплатил
}

/**
 * Кампания-поход. Акт считается закрытым по данным прогрессии (zoneClears +
 * bossDone), а не по этому списку — список хранит только выданные награды,
 * чтобы их нельзя было получить дважды.
 *
 * `reached` — наивысший акт, до которого игрок дошёл когда-либо. Он нужен,
 * потому что престиж сбрасывает bossDone и zoneClears: без вечного следователя
 * открытые системы (Атлас, Бездна, Портал, ветвления престижа) заперлись бы
 * обратно ровно в тот момент, когда игрок решил сброситься.
 */
export interface ChainS {
  /** Сколько квестов цепочки уже сдано: индекс активного квеста в CHAIN. */
  step: number;
  /** Счётчики убийств по целям активного квеста: ключ — индекс цели. */
  kills: Record<string, number>;
}

export interface CampaignS {
  claimed: number[]; // id акт, чья награда забрана
  reached: number; // акт-максимум: гейты вкладок считаются от него
  /**
   * Системы, открытые до появления уровня-полюса (см. FEATURE_LEVELS).
   * РATCHET: назад не закрываются — игрок, уже сидящий в гильдии, не должен
   * потерять вкладку после обновления. Денег не дают, поэтому серверу всё равно.
   */
  opened: string[];

  /* ---- эндгейм: тир похода (см. raidMods) ---- */
  /** Активный тир: 0 = игрок фармит без модификаторов. */
  raid: number;
  /** Высший открытый тир: 0 = Трон ещё не занят. */
  raidTop: number;
  /** Боссы зон, снятые в активном тире (зона → счёт). */
  raidZoneKills: Record<number, number>;
  /** Тиры, за которые уже заплачено: повторное прохождение очков не даёт. */
  raidPaid: number[];
  /** Очки Бездны — валюта Алтаря и Атласа (этап 3). */
  points: number;
  /** Проходки в Бездну на складе. */
  passes: number;
  /** Суточный лимит дропа проходок: дата окна и счётчик. */
  passDate?: string;
  passToday: number;
}

export interface GameState {
  v: number;
  hero: HeroS;
  equip: Record<Slot, Item | null>;
  inv: Item[];
  skills: Record<string, number>;
  skillEnhancements?: Record<string, number>;
  balanceVersion?: number;
  passives: Record<string, number>;
  battle: BattleS;
  /** Проки бойца в фарме и забеге: режимы идут по очереди, поэтому состояние общее. */
  procs?: ProcState;
  zones: number;
  bossDone: boolean[];
  totals: TotalsS;
  achClaimed: string[];
  /** Цепочка квестов: шаг (сколько уже сдано) и счётчики убийств активного квеста. */
  chain: ChainS;
  resources: Record<string, number>; // ресурсы крафта (wood, ore, leather...)
  buffs: Buff[];
  toasts: Toast[];
  modal: Modal | null;
  daily: DailyS;
  activity: ActivityS;
  weekly: WeeklyS;
  vip: number; // 0..5
  slotLevel: Record<Slot, number>; // заточка слотов (привязана к слоту, не к предмету)
  run: RunS; // рогалик-режим «Экспедиция» / «Портал Бездны»
  shards: number; // осколки бездны — мета-валюта
  meta: Record<string, number>; // мета-апгрейды (Алтарь), ранги до переделки
  runMods: Record<string, number>; // связка модов, ждущая входа в забег
  modUses: Record<string, number>; // всего купленных модов — метрика достижений
  metaRefunded?: boolean; // возврат осколков за старые ранги Алтаря: ровно один раз
  /** Сид доски контрактов: задаётся один раз на аккаунт, дальше только читается,
   *  чтобы набор дня не перетасовывался при каждом входе в игру. */
  contractSeed?: number;
  // Зеркало рекламного бюджета: день выдачи и счётчик по слотам. Нужна только
  // кнопке, чтобы не дразнить роликом там, где сервер уже ответил 429.
  adClaims?: { day: string; kinds: Record<string, number> };
  // «Бонус за онлайн»: секунды, пока клиент был открыт, выдача раз в сутки.
  online?: { date: string; sec: number; claimed: boolean; at: number };
  bestWave: number;
  // «Стена»: сколько смертей подряд случилось без заметного продвижения вперёд
  // (bestSeen — самая дальняя волна гибели). Нужен, чтобы намекнуть игроку,
  // какой рычаг он ещё не трогал, а не молча крутить автовоскрешения часами.
  wall: { deaths: number; bestSeen: number };
  blood: number; // кровь демона — ключ к Порталу Бездны
  godstone: number | null; // Камень Бога: null — не пробуждён, иначе уровень 0..∞
  duel: DuelS; // дуэли с MMR
  portalDepth: number; // открытая глубина Портала (1 = Бездна I)
  portalCleared?: number; // рекорд побед, сохраняется при престиже
  expeditionDepth: number; // открытый этап Экспедиции (1..8), эндгейм-лестница под руны
  path: string | null; // выбранное восхождение (ascendancy)
  pathXp: number; // опыт атласа (1 очко = 1 уровень пути)
  atlas: Record<string, number>; // ранги узлов атласа (nodeId -> rank)
  party: PartyS | null; // пати-подземелье
  autoSellRarities: Record<string, boolean>; // редкости для автопродажи
  // Сухая серия дропов по капу источника (pity): ключ — номер RARITY_SOURCE_CAP.
  dry?: Record<string, number>;
  // Распуск шмота в осколки: день и сумма за сегодня — суточный потолок.
  dismantle?: { day: string; shards: number };
  /** Сухая серия боссов по источнику печати (sigilPity): portal | exp | raid. */
  sigilDry?: Record<string, number>;
  seasonal: SeasonalS; // прогресс сезонного ивента
  shopBuys: Record<string, number>;
  /**
   * Витрина лавки. Набор карточек выводится из сида (соль сейва + период ротации +
   * номер обновления), поэтому одинаков для всех и не переролливается перезагрузкой.
   * `key` — сид последнего показанного набора: по нему видно, что ротация сменилась
   * и счётчик платных обновлений пора сбросить.
   */
  shop: ShopS;
  lastSeen: number;
  uidSeq: number;
  fxSeq: number;
  toastSeq: number;
  // === НОВЫЕ СИСТЕМЫ ===
  prestige: PrestigeS; // система престижа
  journal: JournalS; // Летопись: главы заданий, дающие вечные моды
  zoneClears: Record<number, number>; // сколько полных зачисток зоны сделано (после лимита XP режется)
  // Зоны, трофей с босса которых уже выдан за всю жизнь аккаунта. Престиж сбрасывает
  // bossDone, поэтому без этого списка «разовая» награда капала бы каждый цикл.
  trophies: number[];
  bestiary: BestiaryS; // коллекция/бестиарий
  guildBoss: GuildBossS | null; // гильдейский босс
  battlePass: BattlePassS; // боевой пропуск
  /** Титулы — награда Боевого пропуска. Поле необязательное: у старых сейвов
      его просто нет, и migrateState не обязан их переписывать. */
  titles?: { owned: string[]; active: string | null };
  pet: PetS; // питомцы
  tournament: TournamentS; // PvP турниры
  runes: RunesS; // ключи этапов Экспедиции
  base: BaseS; // idle-ферма/база
  social: SocialS; // социальные функции
  campaign: CampaignS; // поход: какие акты уже сданы
}

export interface ShopS {
  salt: number; // соль сейва: без неё у всех игроков была бы одна и та же витрина
  period: number; // период ротации, на котором посчитан текущий набор
  refresh: number; // сколько раз витрину обновляли в этой ротации (цены растут)
  bought: string[]; // id купленных карточек
}

export interface Stats {
  dmg: number;
  dmgPct: number;
  dps: number;
  as: number;
  crit: number;
  critDmg: number;
  maxHp: number;
  armor: number;
  resist: number;
  armorPen: number;
  magicPen: number;
  mit: number;
  goldPct: number;
  xpPct: number;
  luck: number;
  regen: number;
  offline: number;
  lifesteal: number;
  dodge: number;
  /** Шанс блока, %: удачный блок вдвое снижает входящий урон. */
  block: number;
  /** Прибавка в процентных пунктах к силе уязвимости твоего набора. */
  vulnBonus: number;
  cooldownPct: number;
  extraSkillDamagePct: number;
  /** Шанс проков пути, % к базовому шансу прока (пассивки ветки). */
  procChancePct: number;
  /** Сила проков пути, %: множит урон прока и урон горения. */
  procPowerPct: number;
  /** Насколько глубже «Ледяные осколки» режут защиту и сопротивления, % к игнору. */
  shardsPct: number;
  /** Сырые пулы до свёртки: базовый крит против «% увеличено/больше». Нужны
   *  симулятору и отладке — по итоговому crit не понять, где именно экономика
   *  ушла в насыщение. */
  pools: { critBase: number; critInc: number; critMore: number; asPct: number; asShown: number; regenRaw: number };
}

export type Action =
  | { type: "TICK"; dt: number }
  | { type: "HYDRATE_STATE"; state: GameState }
  | { type: "INBOX_ADD"; items: (Item | InboxReward)[] }
  | { type: "CHOOSE_CLASS"; classId: ClassId; name: string }
  | { type: "SET_ZONE"; zone: number }
  | { type: "CAST"; id: string }
  | { type: "USE_POTION" }
  | { type: "EQUIP"; uid: number }
  | { type: "UNEQUIP"; slot: Slot }
  | { type: "SELL"; uid: number }
  | { type: "DISMANTLE"; uid: number }
  | { type: "SELL_JUNK" }
  | { type: "TOGGLE_AUTO_SELL"; rarity: number }
  | { type: "BUY_SHOP"; id: string }
  /** Точка конкретного предмета: работает и для надетого, и для лежащего в рюкзаке. */
  | { type: "UPGRADE_ITEM"; uid: number }
  /** Купить карточку витрины. */
  | { type: "BUY_OFFER"; id: string }
  /** Обновить витрину за кристаллы (за рекламу — CLAIM_AD с kind "shop_refresh"). */
  | { type: "SHOP_REFRESH" }
  | { type: "LEVEL_SKILL"; id: string }
  | { type: "LEVEL_PASSIVE"; id: string }
  | { type: "RESET_PASSIVES" }
  | { type: "CLAIM_CHAIN" }
  | { type: "CLAIM_ACT"; id: number }
  /** Выбрать тир похода (0 = обычная ферма без модификаторов). */
  | { type: "SET_RAID"; tier: number }
  | { type: "CLAIM_DAILY"; id: string }
  | { type: "CLAIM_WEEKLY"; id: string }
  | { type: "CLAIM_CONTRACT"; id: string; period: "daily" | "weekly" }
  | { type: "CLAIM_ACH"; id: string }
  | { type: "JOURNAL_CLAIM"; id: string }
  | { type: "UPGRADE_SLOT"; slot: Slot; stone: number }
  | { type: "BUY_VIP" }
  | { type: "START_RUN"; kind: "exp" | "portal"; depth?: number }
  | { type: "ABANDON_RUN" }
  | { type: "RUN_CAST"; id: string }
  | { type: "RUN_USE_POTION" }
  | { type: "RUN_CLOSE" }
  | { type: "BUY_RUN_MOD"; id: string }
  | { type: "BUY_GODSTONE" }
  | { type: "UP_GODSTONE" }
  | { type: "DUEL_SEARCH" }
  | { type: "DUEL_FOUND"; opponent?: { name: string; classId: ClassId; mmr: number; power: number; serverId?: number } | null }
  | { type: "DUEL_RESOLVED"; duel: RatedDuel }
  | { type: "DUEL_STATS"; mmr: number; place?: number; streak?: number; bestStreak?: number; placementLeft?: number; duelsToday?: number }
  | { type: "DUEL_CAST"; id: string }
  | { type: "DUEL_CLOSE" }
  | { type: "DUEL_CONFIRM" }
  | { type: "DUEL_SKIP" }
  | { type: "DUEL_RANK_CLAIM"; gold: number; gems: number }
  | { type: "SUMMON_BOSS" }
  | { type: "CHOOSE_PATH"; id: string }
  | { type: "ATLAS_UP"; id: string }
  | { type: "PARTY_START"; tier: number; bots?: PartyBotProfile[] }
  | { type: "PARTY_CLOSE" }
  | { type: "CLAIM_AD"; kind: string; gold?: number; xp?: number; potions?: number; blood?: number; ticket?: number; bpXp?: number; mats?: Record<string, number>; sparks?: number }
  | { type: "TITLE_SET"; id: string | null }
  | { type: "CLAIM_ACTIVITY" }
  | { type: "ONLINE_CLAIM" }
  | { type: "CLAIM_SEASON_TIER"; idx: number }
  | { type: "CRAFT"; id: string }
  /** Смена архетипа защиты броневой вещи печатью: статы и ilvl не перезакатываются. */
  | { type: "SWAP_DEFENCE"; uid: number; to: "armor" | "dodge" | "block" }
  | { type: "CLOSE_MODAL" }
  | { type: "DISMISS_TOAST"; id: number }
  | { type: "RESET" }
  // === НОВЫЕ ДЕЙСТВИЯ ===
  | { type: "PRESTIGE_DO" }
  | { type: "PRESTIGE_BUY_BONUS"; stat: string }
  | { type: "PRESTIGE_BUY_TALENT"; talentId: string }
  | { type: "BESTIARY_CLAIM"; mobKey: string }
  | { type: "GUILD_BOSS_START" }
  | { type: "GUILD_BOSS_ATTACK" }
  | { type: "GUILD_BOSS_CLAIM" }
  | { type: "BATTLE_PASS_CLAIM_FREE"; tier: number }
  | { type: "BATTLE_PASS_CLAIM_PREMIUM"; tier: number }
  | { type: "BATTLE_PASS_BUY_PREMIUM" }
  | { type: "PET_UNLOCK"; petId: string }
  | { type: "PET_EQUIP"; petId: string }
  | { type: "PET_LEVEL_UP"; petId: string }
  | { type: "PET_FEED"; petId: string; itemId: number }
  | { type: "PET_STAR_UP"; petId: string }
  | { type: "TOURNAMENT_CLAIM_TIER"; index: number }
  | { type: "BASE_COLLECT" }
  | { type: "BASE_UPGRADE_BUILDING"; buildingId: string }
  | { type: "BASE_ASSIGN_HERO"; buildingId: string; classId: ClassId | null }
  | { type: "SOCIAL_INVITE_FRIEND"; friendId: string; gems: number };
