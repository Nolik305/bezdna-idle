import "./SpriteAnim.css";
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { animDef, animDuration, sheetUrl, type AnimName, type SheetSet } from "../game/spriteAnims";

/* =========================================================================
   Пригрыватель лент. Кадры не перекрашиваются в canvas: лента — одна картинка
   шириной в cells ячеек, а `steps()` сдвигает её на ячейку за шаг. Никакого
   requestAnimationFrame и перерисовок React на кадр, поэтому анимация живёт и
   когда весь экран пересобирается тиком редьюсера.
   ========================================================================= */

export interface SideAnim { name: AnimName; seq: number }

export interface AnimCtxValue {
  hero: SideAnim;
  foe: SideAnim;
  /** Вызывается, когда неповторяющаяся лента доиграна: сцена возвращает стойку. */
  done?: (side: "hero" | "foe") => void;
}

const DEFAULT: AnimCtxValue = {
  hero: { name: "idle", seq: 0 },
  foe: { name: "walk", seq: 0 },
};

/** Сцена боя публикует, что сейчас играет у каждой стороны. */
export const AnimCtx = createContext<AnimCtxValue>(DEFAULT);
export const useSideAnim = (side: "hero" | "foe"): SideAnim => useContext(AnimCtx)[side];

/** Подогрев кэша: без него первый удар показывает пустой кадр, пока картинка грузится. */
const warmed = new Set<string>();
function warm(url: string) {
  if (warmed.has(url)) return;
  warmed.add(url);
  const im = new Image();
  im.src = url;
}

export function useSheetPreload(set: SheetSet | null) {
  useEffect(() => {
    if (!set) return;
    for (const name of Object.keys(set.anims) as AnimName[]) {
      const url = sheetUrl(set, name);
      if (url) warm(url);
    }
  }, [set]);
}

export function SpriteAnim({
  set, anim, seq = 0, side, className = "", style, filter, title, fallback,
}: {
  set: SheetSet;
  anim: AnimName;
  /** Меняется на каждый новый удар — по нему перезапускается неповторяющаяся анимация. */
  seq?: number;
  /** Сторона сцены: по ней лента после отыгрыша сама вернётся в стойку. */
  side?: "hero" | "foe";
  className?: string;
  style?: CSSProperties;
  /** Перекраска элемента (hue-rotate), чтобы не плодить шесть копий ленты. */
  filter?: string;
  title?: string;
  /** Что показать, пока лента не дошла: обычно прежний SVG. */
  fallback?: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const ctx = useContext(AnimCtx);
  const def = animDef(set, anim);
  const url = def ? sheetUrl(set, anim) : null;
  useEffect(() => {
    if (!url) return;
    warm(url);
    setReady(true);
  }, [url]);
  if (!def || !url) return <>{fallback}</>;
  if (!ready) return <>{fallback}</>;
  const step = 100 / def.frames;
  const lead = step * (def.frames - 1) / 2;   // смещение до центра первой ячейки
  return (
    <div
      className={`sprite-box ${className}`}
      // Окно равно одной ячейке: слот (w-24 h-32) остаётся местом под ногами, а
      // спрайт дорастает до ширины кадра. Иначе широкая ячейка героини
      // обрезалась бы по краю слота, и взмах уезжал бы за границу окна.
      style={{ ...style, aspectRatio: `${set.cell.w} / ${set.cell.h}`, filter: filter && filter !== "none" ? filter : undefined }}
    >
      <div
        key={`${url}-${seq}`}
        className="sprite-strip"
        onAnimationEnd={() => { if (side && !def.loop) ctx.done?.(side); }}
        style={{
          // Ширина ленты выводится из высоты слота и её собственных пропорций:
          // ячейка сохраняет масштаб при любом слоте, а не растягивается в квадрат.
          aspectRatio: `${def.frames * set.cell.w} / ${set.cell.h}`,
          // Покой = последний кадр: смерть остаётся трупом, а не прыгает в стойку,
          // пока редьюсер меняет волну.
          transform: `translateX(${-lead}%)`,
          ["--sp-from" as string]: `${lead}%`,
          ["--sp-to" as string]: `${-(100 - lead)}%`,
          animationDuration: `${animDuration(def)}s`,
          animationTimingFunction: `steps(${def.frames}, end)`,
          animationIterationCount: def.loop ? "infinite" : 1,
        } as CSSProperties}
      >
        <img src={url} alt={title ?? ""} draggable={false} className="sprite-img" />
      </div>
    </div>
  );
}
