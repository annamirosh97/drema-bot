-- События напоминания о плане. Отдельным файлом от таблицы: Postgres не
-- даёт использовать новое значение enum в той же транзакции, где его
-- добавили.
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_reminder_sent';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_reminder_suppressed';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_reminder_buy_clicked';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_order_after_reminder';
