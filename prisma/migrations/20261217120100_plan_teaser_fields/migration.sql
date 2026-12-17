-- Пункты плана хранятся у разбора: они собраны из его же блока ВЫВОДЫ и
-- относятся к тому прохождению анкеты, по которому разбор написан.
--
-- planTeaserItems по умолчанию пустой массив, а не NULL: пустота и
-- «ещё не считали» различаются по planTeaserStatus, и два способа
-- сказать «пунктов нет» только путали бы.
ALTER TABLE "Recommendation"
  ADD COLUMN "planTeaserItems" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "planTeaserStatus" "PlanTeaserStatus",
  ADD COLUMN "planTeaserRaw" TEXT,
  ADD COLUMN "planTeaserRejectReason" TEXT;
