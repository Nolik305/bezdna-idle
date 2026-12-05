import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Fx } from "../game/types";
import { AnimCtx, type AnimCtxValue, type SideAnim } from "./SpriteAnim";
import { boltSheet, heroSheet, mobSheet, animDef, animDuration, type AnimName } from "../game/spriteAnims";
import type { ClassId } from "../game/types";

/**
 * Общая сцена боя: герой слева, противник справа, всплывающие числа, тряска и
 * выпады. Одна на ферму, забег, дуэль, пати и гильд-босса — когда появятся
 * спрайты и полноценная анимация, менять надо этот файл, а не пять экранов.
 * Спрайты появились: здесь же живёт и машина анимаций (удар, ответный удар,
 * крит, уровень, смерть), потому что источник истины для них — список fx.
 */

/** Стили всплывающих чисел — одинаковые везде, иначе «фишка» выглядит по-разному на каждом экране. */
export const fxStyle: Record<string, string> = {
  dmg: "text-fog text-base font-bold",
  crit: "text-gold2 font-display text-2xl",
  hurt: "text-blood text-sm font-bold",
  heal: "text-arc font-display text-xl",
  gold: "text-gold text-sm font-bold",
  xp: "text-arc text-xs font-bold",
  combo: "text-r3 font-display text-3xl font-bold drop-shadow-lg",
};

export interface StageSide {
  node: ReactNode;
  /** Размер слота; по умолчанию w-24 h-32. */
  className?: string;
  /** Ударов в секунду: с ней сторона «выпадает» в атаку в реальном ритме. Без — просто дышит. */
  as?: number;
  /** Текущее здоровье: падение трясёт сторону там, где ударов в виде чисел нет (пати). */
  hp?: number;
  /** Минимум урона, который считается ударом: у пати урон капает каждый тик, без порога тряска не затихает. */
  hpStep?: number;
  /** Класс героя: нужен, чтобы понять, летит снаряд или бьют с руки. */
  classId?: ClassId;
  /** Уровень героя: по его скачку играется levelup. */
  level?: number;
  /** Ключ моба и флаг босса: по ним решаем, есть ли у стороны лента кадров. */
  mobKey?: string;
  boss?: boolean;
}

/**
 * Есть ли у стороны спрайтовая лента. Покадровое движение уже несёт в себе и
 * дыхание, и замах, поэтому CSS-покачивание и бесконечный выпад поверх неё
 * дают двойную анимацию: герой «дышит» и едет вперёд с частотой DPS, даже
 * когда кадры играют стойку.
 */
const hasSheet = (s: StageSide) =>
  s.classId ? !!heroSheet(s.classId) : !!s.mobKey && !!mobSheet(s.mobKey, !!s.boss);

function punch(el: HTMLElement | null, ...cls: string[]) {
  if (!el) return;
  el.classList.remove("anim-shake", "anim-lunge-left", "anim-lunge-right", "hero-hurt");
  void el.offsetWidth; // перезапуск той же анимации без remount
  el.classList.add(...cls);
}

const LOOP: Record<"hero" | "foe", AnimName> = { hero: "idle", foe: "walk" };

/** Время полёта снаряда: должно совпадать с boltFly в SpriteAnim.css. */
const FLIGHT = 0.18;
const FLIGHT_MS = FLIGHT * 1000;

interface AnimState { hero: SideAnim; foe: SideAnim }
const IDLE_STATE: AnimState = { hero: { name: "idle", seq: 0 }, foe: { name: "walk", seq: 0 } };

export function BattleStage({
  tint,
  height = "h-52",
  hero,
  foe,
  fx,
  vs,
  children,
}: {
  /** Цвет подсветки и тени под ногами (hex, как ZONES[].tint). */
  tint: string;
  height?: string;
  hero: StageSide;
  foe: StageSide;
  /** Числа урона из состояния: [0] — самый свежий удар. */
  fx?: Fx[];
  /** Плашка «VS» между сторонами. */
  vs?: string;
  /** Что угодно поверх арены (индикатор яда, таймеры). */
  children?: ReactNode;
}) {
  const heroRef = useRef<HTMLDivElement>(null);
  const foeRef = useRef<HTMLDivElement>(null);
  const lastFx = useRef(0);
  const prevHp = useRef<{ hero?: number; foe?: number }>({});
  const dmg = useRef({ hero: 0, foe: 0 });
  const [anim, setAnim] = useState<AnimState>(IDLE_STATE);
  const [bolts, setBolts] = useState<number[]>([]);
  const boltSeq = useRef(0);
  const levelRef = useRef(hero.level ?? 0);
  const deadRef = useRef(false);
  const heroDeadRef = useRef(false);
  const inFlight = useRef(0);
  const pendingDeath = useRef(false);
  const flightTimers = useRef(new Set<number>());
  const heroSet = hero.classId ? heroSheet(hero.classId) : null;
  const bolt = hero.classId ? boltSheet(hero.classId) : null;
  // Дальнобойный — тот, у кого есть снаряд: урон наступает, когда снаряд долетел,
  // а сам снаряд выходит из рук на последнем кадре ленты удара, а не на первом.
  const ranged = !!bolt;
  const shotAnim = (kind: string): AnimName =>
    kind === "crit" ? "crit" : heroSet?.anims.cast ? "cast" : "attack";
  /** Роспуск: старт последнего кадра ленты = столько ждёт снаряд после замаха. */
  const leadMs = (name: AnimName) => {
    const d = heroSet ? animDef(heroSet, name) : null;
    return d && d.frames > 1 ? Math.round(((d.frames - 1) / d.fps) * 1000) : 0;
  };

  const play = (side: "hero" | "foe", name: AnimName) =>
    setAnim(a => ({ ...a, [side]: { name, seq: a[side].seq + 1 } }));

  // Лента сама сообщает, что отыграла: по этому возврат в стойку, без таймеров,
  // которые плелись бы за fps из конфига. Мёртвая сторона — исключение: стойка
  // вернулась бы раньше, чем редьюсер сменит волну или поднимет героя.
  const done = (side: "hero" | "foe") =>
    setAnim(a => (a[side].name === LOOP[side] || (side === "foe" ? deadRef.current : heroDeadRef.current))
      ? a : { ...a, [side]: { ...a[side], name: LOOP[side] } });

  // Реакция цели наступает на «конец замаха + полёт» позже тика редьюсера: моб
  // должен дёргаться, когда снаряд долетел, а не когда урон посчитали. Убийство
  // определяется в момент долёта, а не выстрела. withAnim=false — тряска от
  // капающего урона (пати), где своего fx-удара на этот тик нет.
  const foeHit = (withAnim: boolean) => {
    punch(foeRef.current, "anim-shake");
    // pendingDeath важнее свежей цифры hp: моб умер от этого выстрела, даже если
    // редьюсер уже успел подставить следующего.
    if (pendingDeath.current || (prevHp.current.foe ?? 1) <= 0) {
      pendingDeath.current = false;
      deadRef.current = true;
      setAnim(a => ({ ...a, foe: { name: "death", seq: a.foe.seq + 1 } }));
    } else if (withAnim) play("foe", "hit");
  };

  /** Всё, что происходит «по долёту», считается одним счётчиком: пока он не нуль,
      смерть моба не доигрывается — моб не должен упасть раньше выстрела. */
  const schedule = (fn: () => void, delay: number) => {
    if (delay <= 0) { fn(); return; }
    inFlight.current++;
    const t = window.setTimeout(() => {
      flightTimers.current.delete(t);
      inFlight.current = Math.max(0, inFlight.current - 1);
      fn();
    }, delay);
    flightTimers.current.add(t);
  };

  const clearFlight = () => {
    for (const t of flightTimers.current) window.clearTimeout(t);
    flightTimers.current.clear();
    inFlight.current = 0;
    pendingDeath.current = false;
  };
  // Недолетевшие снаряды умирают вместе со сценой: иначе новый экран получит
  // тряску моба, которого ещё не видел.
  useEffect(() => clearFlight, []);

  // Трясётся тот, по кому попали, и подаётся вперёд тот, кто бил. В редьюсере
  // «hurt» — урон по герою, «dmg»/«crit» — урон героя по твари.
  useEffect(() => {
    const f = fx?.[0];
    if (!f) { clearFlight(); return; }
    if (f.id === lastFx.current) return;
    lastFx.current = f.id;
    if (f.kind === "hurt") {
      punch(heroRef.current, "anim-shake", "hero-hurt");
      punch(foeRef.current, "anim-lunge-left");
      play("hero", "hit");
      play("foe", "attack");
    } else if (f.kind === "dmg" || f.kind === "crit") {
      punch(heroRef.current, "anim-lunge-right");
      const name = shotAnim(f.kind);
      play("hero", name);
      const lead = ranged ? leadMs(name) : 0;
      // Моб реагирует на долёт, а не на тик редьюсера: иначе он дёргается и цифры
      // всплывают раньше, чем в них что-то попало.
      schedule(() => foeHit(true), lead + FLIGHT_MS);
      // Снаряд летит не из начала замаха, а из его конца: иначе он пересекает арену,
      // пока героиня ещё раскручивается, и порядок читается как «выстрел — потом удар».
      if (bolt) {
        const id = ++boltSeq.current;
        schedule(() => {
          setBolts(b => [...b, id]);
          window.setTimeout(() => setBolts(b => b.filter(x => x !== id)), FLIGHT_MS + 40);
        }, lead);
      }
    }
    // hero.classId — константа экрана, следим за fx
  }, [fx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Снаряд приходит фоном, а не объектом img: картинка не начнёт грузиться,
  // пока не появится первый выстрел, — прогреваем её сразу за конфигурацией.
  useEffect(() => {
    if (!bolt) return;
    const im = new Image();
    im.src = bolt.url;
  }, [bolt]);

  // Скачок уровня: hero.level приходит только там, где он есть (ферма, забег).
  useEffect(() => {
    const lvl = hero.level ?? 0;
    if (lvl > levelRef.current && levelRef.current > 0) play("hero", "levelup");
    levelRef.current = lvl;
  }, [hero.level]); // eslint-disable-line react-hooks/exhaustive-deps

  // Смерть твари: hp до нуля — и лента death остаётся последней, иначе моб
  // воскресает в стойке за ту секунду, пока редьюсер меняет волну.
  useEffect(() => {
    const had = prevHp.current;
    if (foe.hp !== undefined && had.foe !== undefined) {
      dmg.current.foe += Math.max(0, had.foe - foe.hp);
      if (dmg.current.foe >= (foe.hpStep ?? 1)) { dmg.current.foe = 0; schedule(() => foeHit(false), ranged ? FLIGHT_MS : 0); }
      if (foe.hp <= 0 && had.foe > 0) {
        // Снаряд ещё в воздухе: смерть доиграет колбэк долёта, иначе моб падает
        // раньше, чем в него попало.
        if (inFlight.current > 0) pendingDeath.current = true;
        else {
          deadRef.current = true;
          setAnim(a => ({ ...a, foe: { name: "death", seq: a.foe.seq + 1 } }));
        }
      } else if (foe.hp > 0) {
        // Живой моб снимает и ожидание смерти, и ленту: волна сменилась.
        pendingDeath.current = false;
        if (deadRef.current) {
          deadRef.current = false;
          setAnim(a => ({ ...a, foe: { name: "walk", seq: a.foe.seq + 1 } }));
        }
      }
    } else dmg.current.foe = 0;
    if (hero.hp !== undefined && had.hero !== undefined) {
      dmg.current.hero += Math.max(0, had.hero - hero.hp);
      if (dmg.current.hero >= (hero.hpStep ?? 1)) { dmg.current.hero = 0; punch(heroRef.current, "anim-shake", "hero-hurt"); }
      // Смерть героя симметрична твари: там, где hp доходит до нуля (забег,
      // гильд-босс), играет лента death и остаётся, пока hp не вернётся.
      if (hero.hp <= 0 && had.hero > 0) { heroDeadRef.current = true; play("hero", "death"); }
      else if (hero.hp > 0 && heroDeadRef.current) { heroDeadRef.current = false; play("hero", "idle"); }
    } else dmg.current.hero = 0;
    prevHp.current = { hero: hero.hp, foe: foe.hp };
    // hero/foe — новые объекты каждый рендер, следим именно за числами здоровья
  }, [hero.hp, foe.hp]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx: AnimCtxValue = { hero: anim.hero, foe: anim.foe, done };

  const side = (s: StageSide, ref: { current: HTMLDivElement | null }, lunge: "lungeR" | "lungeL", isHero: boolean) => {
    // Одиночная тряска по попаданию остаётся: она короткая и совпадает с ударом.
    // Убираем только бесконечные петли — они накладываются на кадры ленты.
    const loops = !hasSheet(s);
    return (
      <div
        ref={ref}
        className={`relative z-10 shrink-0 ${s.className ?? "w-24 h-32"} ${loops && !s.as ? "anim-battle-idle" : ""} ${loops && isHero ? "hero-idle" : ""}`}
      >
        {loops && s.as
          ? <div style={{ animation: `${lunge} ${Math.max(0.3, 1 / s.as)}s ease-in-out infinite` }}>{s.node}</div>
          : s.node}
        {/* Уровень героя прямо на арене: в бою игрок смотрит на спрайт, а не в шапку,
            и без цифры под ногами «сколько мне ещё до потолка» приходится искать. */}
        {isHero && !!s.level && (
          <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-white/10 bg-black/65 px-1.5 py-0.5 text-[9px] font-display leading-none text-fog tabular-nums">
            {s.level} ур.
          </span>
        )}
      </div>
    );
  };

  return (
    <AnimCtx.Provider value={ctx}>
      <div className={`relative ${height} flex items-end justify-center gap-2 px-5`}>
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: `radial-gradient(420px 240px at 50% 30%, ${tint}1f, transparent 70%)` }} />
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-56 h-6 rounded-full pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${tint}55, transparent 75%)`, filter: "blur(2px)" }} />
        {side(hero, heroRef, "lungeR", true)}
        {vs && <span className={`relative z-10 font-display text-xl select-none ${vs}`}>VS</span>}
        {side(foe, foeRef, "lungeL", false)}
        {!!bolts.length && bolt && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {bolts.map(id => (
              <div
                key={id}
                className="sprite-bolt"
                style={{
                  backgroundImage: `url(${bolt.url})`,
                  backgroundSize: `${bolt.frames * 100}% 100%`,
                  aspectRatio: `${bolt.cell.w} / ${bolt.cell.h}`,
                  filter: `drop-shadow(0 0 6px ${bolt.glow})`,
                  // Два кадра — вспышка и стрела: половина полёта на каждый.
                  animation: bolt.frames > 1
                    ? `boltFly ${FLIGHT}s ease-in forwards, boltFrames ${FLIGHT}s steps(1, end) forwards`
                    : undefined,
                }}
              />
            ))}
          </div>
        )}
        {!!fx?.length && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {fx.map(f => (
              <span key={f.id} className={`fx-float absolute text-outline ${fxStyle[f.kind] ?? fxStyle.dmg}`}
                style={{
                  left: f.x + "%", top: f.y + "%",
                  // Цифра урона по твари появляется в тот же миг, что и реакция цели:
                  // конец замаха + полёт.
                  animationDelay: ranged && (f.kind === "dmg" || f.kind === "crit")
                    ? `${leadMs(shotAnim(f.kind)) + FLIGHT_MS}ms`
                    : undefined,
                }}>
                {f.text}
              </span>
            ))}
          </div>
        )}
        {children}
      </div>
    </AnimCtx.Provider>
  );
}
