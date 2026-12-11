-- Промокоды, их использования и связь с заказом.
CREATE TYPE "PromoType" AS ENUM ('FREE', 'PERCENT');

CREATE TABLE "PromoCode" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "type" "PromoType" NOT NULL,
    "percent" INTEGER,
    "maxUses" INTEGER,
    "validUntil" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PromoCode_code_key" ON "PromoCode"("code");
CREATE INDEX "PromoCode_code_idx" ON "PromoCode"("code");

CREATE TABLE "PromoRedemption" (
    "id" SERIAL NOT NULL,
    "promoCodeId" INTEGER NOT NULL,
    "telegramId" BIGINT NOT NULL,
    "orderId" INTEGER,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "PromoRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PromoRedemption_orderId_key" ON "PromoRedemption"("orderId");
CREATE UNIQUE INDEX "PromoRedemption_promoCodeId_telegramId_key" ON "PromoRedemption"("promoCodeId", "telegramId");
CREATE INDEX "PromoRedemption_telegramId_idx" ON "PromoRedemption"("telegramId");
CREATE INDEX "PromoRedemption_promoCodeId_usedAt_idx" ON "PromoRedemption"("promoCodeId", "usedAt");

ALTER TABLE "PromoRedemption" ADD CONSTRAINT "PromoRedemption_promoCodeId_fkey"
    FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Order" ADD COLUMN "basePriceRub" INTEGER;
ALTER TABLE "Order" ADD COLUMN "promoCodeId" INTEGER;
ALTER TABLE "Order" ADD CONSTRAINT "Order_promoCodeId_fkey"
    FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Session" ADD COLUMN "pendingPromoCodeId" INTEGER;
