-- FAZ 5.2A: location catalog provenance, postal codes and structured address
-- fields. Additive only: no DROP, no data rewrite, existing rows stay valid.
-- Written by hand; `prisma migrate dev` must not be used on this schema
-- (it would drop hazard / neighborhood-intelligence objects, see FAZ 5.0).

CREATE TYPE "SettlementType" AS ENUM ('NEIGHBORHOOD', 'VILLAGE');
CREATE TYPE "PostalCodeStatus" AS ENUM ('OFFICIAL', 'ESTIMATED', 'DERIVED');
CREATE TYPE "AddressKind" AS ENUM ('BUILDING', 'UNNUMBERED', 'PARCEL');

-- sourceId: id of the row in the trusted dataset (TurkiyeAPI 2025).
-- NULL means the row did not come from the trusted catalog (e.g. test data)
-- and must not be offered or accepted for new addresses.
ALTER TABLE "cities" ADD COLUMN "sourceId" INTEGER;
ALTER TABLE "districts" ADD COLUMN "sourceId" INTEGER;
ALTER TABLE "neighborhoods"
  ADD COLUMN "sourceId" INTEGER,
  ADD COLUMN "settlementType" "SettlementType" NOT NULL DEFAULT 'NEIGHBORHOOD',
  ADD COLUMN "postalCode" VARCHAR(5),
  ADD COLUMN "postalCodeStatus" "PostalCodeStatus";

ALTER TABLE "neighborhoods"
  ADD CONSTRAINT "neighborhoods_postalCode_format"
    CHECK ("postalCode" IS NULL OR "postalCode" ~ '^[0-9]{5}$'),
  ADD CONSTRAINT "neighborhoods_postalCode_status_pair"
    CHECK (("postalCode" IS NULL) = ("postalCodeStatus" IS NULL));

CREATE INDEX "cities_sourceId_idx" ON "cities"("sourceId");
CREATE INDEX "districts_sourceId_idx" ON "districts"("sourceId");
CREATE INDEX "neighborhoods_sourceId_idx" ON "neighborhoods"("sourceId");

-- Structured address. addressKind NULL = legacy free-text address.
ALTER TABLE "properties"
  ADD COLUMN "addressKind" "AddressKind",
  ADD COLUMN "street" VARCHAR(100),
  ADD COLUMN "buildingNo" VARCHAR(20),
  ADD COLUMN "buildingName" VARCHAR(80),
  ADD COLUMN "siteName" VARCHAR(80),
  ADD COLUMN "blockName" VARCHAR(30),
  ADD COLUMN "postalCode" VARCHAR(5),
  ADD COLUMN "addressNote" VARCHAR(300),
  ADD COLUMN "cadastralBlock" VARCHAR(20),
  ADD COLUMN "parcelNumber" VARCHAR(20),
  ADD COLUMN "addressFingerprint" CHAR(64);

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_postalCode_format"
    CHECK ("postalCode" IS NULL OR "postalCode" ~ '^[0-9]{5}$'),
  ADD CONSTRAINT "properties_addressFingerprint_format"
    CHECK ("addressFingerprint" IS NULL OR "addressFingerprint" ~ '^[0-9a-f]{64}$');

ALTER TABLE "projects"
  ADD COLUMN "addressKind" "AddressKind",
  ADD COLUMN "street" VARCHAR(100),
  ADD COLUMN "buildingNo" VARCHAR(20),
  ADD COLUMN "siteName" VARCHAR(80),
  ADD COLUMN "blockName" VARCHAR(30),
  ADD COLUMN "postalCode" VARCHAR(5),
  ADD COLUMN "addressNote" VARCHAR(300),
  ADD COLUMN "cadastralBlock" VARCHAR(20),
  ADD COLUMN "parcelNumber" VARCHAR(20),
  ADD COLUMN "addressFingerprint" CHAR(64);

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_postalCode_format"
    CHECK ("postalCode" IS NULL OR "postalCode" ~ '^[0-9]{5}$'),
  ADD CONSTRAINT "projects_addressFingerprint_format"
    CHECK ("addressFingerprint" IS NULL OR "addressFingerprint" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "projects_addressKind_not_parcel"
    CHECK ("addressKind" IS NULL OR "addressKind" <> 'PARCEL');
