// Заказы, которые так и не оплатили.
//
// Через ROBOKASSA_UNPAID_DAYS суток заказ в PENDING_PAYMENT отменяется.
// Родителю не пишем: он сам решил не платить, и напоминание об этом —
// уже реклама, на которую он не подписывался.
//
// Отмена не мешает заплатить позже: уведомление по отменённому заказу
// всё равно переводит его в оплаченный, деньги есть деньги. Смысл
// отмены в другом — освободить человеку кнопку «Купить». Пока заказ
// висит в ожидании, повторное нажатие возвращает ту же ссылку, а после
// отмены создаётся новый заказ с новым номером.

import { prisma } from "../prisma";
import { env } from "../env";
import { logEvent } from "../events";

const TICK_MS = 60 * 60 * 1000;

export async function cancelUnpaidOrders(): Promise<number> {
  const deadline = new Date(Date.now() - env.ROBOKASSA_UNPAID_DAYS * 24 * 3_600_000);

  const stale = await prisma.order.findMany({
    where: { status: "PENDING_PAYMENT", createdAt: { lte: deadline } },
    select: { id: true, telegramId: true },
    take: 50,
  });

  for (const order of stale) {
    try {
      // Через updateMany с проверкой статуса: за время цикла заказ мог
      // оплатиться, и отменять оплаченное нельзя.
      const canceled = await prisma.order.updateMany({
        where: { id: order.id, status: "PENDING_PAYMENT" },
        data: { status: "CANCELED", canceledAt: new Date() },
      });
      if (!canceled.count) continue;

      await logEvent(order.telegramId, "order_canceled_unpaid");
      console.log(`Заказ #${order.id} отменён: не оплачен за ${env.ROBOKASSA_UNPAID_DAYS} суток.`);
    } catch (error) {
      console.error(`Не удалось отменить неоплаченный заказ #${order.id}:`, error);
    }
  }

  return stale.length;
}

// Раз в час, а не раз в сутки: сутки — это ещё и «когда именно»,
// привязка к моменту запуска процесса. Проверка дешёвая, а так срок
// соблюдается с точностью до часа при любом перезапуске.
export function startUnpaidOrdersScheduler(): void {
  setInterval(() => {
    void cancelUnpaidOrders().catch((error) =>
      console.error("Не удалось проверить неоплаченные заказы:", error)
    );
  }, TICK_MS);
}
