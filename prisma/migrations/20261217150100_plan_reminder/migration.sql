-- Напоминание о плане: одно на человека за весь путь.
CREATE TABLE IF NOT EXISTS "PlanReminder" (
  "id"            SERIAL       PRIMARY KEY,
  "telegramId"    BIGINT       NOT NULL,
  "attempt"       INTEGER      NOT NULL,
  "offerShownAt"  TIMESTAMP(3) NOT NULL,
  "scheduledAt"   TIMESTAMP(3),
  "sentAt"        TIMESTAMP(3),
  "stoppedReason" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlanReminder_telegramId_key" ON "PlanReminder"("telegramId");
CREATE INDEX IF NOT EXISTS "PlanReminder_scheduledAt_idx" ON "PlanReminder"("scheduledAt");
