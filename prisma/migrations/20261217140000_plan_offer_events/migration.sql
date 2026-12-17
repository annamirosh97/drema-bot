-- События предложения плана. Отдельным файлом от использования: Postgres
-- не даёт использовать новое значение enum в той же транзакции.
--
-- Старые offer_shown / buy_clicked / offer_declined не трогаем: по ним
-- считается воронка «Выбора», и она остаётся для истории.
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_shown';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_buy_clicked';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_example';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_promo';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_consult';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_offer_declined';
