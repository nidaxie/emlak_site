-- FAZ 4B.1, step 2: professional applications, developer profiles, housing
-- projects and the developer listing owner. Additive only:
-- * existing agent_applications rows are backfilled as AGENT by the column
--   default; no other column value is rewritten;
-- * the properties ownership check is replaced by a superset that every
--   existing row already satisfies (developerProfileId is NULL everywhere);
-- * no table, column, index or row is dropped.

-- New enums --------------------------------------------------------------

CREATE TYPE "ProfessionalApplicationType" AS ENUM ('AGENT', 'CONTRACTOR', 'CONSTRUCTION_COMPANY');
CREATE TYPE "DeveloperProfileType" AS ENUM ('CONTRACTOR', 'CONSTRUCTION_COMPANY');
CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE');
CREATE TYPE "ConstructionStatus" AS ENUM ('PLANNED', 'UNDER_CONSTRUCTION', 'COMPLETED');
CREATE TYPE "ProjectType" AS ENUM ('RESIDENTIAL_PROJECT', 'RESIDENCE', 'VILLA_PROJECT', 'MIXED_USE');
CREATE TYPE "ProjectAmenity" AS ENUM (
  'OPEN_PARKING',
  'CLOSED_PARKING',
  'SECURITY',
  'SWIMMING_POOL',
  'GYM',
  'PLAYGROUND',
  'GREEN_AREA',
  'ELEVATOR',
  'SOCIAL_FACILITY',
  'WALKING_TRACK'
);

-- Shared professional application ---------------------------------------

ALTER TABLE "agent_applications"
  ADD COLUMN "applicationType" "ProfessionalApplicationType" NOT NULL DEFAULT 'AGENT',
  ADD COLUMN "contractorLicenseNumber" VARCHAR(50),
  ALTER COLUMN "companyName" DROP NOT NULL;

-- Type specific required fields. Existing rows are AGENT and already have a
-- company name, so the check does not invalidate history.
ALTER TABLE "agent_applications"
  ADD CONSTRAINT "agent_applications_type_fields_check" CHECK (
    ("applicationType" = 'AGENT' AND "companyName" IS NOT NULL)
    OR ("applicationType" = 'CONTRACTOR' AND "companyName" IS NULL)
    OR ("applicationType" = 'CONSTRUCTION_COMPANY' AND "companyName" IS NOT NULL)
  );

CREATE INDEX "agent_applications_applicationType_status_idx"
  ON "agent_applications"("applicationType", "status");

-- Developer (contractor / construction company) profile -------------------

CREATE TABLE "developer_profiles" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "profileType" "DeveloperProfileType" NOT NULL,
  "slug" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "legalName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "taxNumber" TEXT NOT NULL,
  "contractorLicenseNumber" VARCHAR(50) NOT NULL,
  "city" TEXT NOT NULL,
  "district" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "description" TEXT,
  "showcaseDescription" VARCHAR(180),
  "showWhatsapp" BOOLEAN NOT NULL DEFAULT false,
  "logoFileId" UUID,
  "coverFileId" UUID,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "developer_profiles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "developer_profiles_userId_key" ON "developer_profiles"("userId");
CREATE UNIQUE INDEX "developer_profiles_slug_key" ON "developer_profiles"("slug");
CREATE UNIQUE INDEX "developer_profiles_logoFileId_key" ON "developer_profiles"("logoFileId");
CREATE UNIQUE INDEX "developer_profiles_coverFileId_key" ON "developer_profiles"("coverFileId");
CREATE INDEX "developer_profiles_isActive_createdAt_idx" ON "developer_profiles"("isActive", "createdAt");
CREATE INDEX "developer_profiles_profileType_isActive_idx" ON "developer_profiles"("profileType", "isActive");

ALTER TABLE "developer_profiles"
  ADD CONSTRAINT "developer_profiles_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_profiles"
  ADD CONSTRAINT "developer_profiles_logoFileId_fkey"
  FOREIGN KEY ("logoFileId") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "developer_profiles"
  ADD CONSTRAINT "developer_profiles_coverFileId_fkey"
  FOREIGN KEY ("coverFileId") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Housing projects --------------------------------------------------------

CREATE TABLE "projects" (
  "id" UUID NOT NULL,
  "developerProfileId" UUID NOT NULL,
  "name" TEXT,
  "projectType" "ProjectType",
  "shortDescription" VARCHAR(180),
  "description" TEXT,
  "cityId" UUID,
  "districtId" UUID,
  "neighborhoodId" UUID,
  "address" TEXT,
  "latitude" DECIMAL(9,6),
  "longitude" DECIMAL(9,6),
  "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
  "constructionStatus" "ConstructionStatus",
  "moderationStatus" "ModerationStatus" NOT NULL DEFAULT 'ALLOWED',
  "moderationReason" TEXT,
  "moderatedAt" TIMESTAMP(3),
  "moderatedById" UUID,
  "startDate" DATE,
  "deliveryDate" DATE,
  "blockCount" INTEGER,
  "totalUnits" INTEGER NOT NULL DEFAULT 0,
  "startingPrice" DECIMAL(14,2),
  "currency" "Currency" NOT NULL DEFAULT 'TRY',
  "amenities" "ProjectAmenity"[] NOT NULL DEFAULT ARRAY[]::"ProjectAmenity"[],
  "clientRequestId" UUID,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "projects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "projects_published_fields_present" CHECK (
    "status" = 'DRAFT'
    OR (
      "name" IS NOT NULL
      AND "projectType" IS NOT NULL
      AND "description" IS NOT NULL
      AND "constructionStatus" IS NOT NULL
      AND "cityId" IS NOT NULL
      AND "districtId" IS NOT NULL
      AND "neighborhoodId" IS NOT NULL
      AND "address" IS NOT NULL
    )
  ),
  CONSTRAINT "projects_dates_check" CHECK (
    "startDate" IS NULL OR "deliveryDate" IS NULL OR "deliveryDate" >= "startDate"
  ),
  CONSTRAINT "projects_counts_check" CHECK (
    ("blockCount" IS NULL OR "blockCount" > 0)
    AND "totalUnits" >= 0
    AND ("startingPrice" IS NULL OR "startingPrice" > 0)
  ),
  CONSTRAINT "projects_coordinates_check" CHECK (
    ("latitude" IS NULL AND "longitude" IS NULL)
    OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
  )
);

-- Target of the composite property -> project foreign key, so a listing can
-- only point at a project of its own developer profile.
CREATE UNIQUE INDEX "projects_id_developerProfileId_key" ON "projects"("id", "developerProfileId");
CREATE INDEX "projects_developerProfileId_deletedAt_idx" ON "projects"("developerProfileId", "deletedAt");
CREATE INDEX "projects_status_moderationStatus_deletedAt_idx" ON "projects"("status", "moderationStatus", "deletedAt");
CREATE INDEX "projects_cityId_districtId_idx" ON "projects"("cityId", "districtId");
CREATE INDEX "projects_startingPrice_idx" ON "projects"("startingPrice");
CREATE INDEX "projects_createdAt_idx" ON "projects"("createdAt");
CREATE UNIQUE INDEX "projects_developer_client_request_key"
  ON "projects"("developerProfileId", "clientRequestId")
  WHERE "deletedAt" IS NULL AND "clientRequestId" IS NOT NULL;

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_developerProfileId_fkey"
  FOREIGN KEY ("developerProfileId") REFERENCES "developer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "projects"
  ADD CONSTRAINT "projects_cityId_fkey"
  FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects"
  ADD CONSTRAINT "projects_districtId_fkey"
  FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "projects"
  ADD CONSTRAINT "projects_neighborhoodId_fkey"
  FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "project_unit_types" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "rooms" INTEGER NOT NULL,
  "livingRooms" INTEGER NOT NULL,
  "grossAreaMinM2" DECIMAL(10,2),
  "grossAreaMaxM2" DECIMAL(10,2),
  "netAreaMinM2" DECIMAL(10,2),
  "netAreaMaxM2" DECIMAL(10,2),
  "totalUnits" INTEGER NOT NULL,
  "availableUnits" INTEGER NOT NULL,
  "minPrice" DECIMAL(14,2),
  "maxPrice" DECIMAL(14,2),
  "currency" "Currency" NOT NULL DEFAULT 'TRY',
  "description" VARCHAR(1000),
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "project_unit_types_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_unit_types_units_check" CHECK (
    "totalUnits" > 0 AND "availableUnits" >= 0 AND "availableUnits" <= "totalUnits"
  ),
  CONSTRAINT "project_unit_types_rooms_check" CHECK ("rooms" >= 0 AND "livingRooms" >= 0),
  CONSTRAINT "project_unit_types_price_check" CHECK (
    ("minPrice" IS NULL OR "minPrice" > 0)
    AND ("maxPrice" IS NULL OR ("minPrice" IS NOT NULL AND "maxPrice" >= "minPrice"))
  ),
  CONSTRAINT "project_unit_types_area_check" CHECK (
    ("grossAreaMinM2" IS NULL OR "grossAreaMinM2" > 0)
    AND ("grossAreaMaxM2" IS NULL OR ("grossAreaMinM2" IS NOT NULL AND "grossAreaMaxM2" >= "grossAreaMinM2"))
    AND ("netAreaMinM2" IS NULL OR "netAreaMinM2" > 0)
    AND ("netAreaMaxM2" IS NULL OR ("netAreaMinM2" IS NOT NULL AND "netAreaMaxM2" >= "netAreaMinM2"))
    AND ("netAreaMinM2" IS NULL OR "grossAreaMinM2" IS NULL OR "netAreaMinM2" <= "grossAreaMinM2")
    AND ("netAreaMaxM2" IS NULL OR "grossAreaMaxM2" IS NULL OR "netAreaMaxM2" <= "grossAreaMaxM2")
  )
);

CREATE INDEX "project_unit_types_projectId_sortOrder_idx" ON "project_unit_types"("projectId", "sortOrder");
CREATE INDEX "project_unit_types_rooms_minPrice_idx" ON "project_unit_types"("rooms", "minPrice");

ALTER TABLE "project_unit_types"
  ADD CONSTRAINT "project_unit_types_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "project_images" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "fileId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "isCover" BOOLEAN NOT NULL DEFAULT false,
  "clientImageId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "project_images_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_images_fileId_key" ON "project_images"("fileId");
CREATE INDEX "project_images_projectId_sortOrder_idx" ON "project_images"("projectId", "sortOrder");
CREATE UNIQUE INDEX "project_images_one_live_cover"
  ON "project_images"("projectId") WHERE "isCover" = true AND "deletedAt" IS NULL;
CREATE UNIQUE INDEX "project_images_client_image_key"
  ON "project_images"("projectId", "clientImageId")
  WHERE "deletedAt" IS NULL AND "clientImageId" IS NOT NULL;

ALTER TABLE "project_images"
  ADD CONSTRAINT "project_images_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_images"
  ADD CONSTRAINT "project_images_fileId_fkey"
  FOREIGN KEY ("fileId") REFERENCES "stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "project_floor_plans" (
  "id" UUID NOT NULL,
  "unitTypeId" UUID NOT NULL,
  "fileId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "clientImageId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),

  CONSTRAINT "project_floor_plans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_floor_plans_fileId_key" ON "project_floor_plans"("fileId");
CREATE INDEX "project_floor_plans_unitTypeId_sortOrder_idx" ON "project_floor_plans"("unitTypeId", "sortOrder");
CREATE UNIQUE INDEX "project_floor_plans_client_image_key"
  ON "project_floor_plans"("unitTypeId", "clientImageId")
  WHERE "deletedAt" IS NULL AND "clientImageId" IS NOT NULL;

ALTER TABLE "project_floor_plans"
  ADD CONSTRAINT "project_floor_plans_unitTypeId_fkey"
  FOREIGN KEY ("unitTypeId") REFERENCES "project_unit_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_floor_plans"
  ADD CONSTRAINT "project_floor_plans_fileId_fkey"
  FOREIGN KEY ("fileId") REFERENCES "stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Developer listings -------------------------------------------------------

ALTER TABLE "properties"
  ADD COLUMN "developerProfileId" UUID,
  ADD COLUMN "projectId" UUID;

ALTER TABLE "properties" DROP CONSTRAINT "properties_seller_ownership_check";
ALTER TABLE "properties" ADD CONSTRAINT "properties_seller_ownership_check" CHECK (
  (
    "sellerType" = 'INDIVIDUAL'
    AND "ownerUserId" IS NOT NULL
    AND "agentProfileId" IS NULL
    AND "developerProfileId" IS NULL
  )
  OR (
    "sellerType" = 'AGENT'
    AND "agentProfileId" IS NOT NULL
    AND "ownerUserId" IS NULL
    AND "developerProfileId" IS NULL
  )
  OR (
    "sellerType" = 'DEVELOPER'
    AND "developerProfileId" IS NOT NULL
    AND "ownerUserId" IS NULL
    AND "agentProfileId" IS NULL
  )
);

ALTER TABLE "properties" ADD CONSTRAINT "properties_project_owner_check" CHECK (
  "projectId" IS NULL OR "sellerType" = 'DEVELOPER'
);

CREATE INDEX "properties_developerProfileId_createdAt_idx" ON "properties"("developerProfileId", "createdAt");
CREATE INDEX "properties_projectId_idx" ON "properties"("projectId");
CREATE UNIQUE INDEX "properties_developer_client_request_key"
  ON "properties"("developerProfileId", "clientRequestId")
  WHERE "deletedAt" IS NULL AND "clientRequestId" IS NOT NULL;

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_developerProfileId_fkey"
  FOREIGN KEY ("developerProfileId") REFERENCES "developer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A listing may only point at a project of the same developer profile.
ALTER TABLE "properties"
  ADD CONSTRAINT "properties_projectId_developerProfileId_fkey"
  FOREIGN KEY ("projectId", "developerProfileId") REFERENCES "projects"("id", "developerProfileId")
  ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Showcases (max four rows per profile is enforced by the service) -------

CREATE TABLE "developer_showcase_properties" (
  "id" UUID NOT NULL,
  "developerProfileId" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "developer_showcase_properties_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "developer_showcase_properties_developerProfileId_propertyId_key"
  ON "developer_showcase_properties"("developerProfileId", "propertyId");
CREATE UNIQUE INDEX "developer_showcase_properties_developerProfileId_sortOrder_key"
  ON "developer_showcase_properties"("developerProfileId", "sortOrder");
CREATE INDEX "developer_showcase_properties_propertyId_idx"
  ON "developer_showcase_properties"("propertyId");

ALTER TABLE "developer_showcase_properties"
  ADD CONSTRAINT "developer_showcase_properties_developerProfileId_fkey"
  FOREIGN KEY ("developerProfileId") REFERENCES "developer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_showcase_properties"
  ADD CONSTRAINT "developer_showcase_properties_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "developer_showcase_projects" (
  "id" UUID NOT NULL,
  "developerProfileId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "developer_showcase_projects_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "developer_showcase_projects_developerProfileId_projectId_key"
  ON "developer_showcase_projects"("developerProfileId", "projectId");
CREATE UNIQUE INDEX "developer_showcase_projects_developerProfileId_sortOrder_key"
  ON "developer_showcase_projects"("developerProfileId", "sortOrder");
CREATE INDEX "developer_showcase_projects_projectId_idx"
  ON "developer_showcase_projects"("projectId");

ALTER TABLE "developer_showcase_projects"
  ADD CONSTRAINT "developer_showcase_projects_developerProfileId_fkey"
  FOREIGN KEY ("developerProfileId") REFERENCES "developer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "developer_showcase_projects"
  ADD CONSTRAINT "developer_showcase_projects_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Project favorites --------------------------------------------------------

CREATE TABLE "project_favorites" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "project_favorites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_favorites_userId_projectId_key" ON "project_favorites"("userId", "projectId");
CREATE INDEX "project_favorites_userId_createdAt_idx" ON "project_favorites"("userId", "createdAt");

ALTER TABLE "project_favorites"
  ADD CONSTRAINT "project_favorites_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_favorites"
  ADD CONSTRAINT "project_favorites_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
