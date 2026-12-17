// Шаг «Пункты плана»: 2–3 строки для сообщения, которое предлагает
// родителю персональный план сразу после бесплатного разбора.
//
// Мамы из первого теста получали разбор и не понимали, что после него
// есть план и чем он отличается от разбора. Общие строки «рекомендации
// под вашу ситуацию» этого не объясняют, а пункты, собранные из ВЫВОДОВ
// этого малыша, объясняют: родитель видит, что в плане будет про его
// случай.
//
// Три правила, из которых следует всё остальное в этом файле:
//
//  1. Родитель не ждёт. Вызов идёт параллельно шагу 2, а после отправки
//     разбора у него есть PLAN_TEASER_TIMEOUT_SEC и ни секундой больше.
//     Не успел — уходит запасной текст. Повтора нет: скорость важнее.
//
//  2. Пункты — обещание. Родителю говорят, что они будут в плане, и
//     дальше платный шаг обязан их раскрыть. Поэтому набор принимается
//     целиком или не принимается вовсе: один негодный пункт из трёх
//     нельзя ни показать, ни тихо выбросить.
//
//  3. Проверка в коде, а не только в промпте. Текст уходит родителю без
//     человека, и правила голоса модель иногда нарушает. Список запретов
//     ниже держится в одном месте, чтобы его легко было дополнить.

import { env } from "./env";
import type { ApiCallUsage } from "./claudeApi";

export const ITEMS_MARKER = "===ПУНКТЫ===";

// Пункт отвечает на вопрос «что будет в плане», поэтому начинается с
// вопросительного слова. Строчная буква намеренно: пункты идут в
// сообщении списком после «✨», и заглавная выглядела бы заголовком.
const ALLOWED_STARTS = ["как", "что", "чем", "когда"] as const;

const MAX_ITEM_LENGTH = 90;
const MIN_ITEMS = 2;
const MAX_ITEMS = 3;

// Корни и обороты, которых в пункте быть не должно. Список дополняется:
// это единственное место, где он живёт.
//
// Четыре группы, и у каждой своя причина:
//  - медицина: бот не задаёт вопросов о здоровье и не может о нём
//    говорить, это прямое обещание в условиях и в политике;
//  - обещания результата и скорости: «быстро», «спокойные ночи» —
//    то, чего никто гарантировать не может;
//  - давление и жёсткие требования: «обязательно», «должны», методы с
//    плачем — против голоса Дрёмы;
//  - нормы и наукообразность: «норма» в разборе всегда ориентир, а не
//    мерка, и в одну строку эту оговорку не уместить.
const FORBIDDEN = [
  "норм",
  "гарант",
  "обязательн",
  "необходим",
  "должн",
  "срочн",
  "строго",
  "врач",
  "педиатр",
  "лекарств",
  "диагноз",
  "болезн",
  "заболева",
  "анеми",
  "плак",
  "проплак",
  "отуч",
  "отлуч",
  "навсегда",
  "быстро",
  "научн",
  "эффективн",
] as const;

// Обороты из нескольких слов. Отдельно от корней, потому что в русском
// они склоняются: «спокойные ночи» не ловит «к спокойным ночам», и
// проверка выглядела бы работающей, пропуская ровно то обещание, ради
// которого её писали. Та же ловушка, что с \w и кириллицей в защите от
// инъекций: \w латинский, поэтому здесь явный [а-яё].
//
// Текст к этому моменту уже приведён к строчным буквам.
const FORBIDDEN_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /спокойн[а-яё]*\s+ноч/, label: "спокойные ночи" },
  { re: /за\s+([а-яё]+\s+)?[а-яё]*недел/, label: "за неделю" },
  { re: /за\s+([а-яё]+\s+)?дн(я|ей)(?![а-яё])/, label: "за три дня" },
];

// Разметка и эмодзи. Сообщение уходит с parse_mode HTML, и «<» в тексте
// сломало бы его целиком; «*» и «#» — следы Markdown, который модель
// иногда добавляет по привычке.
const MARKUP = /[*_#<>]/;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u;
const DIGIT = /[0-9]/;

export type PlanTeaserStatus = "OK" | "FALLBACK_TIMEOUT" | "FALLBACK_INVALID" | "FALLBACK_ERROR";

export interface PlanTeaserResult {
  status: PlanTeaserStatus;
  items: string[];
  // Сырой ответ модели: без него нельзя разобрать, почему проверка не
  // пропустила набор, — сами пункты в этом случае не сохраняются.
  raw: string | null;
  rejectReason: string | null;
  usage: ApiCallUsage | null;
}

// ── Разбор ответа ───────────────────────────────────────────────────

// Всё после разделителя, каждая строка с «- » — один пункт. JSON не
// используем намеренно: модель ломает формат реже, когда пишет списком,
// а разбор здесь стоит пяти строк.
export function parseItems(raw: string): string[] {
  const at = raw.indexOf(ITEMS_MARKER);
  if (at === -1) return [];

  return raw
    .slice(at + ITEMS_MARKER.length)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim())
    .filter(Boolean);
}

// ── Проверка ────────────────────────────────────────────────────────

// Причина отклонения одной строкой: она уходит в базу и в событие, и по
// ней должно быть видно, что именно поправить в промпте.
export function rejectReason(items: string[]): string | null {
  if (items.length < MIN_ITEMS) {
    return `пунктов ${items.length}, нужно хотя бы ${MIN_ITEMS}`;
  }

  for (const item of items) {
    const quoted = `«${item}»`;

    // Регистр приводим вручную, через локаль: в JavaScript \w и \b
    // работают только с латиницей, и на кириллице такие проверки молча
    // не срабатывают — на этом уже обжигались в защите от инъекций.
    const lower = item.toLocaleLowerCase("ru-RU");

    if (!ALLOWED_STARTS.some((word) => item.startsWith(word))) {
      return `${quoted} начинается не с «как», «что», «чем» или «когда» со строчной буквы`;
    }
    if (item.length > MAX_ITEM_LENGTH) {
      return `${quoted} длиннее ${MAX_ITEM_LENGTH} знаков (${item.length})`;
    }
    if (DIGIT.test(item)) {
      return `${quoted} содержит цифру`;
    }
    if (MARKUP.test(item)) {
      return `${quoted} содержит разметку`;
    }
    if (EMOJI.test(item)) {
      return `${quoted} содержит эмодзи`;
    }

    const found = FORBIDDEN.find((root) => lower.includes(root));
    if (found) {
      return `${quoted} содержит «${found}»`;
    }

    const pattern = FORBIDDEN_PATTERNS.find(({ re }) => re.test(lower));
    if (pattern) {
      return `${quoted} содержит «${pattern.label}»`;
    }
  }

  return null;
}

// Больше трёх — берём первые три: лишний пункт это не ошибка модели по
// существу, а перебор по количеству, и выбрасывать из-за него годный
// набор незачем. Проверяются при этом все взятые.
export function validate(parsed: string[]): { items: string[]; reason: string | null } {
  const items = parsed.slice(0, MAX_ITEMS);
  return { items, reason: rejectReason(items) };
}

// ── Исходы ──────────────────────────────────────────────────────────

export const fallback = (
  status: PlanTeaserStatus,
  reason: string | null,
  raw: string | null
): PlanTeaserResult => ({ status, items: [], raw, rejectReason: reason, usage: null });

// Что делать с ответом модели. Сам вызов живёт в claudeApi — там все
// обращения к API, и так эти два файла не ссылаются друг на друга.
export function interpret(text: string, usage: ApiCallUsage): PlanTeaserResult {
  const { items, reason } = validate(parseItems(text));
  if (reason) {
    return { ...fallback("FALLBACK_INVALID", reason, text), usage };
  }
  return { status: "OK", items, raw: text, rejectReason: null, usage };
}

// Ждёт пункты не дольше таймаута. Опоздавший ответ не выбрасывается
// совсем: деньги за него уже заплачены, поэтому расход записывается,
// когда вызов всё-таки завершится (onLate).
export async function awaitPlanTeaser(
  pending: Promise<PlanTeaserResult>,
  onLate?: (result: PlanTeaserResult) => void
): Promise<PlanTeaserResult> {
  const timeoutMs = env.PLAN_TEASER_TIMEOUT_SEC * 1000;

  let timer: NodeJS.Timeout | undefined;
  const late = Symbol("late");
  const deadline = new Promise<typeof late>((resolve) => {
    timer = setTimeout(() => resolve(late), timeoutMs);
    // Не держим процесс из-за ожидания: если бот останавливается, таймер
    // не должен мешать ему завершиться.
    timer.unref?.();
  });

  try {
    const result = await Promise.race([pending, deadline]);
    if (result !== late) return result;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (onLate) void pending.then(onLate).catch(() => {});
  return fallback("FALLBACK_TIMEOUT", `не успел за ${env.PLAN_TEASER_TIMEOUT_SEC} с`, null);
}
