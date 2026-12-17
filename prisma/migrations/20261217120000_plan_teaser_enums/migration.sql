-- Значения перечислений отдельным файлом от их использования: Postgres
-- не даёт использовать новое значение enum в той же транзакции, где оно
-- добавлено, а каждая миграция Prisma выполняется одной транзакцией.

-- Чем кончился вызов «Пункты плана».
CREATE TYPE "PlanTeaserStatus" AS ENUM ('OK', 'FALLBACK_TIMEOUT', 'FALLBACK_INVALID', 'FALLBACK_ERROR');

-- Итог вызова попадает в журнал событий: по нему в /stats видно, какая
-- доля предложений ушла с пунктами, а какая с запасным текстом.
ALTER TYPE "OfferEventType" ADD VALUE IF NOT EXISTS 'plan_teaser_result';
