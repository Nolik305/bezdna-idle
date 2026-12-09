import { useEffect, useRef, useState } from "react";
import { useVk, type ChatMessage } from "../platform/vk";
import { Icon, MsgRow } from "./bits";

// Открытая панель опрашивается часто, закрытая — редко: раньше список тянулся
// каждые 5 секунд всегда, и на экране с включённым автобоем это лишний запрос
// на каждого игрока даже при закрытом чате.
const POLL_OPEN_MS = 4000;
const POLL_IDLE_MS = 20000;
/** Сколько живут optimistic-сообщения, пока не придут из ответа сервера. */
const PENDING_TTL_MS = 60_000;
/** Насколько близко к низу надо стоять, чтобы считать список прижатый. */
const STICK_PX = 48;

export function ChatPanel({ onUser }: { onUser?: (userId: number, userName: string) => void }) {
  const vk = useVk();
  const { inVk, launchParams, canModerate, cloudStatus } = vk;
  const netDown = cloudStatus === "error" || cloudStatus === "offline";
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [unread, setUnread] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // stale=true — последний опрос не ответил: показываем это, а не молча
  // держим вид, будто список актуальный.
  const [stale, setStale] = useState(false);
  // Жалоба — на одно сообщение один раз за сессию: повторные отправки только
  // засоряют очередь модерации (на сервере они и так схлопываются unique-ключом).
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const msgsRef = useRef<ChatMessage[]>([]);
  const seenTs = useRef(0);
  const openRef = useRef(false);
  openRef.current = open;
  // Методы API пересоздаются на каждый рендер провайдера. Если положить их в
  // deps эффекта, интервал пересоздавался бы при каждом ререндере и опрос мог
  // не успеть сработать ни разу — поэтому свежая ссылка лежит в ref.
  const apiRef = useRef(vk);
  apiRef.current = vk;

  const applyList = (next: ChatMessage[]) => {
    msgsRef.current = next;
    setMsgs(next);
  };

  useEffect(() => {
    if (!inVk && !launchParams) return;
    let alive = true;
    const load = async () => {
      const list = await apiRef.current.fetchChatMessages();
      if (!alive) return;
      if (!list) { setStale(true); return; }
      setStale(false);
      // Свой optimistic-пузырь, ещё не вернувшийся из опроса (запрос мог уйти
      // раньше, чем запись появилась в базе), не выбрасываем.
      const ids = new Set(list.map(m => m.id));
      const pending = msgsRef.current.filter(m => m.me && !ids.has(m.id) && Date.now() - m.ts < PENDING_TTL_MS);
      const merged = pending.length ? [...list, ...pending] : list;
      const newest = merged.reduce((acc, m) => Math.max(acc, m.ts), 0);
      if (!openRef.current) {
        const fresh = merged.filter(m => !m.me && m.ts > seenTs.current).length;
        if (fresh) setUnread(u => Math.min(99, u + fresh));
      }
      seenTs.current = Math.max(seenTs.current, newest);
      applyList(merged);
    };
    load();
    const t = setInterval(load, open ? POLL_OPEN_MS : POLL_IDLE_MS);
    return () => { alive = false; clearInterval(t); };
  }, [inVk, launchParams, open]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs, open]);

  // Уведомление об ошибке само исчезает: раньше «Лимит исчерпан» висело до
  // закрытия панели, даже если следующее сообщение уже ушло.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!inVk && !launchParams) return null;

  const openPanel = () => {
    setOpen(true);
    setUnread(0);
    setNotice(null);
    stickRef.current = true;
    seenTs.current = msgsRef.current.reduce((acc, m) => Math.max(acc, m.ts), seenTs.current);
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setNotice(null);
    const res = await apiRef.current.sendChatMessage(text);
    if (res.ok && res.msg) {
      applyList([...msgsRef.current, res.msg]);
      seenTs.current = Math.max(seenTs.current, res.msg.ts);
      stickRef.current = true;
      setInput("");
    } else if (res.error === "banned") {
      if (res.bannedUntil == null) setNotice("Вы забанены в чате. Причина: нарушение правил.");
      else {
        const mins = Math.ceil((res.bannedUntil - Date.now()) / 60000);
        setNotice(`Вы забанены в чате ещё на ${mins > 60 ? Math.floor(mins / 60) + " ч" : mins + " мин"}.`);
      }
    } else if (res.error === "too_fast") {
      setNotice("Слишком часто! Подожди пару секунд.");
    } else if (res.error === "hourly_limit") {
      setNotice("Лимит сообщений на час исчерпан.");
    } else if (res.error === "empty") {
      setNotice("Пустое сообщение.");
    } else if (res.error === "links") {
      setNotice("Ссылки в чате запрещены.");
    } else {
      setNotice("Не удалось отправить. Проверь соединение.");
    }
    setSending(false);
  };

  const remove = async (id: number) => {
    if (await apiRef.current.deleteChatMessage(id)) applyList(msgsRef.current.filter(m => m.id !== id));
  };

  const report = async (id: number) => {
    if (reported.has(id)) return;
    setReported(prev => new Set(prev).add(id));
    const res = await apiRef.current.reportMessage("chat", id);
    setNotice(res.ok ? "Жалоба отправлена — разберём в течение 48 часов." : "Не удалось отправить жалобу.");
  };

  return (
    <>
      <button onClick={open ? () => setOpen(false) : openPanel}
        className="fixed z-40 bottom-24 right-4 w-12 h-12 rounded-full panel grid place-items-center text-xl shadow-xl"
        style={{ color: "#3fd0b6" }} title={open ? "Закрыть чат (Esc)" : "Чат"}>
        {open ? "✕" : "💬"}
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 bg-ember text-white text-[10px] w-5 h-5 rounded-full grid place-items-center font-bold shadow">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed z-50 bottom-44 right-3 w-[19rem] max-w-[92vw] h-[26rem] max-h-[70vh] panel flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-line/60">
            <span className="font-display text-[13px] text-arc flex items-center gap-1.5">
              <Icon n="chat" className="w-4 h-4" />Чат Бездны
            </span>
            <span className="text-[9px] text-dim">{stale ? "нет обновлений" : "реальные игроки"}</span>
            <button onClick={() => setOpen(false)} className="text-[13px] text-dim hover:text-ember leading-none px-1" title="Закрыть">✕</button>
          </div>

          {netDown && (
            <div className="px-3 py-1.5 text-[10px] text-ember bg-ember/10 border-b border-ember/20 text-center">
              ⚠️ Нет соединения с сервером — сообщения могут не обновляться
            </div>
          )}

          <div
            ref={listRef}
            onScroll={e => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
            }}
            className="flex-1 overflow-y-auto scroll-slim p-2.5 flex flex-col gap-2"
          >
            {msgs.length === 0 && (
              <div className="text-center text-[11px] text-dim/70 py-8">
                {stale ? "Сообщения не загрузились." : "Пока тихо. Напиши первым!"}
              </div>
            )}
            {msgs.map(m => (
              <MsgRow key={m.id} m={m} isAdmin={canModerate} reported={reported.has(m.id)}
                onRemove={() => remove(m.id)} onReport={() => report(m.id)} onUser={onUser} />
            ))}
          </div>

          <div className="border-t border-line/60 p-2 flex gap-1.5">
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              // Enter подтверждает вариант в русской раскладке — без проверки на
              // композицию полунабранное сообщение улетало бы в чат.
              onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
              maxLength={200}
              placeholder="Написать…"
              className="flex-1 bg-black/30 border border-line/60 rounded-lg px-2.5 py-1.5 text-[12px] text-fog placeholder-dim focus:outline-none focus:border-arc/60"
            />
            <button onClick={send} disabled={!input.trim() || sending}
              className="btn btn-arc px-3 py-1.5 text-[12px]">{sending ? "…" : "➤"}</button>
          </div>
          {notice && <div className="px-3 pb-1.5 text-[10px] text-ember">{notice}</div>}
          <div className="px-3 pb-1.5 text-[8px] text-dim/50">мат заменяется, ссылки запрещены, лимит 1 сообщ./2 сек · ⚑ — жалоба, разбираем за 48 ч</div>
        </div>
      )}
    </>
  );
}
