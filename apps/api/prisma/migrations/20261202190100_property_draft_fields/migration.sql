-- Drafts may omit publish fields. Published rows keep those fields.
-- Existing non-draft rows already have them, so this check does not rewrite data.

ALTER TABLE "properties"
  ALTER COLUMN "title" DROP NOT NULL,
  ALTER COLUMN "description" DROP NOT NULL,
  ALTER COLUMN "listingType" DROP NOT NULL,
  ALTER COLUMN "propertyType" DROP NOT NULL,
  ALTER COLUMN "price" DROP NOT NULL,
  ALTER COLUMN "grossAreaM2" DROP NOT NULL,
  ALTER COLUMN "rooms" DROP NOT NULL,
  ALTER COLUMN "livingRooms" DROP NOT NULL,
  ALTER COLUMN "cityId" DROP NOT NULL,
  ALTER COLUMN "districtId" DROP NOT NULL,
  ALTER COLUMN "neighborhoodId" DROP NOT NULL,
  ALTER COLUMN "address" DROP NOT NULL,
  ADD COLUMN "clientRequestId" UUID;

ALTER TABLE "property_images"
  ADD COLUMN "clientImageId" UUID;

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_published_fields_present" CHECK (
    "status" = 'DRAFT'
    OR (
      "title" IS NOT NULL
      AND "description" IS NOT NULL
      AND "listingType" IS NOT NULL
      AND "propertyType" IS NOT NULL
      AND "price" IS NOT NULL
      AND "grossAreaM2" IS NOT NULL
      AND "rooms" IS NOT NULL
      AND "livingRooms" IS NOT NULL
      AND "cityId" IS NOT NULL
      AND "districtId" IS NOT NULL
      AND "neighborhoodId" IS NOT NULL
      AND "address" IS NOT NULL
    )
  );

CREATE UNIQUE INDEX "properties_agent_client_request_key"
  ON "properties" ("agentProfileId", "clientRequestId")
  WHERE "deletedAt" IS NULL AND "clientRequestId" IS NOT NULL;

CREATE UNIQUE INDEX "properties_owner_client_request_key"
  ON "properties" ("ownerUserId", "clientRequestId")
  WHERE "deletedAt" IS NULL AND "clientRequestId" IS NOT NULL;

CREATE UNIQUE INDEX "property_images_client_image_key"
  ON "property_images" ("propertyId", "clientImageId")
  WHERE "deletedAt" IS NULL AND "clientImageId" IS NOT NULL;
