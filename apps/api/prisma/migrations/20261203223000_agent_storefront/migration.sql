-- Additive firm storefront fields. Existing profiles keep their slug, name,
-- tax number, city, district, and description. New columns are nullable or
-- default closed. No stored city or district text is rewritten.

ALTER TYPE "FileCategory" ADD VALUE 'AGENT_COVER';

ALTER TABLE "agent_profiles"
  ADD COLUMN "showcaseDescription" VARCHAR(180),
  ADD COLUMN "showWhatsapp" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "coverFileId" UUID;

CREATE UNIQUE INDEX "agent_profiles_coverFileId_key" ON "agent_profiles"("coverFileId");

ALTER TABLE "agent_profiles"
  ADD CONSTRAINT "agent_profiles_coverFileId_fkey"
  FOREIGN KEY ("coverFileId") REFERENCES "stored_files"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "agent_showcase_properties" (
  "id" UUID NOT NULL,
  "agentProfileId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "agent_showcase_properties_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "agent_showcase_properties_agentProfileId_propertyId_key"
  ON "agent_showcase_properties"("agentProfileId", "propertyId");

CREATE UNIQUE INDEX "agent_showcase_properties_agentProfileId_sortOrder_key"
  ON "agent_showcase_properties"("agentProfileId", "sortOrder");

CREATE INDEX "agent_showcase_properties_propertyId_idx"
  ON "agent_showcase_properties"("propertyId");

ALTER TABLE "agent_showcase_properties"
  ADD CONSTRAINT "agent_showcase_properties_agentProfileId_fkey"
  FOREIGN KEY ("agentProfileId") REFERENCES "agent_profiles"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_showcase_properties"
  ADD CONSTRAINT "agent_showcase_properties_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
