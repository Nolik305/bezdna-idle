import {
  CLASSES, classOpen, SKILLS, PASSIVES, PASSIVE_EXCLUDES, passiveResetCost, skillsFor, skillAllowed, procFor, procsFor, type SkillDef, type SkillProcDef, ZONES, MOBS, KILL_PHRASES, DAILIES, WEEKLIES, ACHS,
  genItem, INV_CAP, skillCost, SHOP, VIP_LEVELS, SLOT_UP_BONUS, SLOT_UP_MAX,
  ITEM_PLUS_MAX, plusMult, itemPlusSparks, itemPlusGold, fixItemName,
  SPARK_KEY, FARM_SPARK_CHANCE, FARM_SPARK_BOSS_CHANCE, FARM_SPARK_ABYSS_MULT, FARM_SPARK_DAILY_CAP,
  PORTAL_SPARK_DAILY_CAP, PORTAL_SPARK_FIRST_CLEAR, EXP_SPARK_DAILY_CAP, portalSparkChance, expSparkChance,
  SHOP_AD_REFRESH_DAILY, shopOffers, shopPeriod, shopRefreshCost, shopSeed,
  SHARPEN_COST_GOLD, sharpenChance, sharpenGoldCost, sharpenStones, SHARPEN_STONES,
  META, RUN_WAVES, RUN_BOSS_EVERY, RUN_SPAWN_GAP, FARM_SPAWN_GAP, PARTY_BOSS_SWING, RUN_POTION_CHARGES, shardReward,
  RUN_MODS, runModCost, RUN_MOD_STACK_MAX, RUN_MOD_LOADOUT_MAX, RUN_MOD_DROP_PER, RUN_MOD_LUCK_PER, metaRankRefund,
  PORTAL_BASES, PORTAL_SET_DROP_CHANCE,
  PORTAL_RETREAT_PAY, PORTAL_DEATH_PAY, PORTAL_TIER_SHARDS,
  PORTAL_BLOOD_STEP, PORTAL_BLOOD_DROP_BASE, PORTAL_BLOOD_DROP_PER_DEPTH,
  PORTAL_RECORD_GEMS, PORTAL_RECORD_BLOOD_EVERY, PORTAL_FOCUS_PAY,
  GODSTONE, DUEL_NAMES, DUEL_TOKENS_START, DUEL_TOKENS_MAX,
  SETS, SET_PIECE_NAMES, setPoolForTier, RARITY, SLOT_INFO, RARITY_SOURCE_CAP, pityLimit,
  ASCENDANCIES, ATLAS_NODES, PATH_LEVEL_CAP, pathXpNeed, ARCHETYPE_LABEL,
  JOURNAL, MAX_HERO_LEVEL, ZONE_FULL_CLEARS, ZONE_REPLAY_XP, journalModLabel,
  ACTS, UNLOCK, FEATURE_LEVELS, FEATURE_NAMES, ROMAN, UNLOCK_SCHEMA, type ActDef,
  CHAIN, CHAIN_ACT_STEPS, CHAIN_ABYSS_PASS_STEP, CHAIN_METRIC_LABELS, chainZones, chainStartStep,
  chainRewardOf,
  type ChainQuestDef, type ChainGoal,
  RAID_MAX_TIER, RAID_ZONE_CLEARS, RAID_POINTS, ACT_POINTS, ABYSS_ZONE, ABYSS_PASS_DAILY_CAP, raidMods, abyssPassChance,
  FARM_BLOOD_CHANCE, BLOOD_DAILY_CAP, FARM_SHARD_DAILY_CAP, HERO_ATLAS_CAP, POTION_CAP, VULN_T, CDR_MIN_CD,
  AUTO_CAST_MULT, autoCastMult, BOSS_FREEZE_MULT, ATLAS_SWITCH_COST, SKILL_GCD, SKILL_TAP_LOCK,
  CRAFT_GEM_DAILY_CAP, EXP_BLOOD_DAILY_CAP, PORTAL_GEM_DAILY_CAP,
  FARM_LOOP_START, FARM_LOOP_END, FARM_LOOP_END_ABYSS, PORTAL_MAX_DEPTH,
  AD_SLOTS, AD_DAILY_TOTAL,
  ZONE_MOB_LEVEL, XP_LEVEL_GAP, XP_LEVEL_CUT, XP_LEVEL_FLOOR, PATH_XP_KEEP,
  DUNGEONS, PARTY_TICKETS_DAILY, PARTY_TICKETS_MAX, PARTY_TIME, MATE_NAMES, ONLINE_BONUS,
  EXP_DAILY_FULL, EXP_DAILY_SOFT,
  LOGIN_REWARDS,
  RESOURCES, RESOURCE_ICON, ZONE_RESOURCES, CRAFT_RECIPES, EXPEDITION_RUNE_RECIPES,
  DEFENCE_SIGILS, SIGIL_BY_TARGET, SIGIL_PITY, swapCost, type DefenceSigil, type SigilSource,
  EXPEDITION_MAX_TIER, EXPEDITION_TIERS, expeditionDef, expeditionHpMult, expeditionDmgMult,
  expeditionGoldMult, expeditionXpMult, expeditionShardMult, expeditionBloodChance,
  expeditionPetXp, clampItemAffixes, sellCeiling,
  activeSeasonalEvent, type SeasonalEventDef,
  type SetDef,
  // === НОВЫЕ ИМПОРТЫ ===
  PRESTIGE_CONFIG, PRESTIGE_BONUSES, PRESTIGE_TALENTS, prestigeBaseBonusPct,
  BESTIARY_BONUSES, BESTIARY_STUDY_KILLS, BESTIARY_STUDY_GOLD,
  BATTLE_PASS_CONFIG, BATTLE_PASS_REWARDS_FREE, BATTLE_PASS_REWARDS_PREMIUM,
  BP_XP_PER_KILL, BP_XP_PER_BOSS, battlePassXpNeed,
  PETS, petPowerMult, PET_LEVEL_CAP, PET_STAR_CAP, petStarCost, INVITE_REWARD_GEMS,
  RUNES,
  BASE_BUILDINGS,
  TOURNAMENT_CONFIG, TOURNAMENT_TIERS,
  GUILD_BOSSES, GUILD_BOSS_CONFIG_UPDATED,
  OFFLINE_MIN_SEC, OFFLINE_CAP_SEC, OFFLINE_SHARE,
  CONTRACT_POOL, CONTRACT_DAILY_COUNT, CONTRACT_WEEKLY_COUNT, CONTRACT_TIER_BY_REACH,
  CONTRACT_BOARD_BONUS, CONTRACT_WEEK_BONUS, mulberry32, type ContractDef, type ContractReward,
} from "./data";
import { shuffleWith } from "./tournamentRules";
import { MMR_BASE, PLACEMENT_MATCHES } from "./rating";
import type { Action, BaseSlot, BestiaryEntry, Buff, CampaignS, ClassId, DuelFoe, DuelS, Enemy, GameState, GuildBossS, Fx, Item, PartyBotProfile, PartyS, ProcState, RunS, ShopS, SkillFx, Slot, StatKey, Stats, TournamentS } from "./types";
import { getCustomSets, getCustomItems, rollCustomItem, getCustomItemById, getCustomSetById } from "./customContent";
import { autoIlvl, getBalance, getDropPools } from "./balanceConfig";
import { GEAR_VERSION, itemDefenseKey, lootTier, normalizeLootDepth, portalItemLevel, rollEquipmentStats, swapArchetype, UNIQUE_ITEMS, uniqueDefinition, type DefKey } from "./equipment";
import { BALANCE_VERSION, MAGIC_RESIST_CAP, PENETRATION_CAP, PORTAL_ENCOUNTERS, armorReduction, damageToEnemy, enemyDamageReduction, heroDamageType } from "./combatBalance";
import { SKILL_LEVEL_CAP, SKILL_ENHANCE_CAP, SKILL_ENHANCE_STEP } from "./data";
import { duelPower, type SimFighter } from "./duelSim";

// genItem живёт в data.ts (там же rarityMult) — реэкспорт для тестов/UI.
export { genItem } from "./data";
// Смена архетипа защиты: цена и переливка живут в data/equipment, наружу — одним
// комплектом, чтобы UI не тянул три модуля ради одного блока.
export { swapArchetype } from "./equipment";
export type { DefKey } from "./equipment";
export { DEFENCE_SIGILS, SIGIL_BY_TARGET, SIGIL_PITY, SWAP_SIGIL_STEPS, swapBand, swapCost } from "./data";
export type { DefenceSigil, SigilSource, SwapCost } from "./data";

const SAVE_KEY_BASE = "bezdna-idle-save-v1";

// Область локального сейва ставит провайдер до первого чтения. В VK без
// vk_user_id локальное хранилище не трогаем вовсе: на одном WebView общий ключ
// принадлежит тому аккаунту, который зашёл первым, и именно из-за него сейвы
// «путались» — второй игрок видел чужого персонажа до прихода облака.
let saveScope: { vkUserId?: number; inVk: boolean } = { inVk: false };

export function setSaveScope(scope: { vkUserId?: number; inVk: boolean }) {
  saveScope = { vkUserId: scope.vkUserId, inVk: scope.inVk };
}

/** Ключ localStorage текущего аккаунта; null — локального сейва нет (VK без id). */
export function getSaveKey(vkUserId?: number): string | null {
  const id = vkUserId ?? saveScope.vkUserId;
  if (id) return `${SAVE_KEY_BASE}-${id}`;
  return saveScope.inVk ? null : SAVE_KEY_BASE;
}
export const AUTO_SELL_RATE = 0.5;
export function itemSellValue(item: Partial<Item>): number {
  const rarity = Number.isInteger(item.rarity) && Number(item.rarity) >= 0 && Number(item.rarity) <= 5 ? Number(item.rarity) : 0;
  const ilvl = Number.isFinite(Number(item.ilvl)) && Number(item.ilvl) > 0 ? Number(item.ilvl) : 0;
  // Поле `sell` лежит в сейве, то есть пишет его игрок: без сверки с формулой
  // предмет с `sell: 1e12` превращал «продать» в печать золота.
  const ceiling = sellCeiling(rarity, ilvl);
  const sell = Number(item.sell);
  if (Number.isFinite(sell) && sell > 0) return Math.max(1, Math.min(Math.round(sell), ceiling));
  return Math.max(1, Math.round(Math.pow(rarity + 1, 2.1) * 9 + ilvl * 1.4));
}

/* Распуск шмота в осколки: дубли перестают быть пустым слотом рюкзака. Ставка
   ниже продажи за золото и ограничена суточным потолком, чтобы рюкзак не стал
   станком печатать мета-валюту быстрее Экспедиции. */
export const DISMANTLE_DAILY_CAP = 300;
export function dismantleShards(item: Partial<Item>): number {
  const rarity = Number.isInteger(item.rarity) && Number(item.rarity) >= 0 && Number(item.rarity) <= 5 ? Number(item.rarity) : 0;
  const ilvl = Number.isFinite(Number(item.ilvl)) && Number(item.ilvl) > 0 ? Number(item.ilvl) : 0;
  return Math.max(2, Math.round(RARITY[rarity].mult * (4 + ilvl / 6)));
}
export const SLOTS: Slot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring1", "ring2"];
// Множитель намеренно почти не трогает старт: на 1-м уровне цена вдвое ниже
// дневного дохода, поэтому первые уровни берутся за минуты.
// Кривая опыта под месяц активной игры: суммарно 1→60 стоит 30М опыта. Замеры
// симулятора по этой кривой: 14.8М (было) — потолок на 8-е сутки, 3.4М (ещё
// раньше) — на первые же сутки, потому что автобой делает ~38 000 убийств в
// сутки и доход опыта почти не зависит от прогресса. 30М — 60-й уровень к 12-м
// суткам, то есть к концу кампании (зоны открываются по одной в сутки).
export const xpNeed = (level: number) => Math.floor(240 * Math.pow(level, 1.55) * (1 + Math.pow(level / 16, 2)));

/** Пул сетов, включающий кастомные сеты из админки (по тиру). */
function allSetPool(tier: number): SetDef[] {
  return [...setPoolForTier(tier), ...getCustomSets().filter(x => x.tier <= tier)];
}

export const todayStr = () => new Date().toISOString().slice(0, 10);
const yesterdayStr = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);

/** ISO-неделя вида "2026-W7" для еженедельников */
export function weekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${week}`;
}

/** Время до автовоскрешения: 3 сек базово, VIP ускоряет */
export const respawnTime = (vip: number) =>
  vip > 0 && VIP_LEVELS[vip - 1] ? VIP_LEVELS[vip - 1].respawn : 3;

/** После смерти фарм возвращается назад, чтобы герой не застревал на стене. */
export const DEATH_WAVE_ROLLBACK = 10;

/**
 * Потолок отлёжки: сколько секунд может длиться автовоскрешение подряд.
 * Смерть на ферме была бесплатной — подъём на полное здоровье через 3 секунды
 * отменял всю цену глубины (замер 5 сидами, sim10: сид 23 стоит на 11-й волне с
 * пустым поясом, 11 974 смертей за месяц и 951 057 убийств — ровно как у здоровых
 * сидов 7/11/41 со 1-2 смертями). Отлёжка растёт, пока волна не пройдена: цена
 * кольца приходит временем, а не несуществующим расходом зелий. 30 с на цикле из
 * трёх волн = ~80% суток в простое, но фарм не останавливается совсем.
 */
export const RESPAWN_PENALTY_CAP = 30;

export const emptyWeekly = () => ({
  week: weekKey(), kills: 0, bosses: 0, gold: 0, casts: 0, resources: 0, claimed: [] as string[],
  items: 0, duels: 0, forge: 0, craft: 0, party: 0, portal: 0, expRuns: 0, contracts: [] as string[],
});

/* =============== ДОСКА КОНТРАКТОВ ===============
 * Набор на день вытянут из пула по дате и сиду сейва и записан в состояние:
 * доска не должна меняться посреди дня, даже когда позже приедут launch-параметры
 * VK или откроется новый акт. Math.random здесь был бы ошибкой — игрок видел бы
 * завтрашний контракт ещё вчера и не мог бы спланировать вечер.
 */

/** FNV-1a: тот же день у всех игроков, но сид сейва разводит наборы. */
function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const contractSeedOf = (s: GameState): number => {
  const seed = s.contractSeed ?? 0;
  return Number.isFinite(seed) && seed > 0 ? Math.floor(seed) : 0;
};

/** Ярус растёт вместе с актом: до четвёртого акта Портал закрыт, и контракт на
 *  глубину был бы не сложностью, а обещанием, которое нельзя выполнить. */
function contractTierCap(s: GameState): 1 | 2 | 3 {
  const reach = campaignReach(s);
  let cap: 1 | 2 | 3 = 1;
  for (const [min, tier] of CONTRACT_TIER_BY_REACH) if (reach >= min) cap = tier;
  return cap;
}

export function drawContracts(s: GameState, period: "daily" | "weekly", dateKey: string): string[] {
  const count = period === "daily" ? CONTRACT_DAILY_COUNT : CONTRACT_WEEKLY_COUNT;
  const cap = contractTierCap(s);
  const pool = CONTRACT_POOL.filter(c =>
    c.period === period && c.tier <= cap && (!c.need || featureUnlocked(s, c.need)));
  if (!pool.length) return [];
  const seed = seedFrom(`${dateKey}:${period}:${contractSeedOf(s)}`);
  return shuffleWith(pool, mulberry32(seed >>> 0)).slice(0, Math.min(count, pool.length)).map(c => c.id);
}

/** Контракты доски: из состояния, а если сейв старый — вытянуть и вернуть. */
export function boardOf(s: GameState, period: "daily" | "weekly"): ContractDef[] {
  const stored = period === "daily" ? s.daily.contracts : s.weekly?.contracts;
  const ids = stored?.length ? stored : drawContracts(s, period, period === "daily" ? todayStr() : weekKey());
  return ids.map(id => CONTRACT_POOL.find(c => c.id === id)).filter((c): c is ContractDef => !!c);
}

export function grantContractReward(st: GameState, reward: ContractReward): void {
  if (reward.gold) st.hero.gold += reward.gold;
  if (reward.gems) st.hero.gems += reward.gems;
  if (reward.tokens) st.duel.tokens = Math.min(DUEL_TOKENS_MAX, st.duel.tokens + reward.tokens);
  if (reward.shards) st.shards = (st.shards || 0) + reward.shards;
  if (reward.blood) st.blood = (st.blood || 0) + reward.blood;
  if (reward.potions) st.hero.potions = Math.min(POTION_CAP, st.hero.potions + reward.potions);
}

/** Счётчик дня и недели одним движением: дневная и недельная доска читают обе. */
export function tally(st: GameState, key: "items" | "duels" | "forge" | "craft" | "party" | "portal", by = 1): void {
  st.daily[key] = (st.daily[key] ?? 0) + by;
  st.weekly[key] = (st.weekly[key] ?? 0) + by;
}

/** «+60 оск., 10 крист.» — тост и UI нарисуют награду одним языком. */
export function rewardText(r: ContractReward): string {
  const parts: string[] = [];
  if (r.gold) parts.push(`${fmt(r.gold)} зол.`);
  if (r.gems) parts.push(`${r.gems} крист.`);
  if (r.tokens) parts.push(`${r.tokens} жет.`);
  if (r.shards) parts.push(`${r.shards} оск.`);
  if (r.blood) parts.push(`${r.blood} крови`);
  if (r.potions) parts.push(`${r.potions} зелья`);
  return parts.join(", ") || "награда";
}

export function fmt(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + "Б";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "М";
  if (n >= 1e4) return (n / 1e3).toFixed(1) + "к";
  return String(Math.floor(n));
}
export const fmtTime = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} ч ${m} мин` : `${m} мин`;
};

/**
 * Насыщение вероятностных статов. Жёсткий clamp (было `min(85, crit)`) ломает
 * планирование: игрок вкачивает очки в ветку, а она упирается в потолок и
 * перестаёт что-либо давать на середине пути. Здесь до `soft` стата растёт
 * линейно, выше — каждое удвоение вложений добавляет половину оставшегося
 * до `hard` шага. Потолок недостижим, но каждый вложенный процент ощутим.
 */
function saturate(v: number, soft: number, hard: number, half: number): number {
  if (!(v > soft)) return Math.max(0, v);
  return soft + (hard - soft) * (1 - Math.pow(0.5, (v - soft) / half));
}

/** Мягкая зона / потолок / «полураспад» в очках сверх мягкой зоны. */
export const SATURATION = {
  crit: { soft: 45, hard: 95, half: 40 },
  critDmg: { soft: 320, hard: 900, half: 220 },
  // gear v4: уклонение и блок сведены к одной силе формы, а не размера числа.
  // Уклонение отменяет удар целиком, поэтому дешёвое в начале и жёстко упирается
  // в потолок; блок режет вдвое (½ пункта снижения за пункт стата) и растёт
  // далеко за мягкую зону. Пределы подобраны так, чтобы стек обоих не давал
  // неуязвимость: 45% уклонения + 45% блока = 1 − 0.55·0.55 ≈ 70% — потолок брони.
  dodge: { soft: 6, hard: 45, half: 24 },
  block: { soft: 10, hard: 90, half: 26 },
  lifesteal: { soft: 5, hard: 22, half: 8 },
  cooldown: { soft: 30, hard: 70, half: 28 },
  // Скорость атаки — единственная шкала, которая множит урон напрямую и при этом
  // оставалась без потолка: за месяц набиралось +335% (замер: 6.09 атак/с против
  // базы 1.4). Дальше растить её некуда, а весь урон держится на ней.
  as: { soft: 70, hard: 160, half: 60 },
  // Реген — «% своего здоровья в секунду», а цена боя в ферме считается как
  // «% своего здоровья за бой» (spawnEnemy: pull). Две шкалы одного размера,
  // поэтому без потолка реген просто отменяет цену: 13%/с лечат бой за 3 секунды
  // быстрее, чем он платит (замер: 1 смерть и 16 зелий за 30 суток).
  regen: { soft: 0.8, hard: 2.0, half: 1.0 },
};

/**
 * Броня снижает урон тем слабее, чем сильнее враг — как в PoE. Постоянная 110 на
 * всю игру превращала собранный сет в неуязвимость: 1 100 брони на глубине давали
 * -91% урона, а пояс цены боя (spawnEnemy считает её ДО брони) становился
 * невидимым — за месяц 0 смертей и 14 выпитых зелий (замер симулятора).
 */
export function mitigationAt(armor: number, mobLvl: number): number {
  return armorReduction(Math.max(0, armor || 0), mobLvl || 1);
}

/**
 * Снижение урона конкретной твари: `pierce` — доля брони, которую она игнорирует.
 * Без пробития пояс цены боя рассыпается вместе с бронёй. Пояс считается ДО брони
 * (spawnEnemy, spawnRunEnemy), поэтому при митигации 0.77 он превращается в
 * пятую часть заявленного — замер 5 сидами после потолка регена: 0 [0..1] смертей
 * за месяц и пояс зелий 40/40 на каждом сиде, то есть снабжение переставало быть
 * бюджетом, а глубина — проверкой. Пробитие растёт с глубиной, поэтому броня и
 * дальше покупает фарм, но не отменяет его целиком.
 */
export function mitigationVs(armor: number, mobLvl: number, pierce = 0): number {
  const p = Math.max(0, Math.min(0.9, Number.isFinite(pierce) ? pierce : 0));
  return Math.max(0, mitigationAt(armor, mobLvl) - p);
}

/**
 * Снижение урона всей экипировкой против твари уровня `lvl`: та же свёртка, что
 * в входящем уроне фермы — броня/резист × уклон × блок (уклон и блок уже
 * насыщены в getStats). Физика и магия взяты как в зоне дальше двойки.
 */
export function mitigationProfile(s: GameState, lvl: number): number {
  const g = getStats(s);
  const enemy = { lvl, pierce: 0 };
  const physical = 1 - enemyDamageReduction(g, { ...enemy, damageType: "physical" } as never);
  const magical = 1 - enemyDamageReduction(g, { ...enemy, damageType: "magic" } as never);
  return 1 - ((physical * 2 + magical) / 3) * (1 - g.dodge / 100) * (1 - g.block / 200);
}

/**
 * Предпросмотр переливки архетипа: снижение урона сетом «как есть» и с вещью,
 * положенной в свой слот уже с новым архетипом. Считаем именно сет, а не вклад
 * одной вещи: изолированно числа врут — броня в гордом одиночестве дотягивает до
 * капа 70%, а уклон и блок упираются в насыщение, поэтому смена выглядела бы как
 * −19 п.п., хотя на полном сете это единицы (замер tools/swappreview.ts: 3.5 п.п. в среднем).
 */
export function swapPreview(s: GameState, it: Item, to: DefKey, lvl: number): { before: number; after: number } {
  const withPiece = (piece: Item) => mitigationProfile({ ...s, equip: { ...s.equip, [it.base]: piece } }, lvl);
  return { before: withPiece(it), after: withPiece(swapArchetype(it, to)) };
}

/**
 * Печать архетипа с убитого босса своего контента. Ролл один на источник,
 * удача — только в выпадении: после SIGIL_PITY сухих боссов печать гарантирована,
 * так что фарм конечен и не превращается в лотерею без дна.
 */
function sigilDrop(st: GameState, source: SigilSource, luck: number): void {
  const sig = DEFENCE_SIGILS.find(d => d.source === source);
  if (!sig) return;
  const dry = st.sigilDry?.[source] ?? 0;
  const chance = dry >= SIGIL_PITY ? 1 : sig.chance * (1 + (Number.isFinite(luck) ? Math.max(0, luck) : 0) / 100);
  if (Math.random() >= chance) {
    st.sigilDry = { ...st.sigilDry, [source]: dry + 1 };
    return;
  }
  st.sigilDry = { ...st.sigilDry, [source]: 0 };
  // Копия, а не правка на месте: ресурсы в черновике тика иногда тот же объект,
  // что и в прошлом состоянии.
  st.resources = { ...st.resources, [sig.key]: (st.resources[sig.key] || 0) + 1 };
  toast(st, `${sig.icon} ${sig.name}! Откуда: ${sig.sourceName}`, "loot");
}

/* =============== derived stats =============== */
/**
 * Заточка слота — это «качество» предмета: множится только то, чем предмет бьёт
 * и держит удар (урон, HP, броня). Шанс крита и крит. урон не множатся никогда:
 * на оружии крит — это база, от которой потом растут проценты, и сквозной
 * множитель превращал «пушку с критом 10» в пушку с критом 45 (замер: база 45
 * при +259% на пятые сутки — шкала намертво прибита к потолку 95).
 */
export function sharpenMult(key: StatKey, slotLevel: number): number {
  const isBase = key === "dmg" || key === "hp" || key === "armor"
    || key === "dodge" || key === "block" || key === "defFlat";
  return isBase ? 1 + (SLOT_UP_BONUS / 100) * slotLevel : 1;
}

/**
 * Ранг пассивки из сейва обязан уважать PASSIVES[].max: иначе `passives:
 * {power: 1000}` даёт +2000% урона одним правленным числом (замер 06.12: дпс 60
 * → 9 166). Клампов вложениЯ в редьюсере недостаточно — сейв минует его целиком.
 */
const PASSIVE_RANK_MAX: Record<string, number> = Object.fromEntries(PASSIVES.map(p => [p.id, p.max]));

/**
 * Что даёт Камень Бога на уровне L. Шкала бесконечная, но с притуплением: без
 * `dim` один слот перевешивает заточку, сеты, руны и питомцев. Источник правды
 * один — отсюда считают и getStats, и панель героя, иначе UI расходится с тем,
 * что реально получает бой.
 */
export function godstoneBonus(level: number) {
  const L = Math.max(0, Math.floor(Number(level) || 0));
  const dim = 1 / (1 + 0.15 * (L - 1)); // +15% затухания за уровень
  return {
    dmgPct: 6 * L * dim, hpPct: 6 * L * dim, goldPct: 4 * L * dim, xpPct: 4 * L * dim,
    crit: 3 * L * dim, asPct: 1.5 * L * dim, luck: 2 * L * dim, armor: 3 * L * dim,
    critDmg: 8 * L * dim, regen: 0.3 * L * dim, offlinePct: 2 * L * dim,
  };
}

export function getStats(s: GameState): Stats {
  const c = CLASSES[s.hero.classId].base;
  let flatDmg = 0, dmgPct = 0, flatHp = 0, hpPct = 0,
    // Крит устроен по слоям: базовый шанс задаёт оружие (и класс), всё остальное
    // — проценты к этой базе. Раньше все 13 источников сыпали процентные пункты
    // в одну корзину, и ветка атласа превращала 10% в 85% за вечер.
    critBase = c.crit, critInc = 0, critMore = 0,
    critDmgBase = 150, critDmgInc = 0,
    asPct = 0, goldPct = 0, xpPct = 0, luck = 0, armor = 0, regen = 0, offlinePct = 0,
    lifesteal = 0, dodge = 0, block = 0, cooldownPct = 0, extraSkillDamagePct = 0, vulnBonus = 0,
    resist = 0, armorPen = 0, magicPen = 0;
  const uniques = new Set(SLOTS.map(slot => s.equip[slot] && uniqueDefinition(s.equip[slot]!)?.id).filter(Boolean));

  for (const slot of SLOTS) {
    const it = s.equip[slot];
    if (!it || it.isTool) continue;
    // заточка слота: бонус живёт в слоте, а не в предмете
    const slotLv = s.slotLevel[slot] || 0;
    // точка предмета множит его собственные статы и не трогает заточку слота
    const plus = it.plus ?? 0;
    // gear v3, как в PoE 2: вклад броневой вещи = (база архетипа + плоская
    // защита) × (1 + % защиты). Проценты живут на этом предмете и в чужую
    // корзину не попадают.
    const defKey = itemDefenseKey(it);
    for (const [k, v] of Object.entries(it.stats)) {
      if (defKey && (k === defKey || k === "defFlat" || k === "defPct")) continue;
      const val = (v ?? 0) * sharpenMult(k as StatKey, slotLv) * plusMult(k as StatKey, plus);
      switch (k) {
        case "dmg": flatDmg += val; break;
        case "dmgPct": dmgPct += val; break;
        case "hp": flatHp += val; break;
        case "armor": armor += val; break;
        case "hpPct": hpPct += val; break;
        case "resist": resist += val; break;
        case "armorPen": armorPen += val; break;
        case "magicPen": magicPen += val; break;
        // Только оружие и перчатки задают базовый крит и базовый крит-урон;
        // на остальных слотах эта же аффикса читается как «% увеличено».
        case "crit": if (slot === "weapon") critBase += val; else critInc += val; break;
        case "critDmg": if (slot === "weapon" || slot === "gloves") critDmgBase += val; else critDmgInc += val; break;
        case "as": asPct += val; break;
        case "goldPct": goldPct += val; break;
        case "xpPct": xpPct += val; break;
        case "luck": luck += val; break;
        case "regen": regen += val; break;
      }
    }
    if (defKey) {
      const m = sharpenMult(defKey, slotLv) * plusMult(defKey, plus);
      const baseV = (it.stats[defKey] ?? 0) * m;
      const flatV = (it.stats.defFlat ?? 0) * m;
      const pctV = (it.stats.defPct ?? 0) * plusMult("defPct", plus);
      const total = (baseV + flatV) * (1 + pctV / 100);
      if (defKey === "armor") armor += total;
      else if (defKey === "dodge") dodge += total;
      else block += total;
    }
  }
  const P = (id: string) => Math.min(Number(s.passives[id]) || 0, PASSIVE_RANK_MAX[id] ?? 0);
  // Ветки восхождения: ранги лежат в сейве и на другом пути не работают (но
  // ждут возвращения, поэтому смена пути не требует респека очков).
  const PP = (id: string, path: string) => (s.path === path ? P(id) : 0);
  // Пассивки: значения согласованы с desc в PASSIVES (data.ts). Держим потолок:
  // золото/опыт ≤3% за ранг, скорость атаки ≤2.5%, иначе экспонента урона/фарма
  // ломает весь остальной баланс (боссы, забеги, крафт).
  dmgPct += 2 * P("power") + 2 * P("arcane_power");
  // Пассивки дают «% увеличено» к базовому криту, а не процентные пункты:
  // прежние 12% и 10% за ранг (220% с двух веток) сами по себе выносили шкалу
  // за мягкую зону, и ветка упиралась в потолок 95 задолго до атласа.
  critInc += 3 * P("focus") + 2.5 * P("marksmanship");
  hpPct += 2 * P("vitality") + 2 * P("arcane_barrier");
  armor += 1.5 * P("skin");
  goldPct += 2 * P("greed") + 2 * P("hunter");
  xpPct += 2 * P("wisdom") + 2 * P("mana_surge");
  luck += 1.5 * P("fortune"); offlinePct += 2 * P("treasury");
  asPct += 2 * P("rapid_fire");
  armorPen += 1.2 * P("venomcraft");
  cooldownPct += 1.2 * P("spell_focus");
  // Ветки путей мага. Каждая — про свой рычаг, чтобы «Пиромант» и «Ледяной
  // архимаг» не были двумя названиями одного и того же набора цифр.
  dmgPct += 4 * PP("pyro_kindle", "pyro");
  extraSkillDamagePct += 3 * PP("pyro_wildfire", "pyro");
  magicPen += 1.2 * PP("pyro_burnthrough", "pyro");
  critDmgInc += 14 * PP("cryo_edge", "cryo");
  asPct += 1.5 * PP("cryo_rhythm", "cryo");
  cooldownPct += 0.9 * PP("cryo_frostbite", "cryo");
  // Ветки лучницы: «Стальной» крутит частоту (рука + навык), «Кровавый» — силу
  // единичного попадания и выживание. Перезарядку отдаём стальному, крит-урон — кровавому.
  extraSkillDamagePct += 3.5 * PP("steel_tension", "steel");
  asPct += 1.8 * PP("steel_rhythm", "steel");
  critInc += 2.5 * PP("steel_sight", "steel");
  lifesteal += 0.4 * PP("venom_thirst", "venom");
  armorPen += 1.8 * PP("venom_torn", "venom");
  critDmgInc += 12 * PP("venom_ferocity", "venom");
  // Узлы ветки, натянутые прямо на проки: шанс, сила и глубина игнора осколков.
  // Они не крутят руку и не трогат навыковые пулы — читаются только в procOnHit,
  // procTick и procDps, поэтому «Дикое пламя» усиливает горение, а не весь ДПС.
  const procChancePct = 4 * PP("pyro_kindle", "pyro");
  const procPowerPct = 8 * PP("pyro_wildfire", "pyro");
  const shardsPct = 6 * PP("cryo_shatter", "cryo");

  // VIP-привилегии (кумулятивные)
  if (s.vip > 0) {
    const vip = VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1];
    goldPct += vip.goldPct; xpPct += vip.xpPct; luck += vip.luck;
    dmgPct += vip.dmgPct; hpPct += vip.hpPct; offlinePct += vip.offlinePct;
  }

  if (s.godstone != null && s.godstone > 0) {
    const g = godstoneBonus(s.godstone);
    dmgPct += g.dmgPct; hpPct += g.hpPct; goldPct += g.goldPct; xpPct += g.xpPct;
    critInc += g.crit; asPct += g.asPct; luck += g.luck; armor += g.armor;
    critDmgInc += g.critDmg; regen += g.regen; offlinePct += g.offlinePct;
  }

  // Сеты Атласа: бонусы за количество надетых вещей одного сета
  const worn = equippedSetCounts(s);
  for (const def of SETS) {
    const count = worn[def.id] || 0;
    if (count < 2) continue;
    for (const b of def.bonuses) {
      if (count < b.need) continue;
      for (const [k, v] of Object.entries(b.mods)) {
        const val = v ?? 0;
        switch (k) {
          case "dmgPct": dmgPct += val; break;
          case "hpPct": hpPct += val; break;
          case "crit": critInc += val; break;
          case "critDmg": critDmgInc += val; break;
          case "as": asPct += val; break;
          case "goldPct": goldPct += val; break;
          case "xpPct": xpPct += val; break;
          case "luck": luck += val; break;
          case "armor": armor += val; break;
          case "regen": regen += val; break;
        }
      }
    }
  }

  // Восхождение: бонус архетипа (как бывший путь)
  if (s.path) {
    const adef = ASCENDANCIES.find(p => p.id === s.path);
    if (adef) {
      lifesteal += adef.lifesteal ?? 0;
      dodge += adef.dodge ?? 0;
      vulnBonus += adef.vulnBonus ?? 0;
      cooldownPct += adef.cooldownPct ?? 0;
      extraSkillDamagePct += adef.extraSkillDamagePct ?? 0;
      for (const [k, v] of Object.entries(adef.mods)) {
        const val = (v ?? 0);
        switch (k) {
          case "dmgPct": dmgPct += val; break;
          case "hpPct": hpPct += val; break;
          case "crit": critMore += val; break;
          case "critDmg": critDmgInc += val; break;
          case "as": asPct += val; break;
          case "goldPct": goldPct += val; break;
          case "xpPct": xpPct += val; break;
          case "luck": luck += val; break;
          case "armorPen": armorPen += val; break;
          case "armor": armor += val; break;
          case "regen": regen += val; break;
        }
      }
    }
  }
  // Узлы Атласа: бонус за ранги (каждый узел — свой вклад в статы)
  for (const node of ATLAS_NODES) {
    const rank = s.atlas?.[node.id] || 0;
    if (!rank) continue;
    for (const [k, v] of Object.entries(node.mods)) {
      const val = (v ?? 0) * rank;
      switch (k) {
        case "dmgPct": dmgPct += val; break;
        case "hpPct": hpPct += val; break;
        case "crit": critInc += val; break;
        case "critDmg": critDmgInc += val; break;
        case "as": asPct += val; break;
        case "goldPct": goldPct += val; break;
        case "xpPct": xpPct += val; break;
        case "luck": luck += val; break;
        case "armor": armor += val; break;
        case "regen": regen += val; break;
      }
    }
  }
  // Прежние постоянные бонусы Алтаря сняты: осколки теперь уходят в модификаторы
  // забега (RUN_MODS), они сгорают при входе и работают только там.

  // Бонусы престижа
  for (const [statId, rank] of Object.entries(s.prestige?.bonuses || {})) {
    if (!rank) continue;
    const bonusDef = PRESTIGE_BONUSES.find(b => b.id === statId);
    if (!bonusDef) continue;
    switch (statId) {
      case "dmgPct": dmgPct += bonusDef.valuePerLevel * rank; break;
      case "hpPct": hpPct += bonusDef.valuePerLevel * rank; break;
      case "goldPct": goldPct += bonusDef.valuePerLevel * rank; break;
      case "xpPct": xpPct += bonusDef.valuePerLevel * rank; break;
      case "crit": critInc += bonusDef.valuePerLevel * rank; break;
      case "critDmg": critDmgInc += bonusDef.valuePerLevel * rank; break;
    }
  }
  // Таланты престижа: «Удача избранного» и «Охотник на боссов» реально работают.
  const prestigeTalents = s.prestige?.talents || {};
  if (prestigeTalents.luck_prestige) luck += prestigeTalents.luck_prestige * 1;
  // Базовая вечная награда за сброс: +baseBonusPct% к урону и HP за каждый престиж.
  const prestigeBasePct = prestigeBaseBonusPct(s.prestige?.count || 0);
  if (prestigeBasePct > 0) { dmgPct += prestigeBasePct; hpPct += prestigeBasePct; }
  // Бонус по боссам применяется в точках урона по боссу (killEnemy/boss, runKill, дуэли не трогаем).

  // Бонусы бестиария
  for (const [statKey, value] of Object.entries(s.bestiary?.collectionBonus || {})) {
    if (!value) continue;
    switch (statKey) {
      case "dmgPct": dmgPct += value; break;
      case "hpPct": hpPct += value; break;
      case "goldPct": goldPct += value; break;
      case "xpPct": xpPct += value; break;
      case "crit": critInc += value; break;
      case "armor": armor += value; break;
    }
  }

  // Бонусы питомцев: база + уровень ×2.5% (кап ×1.5 на 20) + звёзды ×25% (макс ⭐5).
  // Было +4-10%/уровень без капа: дракон на 30 уровне давал +6%×2.2 — жирнее сета.
  if (s.pet?.unlocked && s.pet?.equipped) {
    const petDef = PETS.find(p => p.id === s.pet.equipped);
    if (petDef) {
      const petData = s.pet.pets?.[s.pet.equipped];
      const levelMult = petPowerMult(petData?.level || 1, petData?.stars || 0);
      for (const [statKey, baseValue] of Object.entries(petDef.passiveBonus || {})) {
        const value = (baseValue || 0) * levelMult;
        switch (statKey) {
          case "dmgPct": dmgPct += value; break;
          case "hpPct": hpPct += value; break;
          case "goldPct": goldPct += value; break;
          case "xpPct": xpPct += value; break;
          case "crit": critInc += value; break;
          case "critDmg": critDmgInc += value; break;
          case "armor": armor += value; break;
          case "regen": regen += value; break;
        }
      }
      if (petDef.lifesteal) lifesteal += petDef.lifesteal * levelMult;
      if (petDef.dodge) dodge += petDef.dodge * levelMult;
    }
  }

  // === РУНЫ ===
  // В шмотку руны не вставляются (09.12): руна теперь только ключ этапа
  // Экспедиции, поэтому в билде она ничего не даёт.

  // Летопись: единственные моды, которые не зависят от удачи с лутом и
  // переживают сброс. Все проценты здесь — «увеличено», то есть ложатся в
  // аддитивный пул поверх базы оружия и класса.
  for (const jid of s.journal?.claimed || []) {
    const jdef = JOURNAL.find(x => x.id === jid);
    if (!jdef?.mods) continue;
    for (const [k, v] of Object.entries(jdef.mods)) {
      const val = v ?? 0;
      switch (k) {
        case "dmgPct": dmgPct += val; break;
        case "hpPct": hpPct += val; break;
        case "crit": critInc += val; break;
        case "critDmg": critDmgInc += val; break;
        case "as": asPct += val; break;
        case "goldPct": goldPct += val; break;
        case "xpPct": xpPct += val; break;
        case "luck": luck += val; break;
        case "armor": armor += val; break;
        case "regen": regen += val; break;
      }
    }
  }

  let dmgBuff = 1, luckBuff = 0;
  for (const b of s.buffs) { if (b.dmgMult) dmgBuff *= b.dmgMult; if (b.luckAdd) luckBuff += b.luckAdd; }
  // бусты из магазина: свитки золота/опыта (+100% на 5 мин)
  for (const b of s.buffs) {
    if (b.goldMult) goldPct += (b.goldMult - 1) * 100;
    if (b.xpMult) xpPct += (b.xpMult - 1) * 100;
  }

  if (uniques.has("iron_covenant")) {
    const converted = armor * 0.35;
    armor -= converted;
    armorPen += Math.min(20, converted / 15);
    magicPen += Math.min(20, converted / 15);
  }
  if (uniques.has("venom_oath")) dmgPct += 25;
  const lvlMult = 1 + (s.hero.level - 1) * 0.13;
  const dmg = (c.dmg * lvlMult + flatDmg) * (1 + dmgPct / 100) * dmgBuff;
  const asShown = saturate(asPct, SATURATION.as.soft, SATURATION.as.hard, SATURATION.as.half);
  const as = c.as * (1 + asShown / 100) * (uniques.has("ember_clock") ? 0.85 : 1);
  const maxHp = Math.round((c.hp + s.hero.level * 22 + flatHp) * (1 + hpPct / 100));
  // Число для интерфейса: насколько броня реально режет урон прямо сейчас, а не
  // «вообще». Ровное armor/(armor+110) врали бы на глубине, где та же броня даёт
  // вдвое меньше (см. mitigationAt), и врали бы вдвое больше на верхнем кольце,
  // где тварь половину брони игнорирует (mitigationVs).
  const mit = mitigationVs(armor, s.battle ? mobLevel(s.battle.zone, s.battle.wave, raidTier(s)) : 1,
    s.battle?.enemy?.pierce ?? 0);
  // Крит считается как в PoE: база оружия и класса, поверх — аддитивный пул
  // «% увеличено», и только редкие источники умножают его «% больше».
  const crit = uniques.has("venom_oath") ? 0 : saturate(critBase * (1 + critInc / 100) * (1 + critMore / 100),
    SATURATION.crit.soft, SATURATION.crit.hard, SATURATION.crit.half);
  // Половина крита сама по себе даёт 3–10 пунктов, и на билде без крита обмен
  // превращался в чистый минус: 20% скорости стоят около 12% общего урона, а КД
  // выходил 2.9 (замер mage, тир V: 498 → 474 дпс). Отсюда флэт в 15 пунктов и
  // штраф 15% вместо 20%: навыкоцентричный билд в плюсе, ауто-билд при своих.
  if (uniques.has("ember_clock")) cooldownPct += Math.min(25, 15 + crit / 2);
  const critDmg = saturate(critDmgBase * (1 + critDmgInc / 100),
    SATURATION.critDmg.soft, SATURATION.critDmg.hard, SATURATION.critDmg.half);
  const dps = dmg * as * (1 + (crit / 100) * (critDmg / 100 - 1));
  // Офлайн — доля реального притока фермы, а не функция от DPS: шмот растит
  // DPS быстрее, чем кран золота, и час отсутствия обгонял час игры (замер:
  // 2414 дпс = 867к золота за час против ~130к у той же стойки в бою).
  const offline = farmRates(s.battle?.zone ?? 0, s.battle?.wave ?? 1, raidTier(s)).gold
    * OFFLINE_SHARE * (1 + goldPct / 100) * (1 + offlinePct / 100);

  const result: Stats = {
    dmg, dps, as, crit, critDmg, maxHp, armor, mit, goldPct, xpPct, dmgPct,
    resist: Math.min(MAGIC_RESIST_CAP, Math.max(0, resist)),
    armorPen: Math.min(PENETRATION_CAP, Math.max(0, armorPen)),
    magicPen: Math.min(PENETRATION_CAP, Math.max(0, magicPen)),
    luck: luck + luckBuff, regen: saturate(regen, SATURATION.regen.soft, SATURATION.regen.hard, SATURATION.regen.half), offline,
    lifesteal: saturate(lifesteal, SATURATION.lifesteal.soft, SATURATION.lifesteal.hard, SATURATION.lifesteal.half),
    dodge: saturate(dodge, SATURATION.dodge.soft, SATURATION.dodge.hard, SATURATION.dodge.half),
    block: saturate(block, SATURATION.block.soft, SATURATION.block.hard, SATURATION.block.half),
    vulnBonus,
    cooldownPct: saturate(cooldownPct, SATURATION.cooldown.soft, SATURATION.cooldown.hard, SATURATION.cooldown.half),
    extraSkillDamagePct,
    procChancePct,
    procPowerPct,
    shardsPct,
    pools: { critBase, critInc, critMore, asPct, asShown, regenRaw: regen },
  };
  result.offline *= offlineEfficiency(s, result);
  return result;
}

export function skillEnhancementMult(s: GameState, id: string): number {
  const rank = s.skillEnhancements?.[id];
  return 1 + Math.min(SKILL_ENHANCE_CAP, Math.max(0, Math.floor(Number.isFinite(rank) ? rank! : 0))) * SKILL_ENHANCE_STEP;
}

function skillDamageMult(s: GameState, stats: Stats, id: string): number {
  return (1 + stats.extraSkillDamagePct / 100) * skillEnhancementMult(s, id);
}

/**
 * Насколько «уязвимость» из твоего набора поднимает урон в среднем по времени.
 * Считается по самому сильному источнику (дебафф один), с учётом простоя: скилл
 * на КД 14 держит цель уязвимой VULN_T/14 времени, а не всегда.
 */
export function vulnFactor(s: GameState, stats: Stats): number {
  let best = 0;
  for (const def of skillsFor(s.hero.classId, s.path, s.hero.level)) {
    if (s.hero.level < def.unlockLevel || !def.vuln) continue;
    const level = s.skills[def.id] || 1;
    const cooldown = def.cd * (1 - stats.cooldownPct / 100);
    best = Math.max(best, (def.vuln(level) + stats.vulnBonus) * Math.min(1, VULN_T / cooldown));
  }
  return 1 + best / 100;
}

export function getSkillDps(s: GameState, stats = getStats(s), enemy: Partial<Enemy> = {}): number {
  let direct = 0;
  // Среднее авто-каста = AUTO_CAST_MULT даже с критом: база в tick делится на
  // матожидание крита, поэтому здесь множитель остаётся голым.
  for (const def of skillsFor(s.hero.classId, s.path, s.hero.level)) {
    if (s.hero.level < def.unlockLevel) continue;
    const level = s.skills[def.id] || 1;
    const cooldown = def.cd * (1 - stats.cooldownPct / 100);
    direct += stats.dmg * def.mult(level) * def.hits(level) * AUTO_CAST_MULT * skillDamageMult(s, stats, def.id) / cooldown;
  }
  // Проки бьют без перезарядки, поэтому идут отдельной строкой: их ожидание
  // считается от скорости атаки, а не от КД навыка.
  direct += procDps(s, stats);
  return damageToEnemy(direct * vulnFactor(s, stats), stats, enemy, heroDamageType(s.hero.classId));
}

export function combatDps(s: GameState, stats = getStats(s), enemy: Partial<Enemy> = {}): number {
  return damageToEnemy(stats.dps * vulnFactor(s, stats), stats, enemy, heroDamageType(s.hero.classId))
    + getSkillDps(s, stats, enemy);
}

/* =============== сила предмета и сравнение с надетым =============== */
// Веса «вклада» каждого стата в общую силу шмотки (грубо отражают влияние на бой,
// как в getStats). Используется для сравнения «лучше/хуже» между предметами.
const ITEM_STAT_WEIGHT: Partial<Record<StatKey, number>> = {
  dmg: 1.0,
  dmgPct: 6.0,
  hp: 0.12,
  hpPct: 2.0,
  armor: 0.5,
  crit: 3.0,
  critDmg: 1.6,
  as: 4.0,
  goldPct: 1.2,
  xpPct: 1.0,
  luck: 1.5,
  regen: 2.5,
};

// «Сила» предмета: взвешенная сумма его статов (заточка слота применяется так же,
// как в getStats, чтобы сравнение было честным). Гнездо стоит +10% к силе: без
// этой надбавки автоэкип и стрелки «лучше/хуже» выбирали шмотку вслепую, и
// обвесанный рунами предмет проигрывал пустому того же уровня — из-за чего за
// неделю набежало 5 580 крафтовых рун при нуля вставленных (замер 05.12).
export function itemPower(it: Item, slotLevel = 0): number {
  let p = 0;
  const plus = it.plus ?? 0;
  for (const [k, v] of Object.entries(it.stats)) {
    const w = ITEM_STAT_WEIGHT[k as StatKey] ?? 0.5;
    p += (v ?? 0) * sharpenMult(k as StatKey, slotLevel) * plusMult(k as StatKey, plus) * w;
  }
  return Math.round(p * (it.rarity === 5 ? 1.15 : 1));
}

// Куда пойдёт новое кольцо: в свободное место, а если оба заняты — в более слабое.
// Сравнение идёт вместе с заточкой каждого слота: одинаковое кольцо на слоте +7
// сильнее, чем на слоте +2, и уезжать в рюкзак оно должно с худшего из них.
export function ringTarget(s: GameState): "ring1" | "ring2" {
  const r1 = s.equip.ring1;
  const r2 = s.equip.ring2;
  if (!r1) return "ring1";
  if (!r2) return "ring2";
  return itemPower(r1, s.slotLevel.ring1 || 0) <= itemPower(r2, s.slotLevel.ring2 || 0)
    ? "ring1"
    : "ring2";
}

// Разница силы между предметом it и тем, что надето в его слоте (учитывая заточку
// надетого слота). Возвращает >0 если it лучше надетого, <0 если хуже, 0 если равно.
// Если слот пуст — возвращает null (надевать выгодно, но стрелки «лучше/хуже» не нужны).
export function equipDelta(s: GameState, it: Item): number | null {
  // В инвентаре у колец base="ring", надеты они в ring1/ring2 — сравниваем со слотом,
  // который ringTarget действительно отдаст под новое кольцо.
  if (it.base === "ring") {
    const slot = ringTarget(s);
    const worn = s.equip[slot];
    if (!worn) return null;
    return itemPower(it, s.slotLevel[slot] || 0) - itemPower(worn, s.slotLevel[slot] || 0);
  }
  const worn = s.equip[it.base];
  if (!worn) return null;
  return itemPower(it, s.slotLevel[it.base] || 0) - itemPower(worn, s.slotLevel[it.base] || 0);
}

/** Редкость, красящая шар-фамильяр и снаряд: бьёт оружие — оно и задаёт цвет. */
export const orbRarity = (s: GameState): number => s.equip.weapon?.rarity ?? 0;

/* =============== атлас: пути и сеты =============== */
export function pathLevel(xp: number): number {
  let lvl = 0, need = pathXpNeed(1);
  while (xp >= need && lvl < PATH_LEVEL_CAP) { xp -= need; lvl += 1; need = pathXpNeed(lvl + 1); }
  return lvl;
}
export const pathXpInto = (xp: number): { lvl: number; cur: number; need: number } => {
  let lvl = 0, need = pathXpNeed(1);
  while (xp >= need && lvl < PATH_LEVEL_CAP) { xp -= need; lvl += 1; need = pathXpNeed(lvl + 1); }
  return { lvl, cur: xp, need };
};

/**
 * Очки Атласа за уровни героя: до HERO_ATLAS_CAP, дальше — только Путь.
 * Прежний потолок (40 очков с 41-го уровня) отдавал половину дерева в первые
 * сутки: атлас был «прокачан» раньше, чем игрок успевал дойти до Бездны.
 */
export const atlasPointsForHeroLevel = (level: number): number =>
  Math.min(HERO_ATLAS_CAP, Math.max(0, Math.floor(level) - 1));

/**
 * Очки Атласа: уровень героя (до 40) плюс уровни Пути — их даёт опыт сверх
 * потолка 60-го уровня и награды пати-подземелий. После сброса уровень
 * обнуляется, а Путь остаётся, так что ветки не приходится покупать заново.
 */
export const atlasPoints = (s: GameState): number =>
  atlasPointsForHeroLevel(s.hero.level) + Math.min(PATH_LEVEL_CAP, pathXpInto(s.pathXp || 0).lvl);

/** Сколько рангов уже вложено в узлы. */
export const atlasPointsSpent = (atlas: Record<string, number>): number =>
  Object.values(atlas).reduce((a, b) => a + b, 0);

/* ================= ЦЕПОЧКА КВЕСТОВ ================= */

/** Сколько шагов цепочки уже сдано: индекс активного квеста в CHAIN. */
export function chainStep(s: GameState): number {
  return Math.max(0, Math.min(CHAIN.length, Math.floor(s.chain?.step) || 0));
}

/** Активный шаг (null — цепочка сдана до конца, дальше только ферма и походы). */
export function chainQuest(s: GameState): ChainQuestDef | null {
  const step = chainStep(s);
  return step < CHAIN.length ? CHAIN[step] : null;
}

/** Прогресс цели шага: метрика аккаунта или счётчик убийств этого шага. */
export function chainGoalDone(s: GameState, goal: ChainGoal, index: number): number {
  if (goal.metric) return Math.min(goal.target, getMetric(s, goal.metric));
  return Math.min(goal.target, s.chain?.kills?.[String(index)] || 0);
}

/** Цели шага подписаны для интерфейса: виды тварей или название метрики. */
export function chainGoalLabel(goal: ChainGoal): string {
  if (goal.mobs) return goal.mobs.map(k => MOBS[k]?.n ?? k).join(", ");
  return CHAIN_METRIC_LABELS[goal.metric ?? ""] ?? goal.metric ?? "";
}

/** Шаг можно сдавать: все его цели закрыты. */
export function chainReady(s: GameState): boolean {
  const q = chainQuest(s);
  return !!q && q.goals.every((g, i) => chainGoalDone(s, g, i) >= g.target);
}

/** Сколько уровней даст шаг: пол, а не «+N» — переросший герой не теряет уровень. */
export function chainLevelGain(s: GameState, q: ChainQuestDef): number {
  return Math.max(0, Math.min(MAX_HERO_LEVEL, q.level) - s.hero.level);
}

/**
 * Убийство засчитывается активному шагу — и только в его зоне: цепочка ведёт
 * героя по маршруту, а не поощряет сидеть на старой ферме. farmTick копирует
 * состояние лишь наверх (hero, battle, totals), поэтому chain записан заново.
 */
function noteChainKill(st: GameState, key: string): void {
  const q = chainQuest(st);
  if (!q || st.battle.zone !== q.zone) return;
  const kills = { ...(st.chain?.kills || {}) };
  let touched = false;
  q.goals.forEach((g, i) => {
    if (!g.mobs || !g.mobs.includes(key)) return;
    const cur = kills[String(i)] || 0;
    if (cur >= g.target) return;
    kills[String(i)] = cur + 1;
    touched = true;
  });
  if (!touched) return;
  st.chain = { step: chainStep(st), kills };
  if (chainReady(st)) {
    toast(st, `Цепочка: «${q.title}» готов — заберите награду`, "gem");
    pushLog(st, `Цепочка: «${q.title}» можно сдавать`);
  }
}

/** Открытые цепочкой зоны: следующая всегда на шаг впереди героя. */
function chainOpenZone(st: GameState, zone: number): void {
  const open = Math.min(ZONES.length, zone + 1);
  if (st.zones >= open) return;
  st.zones = open;
  toast(st, `Открыта зона: ${ZONES[zone].name}!`, "gem");
  // Ритм похода: герой сам шагает вперёд, но только туда, где ещё может драться
  // (тот же запас, что и в cut по уровням). Иначе он уводился бы с рабочей фермы
  // в стену, а игрок возвращался бы к разбитому доходу.
  if (st.battle.zone + 1 !== zone) return;
  if (mobLevel(zone, 1, raidTier(st)) > st.hero.level + XP_LEVEL_GAP) return;
  if (zone === ABYSS_ZONE && abyssNeedsPass(st)) return;
  st.wall = { deaths: 0, bestSeen: 0 };
  st.battle = { ...st.battle, cds: { ...st.battle.cds }, fx: [...st.battle.fx], statuses: [], log: [...st.battle.log] };
  st.battle.zone = zone;
  st.battle.wave = 1;
  st.battle.heroT = 0; st.battle.enemyT = 0; st.battle.vulnT = 0; st.battle.vulnPct = 0;
  st.battle.frozenT = 0; st.battle.paused = false; st.battle.respawnT = 0; st.battle.combo = 0;
  st.battle.deathStreak = 0; st.battle.deathWave = 0;
  st.battle.enemy = spawnEnemy(zone, 1, false, raidTier(st));
  pushLog(st, `Поход продолжается: ${ZONES[zone].name}`);
}

/* ================= КАМПАНИЯ: ПОХОД ================= */

/** Акт закрыт, когда сданы все его шаги цепочки. */
export function actCleared(s: GameState, act: ActDef): boolean {
  return chainStep(s) >= (CHAIN_ACT_STEPS[act.id] ?? CHAIN.length);
}

/** Номера закрытых акт. */
export function clearedActs(s: GameState): number[] {
  return ACTS.filter(a => actCleared(s, a)).map(a => a.id);
}

/**
 * «Вы здесь»: первый незакрытый акт (после финального — id последнего, чтобы UI
 * мог показать «поход окончен»). Для отображения пути; гейты вкладок считают
 * campaignReach, потому что этот показатель престиж откатывает вместе с зонами.
 */
export function currentAct(s: GameState): number {
  const open = ACTS.find(a => !actCleared(s, a));
  return open ? open.id : ACTS.length;
}

/** Награда акта доступна, если акт закрыт и ещё не забран. */
export function actClaimable(s: GameState, act: ActDef): boolean {
  return actCleared(s, act) && !(s.campaign?.claimed || []).includes(act.id);
}

/**
 * Акт, до которого игрок дошёл: номер самого старшего ЗАКРЫТОГО акта, увеличенный
 * вечным следом `reached`. Гейты смотрят на закрытые акты (0 в UNLOCK — «доступно
 * всегда»), а не на «акт, в котором играешь»: иначе следующий контент открывался
 * бы на акт раньше прохождения. Престиж обнуляет bossDone и zoneClears — без
 * вечного следа уже открытые системы заперлись бы обратно в момент сброса.
 */
export function campaignReach(s: GameState): number {
  let best = Math.floor(s.campaign?.reached) || 0;
  for (const act of ACTS) if (actCleared(s, act)) best = Math.max(best, act.id);
  return best;
}

/** Обновляет вечный след достигнутых актов (вызывается там, где растёт прогресс). */
export function syncCampaignReach(s: GameState): void {
  const reach = campaignReach(s);
  if ((s.campaign?.reached ?? 0) !== reach) {
    s.campaign = { ...emptyCampaign(), ...s.campaign, reached: reach };
  }
}

/**
 * Нужен ли гейт вообще: 0 означает «доступно всегда». У системы два замка —
 * акт похода (UNLOCK) и уровень героя (FEATURE_LEVELS); открыто то, где пройдены
 * оба. Уровень не может противоречить походу: актные фичи во втором списке не
 * участвуют, иначе «сдал акт» не выдавало бы обещанную вкладку.
 */
export function featureUnlocked(s: GameState, id: string): boolean {
  if (s.campaign?.opened?.includes(id)) return true;
  return (UNLOCK[id] ?? 0) <= campaignReach(s) && s.hero.level >= (FEATURE_LEVELS[id] ?? 0);
}

/** Чем именно закрыта система: «ур. 14» или «акт IV». null — замок открыт. */
export function featureLockLabel(s: GameState, id: string): string | null {
  const act = UNLOCK[id] ?? 0;
  if (act > campaignReach(s)) return `акт ${ROMAN[act - 1] ?? act}`;
  const lvl = FEATURE_LEVELS[id] ?? 0;
  if (s.hero.level < lvl) return `ур. ${lvl}`;
  return null;
}

/** Системы, чей уровень-пол оказался между двумя уровнями героя (для анонса). */
export function newFeatureUnlocks(fromLevel: number, toLevel: number): string[] {
  return Object.entries(FEATURE_LEVELS)
    .filter(([, gate]) => fromLevel < gate && toLevel >= gate)
    .map(([id]) => id);
}

/* ---- эндгейм: тир похода ---- */

/** Компактный поход-объект: одни и те же поля для нового сейва, миграции и апдейтов. */
export function emptyCampaign(over: Partial<CampaignS> = {}): CampaignS {
  return {
    claimed: [], reached: 0, opened: [], raid: 0, raidTop: 0, raidZoneKills: {}, raidPaid: [],
    points: 0, passes: 0, passToday: 0, ...over,
  };
}

/** Чинит полевой набор похода у сейвов, собранных до эндгейма. */
export function normalizeCampaign(s: GameState): void {
  s.campaign = emptyCampaign({
    claimed: [...(s.campaign?.claimed || [])].filter(n => Number.isInteger(n)),
    reached: Math.floor(s.campaign?.reached) || 0,
    opened: [...(s.campaign?.opened || [])].filter(x => typeof x === "string"),
    raid: Math.floor(s.campaign?.raid) || 0,
    raidTop: Math.floor(s.campaign?.raidTop) || 0,
    raidPaid: [...(s.campaign?.raidPaid || [])].filter(n => Number.isInteger(n)),
    points: Math.floor(s.campaign?.points) || 0,
    passes: Math.floor(s.campaign?.passes) || 0,
    passToday: Math.floor(s.campaign?.passToday) || 0,
    passDate: s.campaign?.passDate,
    raidZoneKills: { ...(s.campaign?.raidZoneKills || {}) },
  });
}

/** Активный тир похода (0 = обычная ферма без модификаторов). */
export function raidTier(s: GameState): number {
  return Math.max(0, Math.min(RAID_MAX_TIER, Math.floor(s.campaign?.raid) || 0));
}

/** Пройдено зон в текущем тире (для полоски на экране похода). */
export function raidZonesDone(s: GameState): number {
  const counts = s.campaign?.raidZoneKills || {};
  return ZONES.filter((_, zone) => (counts[zone] || 0) >= RAID_ZONE_CLEARS).length;
}

/**
 * Нужна ли проходка, чтобы войти в Бездну. Пока цепочка идёт через неё (следующий
 * шаг открывается за ней), вход свободный: иначе маршрут в тупик — проходки падают
 * только с боссов рейдов шестого акта, а они требуют уровня из этой же цепочки.
 * Как только шаг 24 сдан, Бездна становится отдельным спуском за проходку.
 */
export function abyssNeedsPass(s: GameState): boolean {
  return chainStep(s) >= CHAIN_ABYSS_PASS_STEP;
}

/** Сколько проходок уже упало в текущие сутки (просроченная дата обнуляет счёт). */
export function passesToday(s: GameState): number {
  return s.campaign?.passDate === todayStr() ? (s.campaign?.passToday ?? 0) : 0;
}

/**
 * Главарь, снятый в активном тире похода: RAID_ZONE_CLEARS с зоны = зона
 * пройдена, все зоны = тир закрыт. Повторный проход тира идёт в тот же зачёт
 * (шмот всё равно капает), но платит один раз — иначе «+очко» фармится за
 * минуту, а вместе с ним и множитель лута.
 */
export function raidBossKill(st: GameState, luck = getStats(st).luck): void {
  const c = st.campaign;
  const tier = raidTier(st);
  if (!c || tier < 1) return;
  // Походный главарь — охота за Печатью Обета (блок). Зачёт тира считается ниже,
  // печать же капает с каждого снятого босса: повторный проход тоже считает.
  sigilDrop(st, "raid", luck);
  const zone = st.battle.zone;
  const counts = { ...(c.raidZoneKills || {}) };
  counts[zone] = Math.min(RAID_ZONE_CLEARS, (counts[zone] || 0) + 1);
  if (!ZONES.every((_, z) => (counts[z] || 0) >= RAID_ZONE_CLEARS)) {
    st.campaign = { ...c, raidZoneKills: counts };
    return;
  }
  st.campaign = { ...c, raidZoneKills: {} };
  const next = Math.min(RAID_MAX_TIER, tier + 1);
  if (c.raidPaid.includes(tier)) {
    toast(st, `Поход ${tier} пройден снова: лут тот же, очков больше нет`, "warn");
    return;
  }
  st.campaign = {
    ...st.campaign,
    raidPaid: [...c.raidPaid, tier],
    points: (st.campaign?.points ?? 0) + RAID_POINTS,
    raidTop: Math.max(st.campaign?.raidTop ?? 0, next),
  };
  toast(st, tier >= RAID_MAX_TIER
    ? `Поход ${tier} пройден: +${RAID_POINTS} очко Бездны (дальше тиры не растут)`
    : `Поход ${tier} пройден: +${RAID_POINTS} очко Бездны, открыт тир ${next}`, "gem");
  const chance = abyssPassChance(tier);
  if (chance > 0 && passesToday(st) < ABYSS_PASS_DAILY_CAP && Math.random() < chance) {
    const today = passesToday(st) + 1;
    st.campaign = { ...st.campaign, passes: (st.campaign?.passes ?? 0) + 1, passDate: todayStr(), passToday: today };
    toast(st, `Выпала проходка в Бездну (${today}/${ABYSS_PASS_DAILY_CAP} за сутки)`, "loot");
  }
}

export function equippedSetCounts(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const slot of SLOTS) {
    const it = s.equip[slot];
    if (it?.set) out[it.set] = (out[it.set] || 0) + 1;
  }
  return out;
}

/** Поиск сета среди встроенных и кастомных (из админки). */
export function findSetDef(setId: string): SetDef | undefined {
  return SETS.find(x => x.id === setId) ?? getCustomSetById(setId) ?? undefined;
}

/** генерация сетовой вещи (сеты Атласа). Топ-тир: 4 строки статов + до 2 гнёзд (атлас ≥ сету по силе). */
export function genSetItem(setId: string, ilvl: number, classId: ClassId, uid: number, lootDepth?: number): Item {
  const def = findSetDef(setId) ?? SETS[0];
  const base = def.pieces[Math.floor(Math.random() * def.pieces.length)];
  const level = lootDepth ? portalItemLevel(lootDepth) : Math.min(80, ilvl);
  const stats = rollEquipmentStats(base, 4, level, classId, lootDepth);
  return clampItemAffixes({ uid, base, name: `${def.name}: ${SET_PIECE_NAMES[base]}`, rarity: 4,
    ilvl: level, stats, sell: Math.round(60 + level * 3), set: def.id,
    gearVersion: GEAR_VERSION, ...(lootDepth ? { lootDepth, abyss: true } : {}) });
}

/* =============== enemies =============== */

/**
 * Уровень моба: база зоны + номер волны + шаг тира похода. Кольцо фермы волны
 * дальше верхнего края не поднимает — там уже нет ни награды, ни смысла
 * (см. FARM_LOOP_*), зато тир поднимает: именно он держит разрыв по опыту живым
 * на капе героя, где зона стоит на 49-м.
 */
export function mobLevel(zone: number, wave: number, tier = 0): number {
  const ring = ZONES[zone]?.endless ? FARM_LOOP_END_ABYSS : FARM_LOOP_END;
  return (ZONE_MOB_LEVEL[zone] ?? 1) + Math.min(wave, ring) - 1 + raidMods(tier).lvl;
}

/**
 * Доля опыта с моба по разнице уровней (механика PoE). Без неё ферма была
 * конвейером с плоским доходом: ~38 000 убийств в сутки на любой глубине,
 * 60-й уровень на 7-й день (замер). Теперь опыт идёт от продвижения по
 * кампании, а перерощенная зона остаётся лутом, золотом и осколками.
 */
export function xpLevelCut(heroLevel: number, mobLvl: number): number {
  const over = heroLevel - mobLvl - XP_LEVEL_GAP;
  if (over <= 0) return 1;
  // На капе уровней опыт конвертируется в Путь, и душить его «переростом» —
  // значит отнять у ветерина единственную растущую лестницу (см. PATH_XP_KEEP).
  const floor = heroLevel >= MAX_HERO_LEVEL ? Math.max(XP_LEVEL_FLOOR, PATH_XP_KEEP) : XP_LEVEL_FLOOR;
  return Math.max(floor, 1 - over * XP_LEVEL_CUT);
}

/**
 * На волне главаря зона показывает одного из двух боссов: прежнего или нового.
 * Статы не зависят от ключа (см. spawnEnemy), так что второй босс — чистая
 * вариативность, а не скрытая сложность.
 */
function zoneBossKey(z: { boss: string; bossAlt?: string }): string {
  return z.bossAlt && Math.random() < 0.5 ? z.bossAlt : z.boss;
}

export function spawnEnemy(zone: number, wave: number, bossLocked = false, tier = 0): Enemy {
  const z = ZONES[zone];
  const mods = raidMods(tier);
  const boss = wave % 10 === 0 && !bossLocked;
  const key = boss ? zoneBossKey(z) : z.mobs[Math.floor(Math.random() * z.mobs.length)];
  const guard = bossLocked && wave % 10 === 0 ? 2.2 : 1;
  const b = getBalance();
  const ramp = Math.min(wave, 10);
  const over = Math.min(Math.max(0, wave - 10), z.endless ? 10 : 20);
  const hp = (b.enemyHpBase + zone * b.enemyHpPerZone) * Math.pow(b.enemyHpPow, ramp)
    * Math.pow(b.enemyHpZoneStep, zone) * (boss ? b.bossHpMult : 1) * guard * (1 + over * 0.06) * mods.hp;
  const dmg = (b.enemyDmgBase + zone * b.enemyDmgPerZone) * Math.pow(b.enemyDmgPow, ramp)
    * Math.pow(b.enemyDmgZoneStep, zone) * (boss ? b.bossDmgMult : 1) * (guard > 1 ? 1.4 : 1)
    * (1 + over * 0.025) * mods.dmg;
  const gold = Math.round((4 + zone * 6 + ramp * 1.4) * (boss ? 13 : 1) * (0.9 + Math.random() * 0.2) * mods.gold);
  const xp = Math.round((2 + zone * 1.6 + ramp * 0.7) * Math.pow(1.005, Math.max(0, zone * 12 + ramp - 1)) * (boss ? 6 : 1) * mods.gold);
  const lvl = mobLevel(zone, wave, tier);
  return { key, name: MOBS[key]?.n ?? key, hp, maxHp: hp, dmg, as: boss ? 0.6 : 0.85,
    boss, elite: guard > 1, gold, xp, lvl, pierce: Math.min(0.15, over * 0.005 + tier * 0.003),
    armor: zone * 10 + tier * 8, resist: Math.min(25, zone * 1.5 + tier * 0.5),
    damageType: zone > 1 && wave % 3 === 0 ? "magic" : "physical" };
}

/**
 * Приток фермы в секунду: те же награды за убийство и та же длительность боя,
 * что задаёт spawnEnemy, усреднённые по циклу из десяти волн с главарём.
 * Нужны затем, что офлайн считается отсюда, а не из DPS: кран фермы стоит на
 * полосе из десяти волн (ramp = min(wave, 10)), а DPS растёт со шмотом дальше,
 * и на 2.4к дпс час отсутствия приносил 867к золота против ~130к у той же
 * стойки в бою.
 */
export function farmRates(zone: number, wave: number, tier = 0) {
  const z = ZONES[zone] ?? ZONES[0];
  const b = getBalance();
  const mods = raidMods(tier);
  const ramp = Math.min(Math.max(1, wave), 10);
  const over = Math.max(0, wave - 10);
  const gold = (4 + zone * 6 + ramp * 1.4) * mods.gold;
  const xp = (2 + zone * 1.6 + ramp * 0.7) * Math.pow(1.005, Math.max(0, zone * 12 + ramp - 1)) * mods.gold;
  const ttk = ((z.endless ? 3 : 2.5) + over * 0.05) * mods.hp;
  // Главаря в цикле считаем только там, где он реально стоит, — на волне 10.
  if (wave < 10) return { gold: gold / ttk, xp: xp / ttk };
  const cycle = 9 * ttk + ttk * b.bossHpMult;
  return { gold: (9 * gold + gold * 13) / cycle, xp: (9 * xp + xp * 6) / cycle };
}

function offlineEfficiency(s: GameState, stats: Stats): number {
  const zone = s.battle?.zone ?? 0, wave = s.battle?.wave ?? 1, tier = raidTier(s);
  const b = getBalance(), mods = raidMods(tier), ramp = Math.min(10, wave);
  const over = Math.min(Math.max(0, wave - 10), ZONES[zone]?.endless ? 10 : 20);
  const hp = (b.enemyHpBase + zone * b.enemyHpPerZone) * Math.pow(b.enemyHpPow, ramp)
    * Math.pow(b.enemyHpZoneStep, zone) * (1 + over * 0.06) * mods.hp;
  const dmg = (b.enemyDmgBase + zone * b.enemyDmgPerZone) * Math.pow(b.enemyDmgPow, ramp)
    * Math.pow(b.enemyDmgZoneStep, zone) * (1 + over * 0.025) * mods.dmg;
  const target = { lvl: mobLevel(zone, wave, tier), armor: zone * 10 + tier * 8, resist: Math.min(25, zone * 1.5 + tier * 0.5), pierce: Math.min(0.15, over * 0.005 + tier * 0.003) };
  const dps = Math.max(1, combatDps(s, stats, target));
  const ttk = hp / dps;
  const physical = 1 - enemyDamageReduction(stats, { ...target, damageType: "physical" });
  const magical = 1 - enemyDamageReduction(stats, { ...target, damageType: "magic" });
  const incoming = dmg * 0.85 * (zone > 1 ? (physical * 2 + magical) / 3 : physical) * (1 - stats.dodge / 100) * (1 - stats.block / 200);
  const loss = Math.max(0, incoming - stats.maxHp * stats.regen / 100 - dps * stats.lifesteal / 100) * ttk;
  const survival = Math.min(1, stats.maxHp / Math.max(1, loss));
  return Math.min(1, ((ZONES[zone]?.endless ? 3 : 2.5) + over * 0.05) * mods.hp / Math.max(0.1, ttk)) * survival;
}

/** Офлайн за секунду: доля притока фермы с поправками статов и на ферму лута. */
export function offlineRates(s: GameState, stats = getStats(s)): { gold: number; xp: number } {
  const zone = s.battle?.zone ?? 0;
  const wave = s.battle?.wave ?? 1;
  const tier = raidTier(s);
  // Перефармленная зона (3 полных прохода) и перерощенный герой режут и опыт
  // здесь точно так же, как в живом бою: иначе возврат обгонял сутки фарма.
  const replay = (s.zoneClears?.[zone] || 0) >= ZONE_FULL_CLEARS ? ZONE_REPLAY_XP : 1;
  const cut = xpLevelCut(s.hero.level, mobLevel(zone, wave, tier));
  return {
    gold: stats.offline,
    xp: farmRates(zone, wave, tier).xp * OFFLINE_SHARE * offlineEfficiency(s, stats) * (1 + stats.xpPct / 100) * replay * cut,
  };
}

function spawnParty(dun: typeof DUNGEONS[number], stats: Stats, heroLevel: number, profiles: PartyBotProfile[] = [], heroDps = 0): PartyS {
  const boss = MOBS[dun.bossKey];
  // Запас здоровья босса привязан к фактическому дпс пати. Прежний фиксированный
  // «6000·tier^1.8» фарм-герой съедал за секунды, и «сложное» подземелье
  // превращалось в формальность. Бюджет = дпс живых × PARTY_TIME; коэффициент
  // 0.75: проходится, если пати почти не умирает, — каждое возрождение (5 с простоя)
  // уже отъедает время таймера.
  const share = 0.16 + 0.02 * dun.tier;
  const tierBaseHp = Math.round(6000 * Math.pow(dun.tier, 1.8));
  const bossTarget = { armor: dun.tier * 55, resist: dun.tier * 4, lvl: dun.minLevel + dun.tier * 2 };
  const mateStats = { ...stats, armorPen: 0, magicPen: 0 };
  const localNames = [...MATE_NAMES].sort(() => Math.random() - 0.5).slice(0, 3);
  const bots = profiles.slice(0, 3);
  // Тот же композит, что у дуэлей (dmg·as + maxHp/10): относительная сила бота
  // к лидеру. Раньше power упирался в кап от крохотного baseline и серверный
  // игрок в пати всегда бил одинаково слабо.
  const leaderPower = Math.max(1, stats.dmg * stats.as + stats.maxHp / 10);
  const mates = Array.from({ length: 3 }, (_, index) => {
    const profile = bots[index];
    const classId: ClassId = profile?.classId || (index % 2 === 0 ? "archer" : "mage");
    const maxHp = Math.round(900 * Math.pow(dun.tier, 1.3) * (1 + index * 0.12));
    const baselineDps = 10 + 18 * Math.pow(dun.tier, 1.3);
    // Помощник бьёт на 16–26% дпс героя (по тиру), а не на «свою» цифру: иначе
    // на высоких уровнях в пати два зрителя — то самое «герои не бьют». Сырое
    // значение завышается так, чтобы после той же брони (damageToEnemy в
    // partyTick считает по такому же target) вклад остался на уровне доли.
    const effProbe = Math.max(0.2, damageToEnemy(1000, mateStats, bossTarget, heroDamageType(classId)) / 1000);
    const rel = profile ? Math.min(1.3, Math.max(0.85, profile.power / leaderPower)) : 0.85 + Math.random() * 0.3;
    const dps = Math.max(baselineDps, Math.round(((heroDps * share) / effProbe) * rel));
    return {
      name: profile?.name || localNames[index],
      uid: profile?.uid,
      classId,
      level: profile?.level || Math.max(dun.minLevel, heroLevel - 2 + Math.floor(Math.random() * 5)),
      bot: true,
      source: profile ? "server" as const : "local" as const,
      hp: maxHp,
      maxHp,
      dps,
      reviveT: 0,
    };
  });
  const bossHp = Math.max(tierBaseHp, Math.round(heroDps * (1 + share * 3) * PARTY_TIME * 0.75));
  return {
    tier: dun.tier,
    bossKey: dun.bossKey,
    bossName: boss?.n ?? dun.bossKey,
    bossHp,
    bossMaxHp: bossHp,
    bossDmg: Math.round(60 * Math.pow(dun.tier, 1.5)),
    bossLvl: dun.minLevel + dun.tier * 2,
    t: PARTY_TIME,
    atkT: 0,
    fx: [],
    heroHp: stats.maxHp,
    heroMaxHp: stats.maxHp,
    heroReviveT: 0,
    mates,
    state: "fight",
    reward: {
      gold: Math.round(250 * dun.tier),
      gems: dun.tier,
      pathXp: 25 * dun.tier,
      setItem: null,
    },
  };
}

function autoSellItem(st: GameState, item: Item): boolean {
  if (item.uniqueId || item.isTool || !st.autoSellRarities?.[String(item.rarity)]) return false;
  const value = Math.max(1, Math.round(itemSellValue(item) * AUTO_SELL_RATE));
  st.hero.gold += value;
  st.totals.goldEarned += value;
  toast(st, `Автопродажа: ${item.name} за ${value} зол.`, "gold");
  return true;
}

function finishParty(st: GameState, win: boolean) {
  const party = st.party;
  if (!party || party.state !== "fight") return;
  party.state = win ? "win" : "fail";
  if (!win) {
    toast(st, "Пати не успела одолеть босса", "warn");
    return;
  }

  st.hero.gold += party.reward.gold;
  st.hero.gems += party.reward.gems;
  st.totals.goldEarned += party.reward.gold;
  st.totals.partyWins += 1;
  tally(st, "party");
  st.pathXp += party.reward.pathXp;

  const pool = allSetPool(party.tier);
  if (pool.length) {
    const set = pool[Math.floor(Math.random() * pool.length)];
    st.uidSeq += 1;
    const item = genSetItem(set.id, progressIlvl(st, party.tier * 4), st.hero.classId, st.uidSeq);
    party.reward.setItem = item.name;
    st.totals.items += 1;
    st.totals.setPieces += 1;
    if (autoSellItem(st, item)) {
      // автопродажа уже выдала золото
    } else if (st.inv.length >= INV_CAP) {
      st.hero.gold += item.sell;
      st.totals.goldEarned += item.sell;
      toast(st, `Пати-лут продан за ${item.sell} зол.`, "gold");
    } else {
      st.inv = [...st.inv, item];
      toast(st, `Пати добыла: ${item.name}`, "loot");
    }
  }
  toast(st, `Пати победила! +${party.reward.gold} зол.`, "gem");
}

function partyTick(s: GameState, dt: number): GameState {
  const st: GameState = {
    ...s,
    hero: { ...s.hero },
    inv: [...s.inv],
    totals: { ...s.totals },
    party: s.party ? { ...s.party, mates: s.party.mates.map(m => ({ ...m })), reward: { ...s.party.reward }, fx: [...(s.party.fx || [])] } : null,
  };
  const party = st.party;
  if (!party || party.state !== "fight") return st;

  party.t = Math.max(0, party.t - dt);
  party.atkT += dt;
  party.fx = party.fx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0);
  // Числа над ареной пати: без них бой выглядит так, будто никто никого не бьёт.
  const show = (text: string, kind: "dmg" | "hurt", x: number, y: number) => {
    st.fxSeq += 1;
    party.fx = [{ id: st.fxSeq, text, kind, x, y, life: 0.9 }, ...party.fx].slice(0, 14);
  };

  const heroStats = getStats(st);
  const target = { armor: party.tier * 55, resist: party.tier * 4, lvl: party.bossLvl };
  const heroDps = combatDps(st, heroStats, target);
  const mateStats = { ...heroStats, armorPen: 0, magicPen: 0 };
  const activeDps = (party.heroHp > 0 ? heroDps : 0)
    + party.mates.reduce((sum, mate) => sum + (mate.hp > 0 ? damageToEnemy(mate.dps, mateStats, target, heroDamageType(mate.classId)) : 0), 0);
    party.bossHp = Math.max(0, party.bossHp - activeDps * dt);
    if (party.heroHp > 0 && heroStats.regen > 0) {
      party.heroHp = Math.min(party.heroMaxHp, party.heroHp + party.heroMaxHp * heroStats.regen / 100 * dt);
    }
  if (party.heroHp > 0 && heroStats.lifesteal > 0) {
    party.heroHp = Math.min(party.heroMaxHp, party.heroHp + heroDps * heroStats.lifesteal / 100 * dt);
  }
  if (party.bossHp <= 0) {
    finishParty(st, true);
    return st;
  }

  for (const mate of party.mates) {
    if (mate.reviveT > 0) {
      mate.reviveT = Math.max(0, mate.reviveT - dt);
      if (mate.reviveT === 0) mate.hp = Math.round(mate.maxHp * 0.6);
    }
  }
  if (party.heroReviveT > 0) {
    party.heroReviveT = Math.max(0, party.heroReviveT - dt);
    if (party.heroReviveT === 0) party.heroHp = Math.round(party.heroMaxHp * 0.6);
  }

  // Босс бьёт чаще, чем раз в секунду, и целится в % запаса цели: фиксированный
  // bossDmg терялся на эндгейм-хп — отсюда «бьет очень редко». Замах слева —
  // по.hero/слоту цели; справа — взносы героя и каждого живого помощника.
  while (party.atkT >= PARTY_BOSS_SWING && party.state === "fight") {
    party.atkT -= PARTY_BOSS_SWING;
    if (party.heroHp > 0) show(`-${fmt(Math.max(1, Math.round(heroDps * PARTY_BOSS_SWING)))}`, "dmg", 62 + Math.random() * 8, 30 + Math.random() * 20);
    for (const mate of party.mates) {
      if (mate.hp <= 0) continue;
      const dealt = damageToEnemy(mate.dps, mateStats, target, heroDamageType(mate.classId)) * PARTY_BOSS_SWING;
      show(`-${fmt(Math.max(1, Math.round(dealt)))}`, "dmg", 70 + Math.random() * 12, 26 + Math.random() * 26);
    }
    const targets = [
      ...(party.heroHp > 0 ? ["hero"] : []),
      ...party.mates.map((mate, index) => mate.hp > 0 ? index : -1).filter(index => index >= 0),
    ];
    if (!targets.length) {
      finishParty(st, false);
      break;
    }
    const pick = targets[Math.floor(Math.random() * targets.length)];
    if (pick === "hero") {
      if (heroStats.dodge > 0 && Math.random() * 100 < heroStats.dodge) { show("УКЛОН!", "hurt", 16 + Math.random() * 6, 56 + Math.random() * 8); continue; }
      const blocked = heroStats.block > 0 && Math.random() * 100 < heroStats.block;
      const raw = Math.max(party.bossDmg, party.heroMaxHp * 0.04) * (0.85 + Math.random() * 0.3) * (blocked ? 0.5 : 1);
      if (blocked) show("БЛОК!", "hurt", 20 + Math.random() * 6, 48 + Math.random() * 6);
      const damage = Math.max(1, Math.round(raw * (1 - enemyDamageReduction(heroStats, {
        lvl: party.bossLvl, damageType: party.tier % 2 === 0 ? "magic" : "physical",
      }))));
      party.heroHp = Math.max(0, party.heroHp - damage);
      show(`-${fmt(damage)}`, "hurt", 16 + Math.random() * 6, 56 + Math.random() * 8);
      if (party.heroHp === 0) party.heroReviveT = 5;
    } else {
      const mate = party.mates[pick as number];
      const raw = Math.max(party.bossDmg, mate.maxHp * 0.1) * (0.85 + Math.random() * 0.3);
      const damage = Math.max(1, Math.round(raw));
      mate.hp = Math.max(0, mate.hp - damage);
      show(`-${fmt(damage)}`, "hurt", 20 + ((pick as number) % 2) * 8, 54 + Math.floor((pick as number) / 2) * 8);
      if (mate.hp === 0) mate.reviveT = 5;
    }
  }
  if (party.t <= 0 && party.state === "fight") finishParty(st, false);
  return st;
}

/* =============== РОГАЛИК: экспедиция и Портал Бездны =============== */
// Экспедиция — эндгейм-лестница: этап I..VIII, глубина выбирается руной.
// Сила и награда растут с тиром (см. expedition*Mult в data.ts), ресурсы своей
// зоны и XP экипированному питомцу.
export const newRun = (kind: "exp" | "portal" = "exp", depth = 1): RunS => ({
  active: false, kind, depth, wave: 1, enemy: null, heroT: 0, enemyT: 0, skillT: 4, vulnPct: 0, vulnT: 0, frozenT: 0, spawnT: 0, hp: 0, maxHp: 0,
  cds: {}, fx: [], skillFx: [], bosses: 0, potUses: 0, goldEarned: 0, mods: {},
});

/** Нормализованная ступень Портала: то, что видит игрок, а не то, что пришло в экшене. */
function portalStep(depth: number): number {
  return Math.min(Math.max(1, Math.floor(depth) || 1), PORTAL_MAX_DEPTH);
}

export function spawnRunEnemy(wave: number, kind: "exp" | "portal" = "exp", depth = 1, mods: Record<string, number> = {}): Enemy {
  const isPortal = kind === "portal";
  const step = isPortal ? normalizeLootDepth(depth) : Math.min(Math.max(1, depth), EXPEDITION_MAX_TIER);
  const zone = isPortal ? ZONES.length - 1 : Math.min(Math.floor((wave - 1) / RUN_BOSS_EVERY), ZONES.length - 2);
  const z = ZONES[zone];
  const boss = wave % RUN_BOSS_EVERY === 0;
  const key = boss ? zoneBossKey(z) : z.mobs[Math.floor(Math.random() * z.mobs.length)];
  const base = PORTAL_ENCOUNTERS[step - 1];
  const ramp = 1 + (Math.min(RUN_WAVES, Math.max(1, wave)) - 1) * 0.012;
  // Модификаторы Алтаря: забег становится злее, но платит больше. Один и тот же
  // мод в связке считается стоками — Ярость ×2 это +60% урона, а не +30%.
  const rage = mods.rage || 0, thick = mods.thick || 0, elite = mods.elite || 0, greed = mods.greed || 0;
  const hp = (isPortal ? base.hp * ramp * (boss ? 3.5 : 1)
    : 46 * Math.pow(1.14, wave) * (boss ? 3 : 1) * expeditionHpMult(step)) * (1 + 0.5 * thick) * (1 + 0.2 * elite);
  const dmg = (isPortal ? base.dmg * ramp * (boss ? 1.4 : 1)
    : 6 * Math.pow(1.06, wave) * (boss ? 1.35 : 1) * expeditionDmgMult(step)) * (1 + 0.3 * rage) * (1 + 0.12 * elite);
  const lvl = (isPortal ? 35 + step * 2 : (ZONE_MOB_LEVEL[zone] ?? 1) + wave) + 5 * elite;
  const gold = Math.round((10 + wave * 3) * (boss ? 8 : 1) * (0.9 + Math.random() * 0.2)
    * (isPortal ? 1.6 * step : expeditionGoldMult(step)) * (1 + 0.5 * greed) * (1 + 0.25 * elite));
  return { key, name: MOBS[key]?.n ?? key, hp, maxHp: hp, dmg, as: boss ? 0.55 : 0.9,
    boss, gold, xp: 0, lvl, pierce: isPortal ? Math.min(0.12, (step - 1) * 0.006) : 0,
    armor: isPortal ? base.armor : step * 12, resist: isPortal ? base.resist : step * 2,
    damageType: wave % 3 === 0 || (boss && step % 2 === 0) ? "magic" : "physical" };
}

/**
 * предмет Сета Бездны (редкость «Бездна», до 3 гнёзд). Кап над легендой того же
 * ilvl — структурный: флэт считается по общей шкале statValue(ilvl) с
 * множителем редкости 4.4 против 3.2 у легенды. Проценты берутся из фикс-
 * таблицы Бездны и режутся AFFIX_CAP, как и у остального лута: раньше на них
 * же действовала волновая «подушка» ×(1+ilvl/80), и перчатки на 20-й волне
 * выдавали as 121 — весь потолок скорости атаки героя в одной строке.
 */
export function genAbyssItem(ilvl: number, uid: number, classId: ClassId, wave: number, forceBase?: BaseSlot, luck = 0, dry = 0): Item {
  const depth = normalizeLootDepth(Math.floor((ilvl - 100) / 5) + 1);
  const item = genItem(portalItemLevel(depth), wave % RUN_BOSS_EVERY === 0 ? 3 : 2, classId, luck, uid, forceBase, depth, undefined, dry);
  return { ...item, abyss: true };
}

/** Что по сету уже видели: надетое плюс то, что лежит в рюкзаке. */
function abyssOwned(st: GameState): Set<BaseSlot> {
  const owned = new Set<BaseSlot>();
  for (const it of st.inv) if (it.abyss) owned.add(it.base);
  for (const slot of SLOTS) {
    const eq = st.equip[slot];
    if (eq?.abyss) owned.add(eq.base);
  }
  return owned;
}

/** Есть ли незакрытый слот сета: этот путь идёт мимо броска удачи. */
function abyssSlotsMissing(st: GameState): boolean {
  return abyssOwned(st).size < PORTAL_BASES.length;
}

/** Цена входа в Портал в каплях Крови Демона: глубина дороже, фарм низа дешёв. */
export function portalEntryCost(depth: number): number {
  const d = Math.min(Math.max(1, Math.floor(depth)), PORTAL_MAX_DEPTH);
  return 1 + Math.floor((d - 1) / PORTAL_BLOOD_STEP);
}

/** Шанс капли Крови с босса Портала: дорогой вход должен хотя бы частично кормить сам себя. */
export function portalBloodChance(depth: number): number {
  const d = Math.min(Math.max(1, Math.floor(depth)), PORTAL_MAX_DEPTH);
  return PORTAL_BLOOD_DROP_BASE + (d - 1) * PORTAL_BLOOD_DROP_PER_DEPTH;
}

/**
 * Ступень дня — фокус Бездны. Выбирается по дате и по открытой лестнице, поэтому
 * нового поля в сейве не требует: игрок с той же глубиной всегда видит ту же
 * ступень, а на следующих сутках фокус уезжает сам. Разброс равномерный по всем
 * открытым ступеням — смысл ротации в том, чтобы лестница ниже держателя
 * вспоминалась не только в день первопрохождения.
 */
export function portalFocusDepth(portalDepth: number, dayKey: string): number {
  const span = Math.min(Math.max(1, Math.floor(portalDepth) || 1), PORTAL_MAX_DEPTH);
  const ms = Date.parse(`${dayKey}T00:00:00Z`);
  const day = Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : 0;
  return (((day % span) + span) % span) + 1;
}

function abyssPiece(st: GameState, ilvl: number, wave: number, luck = 0): Item {
  const bases = PORTAL_BASES;
  const owned = abyssOwned(st);
  const missing = bases.filter(base => !owned.has(base));
  const pool = missing.length ? missing : bases;
  st.uidSeq += 1;
  const cap = RARITY_SOURCE_CAP.abyss;
  const it = genAbyssItem(ilvl, st.uidSeq, st.hero.classId, wave, pool[Math.floor(Math.random() * pool.length)], luck, st.dry?.[String(cap)] ?? 0);
  noteDry(st, cap, it.rarity);
  return it;
}

export function genUniqueItem(depth: number, classId: ClassId, uid: number): Item {
  const pool = UNIQUE_ITEMS.filter(def => (def.minDepth ?? 1) <= depth);
  const def = pool[Math.floor(Math.random() * pool.length)];
  const item = genItem(portalItemLevel(depth), 4, classId, 0, uid, def.base, depth);
  return clampItemAffixes({ ...item, name: def.name, uniqueId: def.id, abyss: true });
}

/** Освободить ячейку под кусок сета: продаём самую дешёвую не-сетовую вещь. */
function freeSlotForSet(st: GameState): boolean {
  let worst: Item | null = null;
  for (const it of st.inv) if (!it.abyss && !it.uniqueId && !it.isTool && (!worst || it.sell < worst.sell)) worst = it;
  if (!worst) return false;
  const sold = worst;
  st.inv = st.inv.filter(it => it.uid !== sold.uid);
  const value = Math.max(1, Math.round(sold.sell * AUTO_SELL_RATE));
  st.hero.gold += value;
  st.totals.goldEarned += value;
  toast(st, `Освобождено под добычу: «${sold.name}» за ${value} зол.`, "gold");
  return true;
}

/**
 * Вещь в рюкзак: галочки автопродажи, иначе место под добычу, иначе золото.
 * Кусок Сета Бездны не должен молча уходить в золото только потому, что рюкзак
 * забит мусором, — для него сначала освобождается ячейка. Возвращает true, если
 * вещь легла в рюкзак.
 */
function stashLoot(st: GameState, it: Item, label: string): boolean {
  tally(st, "items");
  if (autoSellItem(st, it)) {
    st.run.goldEarned += Math.max(1, Math.round(it.sell * AUTO_SELL_RATE));
    return false;
  }
  if (st.inv.length >= INV_CAP) {
    if (it.abyss && freeSlotForSet(st)) {
      st.inv = [...st.inv, it];
      toast(st, `${label}: ${it.name}`, "loot");
      return true;
    }
    st.hero.gold += it.sell;
    st.totals.goldEarned += it.sell;
    st.run.goldEarned += it.sell;
    st.battle.log = [`Рюкзак полон: «${it.name}» продан за ${it.sell} зол.`, ...st.battle.log].slice(0, 6);
    return false;
  }
  st.inv = [...st.inv, it];
  toast(st, `${label}: ${it.name}`, "loot");
  return true;
}

/**
 * ilvl «под прогресс героя»: та же шкала, по которой ферма выдаёт лут
 * (autoIlvl от пройденных зон), плюс премия источника. Раньше награды
 * забегов считали ilvl от уровня героя (×3 и ×4), и формула разъезжалась
 * с зоной в разы: лут одиннадцатой зоны игроку, застрявшему на первой.
 */
export function progressIlvl(st: GameState, bonus: number): number {
  const prog = Math.max(0, Math.min(ZONES.length - 1, (st.zones || 1) - 1));
  return Math.min(80, Math.round(autoIlvl(prog, 10, true) + bonus));
}

export function portalIlvl(depth: number): number {
  return portalItemLevel(depth);
}

/* =============== ДУЭЛИ =============== */
export const newTournament = (): TournamentS => ({
  season: 1, seasonEndsAt: 0, points: 0, duels: 0, wins: 0, claimed: [],
});

// Сезон заводится при первом входе и обнуляется, когда срок вышел. Вызывается
// из loadGame, как сезон боевого пропуска: без него счётчик просто висит нулём.
export function rollTournamentSeason(st: GameState): void {
  const t = st.tournament;
  const now = Date.now();
  const next = now + TOURNAMENT_CONFIG.seasonDays * 86400000;
  if (!t.seasonEndsAt) { st.tournament = { ...t, seasonEndsAt: next }; return; }
  if (now < t.seasonEndsAt) return;
  st.tournament = { season: t.season + 1, seasonEndsAt: next, points: 0, duels: 0, wins: 0, claimed: [] };
}

function gainTournamentPoints(st: GameState, win: boolean): void {
  const t = st.tournament;
  st.tournament = {
    ...t,
    points: t.points + (win ? TOURNAMENT_CONFIG.pointsPerWin : TOURNAMENT_CONFIG.pointsPerLoss),
    duels: t.duels + 1,
    wins: t.wins + (win ? 1 : 0),
  };
}

export const newDuel = (): DuelS => ({
  state: "idle", mmr: MMR_BASE, tokens: DUEL_TOKENS_START, wins: 0, losses: 0,
  searchT: 0, foe: null, rated: false, replay: null, replayT: 0, fighters: null, place: 0,
  streak: 0, bestStreak: 0, placementLeft: PLACEMENT_MATCHES, provisional: true, duelsToday: 0,
  heroHp: 0, heroT: 0, foeT: 0, skillT: 0, foeSkillT: 0, vulnPct: 0, vulnT: 0, frozenT: 0,
  cds: {}, fx: [], skillFx: [], log: [], result: null, delta: 0, reward: 0, rankClaimed: false,
});


function genFoe(s: GameState, opponent?: { name: string; classId: ClassId; mmr: number; power: number; serverId?: number }): DuelFoe {
  const st = getStats(s);
  if (opponent) {
    // Реальный соперник с сервера: масштабируем статы под его power относительно нашего.
    const foePower = Math.max(1, opponent.power);
    const myPower = Math.max(1, Math.round(st.dps * (1 + (st.crit / 100) * (st.critDmg / 100 - 1))));
    const scale = Math.sqrt(foePower / myPower);
    const as = st.as * (0.92 + Math.random() * 0.16);
    const dmg = (st.dps / st.as) * scale * (0.9 + Math.random() * 0.2);
    const maxHp = Math.round(st.maxHp * scale * (0.9 + Math.random() * 0.2));
    const power = Math.round(dmg * as + maxHp / 10);
    return {
      name: opponent.name || "Герой",
      classId: opponent.classId,
      mmr: opponent.mmr,
      maxHp, hp: maxHp, dmg, as,
      crit: Math.min(70, st.crit * (0.6 + Math.random() * 0.5)),
      critDmg: st.critDmg * (0.85 + Math.random() * 0.3),
      power,
      serverId: opponent.serverId,
      isBot: false,
    };
  }
  const mmr = Math.max(100, s.duel.mmr + Math.round(Math.random() * 460 - 230));
  const scale = (0.85 + Math.random() * 0.3) * (1 + (mmr - s.duel.mmr) / 1600);
  const as = st.as * (0.9 + Math.random() * 0.25);
  const dmg = (st.dps / st.as) * scale;
  const maxHp = Math.round(st.maxHp * scale * (0.95 + Math.random() * 0.2));
  const power = Math.round(dmg * as + maxHp / 10);
  return {
    name: DUEL_NAMES[Math.floor(Math.random() * DUEL_NAMES.length)],
    classId: Math.random() < 0.5 ? "mage" : "archer",
    mmr, maxHp, hp: maxHp, dmg, as,
    crit: Math.min(70, st.crit * (0.6 + Math.random() * 0.5)),
    critDmg: st.critDmg * (0.85 + Math.random() * 0.3),
    power,
    isBot: true,
  };
}

function duelFx(st: GameState, text: string, kind: Fx["kind"], x: number, y: number) {
  st.fxSeq += 1;
  st.duel.fx = [{ id: st.fxSeq, text, kind, x, y, life: 0.95 }, ...st.duel.fx].slice(0, 14);
}

/** Силуэт каста: удар — один росчерк, залп — серия, шквал — поток. */
function skillMotion(def: SkillDef): SkillFx["motion"] {
  return def.kind === "burst" ? "strike" : def.hits(1) >= 5 ? "barrage" : "salvo";
}

function duelSkillFx(st: GameState, def: SkillDef) {
  st.fxSeq += 1;
  st.duel.skillFx = [{
    id: st.fxSeq,
    name: def.name,
    icon: def.icon,
    path: def.path ?? null,
    effect: def.effect,
    motion: skillMotion(def),
    skill: def.id,
    x: 62,
    y: 34,
    life: 1.2,
  }, ...st.duel.skillFx].slice(0, 4);
}

/**
 * Локальный спарринг: рейтинг не двигается, rewards маленькие.
 * Рейтинговый бой проходит другим путём — исход объявляет сервер (DUEL_RESOLVED).
 */
function duelFinish(st: GameState, win: boolean): GameState {
  const foe = st.duel.foe;
  const reward = win
    ? Math.round(60 + st.duel.mmr * 0.05 + Math.random() * 40)
    : Math.round(15 + st.duel.mmr * 0.01);
  st.hero.gold += reward;
  st.totals.goldEarned += reward;
  if (win && Math.random() < 0.25) st.duel.tokens = Math.min(DUEL_TOKENS_MAX, st.duel.tokens + 1);
  st.duel.delta = 0;
  st.duel.log = [
    win ? `${foe?.name ?? "Соперник"} повержен в спарринге! +${reward} зол.` : `Спарринг проигран… +${reward} зол.`,
    ...st.duel.log,
  ].slice(0, 5);
  st.duel.reward = reward;
  st.duel.result = win ? "win" : "lose";
  st.duel.state = "result";
  return st;
}

/** Хвост проигрывания: доля секунды, чтобы финальный удар успел отрисоваться. */
const REPLAY_TAIL = 0.7;

/** Полоса HP из дорожки симулятора: вампир и реген в события не пишутся. */
function traceHp(trace: { t: number; hp: [number, number] }[], t: number): [number, number] {
  if (!trace.length) return [0, 0];
  if (t <= trace[0].t) return trace[0].hp;
  for (let i = 1; i < trace.length; i++) {
    if (trace[i].t >= t) {
      const a = trace[i - 1], b = trace[i];
      const k = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      return [a.hp[0] + (b.hp[0] - a.hp[0]) * k, a.hp[1] + (b.hp[1] - a.hp[1]) * k];
    }
  }
  return trace[trace.length - 1].hp;
}

/** Проигрывание серверной развязки: счёт не меняется, двигается только время. */
function duelReplayTick(st: GameState, dt: number) {
  const D = st.duel;
  const sim = D.replay;
  if (!sim || !D.foe) { D.state = "result"; return; }
  const prev = D.replayT;
  const total = sim.secs + REPLAY_TAIL;
  D.replayT = Math.min(total, D.replayT + dt);
  const hp = traceHp(sim.trace, D.replayT);
  D.heroHp = Math.max(0, hp[0]);
  D.foe = { ...D.foe, hp: Math.max(0, hp[1]) };
  for (const ev of sim.events) {
    if (ev.t <= prev || ev.t > D.replayT) continue;
    if (ev.kind === "hit" || ev.kind === "crit") {
      duelFx(st, fmt(Math.round(ev.value)), ev.kind === "crit" ? "crit" : "skill",
        ev.who === 0 ? 22 + Math.random() * 26 : 56 + Math.random() * 26, 25 + Math.random() * 30);
    } else if (ev.kind === "dodge") {
      duelFx(st, "МИМО", "hurt", ev.who === 0 ? 30 : 66, 32);
    } else if (ev.kind === "skill" && ev.label) {
      D.log = [`${ev.who === 0 ? "Ваш" : D.foe.name} «${ev.label}»`, ...D.log].slice(0, 5);
    }
  }
  if (D.replayT >= total) D.state = "result";
}

function duelTick(st: GameState, dt: number) {
  const D = st.duel;
  D.fx = D.fx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 14);
  D.skillFx = D.skillFx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 4);
  for (const k of Object.keys(D.cds)) if (D.cds[k] > 0) D.cds[k] = Math.max(0, D.cds[k] - dt);
  if (D.gcdT && D.gcdT > 0) D.gcdT = Math.max(0, D.gcdT - dt);
  if (D.tapLockT && D.tapLockT > 0) D.tapLockT = Math.max(0, D.tapLockT - dt);

  if (D.state === "search") {
    // Поиск ведёт платформа: соперника приносит DUEL_RESOLVED или DUEL_FOUND,
    // поэтому таймер здесь только крутит верчение в UI.
    if (D.searchT > 0) D.searchT = Math.max(0, D.searchT - dt);
    return;
  }
  if (D.state !== "fight" || !D.foe) return;
  if (D.rated) { duelReplayTick(st, dt); return; }

  const stats = getStats(st);
  if (stats.regen > 0) D.heroHp = Math.min(stats.maxHp, D.heroHp + stats.maxHp * stats.regen / 100 * dt);
  // герой лупит (рука молчит, пока держится глобальная перезарядка навыка)
  if ((D.gcdT || 0) <= 0) D.heroT += stats.as * dt;
  if (D.vulnT > 0) { D.vulnT = Math.max(0, D.vulnT - dt); if (D.vulnT <= 0) D.vulnPct = 0; }
  while (D.heroT >= 1 && D.foe.hp > 0 && D.heroHp > 0) {
    D.heroT -= 1;
    const isCrit = Math.random() * 100 < stats.crit;
    let dmg = stats.dmg * vulnMult(D) * (0.9 + Math.random() * 0.2);
    if (isCrit) dmg *= stats.critDmg / 100;
    const d = Math.max(1, Math.round(dmg));
    D.foe = { ...D.foe, hp: D.foe.hp - d };
    if (stats.lifesteal > 0) D.heroHp = Math.min(stats.maxHp, D.heroHp + d * stats.lifesteal / 100);
    duelFx(st, fmt(d), isCrit ? "crit" : "dmg", 55 + Math.random() * 30, 25 + Math.random() * 35);
    // В спарринге у соперника нет брони и сопротивления: прок бьёт сырым уроном.
    if (!D.procs) D.procs = emptyProcs();
    const proc = procOnHit(st, stats, D.procs, { armor: 0, resist: 0, lvl: st.hero.level } as unknown as Enemy, vulnMult(D), 0.75, false);
    if (proc.damage > 0) {
      D.foe = { ...D.foe, hp: D.foe.hp - proc.damage };
      if (stats.lifesteal > 0) D.heroHp = Math.min(stats.maxHp, D.heroHp + proc.damage * stats.lifesteal / 100);
      duelFx(st, fmt(proc.damage), "skill", 58 + Math.random() * 20, 22 + Math.random() * 26);
      st.duel.skillFx = procFxList(st, st.duel.skillFx, proc.fired, 58, 26);
    }
    if (proc.freeze > 0) freeze(D, proc.freeze);
  }
  if (D.procs && D.foe) {
    const burn = procTick(stats, D.procs, { armor: 0, resist: 0, lvl: st.hero.level } as unknown as Enemy, dt, vulnMult(D), st.hero.classId);
    if (burn > 0) D.foe = { ...D.foe, hp: D.foe.hp - burn };
  }
  if (D.foe.hp <= 0) { duelFinish(st, true); return; }

  // скилл героя — автокаст каждые ~7 сек
  D.skillT -= dt;
  if (D.skillT <= 0 && (D.gcdT || 0) <= 0 && (D.tapLockT || 0) <= 0) {
    D.skillT = 7;
    const ready = skillsFor(st.hero.classId, st.path, st.hero.level).filter(k => st.hero.level >= k.unlockLevel && (D.cds[k.id] || 0) <= 0);
    if (ready.length) {
      D.gcdT = SKILL_GCD;
      const def = ready[Math.floor(Math.random() * ready.length)];
      D.cds[def.id] = def.cd * (1 - stats.cooldownPct / 100);
      const lvl = st.skills[def.id] || 1;
      const dmg = Math.max(1, Math.round(stats.dmg * def.mult(lvl) * def.hits(lvl) * 0.75 * skillDamageMult(st, stats, def.id) * vulnMult(D)));
      D.foe = { ...D.foe, hp: D.foe.hp - dmg };
      if (stats.lifesteal > 0) D.heroHp = Math.min(stats.maxHp, D.heroHp + dmg * stats.lifesteal / 100);
      if (def.heal) D.heroHp = healFromSkill(D.heroHp, stats.maxHp, dmg, def.heal(lvl));
      if (def.slow) D.foeT = Math.max(0, D.foeT - 1);
      if (def.freeze) freeze(D, def.freeze(lvl));
      if (def.vuln) vuln(D, def.vuln(lvl) + (stats.vulnBonus || 0));
      if (def.cdr) rushCds(D.cds, def.id, def.cdr(lvl));
      duelFx(st, fmt(dmg), "skill", 60 + Math.random() * 20, 20 + Math.random() * 20);
      duelSkillFx(st, def);
      D.log = [`Авто-каст: «${def.name}» на ${fmt(dmg)}`, ...D.log].slice(0, 5);
      if (D.foe.hp <= 0) { duelFinish(st, true); return; }
    }
  }

  // соперник отвечает
  if (D.frozenT > 0) D.frozenT = Math.max(0, D.frozenT - dt);
  if (D.frozenT <= 0) D.foeT += D.foe.as * dt;
  while (D.foeT >= 1 && D.heroHp > 0) {
    D.foeT -= 1;
    if (stats.dodge > 0 && Math.random() * 100 < stats.dodge) continue;
    const isCrit = Math.random() * 100 < D.foe.crit;
    let dmg = D.foe.dmg * (0.9 + Math.random() * 0.2) * (stats.block > 0 && Math.random() * 100 < stats.block ? 0.5 : 1);
    if (isCrit) dmg *= D.foe.critDmg / 100;
    const d = Math.max(1, Math.round(dmg * (1 - enemyDamageReduction(stats, { lvl: st.hero.level, damageType: heroDamageType(D.foe.classId) }))));
    D.heroHp -= d;
    duelFx(st, `-${fmt(d)}`, "hurt", 10 + Math.random() * 25, 30 + Math.random() * 30);
  }
  if (D.heroHp <= 0) { D.heroHp = 0; duelFinish(st, false); return; }

  // скилл соперника
  D.foeSkillT -= dt;
  if (D.foeSkillT <= 0) {
    D.foeSkillT = 5.5 + Math.random() * 2;
    if (stats.dodge > 0 && Math.random() * 100 < stats.dodge) {
      D.log = [`Вы уклонились от коронного приёма!`, ...D.log].slice(0, 5);
      return;
    }
    const blocked = stats.block > 0 && Math.random() * 100 < stats.block;
    const dmg = Math.max(1, Math.round(D.foe.dmg * 2.4 * (blocked ? 0.5 : 1) * (1 - enemyDamageReduction(stats, { lvl: st.hero.level, damageType: heroDamageType(D.foe.classId) }))));
    if (blocked) D.log = [`Блок! Коронный приём смягчён`, ...D.log].slice(0, 5);
    D.heroHp -= dmg;
    duelFx(st, `-${fmt(dmg)}`, "hurt", 12 + Math.random() * 20, 25);
    D.log = [`${D.foe.name} применяет коронный приём!`, ...D.log].slice(0, 5);
    if (D.heroHp <= 0) { D.heroHp = 0; duelFinish(st, false); }
  }
}

/**
 * Статы героя в забеге. Дары Бездны отменены, поэтому забег больше не добавляет
 * ничего поверх экипировки: функция осталась как точка чтения боевых статов
 * рогалика, чтобы вызовы в runTick не пришлось переписывать под getStats.
 */
export function runStats(s: GameState): Stats {
  return getStats(s);
}

/**
 * Снимок билда под турнирный бой: только те числа, из которых сервер считает
 * исход. Снимок делается один раз на регистрацию и живёт до конца турнира —
 * что игрок потом снял, улучшил или продал, на уже розданные пары не влияет.
 */
export function duelSnapshot(s: GameState): SimFighter {
  const st = getStats(s);
  return {
    name: s.hero.name || "Герой",
    classId: s.hero.classId,
    level: s.hero.level,
    path: s.path || null,
    maxHp: st.maxHp,
    dmg: st.dmg,
    as: st.as,
    crit: st.crit,
    critDmg: st.critDmg,
    lifesteal: st.lifesteal,
    dodge: st.dodge,
    block: st.block,
    armor: st.armor,
    resist: st.resist,
    armorPen: st.armorPen,
    magicPen: st.magicPen,
    regen: st.regen,
    cooldownPct: st.cooldownPct,
    extraSkillDamagePct: st.extraSkillDamagePct,
    procChancePct: st.procChancePct,
    procPowerPct: st.procPowerPct,
    shardsPct: st.shardsPct,
    vulnBonus: st.vulnBonus || 0,
    // В снимок попадают и проки: ранг и усиление нужны симулятору, хотя в
    // ротации их уже нет — кастует только skillsFor.
    skills: [...skillsFor(s.hero.classId, s.path, s.hero.level), ...procsFor(s.hero.classId, s.path).map(p => p.skill)]
      .filter(k => s.hero.level >= k.unlockLevel)
      .map(k => ({ id: k.id, name: k.name, rank: s.skills[k.id] || 1, enhMult: skillEnhancementMult(s, k.id) })),
  };
}

/**
 * Повесить «уязвимость» на цель. Сильное значение всегда побеждает слабое, а
 * таймер обновляется в любом случае: иначе два источника дебаффа сложились бы в
 * невидимую кашу, которую нельзя проверить глазами.
 */
function vuln(b: { vulnT: number; vulnPct: number }, pct: number) {
  b.vulnPct = Math.max(b.vulnPct || 0, pct);
  b.vulnT = VULN_T;
}

/** На сколько больнее цели бьёт всё твоё, пока дебафф держится. */
function vulnMult(b: { vulnT: number; vulnPct: number }): number {
  return (b.vulnT || 0) > 0 ? 1 + (b.vulnPct || 0) / 100 : 1;
}

/**
 * «Абсолютный ноль»: сек, в которые цель не замахивается вовсе. В отличие от
 * slow (краёт один замах) тут стоит таймер, поэтому на быстрых мобах freeze
 * снимает сразу несколько ударов, а на медленных — ноль-один. Боссы стоят
 * меньше (BOSS_FREEZE_MULT): полный заморозка превращала их урон в опцию.
 */
function freeze(b: { frozenT: number }, secs: number, boss = false) {
  b.frozenT = Math.max(b.frozenT || 0, secs * (boss ? BOSS_FREEZE_MULT : 1));
}

/**
 * Возврат HP от навыка («Кровавый пир»). Отдельный от вампиризма руки: тот
 * считается в heroHit, тут — процент от урона самого навыка.
 */
function healFromSkill(hp: number, maxHp: number, dealt: number, pct: number): number {
  return pct > 0 ? Math.min(maxHp, hp + dealt * pct / 100) : hp;
}

/**
 * «Разгон»: каст снимает часть перезарядки остальных навыков, но только долгих
 * (CDR_MIN_CD). Те же секунды, сброшенные с 5-секундного залпа, удваивали бы темп
 * всего набора, и одна сигнатура тянула бы ветку за себя. Снимается один раз за
 * каст, а авто-касты тика читают КД до применения — тушенный разгоном навык
 * выстрелит в следующем тике, а не каскадом в этом.
 */
function rushCds(cds: Record<string, number>, except: string, secs: number) {
  if (secs <= 0) return;
  for (const id of Object.keys(cds)) {
    if (id === except) continue;
    const def = SKILLS.find(k => k.id === id);
    if (!def || def.cd < CDR_MIN_CD) continue;
    if ((cds[id] || 0) > 0) cds[id] = Math.max(0, (cds[id] || 0) - secs);
  }
}

function runHeroHit(st: GameState, mult: number, skill = false): number {
  const e = st.run.enemy;
  if (!e) return 0;
  const rs = runStats(st);
  if (!skill && !st.procs) st.procs = emptyProcs();
  const ps = skill ? null : st.procs!;
  const isCrit = Math.random() * 100 < rs.crit;
  let dmg = rs.dmg * mult * vulnMult(st.run) * (0.9 + Math.random() * 0.2);
  if (e.boss) dmg *= bossHunterMult(st);
  if (isCrit) dmg *= rs.critDmg / 100;
  const ignore = ps ? shardsIgnore(st, ps) : 0;
  const d = Math.max(1, Math.round(damageToEnemy(dmg, rs, shardsTarget(e, ignore), heroDamageType(st.hero.classId))));
  st.run.enemy = { ...e, hp: e.hp - d };
  if (rs.lifesteal > 0) st.run.hp = Math.min(rs.maxHp, st.run.hp + d * rs.lifesteal / 100);
  if (isCrit) st.totals.crits += 1;
  st.totals.dmgDealt += d;
  runFx(st, fmt(d), isCrit ? "crit" : skill ? "skill" : "dmg");
  if (ps && st.run.enemy) {
    const proc = procOnHit(st, rs, ps, st.run.enemy, vulnMult(st.run));
    if (proc.damage > 0) {
      st.run.enemy = { ...st.run.enemy, hp: st.run.enemy.hp - proc.damage };
      st.totals.dmgDealt += proc.damage;
      runFx(st, fmt(proc.damage), "skill");
      st.run.skillFx = procFxList(st, st.run.skillFx, proc.fired, 62, 30);
    }
    if (proc.freeze > 0 && st.run.enemy) freeze(st.run, proc.freeze, st.run.enemy.boss);
  }
  if (st.run.enemy.hp <= 0) runKill(st);
  return d;
}

/**
 * Зелья в пояс: все источники упираются в POTION_CAP. Иначе лимит обходился
 * крафтом, магазином и наградами (замер: 1 350 зелий на 29-е сутки при поясе
 * в 40), и цена боя в кольце фермы снова оплачивалась из бесконечного кармана.
 */
function givePotions(st: GameState, n: number) {
  const added = Math.max(0, Math.min(POTION_CAP - (st.hero.potions || 0), n));
  st.hero.potions = (st.hero.potions || 0) + added;
  if (added < n) toast(st, `Пояс полон: максимум ${POTION_CAP} зелий`, "warn");
  return added;
}

/**
 * Капля Крови Демона: и в кошелёк, и в вечный счётчик. Метрике Летописи нужен
 * именно счётчик — кошелёк Портал опустошает на каждом забеге, и «накопи 10»
 * откатывалось назад вместо прогресса (замер: blood 0/10 на 30-е сутки).
 */
function gainBlood(st: GameState) {
  st.blood += 1;
  st.totals.blood = (st.totals.blood || 0) + 1;
}

function applyBoost(st: GameState, id: string, label: string, mult: number, seconds: number) {
  st.buffs = st.buffs.filter(x => x.id !== id);
  const buff: Buff = id === "boost_gold"
    ? { id, label, goldMult: mult, t: seconds }
    : { id, label, xpMult: mult, t: seconds };
  st.buffs.push(buff);
  toast(st, `${label} активен 5 минут`, "gem");
}

/* ---- витрина лавки ---- */
function newShop(): ShopS {
  // Соль берём не из Math.random: иначе создание игры сдвигает всю
  // последовательность роллов, и замеры баланса на фиксированных сидах врут.
  return { salt: (Date.now() ^ 0x5f3759df) >>> 0, period: shopPeriod(Date.now()), refresh: 0, bought: [] };
}

/** Ротация сменилась — платные обновления и покупки прошлого набора сгорают. */
function syncShop(s: GameState, now: number): GameState {
  const period = shopPeriod(now);
  const shop = s.shop ?? newShop();
  if (shop.period === period) return s;
  return { ...s, shop: { ...shop, period, refresh: 0, bought: [] } };
}

function shopDraft(s: GameState): GameState {
  return {
    ...s,
    hero: { ...s.hero },
    resources: { ...s.resources },
    totals: { ...s.totals },
    inv: [...s.inv],
    battle: { ...s.battle, log: [...s.battle.log] },
    shop: { ...(s.shop ?? newShop()), bought: [...(s.shop?.bought ?? [])] },
  };
}

/** Карточки витрины на текущий момент: одинаковы при любом числе перезагрузок. */
export function currentShopOffers(s: GameState, now = Date.now()) {
  const shop = s.shop ?? newShop();
  const period = shopPeriod(now);
  const same = shop.period === period;
  const seed = shopSeed(shop.salt, period, same ? shop.refresh : 0);
  return {
    offers: shopOffers(seed, s.zones, s.portalDepth),
    bought: same ? shop.bought : [],
    refresh: same ? shop.refresh : 0,
    period,
  };
}

function runKill(st: GameState) {
  const e = st.run.enemy;
  if (!e) return;
  const rs = runStats(st);
  const gold = Math.round(e.gold * (1 + rs.goldPct / 100));
  st.hero.gold += gold;
  st.totals.goldEarned += gold;
  st.run.goldEarned += gold;
  st.run.enemy = null;
  // Уязвимость привязана к убитой цели: без сброса она дотикает следующую волну.
  st.run.vulnT = 0; st.run.vulnPct = 0;
  st.run.frozenT = 0;
  st.procs = undefined; // горение и осколки не переходят на следующую тварь
  if (rs.lifesteal > 0) st.run.hp = Math.min(rs.maxHp, st.run.hp + rs.maxHp * rs.lifesteal / 100);

  const wasBoss = e.boss;
  if (wasBoss) st.run.bosses += 1;
  gainBattlePass(st, wasBoss ? BP_XP_PER_BOSS : BP_XP_PER_KILL);
  noteBestiaryKill(st, e.key, e.name);

  // --- добыча забега ---
  // Модификаторы Алтаря: каждый мод связки поднимает шанс дропа, «Редкость»
  // добавляет удачи к броску редкости. Кровь и искры не трогаем: это валюта
  // входа и крафта, её рост превратил бы связку в печатный станок.
  const modStacks = Object.values(st.run.mods || {}).reduce((a: number, n: number) => a + (n || 0), 0);
  const dropMult = 1 + RUN_MOD_DROP_PER * modStacks;
  const luckBonus = RUN_MOD_LUCK_PER * (st.run.mods?.rare || 0);
  const giveItem = (it: Item) => {
    st.totals.items += 1;
    if (it.rarity === 4) st.totals.legendaries += 1;
    stashLoot(st, it, "Добыча");
  };
  if (st.run.kind === "portal") {
    // Портал Бездны: щедрый лут, сеты Бездны, шанс крови
    const ilvl = portalIlvl(st.run.depth);
    if (wasBoss) {
      // Красный кусок — событие, а не выдача: бросок на каждого босса. Без удачи
      // босс даёт только шанс крови, зато выпавшая вещь значит что-то. Исключение
      // — первый главарь забега, пока в сете есть незакрытый слот: коллекция не
      // должна висеть на рандоме, но и не обязана сыпаться с каждого босса.
      if ((st.run.bosses === 1 && abyssSlotsMissing(st)) || Math.random() < PORTAL_SET_DROP_CHANCE * dropMult) {
        const piece = abyssPiece(st, ilvl, st.run.wave, luckBonus);
        giveItem(piece);
      }
      if (Math.random() < 0.03 * dropMult) {
        st.uidSeq += 1;
        giveItem(genUniqueItem(st.run.depth, st.hero.classId, st.uidSeq));
      }
      if (Math.random() < portalBloodChance(st.run.depth)) { gainBlood(st); toast(st, "Кровь Демона! Портал зовёт снова", "gem"); }
      // Искры Пустоты: в Портале их добывают, а не покупают. Шанс растёт с глубиной.
      if ((st.daily.portalSparks || 0) < PORTAL_SPARK_DAILY_CAP && Math.random() < portalSparkChance(st.run.depth)) {
        st.resources[SPARK_KEY] = (st.resources[SPARK_KEY] || 0) + 1;
        st.daily = { ...st.daily, portalSparks: (st.daily.portalSparks || 0) + 1 };
        toast(st, `Искра Пустоты! (${st.daily.portalSparks}/${PORTAL_SPARK_DAILY_CAP} за сутки)`, "gem");
      }
    } else if (Math.random() < 0.04 * dropMult) {
      st.uidSeq += 1;
      giveItem(genItem(ilvl, 2, st.hero.classId, rs.luck + luckBonus, st.uidSeq, undefined, st.run.depth));
    }
  } else {
    // Экспедиция: с боссов капают ресурсы зоны этапа (по её индексу), растёт
    // шанс Крови Демона, а экипированный питомец получает опыт забега.
    if (wasBoss) {
      if (st.daily.date !== todayStr()) {
        st.daily = { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [], tickets: PARTY_TICKETS_DAILY, expRuns: 0 };
      }
      const tier = Math.min(Math.max(1, st.run.depth), EXPEDITION_MAX_TIER);
      const def = expeditionDef(tier);
      const zoneRes = ZONE_RESOURCES[def.resourceZone] ?? [];
      for (let i = 0; i < 2 + Math.min(2, tier >> 1); i++) {
        const key = zoneRes[Math.floor(Math.random() * zoneRes.length)];
        if (!key) break;
        const amt = 2 + Math.floor(Math.random() * (2 + tier));
        st.resources[key] = (st.resources[key] || 0) + amt;
        st.daily.resources += amt;
        st.weekly.resources += amt;
      }
      if ((st.daily.expBlood || 0) < EXP_BLOOD_DAILY_CAP && Math.random() < expeditionBloodChance(tier)) {
        gainBlood(st);
        st.daily = { ...st.daily, expBlood: (st.daily.expBlood || 0) + 1 };
        toast(st, `КРОВЬ ДЕМОНА! Ключ к Порталу Бездны (${st.daily.expBlood}/${EXP_BLOOD_DAILY_CAP} за сутки)`, "gem");
      }
      if ((st.daily.expSparks || 0) < EXP_SPARK_DAILY_CAP && Math.random() < expSparkChance(tier)) {
        st.resources[SPARK_KEY] = (st.resources[SPARK_KEY] || 0) + 1;
        st.daily = { ...st.daily, expSparks: (st.daily.expSparks || 0) + 1 };
        toast(st, `Искра Пустоты! (${st.daily.expSparks}/${EXP_SPARK_DAILY_CAP} за сутки)`, "gem");
      }
      const equipped = st.pet?.equipped;
      if (equipped && st.pet.pets[equipped]) {
        const petData = st.pet.pets[equipped];
        st.pet = { ...st.pet, pets: { ...st.pet.pets, [equipped]: { ...petData, xp: petData.xp + expeditionPetXp(tier) } } };
      }
    }
  }

  if (st.run.wave >= RUN_WAVES) { endRun(st, true); return; }
  st.run.wave += 1;
  st.run.enemy = spawnRunEnemy(st.run.wave, st.run.kind, st.run.depth, st.run.mods);
  st.run.heroT = 0;
  st.run.enemyT = 0;
  // Следующая тварь пока только входит: урон по ней в этом же тике не считается
  // (см. RUN_SPAWN_GAP и runTick).
  st.run.spawnT = RUN_SPAWN_GAP;
  if (wasBoss) {
    st.run.hp = Math.min(rs.maxHp, st.run.hp + rs.maxHp * 0.25);
    // Печать архетипа: у каждого забега своя охота — Портал кормит сталью,
    // Экспедиция ветром. Одна попытка на босса, сухой серии — в sigilDry.
    sigilDrop(st, st.run.kind === "portal" ? "portal" : "exp", rs.luck);
    // Дары отменены, но босс обязан что-то отдавать: +5 осколков. Дневная
    // щедрость ограничивает и их — без потолка это 72к осколков за сутки,
    // то есть выкупленный за вечер Алтарь.
    if ((st.daily.expRuns || 0) < EXP_DAILY_FULL) {
      st.shards += 5;
      toast(st, "Босс повержен: +5 осколков бездны", "loot");
    }
  }
}

function runEnemyHit(st: GameState) {
  const e = st.run.enemy;
  if (!e) return;
  const rs = runStats(st);
  if (rs.dodge > 0 && Math.random() * 100 < rs.dodge) return;
  const blocked = rs.block > 0 && Math.random() * 100 < rs.block;
  const mit = enemyDamageReduction(rs, e);
  const taken = Math.max(1, Math.round(e.dmg * (0.9 + Math.random() * 0.2) * (1 - mit) * (blocked ? 0.5 : 1)));
  st.run.hp -= taken;
  runFx(st, `-${fmt(taken)}`, "hurt", 14 + Math.random() * 16, 60 + Math.random() * 10);
  if (st.run.hp <= 0) endRun(st, false);
}

/**
 * Победа в Портале: гарантированный кусок Сета Бездны, шанс вещи сета Атласа и
 * подъём лестницы. Вынесено из подсчёта награды: забег теперь платит и за
 * дистанцию, а за полный проход — дополнительно. Возвращает награду за
 * первопрохождение ступени (0, если ступень уже пройдена).
 */
function portalVictory(st: GameState, depth: number, reached: number): number {
  tally(st, "portal");
  // Финал забега — и есть праздник: свой кусок пройденный Портал отдаёт
  // всегда, а боссы сверху — уже джекпот (PORTAL_SET_DROP_CHANCE).
  const it = abyssPiece(st, portalIlvl(depth), reached);
  st.totals.items += 1;
  if (it.rarity === 4) st.totals.legendaries += 1;
  stashLoot(st, it, "Награда Портала");
  if (Math.random() < 0.08) {
    st.uidSeq += 1;
    st.totals.items += 1;
    st.totals.legendaries += 1;
    stashLoot(st, genUniqueItem(depth, st.hero.classId, st.uidSeq), "Уникальный предмет");
  }
  // сет Атласа (шанс)
  if (Math.random() < 0.5) {
    const pool = allSetPool(depth);
    if (pool.length) {
      const sdef = pool[Math.floor(Math.random() * pool.length)];
      st.uidSeq += 1;
      const sit = genSetItem(sdef.id, portalIlvl(depth), st.hero.classId, st.uidSeq, depth);
      st.totals.items += 1; st.totals.setPieces += 1;
      if (autoSellItem(st, sit)) { /* автопродажа уже выдала золото */ }
      else if (st.inv.length < INV_CAP) {
        st.inv = [...st.inv, sit];
        toast(st, `Сет «${sdef.name}»: ${sit.name}`, "loot");
      } else {
        st.hero.gold += sit.sell;
        st.totals.goldEarned += sit.sell;
        toast(st, `Рюкзак полон: сет продан за ${sit.sell} зол.`, "gold");
      }
    }
  }
  const cleared = st.portalCleared ?? Math.max(0, st.portalDepth - 1);
  const fresh = depth > cleared;
  const record = fresh ? PORTAL_RECORD_GEMS * depth : 0;
  if (record > 0) st.hero.gems += record;
  if (fresh && depth % PORTAL_RECORD_BLOOD_EVERY === 0) gainBlood(st);
  // Первопрохождение ступени — главный источник искр: потолка у него нет,
  // иначе новая глубина не давала бы ничего нового.
  if (fresh) {
    st.resources[SPARK_KEY] = (st.resources[SPARK_KEY] || 0) + PORTAL_SPARK_FIRST_CLEAR;
    toast(st, `Первопрохождение: +${PORTAL_SPARK_FIRST_CLEAR} Искры Пустоты`, "gem");
  }
  st.portalCleared = Math.max(cleared, depth);
  st.portalDepth = Math.max(st.portalDepth, Math.min(PORTAL_MAX_DEPTH, depth + 1));
  return record;
}

function endRun(st: GameState, win: boolean, abandoned = false): GameState {
  const reached = st.run.wave;
  const kind = st.run.kind;
  let shards = 0;
  let record = 0;
  let focus = 0;
  if (kind === "exp") {
    // Этапы Экспедиции щедрее: множители на шарды, золото и опыт за волны.
    const tier = Math.min(Math.max(1, st.run.depth), EXPEDITION_MAX_TIER);
    // Дневной лимит щедрости: до EXP_DAILY_FULL забегов награда полная, дальше
    // мягче. Забег не запрещаем — игрок вправе фармить, но осколки не должны
    // выгорать пачкой за вечер.
    const done = st.daily.expRuns || 0;
    const soft = done >= EXP_DAILY_FULL ? EXP_DAILY_SOFT : 1;
    st.daily = { ...st.daily, expRuns: done + 1 };
    st.weekly = { ...st.weekly, expRuns: (st.weekly.expRuns ?? 0) + 1 };
    if (done === EXP_DAILY_FULL) {
      toast(st, `Дневная щедрость экспедиций исчерпана: дальше награды ×${EXP_DAILY_SOFT}`, "warn");
    }
    const base = shardReward(reached, st.run.bosses, win);
    shards = Math.round(base * expeditionShardMult(tier) * (abandoned ? 0.5 : 1) * soft);
    st.shards += shards;
    const goldBonus = Math.round(st.run.goldEarned * (expeditionGoldMult(tier) - 1) * soft);
    if (goldBonus > 0 && !abandoned) { st.hero.gold += goldBonus; st.totals.goldEarned += goldBonus; }
    const xpBonus = Math.round(reached * 12 * expeditionXpMult(tier) * (win ? 1 : 0.3) * (abandoned ? 0.5 : 1) * soft);
    if (xpBonus > 0) gainXp(st, xpBonus, true);
    // Победа открывает следующий этап (лестница I..VIII).
    if (win && !abandoned && tier >= st.expeditionDepth && tier < EXPEDITION_MAX_TIER) {
      st.expeditionDepth = tier + 1;
      const def = expeditionDef(st.expeditionDepth);
      toast(st, `Открыт этап Экспедиции ${def.roman}: руна крафтится в Мастерской`, "gem");
    }
  } else {
    // Портал платит за дистанцию, а не только за финал. Прежнее правило («чистая
    // победа или ноль») делало спуск выше держателя убытком: забег обрывается на
    // 10–13 волне, Кровь уже потрачена, и возвращаться приходится фармовать
    // ступени, которые ничего не значат.
    if (st.daily.date !== todayStr()) {
      st.daily = { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [], tickets: PARTY_TICKETS_DAILY, expRuns: 0 };
    }
    const depth = Math.min(Math.max(1, st.run.depth), PORTAL_MAX_DEPTH);
    const ratio = Math.min(1, reached / RUN_WAVES);
    const pay = win ? 1 : ratio * (abandoned ? PORTAL_RETREAT_PAY : PORTAL_DEATH_PAY);
    const base = Math.round((12 + depth * 3) * pay);
    // Фокус дня: первый завершённый забег на выделенной ступени удваивает плату
    // за дистанцию. Снимается по дате, а не по ступени, поэтому поднятие
    // лестницы в течение суток не переигрывает выплату и не превращает фокус в
    // ежедневную ферму. Премия за давление (осколки) под удвоение не попадает:
    // осколки кормят Алтарь навсегда, и дневная надбавка вернула бы кривую
    // осколков к тому уровню, который только что порезали.
    const focusReady = base > 0 && depth === portalFocusDepth(st.portalDepth, todayStr())
      && st.daily.portalFocusDate !== todayStr();
    const remaining = Math.max(0, PORTAL_GEM_DAILY_CAP - (st.daily.portalGems || 0));
    const basePaid = Math.min(base, remaining);
    focus = focusReady ? Math.min(base * (PORTAL_FOCUS_PAY - 1), remaining - basePaid) : 0;
    st.hero.gems += basePaid + focus;
    st.daily = { ...st.daily, portalGems: (st.daily.portalGems || 0) + basePaid + focus };
    if (focus > 0) st.daily.portalFocusDate = todayStr();
    // Осколки зависят от тира и пройденной дистанции, но не от экипировки героя.
    shards = Math.round(lootTier(depth) * PORTAL_TIER_SHARDS * ratio);
    if (shards > 0) st.shards += shards;
    if (win) record = portalVictory(st, depth, reached);
  }
  if (win) st.totals.runWins = (st.totals.runWins || 0) + 1;
  st.bestWave = Math.max(st.bestWave, reached);
  st.run = { ...st.run, active: false, enemy: null };
  if (focus > 0) toast(st, `Фокус Бездны: кристаллы ×${PORTAL_FOCUS_PAY} (+${focus})`, "gem");
  st.modal = { t: "runover", wave: reached, shards, win, fled: abandoned, record, focus };
  const label = kind === "portal" ? "Портал" : "Экспедиция";
  toast(st, win ? `${label} пройден! Бездна впечатлена` : `${label} оборвался на волне ${reached}`, win ? "gem" : "warn");
  return st;
}

/** Все рецепты Мастерской: базовые + руны экспедиции (ключи к этапам). */
export const allCraftRecipes = () => [...CRAFT_RECIPES, ...EXPEDITION_RUNE_RECIPES];

/* =============== helpers =============== */
function toast(st: GameState, text: string, kind: "info" | "gold" | "loot" | "warn" | "gem" = "info") {
  st.toastSeq += 1;
  st.toasts = [...st.toasts.slice(-2), { id: st.toastSeq, text, kind }];
}
function pushLog(st: GameState, msg: string) {
  st.battle.log = [msg, ...st.battle.log].slice(0, 6);
}
function pushFx(st: GameState, text: string, kind: Fx["kind"], x: number, y: number) {
  st.fxSeq += 1;
  st.battle.fx = [{ id: st.fxSeq, text, kind, x, y, life: 0.95 }, ...st.battle.fx].slice(0, 16);
}

function pushSkillFx(st: GameState, def: SkillDef, target: { x?: number; y?: number } = {}) {
  st.fxSeq += 1;
  const fx: SkillFx = {
    id: st.fxSeq,
    name: def.name,
    icon: def.icon,
    path: def.path ?? null,
    effect: def.effect,
    motion: skillMotion(def),
    skill: def.id,
    x: target.x ?? 80,
    y: target.y ?? 46,
    life: 1.2,
  };
  st.battle.skillFx = [fx, ...st.battle.skillFx].slice(0, 4);
}

/** Что упало в снаряде прока: тема, подпись на плашке и имя навыка-носителя. */
type ProcShot = { name: string; icon: string; effect: SkillFx["effect"]; skill: string };

/**
 * Снаряды сработавших проков: «Тлеющий шар» и «Ледяные осколки» идут тем же
 * каналом, что и каст, — иначе пассивка выглядит как ещё один удар руки, а их
 * урон на ферме и в Бездне ничем не подписан.
 */
function procFxList(st: GameState, prev: SkillFx[], shots: ProcShot[], x: number, y: number): SkillFx[] {
  let out = prev;
  for (const s of shots) {
    st.fxSeq += 1;
    out = [{
      id: st.fxSeq,
      name: s.name,
      icon: s.icon,
      path: null,
      effect: s.effect,
      motion: "strike" as const,
      skill: s.skill,
      proc: true,
      x: x + Math.random() * 10,
      y: y + Math.random() * 10,
      life: 1.0,
    }, ...out].slice(0, 4);
  }
  return out;
}

/** Числа урона в забеге: тот же канал, что на ферме, иначе Портал — немой экран. */
function runFx(st: GameState, text: string, kind: Fx["kind"], x?: number, y?: number) {
  st.fxSeq += 1;
  st.run.fx = [{
    id: st.fxSeq, text, kind,
    x: x ?? 34 + Math.random() * 34,
    y: y ?? 24 + Math.random() * 26,
    life: 0.95,
  }, ...st.run.fx].slice(0, 14);
}

function runSkillFx(st: GameState, def: SkillDef) {
  st.fxSeq += 1;
  st.run.skillFx = [{
    id: st.fxSeq,
    name: def.name,
    icon: def.icon,
    path: def.path ?? null,
    effect: def.effect,
    motion: skillMotion(def),
    skill: def.id,
    x: 80,
    y: 46,
    life: 1.2,
  }, ...st.run.skillFx].slice(0, 4);
}

function gainXp(st: GameState, xp: number, silent = false) {
  if (!Number.isFinite(xp) || xp <= 0) return;
  st.hero.xp += xp;
  const beforeLevel = st.hero.level;
  let leveled = false;
  // Потолок проходов вместо голого while: сейв с неподъёмным опытом (или NaN в
  // множителе) иначе загоняет цикл в бесконечность и вешает вкладку навсегда.
  for (let guard = 0; guard < 1000 && st.hero.xp >= xpNeed(st.hero.level); guard++) {
    if (st.hero.level >= MAX_HERO_LEVEL) break;
    st.hero.xp -= xpNeed(st.hero.level);
    st.hero.level += 1;
    st.hero.skillPoints += 1;
    leveled = true;
  }
  if (st.hero.level >= MAX_HERO_LEVEL && st.hero.xp > 0) {
    // Уровень больше не растёт — и это не «опыт в никуда»: излишек идёт в Путь,
    // то есть в вечные очки Атласа. Пока герой не дошёл до потолка, копить нельзя.
    st.pathXp += st.hero.xp;
    st.hero.xp = 0;
  }
  if (leveled) {
    // Эксклюзив пути получает ранг вытесненного скилла не только при выборе пути
    // (CHOOSE_PATH), но и на том уровне, где он наконец открылся: иначе пиромант,
    // вложившийся в «Ледяной раскол» до 24-го, на 24-м получил бы «Жаровню» 1-го
    // ранга и потерял вложения ровно в момент перехода.
    for (const def of skillsFor(st.hero.classId, st.path)) {
      if (!def.path || !def.replaces || st.skills[def.id]) continue;
      if (st.hero.level < def.unlockLevel || beforeLevel >= def.unlockLevel) continue;
      st.skills = { ...st.skills, [def.id]: Math.max(1, st.skills[def.replaces] || 1) };
    }
    st.hero.hp = getStats(st).maxHp;
    if (!silent) {
      if (!st.modal) st.modal = { t: "levelup", level: st.hero.level };
      toast(st, `Уровень ${st.hero.level}! +1 очко навыков`, "gem");
      pushLog(st, `Уровень ${st.hero.level}. Мир содрогнулся (немного)`);
      // Замок сам не виден: игрок листает «Ещё» ради известного, а не ради нового.
      const opened = newFeatureUnlocks(beforeLevel, st.hero.level).filter(id => !st.campaign?.opened?.includes(id));
      if (opened.length) {
        toast(st, `Открылось: ${opened.map(id => FEATURE_NAMES[id] || id).join(", ")}`, "gem");
      }
    }
  }
}

/** Бонус таланта «Охотник на боссов»: +2% урона по боссам за ранг (оба режима). */
const bossHunterMult = (st: GameState) =>
  1 + (st.prestige?.talents?.boss_damage || 0) * 0.02;

/** Возвращает нанесённый урон (0, если цели нет) — нужно навыкам с «вампиром». */
/**
 * Урон руки по цели. `skill` — это удар навыка: крит всё так же краснеет, но
 * без крита число синий, а не белое. Иначе «Огненный шар» и замах оружием
 * выглядят одинаково, и по цифрам не разобрать, кто снял полосу здоровья.
 */
/* =============== проки: общие навыки, ушедшие в пассивки =============== */
export const emptyProcs = (): ProcState => ({ shardsT: 0, burnT: 0, burnPct: 0, burnAcc: 0 });

/** Проки героя: навык, его пассивка и ранг. Пусто, пока путь не выбран. */
export function heroProcs(s: GameState): { id: string; proc: SkillProcDef; lvl: number }[] {
  const out: { id: string; proc: SkillProcDef; lvl: number }[] = [];
  for (const { skill, proc } of procsFor(s.hero.classId, s.path)) {
    if (s.hero.level < skill.unlockLevel) continue;
    out.push({ id: skill.id, proc, lvl: s.skills[skill.id] || 1 });
  }
  return out;
}

/** Доля защиты и сопротивления, которую игнорирует этот удар автоатаки (0..1). */
export function shardsIgnore(s: GameState, ps: ProcState, stats?: Stats): number {
  if (ps.shardsT <= 0) return 0;
  const entry = heroProcs(s).find(p => p.proc.kind === "shards");
  if (!entry?.proc.shardsChance || !entry.proc.shardsIgnore) return 0;
  const st = stats ?? getStats(s);
  // Кап 70% стоит в самой таблице проков — «Скол» не имеет права его пробить.
  const depth = Math.min(70, entry.proc.shardsIgnore(entry.lvl) * (1 + st.shardsPct / 100));
  return Math.random() * 100 < entry.proc.shardsChance(entry.lvl) * (1 + st.procChancePct / 100) ? depth / 100 : 0;
}

/** Цель для удара автоатаки с учётом игнора защиты: прок не ломает формулу, он режет вход. */
export function shardsTarget<T extends Pick<Enemy, "armor" | "resist" | "lvl">>(enemy: T, ignore: number): T {
  if (ignore <= 0) return enemy;
  return { ...enemy, armor: (enemy.armor ?? 0) * (1 - ignore), resist: (enemy.resist ?? 0) * (1 - ignore) };
}

/** Что сработало на этом ударе автоатаки: доп. урон и оцепенение. */
export function procOnHit(
  s: GameState, stats: Stats, ps: ProcState, enemy: Enemy | null, vuln: number,
  castMult = autoCastMult(stats), rollCrit = true,
): { damage: number; freeze: number; fired: ProcShot[] } {
  let damage = 0;
  let freezeSec = 0;
  const fired: ProcShot[] = [];
  if (!enemy) return { damage, freeze: freezeSec, fired };
  // «Тление» крутит шанс, «Дикое пламя» — силу; горение получает силу сразу,
  // иначе узел ветки продавал бы только половину ветки.
  const procChance = 1 + stats.procChancePct / 100;
  const procPower = 1 + stats.procPowerPct / 100;
  for (const { id, proc, lvl } of heroProcs(s)) {
    if (Math.random() * 100 >= proc.chance(lvl) * procChance) continue;
    if (proc.kind === "burn") {
      ps.burnT = proc.burnDur ?? 6;
      // Горение тоже кормят ранг и усиление навыка — как и любой другой прок.
      ps.burnPct = Math.max(ps.burnPct, (proc.burnPct?.(lvl) ?? 0) * skillDamageMult(s, stats, id) * procPower);
      continue;
    }
    const isCrit = rollCrit && Math.random() * 100 < stats.crit;
    // Та же нормализация, что у авто-каста: база делится на матожидание крита,
    // поэтому прок в среднем равен касту, а не «касту плюс крит».
    let raw = stats.dmg * (proc.mult?.(lvl) ?? 0) * skillDamageMult(s, stats, id) * procPower * vuln * castMult;
    if (isCrit) raw *= stats.critDmg / 100;
    damage += Math.max(1, Math.round(damageToEnemy(raw, stats, enemy, heroDamageType(s.hero.classId))));
    if (proc.kind === "shards") ps.shardsT = proc.shardsDur ?? 5;
    if (proc.kind === "frost") freezeSec = Math.max(freezeSec, proc.freeze?.(lvl) ?? 0);
    // Мгновенный прок — это отдельный снаряд: без него «Ледяные осколки»
    // приходят просто ещё одной цифрой, и непонятно, что сняло полосу.
    fired.push({ name: proc.name, icon: proc.icon, effect: proc.effect, skill: `${id}:proc` });
  }
  return { damage, freeze: freezeSec, fired };
}

/** Тик проков: окно осколков тает, горение наносит урон. Дробный остаток копится. */
export function procTick(stats: Stats, ps: ProcState, enemy: Enemy | null, dt: number, vuln: number, classId: ClassId): number {
  if (ps.shardsT > 0) ps.shardsT = Math.max(0, ps.shardsT - dt);
  if (ps.burnT <= 0 || !enemy) return 0;
  ps.burnT = Math.max(0, ps.burnT - dt);
  if (ps.burnT <= 0) ps.burnPct = 0;
  ps.burnAcc += damageToEnemy(stats.dmg * ps.burnPct / 100 * dt * vuln, stats, enemy, heroDamageType(classId));
  const whole = Math.floor(ps.burnAcc);
  ps.burnAcc -= whole;
  return whole;
}

/** Ожидаемый урон проков в секунду — для оценок ДПС (гильд-босс, пати, интерфейс). */
export function procDps(s: GameState, stats: Stats): number {
  let dps = 0;
  const procChance = 1 + stats.procChancePct / 100;
  const procPower = 1 + stats.procPowerPct / 100;
  for (const { id, proc, lvl } of heroProcs(s)) {
    const rate = stats.as * proc.chance(lvl) * procChance / 100;
    const skillMult = skillDamageMult(s, stats, id) * procPower;
    if (proc.kind === "burn") {
      const uptime = Math.min(1, rate * (proc.burnDur ?? 6));
      dps += uptime * stats.dmg * (proc.burnPct?.(lvl) ?? 0) * skillMult / 100;
    } else {
      dps += rate * stats.dmg * (proc.mult?.(lvl) ?? 0) * skillMult * AUTO_CAST_MULT;
    }
  }
  return dps;
}

function heroHit(st: GameState, stats: Stats, mult: number, skill = false): number {
  const e = st.battle.enemy;
  if (!e) return 0;
  // Проки срабатывают только на руке: кнопка навыка и авто-каст бьют сами по себе.
  if (!skill && !st.procs) st.procs = emptyProcs();
  const ps = skill ? null : st.procs!;
  const isCrit = Math.random() * 100 < stats.crit;
  let dmg = stats.dmg * mult * (0.9 + Math.random() * 0.2);
  if (e.boss) dmg *= bossHunterMult(st);
  if (isCrit) {
    dmg *= stats.critDmg / 100;
    st.battle.combo += 1; // увеличиваем комбо при крите
    if (st.battle.combo >= 3 && Math.random() < 0.3) {
      // шанс показать комбо-эффект при 3+ критах подряд
      pushFx(st, `x${st.battle.combo}!`, "combo", 50, 15);
    }
  } else {
    st.battle.combo = 0; // сброс комбо при не-крите
  }
  const ignore = ps ? shardsIgnore(st, ps) : 0;
  const d = Math.max(1, Math.round(damageToEnemy(dmg * vulnMult(st.battle), stats, shardsTarget(e, ignore), heroDamageType(st.hero.classId))));
  st.battle.enemy = { ...e, hp: e.hp - d };
  if (stats.lifesteal > 0) st.hero.hp = Math.min(stats.maxHp, st.hero.hp + d * stats.lifesteal / 100);
  pushFx(st, fmt(d), isCrit ? "crit" : skill ? "skill" : "dmg",
    skill ? 56 + Math.random() * 22 : 28 + Math.random() * 44, 22 + Math.random() * 30);
  if (isCrit) st.totals.crits += 1;
  st.totals.dmgDealt += d;
  if (ps && st.battle.enemy) {
    const proc = procOnHit(st, stats, ps, st.battle.enemy, vulnMult(st.battle));
    if (proc.damage > 0) {
      st.battle.enemy = { ...st.battle.enemy, hp: st.battle.enemy.hp - proc.damage };
      st.totals.dmgDealt += proc.damage;
      pushFx(st, fmt(proc.damage), "skill", 58 + Math.random() * 20, 20 + Math.random() * 28);
      st.battle.skillFx = procFxList(st, st.battle.skillFx, proc.fired, 62, 30);
    }
    if (proc.freeze > 0 && st.battle.enemy) freeze(st.battle, proc.freeze, st.battle.enemy.boss);
  }
  if (st.battle.enemy.hp <= 0) killEnemy(st, stats);
  return d;
}

/** Добавить дроп в инвентарь (или автопродажа/продажа при полном рюкзаке). */
function giveItemDrop(st: GameState, it: Item) {
  st.totals.items += 1;
  if (it.rarity === 4) st.totals.legendaries += 1;
  if (autoSellItem(st, it)) {
    return;
  }
  if (st.inv.length >= INV_CAP) {
    st.hero.gold += it.sell;
    st.totals.goldEarned += it.sell;
    pushLog(st, `Рюкзак полон: «${it.name}» продан за ${it.sell} зол.`);
  } else {
    st.inv = [...st.inv, it];
    toast(st, `Добыча: ${it.name}`, "loot");
  }
}

/**
 * Бросок пулов дропа для источника (настраивается в админке: «где падает и с каким %»).
 * Приоритет источников: конкретный враг/босс -> зона -> глобально.
 * Каждая запись имеет свой шанс (0..100); максимум один предмет из пула за убийство.
 */
function rollPoolItem(st: GameState, zone: number, wave: number, boss: boolean, enemyKey: string): Item | null {
  const pools = getDropPools();
  if (!pools.length) return null;
  const classId = st.hero.classId;
  const exact = boss ? `boss:${enemyKey}` : `enemy:${enemyKey}`;
  const zoneKey = `zone:${zone}`;
  const groups: string[] = [exact, zoneKey, "global"];
  for (const src of groups) {
    for (const en of pools) {
      if (en.source !== src) continue;
      if (Math.random() * 100 >= en.chance) continue;
      const ilvl = Math.max(1, autoIlvl(zone, wave, boss) + en.ilvlDelta);
      // Это сет (встроенный или кастомный)?
      if (SETS.some(x => x.id === en.contentId) || getCustomSetById(en.contentId)) {
        st.uidSeq += 1;
        return genSetItem(en.contentId, ilvl, classId, st.uidSeq);
      }
      // Это кастомный предмет из админки?
      const cIt = getCustomItemById(en.contentId);
      if (cIt) {
        st.uidSeq += 1;
        return clampItemAffixes({ ...cIt, uid: st.uidSeq, ilvl: Math.min(80, ilvl), lootDepth: undefined, abyss: false, gearVersion: GEAR_VERSION });
      }
      // Неизвестный контент — пропускаем запись.
    }
  }
  return null;
}

/** Сухая серия дропов источника (pity): верхняя ступень капа обнуляет счётчик. */
function noteDry(st: GameState, cap: number, rarity: number) {
  if (!pityLimit(cap)) return;
  const key = String(cap);
  st.dry = { ...(st.dry ?? {}), [key]: rarity >= cap - 1 ? 0 : (st.dry?.[key] ?? 0) + 1 };
}

function dropItem(st: GameState, stats: Stats, boss: boolean) {
  // Тир похода поднимает айлвл дропа: это и есть причина уходить глубже, потому
  // что золото за убийство растёт медленнее, чем длится бой.
  const ilvl = autoIlvl(st.battle.zone, st.battle.wave, boss) + raidMods(raidTier(st)).ilvl;
  st.uidSeq += 1;
  const cap = boss ? RARITY_SOURCE_CAP.boss : RARITY_SOURCE_CAP.trash;
  // Кастомный предмет из админки (своим шансом drop_chance), если повезло.
  const customIt = getCustomItems().length ? rollCustomItem(st.uidSeq) : null;
  const it = customIt ? clampItemAffixes({ ...customIt, ilvl: Math.min(80, ilvl), lootDepth: undefined, abyss: false, gearVersion: GEAR_VERSION })
    : genItem(ilvl, boss ? 1 : 0, st.hero.classId, stats.luck, st.uidSeq, undefined, undefined, cap, st.dry?.[String(cap)] ?? 0);
  noteDry(st, cap, it.rarity);
  giveItemDrop(st, it);
}

// Начисляет очки сезонного ивента за игровую активность.
function gainSeasonal(st: GameState, metric: SeasonalEventDef["metric"], units: number): void {
  const ev = activeSeasonalEvent();
  if (!ev || ev.metric !== metric || units <= 0) return;
  // если у игрока ивент не совпадает (старый/новый месяц) — сбрасываем прогресс
  if (st.seasonal.id !== ev.id) st.seasonal = { id: ev.id, points: 0, claimed: [] };
  st.seasonal = { ...st.seasonal, points: st.seasonal.points + units / ev.perPoint };
}

// Опыт Боевого пропуска капает с убийств. Раньше bp.xp не рос никогда, поэтому
// премиум за 499 💎 не открывал ни одной награды.
function gainBattlePass(st: GameState, xp: number): void {
  const bp = st.battlePass;
  if (xp <= 0) return;
  if (bp.level >= BATTLE_PASS_CONFIG.maxLevel) {
    if (bp.xp !== 0) st.battlePass = { ...bp, xp: 0 };
    return;
  }
  let level = bp.level;
  let pool = bp.xp + xp;
  while (level < BATTLE_PASS_CONFIG.maxLevel && pool >= battlePassXpNeed(level)) {
    pool -= battlePassXpNeed(level);
    level += 1;
  }
  st.battlePass = { ...bp, level, xp: level >= BATTLE_PASS_CONFIG.maxLevel ? 0 : pool };
}

// Сезон обязан заканчиваться: с seasonEnd = 0 интерфейс показывал «0 дн.», а
// прогресс не сбрасывался никогда.
export function rollBattlePassSeason(st: GameState): void {
  const bp = st.battlePass;
  const now = Date.now();
  const next = now + BATTLE_PASS_CONFIG.seasonDurationDays * 86400000;
  if (!bp.seasonEnd) { st.battlePass = { ...bp, seasonEnd: next }; return; }
  if (now < bp.seasonEnd) return;
  st.battlePass = { season: bp.season + 1, level: 1, xp: 0, premium: false, seasonEnd: next, claimedFree: [], claimedPremium: [] };
}

// Убийство заводит или пополняет запись бестиария. Бонусы коллекции
// пересчитываются только на новом виде: счётчик убийств растёт каждый тик,
// и прогонять пороги на каждом трупе было бы расточительно.
function noteBestiaryKill(st: GameState, key: string, name: string): void {
  const prev = st.bestiary.entries[key];
  const entry: BestiaryEntry = prev
    ? { ...prev, kills: prev.kills + 1 }
    : { key, name, kills: 1, firstSeen: Date.now(), discovered: true, claimed: false };
  const entries = { ...st.bestiary.entries, [key]: entry };
  if (prev?.discovered) { st.bestiary = { ...st.bestiary, entries }; return; }
  const unique = Object.values(entries).filter(e => e.discovered).length;
  const collectionBonus: Partial<Record<StatKey, number>> = {};
  for (const b of BESTIARY_BONUSES) {
    if (unique < b.threshold) continue;
    for (const [stat, value] of Object.entries(b.bonus)) {
      const k = stat as StatKey;
      collectionBonus[k] = (collectionBonus[k] || 0) + value;
    }
  }
  st.bestiary = { entries, collectionBonus };
}

function killEnemy(st: GameState, stats: Stats) {
  const e = st.battle.enemy;
  if (!e) return;
  st.battle.enemy = null;
  st.procs = undefined; // горение и осколки не переходят на следующую тварь
  st.totals.kills += 1;
  st.battle.combo = 0; // сброс комбо после убийства
  st.daily.kills += 1;
  st.weekly.kills += 1;
  gainSeasonal(st, "kills", 1);
  gainBattlePass(st, e.boss ? BP_XP_PER_BOSS : BP_XP_PER_KILL);
  noteBestiaryKill(st, e.key, e.name);
  noteChainKill(st, e.key);
  if (e.boss) { st.totals.bosses += 1; st.daily.bosses += 1; st.weekly.bosses += 1; gainSeasonal(st, "bosses", 1); }

  const gold = Math.round(e.gold * (1 + stats.goldPct / 100));
  st.hero.gold += gold;
  st.totals.goldEarned += gold;
  st.daily.gold += gold;
  st.weekly.gold += gold;
  gainSeasonal(st, "gold", gold);
  pushFx(st, `+${fmt(gold)}`, "gold", 40 + Math.random() * 20, 55);
  // После ZONE_FULL_CLEARS полных проходов зона становится фермой лута, а не
  // источником опыта: иначе «стойка» на последней волне качает героя вечно
  // (замер: 83-й уровень в первые сутки и бесконечный счётчик волны).
  const replay = (st.zoneClears?.[st.battle.zone] || 0) >= ZONE_FULL_CLEARS ? ZONE_REPLAY_XP : 1;
  // Плюс доля за разницу уровней: свою зону герой перерастает за несколько
  // уровней, и дальше она качает лишь в остатке (пол — XP_LEVEL_FLOOR).
  const cut = xpLevelCut(st.hero.level, e.lvl ?? mobLevel(st.battle.zone, st.battle.wave, raidTier(st)));
  gainXp(st, Math.max(1, Math.round(e.xp * (1 + stats.xpPct / 100) * replay * cut)));

  const b = getBalance();
  if (Math.random() < b.potionChance && st.hero.potions < POTION_CAP) { st.hero.potions += 1; pushLog(st, "С врага шлёпнулось зелье"); }
  // Ресурсы крафта: каждая зона даёт свои ресурсы (стимул сидеть в старых зонах).
  const zoneRes = ZONE_RESOURCES[st.battle.zone] ?? [];
  if (zoneRes.length) {
    const gained: string[] = [];
    let gainedTotal = 0;
    const count = e.boss ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const key = zoneRes[Math.floor(Math.random() * zoneRes.length)];
      const amt = 1 + Math.floor(Math.random() * (e.boss ? 3 : 2));
      st.resources[key] = (st.resources[key] || 0) + amt;
      gainedTotal += amt;
      gained.push(`${amt}× ${key}`);
    }
    st.daily.resources += gainedTotal;
    st.weekly.resources += gainedTotal;
    gainSeasonal(st, "resources", gainedTotal);
    if (gained.length) pushLog(st, `Ресурсы: ${gained.join(", ")}`);
  }
  // Дроп камней заточки: эпические и легендарные — только в Бездне (зоны 4+).
  // Чем глубже зона и выше волна, тем выше шанс.
  if (st.battle.zone >= 4) {
    const depth = (st.battle.zone - 4) + st.battle.wave / 20;
    const epicChance = Math.min(0.02 + depth * 0.004, 0.10);
    const legChance = Math.min(0.004 + depth * 0.001, 0.03);
    if (Math.random() < legChance) {
      st.resources.stone_legendary = (st.resources.stone_legendary || 0) + 1;
      pushLog(st, "Из глубин Бездны выпал Легендарный камень заточки!");
    } else if (Math.random() < epicChance) {
      st.resources.stone_epic = (st.resources.stone_epic || 0) + 1;
      pushLog(st, "Из глубин Бездны выпал Эпический камень заточки!");
    }
  }
  // Искры Пустоты: в обычном мире — редкость, в Бездне — вдвое чаще. Удачу
  // сюда не вешаем: иначе сборка «на удачу» превращала бы редкий ресурс в фарм.
  const sparkChance = (e.boss ? FARM_SPARK_BOSS_CHANCE : FARM_SPARK_CHANCE)
    * (st.battle.zone >= ABYSS_ZONE ? FARM_SPARK_ABYSS_MULT : 1);
  if ((st.daily.sparkFarm || 0) < FARM_SPARK_DAILY_CAP && Math.random() < sparkChance) {
    st.resources[SPARK_KEY] = (st.resources[SPARK_KEY] || 0) + 1;
    st.daily = { ...st.daily, sparkFarm: (st.daily.sparkFarm || 0) + 1 };
    toast(st, `Искра Пустоты! (${st.daily.sparkFarm}/${FARM_SPARK_DAILY_CAP} за сутки)`, "gem");
  }
  // Пулы дропа (настраиваются в админке): свой шанс на каждое убийство источника.
  const poolIt = rollPoolItem(st, st.battle.zone, st.battle.wave, e.boss, e.key);
  if (poolIt) giveItemDrop(st, poolIt);
  // Обычный дроп. Удача — множитель, а не прибавка в процентные пункты:
  // иначе 40 удачи из Атласа превращали 34% в 74% и обесценивали весь остальной
  // лут-пайплайн, а 100 удачи делали дроп гарантированным.
  const luckMult = 1 + Math.min(400, stats.luck) / 100;
  const dropChance = e.boss
    ? Math.min(1, b.bossDropChance * luckMult)
    : Math.min(0.85, b.dropBaseChance * luckMult);
  if (Math.random() < dropChance) dropItem(st, stats, e.boss);
  if (e.boss && Math.random() < b.bossExtraChance) dropItem(st, stats, true);

  pushLog(st, KILL_PHRASES[Math.floor(Math.random() * KILL_PHRASES.length)].replace("{e}", e.name));

  if (e.boss) {
    // Зачётный проход зоны — один в сутки. Автобой убивает зонного босса ~3 800
    // раз в день (кольцо фермы смыкает каждую 10-ю волну главарём), и без этого
    // ограничения девять зон кампании открывались к концу первого дня. Теперь
    // зона = ещё один игровой день, а ZONE_FULL_CLEARS означает «три дня в
    // зоне», а не «три минуты».
    const countedToday = (st.daily?.clears || []).includes(st.battle.zone);
    if (!countedToday) {
      st.zoneClears = { ...st.zoneClears, [st.battle.zone]: (st.zoneClears?.[st.battle.zone] || 0) + 1 };
      st.daily = { ...st.daily, clears: [...(st.daily?.clears || []), st.battle.zone] };
    }
    st.battle.bossLocked = false; // босс повержен — блокировка снята
    if (!st.bossDone[st.battle.zone]) {
      // Разовый трофей за первого зонного босса. Без него Алтарь и Портал
      // были недостижимы для тех, кто не спамит экспедиции: 24 часа простоя
      // давали ровно 0 осколков и 0 крови.
      // «Разовый» — за всю жизнь аккаунта, а не за цикл: престиж сбрасывает
      // bossDone, и на каждом круге капало бы 3360 осколков заново
      // (замер: 11М осколков и макс. Алтарь за первые сутки).
      if (!(st.trophies || []).includes(st.battle.zone)) {
        const gain = 60 + st.battle.zone * 40;
        st.shards += gain;
        gainBlood(st);
        st.trophies = [...st.trophies, st.battle.zone];
        toast(st, `Трофей с босса: +${gain} осколков бездны и капля Крови Демона`, "loot");
      }
      st.bossDone = [...st.bossDone];
      st.bossDone[st.battle.zone] = true;
    } else {
      // Повторный проход зоны — ежедневный доход Алтаря и Портала. Без него обе
      // лестницы умирают вместе с разовыми трофеями (замер: 20-160 осколков в
      // сутки и 9 капель крови за неделю, глубина Портала навсегда «1»).
      // Суточные лимиты нужны, потому что автобой убивает босса ~900 раз в сутки.
      const left = FARM_SHARD_DAILY_CAP - (st.daily.shardFarm || 0);
      if (left > 0) {
        const gain = Math.min(left, 2 + st.battle.zone);
        st.shards += gain;
        st.daily = { ...st.daily, shardFarm: (st.daily.shardFarm || 0) + gain };
      }
      if ((st.daily.bloodFarm || 0) < BLOOD_DAILY_CAP && Math.random() < FARM_BLOOD_CHANCE) {
        gainBlood(st);
        st.daily = { ...st.daily, bloodFarm: (st.daily.bloodFarm || 0) + 1 };
        toast(st, `Кровь Демона со стражи зоны (${st.daily.bloodFarm}/${BLOOD_DAILY_CAP} за сутки)`, "gem");
      }
    }
    syncCampaignReach(st);
    raidBossKill(st, stats.luck);
  }

  // Ферма — кольцо (FARM_LOOP_*): после верхнего края счётчик возвращается на
  // 11-ю волну. Дальше «глубины» нет ни в награде (она считается по полосе из
  // десяти волн), ни в смысле: без потолка волна уезжала за 13 000 (замер).
  const loopEnd = ZONES[st.battle.zone].endless ? FARM_LOOP_END_ABYSS : FARM_LOOP_END;
  // Волна, на которой герой недавно падал, всё-таки пройдена: «застревание» снято,
  // отлёжка возвращается к базовой 3 с.
  if (st.battle.deathStreak && st.battle.deathWave && st.battle.wave >= st.battle.deathWave) {
    st.battle.deathStreak = 0;
    st.battle.deathWave = 0;
  }
  st.battle.wave = st.battle.wave >= loopEnd ? FARM_LOOP_START : st.battle.wave + 1;
  st.totals.maxWave = Math.max(st.totals.maxWave, st.battle.zone * 10 + st.battle.wave);
  st.battle.enemyT = 0;
  st.battle.vulnT = 0;
  st.battle.vulnPct = 0;
  st.battle.frozenT = 0;
  st.battle.enemy = spawnEnemy(st.battle.zone, st.battle.wave, st.battle.bossLocked, raidTier(st));
  // Граница волны, как в забеге: тварь входит под плашку «ВОЛНА N» и за паузу
  // не замахивается (гейт по spawnT в farmTick); герой долбит сразу.
  st.battle.spawnT = FARM_SPAWN_GAP;
}

function enemyHit(st: GameState, stats: Stats) {
  const e = st.battle.enemy;
  if (!e || st.battle.paused) return;
  if (stats.dodge > 0 && Math.random() * 100 < stats.dodge) {
    pushFx(st, "УКЛОН!", "hurt", 18 + Math.random() * 24, 62 + Math.random() * 12);
    return;
  }
  const blocked = stats.block > 0 && Math.random() * 100 < stats.block;
  if (blocked) pushFx(st, "БЛОК!", "hurt", 10 + Math.random() * 10, 58 + Math.random() * 8);
  const taken = Math.max(1, Math.round(e.dmg * (0.9 + Math.random() * 0.2)
    * (1 - enemyDamageReduction(stats, e)) * (blocked ? 0.5 : 1)));
  st.hero.hp -= taken;
  pushFx(st, `-${fmt(taken)}`, "hurt", 18 + Math.random() * 24, 62 + Math.random() * 12);
  // Талант «Авто-зелье»: при падении ниже 30% HP — глоток из рюкзака.
  const autoPotionRank = st.prestige?.talents?.auto_potion || 0;
  if (st.hero.hp > 0 && autoPotionRank > 0 && st.hero.potions > 0
    && st.hero.hp < stats.maxHp * 0.3 && Math.random() < 0.15 * autoPotionRank) {
    st.hero.potions -= 1;
    st.hero.hp = Math.min(stats.maxHp, st.hero.hp + stats.maxHp * 0.45);
    st.totals.potions += 1;
    pushLog(st, "Авто-зелье сработало: +45% HP");
  }
  if (st.hero.hp <= 0) {
    st.hero.hp = 0;
    st.battle.paused = true;
    st.totals.deaths += 1;
    // если повалил босс — он «отбит»: дальше фарм волн, босса призывать вручную
    if (e.boss && !st.battle.bossLocked) {
      st.battle.bossLocked = true;
      pushLog(st, "Босс отбил атаку! Призовите его снова, когда будете готовы");
    }
    // автовоскрешение: никакой вечной модалки, таймер тикает в TICK. Золото не отнимается!
    // Series смертей на одной и той же волне удлиняет отлёжку (RESPAWN_PENALTY_CAP):
    // без этого смерть — бесплатное полное лечение, и кольцо фермы не имеет цены.
    st.battle.deathStreak = (st.battle.deathStreak || 0) + 1;
    st.battle.deathWave = st.battle.wave;
    st.battle.respawnT = Math.min(RESPAWN_PENALTY_CAP, respawnTime(st.vip) * st.battle.deathStreak);
    pushLog(st, `Вы пали. Автовоскрешение через ${st.battle.respawnT} с...`);
  }
}

/* =============== metric =============== */
export function getMetric(s: GameState, key: string): number {
  const t = s.totals;
  const eq = SLOTS.filter(sl => s.equip[sl]).length;
  switch (key) {
    case "kills": return t.kills;
    case "bosses": return t.bosses;
    case "crits": return t.crits;
    case "goldEarned": return t.goldEarned;
    case "level": return s.hero.level;
    case "equippedCount": return eq;
    case "invCount": return s.inv.length;
    case "casts": return t.casts;
    case "maxWave": return t.maxWave;
    case "legendaries": return t.legendaries;
    case "potionsUsed": return t.potions;
    case "deaths": return t.deaths;
    case "items": return t.items ?? 0;
    case "partyWins": return t.partyWins ?? 0;
    case "setPieces": return t.setPieces ?? 0;
    case "runWins": return t.runWins ?? 0;
    case "clears": return Object.values(s.zoneClears || {}).reduce((a: number, n) => a + (n || 0), 0);
    case "tier": return Math.max(0, (s.expeditionDepth || 1) - 1);
    case "portal": return s.portalCleared ?? Math.max(0, (s.portalDepth || 1) - 1);
    case "altar": return Object.values(s.modUses || {}).reduce((n: number, v: number) => n + (v || 0), 0);
    case "atlas": return atlasPointsSpent(s.atlas || {});
    case "prestige": return s.prestige?.count ?? 0;
    case "essence": return Math.floor(s.prestige?.essence ?? 0);
    case "godstone": return s.godstone ?? -1;
    case "duelWins": return s.duel?.wins ?? 0;
    case "blood": return Math.floor(s.totals.blood ?? s.blood ?? 0);
    case "shards": return Math.floor(s.shards ?? 0);
    case "slotLevels": return Object.values(s.slotLevel || {}).reduce((a: number, n) => a + (n || 0), 0);
    case "itemPlus": return SLOTS.reduce((m, sl) => Math.max(m, s.equip[sl]?.plus ?? 0), 0);
    case "bestiary": return Object.values(s.bestiary?.entries || {}).filter(x => x?.discovered).length;
    case "boss1": return s.bossDone[0] ? 1 : 0;
    case "boss2": return s.bossDone[1] ? 1 : 0;
    case "dkills": return s.daily.kills;
    case "dbosses": return s.daily.bosses;
    case "dgold": return s.daily.gold;
    case "dres": return s.daily.resources;
    case "wkills": return s.weekly?.kills ?? 0;
    case "wbosses": return s.weekly?.bosses ?? 0;
    case "wgold": return s.weekly?.gold ?? 0;
    case "wcasts": return s.weekly?.casts ?? 0;
    case "wres": return s.weekly?.resources ?? 0;
    // Метрики досок контрактов: «сегодня» и «эта неделя» по одной паре полей.
    case "ditems": return s.daily.items ?? 0;
    case "dduels": return s.daily.duels ?? 0;
    case "dforge": return s.daily.forge ?? 0;
    case "dcraft": return s.daily.craft ?? 0;
    case "dparty": return s.daily.party ?? 0;
    case "dportal": return s.daily.portal ?? 0;
    case "dexp": return s.daily.expRuns ?? 0;
    case "dzone": return (s.daily.clears ?? []).length;
    case "dsparks": return (s.daily.sparkFarm ?? 0) + (s.daily.portalSparks ?? 0) + (s.daily.expSparks ?? 0);
    case "dbloodfarm": return s.daily.bloodFarm ?? 0;
    case "witems": return s.weekly?.items ?? 0;
    case "wduels": return s.weekly?.duels ?? 0;
    case "wforge": return s.weekly?.forge ?? 0;
    case "wcraft": return s.weekly?.craft ?? 0;
    case "wparty": return s.weekly?.party ?? 0;
    case "wportal": return s.weekly?.portal ?? 0;
    case "wexp": return s.weekly?.expRuns ?? 0;
    default: return 0;
  }
}

/* =============== state factory =============== */
export function newGame(): GameState {
  const s: GameState = {
    v: 1,
    hero: { classId: "mage", name: "Бродяга", level: 1, xp: 0, skillPoints: 1, gold: 100, gems: 10, potions: 2, hp: 95 },
    equip: { weapon: null, helm: null, amulet: null, armor: null, gloves: null, boots: null, ring1: null, ring2: null },
    inv: [], skills: {}, skillEnhancements: {}, balanceVersion: BALANCE_VERSION, passives: {},
    battle: { zone: 0, wave: 1, enemy: null, heroT: 0, enemyT: 0, vulnPct: 0, vulnT: 0, frozenT: 0, skillT: 4, cds: {}, fx: [], skillFx: [], statuses: [], log: [], paused: false, respawnT: 0, spawnT: 0, bossLocked: false, combo: 0 },
    zones: 1, bossDone: ZONES.map(() => false),
    totals: { kills: 0, bosses: 0, crits: 0, goldEarned: 0, dmgDealt: 0, items: 0, legendaries: 0, maxWave: 0, deaths: 0, casts: 0, potions: 0, questsDone: 0, partyWins: 0, setPieces: 0, runWins: 0, blood: 0 },
    journal: { claimed: [] },
    zoneClears: {},
    trophies: [],
    achClaimed: [], chain: { step: 0, kills: {} }, resources: {}, buffs: [], toasts: [],
    modal: { t: "class" },
    daily: { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [], tickets: PARTY_TICKETS_DAILY, expRuns: 0 },
    activity: { day: 1, claimed: [], lastClaimDate: "" },
    weekly: emptyWeekly(),
    vip: 0,
    slotLevel: { weapon: 0, helm: 0, amulet: 0, armor: 0, gloves: 0, boots: 0, ring1: 0, ring2: 0 },
    portalDepth: 1, portalCleared: 0, expeditionDepth: 1, path: null, pathXp: 0, atlas: {}, party: null, autoSellRarities: {},
    seasonal: { id: activeSeasonalEvent()?.id ?? "", points: 0, claimed: [] },
    run: newRun(),
    shards: 0,
    meta: { unlockV: UNLOCK_SCHEMA },
    runMods: {},
    modUses: {},
    metaRefunded: false,
    bestWave: 0,
    wall: { deaths: 0, bestSeen: 0 },
    blood: 0,
    godstone: null,
    duel: newDuel(),
    shopBuys: {}, shop: newShop(), lastSeen: Date.now(), uidSeq: 1, fxSeq: 1, toastSeq: 1,
    // === НОВЫЕ СИСТЕМЫ ===
    prestige: { count: 0, essence: 0, bonuses: {}, talents: {} },
    bestiary: { entries: {}, collectionBonus: {} },
    guildBoss: null,
    battlePass: { season: 1, level: 1, xp: 0, premium: false, seasonEnd: 0, claimedFree: [], claimedPremium: [] },
    pet: { unlocked: false, equipped: null, petId: null, owned: [], pets: {}, canLevelUp: false, level: 1, xp: 0, levelUpCost: 20 },
    tournament: newTournament(),
    runes: { inventory: [] },
    base: { unlocked: false, buildings: {}, resources: {}, lastCollectTime: 0 },
    social: { referred: [] },
    campaign: emptyCampaign(),
    contractSeed: Math.floor(Math.random() * 2 ** 31),
  };
  // Доска рисуется при создании: ярус первого акта ограничен, и тянуть набор
  // заново при каждом рендере означало бы другой список после открытия акта.
  s.daily.contracts = drawContracts(s, "daily", s.daily.date);
  s.weekly.contracts = drawContracts(s, "weekly", s.weekly.week);
  return s;
}

/** Общее создание забега (экспедиция/портал): стартовые HP, сгоревшая связка модов, первый враг. */
function startRunFrom(s: GameState, kind: "exp" | "portal", depth: number): GameState {
  const st: GameState = {
    ...s, hero: { ...s.hero }, run: { ...newRun(kind, depth), mods: { ...(s.runMods || {}) } },
    battle: { ...s.battle, paused: true, log: [...s.battle.log] },
    // Связка тратится при входе: без обнуления она пережила бы забег и ушла в следующий.
    runMods: {},
  };
  if (kind === "portal") st.blood -= portalEntryCost(depth);
  const rs = runStats(st);
  st.run.maxHp = rs.maxHp;
  st.run.hp = rs.maxHp;
  st.run.active = true;
  st.run.enemy = spawnRunEnemy(1, kind, depth, st.run.mods);
  return st;
}

/**
 * Возврат осколков за прежние постоянные ранги Алтаря — ровно один раз на сейв.
 * Алтарь стал связкой модов, которые сгорают при входе; вечных бонусов больше
 * нет, поэтому оплаченные ранги нельзя просто сжечь: игроки потеряли бы то,
 * что копили неделями. Ранги обнуляются после возврата.
 */
export function refundLegacyAltar(s: GameState): GameState {
  if (s.metaRefunded) return s;
  let sum = 0;
  for (const m of META) sum += metaRankRefund(m.id, s.meta?.[m.id] || 0);
  s.metaRefunded = true;
  if (sum > 0) {
    s.shards += sum;
    s.meta = { ...s.meta };
    for (const m of META) s.meta[m.id] = 0;
    toast(s, `Алтарь отработал старую схему: возврат +${sum} осколков`, "gem");
  }
  return s;
}

/**
 * Престиж: единый расчёт доступности и награды для редьюсера и экрана.
 * Считается по самой дальней открытой зоне, а не по зоне, в которой игрок
 * сейчас стоит, иначе сброс был бы недоступен тому, кто ушёл фармить назад.
 */
export function prestigeInfo(s: GameState) {
  const topZone = Math.max(0, Math.min((s.zones || 1) - 1, ZONES.length - 1));
  // Сброс — раз в сутки. Без лимита цикл «дойти до верха → сброситься» занимал
  // пять минут (замер: 285 сбросов в сутки), а с ним и вся выдача эссенции,
  // трофеев и флага «готово». Суточный ритм превращает престиж в решение дня,
  // а bonusCap (15) растягивает базовый бонус на две недели игры.
  const atFrontier = topZone >= PRESTIGE_CONFIG.minZone;
  const usedToday = (s.daily?.prestigeDate || "") === todayStr();
  const ready = atFrontier && !usedToday;
  const essenceTalent = s.prestige?.talents?.essence_boost || 0;
  const prestigeBase = prestigeBaseBonusPct(s.prestige?.count || 0) / 100;
  // Эссенция платится за все три лестницы (зоны, Экспедиция, Портал) и за
  // зачистки: иначе «дойти до последней зоны» остаётся единственной осмысленной
  // стратегией, а забеги выходят необязательной опцией.
  const tier = Math.max(0, (s.expeditionDepth || 1) - 1);
  const portal = Math.max(0, (s.portalDepth || 1) - 1);
  const clears = Object.values(s.zoneClears || {}).reduce((sum: number, n) => sum + (n || 0), 0);
  const raw = topZone * PRESTIGE_CONFIG.essencePerZone
    + tier * PRESTIGE_CONFIG.essencePerTier
    + portal * PRESTIGE_CONFIG.essencePerPortal
    + Math.floor(clears / 2) * PRESTIGE_CONFIG.essencePerClear;
  const essenceGain = atFrontier
    ? Math.floor(raw * (1 + essenceTalent * 0.02) * (1 + prestigeBase))
    : 0;
  return { topZone, ready, atFrontier, usedToday, essenceGain, tier, portal, clears };
}

/* =============== reducer =============== */

/**
 * действие → система, из которой оно растёт. Вкладки уже рисуют замок, но
 * dispatch живёт в консоли (и в чужом сейве) мимо интерфейса, поэтому редьюсер
 * проверяет тот же featureUnlocked сам. Отказ отдаём тостом: молчаливый return
 * выглядит как сломанная кнопка, а игрок идёт винить игру.
 *
 * сюда намеренно не входят «выйти/закрыть/снять» (ABANDON_RUN, DUEL_CLOSE,
 * UNEQUIP): заблокированная система не имеет права держать в заложниках
 * то, что игрок в неё вложил.
 */
const ACTION_GATE: Record<string, string> = {
  BUY_SHOP: "shop", BUY_VIP: "shop",
  CLAIM_ACH: "ach",
  DUEL_SEARCH: "duel", DUEL_RANK_CLAIM: "duel", DUEL_RESOLVED: "duel", DUEL_STATS: "duel",
  CLAIM_SEASON_TIER: "event",
  BATTLE_PASS_CLAIM_FREE: "battlepass", BATTLE_PASS_CLAIM_PREMIUM: "battlepass", BATTLE_PASS_BUY_PREMIUM: "battlepass",
  TITLE_SET: "battlepass",
  GUILD_BOSS_START: "guildboss", GUILD_BOSS_ATTACK: "guildboss", GUILD_BOSS_CLAIM: "guildboss",
  TOURNAMENT_CLAIM_TIER: "tournament",
  SOCIAL_INVITE_FRIEND: "social",
  BESTIARY_CLAIM: "bestiary",
  CRAFT: "craft",
  JOURNAL_CLAIM: "journal",
  PARTY_START: "party",
  START_RUN: "run", BUY_RUN_MOD: "run",
  ATLAS_UP: "atlas",
  BASE_COLLECT: "base", BASE_UPGRADE_BUILDING: "base", BASE_ASSIGN_HERO: "base",
  PET_UNLOCK: "pet", PET_EQUIP: "pet", PET_LEVEL_UP: "pet", PET_FEED: "pet", PET_STAR_UP: "pet",
  PRESTIGE_DO: "prestige", PRESTIGE_BUY_BONUS: "prestige", PRESTIGE_BUY_TALENT: "prestige",
};

/**
 * Выдаёт подарок Боевого пропуска. Предмет, питомец и титул пишутся в сейв,
 * поэтому «забрал уровень» и «получил подарок» обязаны быть одним шагом:
 * прежний редьюсер начислял только золото и кристаллы, а остальные типы
 * награды молча пропадали (премиум за 499 💎 не давал ничего).
 */
function grantBpReward(s: GameState, reward: typeof BATTLE_PASS_REWARDS_FREE[number] | typeof BATTLE_PASS_REWARDS_PREMIUM[number]): GameState {
  const st: GameState = {
    ...s, hero: { ...s.hero }, resources: { ...s.resources },
    inv: [...s.inv], totals: { ...s.totals },
  };
  switch (reward.type) {
    case "gold": st.hero.gold += reward.amount; st.totals.goldEarned += reward.amount; break;
    case "gems": st.hero.gems += reward.amount; break;
    case "potion": givePotions(st, reward.amount); break;
    case "shards": st.shards = (st.shards || 0) + reward.amount; break;
    case "stone": st.resources[reward.stone] = (st.resources[reward.stone] || 0) + reward.amount; break;
    case "item": {
      st.uidSeq += 1;
      // minRarity == потолок: подарок пропуска детерминированный, а не лотерея.
      const it = genItem(progressIlvl(st, 0), reward.rarity, st.hero.classId, getStats(s).luck, st.uidSeq, reward.slot, undefined, reward.rarity);
      st.totals.items += 1;
      if (it.rarity >= 4) st.totals.legendaries += 1;
      if (st.inv.length >= INV_CAP) {
        st.hero.gold += it.sell; st.totals.goldEarned += it.sell;
        toast(st, `Рюкзак полон — ${it.name} продан за ${fmt(it.sell)} зол.`, "gold");
      } else {
        st.inv.push(it);
        toast(st, `Подарок пропуска: ${it.name}`, "loot");
      }
      break;
    }
    case "pet": {
      const owned = st.pet?.owned || [];
      if (owned.includes(reward.id)) {
        // Дубликат обязан что-то стоить, иначе уровень пропуска выглядит пустым.
        st.hero.gems += 40; toast(st, `${reward.name} уже с тобой: +40 💎`, "gem");
      } else {
        st.pet = {
          ...st.pet, unlocked: true, owned: [...owned, reward.id],
          pets: { ...st.pet.pets, [reward.id]: st.pet.pets[reward.id] || { level: 1, xp: 0, stars: 0 } },
        };
        toast(st, `Подарок пропуска: питомец ${reward.name}`, "gem");
      }
      break;
    }
    case "title": {
      const ownedT = st.titles?.owned || [];
      if (ownedT.includes(reward.id)) {
        st.hero.gems += 25; toast(st, `Титул «${reward.name}» уже есть: +25 💎`, "gem");
      } else {
        st.titles = { owned: [...ownedT, reward.id], active: st.titles?.active ?? reward.id };
        toast(st, `Титул «${reward.name}» получен`, "gem");
      }
      break;
    }
  }
  return st;
}

export function reducer(s: GameState, a: Action): GameState {
  const gate = ACTION_GATE[a.type];
  if (gate && !featureUnlocked(s, gate)) {
    const st0 = { ...s };
    toast(st0, `«${FEATURE_NAMES[gate] || gate}» ещё закрыта: ${featureLockLabel(s, gate)}`, "warn");
    return st0;
  }
  switch (a.type) {
    case "HYDRATE_STATE": return migrateState(a.state);
    case "INBOX_ADD": {
      if (!a.items.length) return s;
      const st = { ...s, inv: [...s.inv], hero: { ...s.hero }, totals: { ...s.totals } };
      let gold = 0;
      let gems = 0;
      let prize = "";
      const loot = a.items.filter(it => {
        if ("uid" in it) return true;
        gold += Number(it.gold) || 0;
        gems += Number(it.gems) || 0;
        prize = it.title || it.rank || prize;
        return false;
      }) as Item[];
      for (const it of loot) {
        if (st.inv.length >= INV_CAP) { gold += it.sell; continue; }
        st.inv = [...st.inv, it];
      }
      if (gold > 0) { st.hero.gold += gold; st.totals.goldEarned += gold; }
      if (gems > 0) st.hero.gems += gems;
      if (prize) toast(st, `${prize}: +${gold} зол.${gems ? ` и +${gems} крист.` : ""}`, "gold");
      else if (gold > 0) toast(st, `Рюкзак полон: часть наград продана за ${gold} зол.`, "gold");
      else toast(st, `Получено с сервера: ${loot.length} предм.`, "loot");
      return st;
    }
    case "TICK": return tick(s, a.dt);

    case "CHOOSE_CLASS": {
      // «Скоро» должно быть словом, а не пожеланием: закрыт и в интерфейсе, и здесь,
      // иначе класс достаётся первым же запросом из консоли.
      if (!classOpen(a.classId)) {
        const st0 = { ...s };
        toast(st0, `${CLASSES[a.classId]?.name ?? "Класс"} ещё в кузне — выйдет позже`, "warn");
        return st0;
      }
      const st = { ...s, hero: { ...s.hero }, battle: { ...s.battle, fx: [], log: [] } };
      st.hero.classId = a.classId;
      st.hero.name = a.name.trim() || (a.classId === "mage" ? "Пиромант" : "Стрелка");
      st.hero.hp = getStats(st).maxHp;
      st.battle.enemy = spawnEnemy(0, 1);
      st.battle.wave = 1;
      st.modal = null;
      toast(st, `${CLASSES[a.classId].name} в деле. Вперёд, за лутом!`, "gem");
      pushLog(st, "Поход начался. Прелый лес уже жалеет об этом");
      return st;
    }

    case "SET_ZONE": {
      if (a.zone >= s.zones) {
        // Молчаливый отказ выглядел как сломанная кнопка (особенно после престижа,
        // где проходки живут, а зоны откатываются).
        const st0 = { ...s };
        toast(st0, `«${ZONES[a.zone]?.name ?? "Зона"}» ещё закрыта: сначала зачисти предыдущие`, "warn");
        return st0;
      }
      if (a.zone === s.battle.zone) return s;
      // Бездна — отдельный спуск, а не ещё одна зона по дороге: как только
      // зачисток довольно для открытия следующей, вход туда стоит проходки.
      if (a.zone === ABYSS_ZONE && abyssNeedsPass(s)) {
        if ((s.campaign?.passes ?? 0) < 1) {
          const st0 = { ...s };
          toast(st0, "Вход в Бездну держит проходка: её роняет финальный босс похода", "warn");
          return st0;
        }
        s = { ...s, campaign: { ...emptyCampaign(), ...s.campaign, passes: (s.campaign?.passes ?? 0) - 1 } };
      }
      const st = { ...s, wall: { deaths: 0, bestSeen: 0 }, battle: { ...s.battle, cds: { ...s.battle.cds }, fx: [...s.battle.fx], statuses: [], log: [...s.battle.log] } };
      st.battle.zone = a.zone;
      st.battle.wave = 1;
      st.battle.heroT = 0; st.battle.enemyT = 0; st.battle.vulnT = 0; st.battle.vulnPct = 0; st.battle.paused = false; st.battle.respawnT = 0; st.battle.combo = 0;
      st.battle.deathStreak = 0; st.battle.deathWave = 0; // другая зона — другая цена, память о «застревании» не переносим
      st.battle.enemy = spawnEnemy(a.zone, 1, false, raidTier(st));
      pushLog(st, a.zone === ABYSS_ZONE ? `Проходка сгорела: вы спустились в «${ZONES[a.zone].name}»` : `Вы вошли в «${ZONES[a.zone].name}»`);
      return st;
    }

    case "CAST": {
      const def = SKILLS.find(k => k.id === a.id);
      if (!skillAllowed(def, s.hero.classId, s.path, s.hero.level)) return s;
      const st = { ...s, hero: { ...s.hero }, battle: { ...s.battle, cds: { ...s.battle.cds }, fx: [...s.battle.fx], skillFx: [...s.battle.skillFx], log: [...s.battle.log] }, totals: { ...s.totals }, weekly: { ...s.weekly, claimed: [...s.weekly.claimed] } };
      if (s.hero.level < def.unlockLevel) { toast(st, `${def.name}: откроется на ${def.unlockLevel} уровне`, "warn"); return st; }
      if (!st.battle.enemy || st.battle.paused) return s;
      if ((st.battle.cds[a.id] || 0) > 0) return s;
      // Глобальная перезарядка: два навыка подряд в один кадр не влезают ни у
      // авто-каста, ни у тапа кнопкой. Тап дополнительно запирает следующие
      // активные на SKILL_TAP_LOCK — и кнопку, и авто-каст движка.
      if ((st.battle.gcdT || 0) > 0 || (st.battle.tapLockT || 0) > 0) return s;
      st.battle.cds[a.id] = def.cd * (1 - getStats(s).cooldownPct / 100);
      st.battle.gcdT = SKILL_GCD;
      st.battle.tapLockT = SKILL_TAP_LOCK;
      st.totals.casts += 1;
      st.weekly.casts += 1;
      const stats = getStats(s);
      const lvl = s.skills[a.id] || 1;
      const hits = def.hits(lvl);
      const killsBefore = st.totals.kills;
      let dealt = 0;
      for (let i = 0; i < hits && st.totals.kills === killsBefore; i++) dealt += heroHit(st, stats, def.mult(lvl) * skillDamageMult(st, stats, def.id), true);
      if (def.heal) st.hero.hp = healFromSkill(st.hero.hp, stats.maxHp, dealt, def.heal(lvl));
      if (def.slow && st.battle.enemy && st.totals.kills === killsBefore) st.battle.enemyT = Math.max(0, st.battle.enemyT - 1);
      if (def.freeze && st.battle.enemy && st.totals.kills === killsBefore) freeze(st.battle, def.freeze(lvl), st.battle.enemy.boss);
      if (def.vuln && st.battle.enemy && st.totals.kills === killsBefore) vuln(st.battle, def.vuln(lvl) + (stats.vulnBonus || 0));
      if (def.cdr) rushCds(st.battle.cds, a.id, def.cdr(lvl));
      pushSkillFx(st, def, st.battle.enemy ? { x: 78 + Math.random() * 6, y: 42 + Math.random() * 8 } : {});
      pushLog(st, `${def.name}!`);
      return st;
    }

    case "USE_POTION": {
      const st = { ...s, hero: { ...s.hero }, totals: { ...s.totals }, battle: { ...s.battle, fx: [...s.battle.fx], log: [...s.battle.log] } };
      const stats = getStats(s);
      if (st.hero.potions <= 0) { toast(st, "Зелий нет. Гоблин уже потирает руки", "warn"); return st; }
      if (st.hero.hp >= stats.maxHp) { toast(st, "HP и так полное", "info"); return st; }
      st.hero.potions -= 1;
      st.hero.hp = Math.min(stats.maxHp, st.hero.hp + stats.maxHp * 0.45);
      st.totals.potions += 1;
      pushFx(st, "ХРУМ!", "heal", 30, 65);
      pushLog(st, "Зелье выпито. Вкус — компот, эффект — жизнь");
      return st;
    }

    case "EQUIP": {
      const it = s.inv.find(i => i.uid === a.uid);
      if (!it || it.isTool) return s;
      const st = { ...s, inv: s.inv.filter(i => i.uid !== a.uid), equip: { ...s.equip }, hero: { ...s.hero } };
      let slot: Slot = it.base as Slot;
      if (it.base === "ring") slot = ringTarget(s);
      const old = st.equip[slot];
      st.equip[slot] = it;
      if (old) st.inv = [...st.inv, old];
      st.hero.hp = Math.min(st.hero.hp, getStats(st).maxHp);
      return st;
    }

    case "UNEQUIP": {
      const it = s.equip[a.slot];
      if (!it) return s;
      if (s.inv.length >= INV_CAP) { const st = { ...s }; toast(st, "Рюкзак полон!", "warn"); return st; }
      const st = { ...s, equip: { ...s.equip, [a.slot]: null }, inv: [...s.inv, it], hero: { ...s.hero } };
      st.hero.hp = Math.min(st.hero.hp, getStats(st).maxHp);
      return st;
    }

    case "SELL": {
      const it = s.inv.find(i => i.uid === a.uid);
      if (!it) return s;
      const sell = itemSellValue(it);
      const st = { ...s, inv: s.inv.filter(i => i.uid !== a.uid), hero: { ...s.hero, gold: s.hero.gold + sell }, totals: { ...s.totals, goldEarned: s.totals.goldEarned + sell } };
      toast(st, `Продано за ${sell} зол.`, "gold");
      return st;
    }

    case "DISMANTLE": {
      const it = s.inv.find(i => i.uid === a.uid);
      if (!it) return s;
      if (it.isTool || it.uniqueId) { const st = { ...s }; toast(st, "Уникалки и инструменты не распускаются", "warn"); return st; }
      const day = todayStr();
      const earned = s.dismantle?.day === day ? s.dismantle.shards : 0;
      const gain = dismantleShards(it);
      if (earned + gain > DISMANTLE_DAILY_CAP) {
        const st = { ...s }; toast(st, `Потолок распуска на сегодня: ${DISMANTLE_DAILY_CAP} осколков`, "warn"); return st;
      }
      const st = {
        ...s,
        inv: s.inv.filter(i => i.uid !== a.uid),
        shards: s.shards + gain,
        dismantle: { day, shards: earned + gain },
      };
      toast(st, `Распущено: +${gain} осколков`, "info");
      return st;
    }

    case "SELL_JUNK": {
      const junk = s.inv.filter(i => !i.isTool && !i.uniqueId && (i.rarity === 0 || !!s.autoSellRarities?.[String(i.rarity)]));
      if (!junk.length) { const st = { ...s }; toast(st, "Подходящего хлама нет", "info"); return st; }
      const sum = junk.reduce((acc, i) => acc + itemSellValue(i), 0);
      const junkIds = new Set(junk.map(i => i.uid));
      const st = { ...s, inv: s.inv.filter(i => !junkIds.has(i.uid)), hero: { ...s.hero, gold: s.hero.gold + sum }, totals: { ...s.totals, goldEarned: s.totals.goldEarned + sum } };
      toast(st, `Продано ${junk.length} шт. хлама за ${sum} зол.`, "gold");
      return st;
    }

    case "TOGGLE_AUTO_SELL": {
      if (a.rarity < 0 || a.rarity > 5) return s;
      return {
        ...s,
        autoSellRarities: {
          ...s.autoSellRarities,
          [String(a.rarity)]: !s.autoSellRarities?.[String(a.rarity)],
        },
      };
    }

    case "BUY_SHOP": {
      const def = SHOP.find(x => x.id === a.id);
      if (!def) return s;
      const st = { ...s, hero: { ...s.hero }, shopBuys: { ...s.shopBuys }, totals: { ...s.totals }, inv: [...s.inv], battle: { ...s.battle, log: [...s.battle.log] } };
      const pay = def.currency === "gold" ? st.hero.gold : st.hero.gems;
      if (pay < def.cost) { toast(st, def.currency === "gold" ? "Не хватает золота" : "Не хватает кристаллов", "warn"); return st; }
      if (def.currency === "gold") st.hero.gold -= def.cost; else st.hero.gems -= def.cost;
      st.shopBuys[a.id] = (st.shopBuys[a.id] || 0) + 1;
      if (def.kind === "potion") {
        givePotions(st, 1);
        toast(st, "Зелье куплено. Гоблин довольно хрюкнул", "gold");
      } else if (def.kind === "boost" && def.boost) {
        applyBoost(st, def.boost.id, def.name, def.boost.mult, def.boost.seconds);
      }
      return st;
    }

    case "BUY_OFFER": {
      const now = Date.now();
      const base = syncShop(s, now);
      const view = currentShopOffers(base, now);
      const offer = view.offers.find(o => o.id === a.id);
      if (!offer || view.bought.includes(offer.id)) return s;
      const st = shopDraft(base);
      const pay = offer.currency === "gold" ? st.hero.gold : st.hero.gems;
      if (pay < offer.cost) { toast(st, offer.currency === "gold" ? "Не хватает золота" : "Не хватает кристаллов", "warn"); return st; }
      if (offer.currency === "gold") st.hero.gold -= offer.cost; else st.hero.gems -= offer.cost;
      st.shop.bought.push(offer.id);
      if (offer.kind === "abyss") {
        st.uidSeq += 1;
        const it = genItem(portalItemLevel(offer.depth ?? 1), 3, st.hero.classId, getStats(st).luck, st.uidSeq, undefined, offer.depth ?? 1);
        st.totals.items += 1;
        if (it.rarity === 4) st.totals.legendaries += 1;
        if (autoSellItem(st, it)) {
          // автопродажа уже выдала золото
        } else if (st.inv.length >= INV_CAP) {
          st.hero.gold += it.sell;
          st.totals.goldEarned += it.sell;
          toast(st, `Рюкзак полон — ${it.name} сразу продан`, "gold");
        } else {
          st.inv.push(it);
          toast(st, `С витрины: ${it.name}`, "loot");
        }
      } else if (offer.kind === "potions") {
        givePotions(st, offer.amount);
        toast(st, `Куплено зелий: ${offer.amount}`, "gold");
      } else if (offer.kind === "boost" && offer.boost) {
        applyBoost(st, offer.boost.id, offer.name, offer.boost.mult, offer.boost.seconds);
      } else if (offer.resource) {
        st.resources[offer.resource] = (st.resources[offer.resource] || 0) + offer.amount;
        toast(st, `Куплено: ${offer.name} ×${offer.amount}`, "gold");
      }
      return st;
    }

    case "SHOP_REFRESH": {
      const base = syncShop(s, Date.now());
      const cost = shopRefreshCost(base.shop.refresh);
      if (base.hero.gems < cost) { const st = shopDraft(base); toast(st, "Не хватает кристаллов", "warn"); return st; }
      const st = shopDraft(base);
      st.hero.gems -= cost;
      st.shop.refresh += 1;
      st.shop.bought = [];
      toast(st, "Витрина обновлена", "gem");
      return st;
    }

    case "UPGRADE_ITEM": {
      const st = { ...s, hero: { ...s.hero }, resources: { ...s.resources }, inv: [...s.inv], equip: { ...s.equip }, battle: { ...s.battle, log: [...s.battle.log] } };
      const slot = SLOTS.find(sl => s.equip[sl]?.uid === a.uid);
      const idx = slot ? -1 : st.inv.findIndex(i => i.uid === a.uid);
      const item = slot ? st.equip[slot]! : idx >= 0 ? st.inv[idx] : undefined;
      if (!item || item.isTool) return s;
      const plus = item.plus ?? 0;
      if (plus >= ITEM_PLUS_MAX) { toast(st, "Предмет уже на максимальной точке", "info"); return st; }
      const sparks = itemPlusSparks(plus);
      const gold = itemPlusGold(plus);
      if ((st.resources[SPARK_KEY] || 0) < sparks) { toast(st, "Не хватает Искр Пустоты", "warn"); return st; }
      if (st.hero.gold < gold) { toast(st, "Не хватает золота", "warn"); return st; }
      st.resources[SPARK_KEY] -= sparks;
      st.hero.gold -= gold;
      const next: Item = { ...item, plus: plus + 1 };
      if (slot) st.equip[slot] = next; else st.inv[idx] = next;
      toast(st, `${item.name} +${plus + 1}`, "gem");
      return st;
    }

    case "LEVEL_SKILL": {
      const def = SKILLS.find(k => k.id === a.id);
      if (!def) return s;
      // Прок-пассивка ушла из ротации, но ранг её по-прежнему кормит: качать можно.
      const owned = skillsFor(s.hero.classId, s.path, s.hero.level).some(k => k.id === def.id) || !!procFor(def.id, s.path);
      if (!owned || s.hero.level < def.unlockLevel) return s;
      const lvl = s.skills[a.id] || 1;
      if (lvl >= SKILL_LEVEL_CAP) return s;
      const cost = skillCost(lvl);
      const st = { ...s, hero: { ...s.hero }, skills: { ...s.skills } };
      if (s.hero.gold < cost) { toast(st, "Не хватает золота", "warn"); return st; }
      st.hero.gold -= cost;
      st.skills[a.id] = lvl + 1;
      toast(st, `${def.name} ур. ${lvl + 1}`, "gem");
      return st;
    }

    case "LEVEL_PASSIVE": {
      const def = PASSIVES.find(p => p.id === a.id);
      if (!def) return s;
      if (def.classId && def.classId !== s.hero.classId) return s;
      if (def.path && def.path !== s.path) return s;
      const rank = s.passives[a.id] || 0;
      const st = { ...s, hero: { ...s.hero }, passives: { ...s.passives } };
      if (rank >= def.max) return s;
      // Узлы ветки идут парами-соперниками: «Тление» и «Дикое пламя» — это два
      // разных билда, а не две строчки в одном. Пока соперник взят, узел не
      // качается; снять его можно только полным сбросом пассивок за золото.
      const rivalId = def.excludes && (s.passives[def.excludes] || 0) > 0 ? def.excludes : null;
      if (rivalId) {
        toast(st, `«${PASSIVES.find(p => p.id === rivalId)?.name}» исключает этот узел — сначала сбросьте пассивки`, "warn");
        return st;
      }
      if (s.hero.skillPoints <= 0) { toast(st, "Нет очков навыков — качайте уровень", "warn"); return st; }
      st.hero.skillPoints -= 1;
      st.passives[a.id] = rank + 1;
      return st;
    }

    case "RESET_PASSIVES": {
      const spent = PASSIVES.reduce((n, p) => n + Math.min(s.passives[p.id] || 0, p.max), 0);
      if (!spent) return s;
      const cost = passiveResetCost(s.hero.level);
      const st = { ...s, hero: { ...s.hero } };
      if (s.hero.gold < cost) { toast(st, `Сброс пассивок стоит ${cost} золота`, "warn"); return st; }
      st.hero.gold = s.hero.gold - cost;
      st.hero.skillPoints = s.hero.skillPoints + spent;
      st.passives = {};
      toast(st, `Пассивки сброшены: возвращено ${spent} очков навыков`, "gem");
      return st;
    }

    case "CRAFT": {
      const def = allCraftRecipes().find(r => r.id === a.id);
      if (!def) return s;
      // Проверяем ресурсы
      for (const m of def.mats) if ((s.resources[m.type] || 0) < m.amount) { toast({ ...s }, "Не хватает ресурсов", "warn"); return s; }
      const daily = s.daily.date === todayStr() ? s.daily
        : { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [], tickets: PARTY_TICKETS_DAILY, expRuns: 0 };
      const st: GameState = { ...s, daily: { ...daily }, hero: { ...s.hero }, resources: { ...s.resources }, inv: [...s.inv], totals: { ...s.totals }, slotLevel: { ...s.slotLevel }, battle: { ...s.battle, log: [...s.battle.log] }, runes: { inventory: s.runes.inventory } };
      const r = def.result;
      if (r.kind === "gem" && (st.daily.craftGems || 0) + (r.value ?? 0) > CRAFT_GEM_DAILY_CAP) {
        toast(st, `Лимит конвертации: ${CRAFT_GEM_DAILY_CAP} кристаллов в сутки`, "warn");
        return st;
      }
      for (const m of def.mats) st.resources[m.type] -= m.amount;
      if (r.kind === "potion") {
        const added = givePotions(st, r.value ?? 1);
        if (added) toast(st, `Создано: ${added} зелий`, "gold");
      } else if (r.kind === "gold") {
        st.hero.gold += r.value ?? 0;
        st.totals.goldEarned += r.value ?? 0;
        toast(st, `Выручка: ${r.value} золота`, "gold");
      } else if (r.kind === "gem") {
        st.hero.gems += r.value ?? 0;
        st.daily.craftGems = (st.daily.craftGems || 0) + (r.value ?? 0);
        toast(st, `Получено: ${r.value} кристаллов`, "gem");
      } else if (r.kind === "stone") {
        const idx = r.value ?? 0;
        const def = SHARPEN_STONES[idx];
        const key = def?.key ?? "stone_common";
        st.resources[key] = (st.resources[key] || 0) + 1;
        toast(st, `${def?.name ?? "Камень"} создан`, "gold");
      } else if (r.kind === "rune") {
        // Руна экспедиции: случайный вид руны заданного тира. Попадает в
        // инвентарь рун (не в рюкзак): этап Экспедиции открывается её тиром.
        const tier = r.value ?? 1;
        const runeDef = RUNES[Math.floor(Math.random() * RUNES.length)]!;
        const existing = st.runes.inventory.find(i => i.runeId === runeDef.id && (i.tier ?? 1) === tier);
        const runes = existing
          ? st.runes.inventory.map(i => (i.runeId === runeDef.id && (i.tier ?? 1) === tier ? { ...i, count: i.count + 1 } : i))
          : [...st.runes.inventory, { runeId: runeDef.id, count: 1, tier }];
        st.runes = { inventory: runes };
        toast(st, `Высечена руна: «${runeDef.name}» тира ${tier}!`, "gem");
      }
      tally(st, "craft");
      return st;
    }

    // Смена архетипа защиты броневой вещи печатью. Ничего не перекатывается:
    // качество ролла сохраняется, поэтому своп вещь не усиливает и не портит —
    // платит игрок временем на трёх разных источниках печатей.
    case "SWAP_DEFENCE": {
      if (!featureUnlocked(s, "craft")) {
        const st = { ...s };
        toast(st, `Смена защиты откроется вместе с крафтом (${featureLockLabel(s, "craft") ?? "позже"})`, "warn");
        return st;
      }
      const slot = SLOTS.find(sl => s.equip[sl]?.uid === a.uid);
      const it = slot ? s.equip[slot]! : s.inv.find(i => i.uid === a.uid);
      if (!it || it.isTool) return s;
      const from = itemDefenseKey(it) as DefKey | null;
      if (!from) { const st = { ...s }; toast(st, "Защиту меняют только на шлеме, нагруднике и сапогах", "warn"); return st; }
      if (it.uniqueId) { const st = { ...s }; toast(st, "Уникальная вещь держит свой архетип", "warn"); return st; }
      if (from === a.to) return s;
      const cost = swapCost(it, a.to);
      const sigil = SIGIL_BY_TARGET[a.to];
      const st: GameState = {
        ...s,
        hero: { ...s.hero },
        resources: { ...s.resources },
        inv: [...s.inv],
        equip: { ...s.equip },
        battle: { ...s.battle, log: [...s.battle.log] },
      };
      if ((st.resources[cost.sigil.key] || 0) < cost.sigil.amount) {
        toast(st, `Нужно ${cost.sigil.amount}× ${sigil.name} (${sigil.sourceName})`, "warn");
        return st;
      }
      const missing = cost.mats.find(m => (st.resources[m.type] || 0) < m.amount);
      if (missing) {
        const def = RESOURCES.find(r => r.key === missing.type);
        toast(st, `Не хватает: ${missing.amount}× ${def?.name ?? missing.type}`, "warn");
        return st;
      }
      if (st.hero.gold < cost.gold) { toast(st, `Нужно ${fmt(cost.gold)} золота`, "warn"); return st; }
      const next = swapArchetype(it, a.to);
      st.hero.gold -= cost.gold;
      st.resources[cost.sigil.key] = (st.resources[cost.sigil.key] || 0) - cost.sigil.amount;
      for (const m of cost.mats) st.resources[m.type] = (st.resources[m.type] || 0) - m.amount;
      if (slot) st.equip[slot] = next;
      else st.inv = st.inv.map(i => (i.uid === a.uid ? next : i));
      st.hero.hp = Math.min(st.hero.hp, getStats(st).maxHp);
      toast(st, `${next.name}: ${ARCHETYPE_LABEL[from]} → ${ARCHETYPE_LABEL[a.to]}`, "gem");
      pushLog(st, `Расковка: «${next.name}» перелита в ${ARCHETYPE_LABEL[a.to]} (смена ${next.swaps})`);
      return st;
    }

    case "CLAIM_ACT": {
      const def = ACTS.find(x => x.id === a.id);
      if (!def || !actClaimable(s, def)) return s;
      const st = {
        ...s,
        hero: { ...s.hero },
        totals: { ...s.totals },
        campaign: { ...emptyCampaign(), ...s.campaign, claimed: [...(s.campaign?.claimed || []), def.id] },
      };
      const r = def.reward;
      if (r.gold) { st.hero.gold += r.gold; st.totals.goldEarned += r.gold; }
      if (r.gems) st.hero.gems += r.gems;
      if (r.shards) st.shards += r.shards;
      if (r.blood) st.blood += r.blood;
      // Очки Бездны за акт: валюта эндгейма начинается не с нуля, иначе игрок
      // доходит до Алтаря и Атласа с пустым кошельком.
      st.campaign = { ...st.campaign, points: (st.campaign?.points ?? 0) + ACT_POINTS };
      // Акт, который открывает «Базу», включает и саму систему: флаг
      // base.unlocked не выставлялся ниоткуда, и вкладка была мёртвой.
      if (def.unlock.includes("base") && !st.base.unlocked) {
        st.base = { ...st.base, unlocked: true, lastCollectTime: Date.now() };
      }
      toast(st, `Поход окончен: «${def.name}»`, "gem");
      // Сдача акта двигает вечный след: открытые походу системы остаются
      // открытыми и после того, как престиж обнулит зачистки зон.
      syncCampaignReach(st);
      // Трон занят — кончается кампания и начинаются походы: тир 1 открывается,
      // и дальше игрок сам выбирает, на какой глубине фермить.
      if (def.id === ACTS.length && (st.campaign?.raidTop ?? 0) < 1) {
        st.campaign = { ...st.campaign, raidTop: 1, raid: st.campaign?.raid || 1 };
        toast(st, "Трон пуст. Дальше — походы: выбирайте тир на экране похода", "gem");
      }
      return st;
    }

    case "SET_RAID": {
      const tier = Math.max(0, Math.min(RAID_MAX_TIER, Math.floor(a.tier) || 0));
      const top = s.campaign?.raidTop ?? 0;
      const st = { ...s, campaign: { ...emptyCampaign(), ...s.campaign } };
      if (tier > top) {
        toast(st, `Поход ${tier} ещё не открыт: доступен тир ${top}`, "warn");
        return st;
      }
      if (st.campaign.raid === tier) return s;
      // Смена тира обнуляет прогресс пробега: зачёт идёт тому тиру, который выбран.
      st.campaign = { ...st.campaign, raid: tier, raidZoneKills: {} };
      toast(st, tier ? `Поход ${tier}: тварь жирнее, злее и дроет шмот выше` : "Поход выключен — обычная ферма", tier ? "gem" : "warn");
      st.battle = { ...st.battle, enemy: st.battle.enemy ? spawnEnemy(st.battle.zone, st.battle.wave, st.battle.bossLocked, tier) : null };
      return st;
    }

    case "CLAIM_CHAIN": {
      const q = chainQuest(s);
      if (!q || !chainReady(s)) return s;
      const step = chainStep(s);
      const st = { ...s, hero: { ...s.hero }, totals: { ...s.totals }, resources: { ...s.resources } };
      // Повторный круг платит половину: уровень-пол уже выбран, а материалы шли бы
      // полностью — дневная премия дороже первой зарплаты (см. CHAIN_LOOP_REWARD_DIVISOR).
      const r = chainRewardOf(q, s.prestige.count);
      const notes: string[] = [];
      if (r.gold) { st.hero.gold += r.gold; st.totals.goldEarned += r.gold; notes.push(`+${fmt(r.gold)} золота`); }
      if (r.gems) { st.hero.gems += r.gems; notes.push(`+${r.gems} крист.`); }
      if (r.potions) { st.hero.potions = Math.min(POTION_CAP, st.hero.potions + r.potions); notes.push(`+${r.potions} зелья`); }
      if (r.sparks) { st.resources[SPARK_KEY] = (st.resources[SPARK_KEY] || 0) + r.sparks; notes.push(`+${r.sparks} искр`); }
      for (const [k, v] of Object.entries(r.stones ?? {})) st.resources[k] = (st.resources[k] || 0) + (v ?? 0);
      st.totals = { ...st.totals, questsDone: st.totals.questsDone + 1 };
      // Опыт цепочки — это пол уровня, а не сырой опыт: кривая на 80 уровней стоит
      // 97.9M XP, а честный доход с убийств — около 0.25M в сутки. Шаг выдаёт
      // уровень и никогда не откатывает переросшего героя.
      const gained = chainLevelGain(st, q);
      if (gained > 0) {
        st.hero.level += gained;
        st.hero.skillPoints += gained;
        st.hero.hp = getStats(st).maxHp;
        notes.push(`уровень ${st.hero.level} (+${gained})`);
      }
      st.chain = { step: step + 1, kills: {} };
      if (q.openZone !== undefined) chainOpenZone(st, q.openZone);
      syncCampaignReach(st);
      toast(st, `Цепочка: «${q.title}» — ${notes.join(", ") || "принято"}`, "gem");
      pushLog(st, `Цепочка: шаг ${step + 1} из ${CHAIN.length} сдан`);
      return st;
    }

    case "CLAIM_DAILY": {
      const def = DAILIES.find(q => q.id === a.id);
      if (!def || s.daily.claimed.includes(a.id)) return s;
      if (getMetric(s, def.metric) < def.target) return s;
      const st = { ...s, hero: { ...s.hero }, daily: { ...s.daily, claimed: [...s.daily.claimed, a.id] }, duel: { ...s.duel } };
      if (def.reward.gold) st.hero.gold += def.reward.gold;
      if (def.reward.gems) st.hero.gems += def.reward.gems;
      if (def.reward.tokens) st.duel.tokens = Math.min(DUEL_TOKENS_MAX, st.duel.tokens + def.reward.tokens);
      toast(st, `Ежедневка получена: «${def.title}»`, "gem");
      return st;
    }

    case "CLAIM_ACH": {
      const def = ACHS.find(q => q.id === a.id);
      if (!def || s.achClaimed.includes(a.id)) return s;
      if (getMetric(s, def.metric) < def.target) return s;
      const st = { ...s, hero: { ...s.hero, gems: s.hero.gems + (def.reward.gems || 0) }, achClaimed: [...s.achClaimed, a.id] };
      toast(st, `Достижение: «${def.title}» +${def.reward.gems || 0} крист.`, "gem");
      return st;
    }

    case "JOURNAL_CLAIM": {
      const def = JOURNAL.find(q => q.id === a.id);
      if (!def || (s.journal?.claimed || []).includes(def.id)) return s;
      if (getMetric(s, def.metric) < def.target) return s;
      const b = def.bonus || {};
      const st = {
        ...s,
        hero: { ...s.hero, gems: s.hero.gems + (b.gems || 0), potions: Math.min(POTION_CAP, s.hero.potions + (b.potions || 0)) },
        shards: s.shards + (b.shards || 0),
        blood: s.blood + (b.blood || 0),
        journal: { ...s.journal, claimed: [...(s.journal?.claimed || []), def.id] },
      };
      const what = Object.entries(def.mods || {}).map(([k, v]) => journalModLabel(k, v ?? 0)).join(", ");
      toast(st, `Летопись: «${def.title}» — ${what}`, "gem");
      return st;
    }

    case "CLAIM_WEEKLY": {
      const def = WEEKLIES.find(q => q.id === a.id);
      if (!def || s.weekly.claimed.includes(a.id)) return s;
      if (getMetric(s, def.metric) < def.target) return s;
      const st = { ...s, hero: { ...s.hero }, weekly: { ...s.weekly, claimed: [...s.weekly.claimed, a.id] }, duel: { ...s.duel } };
      if (def.reward.gold) st.hero.gold += def.reward.gold;
      if (def.reward.gems) st.hero.gems += def.reward.gems;
      if (def.reward.tokens) st.duel.tokens = Math.min(DUEL_TOKENS_MAX, st.duel.tokens + def.reward.tokens);
      toast(st, `Еженедельник получен: «${def.title}»`, "gem");
      return st;
    }

    case "CLAIM_CONTRACT": {
      const period = a.period === "weekly" ? "weekly" : "daily";
      const def = CONTRACT_POOL.find(c => c.id === a.id && c.period === period);
      const claimed = period === "daily" ? s.daily.claimed : s.weekly.claimed;
      if (!def || claimed.includes(a.id) || getMetric(s, def.metric) < def.target) return s;
      const st: GameState = { ...s, hero: { ...s.hero }, duel: { ...s.duel } };
      grantContractReward(st, def.reward);
      const next = [...claimed, a.id];
      // Закрытая целиком доска платит сверху: иначе четыре контракта читаются
      // как четыре кнопки, а не как план вечера.
      const board = boardOf(s, period);
      const full = board.length > 1 && board.every(c => next.includes(c.id));
      const bonus = period === "daily" ? CONTRACT_BOARD_BONUS : CONTRACT_WEEK_BONUS;
      if (full) grantContractReward(st, bonus);
      if (period === "daily") st.daily = { ...st.daily, claimed: next };
      else st.weekly = { ...st.weekly, claimed: next };
      toast(st, `Контракт: «${def.title}» +${rewardText(def.reward)}` +
        (full ? ` · доска закрыта: +${rewardText(bonus)}` : ""), "gem");
      return st;
    }

    case "UPGRADE_SLOT": {
      const lvl = s.slotLevel[a.slot] || 0;
      const st = { ...s, hero: { ...s.hero }, slotLevel: { ...s.slotLevel }, resources: { ...s.resources } };
      if (lvl >= SLOT_UP_MAX) { toast(st, "Заточка на пределе", "warn"); return st; }
      const it = s.equip[a.slot];
      if (!it) { toast(st, "Слот пуст — надень предмет, чтобы точить", "warn"); return st; }
      const stoneDef = SHARPEN_STONES[a.stone] ?? SHARPEN_STONES[0];
      const stone = st.resources[stoneDef.key] || 0;
      const needStones = sharpenStones(lvl);
      const needGold = sharpenGoldCost(lvl);
      if (stone < needStones) { toast(st, `Нужно ${needStones}× ${stoneDef.name} — крафт в Мастерской или дроп в Бездне`, "warn"); return st; }
      if (st.hero.gold < needGold) { toast(st, `Нужно ${needGold} золота на заточку`, "warn"); return st; }
      st.hero.gold -= needGold;
      st.resources[stoneDef.key] = stone - needStones;
      const chance = sharpenChance(a.stone, lvl);
      if (Math.random() * 100 < chance) {
        st.slotLevel[a.slot] = lvl + 1;
        tally(st, "forge");
        toast(st, `Заточка удалась: +${lvl + 1} (${SLOT_UP_BONUS * (lvl + 1)}% к базе предмета)`, "gem");
      } else {
        toast(st, `Заточка не удалась (${stoneDef.name}, шанс был ${chance}%)`, "warn");
      }
      return st;
    }

    case "BUY_VIP": {
      if (s.vip >= VIP_LEVELS.length) return s;
      const def = VIP_LEVELS[s.vip];
      const st = { ...s, hero: { ...s.hero } };
      if (s.hero.gems < def.cost) { toast(st, "Не хватает кристаллов на VIP", "warn"); return st; }
      st.hero.gems -= def.cost;
      st.vip = s.vip + 1;
      toast(st, `VIP «${def.name}» активирован!`, "gem");
      return st;
    }

    case "START_RUN": {
      if (s.run.active) return s;
      const kind = a.kind;
      if (kind === "portal" && !featureUnlocked(s, "portal")) {
        const st0 = { ...s };
        toast(st0, `Портал откроется в акте ${UNLOCK.portal}`, "warn");
        return st0;
      }
      const depth = kind === "portal"
        ? Math.min(Math.max(1, a.depth || 1), Math.max(1, s.portalDepth))
        // Экспедиция: ключ — руна этапа. Этап определяется тиром руны в инвентаре
        // (или a.depth из UI), ниже свежим сейвам инициализируем expeditionDepth.
        : Math.min(Math.max(1, a.depth || 1), Math.max(1, s.expeditionDepth ?? 1), EXPEDITION_MAX_TIER);
      // Цена входа зависит от глубины, поэтому проверяем её уже после того, как
      // глубина ограничена открытой лестницей.
      const bloodCost = kind === "portal" ? portalEntryCost(depth) : 0;
      if (bloodCost > 0 && s.blood < bloodCost) {
        const st0 = { ...s };
        const word = bloodCost === 1 ? "каплю" : bloodCost < 5 ? "капли" : "капель";
        toast(st0, `Нужна ещё ${bloodCost} ${word} Крови Демона — выбивай боссов в Экспедиции`, "warn");
        return st0;
      }
      const needTier = EXPEDITION_TIERS.find(t => t.tier === depth) ?? EXPEDITION_TIERS[0];
      if (kind === "exp" && depth > 1) {
        // «Ключ» этапа: скрафченная руна нужного тира. Потребляем её на входе.
        const idx = s.runes.inventory.findIndex(i => (i.tier ?? 1) >= depth && i.count > 0);
        if (idx < 0) {
          const st0 = { ...s };
          const cost = needTier.runeCost.map(m => `${RESOURCE_ICON[m.type]}×${m.amount}`).join(" ");
          toast(st0, `Нужна руна этапа ${needTier.roman}! Крафт в Мастерской: ${cost}`, "warn");
          return st0;
        }
        const st1 = {
          ...s,
          runes: {
            inventory: s.runes.inventory
              .map((entry, i) => (i === idx ? { ...entry, count: entry.count - 1 } : entry))
              .filter(entry => entry.count > 0),
          },
        };
        toast(st1, `Руна этапа ${needTier.roman} поглощена Бездной`, "gem");
        const st = startRunFrom(st1, kind, depth);
        pushLog(st, `Экспедиция ${needTier.roman}: фарм на паузе — герой в Бездне`);
        return st;
      }
      const st = startRunFrom(s, kind, depth);
      pushLog(st, kind === "portal" ? "Портал Бездны поглотил героя. Назад — только с лутом" : "Экспедиция началась! Фарм на паузе — герой в Бездне");
      return st;
    }

    case "ABANDON_RUN": {
      if (!s.run.active) return s;
      const st: GameState = { ...s, run: { ...s.run }, hero: { ...s.hero }, totals: { ...s.totals } };
      return endRun(st, false, true);
    }

    case "RUN_CAST": {
      if (!s.run.active || !s.run.enemy || s.modal) return s;
      // Граница волны общая для всех источников урона: ручной каст в окно входа
      // ваншотил только что заспавнённую тварь до того, как игрок её увидел.
      if ((s.run.spawnT || 0) > 0) return s;
      const def = SKILLS.find(k => k.id === a.id);
      if (!skillAllowed(def, s.hero.classId, s.path, s.hero.level)) return s;
      if (s.hero.level < def.unlockLevel) return s;
      if ((s.run.cds[a.id] || 0) > 0 || (s.run.gcdT || 0) > 0 || (s.run.tapLockT || 0) > 0) return s;
      const st: GameState = { ...s, run: { ...s.run, cds: { ...s.run.cds }, fx: [...s.run.fx], skillFx: [...s.run.skillFx] }, totals: { ...s.totals } };
      st.run.cds[a.id] = def.cd * (1 - runStats(s).cooldownPct / 100);
      st.run.gcdT = SKILL_GCD;
      st.run.tapLockT = SKILL_TAP_LOCK;
      st.totals.casts += 1;
      st.weekly.casts += 1;
      const rs = runStats(s);
      const lvl = s.skills[a.id] || 1;
      const castWave = st.run.wave;
      let dealt = 0;
      for (let i = 0; i < def.hits(lvl) && st.run.active && st.run.wave === castWave; i++) dealt += runHeroHit(st, def.mult(lvl) * skillDamageMult(st, rs, def.id), true);
      if (def.heal) st.run.hp = healFromSkill(st.run.hp, rs.maxHp, dealt, def.heal(lvl));
      if (def.slow && st.run.enemy && st.run.wave === castWave) st.run.enemyT = Math.max(0, st.run.enemyT - 1);
      if (def.freeze && st.run.enemy && st.run.wave === castWave) freeze(st.run, def.freeze(lvl), st.run.enemy.boss);
      if (def.vuln && st.run.enemy && st.run.wave === castWave) vuln(st.run, def.vuln(lvl) + (rs.vulnBonus || 0));
      if (def.cdr) rushCds(st.run.cds, a.id, def.cdr(lvl));
      runSkillFx(st, def);
      return st;
    }

    case "RUN_USE_POTION": {
      if (!s.run.active || s.hero.potions <= 0) return s;
      // Глотков на забег ограниченно (см. RUN_POTION_CHARGES): иначе полный пояс
      // превращает цену лестницы в формальность.
      const used = s.run.potUses || 0;
      if (used >= RUN_POTION_CHARGES) return s;
      const st: GameState = { ...s, hero: { ...s.hero }, run: { ...s.run }, totals: { ...s.totals } };
      const rs = runStats(s);
      if (st.run.hp >= rs.maxHp) return s;
      st.hero.potions -= 1;
      st.run.potUses = used + 1;
      st.run.hp = Math.min(rs.maxHp, st.run.hp + rs.maxHp * 0.45);
      st.totals.potions += 1;
      return st;
    }

    case "RUN_CLOSE": {
      const st: GameState = { ...s, modal: null, battle: { ...s.battle, paused: false }, run: { ...newRun() } };
      st.hero.hp = Math.max(st.hero.hp, 1);
      pushLog(st, "Герой вернулся с экспедиции. Фарм продолжается");
      return st;
    }

    case "BUY_RUN_MOD": {
      const def = RUN_MODS.find(m => m.id === a.id);
      if (!def) return s;
      const chain = Object.values(s.runMods || {}).reduce((n: number, v: number) => n + (v || 0), 0);
      const stacks = s.runMods?.[def.id] || 0;
      if (stacks >= RUN_MOD_STACK_MAX || chain >= RUN_MOD_LOADOUT_MAX) return s;
      const cost = runModCost(def, chain);
      const st: GameState = { ...s, runMods: { ...s.runMods }, modUses: { ...s.modUses } };
      if (s.shards < cost) { toast(st, "Не хватает осколков бездны", "warn"); return st; }
      st.shards -= cost;
      st.runMods[def.id] = stacks + 1;
      st.modUses[def.id] = (st.modUses[def.id] || 0) + 1;
      toast(st, `Алтарь: «${def.name}» в связке ×${stacks + 1} — сгорит при входе`, "gem");
      return st;
    }

    /* ---------- КАМЕНЬ БОГА ---------- */
    case "BUY_GODSTONE": {
      if (s.godstone != null) return s;
      const st = { ...s, hero: { ...s.hero } };
      if (s.hero.gems < GODSTONE.price) { toast(st, "Не хватает кристаллов", "warn"); return st; }
      st.hero.gems -= GODSTONE.price;
      st.godstone = 0;
      toast(st, "Камень Бога пробуждён! Теперь точи его в экране Героя", "gem");
      return st;
    }

    case "UP_GODSTONE": {
      if (s.godstone == null) return s;
      const lvl = s.godstone;
      const cost = GODSTONE.cost(lvl);
      const st = { ...s, hero: { ...s.hero } };
      if (s.hero.gold < cost) { toast(st, "Не хватает золота на ритуал", "warn"); return st; }
      st.hero.gold -= cost;
      const chance = GODSTONE.chance(lvl);
      if (Math.random() * 100 < chance) {
        st.godstone = lvl + 1;
        toast(st, `Камень Бога впитал силу: ур. ${lvl + 1}!`, "gem");
      } else {
        toast(st, `Камень отторг подношение (шанс был ${chance}%)…`, "warn");
      }
      return st;
    }

    /* ---------- ДУЭЛИ ---------- */
    case "DUEL_SEARCH": {
      const st = { ...s, duel: { ...s.duel, cds: { ...s.duel.cds }, fx: [...s.duel.fx], log: [...s.duel.log] } };
      if (st.duel.state === "search" || st.duel.state === "fight") return s;
      if (st.duel.tokens < 1) { toast(st, "Нет жетонов дуэлей. +1 каждый день", "warn"); return st; }
      st.duel.tokens -= 1;
      st.duel.state = "search";
      st.duel.searchT = 2.2 + Math.random() * 1.2;
      st.duel.result = null;
      return st;
    }

    case "DUEL_FOUND": {
      const st = { ...s, duel: { ...s.duel, cds: { ...s.duel.cds }, fx: [...s.duel.fx], log: [...s.duel.log] } };
      if (st.duel.state !== "search") return s;
      st.duel.foe = genFoe(st, a.opponent ?? undefined);
      st.duel.rated = false; st.duel.replay = null; st.duel.replayT = 0; st.duel.fighters = null;
      st.duel.heroHp = getStats(st).maxHp;
      st.duel.heroT = 0; st.duel.foeT = 0; st.duel.skillT = 3; st.duel.foeSkillT = 4;
      st.duel.state = "confirm";
      const src = st.duel.foe.isBot ? "Бот найден" : "Соперник найден";
      st.duel.log = [`${src}: ${st.duel.foe.name} (MMR ${st.duel.foe.mmr})`, ...st.duel.log].slice(0, 5);
      return st;
    }

    // Сервер уже посчитал бой: остаётся его проиграть. Сюда попадает только
    // настоящий ответ /api/duel/opponent, поэтому цифры рейтинга не подделать.
    case "DUEL_RESOLVED": {
      if (s.duel.state !== "search") return s;
      const d = a.duel;
      const foeF = d.fighters[1];
      const st = { ...s, hero: { ...s.hero }, totals: { ...s.totals }, duel: { ...s.duel, cds: { ...s.duel.cds }, fx: [], skillFx: [], log: [...s.duel.log] } };
      st.duel.foe = {
        name: d.foe.name || "Герой", classId: foeF.classId, mmr: d.foe.before,
        maxHp: foeF.maxHp, hp: foeF.maxHp, dmg: foeF.dmg, as: foeF.as,
        crit: foeF.crit, critDmg: foeF.critDmg, power: duelPower(foeF),
        serverId: d.foe.id, isBot: false,
      };
      st.duel.fighters = d.fighters;
      st.duel.replay = d.result;
      st.duel.replayT = 0;
      st.duel.rated = true;
      st.duel.heroHp = d.fighters[0].maxHp;
      st.duel.mmr = d.mmr;
      st.duel.delta = d.delta;
      st.duel.place = d.place;
      st.duel.streak = d.streak;
      st.duel.bestStreak = d.bestStreak;
      st.duel.placementLeft = d.placementLeft;
      st.duel.provisional = d.provisional;
      st.duel.duelsToday = (s.duel.duelsToday || 0) + 1;
      if (d.won) { st.duel.wins += 1; tally(st, "duels"); } else st.duel.losses += 1;
      st.hero.gold += d.reward.gold;
      st.totals.goldEarned += d.reward.gold;
      if (d.reward.gems) st.hero.gems += d.reward.gems;
      if (d.reward.tokens) st.duel.tokens = Math.min(DUEL_TOKENS_MAX, st.duel.tokens + d.reward.tokens);
      st.duel.reward = d.reward.gold;
      st.duel.result = d.won ? "win" : "lose";
      st.duel.state = "confirm";
      // Очки турнирной лестницы идут только из серверных боёв: у спарринга нет
      // записи в duel_history, и накрутить его нечем.
      gainTournamentPoints(st, d.won);
      st.duel.log = [
        `${d.foe.name} (MMR ${d.foe.before}): MMR ${d.delta >= 0 ? "+" : ""}${d.delta}${d.provisional ? " · калибровка" : ""}`,
        ...st.duel.log,
      ].slice(0, 5);
      return st;
    }

    case "DUEL_STATS": {
      const st = { ...s, duel: { ...s.duel } };
      st.duel.mmr = a.mmr;
      if (a.place) st.duel.place = a.place;
      if (a.streak != null) st.duel.streak = a.streak;
      if (a.bestStreak != null) st.duel.bestStreak = a.bestStreak;
      if (a.placementLeft != null) st.duel.placementLeft = a.placementLeft;
      if (a.duelsToday != null) st.duel.duelsToday = a.duelsToday;
      return st;
    }

    case "DUEL_CONFIRM": {
      const st = { ...s, duel: { ...s.duel, state: "fight" as const, replayT: 0 } };
      return st;
    }

    // Промотать серверный реплей: рейтинг уже применён, ждать исхода незачем.
    case "DUEL_SKIP": {
      if (!s.duel.rated || s.duel.state !== "fight" || !s.duel.replay) return s;
      return { ...s, duel: { ...s.duel, state: "result" as const, replayT: s.duel.replay.secs + REPLAY_TAIL } };
    }

    case "DUEL_CAST": {
      const def = SKILLS.find(k => k.id === a.id);
      if (!skillAllowed(def, s.hero.classId, s.path, s.hero.level)) return s;
      const st = { ...s, duel: { ...s.duel, cds: { ...s.duel.cds }, fx: [...s.duel.fx], skillFx: [...s.duel.skillFx], log: [...s.duel.log] } };
      if (st.duel.state !== "fight" || !st.duel.foe || st.duel.rated) return s;
      if (s.hero.level < def.unlockLevel || (st.duel.cds[a.id] || 0) > 0 || (st.duel.gcdT || 0) > 0 || (st.duel.tapLockT || 0) > 0) return s;
      st.duel.cds[a.id] = def.cd * (1 - getStats(s).cooldownPct / 100);
      st.duel.gcdT = SKILL_GCD;
      st.duel.tapLockT = SKILL_TAP_LOCK;
      const stats = getStats(s);
      const lvl = s.skills[a.id] || 1;
      const hits = def.hits(lvl);
      let dealt = 0;
      for (let i = 0; i < hits; i++) {
        const isCrit = Math.random() * 100 < stats.crit;
        let dmg = stats.dmg * def.mult(lvl) * (0.9 + Math.random() * 0.2) * skillDamageMult(st, stats, def.id) * vulnMult(st.duel);
        if (isCrit) dmg *= stats.critDmg / 100;
        const d = Math.max(1, Math.round(dmg));
        dealt += d;
        st.duel.foe = { ...st.duel.foe, hp: st.duel.foe.hp - d };
        if (stats.lifesteal > 0) st.duel.heroHp = Math.min(stats.maxHp, st.duel.heroHp + d * stats.lifesteal / 100);
        duelFx(st, fmt(d), isCrit ? "crit" : "skill", 55 + Math.random() * 30, 25 + Math.random() * 30);
      }
      if (def.heal) st.duel.heroHp = healFromSkill(st.duel.heroHp, stats.maxHp, dealt, def.heal(lvl));
      if (def.slow) st.duel.foeT = Math.max(0, st.duel.foeT - 1);
      if (def.freeze) freeze(st.duel, def.freeze(lvl));
      if (def.vuln) vuln(st.duel, def.vuln(lvl) + (stats.vulnBonus || 0));
      if (def.cdr) rushCds(st.duel.cds, a.id, def.cdr(lvl));
      duelSkillFx(st, def);
      st.duel.log = [`Ваш «${def.name}» попадает в цель!`, ...st.duel.log].slice(0, 5);
      if (st.duel.foe.hp <= 0) return duelFinish(st, true);
      return st;
    }

    case "DUEL_CLOSE": {
      const st = { ...s, duel: { ...s.duel, state: "idle" as const, foe: null, rated: false, replay: null, replayT: 0, fighters: null, fx: [], log: [] } };
      return st;
    }

    case "DUEL_RANK_CLAIM": {
      const st = { ...s, hero: { ...s.hero, gold: s.hero.gold + a.gold, gems: s.hero.gems + a.gems }, duel: { ...s.duel, rankClaimed: true } };
      return st;
    }

    case "SUMMON_BOSS": {
      if (!s.battle.bossLocked) return s;
      const st = { ...s, battle: { ...s.battle, cds: { ...s.battle.cds }, bossLocked: false, log: [...s.battle.log] } };
      // Босс приходит на «своей» волне (кратной 10): вызов с волны 1 подарил бы
      // дешёвого главаря и мгновенное открытие следующей зоны.
      st.battle.wave = Math.max(10, Math.ceil(st.battle.wave / 10) * 10);
      st.battle.heroT = 0;
      st.battle.enemyT = 0;
      const power = getStats(st);
      st.battle.enemy = spawnEnemy(st.battle.zone, st.battle.wave, false, raidTier(st));
      pushLog(st, "Босс призван! Он недоволен, что его разбудили");
      return st;
    }

    case "CHOOSE_PATH": {
      const def = ASCENDANCIES.find(p => p.id === a.id);
      if (!def) return s;
      if (def.classId !== s.hero.classId) return s;
      if (s.path === a.id) return s;
      // Свободная смена пути = бесплатный сброс очков Атласа: ветки лежат в
      // s.atlas по id ноды, и игрок мог перераспределить вложенное между
      // «Пиромантом» и «Архимагом» хоть перед каждым боем. Первый выбор
      // свободен, дальше — ATLAS_SWITCH_COST кристаллами.
      if (s.path && s.hero.gems < ATLAS_SWITCH_COST) {
        const st = { ...s, hero: { ...s.hero } };
        toast(st, `Смена восхождения стоит ${ATLAS_SWITCH_COST} кристаллов`, "warn");
        return st;
      }
      const st = { ...s, hero: { ...s.hero }, skills: { ...s.skills } };
      if (s.path) st.hero.gems -= ATLAS_SWITCH_COST;
      toast(st, s.path ? `Восхождение сменено на «${def.name}» (−${ATLAS_SWITCH_COST} крист.)` : `Выбрано восхождение «${def.name}»`, "gem");
      st.path = a.id;
      // Эксклюзив пути стартует с ранга скилла, который он вытесняет: выбор
      // «Пироманта» не должен ронять урон накачанного «Ледяного раскола».
      for (const k of skillsFor(def.classId, a.id)) {
        if (k.path && k.replaces && !st.skills[k.id]) st.skills[k.id] = Math.max(1, st.skills[k.replaces] || 1);
      }
      return st;
    }

    case "ATLAS_UP": {
      const node = ATLAS_NODES.find(n => n.id === a.id);
      if (!node) return s;
      const rank = s.atlas?.[a.id] || 0;
      if (rank >= node.max) return s;
      const spent = atlasPointsSpent(s.atlas || {});
      // Считать по atlasPoints, а не только по уровню героя: после 60-го уровня
      // очки даёт Путь, и на прежней проверке они оставались витриной — интерфейс
      // показывал свободные очки, а кнопка молча отказывала.
      const avail = atlasPoints(s);
      if (spent >= avail) { toast(s, "Нет очков атласа — их дают уровни героя и Пути", "warn"); return s; }
      const st = { ...s, atlas: { ...(s.atlas || {}), [a.id]: rank + 1 } };
      return st;
    }

    case "PARTY_START": {
      if (s.party && s.party.state === "fight") return s;
      const dun = DUNGEONS.find(x => x.tier === a.tier);
      if (!dun) return s;
      const st = { ...s, daily: { ...s.daily }, totals: { ...s.totals }, hero: { ...s.hero } };
      if (s.hero.level < dun.minLevel) { toast(st, `Нужен ${dun.minLevel} уровень героя`, "warn"); return st; }
      if (s.totals.partyWins < dun.needWins) { toast(st, `Нужно ${dun.needWins} побед в пати`, "warn"); return st; }
      if (st.daily.tickets < 1) { toast(st, "Нет билетов пати. +3 каждый день, ещё два — за рекламу", "warn"); return st; }
      st.daily.tickets -= 1;
      const stats = getStats(s);
      const pTarget = { armor: dun.tier * 55, resist: dun.tier * 4, lvl: dun.minLevel + dun.tier * 2 };
      st.party = spawnParty(dun, stats, s.hero.level, a.bots, combatDps(s, stats, pTarget));
      st.battle.paused = true;
      pushLog(st, `Пати вошла в «${dun.name}». Босс уже точит зубы`);
      return st;
    }

    case "PARTY_CLOSE": {
      return { ...s, party: null, battle: { ...s.battle, paused: false } };
    }

    case "CLAIM_AD": {
      const slot = AD_SLOTS[a.kind];
      if (!slot) return s;
      const day = todayStr();
      const claims = s.adClaims?.day === day ? s.adClaims.kinds : {};
      const used = claims[a.kind] || 0;
      const total = Object.keys(claims).reduce((n, k) => n + (claims[k] || 0), 0);
      // Считаем только после подтверждённого показа: награда одна на ролик, а общий
      // бюджет закрывает и спам кнопки, и перебор по списку слотов.
      if (used >= slot.daily || total >= AD_DAILY_TOTAL) return s;

      /* Слоты без валютной награды. Потолок у каждого берётся из AD_SLOTS, а
         сундук вообще не принимает предмет от клиента: вещь генерируется здесь,
         иначе блоб сейва стал бы способом выдать себе любой аффикс. */
      if (a.kind === "revive") {
        if (!(s.battle.respawnT > 0)) return s;
        const st0: GameState = {
          ...s, hero: { ...s.hero }, battle: { ...s.battle },
          adClaims: { day, kinds: { ...claims, revive: used + 1 } },
        };
        st0.battle.respawnT = 0;
        st0.battle.deathStreak = 0;
        st0.hero.hp = Math.max(1, Math.round(getStats(st0).maxHp * 0.5));
        toast(st0, "Ролик досмотрен: герой встал и готов драться", "gem");
        return st0;
      }
      if (a.kind === "bp_xp" || a.kind === "craft_mats" || a.kind === "chest") {
        const st1: GameState = {
          ...s, hero: { ...s.hero }, totals: { ...s.totals }, resources: { ...s.resources },
          inv: [...s.inv], battlePass: { ...s.battlePass },
          adClaims: { day, kinds: { ...claims, [a.kind]: used + 1 } },
        };
        if (a.kind === "bp_xp") {
          gainBattlePass(st1, Math.max(0, Math.min(slot.bpXp || 0, Math.round(Number(a.bpXp) || 0))));
        }
        if (a.kind === "craft_mats") {
          const allowed = slot.mats || {};
          const got = a.mats || {};
          for (const key of Object.keys(allowed)) {
            const add = Math.max(0, Math.min(allowed[key] || 0, Math.round(Number(got[key]) || 0)));
            if (add > 0) st1.resources[key] = (st1.resources[key] || 0) + add;
          }
          toast(st1, "Ролик досмотрен: материалы в мастерской", "loot");
        }
        if (a.kind === "chest" && slot.chest) {
          st1.uidSeq += 1;
          const it = genItem(progressIlvl(st1, slot.chest.ilvlBonus), slot.chest.minRarity, st1.hero.classId, getStats(s).luck, st1.uidSeq, undefined, undefined, slot.chest.cap);
          st1.totals.items += 1;
          if (it.rarity === 4) st1.totals.legendaries += 1;
          if (st1.inv.length >= INV_CAP) {
            st1.hero.gold += it.sell; st1.totals.goldEarned += it.sell;
            toast(st1, `Рюкзак полон — ${it.name} продан`, "gold");
          } else {
            st1.inv.push(it);
            toast(st1, `Из сундука: ${it.name}`, "loot");
          }
        }
        return st1;
      }
      if (a.kind === "spark" || a.kind === "shop_refresh") {
        const st2: GameState = {
          ...s, hero: { ...s.hero }, resources: { ...s.resources },
          shop: { ...(s.shop ?? newShop()) },
          adClaims: { day, kinds: { ...claims, [a.kind]: used + 1 } },
        };
        if (a.kind === "spark") {
          st2.resources[SPARK_KEY] = (st2.resources[SPARK_KEY] || 0) + (slot.sparks || 1);
          toast(st2, "Ролик досмотрен: +1 Искра Пустоты", "gem");
        } else {
          const period = shopPeriod(Date.now());
          st2.shop = { ...st2.shop, period, refresh: st2.shop.period === period ? st2.shop.refresh + 1 : 1, bought: [] };
          toast(st2, "Ролик досмотрен: витрина обновлена", "gem");
        }
        return st2;
      }
      let gold = 0;
      let xp = 0;
      let potions = 0;
      let blood = 0;
      let ticket = 0;
      if (a.kind === "offline_bonus") {
        // Удваивается ровно последнее окно простоя: его суммы клиент запомнил при
        // начислении, сервер держит свою копию и метку «уже удвоено».
        const win = Number(s.meta?.lastOfflineSec) || 0;
        const fresh = Date.now() - (Number(s.meta?.lastOfflineAt) || 0) < 24 * 3600_000;
        const ceilGold = Math.round(Number(s.meta?.lastOfflineGold) || 0);
        const ceilXp = Math.round(Number(s.meta?.lastOfflineXp) || 0);
        if (win < OFFLINE_MIN_SEC || !fresh || ceilGold <= 0) return s;
        gold = Math.max(0, Math.min(Math.round(Number(a.gold)) || 0, ceilGold));
        xp = Math.max(0, Math.min(Math.round(Number(a.xp)) || 0, ceilXp));
      } else {
        potions = Math.max(0, Math.min(slot.potions || 0, Math.round(Number(a.potions)) || 0));
        blood = Math.max(0, Math.min(slot.blood || 0, Math.round(Number(a.blood)) || 0));
        ticket = Math.max(0, Math.min(slot.ticket || 0, Math.round(Number(a.ticket)) || 0));
      }
      const st: GameState = {
        ...s,
        hero: { ...s.hero },
        totals: { ...s.totals },
        daily: { ...s.daily },
        modal: s.modal?.t === "offline" ? null : s.modal,
        adClaims: { day, kinds: { ...claims, [a.kind]: used + 1 } },
      };
      st.hero.gold += gold;
      st.totals.goldEarned += gold;
      gainXp(st, xp, true);
      st.hero.potions = Math.min(POTION_CAP, st.hero.potions + potions);
      if (blood > 0) {
        st.blood += blood;
        st.totals.blood += blood;
      }
      // Билет из рекламы — сверх дневной выдачи, но не выше PARTY_TICKETS_MAX.
      if (ticket > 0) st.daily.tickets = Math.min(PARTY_TICKETS_MAX, st.daily.tickets + ticket);
      if (gold || xp) toast(st, `Реклама: +${fmt(gold)} зол. · +${fmt(xp)} оп.`, "gold");
      else if (potions) toast(st, `Реклама: +${potions} зелья`, "loot");
      else if (blood) toast(st, `Реклама: +${blood} капли Крови Демона`, "gem");
      else if (ticket) toast(st, "Реклама: +1 попытка пати", "gem");
      return st;
    }

    case "CLAIM_ACTIVITY": {
      const activity = s.activity ?? { day: 1, claimed: [], lastClaimDate: "" };
      if (activity.lastClaimDate === todayStr()) return s;
      const day = Math.max(1, Math.min(7, activity.day || 1));
      const reward = LOGIN_REWARDS[day - 1];
      const st = { ...s, hero: { ...s.hero }, modal: null, activity: { ...activity, claimed: [...activity.claimed] }, totals: { ...s.totals } };
      st.hero.gold += reward.gold;
      st.hero.gems += reward.gems;
      givePotions(st, reward.potions);
      st.totals.goldEarned += reward.gold;
      st.activity.claimed.push(day);
      st.activity.lastClaimDate = todayStr();
      st.activity.day = day >= 7 ? 1 : day + 1;
      if (day >= 7) st.activity.claimed = [];
      toast(st, `Награда за вход: день ${day}`, "gem");
      return st;
    }

    case "ONLINE_CLAIM": {
      const on = s.online;
      if (!on || on.date !== todayStr() || on.claimed || on.sec < ONLINE_BONUS.sec) return s;
      const st: GameState = {
        ...s,
        hero: { ...s.hero },
        totals: { ...s.totals },
        daily: { ...s.daily },
        campaign: { ...s.campaign },
        online: { ...on, claimed: true },
      };
      st.hero.gems += ONLINE_BONUS.gems;
      st.blood += ONLINE_BONUS.blood;
      st.totals.blood += ONLINE_BONUS.blood;
      // Проходка в награде — подарок, а не «драп»: суточный лимит выпадения
      // (passToday) не трогаем, иначе банер ещё и rez-кап подъедал.
      st.campaign.passes = (st.campaign.passes ?? 0) + ONLINE_BONUS.passes;
      st.daily.tickets = Math.min(PARTY_TICKETS_MAX, st.daily.tickets + ONLINE_BONUS.tickets);
      toast(st, "Бонус за онлайн: кристаллы, капли, проходка и попытка пати", "gem");
      return st;
    }

    case "CLAIM_SEASON_TIER": {
      const ev = activeSeasonalEvent();
      if (!ev || s.seasonal.id !== ev.id) return s;
      const tier = ev.tiers[a.idx];
      if (!tier || s.seasonal.claimed.includes(a.idx) || s.seasonal.points < tier.pts) return s;
      const st = { ...s, hero: { ...s.hero }, seasonal: { ...s.seasonal, claimed: [...s.seasonal.claimed, a.idx] }, totals: { ...s.totals } };
      const r = tier.reward;
      if (r.gold) { st.hero.gold += r.gold; st.totals.goldEarned += r.gold; }
      if (r.gems) st.hero.gems += r.gems;
      if (r.potions) givePotions(st, r.potions);
      if (r.box) {
        const ilvl = autoIlvl(st.battle.zone, st.battle.wave, false) + 6;
        st.uidSeq += 1;
        const it = genItem(ilvl, r.box.minRarity, st.hero.classId, getStats(st).luck, st.uidSeq, undefined, undefined, RARITY_SOURCE_CAP.shop);
        st.totals.items += 1;
        if (it.rarity === 4) st.totals.legendaries += 1;
        if (st.inv.length >= INV_CAP) { st.hero.gold += it.sell; st.totals.goldEarned += it.sell; toast(st, `Рюкзак полон — ${it.name} продан`, "gold"); }
        else { st.inv = [...st.inv, it]; toast(st, `Награда ивента: ${it.name}`, "loot"); }
      } else {
        toast(st, `Награда ивента «${ev.name}» получена`, "gem");
      }
      return st;
    }

    case "CLOSE_MODAL": return { ...s, modal: null };
    case "DISMISS_TOAST": return { ...s, toasts: s.toasts.filter(t => t.id !== a.id) };
    case "RESET": {
      try { const k = getSaveKey(); if (k) localStorage.removeItem(k); } catch { /* noop */ }
      // Перенос «поверх облака» объявляет сервер: пустой сейв он примет только
      // после удаления персонажа (облако уже пусто) или по одноразовому nonce из
      // /api/state/reset-intent. Флаг в состоянии для этого не нужен — и не должен
      // жить в блобе, иначе это была бы привилегия, которую игрок выдаёт себе сам.
      return newGame();
    }
    
    // === НОВЫЕ ДЕЙСТВИЯ ===
    case "PRESTIGE_DO": {
      const info = prestigeInfo(s);
      if (!info.ready) return s;
      // Пассивки живут вне hero и раньше переживали сброс: герой входил во второй
      // цикл с полной силой первого, а prestige переставал быть выбором.
      // Возвращаем вложенные очки полностью. Половина — верная цена для сброса раз
      // в месяц, но при суточном ритме дерево вычитается геометрически и за неделю
      // от него оставался ноль (замер: «пассивки 0» на 7-й и 30-й сутки). Потеря
      // сейчас в другом: атлас, зоны и обе лестницы забегов обнуляются.
      const spentPassives = Object.values(s.passives).reduce((sum, r) => sum + r, 0);
      const refund = spentPassives;
      return {
        ...s,
        prestige: {
          count: s.prestige.count + 1,
          essence: s.prestige.essence + info.essenceGain,
          bonuses: s.prestige.bonuses,
          talents: s.prestige.talents,
        },
        // Сброс прогресса. Класс, имя и кристаллы брать из newGame() нельзя:
        // престиж молча превращал лучника в мага и сжигал купленную валюту.
        battle: { ...newGame().battle },
        hero: {
          ...newGame().hero,
          classId: s.hero.classId,
          name: s.hero.name,
          gems: s.hero.gems,
          // Уровень героя вечный: опыт в этой игре — месячная валюта, и сброс
          // до 1-го съедал весь дневной доход на обратный подъём (замер: Путь
          // встал на 23-м уровне, потому что 1.2М опыта уходили на повторный
          // забег 1→59 каждый день). Сброс забирает зоны, пассивки, атлас и
          // лестницы забегов — этого достаточно, чтобы он был решением, а не
          // самоковом.
          level: s.hero.level,
          xp: 0,
          skillPoints: s.hero.skillPoints + refund,
        },
        // Сброс откатывает карту мира и обе лестницы забегов. Без этого престиж
        // был кнопкой: зоны оставались открытыми, «готово» горело сразу, а
        // эссенция капала каждую минуту (замер: 525 сбросов за 26 дней).
        // Теперь цикл = снова пройти зоны и поднять этапы — несколько дней игры.
        zones: Math.max(1, Math.min(PRESTIGE_CONFIG.zonesAfterReset, s.zones)),
        bossDone: newGame().bossDone,
        daily: { ...s.daily, prestigeDate: todayStr() },
        zoneClears: {},
        // Цепочка играется заново: уровни и шмот герой не теряет, поэтому второй
        // круг короче первого — замер chain.sim: 3.18 ч против 5.30 ч у первого.
        // Материалы при этом платятся вдвое (CHAIN_LOOP_REWARD_DIVISOR), иначе
        // сброс раз в сутки становился бы конвейером на полную ставку. Награды
        // актов остаются разовыми (campaign.claimed переживает сброс).
        chain: { step: 0, kills: {} },
        expeditionDepth: 1,
        portalDepth: 1,
        passives: {},
        // Очки атласа даёт уровень героя, а он обнуляется — вложенные ранги
        // иначе остались бы висеть бесплатным наследием первого цикла.
        atlas: {},
      };
    }
    
    case "PRESTIGE_BUY_BONUS": {
      const bonusDef = PRESTIGE_BONUSES.find(b => b.id === a.stat);
      if (!bonusDef) return s;
      const currentRank = s.prestige.bonuses[a.stat] || 0;
      if (currentRank >= bonusDef.maxLevel) return s;
      const cost = Math.floor(bonusDef.costBase * Math.pow(bonusDef.costMult, currentRank));
      if (s.prestige.essence < cost) return s;
      return {
        ...s,
        prestige: {
          ...s.prestige,
          essence: s.prestige.essence - cost,
          bonuses: { ...s.prestige.bonuses, [a.stat]: currentRank + 1 },
        },
      };
    }
    
    case "PRESTIGE_BUY_TALENT": {
      const talentDef = PRESTIGE_TALENTS.find(t => t.id === a.talentId);
      if (!talentDef) return s;
      const currentRank = s.prestige.talents[a.talentId] || 0;
      if (currentRank >= talentDef.max) return s;
      const cost = talentDef.costBase * (currentRank + 1);
      const totalTalentPoints = Object.values(s.prestige.talents).reduce((sum, v) => sum + v, 0);
      const availablePoints = s.prestige.count * PRESTIGE_CONFIG.talentPointsPerPrestige - totalTalentPoints;
      if (availablePoints < cost) return s;
      return {
        ...s,
        prestige: {
          ...s.prestige,
          talents: { ...s.prestige.talents, [a.talentId]: currentRank + 1 },
        },
      };
    }
    
    case "BESTIARY_CLAIM": {
      const entry = s.bestiary.entries[a.mobKey];
      // «Изучено» — это BESTIARY_STUDY_KILLS убийств конкретного вида, а не
      // факт, что монстр вообще попался на глаза.
      if (!entry || entry.claimed || entry.kills < BESTIARY_STUDY_KILLS) return s;
      return {
        ...s,
        bestiary: {
          ...s.bestiary,
          entries: { ...s.bestiary.entries, [a.mobKey]: { ...entry, claimed: true } },
        },
        hero: { ...s.hero, gold: s.hero.gold + BESTIARY_STUDY_GOLD },
        totals: { ...s.totals, goldEarned: s.totals.goldEarned + BESTIARY_STUDY_GOLD },
      };
    }
    
    case "GUILD_BOSS_START": {
      if (s.guildBoss && s.guildBoss.active && !s.guildBoss.claimed) return s;
      const now = Date.now();
      const durationMs = 24 * 60 * 60 * 1000;
      const bossLevel = Math.max(1, Math.floor(s.hero.level / 5));
      const bossDef = GUILD_BOSSES[Math.min(bossLevel - 1, GUILD_BOSSES.length - 1)];
      const bossHp = bossDef ? bossDef.hp * bossLevel : 500000 * Math.pow(1.5, bossLevel - 1);
      const bossDmg = bossDef ? bossDef.dmg * bossLevel : 50 * Math.pow(1.3, bossLevel - 1);
      const stats2 = getStats(s);
      const boss: GuildBossS = {
        active: true,
        bossKey: bossDef?.id ?? `guild_boss_${bossLevel}`,
        bossName: bossDef?.name ?? `Гильдейский Босс ${bossLevel} ур.`,
        bossHp,
        bossMaxHp: bossHp,
        bossDmg,
        hp: bossHp,
        maxHp: bossHp,
        name: `Босс Гильдии`,
        level: bossLevel,
        timeElapsed: 0,
        personalDamage: 0,
        attacksLeft: -1,
        expiresAt: now + durationMs,
        damageDealt: 0,
        guildDamage: 0,
        rewardPending: false,
        rewardClaimed: false,
        claimed: false,
        leaderboard: [],
        heroHp: stats2.maxHp,
        heroMaxHp: stats2.maxHp,
        // Таймер отсчитывается ВВЕРХ от 0 (так его читает UI), поэтому 0 —
        // это «первый удар босса через bossAttackInterval секунд».
        bossAttackT: 0,
        playerAttackT: 0,
        isFighting: true,
        bossLocked: false,
        rewardRuneId: null,
        fx: [],
        log: [],
      };
      return { ...s, guildBoss: boss };
    }

    case "GUILD_BOSS_ATTACK": {
      const gb = s.guildBoss;
      if (!gb || !gb.active || gb.claimed || gb.hp <= 0 || !gb.isFighting) return s;
      
      const stats = getStats(s);
      const isCrit = Math.random() * 100 < stats.crit;
      const target = { lvl: gb.level, armor: gb.level * 10, resist: Math.min(32, gb.level * 2) };
      const damage = Math.round(damageToEnemy(stats.dmg * (isCrit ? stats.critDmg / 100 : 1),
        stats, target, heroDamageType(s.hero.classId)) * GUILD_BOSS_CONFIG_UPDATED.playerDamageMultiplier);
      const newHp = Math.max(0, gb.hp - damage);
      const newPersonalDamage = gb.personalDamage + damage;
      const newGuildDamage = gb.guildDamage + damage;
      
      const playerName = s.hero.name || "Игрок";
      const hasEntry = (gb.leaderboard || []).some(e => e.name === playerName);
      const leaderboard = (gb.leaderboard || [])
        .map(e => (e.name === playerName ? { ...e, damage: e.damage + damage } : { ...e }))
        .concat(hasEntry ? [] : [{ name: playerName, damage, losses: 0 }])
        .sort((a, b) => b.damage - a.damage);
      
      const newFx: Fx[] = [
        { id: Date.now(), text: isCrit ? `💥 ${fmt(damage)}` : `${fmt(damage)}`, kind: (isCrit ? "crit" : "dmg") as "crit" | "dmg", x: 40 + Math.random() * 20, y: 30 + Math.random() * 20, life: 0.95 },
        ...(gb.fx || [])
      ].slice(0, 14);

      const newLog = [`Вы нанесли ${fmt(damage)}${isCrit ? " (КРИТ!)" : ""}`, ...(gb.log || [])].slice(0, 5);
      
      const bossDead = newHp <= 0;

      return {
        ...s,
        totals: { ...s.totals, dmgDealt: s.totals.dmgDealt + damage },
        guildBoss: {
          ...gb,
          bossHp: newHp,
          hp: newHp,
          personalDamage: newPersonalDamage,
          damageDealt: newPersonalDamage,
          guildDamage: newGuildDamage,
          leaderboard,
          fx: newFx,
          log: newLog,
          attacksLeft: gb.attacksLeft > 0 ? gb.attacksLeft - 1 : gb.attacksLeft,
          rewardPending: bossDead ? true : gb.rewardPending,
          isFighting: bossDead ? false : gb.isFighting,
        },
      };
    }
    
    case "GUILD_BOSS_CLAIM": {
      const gb = s.guildBoss;
      if (!gb || !gb.active || gb.claimed) return s;
      
      const now = Date.now();
      const timeExpired = now >= gb.expiresAt;
      const bossDead = gb.hp <= 0;
      
      if (!bossDead && !timeExpired) return s;
      
      let goldReward = 0;
      if (gb.guildDamage > 0 && gb.personalDamage > 0) {
        const totalReward = 5000 * gb.level;
        goldReward = Math.floor((gb.personalDamage / gb.guildDamage) * totalReward);
      }
      
      const isTop1 = gb.leaderboard && gb.leaderboard.length > 0 && 
                     gb.leaderboard[0].name === (s.hero.name || "Игрок");
      if (isTop1) {
        goldReward = Math.floor(goldReward * 1.2);
      }
      
      let rewardRuneId: string | null = null;
      let newState: GameState = {
        ...s,
        hero: { ...s.hero, gold: s.hero.gold + goldReward },
        resources: { ...s.resources },
        sigilDry: { ...s.sigilDry },
        guildBoss: {
          ...gb,
          claimed: true,
          rewardClaimed: true,
          rewardPending: false,
          rewardRuneId: null, // will be set if rune is won
        }
      };

      // 1. Rune (40% chance)
      const raidTier = Math.min(EXPEDITION_MAX_TIER, 1 + Math.floor((gb.level || 1) / 3));
      if (Math.random() < 0.4) {
        const runeDef = RUNES[Math.floor(Math.random() * RUNES.length)];
        if (runeDef) {
          rewardRuneId = runeDef.id;
          const existingRuneIdx = newState.runes.inventory.findIndex(i => i.runeId === runeDef.id && (i.tier ?? 1) === raidTier);
          if (existingRuneIdx !== -1) {
            newState.runes.inventory = newState.runes.inventory.map(i => (i.runeId === runeDef.id && (i.tier ?? 1) === raidTier ? { ...i, count: i.count + 1 } : i));
          } else {
            newState.runes.inventory = [...newState.runes.inventory, { runeId: runeDef.id, count: 1, tier: raidTier }];
          }
          if (newState.guildBoss) newState.guildBoss.rewardRuneId = rewardRuneId;
          toast(newState, `Награда рейда: руна ${runeDef.name} тира ${raidTier}!`, "gem");
        }
      }

      // 2. Item (10% chance)
      if (Math.random() < 0.1) {
        // ilvl по шкале прогресса: раньше сюда попадал сам номер рейда, и
        // легендарка с босса на 450к хп выходила уровнем 3-5.
        const newItem = genItem(progressIlvl(s, (gb.level || 1) * 4), 4, s.hero.classId as ClassId, getStats(s).luck, s.uidSeq, undefined, undefined, RARITY_SOURCE_CAP.raid);
        if (newItem) {
          newState.inv = [...newState.inv, newItem];
          toast(newState, `Награда рейда: ${newItem.name}!`, "gem");
        }
      }

      // Гильдейский главарь — второй путь к Печати Обета. Без него блок зависел
      // бы от похода, а рейд и так про «стену щитов».
      if (bossDead) sigilDrop(newState, "raid", getStats(newState).luck);

      return newState;
    }
    
    case "BATTLE_PASS_CLAIM_FREE": {
      const reward = BATTLE_PASS_REWARDS_FREE.find(r => r.tier === a.tier);
      if (!reward || s.battlePass.claimedFree.includes(a.tier)) return s;
      if (s.battlePass.level < a.tier) return s;
      return grantBpReward({ ...s, battlePass: { ...s.battlePass, claimedFree: [...s.battlePass.claimedFree, a.tier] } }, reward);
    }
    
    case "BATTLE_PASS_CLAIM_PREMIUM": {
      const reward = BATTLE_PASS_REWARDS_PREMIUM.find(r => r.tier === a.tier);
      if (!reward || !s.battlePass.premium || s.battlePass.claimedPremium.includes(a.tier)) return s;
      if (s.battlePass.level < a.tier) return s;
      return grantBpReward({ ...s, battlePass: { ...s.battlePass, claimedPremium: [...s.battlePass.claimedPremium, a.tier] } }, reward);
    }
    
    case "BATTLE_PASS_BUY_PREMIUM": {
      if (s.battlePass.premium || s.hero.gems < BATTLE_PASS_CONFIG.premiumPrice) return s;
      return {
        ...s,
        battlePass: { ...s.battlePass, premium: true },
        hero: { ...s.hero, gems: s.hero.gems - BATTLE_PASS_CONFIG.premiumPrice },
      };
    }
    
    case "TITLE_SET": {
      const ownedTitles = s.titles?.owned || [];
      if (a.id !== null && !ownedTitles.includes(a.id)) return s;
      if ((s.titles?.active ?? null) === a.id) return s;
      return { ...s, titles: { owned: ownedTitles, active: a.id } };
    }

    case "PET_UNLOCK": {
      const pet = PETS.find(p => p.id === a.petId);
      if (!pet || s.pet.owned.includes(a.petId)) return s;
      // Бесплатных питомцев можно разблокировать сразу, платных — через Battle Pass или магазин
      if (!pet.free && !s.battlePass.premium) return s;
      return {
        ...s,
        pet: {
          ...s.pet,
          unlocked: true,
          owned: [...s.pet.owned, a.petId],
          pets: {
            ...s.pet.pets,
            [a.petId]: { level: 1, xp: 0, stars: 0 },
          },
        },
      };
    }
    
    case "PET_EQUIP": {
      const pet = PETS.find(p => p.id === a.petId);
      if (!pet || !s.pet.owned.includes(a.petId)) return s;
      return {
        ...s,
        pet: { ...s.pet, equipped: a.petId },
      };
    }
    
    case "PET_LEVEL_UP": {
      const petDef = PETS.find(p => p.id === a.petId);
      const petData = s.pet.pets[a.petId];
      if (!petDef || !petData) return s;
      if ((petData.level || 1) >= PET_LEVEL_CAP) return s;
      // Проверяем уровень героя (питомца нельзя улучшать ниже его уровня разблокировки)
      if (s.hero.level < petDef.unlockLevel) return s;
      const cost = petDef.levelUpCost * petData.level;
      if (s.hero.gems < cost) return s;
      const xpNeeded = petData.level * 500;
      if (petData.xp < xpNeeded) return s;
      return {
        ...s,
        hero: { ...s.hero, gems: s.hero.gems - cost },
        pet: {
          ...s.pet,
          pets: {
            ...s.pet.pets,
            [a.petId]: { ...petData, level: petData.level + 1, xp: petData.xp - xpNeeded },
          },
        },
      };
    }
    
    case "PET_FEED": {
      const petDef = PETS.find(p => p.id === a.petId);
      const petData = s.pet.pets[a.petId];
      const item = s.inv.find(i => i.uid === a.itemId);
      if (!petDef || !petData || !item) return s;
      // Удаляем предмет из инвентаря
      const newInv = s.inv.filter(i => i.uid !== a.itemId);
      // Даём XP питомцу: зависит от редкости предмета
      const xpGain = [50, 100, 200, 400, 800, 1500][item.rarity] || 50;
      return {
        ...s,
        inv: newInv,
        pet: {
          ...s.pet,
          pets: {
            ...s.pet.pets,
            [a.petId]: { ...petData, xp: petData.xp + xpGain },
          },
        },
      };
    }

    case "PET_STAR_UP": {
      // Звезда питомца: +25% к пассивке, цена — эссенция + кровь (растёт со звёздами).
      const petDef = PETS.find(p => p.id === a.petId);
      const petData = s.pet.pets[a.petId];
      if (!petDef || !petData) return s;
      const stars = petData.stars || 0;
      if (stars >= PET_STAR_CAP) return s;
      const cost = petStarCost(stars);
      if ((s.prestige?.essence || 0) < cost.essence || (s.blood || 0) < cost.blood) return s;
      return {
        ...s,
        prestige: { ...s.prestige, essence: s.prestige.essence - cost.essence },
        blood: (s.blood || 0) - cost.blood,
        pet: {
          ...s.pet,
          pets: { ...s.pet.pets, [a.petId]: { ...petData, stars: stars + 1 } },
        },
      };
    }

    case "TOURNAMENT_CLAIM_TIER": {
      const tier = TOURNAMENT_TIERS[a.index];
      if (!tier) return s;
      const t = s.tournament;
      if (t.claimed.includes(a.index)) return s;
      if (t.points < tier.points) return s;
      const tokens = Math.min(DUEL_TOKENS_MAX, s.duel.tokens + tier.tokens);
      return {
        ...s,
        hero: { ...s.hero, gold: s.hero.gold + tier.gold },
        totals: { ...s.totals, goldEarned: s.totals.goldEarned + tier.gold },
        duel: { ...s.duel, tokens },
        tournament: { ...t, claimed: [...t.claimed, a.index] },
      };
    }

    case "BASE_COLLECT": {
      if (!s.base.unlocked) return s;
      const now = Date.now();
      const hoursSinceCollect = (now - s.base.lastCollectTime) / (1000 * 60 * 60);
      const newResources = { ...s.base.resources };
      const craft = { ...s.resources };
      for (const buildingId of Object.keys(s.base.buildings)) {
        const building = BASE_BUILDINGS.find(b => b.id === buildingId);
        if (!building) continue;
        const bData = s.base.buildings[buildingId];
        for (const [res, amount] of Object.entries(building.production)) {
          const gain = Math.floor(amount * bData.level * hoursSinceCollect);
          if (gain <= 0) continue;
          newResources[res] = (newResources[res] || 0) + gain;
          // База без потребителя — мёртвая вкладка (а добыча базы ни в чём не
          // тратилась). Сборы уходят в тот же пул, из которого крафт варит
          // зелья и камни заточки: рудник → руда, лесопилка → древесина,
          // ферма → травы.
          craft[res] = (craft[res] || 0) + gain;
        }
      }
      return {
        ...s,
        resources: craft,
        base: { ...s.base, resources: newResources, lastCollectTime: now },
      };
    }
    
    case "BASE_UPGRADE_BUILDING": {
      const buildingDef = BASE_BUILDINGS.find(b => b.id === a.buildingId);
      if (!buildingDef || !s.base.unlocked) return s;
      const bData = s.base.buildings[a.buildingId] || { id: a.buildingId, level: 0, productionRate: 0, assignedHero: null };
      const cost = Math.floor(buildingDef.baseCost * Math.pow(buildingDef.upgradeMult, bData.level));
      if (s.hero.gold < cost) return s;
      return {
        ...s,
        hero: { ...s.hero, gold: s.hero.gold - cost },
        base: {
          ...s.base,
          buildings: { ...s.base.buildings, [a.buildingId]: { ...bData, level: bData.level + 1 } },
        },
      };
    }
    
    case "BASE_ASSIGN_HERO": {
      if (!s.base.unlocked || !s.base.buildings[a.buildingId]) return s;
      return {
        ...s,
        base: {
          ...s.base,
          buildings: { ...s.base.buildings, [a.buildingId]: { ...s.base.buildings[a.buildingId], assignedHero: a.classId } },
        },
      };
    }
    
    case "SOCIAL_INVITE_FRIEND": {
      if (s.social.referred.includes(a.friendId)) return s;
      // Сумму подтверждает сервер (POST /api/social/invite): приглашённый должен
      // быть новым аккаунтом и не быть заявленным другим. Клиенту оставляем
      // потолок в один награждаемый инвайт — больше он не напечатает.
      const gems = Math.max(0, Math.min(Math.round(Number(a.gems)) || 0, INVITE_REWARD_GEMS));
      const st: GameState = {
        ...s,
        social: { ...s.social, referred: [...s.social.referred, a.friendId] },
        hero: { ...s.hero, gems: s.hero.gems + gems },
      };
      if (gems > 0) toast(st, `Инвайт подтверждён: +${gems} кристаллов`, "gem");
      return st;
    }
    
    default: return s;
  }
}

/* =============== tick =============== */
function runTick(s: GameState, dt: number): GameState {
  const st: GameState = {
    ...s, hero: { ...s.hero }, totals: { ...s.totals }, weekly: { ...s.weekly },
    procs: s.procs ? { ...s.procs } : undefined,
    run: { ...s.run, cds: { ...s.run.cds }, skillFx: s.run.skillFx.map(f => ({ ...f })) },
  };
  const R = st.run;
  R.skillFx = R.skillFx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 4);
  R.fx = R.fx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 14);
  for (const k of Object.keys(R.cds)) if (R.cds[k] > 0) R.cds[k] = Math.max(0, R.cds[k] - dt);
  if (R.gcdT && R.gcdT > 0) R.gcdT = Math.max(0, R.gcdT - dt);
  if (R.tapLockT && R.tapLockT > 0) R.tapLockT = Math.max(0, R.tapLockT - dt);

  if (!R.enemy || !R.active) return st;
  const rs = runStats(st);
  // Давление Бездны глушит лечение: без этого реген оплачивает любую глубину.
  if (rs.regen > 0) R.hp = Math.min(rs.maxHp, R.hp + rs.maxHp * rs.regen / 100 * dt);

  if (R.vulnT > 0) { R.vulnT = Math.max(0, R.vulnT - dt); if (R.vulnT <= 0) R.vulnPct = 0; }
  // Граница волны: пока новая тварь входит, ни один источник урона по ней не
  // считается. Иначе замах из остатка таймера и авто-каст того же тика добивали
  // следующий экран, и 12-я волна превращалась в 14-ю за одну сотую секунды.
  if (R.spawnT > 0) R.spawnT = Math.max(0, R.spawnT - dt);
  const gap = R.spawnT > 0;

  if (!gap && (R.gcdT || 0) <= 0) {
    R.heroT += rs.as * dt;
    while (R.heroT >= 1 && R.enemy && R.active && !st.modal) { R.heroT -= 1; runHeroHit(st, 1); }
  }
  // Горение и окно осколков тикают своим таймером, независимо от руки.
  if (st.procs && R.enemy && R.active && !gap && !st.modal) {
    const burn = procTick(rs, st.procs, R.enemy, dt, vulnMult(R), st.hero.classId);
    if (burn > 0) {
      R.enemy = { ...R.enemy, hp: R.enemy.hp - burn };
      st.totals.dmgDealt += burn;
      // Та же граница, что на ферме: тикающее горение подписывает только добивание.
      if (R.enemy.hp <= 0) {
        runFx(st, fmt(burn), "skill", 66 + Math.random() * 14, 26 + Math.random() * 20);
        runKill(st);
      }
    }
  }
  if (R.frozenT > 0) R.frozenT = Math.max(0, R.frozenT - dt);
  if (!gap && R.enemy && R.active && R.frozenT <= 0) {
    R.enemyT += R.enemy.as * dt;
    while (R.enemyT >= 1 && R.enemy && R.active && !st.modal) { R.enemyT -= 1; runEnemyHit(st); }
  }
  // авто-каст скила (пассивные скилы — применяются сами, сразу как вышли из КД)
  if (R.enemy && R.active && !st.modal && R.spawnT <= 0 && (R.gcdT || 0) <= 0 && (R.tapLockT || 0) <= 0) {
    // Снимок КД до кастов: «Разгон» стальной ветки тушит чужие таймеры, и без
    // него один тик выстрелил бы всей ротацией сразу.
    const cdBefore = { ...R.cds };
    for (const def of skillsFor(st.hero.classId, st.path, st.hero.level)) {
      if (st.hero.level < def.unlockLevel) continue;
      if ((cdBefore[def.id] || 0) > 0) continue;
      R.cds[def.id] = def.cd * (1 - rs.cooldownPct / 100);
      R.gcdT = SKILL_GCD;
      st.totals.casts += 1;
      st.weekly.casts += 1;
      const lvl = st.skills[def.id] || 1;
      const isCrit = Math.random() * 100 < rs.crit;
      let raw = rs.dmg * def.mult(lvl) * def.hits(lvl) * autoCastMult(rs) * skillDamageMult(st, rs, def.id) * vulnMult(R);
      if (isCrit) raw *= rs.critDmg / 100;
      const dmg = Math.max(1, Math.round(damageToEnemy(raw, rs, R.enemy, heroDamageType(st.hero.classId))));
      R.enemy = { ...R.enemy, hp: R.enemy.hp - dmg };
      if (isCrit) st.totals.crits += 1;
      st.totals.dmgDealt += dmg;
      runFx(st, fmt(dmg), isCrit ? "crit" : "skill", 60 + Math.random() * 16, 24 + Math.random() * 26);
      if (def.slow) R.enemyT = Math.max(0, R.enemyT - 1);
      if (def.freeze) freeze(R, def.freeze(lvl), R.enemy.boss);
      if (def.vuln) vuln(R, def.vuln(lvl) + (rs.vulnBonus || 0));
      if (def.heal) R.hp = healFromSkill(R.hp, rs.maxHp, dmg, def.heal(lvl));
      if (def.cdr) rushCds(R.cds, def.id, def.cdr(lvl));
      runSkillFx(st, def);
      // Смерть цели — граница волны: runKill обнуляет heroT/enemyT, спавнит
      // следующего врага и ставит паузу на вход. Остаток скилов этого же тика
      // её уже не пробьёт — один каст за тик плюс глобальная перезарядка.
      if (R.enemy.hp <= 0) runKill(st);
      break;
    }
  }
  return st;
}

function tick(s: GameState, dt: number): GameState {
  let current = s;
  const rawActivity = s.activity ?? { day: 1, claimed: [], lastClaimDate: "" };
  let activity = rawActivity;
  if (rawActivity.lastClaimDate && rawActivity.lastClaimDate !== todayStr() && rawActivity.lastClaimDate !== yesterdayStr()) {
    activity = { day: 1, claimed: [], lastClaimDate: rawActivity.lastClaimDate };
  }
  if (activity.lastClaimDate !== todayStr() && !s.modal) {
    current = { ...current, activity, modal: { t: "activity" } };
  } else if (activity !== rawActivity) {
    current = { ...current, activity };
  }
  if (s.daily.date !== todayStr() || s.weekly.week !== weekKey()) {
    const freshDay = s.daily.date !== todayStr();
    const freshWeek = s.weekly.week !== weekKey();
    const daily = freshDay
      ? { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [], tickets: PARTY_TICKETS_DAILY, expRuns: 0 }
      : s.daily;
    const weekly = freshWeek ? emptyWeekly() : s.weekly;
    current = {
      ...current,
      // Доска рисуется один раз за период и живёт в сейве: посреди дня контракт
      // не должен исчезать, даже если открылся новый акт или приехали параметры VK.
      daily: { ...daily, contracts: daily.contracts?.length ? daily.contracts : drawContracts(current, "daily", todayStr()) },
      weekly: { ...weekly, contracts: weekly.contracts?.length ? weekly.contracts : drawContracts(current, "weekly", weekKey()) },
      duel: { ...current.duel, tokens: freshDay ? Math.min(DUEL_TOKENS_MAX, current.duel.tokens + 1) : current.duel.tokens, rankClaimed: freshDay ? false : current.duel.rankClaimed },
    };
    if (freshDay) toast(current, "Новый день: +1 жетон дуэлей", "gem");
  }
  // «Бонус за онлайн»: секунды считаются по часам, а не по dt — серверный
  // симулятор прокручивает тики пачкой, и по dt набежала бы вечная накрутка.
  {
    const nowMs = Date.now();
    const on = current.online;
    if (!on || on.date !== todayStr()) {
      current = { ...current, online: { date: todayStr(), sec: 0, claimed: false, at: nowMs } };
    } else if (!on.claimed && on.sec < ONLINE_BONUS.sec && nowMs - on.at >= 1000) {
      current = { ...current, online: { ...on, sec: Math.min(ONLINE_BONUS.sec, on.sec + Math.min(8, (nowMs - on.at) / 1000)), at: nowMs } };
    }
  }
  const st = current.party ? partyTick(current, dt) : current.run.active ? runTick(current, dt) : farmTick(current, dt);

  // Гильдейский босс: таймер рейда и боевой цикл в одном блоке.
  // Раньше это были два блока с одинаковым условием, причём первый делал return —
  // бой босса не тикал вообще, а duelTick ниже не вызывался, пока рейд активен.
  let next = st;
  const gb = st.guildBoss;
  if (gb && gb.active && !gb.claimed) {
    const gbStats = getStats(st);
    const now = Date.now();
    const bossAttackInterval = GUILD_BOSS_CONFIG_UPDATED.bossAttackInterval;
    const dmgMult = GUILD_BOSS_CONFIG_UPDATED.playerDamageMultiplier;
    const playerName = st.hero.name || "Игрок";

    const updated: GuildBossS = { ...gb, timeElapsed: gb.timeElapsed + dt };

    if (gb.isFighting && gb.heroHp > 0 && gb.hp > 0) {
      updated.playerAttackT = gb.playerAttackT + gbStats.as * dt;
      updated.bossAttackT = gb.bossAttackT + dt;

      // Автоатаки героя. Лимит в 20 ударов за тик — защита от зависания
      // при экстремальной скорости атаки (dt в цикле и так ограничен 0.5 сек).
      let swings = 0;
      while (updated.playerAttackT >= 1 && updated.hp > 0 && swings < 20) {
        swings += 1;
        updated.playerAttackT -= 1;
        
        // Расчет крита
        const isCrit = Math.random() * 100 < gbStats.crit;
        const target = { lvl: updated.level, armor: updated.level * 10, resist: Math.min(32, updated.level * 2) };
        const direct = damageToEnemy(gbStats.dmg * (isCrit ? gbStats.critDmg / 100 : 1), gbStats, target, heroDamageType(st.hero.classId));
        const periodic = getSkillDps(st, gbStats, target);
        const damage = Math.round((direct + periodic / gbStats.as) * dmgMult);
        
        updated.hp = Math.max(0, updated.hp - damage);
        updated.personalDamage += damage;
        updated.guildDamage += damage;
        updated.damageDealt = updated.personalDamage;
        updated.bossHp = updated.hp;

        // Эффекты и логи (fx и log)
        const newFx: Fx[] = [
          { id: Date.now() + swings, text: isCrit ? `💥 ${fmt(damage)}` : `${fmt(damage)}`, kind: (isCrit ? "crit" : "dmg") as "crit" | "dmg", x: 40 + Math.random() * 20, y: 30 + Math.random() * 20, life: 0.95 },
          ...updated.fx
        ].slice(0, 14);
        updated.fx = newFx;

        const newLog = [`Вы нанесли ${fmt(damage)}${isCrit ? " (КРИТ!)" : ""}`, ...updated.log].slice(0, 5);
        updated.log = newLog;

        // Копируем записи лидерборда, не мутируя объекты из прошлого состояния.
        const hasEntry = (updated.leaderboard || []).some(e => e.name === playerName);
        updated.leaderboard = (updated.leaderboard || [])
          .map(e => (e.name === playerName ? { ...e, damage: e.damage + damage } : { ...e }))
          .concat(hasEntry ? [] : [{ name: playerName, damage, losses: 0 }])
          .sort((a, b) => b.damage - a.damage);

        if (updated.hp <= 0) { updated.rewardPending = true; updated.isFighting = false; break; }
      }

      if (updated.bossAttackT >= bossAttackInterval && updated.heroHp > 0 && updated.hp > 0) {
        updated.bossAttackT = 0;
        const bossDmg = Math.round(gb.bossDmg * (0.9 + Math.random() * 0.2));
        const mit = mitigationAt(gbStats.armor, updated.level || 1);
        const taken = Math.max(1, Math.round(bossDmg * (1 - mit)));
        updated.heroHp = Math.max(0, updated.heroHp - taken);
        // Рейд длится 24 часа и не должен обрываться одним ударом: герой
        // поднимается с частью HP, а награда остаётся доступной только за
        // убитого босса или за истёкшее время (иначе её забирали бы без боя).
        if (updated.heroHp <= 0) updated.heroHp = Math.round(updated.heroMaxHp * 0.5);
      }
    }

    if (now >= updated.expiresAt && !updated.rewardPending) { updated.rewardPending = true; }
    if (updated.hp <= 0 && !updated.rewardPending) { updated.rewardPending = true; updated.isFighting = false; updated.bossLocked = false; }

    next = { ...st, guildBoss: updated };
  }
  
  if (next.duel.state === "idle" && !next.duel.fx.length) return next;
  const d2: GameState = {
    ...next, hero: { ...next.hero }, totals: { ...next.totals },
    duel: { ...next.duel, cds: { ...next.duel.cds }, fx: next.duel.fx.map(f => ({ ...f })), log: [...next.duel.log], foe: next.duel.foe ? { ...next.duel.foe } : null },
  };
  duelTick(d2, dt);
  return d2;
}

// «Стена» в idle-режиме раньше была тихой: замер 24ч давал ~130 воскрешений в
// час на одной волне без единой подсказки игроку. Считаем смерти подряд на той
// же волне и на пятый раз называем рычаг, который ещё не трогали.
export const WALL_HINT_DEATHS = 5;
export const WALL_PROGRESS_TOL = 3;

function wallAdvice(st: GameState): string {
  if (st.hero.skillPoints > 0) return `есть ${st.hero.skillPoints} свободных очков навыков — вложи их в пассивках`;
  const atlasLeft = atlasPoints(st) - atlasPointsSpent(st.atlas || {});
  if (atlasLeft > 0) return `не вложено ${atlasLeft} очков атласа — загляни в раздел «Атлас»`;
  const chain = Object.values(st.runMods || {}).reduce((a: number, n: number) => a + (n || 0), 0);
  if (chain < RUN_MOD_LOADOUT_MAX && RUN_MODS.some(m => runModCost(m, chain) <= st.shards)) {
    return `${st.shards} осколков бездны лежат без дела — Алтарь ждёт контрактов`;
  }
  return "нужен шмот сильнее: Экспедиция даёт осколки для Алтаря, Портал — кровь";
}

function noteWall(st: GameState, wave: number) {
  // Прогресс — это смерть заметно дальше, чем в прошлый раз. Допуск в 3 волны
  // нужен из-за откатов: после гибели герой отступает на полосу назад и умирает
  // уже на 15-й вместо 18-й, хотя зона двигается.
  if (wave > st.wall.bestSeen + WALL_PROGRESS_TOL) st.wall = { deaths: 1, bestSeen: wave };
  else st.wall = { deaths: st.wall.deaths + 1, bestSeen: Math.max(st.wall.bestSeen, wave) };
  if (st.wall.deaths < WALL_HINT_DEATHS || st.wall.deaths % WALL_HINT_DEATHS !== 0) return;
  toast(st, `Волна ${wave} не поддаётся: ${wallAdvice(st)}`, "warn");
}

function farmTick(s: GameState, dt: number): GameState {
  // Врага может не быть не только во время респауна: престиж возвращает бой из
  // newGame(), а migrateState снимает запись с побитым врагом. Без этого шага
  // ферма стояла навсегда — бой не шёл, смерть не считалась, золото не капало.
  if (!s.battle.enemy && !s.battle.paused && s.battle.respawnT <= 0) {
    const power = getStats(s);
    s = {
      ...s,
      battle: {
        ...s.battle,
        enemy: spawnEnemy(s.battle.zone, s.battle.wave, s.battle.bossLocked, raidTier(s)),
        heroT: 0,
        enemyT: 0,
      },
    };
  }
  if (!s.battle.enemy && !s.battle.fx.length && !s.buffs.length) {
    // даже без боя нужны сбросы дня/недели
    const daily = s.daily.date !== todayStr() ? { date: todayStr(), kills: 0, bosses: 0, gold: 0, resources: 0, claimed: [] as string[], tickets: PARTY_TICKETS_DAILY, expRuns: 0 } : s.daily;
    const weekly = s.weekly?.week !== weekKey() ? emptyWeekly() : s.weekly;
    if (daily !== s.daily || weekly !== s.weekly) return { ...s, daily, weekly };
    return s;
  }
  const st: GameState = {
    ...s,
    hero: { ...s.hero },
    procs: s.procs ? { ...s.procs } : undefined,
    totals: { ...s.totals },
    daily: { ...s.daily, claimed: [...s.daily.claimed] },
    weekly: { ...s.weekly, claimed: [...s.weekly.claimed] },
    buffs: s.buffs.map(b => ({ ...b })),
    battle: { ...s.battle, cds: { ...s.battle.cds }, fx: s.battle.fx.map(f => ({ ...f })), skillFx: s.battle.skillFx.map(f => ({ ...f })), log: [...s.battle.log] },
    duel: { ...s.duel, cds: { ...s.duel.cds }, fx: s.duel.fx.map(f => ({ ...f })), skillFx: s.duel.skillFx.map(f => ({ ...f })), log: [...s.duel.log], foe: s.duel.foe ? { ...s.duel.foe } : null },
  };
  const B = st.battle;

  B.fx = B.fx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 16);
  B.skillFx = B.skillFx.map(f => ({ ...f, life: f.life - dt })).filter(f => f.life > 0).slice(0, 4);
  
  // Обновление статусов (баффы/дебаффы)
  if (B.statuses.length) {
    B.statuses = B.statuses.map(s => ({ ...s, t: s.t - dt })).filter(s => {
      if (s.t <= 0 && s.side === "enemy") pushLog(st, `Эффект «${s.label}» на враге рассеялся`);
      return s.t > 0;
    });
  }

  if (st.buffs.length) {
    st.buffs = st.buffs.map(b => ({ ...b, t: b.t - dt })).filter(b => {
      if (b.t <= 0) pushLog(st, `Эффект «${b.label}» развеялся`);
      return b.t > 0;
    });
  }
  for (const k of Object.keys(B.cds)) if (B.cds[k] > 0) B.cds[k] = Math.max(0, B.cds[k] - dt);
  if (B.spawnT > 0) B.spawnT = Math.max(0, B.spawnT - dt);
  if (B.gcdT && B.gcdT > 0) B.gcdT = Math.max(0, B.gcdT - dt);
  if (B.tapLockT && B.tapLockT > 0) B.tapLockT = Math.max(0, B.tapLockT - dt);
  if (st.weekly.week !== weekKey()) st.weekly = emptyWeekly();

  // автовоскрешение — без модалок и кликов
  if (B.paused && B.respawnT > 0) {
    B.respawnT -= dt;
    if (B.respawnT <= 0) {
      B.respawnT = 0;
      B.paused = false;
      B.enemyT = 0;
      B.heroT = 0;
      const oldWave = B.wave;
      // Откат пропорционален глубине, но не больше DEATH_WAVE_ROLLBACK: плоский
      // откат в 10 волн на волне 12-15 сбрасывал игрока в самое начало зоны и
      // превращал фарм в бесконечную петлю «умер — отбежал — умер».
      const back = Math.max(1, Math.min(DEATH_WAVE_ROLLBACK, Math.ceil(B.wave * 0.15)));
      B.wave = Math.max(1, B.wave - back);
      const revived = getStats(st);
      B.enemy = spawnEnemy(B.zone, B.wave, false, raidTier(st));
      B.spawnT = FARM_SPAWN_GAP;
      st.hero.hp = revived.maxHp;
      noteWall(st, oldWave);
      if (B.wave < oldWave) {
        pushLog(st, `Автовоскрешение! Откат на ${oldWave - B.wave} волн — фарм продолжается`);
      } else {
        pushLog(st, "Автовоскрешение! Помятый, но злой — снова в строю");
      }
      return st;
    }
  }

  if (!B.enemy || B.paused) return st;

  const stats = getStats(st);
  if (stats.regen > 0) st.hero.hp = Math.min(stats.maxHp, st.hero.hp + (stats.maxHp * stats.regen / 100) * dt);

  // Одна смерть за тик. killEnemy тут же спавнит следующую тварь, и без этой
  // границы остаток того же тика — геройский удар, скил, уязвимость — дожимал бы уже
  // нового моба: на глаз это выглядит так, будто сильный удар забрал следующую
  // волну. Накопленное не теряется, а отстреливает в следующем тике (100 мс).
  const killsAtStart = st.totals.kills;
  const sameKillWindow = () => st.totals.kills === killsAtStart;
  // Волна ещё входит (spawnT): та же граница, что в забеге, — плашка «ВОЛНА N»
  // и вход без удара. В отличие от забега герой бьёт и за паузу: фиксанный
  // простой резал бы gold/hr фарм-билдов до −30% (замер в Бездне), а тварь за
  // свои 0.55 с всё равно не успевает замахнуться на тех, кто убивает быстрее.
  const gap = B.spawnT > 0;

  if (B.vulnT > 0) { B.vulnT = Math.max(0, B.vulnT - dt); if (B.vulnT <= 0) B.vulnPct = 0; }
  if (B.enemy && !B.paused && sameKillWindow() && (B.gcdT || 0) <= 0) {
    B.heroT += stats.as * dt;
    while (B.heroT >= 1 && B.enemy && !B.paused && sameKillWindow()) { B.heroT -= 1; heroHit(st, stats, 1); }
  }
  // Горение и окно осколков: тикают своим таймером, а не ударами руки.
  if (st.procs && B.enemy && !B.paused && !gap && sameKillWindow()) {
    const burn = procTick(stats, st.procs, B.enemy, dt, vulnMult(B), st.hero.classId);
    if (burn > 0) {
      B.enemy = { ...B.enemy, hp: B.enemy.hp - burn };
      st.totals.dmgDealt += burn;
      // Горение капает каждый тик — числа от него ставим только на добивание,
      // иначе экран тонет в цифрах, а «что убило следующую волну» так и не видно.
      if (B.enemy.hp <= 0) {
        pushFx(st, fmt(burn), "skill", 66 + Math.random() * 14, 26 + Math.random() * 20);
        killEnemy(st, stats);
      }
    }
  }
  if (B.frozenT > 0) B.frozenT = Math.max(0, B.frozenT - dt);
  if (B.enemy && !gap && !B.paused && B.frozenT <= 0) {
    B.enemyT += B.enemy.as * dt;
    while (B.enemyT >= 1 && B.enemy && !B.paused) { B.enemyT -= 1; enemyHit(st, stats); }
  }

  // авто-каст скила: навык выходит сам, но не раньше, чем отпустит предыдущий
  // (SKILL_GCD) и не раньше, чем игрок использует свой (SKILL_TAP_LOCK). Рука под
  // замком тапа бьёт: игрок платит пропуском каста, а не половиной урона.
  if (B.enemy && !B.paused && sameKillWindow() && (B.gcdT || 0) <= 0 && (B.tapLockT || 0) <= 0) {
    // Снимок КД до кастов: «Разгон» тушит чужие таймеры, и без него одна волна
    // отстреливала бы всю ротацию в одном тике.
    const cdBefore = { ...B.cds };
    for (const def of skillsFor(st.hero.classId, st.path, st.hero.level)) {
      if (st.hero.level < def.unlockLevel) continue;
      if ((cdBefore[def.id] || 0) > 0) continue;
      B.cds[def.id] = def.cd * (1 - stats.cooldownPct / 100);
      B.gcdT = SKILL_GCD;
      st.totals.casts += 1;
      st.weekly.casts += 1;
      const lvl = st.skills[def.id] || 1;
      const isCrit = Math.random() * 100 < stats.crit;
      let raw = stats.dmg * def.mult(lvl) * def.hits(lvl) * autoCastMult(stats) * skillDamageMult(st, stats, def.id) * vulnMult(B);
      if (isCrit) raw *= stats.critDmg / 100;
      const dmg = Math.max(1, Math.round(damageToEnemy(raw, stats, B.enemy, heroDamageType(st.hero.classId))));
      B.enemy = { ...B.enemy, hp: B.enemy.hp - dmg };
      if (isCrit) st.totals.crits += 1;
      // Число обязательно: без него скил — немой урон, и полоса врага падает
      // «просто так». Крит краснеет как обычно, обычный каст — синий.
      pushFx(st, fmt(dmg), isCrit ? "crit" : "skill", 60 + Math.random() * 16, 24 + Math.random() * 26);
      if (def.slow && B.enemy) B.enemyT = Math.max(0, B.enemyT - 1);
      if (def.freeze && B.enemy) freeze(B, def.freeze(lvl), B.enemy.boss);
      if (def.vuln && B.enemy) vuln(B, def.vuln(lvl) + (stats.vulnBonus || 0));
      if (def.heal) st.hero.hp = healFromSkill(st.hero.hp, stats.maxHp, dmg, def.heal(lvl));
      if (def.cdr) rushCds(B.cds, def.id, def.cdr(lvl));
      pushSkillFx(st, def, B.enemy ? { x: 78 + Math.random() * 6, y: 42 + Math.random() * 8 } : {});
      pushLog(st, `«${def.name}» — ${fmt(dmg)} урона`);
      if (B.enemy.hp <= 0) killEnemy(st, stats);
      break;
    }
  }
  return st;
}

/* =============== persistence =============== */
export function saveGame(s: GameState, vkUserId?: number) {
  const key = getSaveKey(vkUserId);
  if (!key) return;
  try {
    const persistModal = s.modal?.t === "class" || s.modal?.t === "activity" ? s.modal : null;
    const persistedMeta: Record<string, number> = Object.fromEntries(
      Object.entries({ ...s.meta, savedAt: Date.now() }));
    localStorage.setItem(key, JSON.stringify({ ...s, lastSeen: Date.now(), meta: persistedMeta, toasts: [], modal: persistModal }));
  } catch (e) {
    // Квота localStorage исчерпана или хранилище отключено (приватный режим):
    // молча терять прогресс нельзя — хотя бы логируем, а облачный синк продолжит работать.
    console.warn("[save] localStorage недоступен, прогресс не записан:", e);
  }
}

// Приведение состояния к актуальной схеме (миграция со старых сейвов).
// Вызывается и при загрузке с диска, и при гидратации из облака.
export function migrateState(input: GameState): GameState {
  // Работаем с копией: функцию вызывают и из HYDRATE_STATE, и из loadGame, а
  // мутировать объект, который уже лежит в состоянии приложения, нельзя —
  // иначе редьюсер перестаёт быть чистым.
  const s: GameState = JSON.parse(JSON.stringify(input)) as GameState;
  s.toasts = [];
  // Гарантируем наличие всех обязательных полей: старые/облачные сейвы могут не
  // содержать их, и тогда UI/редьюсер упадут (s.totals.kills, s.inv, s.daily.date…).
  // Берём отсутствующие поля из эталонного newGame().
  const ref = newGame();
  // Сейвы, нажитые до AFFIX_CAP: в рюкзаке лежат вещи с as 121 и dmgPct 129 в
  // одной строке. Одной генерацией это не лечится — игрок уже ходит с таким
  // набором, поэтому режем аффиксы и у сохранённых вещей. ilvl не трогаем:
  // престиж роняет уровень, и «лишний» ilvl под него был бы потерей лута.
  if (!s.inv) s.inv = [];
  // Имена старых предметов собирались без согласования прилагательного с
  // существительным («Пустотный мантия») и без учёта класса героя — чиним при
  // загрузке, идемпотентно.
  const nameClass = s.hero?.classId ?? ref.hero.classId;
  s.inv = s.inv.map(item => fixItemName(clampItemAffixes({ ...item, sell: itemSellValue(item) }), nameClass));
  s.skills = Object.fromEntries(SKILLS.filter(def => Number.isFinite(s.skills?.[def.id]) && s.skills[def.id] > 0)
    .map(def => [def.id, Math.min(SKILL_LEVEL_CAP, Math.floor(s.skills[def.id]))]));
  // Сейвы, где восхождение выбрано до появления эксклюзивных скиллов: новый
  // скилл получает ранг того, что он заменяет, иначе апдейт обнулил бы билд.
  for (const def of skillsFor(s.hero?.classId ?? ref.hero.classId, s.path)) {
    if (def.path && def.replaces && !s.skills[def.id]) s.skills[def.id] = Math.max(1, s.skills[def.replaces] || 1);
  }
  s.skillEnhancements = Object.fromEntries(SKILLS.filter(def => Number.isFinite(s.skillEnhancements?.[def.id]) && s.skillEnhancements![def.id] > 0)
    .map(def => [def.id, Math.min(SKILL_ENHANCE_CAP, Math.floor(s.skillEnhancements![def.id]))]));
  if (!s.passives) s.passives = {};
  // Ранг не выше PASSIVES[].max: getStats этот потолок держит, но в сейве иначе
  // навсегда остаётся 1000, и любой подсчёт «сколько рангов вложено» врёт.
  let passiveRefund = 0;
  for (const id of Object.keys(s.passives)) {
    const before = Math.max(0, Number(s.passives[id]) || 0);
    const after = Math.min(PASSIVE_RANK_MAX[id] ?? 0, Math.round(before));
    passiveRefund += Math.max(0, before - after);
    s.passives[id] = after;
    if (after <= 0) delete s.passives[id];
  }
  // Узлы ветки теперь спорят парами: живёт тот, что глубже, а снятые ранги
  // возвращаются очками — перезапись баланса не имеет права съедать вложения.
  for (const [id, rival] of Object.entries(PASSIVE_EXCLUDES)) {
    if (!s.passives[id] || !s.passives[rival]) continue;
    const drop = (s.passives[id] || 0) >= (s.passives[rival] || 0) ? rival : id;
    passiveRefund += s.passives[drop];
    delete s.passives[drop];
  }
  if (passiveRefund > 0 && s.hero) {
    s.hero.skillPoints = Math.min(MAX_HERO_LEVEL, (Number(s.hero.skillPoints) || 0) + passiveRefund);
  }
  if (!s.equip) s.equip = ref.equip;
  for (const slot of SLOTS) {
    const item = s.equip[slot];
    if (item) s.equip[slot] = fixItemName(clampItemAffixes({ ...item, sell: itemSellValue(item) }), nameClass);
  }
  if (!s.totals) s.totals = { ...ref.totals };
  if (!s.hero) s.hero = { ...ref.hero };
  if (s.hero.gold == null) s.hero.gold = 100;
  if (s.hero.gems == null) s.hero.gems = 10;
  if (s.hero.potions == null) s.hero.potions = 2;
  // Доску контрактов из эталона не тащим: newGame() рисует её для нового
  // персонажа первого акта, и старый сейв без своей доски унаследовал бы детскую.
  s.daily = { ...ref.daily, contracts: [], ...(s.daily || {}), claimed: [...(s.daily?.claimed || [])] };
  if (!s.zones || s.zones < 1) s.zones = 1;
  if (!s.bossDone) s.bossDone = ZONES.map(() => false);
  if (!s.achClaimed) s.achClaimed = [];
  let legacyChain = false;
  if (!s.chain || !Number.isFinite(s.chain.step)) {
    // Сейв до цепочки: уровни ему уже дали акты, поэтому шаг берётся по уровню
    // героя (первый, который он не перерос), а зоны догоняют маршрут — иначе
    // ветеран застревал бы на квесте в закрытой зоне и терял пол уровня.
    const step = chainStartStep(s.hero.level);
    s.chain = { step, kills: {} };
    s.zones = Math.max(s.zones, chainZones(step));
    legacyChain = true;
  }
  if (!s.buffs) s.buffs = [];
  s.battle = {
    ...ref.battle,
    ...(s.battle || {}),
    cds: { ...ref.battle.cds, ...(s.battle?.cds || {}) },
    fx: [],
    skillFx: [],
    log: [...(s.battle?.log || [])],
    respawnT: s.battle?.respawnT ?? 0,
    spawnT: s.battle?.spawnT ?? 0,
  };
  if (s.vip == null) s.vip = 0;
  if (!s.slotLevel) s.slotLevel = { weapon: 0, helm: 0, amulet: 0, armor: 0, gloves: 0, boots: 0, ring1: 0, ring2: 0 };
  for (const sl of SLOTS) if (s.slotLevel[sl] == null) s.slotLevel[sl] = 0;
  if (!s.weekly || s.weekly.week !== weekKey()) s.weekly = emptyWeekly();
  else s.weekly = { ...emptyWeekly(), ...s.weekly, claimed: [...(s.weekly.claimed || [])] };
  if (!s.run) s.run = newRun();
  else {
    s.run = { ...newRun(s.run.kind, s.run.depth), ...s.run, cds: { ...(s.run.cds || {}) }, fx: [], skillFx: [] };
    // Дары Бездны отменены: у старых сейвов в run остаётся карта relics, которую
    // больше никто не читает. Без этого она вечно ездит в облако и обратно.
    delete (s.run as { relics?: unknown }).relics;
  }
  if (!s.activity) s.activity = { day: 1, claimed: [], lastClaimDate: "" };
  if (!s.run.kind) s.run = { ...s.run, kind: "exp" };
  if (s.shards == null) s.shards = 0;
  if (!s.meta) s.meta = {};
  if (s.bestWave == null) s.bestWave = 0;
  if (s.blood == null) s.blood = 0;
  if (s.expeditionDepth == null) s.expeditionDepth = 1;
  if (s.godstone === undefined) s.godstone = null;
  if (!s.duel) s.duel = newDuel();
  else s.duel = { ...newDuel(), ...s.duel, cds: { ...(s.duel.cds || {}) }, fx: [], skillFx: [], log: [...(s.duel.log || [])] };
  if (s.duel.rankClaimed === undefined) s.duel = { ...s.duel, rankClaimed: false };
  if (!s.resources) s.resources = {};
  if (s.resources.whetstone) { s.resources.stone_common = (s.resources.stone_common || 0) + s.resources.whetstone; delete s.resources.whetstone; }
  if (!s.autoSellRarities) s.autoSellRarities = {};
  if (!s.atlas) s.atlas = {};
  if (!s.seasonal) s.seasonal = { id: activeSeasonalEvent()?.id ?? "", points: 0, claimed: [] };
  // Выбор дара отменён, но у игрока он мог остаться в сейве в момент
  // обновления: без этой чистки модалку нечем закрыть, а RUN_CAST игнорирует
  // любой открытый modal — забег висел бы на паузе навсегда.
  if ((s.modal as { t?: string } | null)?.t === "runpick") s.modal = null;
  s.duel.fx = [];
  if (s.duel.state === "search") s.duel = { ...s.duel, state: "idle", tokens: s.duel.tokens + 1 };
  if (s.party) {
    const maxHp = getStats(s).maxHp;
    s.party = {
      ...s.party,
      heroHp: s.party.heroHp ?? maxHp,
      heroMaxHp: s.party.heroMaxHp ?? maxHp,
      heroReviveT: s.party.heroReviveT ?? 0,
      mates: (s.party.mates ?? []).map((mate, index) => ({
        ...mate,
        level: mate.level ?? s.hero.level,
        bot: mate.bot ?? true,
        source: mate.source ?? "local",
        dps: mate.dps ?? getStats(s).dps * (0.42 + index * 0.06),
        reviveT: mate.reviveT ?? 0,
      })),
    };
  }
  // Числовая гигиена сейва. JSON с диска или из облака может принести null,
  // строку или NaN — структура ниже это переживёт, а вот бой и интерфейс нет:
  // NaN в hero.gold превращается в «NaN» на весь сеанс, NaN в hp останавливает
  // фарм, а отрицательные осколки делают Алтарь бесплатным.
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  const int = (v: unknown, fallback: number) => Math.round(num(v, fallback));
  s.hero = {
    ...s.hero,
    // Потолок по высоте: сейв приходит с сервера, а раздувшийся уровень
    // умножает все статы и дальше, и лечится только новым сбросом. 80 — тот же
    // потолок, что у gainXp, поэтому честный сейв им не задевает.
    level: Math.min(MAX_HERO_LEVEL, Math.max(1, int(s.hero.level, 1))),
    xp: Math.max(0, int(s.hero.xp, 0)),
    gold: Math.max(0, int(s.hero.gold, 0)),
    gems: Math.max(0, int(s.hero.gems, 0)),
    potions: Math.min(POTION_CAP, Math.max(0, int(s.hero.potions, 0))),
    hp: num(s.hero.hp, 1),
    // Очки навыков дают по одному за уровень, значит больше 80 их быть не может —
    // «skillPoints: 1e9» из сейва это просто читерство, а не запас.
    skillPoints: Math.min(MAX_HERO_LEVEL, Math.max(0, int(s.hero.skillPoints, 0))),
  };
  s.zones = Math.min(ZONES.length, Math.max(1, int(s.zones, 1)));
  s.shards = Math.max(0, int(s.shards, 0));
  s.blood = Math.max(0, int(s.blood, 0));
  s.bestWave = Math.max(0, int(s.bestWave, 0));
  // Сейвы до этой правки поля не имеют — без defaults подсказка у стены читает
  // deaths из undefined и падает на первом же воскрешении.
  if (!s.wall || typeof s.wall !== "object") s.wall = { deaths: 0, bestSeen: 0 };
  s.wall = { deaths: Math.max(0, int(s.wall.deaths, 0)), bestSeen: Math.max(0, int(s.wall.bestSeen, 0)) };
  s.portalDepth = Math.min(PORTAL_MAX_DEPTH, Math.max(1, int(s.portalDepth, 1)));
  s.portalCleared = Math.min(PORTAL_MAX_DEPTH, Math.max(0, int(input.portalCleared, s.portalDepth - 1)));
  s.expeditionDepth = Math.min(EXPEDITION_MAX_TIER, Math.max(1, int(s.expeditionDepth, 1)));
  s.pathXp = Math.max(0, int(s.pathXp, 0));
  s.vip = Math.min(VIP_LEVELS.length - 1, Math.max(0, int(s.vip, 0)));
  s.godstone = s.godstone == null ? null : Math.max(0, int(s.godstone, 0));
  s.lastSeen = num(s.lastSeen, Date.now());
  for (const k of Object.keys(s.totals) as (keyof typeof s.totals)[]) s.totals[k] = Math.max(0, int(s.totals[k], 0));
  s.daily = { ...s.daily, kills: Math.max(0, int(s.daily.kills, 0)), bosses: Math.max(0, int(s.daily.bosses, 0)), gold: Math.max(0, int(s.daily.gold, 0)), resources: Math.max(0, int(s.daily.resources, 0)), tickets: Math.min(PARTY_TICKETS_MAX, Math.max(0, int(s.daily.tickets, PARTY_TICKETS_DAILY))), expRuns: Math.max(0, int(s.daily.expRuns, 0)),
    craftGems: Math.min(CRAFT_GEM_DAILY_CAP, Math.max(0, int(s.daily.craftGems, 0))),
    expBlood: Math.min(EXP_BLOOD_DAILY_CAP, Math.max(0, int(s.daily.expBlood, 0))),
    portalGems: Math.min(PORTAL_GEM_DAILY_CAP, Math.max(0, int(s.daily.portalGems, 0))),
    sparkFarm: Math.min(FARM_SPARK_DAILY_CAP, Math.max(0, int(s.daily.sparkFarm, 0))),
    portalSparks: Math.min(PORTAL_SPARK_DAILY_CAP, Math.max(0, int(s.daily.portalSparks, 0))),
    expSparks: Math.min(EXP_SPARK_DAILY_CAP, Math.max(0, int(s.daily.expSparks, 0))),
  };
  if (s.online && typeof s.online === "object" && s.online.date === todayStr()) {
    s.online = { date: s.online.date, sec: Math.min(ONLINE_BONUS.sec, Math.max(0, num(s.online.sec, 0))), claimed: Boolean(s.online.claimed), at: Math.max(0, num(s.online.at, 0)) };
  }
  for (const k of Object.keys(s.resources)) s.resources[k] = Math.max(0, int(s.resources[k], 0));
  // Витрина: старые сейвы её не знают, а соль из чужого сейва дала бы чужую витрину.
  if (!s.shopBuys || typeof s.shopBuys !== "object") s.shopBuys = {};
  if (!s.shop || typeof s.shop !== "object" || !Array.isArray(s.shop.bought)) s.shop = newShop();
  else {
    s.shop = {
      salt: Math.max(0, int(s.shop.salt, 1)),
      period: int(s.shop.period, shopPeriod(Date.now())),
      refresh: Math.max(0, int(s.shop.refresh, 0)),
      bought: s.shop.bought.filter(x => typeof x === "string"),
    };
  }
  for (const k of Object.keys(s.meta)) s.meta[k] = Math.max(0, num(s.meta[k], 0));
  // Связка модов и счётчик покупок: из сейва проходят только известные моды,
  // чужие ключи от Severa не должны жить в инвентаре связки.
  s.runMods = Object.fromEntries(RUN_MODS.map(m => [m.id, Math.min(RUN_MOD_STACK_MAX, Math.max(0, int(s.runMods?.[m.id], 0)))]));
  s.modUses = Object.fromEntries(RUN_MODS.map(m => [m.id, Math.max(0, int(s.modUses?.[m.id], 0))]));
  if (s.run) s.run.mods = Object.fromEntries(RUN_MODS.map(m => [m.id, Math.min(RUN_MOD_STACK_MAX, Math.max(0, int(s.run.mods?.[m.id], 0)))]));
  // Прежние ранги Алтаря возвращаются осколками один раз — до клампов рангов.
  refundLegacyAltar(s);
  for (const sl of SLOTS) s.slotLevel[sl] = Math.min(SLOT_UP_MAX, Math.max(0, int(s.slotLevel[sl], 0)));
  // Зона боя сервер читает как данность и по ней считает потолок честного дохода
  // (maxGains), поэтому «battle.zone: 9999» превращала кламп в печать: 7.3М золота
  // и +31 уровень за один сейв (замер 06.12). zones выше уже порезан — теперь и эта.
  s.battle = { ...s.battle, zone: Math.min(ZONES.length - 1, Math.max(0, int(s.battle.zone, 0))),
    wave: Math.min(FARM_LOOP_END_ABYSS, Math.max(1, int(s.battle.wave, 1))), respawnT: Math.max(0, num(s.battle.respawnT, 0)),
    deathStreak: Math.max(0, int(s.battle.deathStreak ?? 0, 0)), deathWave: Math.max(0, int(s.battle.deathWave ?? 0, 0)) };
  const savedEnemy = s.battle.enemy;
  if (savedEnemy && !(num(savedEnemy.hp, NaN) > 0) && !(num(savedEnemy.maxHp, NaN) > 0)) {
    // Враг без валидных хитов бой не продолжит — снимаем его, респавн сам
    // выставит respawnT и поднимет новую волну штатным путём.
    s.battle = { ...s.battle, enemy: null, respawnT: 0 };
  }

  // если герой застрял мёртвым в старом сейве — сразу воскрешаем
  if (s.hero.hp <= 0) s.hero = { ...s.hero, hp: Math.round(getStats(s).maxHp * 0.6) };
  if (s.battle.paused && s.battle.respawnT <= 0 && s.battle.enemy) s.battle.paused = false;

  // === МИГРАЦИЯ НОВЫХ СИСТЕМ ===
  if (!s.prestige) s.prestige = { count: 0, essence: 0, bonuses: {}, talents: {} };
  else { if (!s.prestige.essence) s.prestige.essence = 0; if (!s.prestige.bonuses) s.prestige.bonuses = {}; if (!s.prestige.talents) s.prestige.talents = {}; }
  // Бестиарий: записи теперь рождаются от реальных убийств. Старые ключи
  // (bonuses/maxKills/milestones) редьюсер никогда не заполнял, а экран выдавал
  // их за награды — убираем и пересчитываем бонусы по фактическим видам.
  const bEntries: GameState["bestiary"]["entries"] = {};
  for (const [key, raw] of Object.entries(s.bestiary?.entries || {})) {
    const src = raw as BestiaryEntry | undefined;
    bEntries[key] = {
      key,
      name: src?.name || MOBS[key]?.n || key,
      kills: Math.max(0, Math.round(Number(src?.kills) || 0)),
      firstSeen: Number(src?.firstSeen) || Date.now(),
      discovered: true,
      claimed: Boolean(src?.claimed),
    };
  }
  const uniqueSeen = Object.values(bEntries).filter(e => e.discovered).length;
  const bBonus: Partial<Record<StatKey, number>> = {};
  for (const b of BESTIARY_BONUSES) {
    if (uniqueSeen < b.threshold) continue;
    for (const [stat, value] of Object.entries(b.bonus)) {
      const k = stat as StatKey;
      bBonus[k] = (bBonus[k] || 0) + value;
    }
  }
  s.bestiary = { entries: bEntries, collectionBonus: bBonus };
  if (!s.guildBoss) s.guildBoss = null;
  if (!s.battlePass) s.battlePass = { season: 1, level: 1, xp: 0, premium: false, seasonEnd: 0, claimedFree: [], claimedPremium: [] };
  if (!s.journal || !Array.isArray(s.journal.claimed)) s.journal = { claimed: [] };
  if (!s.zoneClears || typeof s.zoneClears !== "object") s.zoneClears = {};
  if (!Array.isArray(s.trophies)) s.trophies = [];
  if (!Number.isFinite(s.totals.runWins)) s.totals.runWins = 0;
  // Старые сейвы помнили только кошелёк крови: считаем её уже добытой, иначе
  // нажитое обнулилось бы вместе с записью Летописи.
  if (!Number.isFinite(s.totals.blood)) s.totals.blood = Math.floor(s.blood || 0);
  if (s.battlePass) {
    s.battlePass = {
      season: s.battlePass.season || 1,
      level: s.battlePass.level || 1,
      xp: s.battlePass.xp || 0,
      premium: !!s.battlePass.premium,
      seasonEnd: s.battlePass.seasonEnd || 0,
      claimedFree: [...(s.battlePass.claimedFree || [])],
      claimedPremium: [...(s.battlePass.claimedPremium || [])],
    };
  }
  s.pet = {
    ...ref.pet,
    ...(s.pet || {}),
    owned: [...(s.pet?.owned || [])],
    pets: { ...ref.pet.pets, ...(s.pet?.pets || {}) },
  };
  // Гнёзда были полем руной-системы; предмет их больше не несёт, поэтому при
  // загрузке просто снимаем ключ — иначе он кочевал бы из сейва в сейв.
  const dropSockets = (it: Item | null | undefined): Item | null | undefined => {
    if (!it || (it as Item & { sockets?: number }).sockets === undefined) return it;
    const next = { ...it };
    delete (next as Item & { sockets?: number }).sockets;
    return next;
  };
  s.inv = (s.inv || []).map(it => dropSockets(it) ?? it);
  for (const slot of SLOTS) s.equip[slot] = dropSockets(s.equip[slot]) as GameState["equip"][typeof slot];
  // Турнир был витриной: active/tickets/currency/leaderboard никогда не
  // заполнялись редьюсером.сейв. Если в сейве нет маркеров новой формы (duels),
  // берём чистый слайс — иначе фейковые wins уехали бы в облако как настоящие.
  const oldT = s.tournament as unknown as Partial<TournamentS> | undefined;
  s.tournament = typeof oldT?.duels === "number"
    ? {
        season: Number(oldT?.season) || 1,
        seasonEndsAt: Number(oldT?.seasonEndsAt) || 0,
        points: Number(oldT?.points) || 0,
        duels: Number(oldT?.duels) || 0,
        wins: Number(oldT?.wins) || 0,
        claimed: Array.isArray(oldT?.claimed) ? oldT.claimed.filter(n => Number.isInteger(n)) : [],
      }
    : newTournament();
  // Вставка забирала руну из инвентаря, поэтому вставленные возвращаем обратно:
  // иначе вместе с гнёздами игрок потерял бы ключи этапов.
  type LegacyGear = Record<string, { runes?: { runeId: string | null; rank?: number }[] } | undefined>;
  const legacy = (s.runes as unknown as { gear?: LegacyGear } | undefined)?.gear || {};
  const inventory = [...(s.runes?.inventory || [])];
  const addKey = (runeId: string, tier: number) => {
    const found = inventory.find(i => i.runeId === runeId && (i.tier ?? 1) === tier);
    if (found) found.count += 1; else inventory.push({ runeId, count: 1, tier });
  };
  for (const entry of Object.values(legacy)) {
    for (const slot of entry?.runes || []) {
      if (slot?.runeId) addKey(slot.runeId, Math.max(1, Math.min(EXPEDITION_MAX_TIER, slot.rank || 1)));
    }
  }
  s.runes = { inventory };
  if (!s.base) s.base = { unlocked: false, buildings: {}, resources: {}, lastCollectTime: 0 };
  // Старые сейвы несли поля friends/gifts, которые никакая система не заполняла;
  // чистим их вместо переноса, чтобы в облаке не размножались мёртвые ключи.
  s.social = { referred: [...(s.social?.referred || [])] };
  // Кампания: у старых сейвов поля нет вовсе. Прогресс зон уже лежит в
  // zoneClears/bossDone, поэтому ничего не «теряется» — пройденные акты просто
  // оказываются доступны для сдачи (ветеран получает свои уровни на экране
  // похода одним нажатием).
  normalizeCampaign(s);
  // Ветеранские сейвы открывали системы по старым условиям (кровь, эссенция,
  // вложения в Атлас). Потраченный прогресс назад не откатывается: если система
  // уже использована, поднимаем вечный след до акта, который её открывает,
  // иначе обновление закроет вкладку у игрока, который в ней качается.
  const spentGates: Array<[string, boolean]> = [
    ["run", (s.expeditionDepth ?? 1) > 1],
    ["portal", (s.portalDepth ?? 1) > 1 || (s.totals?.blood ?? 0) > 0],
    ["atlas", Object.keys(s.atlas ?? {}).length > 0 || s.path != null],
    ["base", s.base?.unlocked === true],
    ["prestige", (s.prestige?.count ?? 0) > 0],
  ];
  for (const [id, used] of spentGates) {
    if (used) s.campaign.reached = Math.max(s.campaign.reached, UNLOCK[id] ?? 0);
  }
  // Уровень-полюс появился позже гильдии, лавки и дуэлей: сейв, написанный до
  // него, уже сидел в этих вкладках. Открываем их навсегда — иначе обновление
  // запер бы игрока уровня 9 вне его же гильдии.
  if ((s.meta.unlockV ?? 0) < UNLOCK_SCHEMA) {
    s.campaign.opened = [...new Set([...(s.campaign.opened || []), ...Object.keys(FEATURE_LEVELS)])];
    s.meta.unlockV = UNLOCK_SCHEMA;
  }
  // У старых сейвов поля не было: вечный след догоняется по фактическим
  // зачисткам, иначе ветерану пришлось бы проходить акт заново, чтобы вернуть
  // уже открытые вкладки.
  syncCampaignReach(s);
  // Эндгейма в старых сейвах не было. Кто уже дошёл цепочкой дальше Бездны, тот
  // не должен терять к ней доступ: гейт появился позже его прогресса. Дам раз и
  // только при первой миграции — иначе проходка капала бы на каждой загрузке.
  if (legacyChain && chainStep(s) >= CHAIN_ABYSS_PASS_STEP && s.campaign.passes < 1) {
    s.campaign = { ...s.campaign, passes: 1 };
  }
  // Кто прошёл кампанию до появления тиров — встаёт в начало лестницы, а не в ноль.
  if (s.campaign.reached >= ACTS.length && s.campaign.raidTop < 1) {
    s.campaign = { ...s.campaign, raidTop: 1, raid: 1 };
  }
  // Доска контрактов рисуется после синхронизации яруса: раньше она брала
  // campaign.reached из сейва, и ветеран шестого акта получал доску первого.
  if (!s.daily.contracts?.length) s.daily.contracts = drawContracts(s, "daily", s.daily.date || todayStr());
  if (!s.weekly.contracts?.length) s.weekly = { ...s.weekly, contracts: drawContracts(s, "weekly", s.weekly.week) };
  // Мёртвый выбор AFK-наград: ни одна система не заполняла options, а экран
  // обещал «x2 за рекламу» и вложенную кнопку. Работает только реальный доход за время отсутствия.
  delete (s as { afkRewards?: unknown }).afkRewards;

  if ((s.balanceVersion ?? 0) < BALANCE_VERSION) {
    const hpRatio = (hp: number, maxHp: number) => Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    if (s.battle.enemy) {
      const ratio = hpRatio(s.battle.enemy.hp, s.battle.enemy.maxHp);
      s.battle.enemy = spawnEnemy(s.battle.zone, s.battle.wave, s.battle.bossLocked, raidTier(s));
      s.battle.enemy.hp = s.battle.enemy.maxHp * ratio;
    }
    if (s.run.active) {
      const ratio = s.run.enemy ? hpRatio(s.run.enemy.hp, s.run.enemy.maxHp) : 1;
      const heroRatio = hpRatio(s.run.hp, s.run.maxHp);
      s.run.enemy = spawnRunEnemy(s.run.wave, s.run.kind, s.run.depth, s.run.mods);
      s.run.enemy.hp = s.run.enemy.maxHp * ratio;
      s.run.maxHp = runStats(s).maxHp;
      s.run.hp = s.run.maxHp * heroRatio;
    }
    if (s.party?.state === "fight") {
      const dungeon = DUNGEONS.find(def => def.tier === s.party!.tier);
      if (dungeon) {
        const old = s.party;
        const g = getStats(s);
        const dTarget = { armor: dungeon.tier * 55, resist: dungeon.tier * 4, lvl: dungeon.minLevel + dungeon.tier * 2 };
        s.party = spawnParty(dungeon, g, s.hero.level, [], combatDps(s, g, dTarget));
        s.party.t = old.t;
        s.party.bossHp *= hpRatio(old.bossHp, old.bossMaxHp);
        s.party.heroHp *= hpRatio(old.heroHp, old.heroMaxHp);
      }
    }
    s.battle.vulnPct = s.battle.vulnT = s.run.vulnPct = s.run.vulnT = s.duel.vulnPct = s.duel.vulnT = 0;
    s.hero.hp = Math.min(s.hero.hp, getStats(s).maxHp);
    s.balanceVersion = BALANCE_VERSION;
  }
  return s;
}

export function loadGame(vkUserId?: number): GameState {
  const key = getSaveKey(vkUserId);
  let saved: GameState;
  try {
    if (!key) return newGame();
    const raw = localStorage.getItem(key);
    if (!raw) return newGame();
    const parsed = JSON.parse(raw) as GameState | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return newGame();
    if (parsed.v !== 1 || !parsed.hero || !parsed.battle) return newGame();
    saved = parsed;
  } catch {
    return newGame();
  }
  // migrateState работает с копией и возвращает её. Раньше loadGame вызывал
  // миграцию «в пустоту» и продолжал жить с сырым объектом: у сейва, где
  // battlePass ещё не было, он оставался undefined, и ближай же шаг
  // rollBattlePassSeason падал с TypeError — игра не грузилась вовсе.
  const s = migrateState(saved);
  rollBattlePassSeason(s);
  rollTournamentSeason(s);
  const elapsed = (Date.now() - (s.lastSeen || Date.now())) / 1000;
  // В VK офлайн начисляет провайдер после гидрации — по серверным часам.
  // Локальный lastSeen пишет сам игрок, и перемотка его назад давала бы 8 часов
  // награды на каждой перезагрузке.
  if (!saveScope.inVk) accrueOffline(s, elapsed);
  s.lastSeen = Date.now();
  return s;
}

/**
 * Начислить доход за `sec` секунд отсутствия. Меньше OFFLINE_MIN_SEC — ничего
 * не происходит (короткие сворачивания не считаются сном). Окно режется
 * OFFLINE_CAP_SEC, поэтому даже честные сутки дают только 8 часов.
 * Мутирует состояние (как это уже делал loadGame) и возвращает его же.
 */
export function accrueOffline(s: GameState, sec: number, now = Date.now()): GameState {
  // Окно целое: доли секунды из Date.now()-вычитаний (или серверного EPOCH)
  // попали бы и в модалку, и в meta, и в сравнения на стороне клиента.
  const win = Math.min(Math.floor(sec), OFFLINE_CAP_SEC);
  if (!Number.isFinite(win) || win < OFFLINE_MIN_SEC || !s.battle.enemy || s.battle.paused) return s;
  // Офлайн качает по тем же правилам, что и активная ферма: доля притока
  // текущего цикла, доля за разницу уровней и скидка за перефармленную зону.
  const off = offlineRates(s);
  const gold = Math.round(off.gold * win);
  const xp = Math.round(off.xp * win);
  s.hero = { ...s.hero, gold: s.hero.gold + gold };
  s.totals = { ...s.totals, goldEarned: s.totals.goldEarned + gold };
  gainXp(s, xp, true);
  s.modal = { t: "offline", gold, xp, sec: win };
  // Вкладку «Офлайн» читает игрок уже после модалки, поэтому окно запоминаем:
  // иначе экран показывал бы «0ч 0м» и обещал награды, которых не существует.
  s.meta = { ...s.meta, lastOfflineAt: now, lastOfflineSec: win, lastOfflineGold: gold, lastOfflineXp: xp };
  return s;
}
