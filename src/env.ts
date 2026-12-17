import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Не задана переменная окружения ${name}. Проверь файл .env (локально) или Variables в Railway (на проде).`
    );
  }
  return value;
}

// Адрес нашей собственной страницы: либо задан явно, либо собирается из
// публичного адреса приложения. Если публичный адрес не задан, остаётся
// пустым — это видно сразу, в отличие от битой ссылки.
function legalUrl(variable: string, fallbackPath: string): string {
  const explicit = (process.env[variable] ?? "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const base = (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}${fallbackPath}` : "";
}

// Адрес юридического документа, опубликованного на сайте. Берётся как
// задан, без отрезания слеша на конце: этот адрес уходит человеку в
// сообщении и ложится в журнал согласий, и там он должен быть ровно тем,
// что опубликован, а не адресом, с которого сайт делает редирект.
//
// Запасного пути на нашу страницу-заглушку здесь нет намеренно. Пока
// документов не было, такая подстановка спасала от пустой ссылки; после
// публикации она прячет незаданную переменную — родитель получил бы
// ссылку на черновик, а в журнал легла бы она же. Без переменной бот не
// стартует, см. loadLegalDocuments.
function publishedDocUrl(variable: string): string {
  return (process.env[variable] ?? "").trim();
}

export const env = {
  BOT_TOKEN: required("BOT_TOKEN"),
  DATABASE_URL: required("DATABASE_URL"),
  // Telegram ID администратора (тебя) — только этому ID доступны /pending, /prep, /send, /stats.
  // Узнать свой ID можно у бота @userinfobot.
  ADMIN_TELEGRAM_ID: required("ADMIN_TELEGRAM_ID"),
  // Ключ к Claude API — им бот сам готовит черновик разбора сразу после
  // анкеты. Взять в console.anthropic.com → API keys.
  ANTHROPIC_API_KEY: required("ANTHROPIC_API_KEY"),
  // Разбор готовится в два вызова, и модель у каждого своя — так можно
  // сравнивать качество и цену по шагам, не трогая код. Значения по
  // умолчанию — та модель, что стояла до разделения на шаги.
  // Отправлять ли бесплатный разбор родителю сразу, без проверки.
  // Выключается явным «false»: тогда разбор снова ждёт /approve.
  // Красный флаг, отменённое прохождение и видимый мусор в тексте
  // держат разбор в любом случае — см. generateDraftForAdmin.
  ANALYSIS_AUTOSEND: (process.env.ANALYSIS_AUTOSEND ?? "true") !== "false",
  ANALYSIS_MODEL: process.env.ANALYSIS_MODEL || "claude-opus-5",
  WRITER_MODEL: process.env.WRITER_MODEL || "claude-opus-5",
  // Шаг «Пункты плана»: 2–3 строки для предложения плана, считаются
  // параллельно шагу 2. По умолчанию та же модель, что пишет разбор, —
  // задача того же рода и тем же голосом.
  PLAN_TEASER_MODEL: process.env.PLAN_TEASER_MODEL || process.env.WRITER_MODEL || "claude-opus-5",
  // Сколько ждать пункты после того, как разбор уже ушёл родителю.
  // Ноль — не ждать вовсе: так проверяется запасной текст.
  PLAN_TEASER_TIMEOUT_SEC: (() => {
    const raw = process.env.PLAN_TEASER_TIMEOUT_SEC;
    if (raw === undefined || raw.trim() === "") return 15;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : 15;
  })(),
  // Цена платного PDF, в рублях. Одна для всех.
  PDF_PRICE_RUB: parseInt(process.env.PDF_PRICE_RUB ?? "990", 10) || 990,
  // Цена консультации специалиста, в рублях.
  CONSULT_PRICE_RUB: parseInt(process.env.CONSULT_PRICE_RUB ?? "4190", 10) || 4190,
  // Telegram-username специалиста, который проводит консультации, без «@».
  // Подставляется в сообщения родителю: по нему он находит специалиста, а
  // специалист — его.
  SPECIALIST_USERNAME: (process.env.SPECIALIST_USERNAME ?? "sophiazolotova").replace(/^@/, ""),
  // Telegram ID специалиста. Если задан, пакет заявки уходит не только
  // админу, но и ей. Писать ей бот сможет только после того, как она
  // хотя бы раз нажала /start — это ограничение Telegram.
  // Аккаунт «Команда Дрёмиуса»: с него команда пишет родителю после
  // заявки. Username подставляется в тексты, поэтому умолчание есть —
  // без него родитель увидел бы «напишите @» без адресата.
  TEAM_USERNAME: (process.env.TEAM_USERNAME ?? "dremius_team").replace(/^@/, ""),
  // Telegram ID того же аккаунта: на него дублируется карточка заявки.
  // Необязателен — дубль уходит, только если аккаунт нажимал /start.
  TEAM_TELEGRAM_ID: process.env.TEAM_TELEGRAM_ID ?? "",
  // Фото Софии в карточке консультации. Показывается превью ссылки,
  // поэтому это адрес, а не файл. Пустой — карточка без фото.
  // Telegram кэширует превью по адресу: меняя фото, меняй ?v=.
  SOFIA_CARD_URL: legalUrl("SOFIA_CARD_URL", "/static/sofia_card.jpg?v=1"),
  // Сколько ждать ответа на «что хотите обсудить», прежде чем счесть
  // заявку законченной: контакт уже есть, и команде пора работать.
  CONSULT_REQUEST_TIMEOUT_MIN:
    parseInt(process.env.CONSULT_REQUEST_TIMEOUT_MIN ?? "30", 10) || 30,
  // CONSULT_PAY_URL и CONSULT_PAY_URL_DISCOUNT убраны 30.10.2026
  // вместе с шаблоном сообщения об оплате: ссылку присылает команда.
  CONSULT_SPECIALIST_TELEGRAM_ID: process.env.CONSULT_SPECIALIST_TELEGRAM_ID ?? "",
  // Предложение консультации со скидкой тем, кто купил план: цена,
  // сколько дней оно действует и через сколько минут после отправки PDF
  // приходит. Задержка небольшая намеренно — чтобы предложение не
  // налезло на сам файл, но и пришло, пока план ещё перед глазами.
  UPSELL_PRICE_RUB: parseInt(process.env.UPSELL_PRICE_RUB ?? "3190", 10) || 3190,
  // Скидка после плана живёт часами, а не днями: цена обещана «до
  // {дата, время}», и конец суток тут слишком крупная мера.
  UPSELL_VALID_HOURS: parseInt(process.env.UPSELL_VALID_HOURS ?? "24", 10) || 24,
  UPSELL_DELAY_MIN: parseInt(process.env.UPSELL_DELAY_MIN ?? "2", 10) || 2,
  // Модели двух шагов генерации платного PDF: P1 «План» и P2 «Текст».
  // Разделены, чтобы сравнивать качество и цену по шагам, не трогая код.
  PDF_PLAN_MODEL: process.env.PDF_PLAN_MODEL || "claude-opus-5",
  PDF_WRITER_MODEL: process.env.PDF_WRITER_MODEL || "claude-opus-5",
  // Вход в админку. Логин не секрет, пароль хранится хэшем: получить
  // его командой `npm run admin:hash`. Секрет подписи сессий —
  // случайная строка; её смена разлогинивает всех, и это нормально.
  //
  // Если любая из трёх переменных не задана, админка не поднимается, а
  // бот работает как обычно: деплой до того, как их прописали, не
  // должен ронять бота целиком. Открытая админка хуже недоступной.
  ADMIN_LOGIN: process.env.ADMIN_LOGIN ?? "",
  ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH ?? "",
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET ?? "",
  // Ставить ли cookie флаг Secure. На Railway — да, локально нет:
  // иначе cookie не доедет по http и админку нельзя отладить.
  ADMIN_HTTPS_ONLY: (process.env.ADMIN_HTTPS_ONLY ?? "true") !== "false",
  // Пороги таймеров ожидания из ТЗ админки, в часах. Вынесены в
  // переменные, потому что обещание родителю может измениться.
  SLA_PROMISE_HOURS: parseInt(process.env.SLA_PROMISE_HOURS ?? "24", 10) || 24,
  SLA_WARN_HOURS: parseInt(process.env.SLA_WARN_HOURS ?? "12", 10) || 12,
  SLA_DANGER_HOURS: parseInt(process.env.SLA_DANGER_HOURS ?? "20", 10) || 20,
  // Порт веб-админки. На Railway подставляется автоматически.
  PORT: parseInt(process.env.PORT ?? "3000", 10) || 3000,
  // Публичный адрес приложения — из него собираются ссылки на заказы,
  // которые бот присылает в Telegram. Без него ссылок просто не будет.
  PUBLIC_BASE_URL: (process.env.PUBLIC_BASE_URL ?? "").replace(/\/+$/, ""),
  // Контакты на финальной странице PDF. Если не заданы, строки не
  // выводятся вовсе — пустое «Почта для связи:» выглядело бы небрежно.
  OFFER_URL: publishedDocUrl("OFFER_URL"),
  CONTACT_EMAIL: process.env.CONTACT_EMAIL ?? "",
  // Адреса юридических документов на сайте. Обязательные: без них бот не
  // стартует, см. loadLegalDocuments.
  PRIVACY_POLICY_URL: publishedDocUrl("PRIVACY_POLICY_URL"),
  PD_CONSENT_URL: publishedDocUrl("PD_CONSENT_URL"),
  MARKETING_CONSENT_URL: publishedDocUrl("MARKETING_CONSENT_URL"),
  // Требовать ли согласие на рассылку для опросов о впечатлениях (CSAT).
  // По умолчанию нет: это не реклама, а вопрос о качестве услуги, за
  // которой человек пришёл сам. Флаг оставлен на случай, если юрист
  // решит иначе — тогда опрос тоже станет требовать согласия.
  FEEDBACK_REQUIRES_MARKETING: (process.env.FEEDBACK_REQUIRES_MARKETING ?? "") === "true",
  // Отложенные вопросы обратной связи: через сколько спрашивать и в
  // какие часы по Москве это допустимо. Окно общее для обоих вопросов:
  // ночью такие сообщения приходить не должны.
  FREE_ANALYSIS_FEEDBACK_DELAY_HOURS:
    parseInt(process.env.FREE_ANALYSIS_FEEDBACK_DELAY_HOURS ?? "24", 10) || 24,
  PDF_FEEDBACK_DELAY_DAYS: parseInt(process.env.PDF_FEEDBACK_DELAY_DAYS ?? "7", 10) || 7,
  // Оценка плана от 1 до 5 — через сутки после файла: за день человек
  // успевает его прочитать, но впечатление ещё свежее.
  PDF_RATING_DELAY_HOURS: parseInt(process.env.PDF_RATING_DELAY_HOURS ?? "24", 10) || 24,
  // Окно одно на все сообщения, которые бот отправляет по своей
  // инициативе: отложенные вопросы и напоминания о незаконченной
  // анкете. Две независимые пары переменных однажды разъехались бы
  // молча, и ночью приходило бы то, что ночью приходить не должно.
  //
  // FEEDBACK_WINDOW_* читается как запасной вариант: именно он задан на
  // проде, и переезд на новое имя не должен ничего сломать.
  REMINDER_WINDOW_START: parseInt(
    process.env.REMINDER_WINDOW_START ?? process.env.FEEDBACK_WINDOW_START ?? "10",
    10
  ) || 10,
  REMINDER_WINDOW_END: parseInt(
    process.env.REMINDER_WINDOW_END ?? process.env.FEEDBACK_WINDOW_END ?? "21",
    10
  ) || 21,
  // Через сколько часов после последнего ответа напоминать о
  // незаконченной анкете. Второе напоминание приходит, только если
  // после первого человек так и не ответил.
  QUIZ_REMINDER_1_HOURS: parseInt(process.env.QUIZ_REMINDER_1_HOURS ?? "3", 10) || 3,
  QUIZ_REMINDER_2_HOURS: parseInt(process.env.QUIZ_REMINDER_2_HOURS ?? "24", 10) || 24,
  // ── Робокасса ─────────────────────────────────────────────────────
  //
  // Секреты только отсюда: ни пароли, ни подписи целиком в логи не
  // попадают. Если логин или пароли не заданы, оплата выключена и бот
  // работает по-старому — генерация запускается сразу по «Купить».
  ROBOKASSA_LOGIN: (process.env.ROBOKASSA_LOGIN ?? "").trim(),
  ROBOKASSA_PASSWORD1: (process.env.ROBOKASSA_PASSWORD1 ?? "").trim(),
  ROBOKASSA_PASSWORD2: (process.env.ROBOKASSA_PASSWORD2 ?? "").trim(),
  ROBOKASSA_TEST_PASSWORD1: (process.env.ROBOKASSA_TEST_PASSWORD1 ?? "").trim(),
  ROBOKASSA_TEST_PASSWORD2: (process.env.ROBOKASSA_TEST_PASSWORD2 ?? "").trim(),
  // Алгоритм хеша должен совпадать с настройкой магазина в кабинете.
  ROBOKASSA_HASH: (process.env.ROBOKASSA_HASH ?? "sha256").trim().toLowerCase(),
  // По умолчанию тестовый режим: забытая переменная не должна означать
  // приём настоящих денег. Боевой включается явным «false».
  ROBOKASSA_TEST_MODE: (process.env.ROBOKASSA_TEST_MODE ?? "true") !== "false",
  // Сколько суток ждать оплаты, прежде чем отменить заказ.
  ROBOKASSA_UNPAID_DAYS: parseInt(process.env.ROBOKASSA_UNPAID_DAYS ?? "7", 10) || 7,

  // Бот поддержки — отдельный бот в этом же процессе. Без токена он
  // просто не поднимается, основной работает как обычно.
  // Username основного бота без «@»: подставляется там, где на него
  // нужно сослаться, например в приветствии поддержки.
  MAIN_BOT_USERNAME: (process.env.MAIN_BOT_USERNAME ?? "dremius_sleep_bot").replace(/^@/, ""),
  // Username бота поддержки без «@»: из него собирается ссылка в пункте
  // «Поддержка». Если не задан, в меню вместо кнопки будет почта —
  // ссылка на несуществующий бот хуже, чем её отсутствие.
  SUPPORT_BOT_USERNAME: (process.env.SUPPORT_BOT_USERNAME ?? "").replace(/^@/, ""),
  // Свои аккаунты: тестирование идёт в боевом боте, и эти прохождения
  // не должны попадать в статистику. На запись событий не влияет —
  // фильтруют запросы: /stats (см. internalTelegramIds в admin.ts) и
  // analytics/funnel.sql. ADMIN_TELEGRAM_ID добавляется к списку там же.
  INTERNAL_TELEGRAM_IDS: (process.env.INTERNAL_TELEGRAM_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
  // Закрытый режим. Пусто — бот открыт для всех. Если список задан,
  // всем остальным бот отвечает, что скоро откроется, и больше ничего
  // не делает и не сохраняет. Админ проходит всегда: иначе бот можно
  // закрыть и от себя.
  ALLOWED_USER_IDS: (() => {
    const ids = (process.env.ALLOWED_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (!ids.length) return [];
    const admin = required("ADMIN_TELEGRAM_ID");
    return ids.includes(admin) ? ids : [...ids, admin];
  })(),
  SUPPORT_BOT_TOKEN: process.env.SUPPORT_BOT_TOKEN ?? "",
  // Кто может привязать группу и отвечать родителям. По умолчанию —
  // админ основного бота.
  SUPPORT_ADMIN_IDS: (process.env.SUPPORT_ADMIN_IDS || required("ADMIN_TELEGRAM_ID"))
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean),
};
