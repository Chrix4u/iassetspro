-- GTP weekly production reporting — SIMPLIFIED AT/ST/DT-P SCHEMA (blocker C).
--
-- Complete chain step 3 of 3: converts the legacy column set (created in
-- step 1 / converged in step 2) to the engineer-confirmed simplified
-- primary inputs, with historical preservation:
--
--   availableMinutes              <- legacy available minutes (NOT NULL 0)
--   totalStoppageMinutes          <- planned + unplanned + maintenance DT
--                                     (the three legacy splits were recorded
--                                     as DISJOINT stoppage categories, so
--                                     their sum is the historical total
--                                     stoppage time — derivation supported)
--   productionRepairDowntimeMinutes <- legacy maintenance downtime
--
-- Preservation rules (mandated):
--   - EXPLICIT ZERO VALUES stay zero (a submitted 0 report is a real 0)
--   - historical stoppage CLASSIFICATIONS preserved in
--     weekly_record_classifications (audit companion, no data destroyed)
--   - unsent all-default rows → NULL (missing ≠ zero, §6)
--   - obsolete NOT NULL constraints and defaults removed explicitly
--
-- After this migration the table matches the final Prisma model exactly.

BEGIN;

-- 3.1 New nullable primary-input columns
ALTER TABLE public.weekly_machine_operating_records
    ADD COLUMN IF NOT EXISTS "availableMinutes" INTEGER,
    ADD COLUMN IF NOT EXISTS "totalStoppageMinutes" INTEGER,
    ADD COLUMN IF NOT EXISTS "productionRepairDowntimeMinutes" INTEGER;

-- 3.2 Preserve the historical stoppage classification split (audit companion
-- table) BEFORE dropping the legacy columns — classifications are never
-- destroyed, only carried out of the primary entry surface.
CREATE TABLE IF NOT EXISTS public.weekly_record_classifications (
    "recordId"   TEXT NOT NULL,
    "year"       INTEGER NOT NULL,
    "week"       INTEGER NOT NULL,
    "plannedStoppageMinutes"   INTEGER,
    "unplannedStoppageMinutes" INTEGER,
    "maintenanceDowntimeMinutes" INTEGER,
    "migratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "weekly_record_classifications_recordId_fkey"
        FOREIGN KEY ("recordId") REFERENCES public.weekly_machine_operating_records("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "weekly_record_classifications_recordId_idx"
    ON public.weekly_record_classifications ("recordId");

INSERT INTO public.weekly_record_classifications
    ("recordId", "year", "week", "plannedStoppageMinutes", "unplannedStoppageMinutes", "maintenanceDowntimeMinutes")
SELECT r."id", r."year", r."week",
       r."plannedStoppageMinutes", r."unplannedStoppageMinutes", r."productionMaintenanceDowntimeMinutes"
FROM public.weekly_machine_operating_records r
LEFT JOIN public.weekly_record_classifications c ON c."recordId" = r."id"
WHERE c."recordId" IS NULL;

-- 3.3 Carry values across (legacy columns are NOT NULL default 0 from step 1/2).
-- DEFECT-1 FIX (explicit, ordered): before the 3.4 unsubmitted→NULL conversion,
-- strip any NOT NULL constraint and legacy default off "availableMinutes"
-- (and the other nullable targets) that a prior install may have attached —
-- e.g. ALTER TABLE ... ADD COLUMN "availableMinutes" INTEGER NOT NULL DEFAULT 0
-- or a legacy-table path carrying such a constraint forward. If the constraint
-- survived, the 3.4 UPDATE to NULL would fail mid-migration.
DO $$
BEGIN
    -- availableMinutes: drop NOT NULL, then the legacy default if present.
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'availableMinutes'
          AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "availableMinutes" DROP NOT NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'availableMinutes'
          AND column_default IS NOT NULL
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "availableMinutes" DROP DEFAULT;
    END IF;

    -- totalStoppageMinutes and productionRepairDowntimeMinutes: same guards.
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'totalStoppageMinutes'
          AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "totalStoppageMinutes" DROP NOT NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'totalStoppageMinutes'
          AND column_default IS NOT NULL
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "totalStoppageMinutes" DROP DEFAULT;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'productionRepairDowntimeMinutes'
          AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "productionRepairDowntimeMinutes" DROP NOT NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'weekly_machine_operating_records'
          AND column_name = 'productionRepairDowntimeMinutes'
          AND column_default IS NOT NULL
    ) THEN
        ALTER TABLE public.weekly_machine_operating_records
            ALTER COLUMN "productionRepairDowntimeMinutes" DROP DEFAULT;
    END IF;
END $$;

-- Backfill BEFORE any NULL conversion can run (constraint is gone now).
UPDATE public.weekly_machine_operating_records
SET "availableMinutes" = 0
WHERE "availableMinutes" IS NULL;

-- Total stoppage: derived ONLY from the disjoint legacy splits (supported —
-- all three are NOT NULL from step 1/2, so every row derives deterministically).
UPDATE public.weekly_machine_operating_records
SET "totalStoppageMinutes" =
        COALESCE("plannedStoppageMinutes", 0)
      + COALESCE("unplannedStoppageMinutes", 0)
      + COALESCE("productionMaintenanceDowntimeMinutes", 0)
WHERE "totalStoppageMinutes" IS NULL;

UPDATE public.weekly_machine_operating_records
SET "productionRepairDowntimeMinutes" = "productionMaintenanceDowntimeMinutes"
WHERE "productionRepairDowntimeMinutes" IS NULL;

-- 3.4 Unsent all-zero default rows → NULL (missing ≠ zero, §6). Rows that
-- were SUBMITTED keep their explicit zeros verbatim.
UPDATE public.weekly_machine_operating_records
SET "availableMinutes" = NULL,
    "totalStoppageMinutes" = NULL,
    "productionRepairDowntimeMinutes" = NULL
WHERE "availableMinutes" = 0
  AND "totalStoppageMinutes" = 0
  AND "productionRepairDowntimeMinutes" = 0
  AND "submittedAt" IS NULL
  AND "status" = 'draft';

-- 3.5 Explicit removal of obsolete columns AND their NOT NULL constraints /
-- defaults (the legacy columns drop, so their constraints go with them;
-- dropping a column implicitly removes its own constraint/default).
ALTER TABLE public.weekly_machine_operating_records
    DROP COLUMN IF EXISTS "plannedStoppageMinutes",
    DROP COLUMN IF EXISTS "unplannedStoppageMinutes",
    DROP COLUMN IF EXISTS "productionMaintenanceDowntimeMinutes";

COMMIT;
