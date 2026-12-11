-- Экран порядка работы перед заявкой на консультацию.
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'consult_how_shown';
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'upsell_how_back';
