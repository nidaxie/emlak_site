-- Additive property moderation. Existing rows stay ALLOWED.
-- Property status values are not rewritten.

CREATE TYPE "ModerationStatus" AS ENUM ('ALLOWED', 'BLOCKED');

ALTER TABLE "properties"
  ADD COLUMN "moderationStatus" "ModerationStatus" NOT NULL DEFAULT 'ALLOWED',
  ADD COLUMN "moderationReason" TEXT,
  ADD COLUMN "moderatedAt" TIMESTAMP(3),
  ADD COLUMN "moderatedById" UUID;

CREATE INDEX "properties_moderationStatus_deletedAt_idx"
  ON "properties" ("moderationStatus", "deletedAt");

ALTER TYPE "AuditAction" ADD VALUE 'PROPERTY_MODERATION_BLOCKED';
ALTER TYPE "AuditAction" ADD VALUE 'PROPERTY_MODERATION_ALLOWED';
