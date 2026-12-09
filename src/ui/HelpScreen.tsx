import { useState, type ReactNode } from "react";
import { Icon, SectionTitle } from "./bits";
import { useVk, DEV_VK_ID } from "../platform/vk";
import { AGREEMENT_URL, PRIVACY_URL, readConsent } from "./ConsentScreen";
import { BUILD_VERSION, BUILD_DATE } from "../buildInfo";

const SUPPORT_URL = `https://vk.com/id${DEV_VK_ID}`;
const linkCls = "text-arc underline decoration-dotted underline-offset-2 break-all";

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="bg-abyss/60 border border-line/60 rounded-lg px-2.5 py-2">
      <summary className="text-[11.5px] text-fog cursor-pointer select-none list-none flex items-center gap-1.5">
        <Icon n="question" className="w-3.5 h-3.5 text-dim shrink-0" />{q}
      </summary>
      <div className="text-[11px] text-dim leading-snug mt-1.5 pl-5">{children}</div>
    </details>
  );
}

/**
 * Раздел «Помощь»: канал поддержки (правила VK Mini Apps 2.4.1 — обязателен
 * способ связи и ответ в течение 7 дней), правила общения с кнопкой жалобы
 * (2.5.2–2.5.3) и ссылки на документы, принятые на стартовом экране.
 */
export function HelpSeg({ onBack }: { onBack: () => void }) {
  const { copyText } = useVk();
  const [copied, setCopied] = useState(false);
  const consentTs = readConsent();
  const copyContact = async () => {
    if (await copyText(SUPPORT_URL)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="panel p-3">
        <SectionTitle icon="question" right={<button onClick={onBack} className="text-[10px] text-dim hover:text-arc">← Опции</button>}>ПОМОЩЬ</SectionTitle>

        <div className="font-display text-[11px] tracking-wide text-gold mb-1.5 mt-1">ПОДДЕРЖКА</div>
        <p className="text-[11.5px] text-dim leading-snug mb-2">
          Не работает сохранение, награда за ролик не пришла или кто-то нарушает правила?
          Напиши разработчику — отвечаем в течение 7 дней.
        </p>
        <div className="flex flex-col gap-1.5">
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="btn btn-arc w-full py-2.5 text-[12px]">
            Написать в ВКонтакте
          </a>
          <button onClick={copyContact} className="btn btn-dark w-full py-2 text-[11px]">
            {copied ? "СКОПИРОВАНО!" : "Скопировать адрес страницы"}
          </button>
        </div>

        <div className="font-display text-[11px] tracking-wide text-ember mb-1.5 mt-3">ПРАВИЛА ОБЩЕНИЯ</div>
        <p className="text-[11.5px] text-dim leading-snug">
          В чате, личной почте и названиях гильдий запрещены мат, оскорбления, ссылки на сторонние сайты,
          реклама и чужие персональные данные. Нецензурное заменяется звёздочками автоматически,
          ссылки отклоняются сервером. Личную переписку видят только двое — нажать на имя игрока
          в чате, чтобы написать ему лично.
        </p>
        <p className="text-[11.5px] text-dim leading-snug mt-1.5">
          Если сообщение всё равно прошло — нажми <span className="text-gold">⚑</span> рядом с ним.
          Нарушение убираем в течение 48 часов, за повторные — блокируем в чате.
        </p>

        <div className="font-display text-[11px] tracking-wide text-gold mb-1.5 mt-3">ДОКУМЕНТЫ</div>
        <div className="flex flex-col gap-1.5 text-[11.5px] leading-snug">
          <a href={AGREEMENT_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>Пользовательское соглашение</a>
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>Политика конфиденциальности</a>
          <div className="text-[10px] text-dim/70">
            {consentTs
              ? `Условия приняты ${new Date(consentTs).toLocaleDateString("ru-RU")}. Удалить данные — кнопка «Удалить персонажа» в опциях.`
              : "Условия на этом устройстве не приняты — экран с ними появится при следующем запуске."}
          </div>
        </div>
      </div>

      <div className="panel p-3">
        <SectionTitle icon="book">ЧАСТЫЕ ВОПРОСЫ</SectionTitle>
        <div className="flex flex-col gap-1.5">
          <Faq q="Прогресс потерялся после выхода из игры">
            Сейм пишется автоматически и хранится в облаке VK. Если на экране боя долгая пауза —
            нажми «Сохранить сейчас» в опциях или перезапусти приложение: оно тянет облачную копию при старте.
          </Faq>
          <Faq q="Играю с двух устройств — что сохранится">
            Оба устройства синхронизируются с одним облачным сейвом. Если копии разошлись, игра сама
            берёт более свежую; вручную перезаписать облако локальной копией можно кнопкой в опциях.
          </Faq>
          <Faq q="Посмотрел ролик, награда не пришла">
            Ролик должен дойти до конца — иначе VK не засчитывает просмотр. Подожди пару секунд и
            обнови приложение; если награды нет и дальше, напиши в поддержку и укажи время просмотра.
          </Faq>
          <Faq q="За что могут заблокировать в чате">
            За оскорбления, спам, ссылки и обход фильтра. Бан выдаётся на время, переживает удаление
            персонажа и снимается только поддержкой.
          </Faq>
          <Faq q="Как удалить свои данные">
            «Удалить персонажа» в опциях стирает сейм на устройстве и на сервере, включая имя,
            сообщения и участие в гильдии. Достижения и события пересоздаются с нуля.
          </Faq>
        </div>
      </div>

      <div className="text-center text-[10px] text-dim/60">
        «Бездна Idle» · сборка {BUILD_VERSION} · {BUILD_DATE}
      </div>
    </div>
  );
}
