/**
 * Автообновление общей цели гильдии: когда цель достигнута и все забрали
 * награду, сервер сам ставит следующую — цель чередуется (убийства ↔ золото),
 * порог растёт на 40% и округляется до 5 000, в границах 5 000…100 000.
 * Живёт отдельно, чтобы сервер и тесты использовали одну формулу.
 */
export type GuildGoalKey = "kills" | "gold";

export const GUILD_GOAL_MIN = 5_000;
export const GUILD_GOAL_MAX = 100_000;

export function nextGuildGoal(prevKey: GuildGoalKey | null, prevTarget: number): { key: GuildGoalKey; target: number } {
  const key: GuildGoalKey = prevKey === "gold" ? "kills" : "gold";
  const raw = Math.max(GUILD_GOAL_MIN, Math.round((Number(prevTarget) || GUILD_GOAL_MIN) * 1.4 / 5_000) * 5_000);
  return { key, target: Math.min(GUILD_GOAL_MAX, raw) };
}