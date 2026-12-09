-- Оплата персонального плана: кто подтвердил, на какую сумму и был ли
-- платёж тестовым. Новый тип создаётся здесь же — ограничение Postgres
-- касается только добавления значений в существующий enum.
CREATE TYPE "PaymentProvider" AS ENUM ('ROBOKASSA', 'MANUAL');

ALTER TABLE "Order" ADD COLUMN "paymentProvider" "PaymentProvider";
ALTER TABLE "Order" ADD COLUMN "paidAmount" INTEGER;
ALTER TABLE "Order" ADD COLUMN "isTestPayment" BOOLEAN NOT NULL DEFAULT false;
