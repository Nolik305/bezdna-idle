import { randomInt } from "node:crypto";
import type { Pool } from "pg";
import type { GameState } from "../src/game/types.ts";
import { SKILLS, SKILL_ENHANCE_CAP, SKILL_ENHANCE_CHANCE, SKILL_ENHANCE_COST } from "../src/game/data.ts";
import { normalizeGoldSkills, normalizeSkillEnhancements } from "./state-simulator.ts";

export interface SkillEnhancementRequest {
  event_id: string;
  skill_id: string;
  baseRevision: number;
}

export interface SkillEnhancementOutcome {
  eventId: string;
  skillId: string;
  success: boolean;
  rankBefore: number;
  rankAfter: number;
  cost: number;
}

interface Receipt {
  action: "skill_enhance";
  request: SkillEnhancementRequest;
  status: number;
  error?: string;
  outcome?: SkillEnhancementOutcome;
}

export async function transactSkillEnhancement(
  pool: Pick<Pool, "connect">,
  userId: number,
  input: unknown,
  random: () => number = () => randomInt(0, 1_000_000) / 1_000_000,
) {
  const raw = input as Partial<SkillEnhancementRequest> | null;
  if (!raw || typeof raw.event_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.event_id)
    || typeof raw.skill_id !== "string" || raw.skill_id.length > 80
    || !Number.isSafeInteger(raw.baseRevision) || Number(raw.baseRevision) < 0) {
    return { status: 400, body: { error: "invalid_skill_request" } };
  }
  const request: SkillEnhancementRequest = { event_id: raw.event_id.toLowerCase(), skill_id: raw.skill_id, baseRevision: Number(raw.baseRevision) };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT state->'game' AS game, state_revision FROM players WHERE vk_user_id = $1 FOR UPDATE", [userId]);
    if (!locked.rowCount) {
      await client.query("ROLLBACK");
      return { status: 404, body: { error: "player_not_found" } };
    }
    const game: GameState | null = locked.rows[0].game ?? null;
    let revision = Number(locked.rows[0].state_revision);
    if (game) {
      game.skillEnhancements = normalizeSkillEnhancements(game);
      normalizeGoldSkills(game);
    }
    // Резервируем UUID до RNG: коллизия с другим аккаунтом/типом события не тратит валюту.
    const inserted = await client.query(
      "INSERT INTO reward_events (event_id, vk_user_id, kind, reward) VALUES ($1, $2, 'game_event', '{}'::jsonb) ON CONFLICT (event_id) DO NOTHING RETURNING event_id",
      [request.event_id, userId],
    );
    if (!inserted.rowCount) {
      const found = await client.query("SELECT vk_user_id, kind, reward FROM reward_events WHERE event_id = $1", [request.event_id]);
      const event = found.rows[0];
      const receipt = event?.reward as Receipt | undefined;
      if (Number(event?.vk_user_id) !== userId || event?.kind !== "game_event" || receipt?.action !== "skill_enhance"
        || receipt.request.skill_id !== request.skill_id || receipt.request.baseRevision !== request.baseRevision) {
        await client.query("ROLLBACK");
        return { status: 409, body: { error: "event_payload_conflict" } };
      }
      await client.query("COMMIT");
      return { status: receipt.status, body: { error: receipt.error, outcome: receipt.outcome, state: game, revision, replayed: true } };
    }
    const skill = SKILLS.find(s => s.id === request.skill_id);
    const rank = game?.skillEnhancements?.[request.skill_id] ?? 0;
    const error = request.baseRevision !== revision ? "state_revision_conflict"
      : !game ? "game_state_not_initialized"
      : !skill || skill.classId !== game.hero.classId ? "invalid_skill"
      : skill.path && skill.path !== game.path ? "skill_path_locked"
      : game.hero.level < skill.unlockLevel ? "skill_locked"
      : rank >= SKILL_ENHANCE_CAP ? "skill_enhancement_max"
      : !Number.isFinite(game.hero.gems) || game.hero.gems < SKILL_ENHANCE_COST ? "insufficient_gems" : undefined;
    const receipt: Receipt = { action: "skill_enhance", request, status: error ? 409 : 200, ...(error ? { error } : {}) };
    if (!error && game) {
      const success = random() < SKILL_ENHANCE_CHANCE;
      game.hero.gems -= SKILL_ENHANCE_COST;
      game.skillEnhancements = { ...game.skillEnhancements, [request.skill_id]: rank + Number(success) };
      receipt.outcome = { eventId: request.event_id, skillId: request.skill_id, success, rankBefore: rank, rankAfter: rank + Number(success), cost: SKILL_ENHANCE_COST };
      const updated = await client.query(
        "UPDATE players SET state = jsonb_set(state, '{game}', $2::jsonb, true), state_revision = state_revision + 1, updated_at = now() WHERE vk_user_id = $1 RETURNING state_revision",
        [userId, JSON.stringify(game)],
      );
      revision = Number(updated.rows[0].state_revision);
    }
    // Отказы тоже сохраняются: повтор после пополнения/смены героя не становится новой попыткой.
    await client.query("UPDATE reward_events SET reward = $2::jsonb WHERE event_id = $1", [request.event_id, JSON.stringify(receipt)]);
    await client.query("COMMIT");
    return { status: receipt.status, body: { error, outcome: receipt.outcome, state: game, revision, replayed: false } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
