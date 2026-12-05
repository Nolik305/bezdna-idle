import { useEffect, useRef, type ReactNode } from "react";
import type { Fx } from "../game/types";

/**
 * Общая сцена боя: герой слева, противник справа, всплывающие числа, тряска и
 * выпады. Одна на ферму, забег, дуэль, пати и гильд-босса — когда появятся
 * спрайты и полноценная анимация, менять надо этот файл, а не пять экранов.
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
}

function punch(el: HTMLElement | null, ...cls: string[]) {
  if (!el) return;
  el.classList.remove("anim-shake", "anim-lunge-left", "anim-lunge-right", "hero-hurt");
  void el.offsetWidth; // перезапуск той же анимации без remount
  el.classList.add(...cls);
}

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

  // Трясётся тот, по кому попали, и подаётся вперёд тот, кто бил. В редьюсере
  // «hurt» — урон по герою, «dmg»/«crit» — урон героя по твари.
  useEffect(() => {
    const f = fx?.[0];
    if (!f || f.id === lastFx.current) return;
    lastFx.current = f.id;
    if (f.kind === "hurt") {
      punch(heroRef.current, "anim-shake", "hero-hurt");
      punch(foeRef.current, "anim-lunge-left");
    } else if (f.kind === "dmg" || f.kind === "crit") {
      punch(foeRef.current, "anim-shake");
      punch(heroRef.current, "anim-lunge-right");
    }
  }, [fx]);

  // Режимы без чисел (пати): трясём по накопленному урону. Урон там капает каждый
  // тик, поэтому без счётчика «удар засчитан» сторона либо не трясётся вовсе,
  // либо дрожит непрерывно.
  useEffect(() => {
    const had = prevHp.current;
    if (foe.hp !== undefined && had.foe !== undefined) {
      dmg.current.foe += Math.max(0, had.foe - foe.hp);
      if (dmg.current.foe >= (foe.hpStep ?? 1)) { dmg.current.foe = 0; punch(foeRef.current, "anim-shake"); }
    } else dmg.current.foe = 0;
    if (hero.hp !== undefined && had.hero !== undefined) {
      dmg.current.hero += Math.max(0, had.hero - hero.hp);
      if (dmg.current.hero >= (hero.hpStep ?? 1)) { dmg.current.hero = 0; punch(heroRef.current, "anim-shake", "hero-hurt"); }
    } else dmg.current.hero = 0;
    prevHp.current = { hero: hero.hp, foe: foe.hp };
    // hero/foe — новые объекты каждый рендер, следим именно за числами здоровья
  }, [hero.hp, foe.hp]); // eslint-disable-line react-hooks/exhaustive-deps

  const side = (s: StageSide, ref: { current: HTMLDivElement | null }, lunge: "lungeR" | "lungeL", isHero: boolean) => (
    <div
      ref={ref}
      className={`relative z-10 shrink-0 ${s.className ?? "w-24 h-32"} ${s.as ? "" : "anim-battle-idle"} ${isHero ? "hero-idle" : ""}`}
    >
      {s.as
        ? <div style={{ animation: `${lunge} ${Math.max(0.3, 1 / s.as)}s ease-in-out infinite` }}>{s.node}</div>
        : s.node}
    </div>
  );

  return (
    <div className={`relative ${height} flex items-end justify-center gap-2 px-5`}>
      <div className="absolute inset-0 pointer-events-none"
        style={{ background: `radial-gradient(420px 240px at 50% 30%, ${tint}1f, transparent 70%)` }} />
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-56 h-6 rounded-full pointer-events-none"
        style={{ background: `radial-gradient(closest-side, ${tint}55, transparent 75%)`, filter: "blur(2px)" }} />
      {side(hero, heroRef, "lungeR", true)}
      {vs && <span className={`relative z-10 font-display text-xl select-none ${vs}`}>VS</span>}
      {side(foe, foeRef, "lungeL", false)}
      {!!fx?.length && (
        <div className="absolute inset-0 pointer-events-none z-20">
          {fx.map(f => (
            <span key={f.id} className={`fx-float absolute text-outline ${fxStyle[f.kind] ?? fxStyle.dmg}`}
              style={{ left: f.x + "%", top: f.y + "%" }}>
              {f.text}
            </span>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}
