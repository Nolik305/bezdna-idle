import { useState, type ReactNode } from "react";
import bridge from "@vkontakte/vk-bridge";
import { Icon } from "./bits";
import { DEV_VK_ID } from "../platform/vk";

/** Ключ localStorage: по нему игра понимает, что условия уже приняты. */
const CONSENT_KEY = "bezdna:consent:v1";

export const PRIVACY_URL = "https://dev.vk.com/ru/privacy-policy";
export const AGREEMENT_URL = "https://dev.vk.com/ru/user-agreement";

/** Когда условия приняты (0 — не приняты). В SSR и при заблокированном
    localStorage просто считаем «не принято»: показываем экран заново. */
export function readConsent(): number {
  try {
    if (typeof localStorage === "undefined") return 0;
    return Number(localStorage.getItem(CONSENT_KEY)) || 0;
  } catch { return 0; }
}

export function writeConsent(): number {
  const ts = Date.now();
  try { localStorage.setItem(CONSENT_KEY, String(ts)); } catch { /* storage может быть заблокирован WebView */ }
  return ts;
}

const linkCls = "text-arc underline decoration-dotted underline-offset-2 break-all";

function Row({ children }: { children: ReactNode }) {
  return <div className="flex gap-2 text-[11.5px] leading-snug text-fog"><span className="text-gold mt-[2px]">·</span><span>{children}</span></div>;
}

/**
 * Стартовый экран условий. Без него игра не запускается: правила VK Mini Apps
 * 1.1.4 требуют пускать только принявших соглашение, а 2.5.1 — определить
 * неприемлемый контент в самом соглашении.
 */
export function ConsentScreen({ onAccept }: { onAccept: () => void }) {
  const [checked, setChecked] = useState(false);
  const decline = () => { void bridge.send("VKWebAppClose", { status: "failed" }).catch(() => {}); };
  return (
    <div className="min-h-screen bg-abyss text-fog flex items-center justify-center p-3">
      <div className="w-full max-w-[360px] panel p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Icon n="skull" className="w-6 h-6 text-gold" />
          <div className="font-display text-[17px] tracking-wide">БЕЗДНА IDLE</div>
        </div>

        <div className="text-[11.5px] text-dim leading-snug">
          Игра сохраняет твой прогресс и даёт общаться с другими игроками: общий чат,
          чат гильдии, личная почта, дуэли и таблица лидеров. Для этого нужны твои данные.
        </div>

        <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-1.5">
          <div className="font-display text-[11px] tracking-wide text-gold mb-0.5">ЧТО МЫ БЕРЁМ И ЗАЧЕМ</div>
          <Row>ID, имя и аватар из профиля ВКонтакте — чтобы подписывать твои сообщения,
            показывать тебя в гильдии, дуэлях и топе.</Row>
          <Row>Сейм игры (прогресс, предметы, валюта) — хранится на нашем сервере, чтобы
            прогресс продолжался с любого устройства.</Row>
          <Row>Технические события: входы, награды за ролики, жалобы и баны — для защиты от накруток.</Row>
          <Row>Мы не запрашиваем почту, телефон, пароль или документы и не передаём данные третьим лицам.</Row>
        </div>

        <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-1.5">
          <div className="font-display text-[11px] tracking-wide text-ember mb-0.5">КАК УДАЛИТЬ СВОИ ДАННЫЕ</div>
          <div className="text-[11.5px] leading-snug">
            В любой момент: «Ещё» → «Удалить персонажа». Игра стирает имя, аватар,
            сообщения чата и гильдии, личную переписку, друзей и жалобы. Стертое
            не возвращается. Убрать только переписку без потери прогресса или
            спросить, что именно хранится — напиши поддержке ниже: ответим в
            течение 7 дней.
          </div>
        </div>

        <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-1.5">
          <div className="font-display text-[11px] tracking-wide text-ember mb-0.5">НЕПРИЕМЛЕМЫЙ КОНТЕНТ</div>
          <div className="text-[11.5px] leading-snug">В чате, личной почте и названиях гильдий запрещены:</div>
          <Row>мат, оскорбления и травля других игроков;</Row>
          <Row>ссылки на сторонние сайты и реклама;</Row>
          <Row>чужие персональные данные;</Row>
          <Row>контент сексуального, насильственного или иного запрещённого законом характера.</Row>
          <div className="text-[11.5px] leading-snug mt-1">
            Такие сообщения заменяются автоматически, а по жалобе (⚑ у сообщения) модерируются
            вручную — нарушение убираем в течение 48 часов, злостных нарушителей блокируем в чате.
          </div>
        </div>

        <div className="flex flex-col gap-1.5 text-[11.5px] leading-snug">
          <a href={AGREEMENT_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            Пользовательское соглашение
          </a>
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            Политика конфиденциальности
          </a>
          <a href={`https://vk.com/id${DEV_VK_ID}`} target="_blank" rel="noopener noreferrer" className={linkCls}>
            Поддержка: написать разработчику (ответим в течение 7 дней)
          </a>
        </div>

        <div className="flex items-center gap-2.5">
          <input id="consent-accept" type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)}
            className="w-4 h-4 accent-gold shrink-0" />
          <label htmlFor="consent-accept" className="text-[11.5px] leading-snug">
            Мне есть 14 лет, я принимаю условия и согласен на обработку данных.
          </label>
        </div>

        <button onClick={() => { writeConsent(); onAccept(); }} disabled={!checked}
          className="btn btn-gold w-full py-3 text-[13px] disabled:opacity-40 disabled:cursor-not-allowed">
          ВОЙТИ В БЕЗДНУ
        </button>
        <button onClick={decline} className="btn btn-dark w-full py-2 text-[11px]">НЕ ПРИНИМАЮ</button>
      </div>
    </div>
  );
}
