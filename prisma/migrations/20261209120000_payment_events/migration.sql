-- События оплаты. Отдельным файлом от колонок заказа: Prisma выполняет
-- миграцию одной транзакцией, а Postgres не даёт пользоваться только что
-- добавленным значением enum внутри неё.
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'pay_link_shown';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'payment_succeeded';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'payment_failed_signature';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'order_canceled_unpaid';
