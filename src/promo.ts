// Промокоды на персональный план. Здесь — проверка кода и расчёт цены:
// всё, что решает, действует ли код и сколько человек заплатит. Сам
// ввод и заказ по коду живут в движке.
//
// Промокоды действуют только на план в PDF. Консультаций они не
// касаются: там цена и скидка считаются своим путём (см. upsell.ts).
import type { PromoCode } from "@prisma/client";
import { prisma } from "./prisma";
import { env } from "./env";

// Ввод родителя: пробелы по краям убираем, регистр не важен, в базе код
// лежит в верхнем регистре.
export function normalizeCode(input: string): string {
  return input.trim().toUpperCase();
}

// Длинный текст промокодом быть не может: это ответ анкеты, вопрос или
// пересланное сообщение. Отсекаем до обращения к базе — и попытка не
// тратит запрос.
export const MAX_CODE_LENGTH = 32;

// Больше пяти неудачных попыток в час — просим подождать. Считаем по
// событиям: отдельная таблица счётчиков ради этого не нужна.
export const MAX_PROMO_ATTEMPTS_PER_HOUR = 5;

export type PromoFailure = "not_found" | "expired" | "limit" | "already_used";
export type PromoResult = "ok" | PromoFailure;

export type PromoCheck =
  | { ok: true; promo: PromoCode; priceRub: number; basePriceRub: number }
  | { ok: false; reason: PromoFailure; code?: string };

// Цена без скидки — всегда текущая цена плана. Её же записываем в
// заказ: по заказу должно быть видно, с чего считали скидку.
export function basePriceRub(): number {
  return env.PDF_PRICE_RUB;
}

// FREE — ноль. PERCENT — процент от цены плана, округление вниз до
// рубля: 990 ₽ со скидкой 50% — это 495 ₽.
export function promoPriceRub(promo: PromoCode, base: number = basePriceRub()): number {
  if (promo.type === "FREE") return 0;
  const percent = promo.percent ?? 0;
  return Math.floor((base * (100 - percent)) / 100);
}

// Процент вне 1–99 — испорченная запись в базе: со 100% человек получил
// бы план бесплатно по коду со скидкой, с нулём — без скидки вообще.
// Такой код считаем ненайденным и говорим об этом в логи.
function percentIsSane(promo: PromoCode): boolean {
  if (promo.type !== "PERCENT") return true;
  const percent = promo.percent;
  if (percent === null || percent === undefined || percent < 1 || percent > 99) {
    console.error(`Промокод ${promo.code}: процент ${percent} вне 1–99, код не применяется.`);
    return false;
  }
  return true;
}

// Использованием считается заказ по коду: у FREE он создаётся сразу
// оплаченным, у PERCENT использование засчитывается после оплаты.
// Поэтому в лимит идут только строки с usedAt.
export async function usedCount(promoCodeId: number): Promise<number> {
  return prisma.promoRedemption.count({
    where: { promoCodeId, usedAt: { not: null } },
  });
}

// Проверяет код целиком: существует, включён, не истёк, этот человек им
// ещё не пользовался, лимит не исчерпан. Возвращает и цену, чтобы
// вызывающему не пришлось считать её второй раз.
export async function checkPromo(telegramId: bigint, raw: string): Promise<PromoCheck> {
  const code = normalizeCode(raw);
  if (!code || code.length > MAX_CODE_LENGTH) return { ok: false, reason: "not_found" };

  const promo = await prisma.promoCode.findUnique({ where: { code } });
  // Выключенный код для родителя — то же, что несуществующий: причину
  // выключения ему знать незачем.
  if (!promo || !promo.active || !percentIsSane(promo)) {
    return { ok: false, reason: "not_found" };
  }

  if (promo.validUntil && promo.validUntil.getTime() <= Date.now()) {
    return { ok: false, reason: "expired", code: promo.code };
  }

  // «Вы уже использовали» важнее «код закончился»: человеку нужно
  // знать, что дело в нём, а не в чужих заказах.
  const mine = await prisma.promoRedemption.findUnique({
    where: { promoCodeId_telegramId: { promoCodeId: promo.id, telegramId } },
  });
  if (mine?.usedAt) return { ok: false, reason: "already_used", code: promo.code };

  if (promo.maxUses !== null && (await usedCount(promo.id)) >= promo.maxUses) {
    return { ok: false, reason: "limit", code: promo.code };
  }

  const base = basePriceRub();
  return { ok: true, promo, priceRub: promoPriceRub(promo, base), basePriceRub: base };
}

// Проверка по уже известному коду: карточка плана показывает цену по
// сохранённому промокоду, и к моменту возврата к ней код мог истечь или
// исчерпаться.
export async function checkSavedPromo(
  telegramId: bigint,
  promoCodeId: number
): Promise<PromoCheck> {
  const promo = await prisma.promoCode.findUnique({ where: { id: promoCodeId } });
  if (!promo) return { ok: false, reason: "not_found" };
  return checkPromo(telegramId, promo.code);
}

// Код принят: запоминаем его у человека и отмечаем, что он его взял.
// usedAt не ставим — использованием считается заказ, а его ещё нет.
//
// Один заказ — один код: новый введённый код заменяет сохранённый, а
// повторный ввод того же кода обновляет ту же строку, а не создаёт
// вторую (на паре «код + человек» стоит уникальность).
export async function applyPromo(telegramId: bigint, promo: PromoCode): Promise<void> {
  await prisma.promoRedemption.upsert({
    where: { promoCodeId_telegramId: { promoCodeId: promo.id, telegramId } },
    create: { promoCodeId: promo.id, telegramId },
    update: { appliedAt: new Date() },
  });
  await prisma.session.update({
    where: { telegramId },
    data: { pendingPromoCodeId: promo.id },
  });
}

export async function clearPendingPromo(telegramId: bigint): Promise<void> {
  await prisma.session.update({
    where: { telegramId },
    data: { pendingPromoCodeId: null },
  });
}

// Код, сохранённый у человека, если он всё ещё действует. Перестал
// действовать — забываем его и возвращаем null: карточка покажет
// обычную цену, и сообщать об этом отдельно не нужно.
export async function pendingPromo(session: {
  telegramId: bigint;
  pendingPromoCodeId: number | null;
}): Promise<Extract<PromoCheck, { ok: true }> | null> {
  if (!session.pendingPromoCodeId) return null;
  const check = await checkSavedPromo(session.telegramId, session.pendingPromoCodeId);
  if (check.ok) return check;
  await clearPendingPromo(session.telegramId);
  return null;
}

export function isFree(promo: PromoCode): boolean {
  return promo.type === "FREE";
}

// Что пишем в source события promo_entered: код и чем кончилась
// попытка. Разбирать обратно это тоже нужно — в статистике и в счётчике
// попыток, поэтому формат один и живёт здесь.
export function promoEventSource(code: string, result: PromoResult): string {
  return `${normalizeCode(code)}:${result}`;
}

export function promoEventResult(source: string | null): PromoResult | null {
  const result = source?.split(":")[1];
  return result === "ok" ||
    result === "not_found" ||
    result === "expired" ||
    result === "limit" ||
    result === "already_used"
    ? result
    : null;
}

// Сколько неудачных попыток человек сделал за последний час. Строк тут
// единицы, поэтому фильтруем в коде: условие «source не кончается на
// :ok» в запросе читалось бы хуже, чем считается здесь.
export async function failedPromoAttemptsLastHour(telegramId: bigint): Promise<number> {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const rows = await prisma.offerEvent.findMany({
    where: { telegramId, type: "promo_entered", createdAt: { gte: since } },
    select: { source: true },
  });
  return rows.filter((row) => promoEventResult(row.source) !== "ok").length;
}
