/**
 * Публичная карточка игрока.
 *
 * Это единственное место, где наружу отдаются данные из чужого сейва, поэтому
 * проекция сделана списком разрешённых полей, а не списком запрещённых: кошелёк,
 * сумка, ресурсы и прогресс Портала сюда не попадают даже если кто-то добавит
 * новый ключ в GameState.
 */

export const PUBLIC_SLOTS = [
  "weapon", "helm", "amulet", "armor", "gloves", "boots", "ring1", "ring2",
] as const;

export interface PublicGear {
  slot: string;
  name: string;
  rarity: number;
  ilvl: number;
  uniqueId: string | null;
}

export interface PublicCard {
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
  gear: PublicGear[];
  isFriend: boolean;
}

/** Строка в разумную длину, без углов: имя чужого игрока — тоже UGC. */
function text(value: unknown, max: number): string {
  return String(value ?? "").replace(/[<>]/g, "").trim().slice(0, max);
}

function intClamp(value: unknown, min: number, max: number, fallback = min): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

/** Сколько минут сейв считается «игрок в игре». */
export const ONLINE_WINDOW_MS = 5 * 60_000;

/**
 * Собирает карточку из строки players + гильдии. Всё, чего в строке нет,
 * становится нейтральным значением, а не исключением: карточка не должна
 * падать на игроке без профиля.
 */
export function buildCard(row: Record<string, unknown>, opts: { isFriend: boolean; nowMs: number }): PublicCard {
  const profile = (row.profile ?? {}) as Record<string, unknown>;
  const equip = (row.gear ?? {}) as Record<string, unknown>;
  const seenMs = Number(row.updated_epoch ?? NaN);
  const fresh = Number.isFinite(seenMs) ? opts.nowMs - seenMs : Infinity;

  const gear: PublicGear[] = [];
  for (const slot of PUBLIC_SLOTS) {
    const item = equip[slot];
    if (!item || typeof item !== "object") continue;
    const it = item as Record<string, unknown>;
    const uniqueId = text(it.uniqueId, 40);
    gear.push({
      slot,
      name: text(it.name, 40) || "Безымянная вещь",
      rarity: intClamp(it.rarity, 0, 5),
      ilvl: intClamp(it.ilvl, 0, 999),
      uniqueId: uniqueId || null,
    });
  }

  const guildName = text(row.guild_name, 40);
  const classId = profile.classId === "mage" || profile.classId === "archer" ? profile.classId : null;
  const name = text(`${row.first_name ?? ""} ${row.last_name ?? ""}`, 40);

  return {
    uid: Number(row.vk_user_id),
    name: name || "Бродяга",
    avatar: typeof row.avatar_url === "string" && row.avatar_url.startsWith("https://") ? row.avatar_url.slice(0, 500) : null,
    level: intClamp(profile.level, 1, 9999, 1),
    classId,
    power: intClamp(profile.power, 0, 1_000_000_000),
    online: fresh < ONLINE_WINDOW_MS,
    lastSeen: Number.isFinite(seenMs) ? seenMs : 0,
    guild: guildName ? { name: guildName, tag: text(row.guild_tag, 12), role: text(row.guild_role, 12) } : null,
    mmr: intClamp(row.mmr, 0, 999_999, 1000),
    wins: intClamp(row.wins, 0, 9_999_999),
    losses: intClamp(row.losses, 0, 9_999_999),
    gear,
    isFriend: opts.isFriend,
  };
}
