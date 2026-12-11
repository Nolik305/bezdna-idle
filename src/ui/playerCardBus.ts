import { useSyncExternalStore } from "react";

/**
 * Карточку игрока вызывают с восьми экранов — чат, гильдия, топы, дуэль, поход,
 * турнир, почта, модерация. Тащить через каждый из них пропсы и прокидывать
 * состояние модалки наверх означало бы дублировать одно и то же в восьми местах,
 * поэтому цель живёт здесь, а рисует её единственный хост в App.
 */

export type CardTarget = { uid: number; name: string };
export type DmRequest = { id: number; name: string; nonce: number };

let cardTarget: CardTarget | null = null;
let dmRequest: DmRequest | null = null;
let nonceSeed = 0;

const listeners = new Set<() => void>();
const emit = () => { for (const notify of listeners) notify(); };
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

export function openPlayerCard(uid: number, name = ""): void {
  cardTarget = { uid, name };
  emit();
}

export function closePlayerCard(): void {
  if (!cardTarget) return;
  cardTarget = null;
  emit();
}

export function usePlayerCardTarget(): CardTarget | null {
  return useSyncExternalStore(subscribe, () => cardTarget);
}

/**
 * Просьба открыть личный диалог. ЛС живут в ChatPanel, поэтому карточка только
 * стучится: nonce нужен, чтобы повторный клик по тому же игроку сработал снова.
 */
export function requestDm(id: number, name: string): void {
  dmRequest = { id, name, nonce: ++nonceSeed };
  emit();
}

export function useDmRequest(): DmRequest | null {
  return useSyncExternalStore(subscribe, () => dmRequest);
}

let friendsVersion = 0;

/**
 * Друзья живут на сервере, а меняются только отсюда же — из карточки. Список на
 * СОЦИАЛЕ тянется при монтировании, поэтому без счётчика он показывал бы старых
 * друзей до следующего захода на экран.
 */
export function friendsChanged(): void {
  friendsVersion++;
  emit();
}

export function useFriendsVersion(): number {
  return useSyncExternalStore(subscribe, () => friendsVersion);
}
