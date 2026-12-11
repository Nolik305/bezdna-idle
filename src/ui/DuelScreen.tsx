import { useEffect, useState } from "react";
import { useGame } from "../game/useGame";
import { skillsFor, SKILL_TAP_LOCK } from "../game/data";
import { fmt, getStats, orbRarity } from "../game/logic";
import { DUEL_DAILY_LIMIT, nextRank, rankOf } from "../game/rating";
import { Icon, Bar, SectionTitle, AutoAttackTile } from "./bits";
import { HeroArt } from "./art";
import { BattleStage } from "./BattleStage";
import { useVk, type ArenaSummary, type VkLeaderboardItem } from "../platform/vk";
import { openPlayerCard } from "./playerCardBus";

function Leaderboard({ leaderboard, myMmr }: { leaderboard: VkLeaderboardItem[]; myMmr: number }) {
  const { user } = useVk();
  if (leaderboard.length === 0) return null;
  return (
    <div className="panel p-3">
      <SectionTitle icon="trophy">ТОП-100 ПО MMR</SectionTitle>
      <div className="flex flex-col gap-1 max-h-56 overflow-y-auto scroll-slim">
        {leaderboard.slice(0, 100).map((p, i) => {
          const isMe = Number(p.vk_user_id) === Number(user?.id);
          return (
            <div key={p.vk_user_id} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${isMe ? "bg-gold/12 border border-gold/40" : "bg-panel2/40"}`}>
              <span className={`w-5 text-center font-display text-[10px] ${i < 3 ? "text-gold" : "text-dim"}`}>{i + 1}</span>
              {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" /> : <span className="h-5 w-5 rounded-full bg-panel grid place-items-center text-[8px] text-dim">?</span>}
              <button onClick={() => openPlayerCard(Number(p.vk_user_id), (p.name ?? `${p.first_name ?? ""} ${p.last_name ?? ""}`).trim())}
                title="Карточка игрока"
                className="min-w-0 flex-1 truncate text-left text-[10px] text-fog hover:text-gold">
                <span className="inline-block h-1.5 w-1.5 rounded-full mr-1 align-middle" style={{ background: p.rank_color ?? "#8b98a9" }} />
                {(p.name ?? `${p.first_name ?? ""} ${p.last_name ?? ""}`).trim() || "Герой"}{isMe ? " (ты)" : ""}
              </button>
              {p.delta_day ? (
                <span className={`font-display text-[9px] ${p.delta_day > 0 ? "text-good" : "text-blood"}`}>
                  {p.delta_day > 0 ? `+${p.delta_day}` : p.delta_day}
                </span>
              ) : null}
              <span className="font-display text-[10px] text-mana">{p.mmr}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DuelScreen() {
  const { s, d } = useGame();
  const { drawDuel, duelSeasonCheck, duelRankReward, arenaSummary, leaderboard } = useVk();
  const D = s.duel;
  const stats = getStats(s);
  const rank = rankOf(D.mmr);
  const nxt = nextRank(D.mmr);
  const skills = skillsFor(s.hero.classId, s.path, s.hero.level);
  const [seasonNotice, setSeasonNotice] = useState<string | null>(null);
  const [rankRewardMsg, setRankRewardMsg] = useState<string | null>(null);
  const [drawNote, setDrawNote] = useState<string | null>(null);
  const [form, setForm] = useState<ArenaSummary | null>(null);

  // Форма: последние двенадцать боёв с сервера. Локальная история не переживает клининг.
  useEffect(() => {
    let alive = true;
    arenaSummary().then(r => { if (alive) setForm(r); });
    return () => { alive = false; };
  }, [arenaSummary, D.duelsToday]);

  // Вход на арену: сервер сам решает, пора ли менять сезон и сползать рейтингу.
  useEffect(() => {
    let alive = true;
    duelSeasonCheck().then(r => {
      if (!alive || !r) return;
      // Только цифры арены: r.best — это лучший рейтинг, а не серия, поэтому его
      // сюда не тащим.
      d({ type: "DUEL_STATS", mmr: r.mmr, placementLeft: r.placementLeft });
      if (r.seasonChanged) {
        const p = r.reward;
        setSeasonNotice(p
          ? `Новый сезон! Лучший ранг «${r.rank}» — ${p.gold} золота${p.gems ? ` и ${p.gems} кристаллов` : ""} в сундуке. Рейтинг стартует с ${r.mmr}.`
          : `Новый сезон! Рейтинг стартует с ${r.mmr}, снова ${r.placementLeft} калибровочных боя.`);
      } else if (r.decayed) {
        setSeasonNotice(`Рейтинг сполз на ${r.decayed} за простой — сыграй пару боёв.`);
      }
    });
    return () => { alive = false; };
  }, [duelSeasonCheck, d, D.placementLeft]);

  const claimRankReward = async () => {
    const res = await duelRankReward();
    if (res?.ok && res.gold != null) {
      d({ type: "DUEL_RANK_CLAIM", gold: res.gold, gems: res.gems ?? 0 });
      setRankRewardMsg(`Дневная награда ранга «${res.rank}»: +${res.gold} золота, +${res.gems} кристаллов!`);
    } else {
      setRankRewardMsg(res?.error === "already_claimed" ? "Награда за ранг уже забрана сегодня." : "Не удалось забрать награду.");
    }
  };

  const sparringNote = (reason?: string) => {
    if (reason === "duel_daily_limit") return `Дневной лимит боёв (${DUEL_DAILY_LIMIT}) исчерпан — тренируйся на ботах.`;
    if (reason === "duel_too_fast") return "Между боями нужна пауза — бой идёт около 17 секунд.";
    if (reason === "no_pool") return "Живых соперников рядом нет. Это спарринг: рейтинг не двигается.";
    if (reason === "no_snapshot") return "Твой профиль не загружен на сервер — сначала сохранись в облако.";
    if (reason === "rematch_limit") return "С этим героем ты уже бился сегодня — нужен другой соперник.";
    if (reason === "opponent_not_found" || reason === "foe_snapshot") return "Соперник ушёл с арены. Это спарринг: рейтинг не двигается.";
    return null;
  };

  // Запрос боя: сервер подбирает пару и возвращает уже готовую развязку.
  const startSearch = () => {
    if (D.tokens < 1 || D.state === "search") return;
    d({ type: "DUEL_SEARCH" });
    setDrawNote(null);
    void drawDuel().then(res => {
      if (res?.duel) { d({ type: "DUEL_RESOLVED", duel: res.duel }); return; }
      d({ type: "DUEL_FOUND", opponent: null });
      setDrawNote(sparringNote(res?.reason ?? (res ? "no_pool" : "offline")) ?? (res ? null : "Сервер не ответил — бой против бота, рейтинг не двигается."));
    });
  };

  /* ---------- подтверждение соперника (инфо до боя) ---------- */
  if (D.state === "confirm" && D.foe) {
    const foe = D.foe;
    const powerDelta = ((foe.power - stats.dps) / Math.max(1, stats.dps)) * 100;
    return (
      <div className="flex flex-col gap-3">
        <div className="panel p-4 relative overflow-hidden text-center">
          <div className="absolute -top-14 inset-x-0 h-24 blur-2xl pointer-events-none" style={{ background: "#e5484d22" }} />
          <div className="relative">
            <div className="font-display text-[11px] text-blood tracking-widest mb-2 flex items-center justify-center gap-1.5"><Icon n="crossed" className="w-4 h-4" />СОПЕРНИК НАЙДЕН</div>
            <div className="flex items-center justify-center gap-4 mb-3">
              <div className="w-24 h-28"><HeroArt classId={s.hero.classId} equip={s.equip} /></div>
              <span className="font-display text-blood/40 text-lg">VS</span>
              <div className="w-24 h-28"><HeroArt classId={foe.classId} side="foe" /></div>
            </div>
            <div className="font-display text-lg text-fog text-outline mb-1">{foe.name}</div>
            <div className="text-[11px] text-gold mb-3">
              {D.rated ? "Рейтинговый бой" : "Спарринг"} · MMR {foe.mmr} · {rankOf(foe.mmr).name}
            </div>
            {D.rated && (
              <div className="text-[10px] text-dim mb-3">
                {D.provisional ? `Калибровка: осталось ${D.placementLeft} боя. ` : `Серия ${D.streak > 0 ? `${D.streak} побед` : `${-D.streak} поражений`} · место ${D.place}. `}
                Исход уже посчитан сервером — ниже просто бой.
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
                <div className="font-display text-[15px] text-r1">{fmt(foe.power)}</div>
                <div className="text-[9px] text-dim">сила</div>
              </div>
              <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
                <div className={`font-display text-[15px] ${powerDelta >= 0 ? "text-gold" : "text-blood"}`}>{powerDelta >= 0 ? "+" : ""}{powerDelta.toFixed(0)}%</div>
                <div className="text-[9px] text-dim">к твоей силе</div>
              </div>
              <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
                <div className="font-display text-[15px] text-mana">{foe.maxHp}</div>
                <div className="text-[9px] text-dim">здоровье</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => d({ type: "DUEL_CONFIRM" })} className="btn btn-ember py-3 text-[13px] flex items-center justify-center gap-1.5"><Icon n="crossed" className="w-4 h-4" />НА БОЙ</button>
              <button onClick={() => d({ type: "DUEL_CLOSE" })} className="btn btn-dark py-3 text-[13px]">ОТМЕНА</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- арена боя ---------- */
  if (D.state === "fight" || D.state === "result") {
    const foe = D.foe;
    return (
      <div className="flex flex-col gap-3">
        <div className="panel relative overflow-hidden">
          <div className="relative px-4 pt-3 flex items-center justify-between">
            <span className="font-display text-[13px] tracking-wide text-blood flex items-center gap-1.5"><Icon n="crossed" className="w-4 h-4" />ДУЭЛЬ</span>
            <span className="text-[10px] text-dim">{D.rated ? `${D.provisional ? "Калибровка" : "Рейтинг на кону"} · боёв сегодня ${D.duelsToday}/${DUEL_DAILY_LIMIT}` : "Спарринг"}</span>
          </div>
          <BattleStage
            tint="#e5484d"
            height="h-44"
            vs="text-blood/40"
            hero={{ node: <HeroArt classId={s.hero.classId} equip={s.equip} />, className: "w-26 h-32", as: stats.as, classId: s.hero.classId, rarity: orbRarity(s) }}
            foe={{ node: foe ? <HeroArt classId={foe.classId} side="foe" /> : null, className: "w-26 h-32", as: foe?.as, classId: foe?.classId }}
            fx={D.fx}
            skillFx={D.skillFx}
          >
            {/* Заморозка висит над соперником: это его статус, а не мой. */}
            <div
              className="absolute top-2 right-3 z-20 flex items-center gap-1 min-w-[58px] justify-center text-[10px] font-bold text-arc bg-black/40 px-2 py-0.5 rounded-full border border-arc/40 tabular-nums transition-opacity duration-200"
              style={{ opacity: (D.frozenT || 0) > 0 ? 1 : 0 }}>
              <Icon n="snow" className="w-3 h-3" />ЛЁД {Math.ceil(D.frozenT || 0)}с
            </div>
          </BattleStage>
          <div className="relative px-4 pb-3 space-y-2">
            <div>
              <div className="flex justify-between text-[10px] mb-0.5">
                <span className="text-fog font-semibold">{s.hero.name}</span>
                <span className="text-dim tabular-nums">{fmt(Math.max(0, D.heroHp))}/{fmt(stats.maxHp)}</span>
              </div>
              <Bar v={D.heroHp} max={stats.maxHp} color="#4ade80" h="h-3" shine />
            </div>
            {foe && (
              <div>
                <div className="flex justify-between text-[10px] mb-0.5">
                  <span className="text-fog font-semibold">{foe.name} <span className="text-dim font-normal">· MMR {foe.mmr}</span></span>
                  <span className="text-dim tabular-nums">{fmt(Math.max(0, foe.hp))}/{fmt(foe.maxHp)}</span>
                </div>
                <Bar v={foe.hp} max={foe.maxHp} color="#e5484d" h="h-3" shine />
              </div>
            )}
          </div>
        </div>

        {/* лог */}
        <div key={D.log[0] ?? ""} className="anim-rise text-[11px] text-dim/90 px-1 h-4 truncate">{D.log[0] ?? "Бой начался..."}</div>

        {/* рейтинговый бой уже решён сервером: тут только проигрывание и «пропустить» */}
        {D.rated ? (
          <div className="panel p-3 flex items-center gap-3">
            <div className="flex-1">
              <div className="flex justify-between text-[10px] text-dim mb-1">
                <span>БОЙ ИДЁТ</span>
                <span className="tabular-nums">{Math.min(D.replayT, D.replay?.secs ?? 0).toFixed(1)} / {D.replay?.secs ?? 0}с</span>
              </div>
              <Bar v={Math.min(D.replayT, D.replay?.secs ?? 1)} max={Math.max(0.1, D.replay?.secs ?? 1)} color="#e5484d" h="h-2" />
            </div>
            {D.state === "fight" && (
              <button onClick={() => d({ type: "DUEL_SKIP" })} className="btn btn-dark px-3 py-2 text-[11px]">ПРОПУСТИТЬ</button>
            )}
          </div>
        ) : (
          <>
            {/* скилы игрока: авто-каст плюс ручной удар по готовности */}
            <div className="grid grid-cols-4 gap-2">
              <AutoAttackTile icon={s.hero.classId === "archer" ? "bow" : "staff"} heroT={D.heroT} as={stats.as} gcd={D.gcdT || 0}
                title={`Автоатака: ${fmt(stats.dmg)} урона за удар · ${stats.crit.toFixed(0)}% крит · ${stats.as.toFixed(2)} атак/с`}
                h="h-[60px]" iconStyle={{ color: "#ff4d6d" }} />
              {skills.map(sk => {
                const cd = D.cds[sk.id] || 0;
                const locked = s.hero.level < sk.unlockLevel;
                // Замок после тапа (SKILL_TAP_LOCK): кнопка ждёт, авто-каст тоже.
                const lockT = Math.max(D.gcdT || 0, D.tapLockT || 0);
                const gcdLock = lockT > 0;
                const ready = !locked && cd <= 0 && !gcdLock && D.state === "fight" && !!D.foe;
                return (
                  <button key={sk.id} onClick={() => d({ type: "DUEL_CAST", id: sk.id })} disabled={!ready}
                    className="relative btn btn-dark py-2.5 px-1 h-[60px] flex flex-col items-center justify-center gap-0.5 overflow-hidden select-none text-center"
                    title={locked ? `${sk.name} — с ${sk.unlockLevel} уровня` : `${sk.name} — бьёт сам, нажмите для немедленного удара`}>
                    <Icon n={sk.icon} className="w-5 h-5" style={{ color: locked ? "#8b98a9" : "#ff4d6d" }} />
                    <span className="text-[8px] text-fog font-body font-semibold leading-tight px-0.5">{sk.name}</span>
                    {!locked && cd > 0 && (
                      <span className="absolute inset-x-0 bottom-0 bg-abyss/85 border-t border-line flex items-end justify-center pointer-events-none"
                        style={{ height: (cd / sk.cd) * 100 + "%" }}>
                        <span className="text-[10px] font-display text-fog pb-0.5">{cd.toFixed(1)}</span>
                      </span>
                    )}
                    {locked && <span className="absolute inset-0 bg-abyss/80 grid place-items-center text-dim"><Icon n="lock" className="w-4 h-4" /></span>}
                    {ready && <span className="absolute inset-0 ring-1 ring-inset ring-gold/40 pointer-events-none" />}
                    {gcdLock && !locked && cd <= 0 && (
                      <span className="absolute inset-0 bg-mana/10 ring-1 ring-inset ring-mana/40 flex items-start justify-center pointer-events-none">
                        <span className="text-[10px] font-display text-mana pt-0.5">{lockT.toFixed(1)}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-dim/70 text-center -mt-1">Скилы бьют сами — готовый можно выжать вручную.</p>
          </>
        )}

        {/* итог */}
        {D.state === "result" && (
          <div className="panel anim-pop p-4 text-center relative overflow-hidden"
            style={{ borderColor: (D.result === "win" ? "#f0b429" : "#e5484d") + "66" }}>
            <div className="absolute -top-10 inset-x-0 h-24 blur-2xl pointer-events-none"
              style={{ background: (D.result === "win" ? "#f0b429" : "#e5484d") + "22" }} />
            <div className="relative">
              <h2 className="font-display text-2xl text-outline mb-1" style={{ color: D.result === "win" ? "#f0b429" : "#e5484d" }}>
                {D.result === "win" ? "ПОБЕДА!" : "ПОРАЖЕНИЕ"}
              </h2>
              <div className="flex justify-center gap-4 mb-2">
                {D.rated && (
                  <div>
                    <div className="font-display text-lg" style={{ color: D.delta >= 0 ? "#4ade80" : "#e5484d" }}>{D.delta >= 0 ? "+" : ""}{D.delta}</div>
                    <div className="text-[9px] text-dim">MMR</div>
                  </div>
                )}
                <div>
                  <div className="font-display text-lg text-gold flex items-center gap-1"><Icon n="coin" className="w-4 h-4" filled />{fmt(D.reward)}</div>
                  <div className="text-[9px] text-dim">золото</div>
                </div>
                {D.rated && (
                  <div>
                    <div className="font-display text-lg text-fog">{D.mmr}</div>
                    <div className="text-[9px] text-dim">новый MMR</div>
                  </div>
                )}
              </div>
              <div className="text-[10px] text-dim mb-3">
                {D.rated
                  ? `${D.provisional ? `Калибровка: осталось ${D.placementLeft} боя` : `Место ${D.place} · серия ${D.streak > 0 ? `${D.streak} побед` : `${-D.streak} поражений`}`} · ранг «{rankOf(D.mmr).name}»`
                  : "Спарринг: исход ни на что не влияет, только практика."}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={startSearch} disabled={D.tokens < 1}
                  className="btn btn-gold py-3 text-[13px] flex items-center justify-center gap-1.5">
                  <Icon n="crossed" className="w-4 h-4" />ЕЩЁ РАЗ (1)
                </button>
                <button onClick={() => d({ type: "DUEL_CLOSE" })} className="btn btn-dark py-3 text-[13px]">В ЛОББИ</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ---------- лобби ---------- */
  return (
    <div className="flex flex-col gap-3">
      <div className="panel p-4 relative overflow-hidden">
        <div className="absolute -top-14 -right-10 w-40 h-40 rounded-full bg-blood/12 blur-2xl pointer-events-none" />
        <div className="relative">
          <div className="flex items-center gap-2 mb-2">
            <Icon n="crossed" className="w-6 h-6 text-blood" />
            <h2 className="font-display text-xl text-fog text-outline">АРЕНА ДУЭЛЕЙ</h2>
          </div>
          {form && (
            <div className="text-[10px] text-dim mb-2">
              Сезон {form.season} · до конца {form.daysLeft} {form.daysLeft === 1 ? "день" : form.daysLeft < 5 ? "дня" : "дней"}
            </div>
          )}
          <div className="flex items-end gap-3 mb-3">
            <div>
              <div className="font-display text-3xl text-gold2 text-outline leading-none">{D.mmr}</div>
              <div className="text-[11px] font-display" style={{ color: rank.color }}>{rank.name.toUpperCase()}</div>
            </div>
            <div className="flex-1 pb-1">
              {nxt ? (
                <>
                  <div className="flex justify-between text-[9px] text-dim mb-1"><span>до «{nxt.name}»</span><span>{nxt.at - D.mmr} MMR</span></div>
                  <Bar v={D.mmr} max={nxt.at} color={rank.color} h="h-2" />
                </>
              ) : (
                <div className="text-[10px] text-dim">Вершина лестницы. Дальше — только легенды.</div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 mb-4 text-center">
            <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
              <div className="font-display text-[15px] text-r1">{D.wins}</div><div className="text-[9px] text-dim">побед</div>
            </div>
            <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
              <div className="font-display text-[15px] text-blood">{D.losses}</div><div className="text-[9px] text-dim">поражений</div>
            </div>
            <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
              <div className="font-display text-[15px] text-arc">{D.streak > 0 ? `×${D.streak}` : D.streak < 0 ? `${D.streak}` : "—"}</div>
              <div className="text-[9px] text-dim">серия</div>
            </div>
            <div className="bg-abyss/60 border border-line/60 rounded-xl py-2">
              <div className="font-display text-[15px] text-mana flex items-center justify-center gap-1"><Icon n="ticket" className="w-3.5 h-3.5" />{D.tokens}</div>
              <div className="text-[9px] text-dim">жетоны</div>
            </div>
          </div>
          {D.provisional ? (
            <div className="text-[10px] text-arc mb-3">Калибровка сезона: осталось {D.placementLeft} боя. Шаг рейтинга крупный, место появится после.</div>
          ) : (
            <div className="text-[10px] text-dim mb-3">
              Место в сезоне: {D.place || "—"} · боёв сегодня {D.duelsToday}/{DUEL_DAILY_LIMIT}
            </div>
          )}

          {D.state === "search" ? (
            <div className="border border-blood/40 rounded-xl p-4 text-center bg-blood/8">
              <div className="flex items-center justify-center gap-2 text-blood font-display text-[14px] mb-1">
                <span className="anim-spin-slow inline-flex"><Icon n="refresh" className="w-4 h-4" /></span>
                ПОИСК СОПЕРНИКА...
              </div>
              <p className="text-[10px] text-dim">Подбираем бойца рядом с твоим MMR ({D.mmr})</p>
              <button onClick={() => d({ type: "DUEL_CLOSE" })} className="btn btn-dark mt-3 w-full py-2 text-[12px]">ОТМЕНА</button>
            </div>
          ) : (
            <>
              <button onClick={startSearch} disabled={D.tokens < 1}
                className="btn btn-ember w-full py-3.5 text-[15px] flex items-center justify-center gap-2">
                <Icon n="crossed" className="w-5 h-5" />НАЙТИ ПРОТИВНИКА (1 жетон)
              </button>
              <p className="text-[10px] text-dim/70 mt-2 text-center">
                {drawNote ?? (D.tokens < 1 ? "Жетонов нет. +1 каждый день, ещё дают за ежедневки." : "Бой считает сервер: победа даёт +MMR и золото, поражение — −MMR и немного золота.")}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="panel p-3">
        <SectionTitle icon="gift" right={D.rankClaimed ? <span className="text-[9px] text-dim">сегодня забрано</span> : undefined}>НАГРАДА ЗА РАНГ</SectionTitle>
        <div className="flex items-center gap-3">
          <div className="flex-1 text-[10px] text-dim leading-snug">
            Ежедневно твой ранг <b className="text-gold">{rank.name}</b> приносит куш:
            <span className="text-fog"> +{rank.gold} золота</span>
            {rank.gems > 0 && <span className="text-fog">, +{rank.gems} кристалла</span>}.
          </div>
          <button onClick={claimRankReward} disabled={D.rankClaimed}
            className={`btn px-3 py-2 text-[11px] ${D.rankClaimed ? "btn-dark opacity-60" : "btn-gold"}`}>
            {D.rankClaimed ? "ЗАБРАНО" : "ЗАБРАТЬ"}
          </button>
        </div>
        {rankRewardMsg && <div className="mt-2 text-[10px] text-arc">{rankRewardMsg}</div>}
      </div>

      {seasonNotice && (
        <div className="panel p-3 border-blood/40 bg-blood/8 anim-pop">
          <div className="flex gap-2 text-[11px] text-fog leading-snug">
            <Icon n="flame" className="w-4 h-4 text-blood shrink-0" />
            <span>{seasonNotice}</span>
          </div>
        </div>
      )}

      {form && form.history.length > 0 && (
        <div className="panel p-3">
          <SectionTitle icon="crossed">ФОРМА · {form.season}</SectionTitle>
          <div className="flex flex-wrap gap-1 mb-2">
            {form.history.map((h, i) => (
              <span key={`${h.at}-${i}`} title={`${h.at} · MMR ${h.mmr}`}
                className="w-6 h-6 rounded-md grid place-items-center text-[9px] font-display border"
                style={{
                  borderColor: h.won ? "#4ade8066" : "#e5484d66",
                  background: h.won ? "#4ade8014" : "#e5484d14",
                  color: h.won ? "#4ade80" : "#e5484d",
                }}>
                {h.delta >= 0 ? `+${h.delta}` : h.delta}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-dim">
            <span>Лучший за сезон: <b className="text-gold font-num">{form.best}</b></span>
            <span>Серия рекорд: <b className="text-fog font-num">×{form.bestStreak}</b></span>
            {form.seasonPlace ? <span>Прошлое место: <b className="text-fog font-num">#{form.seasonPlace}</b></span> : null}
            {form.decayDaysIdle >= 3 && (
              <span className="text-blood">Простой {form.decayDaysIdle} дн. — рейтинг вот-вот сползёт.</span>
            )}
          </div>
        </div>
      )}

      <Leaderboard leaderboard={leaderboard} myMmr={D.mmr} />

      <div className="panel p-3">
        <SectionTitle icon="info">КАК ЭТО РАБОТАЕТ</SectionTitle>
        <div className="text-[11px] text-dim leading-relaxed space-y-1.5">
          <p>· <b className="text-fog">Рейтинг считает сервер</b>: исход боя решён в момент подбора, на экране ты смотришь запись поединка. Кнопки скилов живые только в спарринге.</p>
          <p>· Соперник — живой игрок с близким MMR, а против одного и того же героя дают сыграть не больше {form?.rematchLimit ?? 2} раз в сутки.</p>
          <p>· Жетоны: старт 3, <b className="text-fog">+1 в день</b>, дают за ежедневки и еженедельники. Боёв в сутки — не больше {DUEL_DAILY_LIMIT}.</p>
          <p>· <b className="text-gold">Раз в месяц новый сезон</b>: MMR мягко съезжает от лучшего результата, первые 4 боя калибровочные, а место сезона приходит наградой в почту.</p>
          <p>· Пять суток без боёв — и рейтинг начинает сползать, но не ниже 900.</p>
        </div>
      </div>
    </div>
  );
}
