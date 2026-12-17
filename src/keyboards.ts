import { InlineKeyboard, Keyboard } from "grammy";

// Одна кнопка на строку — так же, как было сделано в Make.
// callback_data = сам текст варианта (варианты в анкете короткие,
// лимит Telegram в 64 байта не превышается).
export function singleChoiceKeyboard(options: string[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const option of options) {
    kb.text(option, option).row();
  }
  return kb;
}

// Для multi_choice: у уже выбранных вариантов спереди галочка ✅.
// "Готово" никогда не помечается галочкой.
export function multiChoiceKeyboard(options: string[], selected: string[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const option of options) {
    const isDone = option === "Готово";
    const label = !isDone && selected.includes(option) ? `✅ ${option}` : option;
    kb.text(label, option).row();
  }
  return kb;
}

// ── Согласия в онбординге ───────────────────────────────────────────
//
// Подписи кнопок уходят в журнал как есть: по записи должно быть видно,
// на что именно нажал человек. Менять их — значит менять то, что увидит
// проверяющая сторона в старых записях, поэтому они вынесены в
// константы и берутся отсюда и кодом, и журналом.

// ── Приветствие ─────────────────────────────────────────────────────
//
// Два шага: первое сообщение знакомит и ведёт ко второму, второе
// отвечает «что вы получите» и уже предлагает начать.

// Приветствие ведёт сразу к анкете, а «Как я работаю» — на экран трёх
// шагов. Оба callback прежние: под старыми сообщениями в чатах висят
// кнопки с теми же данными, и они должны вести туда же, куда новые.
export function welcomeKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Получить разбор", "start")
    .row()
    .text("Пример разбора", "example_welcome")
    .row()
    .text("Как я работаю", "how_it_works");
}

// «Мой подход» — единственная новая кнопка онбординга: прежний
// how_it_works занят экраном трёх шагов.
//
// Тому, кто пример уже открывал, второй раз его не предлагаем: человек
// пришёл сюда как раз из примера, и повторная кнопка уводила бы его по
// кругу. На первом экране кнопка остаётся всегда — там она часть
// первого знакомства.
export function stepsKeyboard(seenExample = false): InlineKeyboard {
  const keyboard = new InlineKeyboard().text("Начать", "start").row();
  if (!seenExample) keyboard.text("Пример разбора", "example_steps").row();
  return keyboard.text("Мой подход", "my_approach");
}

// Не в основном пути с 27.10.2026, см. texts.welcomeValue.
export function welcomeValueKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Начать", "start").row().text("Как я работаю", "how_it_works");
}

// ── Меню (/menu) ────────────────────────────────────────────────────

// Кнопки по одной в строке: подписи длинные, и в два столбца Telegram
// обрезал бы их на узком экране.
//
// Пятая кнопка — возврат к анкете — появляется только посреди анкеты.
// Решает это движок: он один знает, есть ли вопрос, к которому можно
// вернуться.
export function menuKeyboard(withBack = false): InlineKeyboard {
  const keyboard = new InlineKeyboard();

  // Возврат к анкете первой кнопкой: человек, открывший меню посреди
  // анкеты, чаще всего хочет именно вернуться, а не читать документы.
  if (withBack) keyboard.text(BACK_TO_QUIZ, "menu_back").row();

  return keyboard
    .text("Начать бот заново", "menu_restart")
    .row()
    .text("Пример готового разбора", "menu_example")
    .row()
    .text("Поддержка", "menu_support")
    .row()
    .text("Документы", "menu_docs")
    .row()
    .text("О Дрёмиусе и команде", "menu_team");
}

export const RESTART_YES = "Да, начать заново";
export const RESTART_NO = "Нет, вернуться";

export function restartConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(RESTART_YES, "restart_yes")
    .row()
    .text(RESTART_NO, "restart_no");
}

// Подпись одна на две клавиатуры: эта кнопка встаёт и отдельно, и
// рядом со ссылкой в поддержку. Константой — чтобы не разъехались.
export const BACK_TO_QUIZ = "Вернуться к анкете";

// Возврат к прерванному шагу. Появляется только у тех, от кого бот
// чего-то ждёт: человеку, который всё прошёл, возвращаться некуда.
export function backToQuizKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text(BACK_TO_QUIZ, "menu_back");
}

export const BACK_TO_MENU = "Вернуться к меню";

// Клавиатура раздела меню: «Поддержка», «Документы», «О Дрёмиусе и
// команде». Возврат к меню первым — это шаг назад оттуда, где человек
// стоит; анкета ниже, она уводит дальше и появляется, только если идёт.
//
// Подпись «Продолжить анкету», а не «Вернуться к анкете»: из раздела
// человек возвращается не в меню, из которого пришёл, а сразу к
// вопросу, и «вернуться» тут обещало бы шаг назад. В самом меню
// подпись прежняя.
export function menuSectionKeyboard(withBack: boolean): InlineKeyboard {
  const keyboard = new InlineKeyboard().text(BACK_TO_MENU, "menu_root");
  return withBack ? keyboard.row().text(QUIZ_CONTINUE, "menu_back") : keyboard;
}

// Кнопка-ссылка в бот поддержки. Параметр src_menu доезжает до карточки
// обращения: по нему видно, что человек пришёл из меню.
//
// Возврат к анкете кладём в ту же клавиатуру, а не отдельным
// сообщением: двух клавиатур на одном сообщении Telegram не покажет, а
// лишнее сообщение ради одной кнопки — шум.
export function supportLinkKeyboard(botUsername: string, withBack = false): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .url("Написать в поддержку", `https://t.me/${botUsername}?start=src_menu`)
    .row()
    .text(BACK_TO_MENU, "menu_root");
  return withBack ? keyboard.row().text(BACK_TO_QUIZ, "menu_back") : keyboard;
}

// ── Напоминания о незаконченной анкете ──────────────────────────────

export const QUIZ_CONTINUE = "Продолжить анкету";

// Первое напоминание: одна кнопка.
export function quizReminder1Keyboard(): InlineKeyboard {
  return new InlineKeyboard().text(QUIZ_CONTINUE, "quiz_continue");
}

// Второе: плюс ссылка в поддержку, если бот поддержки задан. Параметр
// src_quiz_reminder доезжает до карточки обращения — по нему видно, что
// человек пришёл из напоминания, а не из меню.
export function quizReminder2Keyboard(botUsername: string): InlineKeyboard {
  const keyboard = new InlineKeyboard().text(QUIZ_CONTINUE, "quiz_continue");
  if (!botUsername) return keyboard;
  return keyboard
    .row()
    .url("Написать в поддержку", `https://t.me/${botUsername}?start=src_quiz_reminder`);
}

// ── Управление согласиями (/data) ───────────────────────────────────
//
// Подписи кнопок уходят в журнал как есть, поэтому живут константами.

export const DATA_UNSUBSCRIBE = "Отписаться от рассылки";
export const DATA_SUBSCRIBE = "Подписаться на рассылку";
export const DATA_REVOKE_PD = "Отозвать согласие на обработку данных";
export const DATA_REVOKE_YES = "Да, отозвать";
export const DATA_REVOKE_NO = "Отмена";

// Показываем только применимые кнопки: подписанному незачем видеть
// «подписаться», а тому, кто уже отозвал согласие, — «отозвать».
export function dataKeyboard(options: {
  canSubscribe: boolean;
  canUnsubscribe: boolean;
  canRevokePd: boolean;
}): InlineKeyboard | undefined {
  const kb = new InlineKeyboard();
  let empty = true;

  if (options.canUnsubscribe) {
    kb.text(DATA_UNSUBSCRIBE, "data_unsubscribe").row();
    empty = false;
  }
  if (options.canSubscribe) {
    kb.text(DATA_SUBSCRIBE, "data_subscribe").row();
    empty = false;
  }
  if (options.canRevokePd) {
    kb.text(DATA_REVOKE_PD, "data_revoke_pd").row();
    empty = false;
  }

  return empty ? undefined : kb;
}

export function pdRevokeConfirmKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(DATA_REVOKE_YES, "data_revoke_yes")
    .row()
    .text(DATA_REVOKE_NO, "data_revoke_no");
}

// «Как я работаю». Клавиатура здесь, а не в движке: тот же экран
// собирался в трёх местах — при переходе, при повторе и при вводе
// текста вместо нажатия, — и кнопка расходилась между ними.
export function howItWorksKeyboard(seenExample = false): InlineKeyboard {
  const keyboard = new InlineKeyboard().text("Начать", "start");
  if (!seenExample) keyboard.row().text("Пример разбора", "example_how_it_works");
  return keyboard;
}

// Под финальным сообщением примера и под примером плана. Источник в
// callback_data: по нему видно, откуда человек пошёл дальше. Данные
// прежние и у переименованных кнопок: под старыми сообщениями в чатах
// висят те же callback, и вести они должны туда же, куда новые.
//
// «Больше о Дрёме» открывает экран трёх шагов, а не «Как я работаю»:
// из примера логичнее вернуться к тому, как устроен весь путь.
// «Больше о Дрёме» ведёт на экран трёх шагов, поэтому тому, кто его уже
// видел, кнопка не показывается: она увела бы его туда, откуда он
// пришёл.
export function exampleFinalKeyboard(seenSteps = false): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text("Получить разбор", "example_cta_final")
    .row()
    .text("Пример персонального плана", "example_plan_final");
  if (!seenSteps) kb.row().text("Больше о Дрёме", "example_hiw_final");
  return kb;
}

export function examplePlanKeyboard(seenSteps = false): InlineKeyboard {
  const kb = new InlineKeyboard().text("Получить разбор", "example_cta_plan");
  if (!seenSteps) kb.row().text("Больше о Дрёме", "example_hiw_plan");
  return kb;
}

export const HEALTH_OK = "Подтверждаю, ничего из этого";
export const HEALTH_STOP = "Есть что-то из списка";

// Первый экран условий: только «Продолжить». Подтверждение о здоровье —
// на втором, отдельным действием: так видно, что человек подтвердил
// именно список, а не пролистал всё одним нажатием.
export function termsIntroKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Продолжить", "terms_continue");
}

export function healthScreenKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(HEALTH_OK, "health_ok")
    .row()
    .text(HEALTH_STOP, "health_stop");
}

// Единственная кнопка в ветке «не подходит». Ни офферов, ни покупок
// здесь нет и быть не должно: человеку только что сказали, что разбор
// подготовить не получится.
export function healthGuideKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Прислать гайд", "health_guide");
}

export const PD_CONSENT_YES = "Даю согласие";
export const PD_CONSENT_NO = "Не сейчас";
export const MARKETING_YES = "Да, присылайте";
export const MARKETING_NO = "Нет, спасибо";

export function pdConsentKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(PD_CONSENT_YES, "pd_consent_yes")
    .row()
    .text(PD_CONSENT_NO, "pd_consent_no");
}

export function marketingConsentKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(MARKETING_YES, "marketing_yes")
    .row()
    .text(MARKETING_NO, "marketing_no");
}

// Экран итоговой анкеты в конце: подтвердить или пойти править ответы.
export function summaryKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Всё верно, подтверждаю", "summary_confirm")
    .row()
    .text("Внести изменения", "summary_edit");
}

// «Хотите поправить что-то ещё?» после правки одного ответа.
export function editMoreKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Да, поправить ещё", "edit_more_yes")
    .row()
    .text("Нет, это всё", "edit_more_no");
}

// ── Отложенные вопросы обратной связи ───────────────────────────────
//
// Подписи кнопок уходят в журнал событий и в админку, поэтому живут
// константами: по ним потом собирается статистика.

export const ANALYSIS_RATINGS = [
  { label: "Да, очень похоже", data: "afb_yes" },
  { label: "Отчасти", data: "afb_partly" },
  { label: "Не совсем", data: "afb_no" },
] as const;

export const PDF_RESULTS = [
  { label: "Стало лучше", data: "pfb_better" },
  { label: "Без изменений", data: "pfb_same" },
  { label: "Стало хуже", data: "pfb_worse" },
  { label: "Пока не начали", data: "pfb_not_started" },
] as const;

export const FEEDBACK_SKIP = "Пропустить";

// По одной в строке: варианты длинные, в ряд не помещаются.
export function analysisFeedbackKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const r of ANALYSIS_RATINGS) kb.text(r.label, r.data).row();
  return kb;
}

// В два ряда по две: подписи короткие, и так их видно целиком.
export function pdfResultKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(PDF_RESULTS[0].label, PDF_RESULTS[0].data)
    .text(PDF_RESULTS[1].label, PDF_RESULTS[1].data)
    .row()
    .text(PDF_RESULTS[2].label, PDF_RESULTS[2].data)
    .text(PDF_RESULTS[3].label, PDF_RESULTS[3].data);
}

// Оценка плана: цифры в один ряд, как в CSAT. Подписи «😕» и «😊» по
// краям стоят в самом тексте вопроса, а не на кнопках: на кнопке эмодзи
// рядом с цифрой читается хуже.
export function pdfRatingKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (let i = 1; i <= 5; i++) kb.text(String(i), `prt_${i}`);
  return kb;
}

export function feedbackSkipKeyboard(kind: "afb" | "pfb" | "prt"): InlineKeyboard {
  return new InlineKeyboard().text(FEEDBACK_SKIP, `${kind}_skip`);
}

export function csatKeyboard(): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (let i = 1; i <= 5; i++) {
    kb.text(String(i), `csat_${i}`);
  }
  return kb;
}

// ── Оффер: выбор формата и карточки продуктов ───────────────────────
//
// Все callback_data начинаются с offer_ — такие нажатия разбираются до
// стадий сессии (см. handleIncoming), чтобы кнопки под старыми
// сообщениями в истории чата не умирали.

// Сообщение «Выбор»: два продукта и отказ.
export function offerChoiceKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("📄 Подробнее о плане", "offer_pdf_details")
    .row()
    .text("💬 Подробнее о консультации", "offer_consult_details")
    .row()
    .text("Пока не нужно", "offer_decline");
}

// Карточка плана. Подменяет текст сообщения «Выбор», поэтому «← Назад»
// возвращает его на место.
// Карточка плана. С применённым промокодом кнопка покупки называется
// по цене со скидкой (а по FREE — «Получить план»), и кнопки ввода кода
// уже нет: код один на заказ, а заменить его можно, введя новый.
// Кнопку ввода кода показывает вызывающий: пока ввод не подключён, её
// быть не должно — кнопка, которая ничего не делает, хуже её
// отсутствия.
export function offerPdfCardKeyboard(
  price: string,
  promo?: { free: boolean },
  canEnterPromo = false
): InlineKeyboard {
  const keyboard = new InlineKeyboard().text(buyLabel(price, promo?.free), "offer_buy").row();
  if (!promo && canEnterPromo) keyboard.text(PROMO_BUTTON, "offer_promo").row();
  return keyboard
    .text("Посмотреть пример плана", "offer_example")
    .row()
    .text("← Назад", "offer_back");
}

export const PROMO_BUTTON = "🎁 У меня есть промокод";

// Подпись кнопки заказа. По бесплатному коду платить нечего, поэтому и
// «Купить» в ней нет.
export function buyLabel(price: string, free?: boolean): string {
  return free ? "Получить план" : `Купить за ${price} ₽`;
}

// Предложение плана сразу после разбора. Пять кнопок по одной в строке:
// на телефоне две в ряд обрезаются, а читать их приходится в тот момент,
// когда человек только дочитал разбор.
//
// Без промокода кнопка покупки называется «Получить план за N ₽», а не
// «Купить»: в этом сообщении план ещё ни разу не назван товаром, и
// «Купить» здесь звучит резче, чем нужно. С применённым промокодом
// подпись та же, что в карточке плана, — там правила цены общие.
export function planOfferKeyboard(price: string, promo?: { free: boolean }): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .text(promo ? buyLabel(price, promo.free) : `Получить план за ${price} ₽`, "offer_plan_buy")
    .row()
    .text("Посмотреть пример плана", "offer_plan_example")
    .row();

  if (!promo) keyboard.text(PROMO_BUTTON, "offer_plan_promo").row();

  return keyboard
    .text("💬 Консультация со специалистом", "offer_plan_consult")
    .row()
    .text("Пока не нужно", "offer_plan_decline");
}

// Кнопки напоминания о плане. Консультации и «Пока не нужно» здесь нет:
// отказ в напоминании предлагать незачем — не ответил, значит не нужно,
// и больше мы не напоминаем. У кнопки покупки свой адрес, чтобы в
// статистике было видно, сколько заказов принесло именно напоминание.
export function planReminderKeyboard(price: string, promo?: { free: boolean }): InlineKeyboard {
  const keyboard = new InlineKeyboard()
    .text(promo ? buyLabel(price, promo.free) : `Получить план за ${price} ₽`, "offer_reminder_buy")
    .row()
    .text("Посмотреть пример плана", "offer_plan_example");

  if (!promo) keyboard.row().text(PROMO_BUTTON, "offer_plan_promo");

  return keyboard;
}

// ── Промокод ────────────────────────────────────────────────────────

// Ждём код одним сообщением. «Отмена» возвращает туда, откуда пришли.
export function promoAskKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Отмена", "promo_cancel");
}

// Код не подошёл по написанию — можно попробовать снова.
export function promoRetryKeyboard(): InlineKeyboard {
  return promoAskKeyboard();
}

// Код кончился или истёк: пробовать нечего, остаётся обычная цена.
export function promoFallbackKeyboard(price: string): InlineKeyboard {
  return new InlineKeyboard().text(buyLabel(price), "offer_buy");
}

// Код принят: сразу к заказу по новой цене.
export function promoAppliedKeyboard(price: string, free: boolean): InlineKeyboard {
  return new InlineKeyboard().text(buyLabel(price, free), "offer_buy");
}

// Кнопка-ссылка на страницу оплаты. Не callback: нажатие должно
// открывать Робокассу, а не возвращаться в бот.
export function paymentKeyboard(price: string, url: string, withPromo = false): InlineKeyboard {
  const keyboard = new InlineKeyboard().url(`Оплатить ${price} ₽`, url);
  if (withPromo) keyboard.row().text(PROMO_BUTTON, "offer_promo");
  return keyboard;
}

// Карточка консультации. Имени специалиста на кнопке нет намеренно:
// оно живёт в тексте карточки, а кнопка остаётся про формат услуги.
export function offerConsultCardKeyboard(price: string, back = "offer_back"): InlineKeyboard {
  return new InlineKeyboard()
    .text("Оставить заявку", "offer_consult_how")
    .row()
    .text("← Назад", back);
}

// ── Предложение консультации после покупки плана ────────────────────
//
// Свой префикс upsell_, и эти нажатия тоже разбираются до стадий: к
// моменту, когда предложение приходит, родитель обычно уже прошёл CSAT
// и находится в стадии, где кнопок никто не ждёт.

export function upsellOfferKeyboard(price: string): InlineKeyboard {
  return new InlineKeyboard()
    .text("💬 Подробнее о консультации", "upsell_details")
    .row()
    .text(`Оставить заявку за ${price} ₽`, "upsell_request")
    .row()
    .text("Пока не нужно", "upsell_decline");
}

export function upsellCardKeyboard(price: string): InlineKeyboard {
  return new InlineKeyboard()
    .text(`Оставить заявку за ${price} ₽`, "upsell_how")
    .row()
    .text("← Назад", "upsell_back");
}

// Скидка кончилась — записаться можно, но уже по обычной цене. Кнопка
// намеренно ведёт в тот же обработчик, что и основной оффер: это и есть
// обычная запись, дублировать её незачем.
// Срок скидки вышел: заявку можно оставить по обычной цене, и цены
// на кнопке нет — она уже названа в карточке.
export function upsellExpiredKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Оставить заявку", "offer_consult_how");
}

// Порядок работы перед заявкой. Заявка создаётся только по первой
// кнопке: «Назад» убирает это сообщение, а карточка с кнопками
// остаётся выше в чате. Префиксы разные, потому что до стадий кнопки
// разбираются по ним: offer_ — основной оффер, upsell_ — скидка.
export function consultHowKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Отлично, мне подходит", "offer_consult_request")
    .row()
    .text("← Назад", "offer_consult_how_back");
}

export function upsellHowKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("Отлично, мне подходит", "upsell_request")
    .row()
    .text("← Назад", "upsell_how_back");
}

// Сообщение вслед за примером плана: только кнопка покупки.
export function exampleFollowupKeyboard(price: string): InlineKeyboard {
  return new InlineKeyboard().text(`Купить за ${price} ₽`, "offer_buy");
}

// Согласие на передачу контакта специалисту. Это reply-клавиатура, а не
// inline: иначе Telegram не даст кнопку, которая присылает контакт.
// Нажатие на вторую кнопку приходит обычным текстовым сообщением с её
// подписью — поэтому подпись вынесена в константу и сверяется с текстом.
export const CONSULT_CANCEL_BUTTON = "Отменить заявку";

// Шаг «что хотите обсудить»: можно пропустить.
export function consultRequestKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("Пропустить", "consult_request_skip");
}

// Путь один — «Поделиться контактом»: дальше пишет команда. Вторая
// кнопка не альтернатива, а выход: она закрывает заявку.
export function consultConsentKeyboard(): Keyboard {
  return new Keyboard()
    .requestContact("Поделиться контактом")
    .row()
    .text(CONSULT_CANCEL_BUTTON)
    .resized()
    .oneTime();
}
