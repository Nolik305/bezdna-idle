import { useEffect, useMemo, useRef, useState } from "react";
import { useVk, type TournDuel, type TournFightResult, type TournState } from "../platform/vk";
import { fmt } from "../game/logic";
import type { SimEvent, SimFighter, SimResult } from "../game/duelSim";
import { Bar, Icon, Overlay, SectionTitle } from "./bits";
import { openPlayerCard } from "./playerCardBus";

const POLL_MS = 15000;

const CLASS_ICON: Record<string, string> = { mage: "staff", archer: "bow" };
const CLASS_NAME: Record<string, string> = { mage: "Маг", archer: "Лучник" };

const ERRORS: Record<string, string> = {
  not_in_guild: "Ты не в гильдии — в турнире играет гильдия целиком.",
  not_officer: "Регистрировать гильдию может владелец или офицер.",
  guild_level_low: "Гильдия ещё низкого уровня: нужно минимум 3.",
  tournament_in_progress: "Турнир уже идёт — состав больше не меняется.",
  registration_closed: "Регистрация закрыта, сетка уже построена.",
  roster_small: "В гильдии меньше 5 игроков с сохранённым билдом.",
  need_two_guilds: "Для сетки нужно хотя бы две зарегистрированные гильдии.",
  too_early: "Рано: досрочно закрыть регистрацию можно, только когда половина окна уже прошла.",
  no_registration: "Сейчас нет открытой регистрации.",
  not_your_duel: "Это не твой бой.",
  tournament_not_active: "Бой недоступен: раунд уже закрыт.",
  sim_version_mismatch: "Правила сима обновились — бой проведёт сервер при закрытии раунда.",
  snapshot_missing: "Снимок билда пропал — бой проведёт сервер при закрытии раунда.",
  not_found: "Бой не найден.",
  banned: "Тебя заблокировали в чате — до конца бана турнирные действия недоступны.",
};

const errText = (code?: string) => (code && ERRORS[code]) || "Не получилось — попробуй ещё раз.";

function left(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч ${m}м`;
  return `${m}м ${s % 60}с`;
}

/** Подпись события сима: клиент показывает ровно то, что посчитал сервер. */
function eventText(e: SimEvent, names: [string, string]): string {
  const who = names[e.who] ?? "?";
  switch (e.kind) {
    case "hit": return `${who} бьёт на ${fmt(e.value)}`;
    case "crit": return `${who} — крит ${fmt(e.value)}`;
    case "skill": return `${who} · ${e.label ?? "навык"} — ${fmt(e.value)}`;
    case "dodge": return `${who} уклоняется`;
    case "heal": return `${who} лечит ${fmt(e.value)}`;
    case "freeze": return `${who} · ${e.label ?? "навык"} — заморозка ${e.value}с`;
    case "vuln": return `${who} · ${e.label ?? "навык"} — уязвимость +${Math.round(e.value)}%`;
    case "slow": return `${who} · ${e.label ?? "навык"} — замедление`;
    case "cdr": return `${who} · ${e.label ?? "навык"} — −${e.value}с перезарядки`;
    case "end": return `${who} побеждает`;
    default: return who;
  }
}

function FightOverlay({ duel, res, fighters, onClose }: {
  duel: TournDuel;
  res: SimResult;
  fighters: [SimFighter, SimFighter] | null;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);

  // Полосы берём из готовой дорожки сервера: вампиризм и реген в лог событий не
  // пишутся, поэтому пересчёт HP по событиям показал бы не то, что засчитал сервер.
  const trace = res.trace ?? [];
  const maxHp: [number, number] = [
    fighters?.[0]?.maxHp ?? Math.max(1, trace[0]?.hp[0] ?? res.hp[0]),
    fighters?.[1]?.maxHp ?? Math.max(1, trace[0]?.hp[1] ?? res.hp[1]),
  ];

  const names: [string, string] = [
    fighters?.[0]?.name || (duel.mySide === 0 ? "Ты" : duel.foe.name),
    fighters?.[1]?.name || (duel.mySide === 1 ? "Ты" : duel.foe.name),
  ];

  useEffect(() => {
    const t = setInterval(() => {
      setStep(s => {
        if (s >= res.events.length) { clearInterval(t); return s; }
        return s + 1;
      });
    }, 70);
    return () => clearInterval(t);
  }, [res.events.length]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [step]);

  const done = step >= res.events.length;
  const shown = res.events.slice(0, step);
  const at = shown.length ? shown[shown.length - 1].t : 0;
  const iHp: [number, number] = trace.length
    ? trace.reduce((best, p) => (p.t <= at + 1e-6 ? p : best), trace[0]).hp
    : [maxHp[0], maxHp[1]];
  const iWon = duel.mySide === 0 ? res.winner === 0 : res.winner === 1;

  return (
    <Overlay className="z-50 bg-black/80 flex items-center justify-center p-4" onClick={done ? onClose : undefined}>
      <div className="w-full max-w-sm panel p-3 anim-rise" onClick={e => e.stopPropagation()}>
        <SectionTitle icon="crossed" right={<span className="text-[10px] text-dim">{Math.round(res.secs)}с</span>}>
          БОЙ ТУРНИРА
        </SectionTitle>

        <div className="flex gap-2 mb-2">
          <FightCardSide duel={duel} fighters={fighters} side={0} hp={iHp[0]} max={maxHp[0]} />
          <FightCardSide duel={duel} fighters={fighters} side={1} hp={iHp[1]} max={maxHp[1]} />
        </div>

        <div ref={logRef} className="max-h-40 overflow-y-auto scroll-slim flex flex-col gap-0.5 mb-2 pr-1">
          {shown.map((e, i) => (
            <div key={i} className={`text-[10px] leading-snug ${e.kind === "crit" || e.kind === "skill" ? "text-gold" : e.kind === "end" ? "text-arc" : "text-dim"}`}>
              <span className="text-dim/50 tabular-nums">{e.t.toFixed(1)}с</span> {eventText(e, names)}
            </div>
          ))}
        </div>

        {done ? (
          <div className="flex flex-col gap-2">
            <div className={`text-center text-[13px] font-display tracking-widest ${iWon ? "text-gold" : "text-ember"}`}>
              {iWon ? "ПОБЕДА ГИЛЬДИИ" : "ПОРАЖЕНИЕ"}
            </div>
            {res.timeout && <div className="text-[9px] text-dim text-center">Бой ушёл за лимит времени — победу делит остаток здоровья.</div>}
            <button onClick={onClose} className="btn btn-gold w-full py-2.5 text-[11px]">ЗАКРЫТЬ</button>
          </div>
        ) : (
          <button onClick={() => setStep(res.events.length)} className="btn btn-dark w-full py-2 text-[10px]">ПРОПУСТИТЬ</button>
        )}
      </div>
    </Overlay>
  );
}

function FightCardSide({ duel, fighters, side, hp, max }: {
  duel: TournDuel;
  fighters: [SimFighter, SimFighter] | null;
  side: 0 | 1;
  hp: number;
  max: number;
}) {
  const f = fighters?.[side] ?? (side === duel.mySide ? duel.me : duel.foe.snapshot);
  const me = side === duel.mySide;
  const name = f?.name || (me ? "Ты" : duel.foe.name);
  const cls = f ? CLASS_NAME[f.classId] ?? "Герой" : "Герой";
  return (
    <div className={`flex-1 min-w-0 rounded-lg border p-2 ${me ? "border-gold/40 bg-gold/5" : "border-line/50 bg-black/25"}`}>
      <div className="flex items-center gap-1.5 mb-1">
        <Icon n={f ? CLASS_ICON[f.classId] ?? "sword" : "sword"} className={`w-3.5 h-3.5 shrink-0 ${me ? "text-gold" : "text-ember"}`} />
        <span className="text-[11px] text-fog font-semibold truncate">{name}</span>
      </div>
      <div className="text-[9px] text-dim mb-1.5">{cls}{f?.level ? ` · ур. ${f.level}` : ""}</div>
      <Bar v={hp} max={Math.max(1, max)} color={me ? "#f0b429" : "#e0574a"} h="h-1.5" className="w-full" />
      <div className="text-[9px] text-dim tabular-nums mt-1">{fmt(Math.max(0, Math.round(hp)))} / {fmt(max)}</div>
    </div>
  );
}

export function GuildTournamentView({ myRole, onBack }: { myRole: "owner" | "officer" | "member"; onBack: () => void }) {
  const vk = useVk();
  const apiRef = useRef(vk);
  apiRef.current = vk;
  const [state, setState] = useState<TournState | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [fight, setFight] = useState<{ duel: TournDuel; res: SimResult; fighters: [SimFighter, SimFighter] | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useRef<() => Promise<void>>(async () => {});
  load.current = async () => {
    const next = await apiRef.current.tournamentState();
    if (next === null) { setFailed(true); return; }
    setFailed(false);
    setState(next);
  };

  useEffect(() => {
    let alive = true;
    const tick = async () => { if (alive) await load.current(); };
    tick();
    const poll = setInterval(tick, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(poll); clearInterval(clock); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const t = state?.tournament ?? null;
  const myGuild = t?.myGuildId ? state?.guilds.find(g => g.id === t.myGuildId) ?? null : null;
  const registered = !!myGuild && t?.status !== "registration";
  const canLead = myRole === "owner" || myRole === "officer";
  const deadline = t ? (t.status === "registration" ? t.registrationEndsAt : t.roundEndsAt) : null;

  const register = async () => {
    setBusy(true);
    const res = await apiRef.current.tournamentRegister();
    setBusy(false);
    if (res.ok) { setNotice({ text: "Гильдия заявлена — состав снят и заморожен до конца турнира." }); await load.current(); }
    else setNotice({ text: errText(res.error), bad: true });
  };

  const closeReg = async () => {
    setBusy(true);
    const res = await apiRef.current.tournamentStart();
    setBusy(false);
    if (res.ok) { setNotice({ text: "Регистрация закрыта, сетка построена." }); await load.current(); }
    else setNotice({ text: errText(res.error), bad: true });
  };

  const fightDuel = async (duel: TournDuel) => {
    setBusy(true);
    const res: TournFightResult = await apiRef.current.tournamentFight(duel.id);
    setBusy(false);
    if (!res.ok) { setNotice({ text: errText(res.error), bad: true }); await load.current(); return; }
    if (res.duel?.tech || !res.result) {
      const won = !!res.duel?.won;
      setNotice({ text: won ? "Соперник покинул гильдию — техническая победа." : "Соперник покинул гильдию — техническое поражение.", bad: !won });
      await load.current();
      return;
    }
    setFight({ duel, res: res.result, fighters: res.fighters ?? null });
    await load.current();
  };

  const rounds = useMemo(() => {
    const map = new Map<number, TournState["matches"]>();
    for (const m of state?.matches ?? []) {
      if (!map.has(m.round)) map.set(m.round, []);
      map.get(m.round)!.push(m);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [state]);

  const guildName = (id: number | null) => {
    if (id == null) return "—";
    return state?.guilds.find(g => g.id === id)?.name ?? "—";
  };

  return (
    <div className="flex flex-col gap-2.5 anim-rise">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="btn btn-dark px-2.5 py-1.5 text-[10px] shrink-0">НАЗАД</button>
        <SectionTitle icon="trophy">ТУРНИР ГИЛЬДИЙ</SectionTitle>
      </div>

      {state === undefined ? (
        <div className="panel p-6 text-center text-[11px] text-dim">Загрузка…</div>
      ) : failed ? (
        <div className="panel p-6 text-center flex flex-col gap-2">
          <div className="text-[11px] text-dim">Турнир не загрузился — нет соединения.</div>
          <button onClick={() => load.current()} className="btn btn-dark w-full py-2 text-[11px]">ПОПРОБОВАТЬ СНОВА</button>
        </div>
      ) : !t ? (
        <div className="panel p-6 text-center text-[11px] text-dim">
          Турниров сейчас нет. Как только кто-то из гильдий подаст заявку, откроется регистрация.
        </div>
      ) : (
        <>
          {/* фаза и таймер */}
          <div className="panel p-3">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-display tracking-wide text-gold">
                {t.status === "registration" && "РЕГИСТРАЦИЯ"}
                {t.status === "bracket" && `РАУНД ${t.round}`}
                {t.status === "finished" && "ТУРНИР ЗАВЕРШЁН"}
                {t.status === "cancelled" && "ТУРНИР ОТМЕНЁН"}
              </span>
              {deadline && t.status !== "finished" && t.status !== "cancelled" && (
                <span className="text-[10px] text-dim flex items-center gap-1">
                  <Icon n="clock" className="w-3 h-3" />
                  {left(new Date(deadline).getTime() - now)}
                </span>
              )}
            </div>
            {t.status === "finished" && t.championGuildId && (
              <div className="text-[11px] text-gold mt-1 flex items-center gap-1.5">
                <Icon n="crown" className="w-3.5 h-3.5" />
                Чемпион: {guildName(t.championGuildId)}
              </div>
            )}
            {t.status === "bracket" && (
              <div className="text-[10px] text-dim mt-1">
                Победитель каждой пары проходит дальше. Снимки билдов заморожены на всё время турнира.
              </div>
            )}
          </div>

          {notice && (
            <div className={`text-[10px] text-center ${notice.bad ? "text-ember" : "text-arc"}`}>{notice.text}</div>
          )}

          {/* регистрация */}
          {t.status === "registration" && (
            <div className="panel p-3">
              <SectionTitle icon="users" right={<span className="text-[10px] text-dim">отряд до {t.rosterCap} чел.</span>}>
                ЗАЯВКИ
              </SectionTitle>
              {state!.guilds.length === 0 ? (
                <div className="text-[10px] text-dim">Заявок пока нет.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {state!.guilds.map(g => (
                    <div key={g.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 border ${g.id === t.myGuildId ? "border-gold/40 bg-gold/5" : "border-line/40 bg-black/20"}`}>
                      <Icon n="shield" className={`w-3.5 h-3.5 shrink-0 ${g.id === t.myGuildId ? "text-gold" : "text-dim"}`} />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] text-fog truncate">{g.name}{g.tag ? ` · ${g.tag}` : ""}</div>
                        <div className="text-[9px] text-dim">{g.members} в отряде · сила {fmt(g.power)}</div>
                      </div>
                      {g.id === t.myGuildId && <span className="text-[9px] text-gold">ты</span>}
                    </div>
                  ))}
                </div>
              )}
              {!t.myGuildId ? (
                <div className="text-[10px] text-dim mt-2">В турнире играет гильдия — вступи или создай свою.</div>
              ) : !canLead ? (
                <div className="text-[10px] text-dim mt-2">Заявку подаёт владелец или офицер гильдии.</div>
              ) : (
                <div className="flex flex-col gap-1.5 mt-2">
                  <button onClick={register} disabled={busy} className="btn btn-gold w-full py-2.5 text-[11px]">
                    {registered ? "ПЕРЕЗАЯВИТЬ ГИЛЬДИЮ" : "ЗАРЕГИСТРИРОВАТЬ ГИЛЬДИЮ"}
                  </button>
                  {state!.guilds.length >= 2 && (
                    <button onClick={closeReg} disabled={busy} className="btn btn-dark w-full py-2 text-[10px]">
                      ЗАКРЫТЬ РЕГИСТРАЦИЮ И ПОСТРОИТЬ СЕТКУ
                    </button>
                  )}
                  <div className="text-[9px] text-dim">
                    В отряд идут сильнейшие по силе, но не больше {t.rosterCap}. Повторная заявка снимает состав заново.
                  </div>
                </div>
              )}
            </div>
          )}

          {/* мои бои */}
          {t.status === "bracket" && (
            <div className="panel p-3">
              <SectionTitle icon="crossed">МОИ БОИ</SectionTitle>
              {(state?.myDuels ?? []).length === 0 ? (
                <div className="text-[10px] text-dim">Твоей гильдии пока не выпало пар.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {(state?.myDuels ?? []).map(d => {
                    const mine = d.won;
                    return (
                      <div key={d.id} className="flex items-center gap-2 rounded-lg px-2.5 py-2 border border-line/40 bg-black/20">
                        <Icon n="sword" className="w-3.5 h-3.5 text-dim shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-[11px] text-fog truncate">
                            {d.foe.vk ? (
                              <button onClick={() => openPlayerCard(Number(d.foe.vk), d.foe.name)} title="Карточка игрока"
                                className="hover:text-gold">{d.foe.name}</button>
                            ) : d.foe.name}
                            <span className="text-dim"> · раунд {d.round}</span>
                          </div>
                          <div className="text-[9px] text-dim">
                            {d.tech ? "технический бой" : `сила соперника ${fmt(d.foe.power)}`}
                            {d.resolved && (mine ? " · выигран" : " · проигран")}
                          </div>
                        </div>
                        {d.resolved ? (
                          <Icon n={mine ? "check" : "x"} className={`w-4 h-4 shrink-0 ${mine ? "text-gold" : "text-ember"}`} />
                        ) : (
                          <button onClick={() => fightDuel(d)} disabled={busy} className="btn btn-gold px-3 py-1.5 text-[10px] shrink-0">БОЙ</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* сетка */}
          {rounds.length > 0 && (
            <div className="panel p-3">
              <SectionTitle icon="route">СЕТКА</SectionTitle>
              <div className="flex flex-col gap-2">
                {rounds.map(([round, list]) => (
                  <div key={round}>
                    <div className="text-[9px] text-dim uppercase mb-1">Раунд {round}</div>
                    <div className="flex flex-col gap-1">
                      {list.map(m => (
                        <div key={m.id} className="flex items-center gap-1.5 text-[10px]">
                          <span className={`flex-1 min-w-0 truncate text-right ${m.winnerGuild === m.guildA ? "text-gold" : "text-dim"}`}>{guildName(m.guildA)}</span>
                          <span className="tabular-nums text-fog px-1.5 rounded bg-black/40">
                            {m.bye ? "—" : `${m.scoreA}:${m.scoreB}`}
                          </span>
                          <span className={`flex-1 min-w-0 truncate ${m.winnerGuild === m.guildB ? "text-gold" : "text-dim"}`}>{guildName(m.guildB)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {fight && <FightOverlay duel={fight.duel} res={fight.res} fighters={fight.fighters} onClose={() => setFight(null)} />}
    </div>
  );
}