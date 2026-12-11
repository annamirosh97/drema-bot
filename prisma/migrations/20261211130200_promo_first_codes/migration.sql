-- Первые коды. 10.01.2027 23:59 по Москве — это 20:59 UTC.
INSERT INTO "PromoCode" ("code", "type", "percent", "maxUses", "validUntil", "active", "note")
VALUES
  ('FREE', 'FREE', NULL, 20, '2027-01-10 20:59:00', true, 'мамы из теста'),
  ('FRIENDS', 'PERCENT', 50, NULL, '2027-01-10 20:59:00', true, 'канал Анны')
ON CONFLICT ("code") DO NOTHING;
