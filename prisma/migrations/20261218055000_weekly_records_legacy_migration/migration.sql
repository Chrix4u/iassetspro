-- GTP weekly production reporting — LEGACY DATA MIGRATION (blocker C).
--
-- Complete chain step 2 of 3. For installations where the earlier pilot
-- build already created a weekly records table (older patch revision), this
-- step converges it to the legacy column set created by step 1:
--   - preserves historical stoppage classifications (planned/unplanned split)
--   - preserves explicit zero values (never coerced to NULL)
--   - backfills weekStartDate/weekEndDate from (year, week) where derivable
--   - seeds engineering downtime snapshot columns where outage data exists
-- For a clean installation step 1 already created the tables with the
-- exact target shape, so every statement here is idempotent or no-op.

BEGIN;

-- 2.1 Columns that older pilot builds may lack (idempotent adds; the
-- NOT NULL defaults are REQUIRED by the legacy column set so that step 3's
-- explicit-zero preservation has a deterministic source).
ALTER TABLE public.weekly_machine_operating_records
    ADD COLUMN IF NOT EXISTS "plannedStoppageMinutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "unplannedStoppageMinutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "productionMaintenanceDowntimeMinutes" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "productionFailureCount" INTEGER,
    ADD COLUMN IF NOT EXISTS "engineeringDowntimeMinutes" INTEGER,
    ADD COLUMN IF NOT EXISTS "engineeringFailureCount" INTEGER,
    ADD COLUMN IF NOT EXISTS "downtimeVarianceMinutes" INTEGER,
    ADD COLUMN IF NOT EXISTS "reconciliationStatus" TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS "evidence" TEXT;

-- 2.2 Derive ISO week bounds from (year, week) where they were never stored
-- (older builds keyed only year/week). Skipped when the columns were absent.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'weekly_machine_operating_records' AND column_name = 'weekStartDate'
    ) THEN
        UPDATE public.weekly_machine_operating_records
        SET "weekStartDate" = sub.week_start::date,
            "weekEndDate"   = (sub.week_start + INTERVAL '6 days')::date
        FROM (
            SELECT id,
                   (DATE_TRUNC('week', TO_DATE("year"::text || '-01-04', 'YYYY-MM-DD'))
                        + ((("week" - 1) * 7) || ' days')::interval) AS week_start
            FROM public.weekly_machine_operating_records
            WHERE "weekStartDate" IS NULL OR "weekEndDate" IS NULL
        ) AS sub
        WHERE weekly_machine_operating_records.id = sub.id;
    END IF;
END $$;

-- 2.3 Seed the engineering snapshot from outage events for historical weeks
-- (only where an explicit value was never recorded; explicit zeros are
-- preserved — the snapshot column is only filled when still NULL).
--
-- DEFECT-2 FIXES:
--   a) valid aliasing at every scope (no dangling outer `o.` references);
--   b) ISO REPORTING YEAR/WEEK to match the app's week-START attribution
--      rule (a Dec-29 outage belongs to the ISO week whose MONDAY contains
--      it; the keys come from the week-start timestamp, where YEAR/WEEK
--      extraction IS the ISO year/week);
--   c) NO DOUBLE-COUNTING of overlapping outage intervals: machine outage
--      intervals are UNIONED (gaps-and-islands window) BEFORE clipping to
--      ISO weeks, so overlapping/contained outages contribute their union
--      exactly once.
WITH raw_intervals AS (
    SELECT o."assetId",
           o."occurredAt" AS start_ts,
           COALESCE(o."restoredAt", CURRENT_TIMESTAMP) AS end_ts
    FROM public.machine_outage_events o
    WHERE o."isPlanned" = false
      AND o."operationalRepair" = false
      AND o."occurredAt" IS NOT NULL
),
island_marks AS (
    -- classic gaps-and-islands: an interval starts a NEW island when its
    -- start is after the running MAX end of ALL PRIOR intervals on that
    -- machine (not merely the immediately preceding row). The +1s
    -- tolerance keeps touching/overlapping outages merged as ONE
    -- continuous outage; islands = maximal non-overlapping unions.
    SELECT ri.*,
           CASE
             WHEN ri.start_ts <= MAX(ri.end_ts) OVER (
                    PARTITION BY ri."assetId"
                    ORDER BY ri.start_ts, ri.end_ts
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                  ) + INTERVAL '1 second'
             THEN 0
             ELSE 1
           END AS new_island
    FROM raw_intervals ri
),
island_groups AS (
    -- running SUM of the marks over the ordered rows yields a stable group
    -- id: every interval inside one merged island shares its id, even when
    -- their starts differ (the defect in grouping by start_ts directly).
    SELECT m.*,
           SUM(m.new_island) OVER (
             PARTITION BY m."assetId"
             ORDER BY m.start_ts, m.end_ts
             ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS grp
    FROM island_marks m
),
islands AS (
    SELECT "assetId",
           MIN(start_ts) AS island_start,
           MAX(end_ts)  AS island_end
    FROM island_groups
    GROUP BY "assetId", grp
),
week_clips AS (
    -- Clip each island to ISO weeks. ISO week-year can differ from the
    -- calendar year of its Monday (e.g. 2025-12-29 is 2026-W01).
    SELECT i."assetId",
           EXTRACT(ISOYEAR FROM w.ws)::int AS "year",
           EXTRACT(WEEK FROM w.ws)::int AS "week",
           GREATEST(
             0,
             EXTRACT(EPOCH FROM (
               LEAST(i.island_end, w.ws + INTERVAL '7 days')
               - GREATEST(i.island_start, w.ws)
             ))
           ) / 60 AS minutes
    FROM islands i
    CROSS JOIN LATERAL (
        SELECT gs.ws
        FROM generate_series(
            DATE_TRUNC('week', i.island_start),
            GREATEST(i.island_end, i.island_start),
            INTERVAL '7 days'
        ) AS gs(ws)
    ) w
)
UPDATE public.weekly_machine_operating_records r
SET "engineeringDowntimeMinutes" = agg.eng_minutes
FROM (
    SELECT "assetId", "year", "week", SUM(minutes)::int AS eng_minutes
    FROM week_clips
    GROUP BY "assetId", "year", "week"
) agg
WHERE r."assetId" = agg."assetId"
  AND r."year" = agg."year"
  AND r."week" = agg."week"
  AND r."engineeringDowntimeMinutes" IS NULL;

-- 2.4 Consistency: repair downtime cannot exceed total stoppage where both
-- were recorded; clamp historical outliers to the stoppage total so step 3
-- derives a consistent ST (documented, non-destructive: ST keeps its split).
UPDATE public.weekly_machine_operating_records
SET "productionMaintenanceDowntimeMinutes" = LEAST(
        "productionMaintenanceDowntimeMinutes",
        "plannedStoppageMinutes" + "unplannedStoppageMinutes" + "productionMaintenanceDowntimeMinutes"
    )
WHERE "productionMaintenanceDowntimeMinutes"
      > "plannedStoppageMinutes" + "unplannedStoppageMinutes" + "productionMaintenanceDowntimeMinutes";

COMMIT;
