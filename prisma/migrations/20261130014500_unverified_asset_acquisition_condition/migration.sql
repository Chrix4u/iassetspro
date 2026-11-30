-- Permit an explicit unknown acquisition condition for unverified engineering
-- drafts. Existing records, defaults, and New/Used registration remain intact.
BEGIN;
ALTER TABLE "assets" ADD CONSTRAINT "assets_acquisitionCondition_v2_check"
  CHECK ("acquisitionCondition" IN ('new', 'used', 'unknown'));
ALTER TABLE "assets" DROP CONSTRAINT "assets_acquisitionCondition_check";
ALTER TABLE "assets" RENAME CONSTRAINT "assets_acquisitionCondition_v2_check" TO "assets_acquisitionCondition_check";
COMMIT;
