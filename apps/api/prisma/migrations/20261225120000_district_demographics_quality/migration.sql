-- İlçe demografisi: türetilmiş değer için ayrı kalite bayrağı ve hesap kanıtı.
-- Yalnız iki boş geçilebilir kolon eklenir; mevcut satırlar ve durumlar değişmez.
-- Veri adımı: prisma/derive-karatay-education.mjs (varsayılan dry-run, --revert ile geri alınır).
ALTER TABLE "district_demographics"
  ADD COLUMN "qualityFlag" TEXT,
  ADD COLUMN "derivation" JSONB,
  ADD CONSTRAINT "district_demographics_quality_flag_check"
    CHECK ("qualityFlag" IS NULL
      OR ("qualityFlag" = 'DERIVED_ZERO_FROM_VERIFIED_TOTAL' AND "derivation" IS NOT NULL));
