// Напоминание о плане.
//
// Одно на человека за весь путь. Предложение он уже видел сразу после
// разбора; это второй и последний раз, когда бот сам заговаривает о
// плане. Не ответил — значит не нужно, и третьего толчка не будет.
//
// Срок считается от показа предложения: PLAN_REMINDER_HOURS, по
// умолчанию 28 часов. Почему не 24: через сутки после разбора уходит
// вопрос «вы узнали в разборе своего малыша?», и два обращения подряд
// читались бы как настойчивость. Мало того, вопрос сам переносится —
// из-за ночного окна или лимита одного вопроса в сутки, — поэтому
// напоминание ещё и ждёт, пока вопрос не будет задан или отменён. Но не
// дольше MAX_WAIT_MS от предложения: зависший вопрос не должен хоронить
// напоминание навсегда.
//
// Планировщик, а не setTimeout: деплой случается чаще, чем раз в сутки,
// и таймер потерялся бы вместе с процессом. Все условия проверяются в
// момент отправки, а не планирования, — за сутки человек успевает и
// заказать план, и отозвать согласие.
//
// Категория MARKETING: человек план не заказывал и ни о чём не просил,
// это наша инициатива. Нет согласия на рассылку — не отправляем.
//
// Окно 10:00–21:00 по Москве общее с отложенными вопросами и
// напоминаниями об анкете (см. feedback.ts): ночью бот молчит.

import { Api } from "grammy";
import type { PlanReminder, Session } from "@prisma/client";
import { prisma } from "./prisma";
import { env } from "./env";
import { texts, formatPrice } from "./texts";
import { sendStatic } from "./send";
import { allowedToSend } from "./consents";
import { logEvent } from "./events";
import { isPermanentSendError, nextWindowOpening, withinWindow } from "./feedback";
import { planReminderKeyboard } from "./keyboards";
import { pendingPromo, isFree } from "./promo";

const HOUR_MS = 3_600_000;

// Потолок ожидания вопроса о разборе, от момента показа предложения.
// Двое суток: дальше напоминание теряет смысл само по себе.
const MAX_WAIT_MS = 48 * HOUR_MS;

// Заказ, сделанный в это окно после напоминания, засчитывается ему.
const ATTRIBUTION_MS = 48 * HOUR_MS;

// Заказ в любом состоянии, кроме отменённого, значит «план уже заказан».
// Отменённый не значит: по нему человек ничего не получил, и предложить
// план снова — честно.
const LIVE_ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "GENERATING",
  "DRAFT_READY",
  "SENT",
  "FAILED",
  "REFUNDED",
] as const;

// Заявка на консультацию в работе. Закрытые и потерянные не в счёт.
const LIVE_CONSULT_STATUSES = ["NEW", "CONTACTED", "PAID", "CHAT_CREATED", "DONE"] as const;

// ── Планирование ────────────────────────────────────────────────────

// Зовётся в момент показа предложения плана. Строка одна на человека:
// повторный показ (по /offer или возвратом из карточки консультации)
// срок не двигает — иначе человек, который листает карточки туда-сюда,
// отодвигал бы напоминание сам от себя.
export async function schedulePlanReminder(telegramId: bigint, attempt: number): Promise<void> {
  try {
    const existing = await prisma.planReminder.findUnique({ where: { telegramId } });
    if (existing) return;

    const now = new Date();
    await prisma.planReminder.create({
      data: {
        telegramId,
        attempt,
        offerShownAt: now,
        scheduledAt: new Date(now.getTime() + env.PLAN_REMINDER_HOURS * HOUR_MS),
      },
    });
  } catch (error) {
    console.error(`Не удалось запланировать напоминание о плане для #${telegramId}:`, error);
  }
}

// Останавливает напоминание насовсем. Зовётся и из планировщика, и
// снаружи — например, когда человек заказал план: ждать до срока, чтобы
// там проверить то же самое, незачем.
export async function stopPlanReminder(telegramId: bigint, reason: string): Promise<void> {
  try {
    await prisma.planReminder.updateMany({
      where: { telegramId, sentAt: null, stoppedReason: null },
      data: { scheduledAt: null, stoppedReason: reason },
    });
  } catch (error) {
    console.error(`Не удалось остановить напоминание о плане у #${telegramId}:`, error);
  }
}

// ── Засчитывание заказа ─────────────────────────────────────────────

// Заказ сделан вскоре после напоминания — записываем это отдельным
// событием. Считается по факту создания заказа, а не оплаты: кнопку
// нажали в ответ на напоминание, и это и есть его результат.
export async function notePlanOrderAfterReminder(telegramId: bigint): Promise<void> {
  try {
    const row = await prisma.planReminder.findUnique({ where: { telegramId } });
    if (!row?.sentAt) return;
    if (Date.now() - row.sentAt.getTime() > ATTRIBUTION_MS) return;

    await logEvent(telegramId, "plan_order_after_reminder");
  } catch (error) {
    console.error(`Не удалось засчитать заказ напоминанию у #${telegramId}:`, error);
  }
}

// ── Планировщик ─────────────────────────────────────────────────────

const TICK_MS = 60 * 1000;

export function startPlanReminderScheduler(api: Api) {
  setInterval(() => {
    void sendDuePlanReminders(api).catch((error) =>
      console.error("Не удалось разослать напоминания о плане:", error)
    );
  }, TICK_MS);
}

type Verdict =
  | { kind: "send" }
  | { kind: "defer"; until: Date }
  | { kind: "stop"; reason: string };

async function decide(row: PlanReminder, session: Session | null): Promise<Verdict> {
  if (!session) return { kind: "stop", reason: "нет сессии" };

  // Начал анкету заново: напоминать о плане по прошлому разбору нельзя —
  // предложение по новому придёт своим чередом.
  if (session.attempt !== row.attempt) {
    return { kind: "stop", reason: "начал анкету заново" };
  }

  const order = await prisma.order.findFirst({
    where: { telegramId: row.telegramId, status: { in: [...LIVE_ORDER_STATUSES] } },
    select: { id: true },
  });
  if (order) return { kind: "stop", reason: "план уже заказан" };

  const consult = await prisma.consultRequest.findFirst({
    where: { telegramId: row.telegramId, status: { in: [...LIVE_CONSULT_STATUSES] } },
    select: { id: true },
  });
  if (consult) return { kind: "stop", reason: "оставил заявку на консультацию" };

  // «Пока не нужно» — это прямой ответ на предложение. Человек сказал
  // нет; напоминать ему о том же через сутки значило бы не услышать.
  const declined = await prisma.offerEvent.findFirst({
    where: {
      telegramId: row.telegramId,
      type: { in: ["plan_offer_declined", "offer_declined"] },
    },
    select: { id: true },
  });
  if (declined) return { kind: "stop", reason: "нажал «Пока не нужно»" };

  const now = new Date();

  // Ждём вопрос о разборе: он уходит через сутки после разбора, и два
  // обращения подряд нам не нужны. Потолок — двое суток от предложения.
  if (now.getTime() - row.offerShownAt.getTime() < MAX_WAIT_MS) {
    const feedback = await prisma.analysisFeedback.findUnique({
      where: { telegramId: row.telegramId },
      select: { askedAt: true, skipReason: true },
    });
    if (feedback && !feedback.askedAt && !feedback.skipReason) {
      return { kind: "defer", until: new Date(now.getTime() + HOUR_MS) };
    }
  }

  if (!withinWindow(now)) return { kind: "defer", until: nextWindowOpening(now) };

  return { kind: "send" };
}

export async function sendDuePlanReminders(api: Api) {
  const due = await prisma.planReminder.findMany({
    where: { sentAt: null, stoppedReason: null, scheduledAt: { lte: new Date() } },
    orderBy: { scheduledAt: "asc" },
    take: 20,
  });

  for (const row of due) {
    try {
      const session = await prisma.session.findUnique({ where: { telegramId: row.telegramId } });
      const verdict = await decide(row, session);

      if (verdict.kind === "stop") {
        await logEvent(row.telegramId, "plan_reminder_suppressed", { source: verdict.reason });
        await stopPlanReminder(row.telegramId, verdict.reason);
        continue;
      }
      if (verdict.kind === "defer") {
        await prisma.planReminder.update({
          where: { id: row.id },
          data: { scheduledAt: verdict.until },
        });
        continue;
      }

      // Согласие проверяем последним: allowedToSend сама пишет отметку о
      // подавленном сообщении, и делать её для человека, которому мы и
      // так не стали бы писать, незачем.
      if (!(await allowedToSend(row.telegramId, "MARKETING", "plan_reminder"))) {
        const reason = "нет согласия на рассылку";
        await logEvent(row.telegramId, "plan_reminder_suppressed", { source: reason });
        await stopPlanReminder(row.telegramId, reason);
        continue;
      }

      await deliver(api, row, session!);
    } catch (error) {
      console.error(`Не удалось напомнить о плане #${row.telegramId}:`, error);
      // Человек остановил бота: стучаться в закрытую дверь каждую минуту
      // бессмысленно.
      if (isPermanentSendError(error)) {
        await stopPlanReminder(row.telegramId, "родитель остановил бота");
      }
    }
  }
}

async function deliver(api: Api, row: PlanReminder, session: Session) {
  // Промокод, введённый до заказа, напоминание не отменяет — но цену в
  // нём показывает уже со скидкой: человек код ввёл, и видеть полную
  // цену ему теперь незачем.
  const promo = await pendingPromo(session);
  const price = promo ? formatPrice(promo.priceRub) : formatPrice(env.PDF_PRICE_RUB);

  await sendStatic(api, session.chatId, texts.planReminder, {
    reply_markup: planReminderKeyboard(price, promo ? { free: isFree(promo.promo) } : undefined),
  });

  await prisma.planReminder.update({
    where: { id: row.id },
    data: { sentAt: new Date(), scheduledAt: null },
  });
  await logEvent(row.telegramId, "plan_reminder_sent", { attempt: row.attempt });
}
