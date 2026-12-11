-- Промокоды на план в PDF: новые значения существующих перечислений.
ALTER TYPE "Stage" ADD VALUE IF NOT EXISTS 'PROMO_INPUT';
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'PROMO';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'promo_entered';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'promo_order_created';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'promo_order_paid';
