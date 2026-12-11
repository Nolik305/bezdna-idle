import { SLOT_INFO } from "../game/data";
import type { BaseSlot, Rarity, StatKey } from "../game/types";

/**
 * Тело выдачи предмета игроку в inbox (POST /api/admin/grant).
 *
 * Логика вынесена из формы отдельным модулем потому, что цена ошибки здесь —
 * молча выданный ноль. Клиент в INBOX_ADD различает вещь и награду валютой по
 * наличию поля uid: объект без uid не падает и не ругается, а просто начисляет
 * gold и gems, которых в теле предмета нет, то есть ноль. Админ видит «Выдано ✓»
 * и не получает ничего.
 */
export type GrantRequest =
  | { mode: "currency"; gold: number; gems: number }
  | { mode: "item"; base: BaseSlot; rarity: Rarity; ilvl: number; sell: number; name: string; stats: { key: StatKey; value: number }[] };

const clampInt = (v: number, min: number) => Math.max(min, Math.trunc(Number.isFinite(v) ? v : min));

export function buildGrant(vkUserId: number, req: GrantRequest): { vk_user_id: number; item: Record<string, unknown> } {
  const item: Record<string, unknown> = req.mode === "currency"
    ? { kind: "admin_grant", gold: clampInt(req.gold, 0), gems: clampInt(req.gems, 0), title: "Подарок владельца" }
    : {
      uid: Date.now(),
      base: req.base,
      name: req.name.trim() || `${SLOT_INFO[req.base].n} владельца`,
      rarity: Math.max(0, Math.min(5, Math.trunc(req.rarity))) as Rarity,
      ilvl: clampInt(req.ilvl, 1),
      sell: clampInt(req.sell, 1),
      // Нулевые статы не уезжают на сервер: в журнале действий лежит снимок тела
      // выдачи, и обнулённые поля только раздули бы его.
      stats: Object.fromEntries(req.stats.filter(s => s.value !== 0).map(s => [s.key, s.value])),
    };
  return { vk_user_id: vkUserId, item };
}