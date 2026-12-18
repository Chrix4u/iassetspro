-- GTP weekly production reporting — INITIAL CREATION (blocker C).
--
-- Complete chain step 1 of 3 (from the authorized upstream baseline
-- d8bc5d23): creates every table, relationship, index and constraint the
-- cumulative patch's Prisma models require:
--   machine_outage_events, machine_outage_revisions,
--   weekly_machine_operating_records, weekly_record_revisions
-- plus the work_orders.outage_event_id foreign key.
--
-- This migration is idempotent (IF NOT EXISTS) so a partially-provisioned
-- or re-run installation converges without error.

BEGIN;

-- ── Canonical breakdown events ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.machine_outage_events (
    "id"                          TEXT NOT NULL,
    "assetId"                     TEXT NOT NULL,
    "plantId"                     TEXT NOT NULL,
    "departmentId"                TEXT,
    "occurredAt"                  TIMESTAMP(3) NOT NULL,
    "reportedAt"                  TIMESTAMP(3),
    "acknowledgedAt"              TIMESTAMP(3),
    "maintenanceRespondedAt"      TIMESTAMP(3),
    "workOrderCreatedAt"          TIMESTAMP(3),
    "technicianAssignedAt"        TIMESTAMP(3),
    "repairStartedAt"             TIMESTAMP(3),
    "repairInterruptedAt"         TIMESTAMP(3),
    "repairResumedAt"             TIMESTAMP(3),
    "technicalCompletionAt"       TIMESTAMP(3),
    "restoredAt"                  TIMESTAMP(3),
    "productionAcceptedAt"        TIMESTAMP(3),
    "closedAt"                    TIMESTAMP(3),
    "status"                       TEXT NOT NULL DEFAULT 'open',
    "provisional"                 BOOLEAN NOT NULL DEFAULT true,
    "isPlanned"                   BOOLEAN NOT NULL DEFAULT false,
    "operationalRepair"           BOOLEAN NOT NULL DEFAULT false,
    "title"                       TEXT NOT NULL,
    "description"                 TEXT,
    "failureClassified"           TEXT,
    "classificationReason"        TEXT,
    "outageMinutesTotal"          INTEGER NOT NULL DEFAULT 0,
    "outageMinutesScheduled"      INTEGER NOT NULL DEFAULT 0,
    "outageWeeksAllocated"        JSONB,
    "createdById"                 TEXT NOT NULL,
    "updatedById"                 TEXT,
    "maintenanceRequestId"        TEXT,
    "createdAt"                   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"                   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "machine_outage_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "machine_outage_events_assetId_fkey"
        FOREIGN KEY ("assetId") REFERENCES public.assets("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_events_plantId_fkey"
        FOREIGN KEY ("plantId") REFERENCES public.plants("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_events_departmentId_fkey"
        FOREIGN KEY ("departmentId") REFERENCES public.departments("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_events_maintenanceRequestId_fkey"
        FOREIGN KEY ("maintenanceRequestId") REFERENCES public.maintenance_requests("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_events_createdById_fkey"
        FOREIGN KEY ("createdById") REFERENCES public.users("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_events_updatedById_fkey"
        FOREIGN KEY ("updatedById") REFERENCES public.users("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "machine_outage_events_assetId_status_idx"
    ON public.machine_outage_events ("assetId", "status");
CREATE INDEX IF NOT EXISTS "machine_outage_events_plantId_occurredAt_idx"
    ON public.machine_outage_events ("plantId", "occurredAt");
CREATE INDEX IF NOT EXISTS "machine_outage_events_status_provisional_idx"
    ON public.machine_outage_events ("status", "provisional");
-- Exact-match lookup for weekly engineering computation
CREATE INDEX IF NOT EXISTS "machine_outage_events_assetId_occurredAt_idx"
    ON public.machine_outage_events ("assetId", "occurredAt");

-- ── Audited outage revisions ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.machine_outage_revisions (
    "id"               TEXT NOT NULL,
    "outageEventId"    TEXT NOT NULL,
    "revision"         INTEGER NOT NULL DEFAULT 1,
    "changedFields"    JSONB NOT NULL,
    "reason"           TEXT NOT NULL,
    "evidence"         TEXT,
    "submittedById"    TEXT NOT NULL,
    "submittedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById"     TEXT,
    "approvedAt"       TIMESTAMP(3),
    "status"           TEXT NOT NULL DEFAULT 'requested',

    CONSTRAINT "machine_outage_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "machine_outage_revisions_outageEventId_revision_key" UNIQUE ("outageEventId", "revision"),
    CONSTRAINT "machine_outage_revisions_outageEventId_fkey"
        FOREIGN KEY ("outageEventId") REFERENCES public.machine_outage_events("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_revisions_submittedById_fkey"
        FOREIGN KEY ("submittedById") REFERENCES public.users("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "machine_outage_revisions_approvedById_fkey"
        FOREIGN KEY ("approvedById") REFERENCES public.users("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "machine_outage_revisions_outageEventId_status_idx"
    ON public.machine_outage_revisions ("outageEventId", "status");

-- ── Weekly machine operating records (LEGACY column set — see step 2/3) ──
CREATE TABLE IF NOT EXISTS public.weekly_machine_operating_records (
    "id"              TEXT NOT NULL,
    "year"            INTEGER NOT NULL,
    "week"            INTEGER NOT NULL,
    "weekStartDate"   DATE NOT NULL,
    "weekEndDate"     DATE NOT NULL,
    "assetId"         TEXT NOT NULL,
    "plantId"         TEXT NOT NULL,
    "departmentId"    TEXT,
    "productionLineId" TEXT,
    -- Legacy production inputs (step 2 seeds, step 3 converts to AT/ST/DT-P):
    "plannedStoppageMinutes"   INTEGER NOT NULL DEFAULT 0,
    "unplannedStoppageMinutes" INTEGER NOT NULL DEFAULT 0,
    "productionMaintenanceDowntimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "productionFailureCount"  INTEGER,
    "remarks"         TEXT,
    "evidence"        TEXT,
    "status"          TEXT NOT NULL DEFAULT 'draft',
    "reconciliationStatus" TEXT NOT NULL DEFAULT 'pending',
    "submittedById"   TEXT,
    "submittedAt"     TIMESTAMP(3),
    "approvedById"    TEXT,
    "approvedAt"      TIMESTAMP(3),
    "engineeringDowntimeMinutes" INTEGER,
    "engineeringFailureCount"    INTEGER,
    "downtimeVarianceMinutes"    INTEGER,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "weekly_machine_operating_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "weekly_machine_operating_records_assetId_year_week_key"
        UNIQUE ("assetId", "year", "week"),
    CONSTRAINT "weekly_machine_operating_records_assetId_fkey"
        FOREIGN KEY ("assetId") REFERENCES public.assets("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "weekly_machine_operating_records_submittedById_fkey"
        FOREIGN KEY ("submittedById") REFERENCES public.users("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "weekly_machine_operating_records_approvedById_fkey"
        FOREIGN KEY ("approvedById") REFERENCES public.users("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "weekly_machine_operating_records_plantId_year_week_idx"
    ON public.weekly_machine_operating_records ("plantId", "year", "week");
CREATE INDEX IF NOT EXISTS "weekly_machine_operating_records_status_idx"
    ON public.weekly_machine_operating_records ("status");

-- ── Audited weekly-record revisions ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.weekly_record_revisions (
    "id"            TEXT NOT NULL,
    "recordId"      TEXT NOT NULL,
    "revision"      INTEGER NOT NULL DEFAULT 1,
    "changedFields" JSONB NOT NULL,
    "reason"        TEXT NOT NULL,
    "status"        TEXT NOT NULL DEFAULT 'requested',
    "submittedById" TEXT NOT NULL,
    "submittedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById"  TEXT,
    "approvedAt"     TIMESTAMP(3),

    CONSTRAINT "weekly_record_revisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "weekly_record_revisions_recordId_revision_key" UNIQUE ("recordId", "revision"),
    CONSTRAINT "weekly_record_revisions_recordId_fkey"
        FOREIGN KEY ("recordId") REFERENCES public.weekly_machine_operating_records("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "weekly_record_revisions_submittedById_fkey"
        FOREIGN KEY ("submittedById") REFERENCES public.users("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "weekly_record_revisions_approvedById_fkey"
        FOREIGN KEY ("approvedById") REFERENCES public.users("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- ── work_orders.outage_event_id (multiple WOs may share one outage) ─────
ALTER TABLE public.work_orders
    ADD COLUMN IF NOT EXISTS "outageEventId" TEXT;
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'work_orders_outageEventId_fkey'
    ) THEN
        ALTER TABLE public.work_orders
            ADD CONSTRAINT "work_orders_outageEventId_fkey"
            FOREIGN KEY ("outageEventId") REFERENCES public.machine_outage_events("id")
            ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS "work_orders_outageEventId_idx"
    ON public.work_orders ("outageEventId");

COMMIT;
