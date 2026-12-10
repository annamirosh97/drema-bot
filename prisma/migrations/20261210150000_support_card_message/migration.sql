-- Номер закреплённой карточки в теме: по нему карточку правят на месте,
-- вместо того чтобы присылать новую.
ALTER TABLE "SupportThread" ADD COLUMN "cardMessageId" INTEGER;
