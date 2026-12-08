/**
 * Модерация пользовательского текста (чат, названия гильдий).
 * Вынесено из index.ts, чтобы правила можно было тестировать без запуска сервера.
 */

const DIACRITICS = new RegExp("[\\u0300-\\u036f]", "g");

/** Сообщения и названия урезаются до этой длины. */
export const CHAT_MAX_LEN = 200;

/**
 * Нормализация: NFD + снятие диакритики + нижний регистр.
 * "ё" сводится к "е", поэтому одно основание ловит и "хуё", и "хуе".
 */
export function normalizeStr(s: unknown): string {
  return String(s || "").normalize("NFD").replace(DIACRITICS, "").toLowerCase();
}

// Основы слов, а не целые слова: формы ("пиздец", "блять") ловятся по корню.
const BAD_WORDS_RAW = ["хуй", "хуя", "хуё", "пизд", "бля", "бляд", "ебал", "ебать", "ебан", "залуп", "мудак", "мудач", "гандон", "пидор", "петух", "шлюх", "сука", "сучка", "охуе", "нахуй", "похуй", "гнид", "тварь", "ублюд", "долбоеб", "долбоёб", "срать", "говно", "дерьмо", "мразь", "козёл"];
const BAD_WORDS = BAD_WORDS_RAW.map(normalizeStr);

// Ссылки в пользовательском тексте запрещены: игра не должна переводить
// игроков на сторонние сайты (правила VK Mini Apps 2.5.4 и 4.2.3).
const LINK_RE = /(https?:\/\/|www\.|[^\s]\.(ru|com|net|org|io|me|tk|xyz)\/\S)/i;

/** Есть ли в тексте запрещённое слово. */
export function hasBadWords(raw: unknown): boolean {
  const t = normalizeStr(raw);
  if (!t) return false;
  return BAD_WORDS.some(w => t.includes(w));
}

/** Есть ли в тексте ссылка: полная, с www или «домен/путь». */
export function hasLink(raw: unknown): boolean {
  return LINK_RE.test(String(raw || ""));
}

/**
 * Позиционная карта нормализованной строки: at[i] — индекс i-го символа
 * нормализации в исходном тексте. Нужна потому, что нормализация меняет
 * длину и позиции, а вымарывать мы обязаны именно в исходной строке:
 * иначе "мой" через NFD+снятие диакритики превращается в "мои".
 */
function baseMap(s: string): { norm: string; at: number[] } {
  const chars: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const d = s[i].normalize("NFD").replace(DIACRITICS, "").toLowerCase();
    if (!d) continue;
    chars.push(d);
    at.push(i);
  }
  return { norm: chars.join(""), at };
}

/**
 * Чистит текст: снимает угловые скобки, заменяет мат, ограничивает длину.
 * Остальные символы (включая "ё" и "й") сохраняются как написаны.
 * Пустая строка означает «публиковать нечего».
 */
export function filterText(raw: unknown, maxLen = CHAT_MAX_LEN): string {
  const src = String(raw || "").replace(/[<>]/g, "").trim().slice(0, maxLen);
  if (!src) return "";
  const { norm, at } = baseMap(src);
  const cuts: [number, number][] = [];
  for (const w of BAD_WORDS) {
    let i = norm.indexOf(w);
    while (i >= 0) {
      cuts.push([at[i], at[i + w.length - 1] + 1]);
      i = norm.indexOf(w, i + w.length);
    }
  }
  if (!cuts.length) return src;
  cuts.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = 0;
  for (const [a, b] of cuts) {
    if (a < pos) continue; // перекрылось с другим корнем — уже закрыто звёздочками
    out += src.slice(pos, a) + "***";
    pos = b;
  }
  return (out + src.slice(pos)).trim();
}

/**
 * Итоговая проверка сообщения. Мат не повод отказывать — он закрывается
 * звёздочками; а ссылка — повод, иначе игрок получает искажённый текст
 * и не понимает почему.
 */
export function checkMessage(raw: unknown, maxLen = CHAT_MAX_LEN): { ok: boolean; text: string; code?: string } {
  if (hasLink(raw)) return { ok: false, text: "", code: "links" };
  const text = filterText(raw, maxLen);
  if (!text) return { ok: false, text: "", code: "empty" };
  return { ok: true, text };
}

/** Название гильдии: мат уже не «цензуруем», а отвергаем целиком. */
export function checkGuildName(raw: unknown): { ok: boolean; text: string; code?: string } {
  const text = String(raw || "").replace(/[<>]/g, "").trim().slice(0, 24);
  if (text.length < 2) return { ok: false, text, code: "name_short" };
  if (hasBadWords(text)) return { ok: false, text, code: "name_profanity" };
  if (hasLink(text)) return { ok: false, text, code: "name_link" };
  return { ok: true, text };
}
