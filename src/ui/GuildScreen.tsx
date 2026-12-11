import { useEffect, useRef, useState } from "react";
import { useVk, type GuildInfo, type GuildMember, type ChatMessage } from "../platform/vk";
import { fmt } from "../game/logic";
import { Avatar, Bar, Icon, MsgRow, SectionTitle } from "./bits";
import { GuildTournamentView } from "./GuildTournamentScreen";
import { openPlayerCard } from "./playerCardBus";

const POLL_CHAT_MS = 5000;
const STICK_PX = 40;

const ROLE_NAMES: Record<string, string> = { owner: "👑 Владелец", officer: "Офицер", member: "Участник" };

function GuildChat({ guildId }: { guildId: number }) {
  const vk = useVk();
  const { canModerate } = vk;
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const msgsRef = useRef<ChatMessage[]>([]);
  // Методы провайдера пересоздаются каждый рендер: в deps эффекта они превращали
  // опрос в бесконечный цикл пересоздания интервала.
  const apiRef = useRef(vk);
  apiRef.current = vk;

  const applyList = (next: ChatMessage[]) => {
    msgsRef.current = next;
    setMsgs(next);
  };

  useEffect(() => {
    applyList([]);
    setStale(false);
    setReported(new Set());
    let alive = true;
    const load = async () => {
      const list = await apiRef.current.fetchGuildChat();
      if (!alive) return;
      if (!list) { setStale(true); return; }
      setStale(false);
      const ids = new Set(list.map(m => m.id));
      const pending = msgsRef.current.filter(m => m.me && !ids.has(m.id) && Date.now() - m.ts < 60_000);
      applyList(pending.length ? [...list, ...pending] : list);
    };
    load();
    const t = setInterval(load, POLL_CHAT_MS);
    return () => { alive = false; clearInterval(t); };
  }, [guildId]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setNotice(null);
    const res = await apiRef.current.sendGuildChat(text);
    if (res.ok && res.msg) {
      applyList([...msgsRef.current, res.msg]);
      stickRef.current = true;
      setInput("");
    }
    // Ошибки показываем: раньше sendGuildChat возвращал null, и забаненный или
    // затормозивший на кулдауне игрок просто видел молчание.
    else if (res.error === "banned") {
      setNotice(res.bannedUntil == null ? "Вы забанены в чате." : `Бан чата ещё на ${Math.max(1, Math.ceil((res.bannedUntil - Date.now()) / 60000))} мин.`);
    } else if (res.error === "too_fast") setNotice("Слишком часто! Подожди пару секунд.");
    else if (res.error === "hourly_limit") setNotice("Лимит сообщений на час исчерпан.");
    else if (res.error === "not_in_guild") setNotice("Ты больше не в этой гильдии.");
    else if (res.error === "links") setNotice("Ссылки в чате запрещены.");
    else setNotice("Не удалось отправить.");
    setSending(false);
  };

  const remove = async (id: number) => {
    if (await apiRef.current.deleteGuildChatMessage(id)) applyList(msgsRef.current.filter(m => m.id !== id));
  };

  const report = async (id: number) => {
    if (reported.has(id)) return;
    setReported(prev => new Set(prev).add(id));
    const res = await apiRef.current.reportMessage("guild", id);
    setNotice(res.ok ? "Жалоба отправлена — разберём в течение 48 часов." : "Не удалось отправить жалобу.");
  };

  return (
    <div>
      <div
        ref={listRef}
        onScroll={e => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        }}
        className="flex flex-col gap-1.5 max-h-48 overflow-y-auto scroll-slim mb-2"
      >
        {msgs.length === 0 && (
          <div className="text-center text-[11px] text-dim/70 py-3">
            {stale ? "Сообщения не загрузились." : "Обсудите что-нибудь стратегическое…"}
          </div>
        )}
        {msgs.map(m => (
          <MsgRow key={m.id} m={m} isAdmin={canModerate} reported={reported.has(m.id)} maxW="max-w-[88%]"
            onRemove={() => remove(m.id)} onReport={() => report(m.id)} onUser={openPlayerCard} />
        ))}
      </div>
      <div className="flex gap-1.5">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
          maxLength={200}
          placeholder="Своим…"
          className="flex-1 bg-black/30 border border-line/60 rounded-lg px-2.5 py-1.5 text-[12px] text-fog placeholder-dim focus:outline-none focus:border-arc/60"
        />
        <button onClick={send} disabled={!input.trim() || sending} className="btn btn-arc px-3 py-1.5 text-[12px]">{sending ? "…" : "➤"}</button>
      </div>
      {notice && <div className="mt-1 text-[10px] text-ember">{notice}</div>}
    </div>
  );
}

function MemberRow({ m, me, canKick, onKick }: { m: GuildMember; me: boolean; canKick: boolean; onKick: () => void }) {
  return (
    <div className="flex items-center gap-2 bg-abyss/40 border border-line/50 rounded-lg px-2.5 py-1.5">
      <Avatar src={m.avatar_url} name={m.name} size="w-6 h-6" text="text-[10px]" />
      <div className="flex-1 min-w-0">
        <div className="text-[11px] text-fog truncate">
          {me ? m.name : (
            <button onClick={() => openPlayerCard(Number(m.vk_user_id), m.name)} title="Карточка игрока"
              className="truncate hover:text-gold">{m.name}</button>
          )}
          {me && <span className="text-arc">(ты)</span>}
        </div>
        <div className="text-[9px] text-dim">{ROLE_NAMES[m.role] ?? m.role} · ур. {m.level}</div>
      </div>
      {canKick && !me && (
        <button onClick={onKick} className="text-[10px] text-dim/60 hover:text-ember px-1" title="Исключить">исключить</button>
      )}
    </div>
  );
}

function GuildView({ guild, reload }: { guild: GuildInfo; reload: () => void }) {
  const vk = useVk();
  const { user } = vk;
  const apiRef = useRef(vk);
  apiRef.current = vk;
  const [tab, setTab] = useState<"goal" | "members" | "chat">("goal");
  const [newGoalKey, setNewGoalKey] = useState<"kills" | "gold">("kills");
  const [newGoalTarget, setNewGoalTarget] = useState(500);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showTourn, setShowTourn] = useState(false);

  // Окно для XP-бара: уровень L стоит 40·(L-1)² опыта, до следующего нужно
  // 40·L². Раньше в bar клали весь накопленный опыт при ширине окна одного
  // уровня, поэтому полоса была налита до краёв начиная со второго уровня.
  const xpFloor = 40 * (guild.level - 1) ** 2;
  const xpWindow = Math.max(40 * guild.level ** 2 - xpFloor, 40);
  const goalMet = guild.goalTarget > 0 && guild.goalValue >= guild.goalTarget;
  const isOwner = guild.myRole === "owner";

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 4000);
    return () => clearTimeout(t);
  }, [msg]);

  const setGoal = async () => {
    if (await apiRef.current.guildGoalSet(newGoalKey, newGoalTarget)) { setMsg({ text: "Цель обновлена" }); reload(); }
    else setMsg({ text: "Не удалось: цель до 100 000, менять можно раз в сутки", bad: true });
  };

  const claim = async () => {
    setBusy(true);
    const res = await apiRef.current.guildGoalClaim();
    setBusy(false);
    if (res.ok) {
      if (res.renewed) setMsg({ text: `Награда: ${fmt(res.gold ?? 0)} зол. и ${res.gems ?? 0} крист. — в почте. Все забрали — цель обновлена автоматически.` });
      else setMsg({ text: `Награда: ${fmt(res.gold ?? 0)} зол. и ${res.gems ?? 0} крист. — в почте` });
      reload();
    }
    else setMsg({ text: res.error === "already_claimed" ? "Ты уже забрал награду" : res.error === "goal_not_met" ? "Цель ещё не достигнута" : "Награда не получена", bad: true });
  };

  const kick = async (vkUserId: number) => {
    const res = await apiRef.current.guildKick(vkUserId);
    if (res.ok) { setMsg({ text: "Участник исключён" }); reload(); }
    else setMsg({ text: "Не удалось исключить", bad: true });
  };

  const leave = async () => {
    setBusy(true);
    const res = await apiRef.current.guildLeave();
    setBusy(false);
    setConfirmLeave(false);
    if (res.ok) {
      setMsg({ text: res.disbanded ? "Гильдия распущена" : "Ты покинул гильдию" });
      reload();
    } else setMsg({ text: "Не получилось выйти — попробуй ещё раз", bad: true });
  };

  const pct = guild.goalTarget > 0 ? Math.min(100, Math.round((guild.goalValue / guild.goalTarget) * 100)) : 0;

  if (showTourn) {
    return <GuildTournamentView myRole={guild.myRole} onBack={() => setShowTourn(false)} />;
  }

  return (
    <div className="flex flex-col gap-3">
      {/* шапка: имя, уровень, опыт, статус цели */}
      <div className="panel p-3">
        <SectionTitle icon="users" right={<span className="text-[10px] text-gold font-bold">уровень {guild.level}</span>}>
          {guild.name.toUpperCase()}{guild.tag ? ` · ${guild.tag}` : ""}
        </SectionTitle>
        <div className="text-[10px] text-dim mb-1">Опыт гильдии: {fmt(guild.xp)} · участников: {guild.members.length}</div>
        <Bar v={Math.max(0, guild.xp - xpFloor)} max={xpWindow} color="#f0b429" h="h-1.5" className="w-full" />
        <div className="mt-2.5 flex items-center justify-between text-[11px]">
          <span className="text-fog">Цель: {guild.goalKey === "gold" ? "золото" : "убийства"}</span>
          {guild.goalTarget > 0 ? (
            <span className="tabular-nums text-[10px] text-fog">{fmt(guild.goalValue)} / {fmt(guild.goalTarget)} · {pct}%</span>
          ) : (
            <span className="text-[10px] text-dim">не задана</span>
          )}
        </div>
        <button onClick={() => setShowTourn(true)} className="btn btn-dark w-full py-2 text-[10px] mt-2.5 flex items-center justify-center gap-1.5">
          <Icon n="trophy" className="w-3.5 h-3.5 text-gold" />
          ТУРНИР ГИЛЬДИЙ
        </button>
      </div>

      {/* вкладки */}
      <div className="grid grid-cols-3 gap-1.5 p-1.5 panel">
        {([
          { id: "goal", n: "Цель", i: "flame" },
          { id: "members", n: "Участники", i: "user" },
          { id: "chat", n: "Чат", i: "chat" },
        ] as const).map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition ${tab === t.id ? "bg-gold/15 text-gold border border-gold/40" : "text-dim border border-transparent"}`}>
            <Icon n={t.i} className="w-4 h-4" />
            <span className="text-[10px] font-display tracking-wide">{t.n}</span>
            {t.id === "members" && <span className="text-[9px] text-dim">{guild.members.length}</span>}
          </button>
        ))}
      </div>

      {msg && (
        <div className={`text-[10px] text-center ${msg.bad ? "text-ember" : "text-arc"}`}>{msg.text}</div>
      )}

      {/* вкладка: цель */}
      {tab === "goal" && (
        <div className="panel p-3">
          <SectionTitle icon="flame" right={guild.goalTarget > 0 ? <span className="text-[10px] text-gold font-bold">{pct}%</span> : undefined}>
            ОБЩАЯ ЦЕЛЬ
          </SectionTitle>
          {guild.goalTarget > 0 ? (
            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] text-dim">Убийства и золото всей гильдией копят прогресс — награда каждому участнику.</div>
              <Bar v={guild.goalValue} max={guild.goalTarget} color={goalMet ? "#f0b429" : "#3fd0b6"} h="h-2.5" className="w-full" />
              {goalMet ? (
                guild.goalClaimed
                  ? <div className="text-[10px] text-dim text-center">Награда получена. Когда все заберут — цель обновится сама.</div>
                  : <button onClick={claim} disabled={busy} className="btn btn-gold w-full py-2.5 text-[11px]">ЗАБРАТЬ НАГРАДУ ГИЛЬДИИ</button>
              ) : (
                <div className="text-[10px] text-dim text-center">Фарми — вклад в общую копилку идёт автоматически.</div>
              )}
            </div>
          ) : (
            <div className="text-[10px] text-dim text-center py-1">
              {isOwner ? "Поставь первую цель — и вся гильдия будет фармить на общую награду." : "Владелец ещё не поставил цель."}
            </div>
          )}

          {isOwner && (
            <div className="mt-3 border-t border-line/60 pt-2 flex flex-col gap-1.5">
              <div className="text-[10px] text-dim">Новая цель (сбросит прогресс и награды):</div>
              <div className="flex gap-1.5">
                <select value={newGoalKey} onChange={e => setNewGoalKey(e.target.value as "kills" | "gold")} className="admin-select flex-1">
                  <option value="kills">Убийства</option>
                  <option value="gold">Золото</option>
                </select>
                <input type="number" min={1} max={100000} value={newGoalTarget} onChange={e => setNewGoalTarget(Math.min(100000, Math.max(1, Math.floor(Number(e.target.value) || 1))))} className="admin-input w-24 text-center" />
                <button onClick={setGoal} className="btn btn-dark px-3 py-1.5 text-[11px]">Цель</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* вкладка: участники */}
      {tab === "members" && (
        <div className="panel p-3">
          <SectionTitle icon="user" right={<span className="text-[10px] text-dim">{guild.members.length} чел.</span>}>УЧАСТНИКИ</SectionTitle>
          <div className="flex flex-col gap-1.5">
            {guild.members.map(m => (
              <MemberRow
                key={m.vk_user_id}
                m={m}
                me={Number(m.vk_user_id) === Number(user?.id)}
                canKick={isOwner}
                onKick={() => kick(Number(m.vk_user_id))}
              />
            ))}
          </div>
        </div>
      )}

      {/* вкладка: чат */}
      {tab === "chat" && (
        <div className="panel p-3">
          <SectionTitle icon="chat">ЧАТ ГИЛЬДИИ</SectionTitle>
          <GuildChat guildId={guild.id} />
        </div>
      )}

      {confirmLeave ? (
        <div className="flex gap-1.5">
          <button onClick={leave} disabled={busy} className="btn btn-dark flex-1 py-2 text-[11px] text-ember">ТОЧНО ПОКИНУТЬ</button>
          <button onClick={() => setConfirmLeave(false)} className="btn btn-dark px-3 py-2 text-[11px]">Отмена</button>
        </div>
      ) : (
        // window.confirm/alert в VK WebView работают через раз и молча отменяют
        // действие, поэтому подтверждение живёт внутри вкладки.
        <button onClick={() => setConfirmLeave(true)} className="btn btn-dark w-full py-2 text-[11px] text-ember">ПОКИНУТЬ ГИЛЬДИЮ</button>
      )}
      <div className="text-[9px] text-dim text-center">Владелец, уходя, передаёт гильдию старейшему участнику (или распускает её).</div>
    </div>
  );
}

function NoGuild({ reload }: { reload: () => void }) {
  const vk = useVk();
  const apiRef = useRef(vk);
  apiRef.current = vk;
  const [name, setName] = useState("");
  const [tag, setTag] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: number; name: string; tag: string; level: number; members: number }[]>([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setError("");
    if (name.trim().length < 2) { setError("Имя слишком короткое (мин. 2 символа)"); return; }
    setBusy(true);
    const res = await apiRef.current.guildCreate(name.trim(), tag.trim());
    setBusy(false);
    if (!res.ok) {
      setError({
        name_taken: "Имя занято",
        already_in_guild: "Ты уже в гильдии",
        name_short: "Имя слишком короткое (мин. 2 символа)",
        name_profanity: "Название содержит запрещённые слова — выбери другое",
        name_link: "Название не должно содержать ссылку",
      }[res.error ?? ""] ?? "Ошибка создания");
      return;
    }
    reload();
  };

  const doSearch = async () => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearched(false); return; }
    setBusy(true);
    const found = await apiRef.current.guildSearch(q);
    setBusy(false);
    setResults(found);
    setSearched(true);
  };

  const join = async (id: number) => {
    const res = await apiRef.current.guildJoin(id);
    if (res.ok) reload();
    else setError(res.error === "already_in_guild" ? "Ты уже в гильдии" : "Не удалось вступить");
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="panel p-3">
        <SectionTitle icon="users" right={<span className="text-[10px] text-dim">клад-на-всех</span>}>ГИЛЬДИЯ</SectionTitle>
        <div className="text-[11px] text-dim leading-snug mb-3">
          Объединяйся с другими игроками: общий чат, совместная цель (убийства/золото всей гильдией)
          с наградой для каждого участника и уровень гильдии.
        </div>
        <div className="flex flex-col gap-1.5">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={24} placeholder="Название гильдии (мин. 2 символа)" className="admin-input w-full" />
          <div className="flex gap-1.5">
            <input value={tag} onChange={e => setTag(e.target.value)} maxLength={6} placeholder="Тег (опц.)" className="admin-input w-28" />
            <button onClick={create} disabled={busy} className="btn btn-gold flex-1 py-2 text-[11px]">СОЗДАТЬ ГИЛЬДИЮ</button>
          </div>
        </div>
        <div className="text-[9px] text-dim/60 mt-1.5">Название модерируется: без мата и ссылок · до 24 символов</div>
        {error && <div className="text-[11px] text-ember mt-2">{error}</div>}
      </div>

      <div className="panel p-3">
        <SectionTitle icon="search">НАЙТИ ГИЛЬДИЮ</SectionTitle>
        <div className="flex gap-1.5 mb-2">
          <input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) doSearch(); }} maxLength={30} placeholder="Название…" className="admin-input flex-1" />
          <button onClick={doSearch} disabled={busy} className="btn btn-dark px-3 py-1.5 text-[11px]">Поиск</button>
        </div>
        <div className="flex flex-col gap-1.5">
          {results.length === 0 && (
            <div className="text-[10px] text-dim text-center py-2">
              {busy ? "Ищем…" : searched ? "Ничего не нашлось. Создай свою!" : "Введи название, чтобы найти гильдию."}
            </div>
          )}
          {results.map(r => (
            <div key={r.id} className="flex items-center gap-2 bg-abyss/40 border border-line/50 rounded-lg px-2.5 py-2">
              <div className="flex-1 min-w-0">
                <div className="text-[12px] text-fog font-semibold truncate">{r.name}{r.tag ? ` · ${r.tag}` : ""}</div>
                <div className="text-[9px] text-dim">уровень {r.level} · {r.members} участников</div>
              </div>
              <button onClick={() => join(r.id)} className="btn btn-dark px-3 py-1.5 text-[10px]">Вступить</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GuildSeg() {
  const vk = useVk();
  const apiRef = useRef(vk);
  apiRef.current = vk;
  const [guild, setGuild] = useState<GuildInfo | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey(x => x + 1);

  useEffect(() => {
    let alive = true;
    apiRef.current.guildMine().then(res => {
      if (!alive) return;
      // ok=false — запрос не прошёл. Это не «нет гильдии»: форма создания
      // показывалась при любой сетевой заминке, и игрок мог завести дубль.
      setFailed(!res.ok);
      setGuild(res.ok ? res.guild : null);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  if (failed) {
    return (
      <div className="flex flex-col gap-2.5 anim-rise">
        <div className="panel p-6 text-center flex flex-col gap-2">
          <div className="text-[11px] text-dim">Гильдию не удалось загрузить — нет соединения.</div>
          <button onClick={reload} className="btn btn-dark w-full py-2 text-[11px]">ПОПРОБОВАТЬ СНОВА</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 anim-rise">
      {guild === undefined ? (
        <div className="panel p-6 text-center text-[11px] text-dim">Загрузка…</div>
      ) : guild ? (
        <GuildView guild={guild} reload={reload} />
      ) : (
        <NoGuild reload={reload} />
      )}
    </div>
  );
}
