#!/usr/bin/env node
/**
 * Defect 3 — REAL disposable PostgreSQL migration validation.
 *
 * Drives the complete 3-step migration chain against an actual PostgreSQL
 * instance (pgserver self-contained binary, throwaway pgdata dirs) using
 * the repo's `pg` driver, over the server's own connection URI.
 *
 *   PATH A — CLEAN INSTALL: stand-in FK tables → chain steps 1-3 → re-run.
 *   PATH B — UPGRADE WITH HISTORY: step 1 → LEGACY-shaped weekly table with
 *       columns carrying NOT NULL + DEFAULT 0 (the defect-1 hazard),
 *       representative historical records, OVERLAPPING outages (double-count
 *       regression), and an ISO year-boundary outage (Dec 29 2026) →
 *       steps 2-3 → idempotency re-run → assertions.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Client } = require('pg');

const REPO = path.resolve(__dirname, '..');
const M = {
  1: `${REPO}/prisma/migrations/20261218050000_weekly_reporting_initial_creation/migration.sql`,
  2: `${REPO}/prisma/migrations/20261218055000_weekly_records_legacy_migration/migration.sql`,
  3: `${REPO}/prisma/migrations/20261218060000_weekly_records_atst_dt_schema/migration.sql`,
  4: `${REPO}/prisma/migrations/20261218130000_weekly_reporting_role_grants/migration.sql`,
};


function withDb(uri, dbname) {
  // pgserver URIs look like:
  //   postgresql://postgres:@/postgres?host=/tmp/xxx/pgdata
  // (socket dir in ?host=, dbname as the leading path segment). Replace the
  // path segment (before ?) with the target database name.
  const i = uri.indexOf('?');
  const base = i >= 0 ? uri.slice(0, i) : uri;
  const qs = i >= 0 ? uri.slice(i) : '';
  const m = base.match(/^(postgres(?:ql)?:\/\/[^\/]*)\/[^\/?]*$/);
  if (m) return m[1] + '/' + dbname + qs;
  return base.replace(/\/[^\/?]*$/, '') + '/' + dbname + qs;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? `  [${detail}]` : ''}`);
}

const STANDIN = `
CREATE TABLE public.assets ("id" TEXT PRIMARY KEY);
CREATE TABLE public.plants ("id" TEXT PRIMARY KEY);
CREATE TABLE public.departments ("id" TEXT PRIMARY KEY);
CREATE TABLE public.users ("id" TEXT PRIMARY KEY);
CREATE TABLE public.maintenance_requests ("id" TEXT PRIMARY KEY);
CREATE TABLE public.work_orders ("id" TEXT PRIMARY KEY);
`;

async function q(client, sql, params) {
  const r = await client.query(sql, params);
  return r.rows;
}

async function runSqlFile(client, file) {
  const body = fs.readFileSync(file, 'utf-8');
  await client.query(body);
}

async function checkFinalShape(client, tag) {
  const cols = (await q(client, `
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='weekly_machine_operating_records'
    ORDER BY ordinal_position`)).map((r) => r.column_name);
  const has = (c) => cols.includes(c);
  check(`[${tag}] final column set matches the model`,
    has('availableMinutes') && has('totalStoppageMinutes') && has('productionRepairDowntimeMinutes')
      && !has('plannedStoppageMinutes') && !has('unplannedStoppageMinutes')
      && !has('productionMaintenanceDowntimeMinutes'),
    cols.join(','));
  const nulls = await q(client, `
    SELECT column_name, is_nullable FROM information_schema.columns
    WHERE table_schema='public' AND table_name='weekly_machine_operating_records'
      AND column_name IN ('availableMinutes','totalStoppageMinutes','productionRepairDowntimeMinutes')`);
  check(`[${tag}] nullable targets are nullable (no NOT NULL survives)`,
    nulls.every((r) => r.is_nullable === 'YES'),
    JSON.stringify(nulls));
  const defs = await q(client, `
    SELECT column_name, column_default FROM information_schema.columns
    WHERE table_schema='public' AND table_name='weekly_machine_operating_records'
      AND column_name IN ('availableMinutes','totalStoppageMinutes','productionRepairDowntimeMinutes')`);
  check(`[${tag}] no legacy defaults survive`,
    defs.every((r) => r.column_default == null),
    JSON.stringify(defs));
}

async function checkRoleGrants(c) {
  // Use the actual baseline DDL for the three permission tables plus their
  // unique indexes. No production connection or real principal is involved.
  const baseline = fs.readFileSync(path.join(REPO, 'prisma/migrations/00000000000000_postgresql_baseline/migration.sql'), 'utf8');
  for (const table of ['roles', 'permissions', 'role_permissions']) {
    const start = baseline.indexOf('CREATE TABLE "' + table + '"');
    if (start < 0) throw new Error('Baseline role table missing: ' + table);
    await c.query(baseline.slice(start, baseline.indexOf(';', start) + 1));
  }
  await c.query(`
    CREATE UNIQUE INDEX roles_slug_key ON roles(slug);
    CREATE UNIQUE INDEX permissions_slug_key ON permissions(slug);
    CREATE UNIQUE INDEX role_permissions_pair_key ON role_permissions("roleId","permissionId");
    INSERT INTO roles(id,slug,name,"updatedAt") VALUES
      ('pm','production_manager','Production Manager',now()),('plant','plant_manager','Plant Manager',now()),
      ('admin','admin','Admin',now()),('op','production_operator','Operator',now()),('custom','custom','Custom',now());
    INSERT INTO permissions(id,slug,name,module,action,"updatedAt") VALUES
      ('d','dashboard.view','Dashboard','dashboard','view',now()),
      ('w','production_records.view','Existing weekly label','production_records','view',now());
    INSERT INTO role_permissions(id,"roleId","permissionId") VALUES ('existing-custom','custom','d'),('existing-manager','pm','d');
  `);
  await runSqlFile(c, M[4]);
  const before = await q(c, 'SELECT * FROM role_permissions ORDER BY id');
  await runSqlFile(c, M[4]);
  const after = await q(c, 'SELECT * FROM role_permissions ORDER BY id');
  check('C: role grant migration is idempotent', JSON.stringify(before) === JSON.stringify(after));
  const rows = await q(c, `
    SELECT r.slug, array_agg(p.action ORDER BY p.action) AS actions
    FROM role_permissions rp JOIN roles r ON r.id=rp."roleId" JOIN permissions p ON p.id=rp."permissionId"
    WHERE p.module='production_records' GROUP BY r.slug ORDER BY r.slug
  `);
  const grants = Object.fromEntries(rows.map(r => [r.slug,r.actions]));
  check('C: production manager and planner can enter and export but not approve',
    ['production_manager','production_planner'].every(r => JSON.stringify(grants[r]) === JSON.stringify(['create','export','update','view'])));
  check('C: plant manager review and export, not entry',
    JSON.stringify(grants.plant_manager) === JSON.stringify(['approve','export','reconcile','view']));
  check('C: administrator receives all six; operator receives none',
    grants.admin?.length === 6 && !grants.production_operator);
  check('C: unrelated grants and existing permission metadata preserved',
    after.some(r => r.id === 'existing-custom') && after.some(r => r.id === 'existing-manager')
    && (await q(c, "SELECT name FROM permissions WHERE id='w'"))[0]?.name === 'Existing weekly label');
}

async function checkLifecycleAdmission(c,uri) {
  // Isolated fixture tables: the previous chain already created its FK stand-ins.
  await c.query(`
    ALTER TABLE maintenance_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'pending', ADD COLUMN "assignedPlannerId" TEXT;
    ALTER TABLE work_orders ADD COLUMN status TEXT NOT NULL DEFAULT 'assigned', ADD COLUMN type TEXT NOT NULL DEFAULT 'corrective',
      ADD COLUMN "maintenanceRequestId" TEXT, ADD COLUMN "assetId" TEXT, ADD COLUMN "plantId" TEXT,
      ADD COLUMN "assignedTo" TEXT, ADD COLUMN "teamLeaderId" TEXT, ADD COLUMN "createdAt" TIMESTAMP NOT NULL DEFAULT now();
    CREATE TABLE wo_time_logs(id TEXT PRIMARY KEY,"userId" TEXT NOT NULL,"workOrderId" TEXT NOT NULL,
      action TEXT NOT NULL,"startTime" TIMESTAMP,"endTime" TIMESTAMP,"timestamp" TIMESTAMP NOT NULL DEFAULT now(),"loggedById" TEXT,"pauseReason" TEXT);
    CREATE TABLE wo_status_history(id TEXT PRIMARY KEY,"workOrderId" TEXT,"toStatus" TEXT,"createdAt" TIMESTAMP NOT NULL DEFAULT now());
    INSERT INTO users(id) VALUES ('tech-a'),('tech-b');
    INSERT INTO assets(id) VALUES ('machine-a');
    INSERT INTO plants(id) VALUES ('plant-a');
    INSERT INTO maintenance_requests(id) VALUES ('mr-lifecycle');
    INSERT INTO machine_outage_events(id,"assetId","plantId","occurredAt","reportedAt",title,"createdById","maintenanceRequestId")
      VALUES ('out-lifecycle','machine-a','plant-a',now()-interval '30 minutes',now(),'Confirmed breakdown','tech-a','mr-lifecycle');
  `);
  await runSqlFile(c,path.join(REPO,'prisma/migrations/20261218210000_single_active_technician_session/migration.sql'));
  await runSqlFile(c,path.join(REPO,'prisma/migrations/20261218211000_repair_lifecycle_milestones/migration.sql'));
  await c.query(`UPDATE maintenance_requests SET status='approved' WHERE id='mr-lifecycle';
    UPDATE maintenance_requests SET "assignedPlannerId"='tech-a' WHERE id='mr-lifecycle'`);
  const first=(await q(c,`SELECT "firstApprovedAt","firstPlannerAssignedAt" FROM maintenance_requests WHERE id='mr-lifecycle'`))[0];
  await c.query(`UPDATE maintenance_requests SET status='converted',"assignedPlannerId"='tech-b' WHERE id='mr-lifecycle'`);
  const later=(await q(c,`SELECT "firstApprovedAt","firstPlannerAssignedAt" FROM maintenance_requests WHERE id='mr-lifecycle'`))[0];
  check('D: approval and planner assignment captured once',!!first.firstApprovedAt&&!!first.firstPlannerAssignedAt&&JSON.stringify(first)===JSON.stringify(later));
  await c.query(`INSERT INTO work_orders(id,status,"maintenanceRequestId","assetId","plantId","assignedTo")
    VALUES ('wo-a','in_progress','mr-lifecycle','machine-a','plant-a','tech-a'),('wo-b','in_progress',NULL,'machine-a','plant-a','tech-a')`);
  const linked=(await q(c,`SELECT "outageEventId" FROM work_orders WHERE id='wo-a'`))[0];
  check('D: confirmed MR outage linked during conversion',linked.outageEventId==='out-lifecycle');
  // Two independent sessions race against the same real database guard.
  const a=new Client({connectionString:uri}),b=new Client({connectionString:uri});
  await a.connect();await b.connect();
  try {
    await a.query('BEGIN');
    await a.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action,"startTime") VALUES ('timer-a','tech-a','wo-a','start',now())`);
    const contender=b.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action,"startTime") VALUES ('timer-b','tech-a','wo-b','start',now())`).then(()=>false,e=>e.code==='23514'&&e.message.includes('ACTIVE_SESSION_CONFLICT'));
    await new Promise(r=>setTimeout(r,100));
    await a.query('COMMIT');
    check('D: concurrent live start rejected after first commits',await contender);
    await c.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action,"startTime") VALUES ('timer-helper','tech-b','wo-b','start',now())`);
    check('D: different technician may work simultaneously',true);
    await c.query(`UPDATE wo_time_logs SET "endTime"=now(),"pauseReason"='break' WHERE id='timer-a'`);
    await c.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action,"startTime") VALUES ('timer-b','tech-a','wo-b','start',now())`);
    let denied=false;
    try{await c.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action) VALUES ('timer-resume','tech-a','wo-a','resume')`);}catch(e){denied=e.code==='23514';}
    check('D: paused worker can switch; cannot resume old job while new one active',denied);
    await c.query(`UPDATE wo_time_logs SET "endTime"=now(),"pauseReason"='complete' WHERE id='timer-b'`);
    await c.query(`INSERT INTO wo_time_logs(id,"userId","workOrderId",action,"startTime") VALUES ('timer-resume','tech-a','wo-a','resume',now())`);
    await c.query(`INSERT INTO wo_status_history(id,"workOrderId","toStatus") VALUES ('completed','wo-a','completed'),('closed','wo-a','closed')`);
    const outage=(await q(c,`SELECT * FROM machine_outage_events WHERE id='out-lifecycle'`))[0];
    check('D: automatic linked outage milestones, but no invented restoration',!!outage.acknowledgedAt&&!!outage.workOrderCreatedAt&&!!outage.technicianAssignedAt&&!!outage.repairStartedAt&&!!outage.repairInterruptedAt&&!!outage.repairResumedAt&&!!outage.technicalCompletionAt&&!!outage.closedAt&&outage.restoredAt===null);
  }finally{await a.end();await b.end();}
}

async function pathA(uri) {
  console.log('PATH A — CLEAN INSTALL');
  const c = new Client({ connectionString: uri });
  await c.connect();
  try {
    await c.query(STANDIN);
    for (const m of [M[1], M[2], M[3]]) await runSqlFile(c, m);
    check('A: all three migrations applied cleanly', true);
    await checkFinalShape(c, 'A');
    for (const m of [M[1], M[2], M[3]]) await runSqlFile(c, m);
    check('A: idempotent re-run of the whole chain', true);
    await checkRoleGrants(c);
    await checkLifecycleAdmission(c,uri);
  } catch (e) {
    check('A: clean install chain', false, String(e).slice(0, 400));
  } finally {
    await c.end();
  }
}

async function pathB(uri) {
  console.log('PATH B — UPGRADE WITH REPRESENTATIVE HISTORY');
  const c = new Client({ connectionString: uri });
  await c.connect();
  try {
    await c.query(STANDIN);
    await c.query(`INSERT INTO public.users ("id") VALUES ('u1'),('u2');
                   INSERT INTO public.assets ("id") VALUES ('a1'),('a2');
                   INSERT INTO public.plants ("id") VALUES ('p1');`);
    await runSqlFile(c, M[1]);

    // Legacy-shaped weekly table (columns NOT NULL + DEFAULT 0 — defect-1 hazard)
    await c.query(`
    DROP TABLE public.weekly_record_revisions;
    DROP TABLE public.weekly_machine_operating_records;
    CREATE TABLE public.weekly_machine_operating_records (
        "id"              TEXT NOT NULL,
        "year"            INTEGER NOT NULL,
        "week"            INTEGER NOT NULL,
        "weekStartDate"   DATE,
        "weekEndDate"     DATE,
        "assetId"         TEXT NOT NULL,
        "plantId"         TEXT NOT NULL,
        "departmentId"    TEXT,
        "productionLineId" TEXT,
        "plannedStoppageMinutes"   INTEGER NOT NULL DEFAULT 0,
        "unplannedStoppageMinutes" INTEGER NOT NULL DEFAULT 0,
        "productionMaintenanceDowntimeMinutes" INTEGER NOT NULL DEFAULT 0,
        "productionFailureCount"  INTEGER,
        "remarks"         TEXT,
        "evidence"        TEXT,
        "status"          TEXT NOT NULL DEFAULT 'draft',
        "reconciliationStatus" TEXT,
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
            UNIQUE ("assetId", "year", "week")
    );`);

    await c.query(`
    INSERT INTO public.weekly_machine_operating_records
      ("id","year","week","weekStartDate","weekEndDate","assetId","plantId",
       "plannedStoppageMinutes","unplannedStoppageMinutes","productionMaintenanceDowntimeMinutes",
       "status","submittedAt","engineeringDowntimeMinutes","reconciliationStatus")
    VALUES
     ('r1',2026,51,DATE '2026-12-14',DATE '2026-12-21','a1','p1',120,200,60,'approved',TIMESTAMP '2026-12-18 10:00',NULL,NULL),
     ('r2',2026,51,DATE '2026-12-14',DATE '2026-12-21','a2','p1',0,0,0,'submitted',TIMESTAMP '2026-12-18 11:00',NULL,NULL),
     ('r3',2026,52,DATE '2026-12-21',DATE '2026-12-28','a2','p1',0,0,0,'draft',NULL,NULL,NULL),
     ('r4',2026,53,DATE '2026-12-28',DATE '2027-01-04','a1','p1',0,0,0,'approved',TIMESTAMP '2027-01-02 10:00',NULL,NULL),
     ('r5',2027,1,DATE '2027-01-04',DATE '2027-01-11','a1','p1',0,0,0,'approved',TIMESTAMP '2027-01-08 10:00',NULL,NULL),
     ('r6',2026,1,DATE '2025-12-29',DATE '2026-01-05','a1','p1',0,0,0,'approved',TIMESTAMP '2026-01-05 10:00',NULL,NULL);`);

    // Overlapping outages (union must be 08:00→13:30 = 330, NOT 420):
    await c.query(`
    INSERT INTO public.machine_outage_events
      ("id","assetId","plantId","occurredAt","restoredAt","status","provisional",
       "isPlanned","operationalRepair","title","outageMinutesTotal","outageMinutesScheduled",
       "createdById","createdAt","updatedAt")
    VALUES
     ('ox','a1','p1',TIMESTAMP '2026-12-15 08:00',TIMESTAMP '2026-12-15 12:00','closed',false,false,false,'X',0,0,'u1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
     ('oy','a1','p1',TIMESTAMP '2026-12-15 10:00',TIMESTAMP '2026-12-15 11:00','closed',false,false,false,'Y',0,0,'u1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
     ('oz','a1','p1',TIMESTAMP '2026-12-15 11:30',TIMESTAMP '2026-12-15 13:30','closed',false,false,false,'Z',0,0,'u1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
     ('ob','a1','p1',TIMESTAMP '2026-12-29 22:00',TIMESTAMP '2027-01-03 06:00','closed',false,false,false,'B',0,0,'u1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
     ('oi','a1','p1',TIMESTAMP '2025-12-29 07:00',TIMESTAMP '2025-12-29 08:00','closed',false,false,false,'ISO W01',0,0,'u1',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);`);

    // Defect-1 hazard: legacy availableMinutes with NOT NULL + DEFAULT 0.
    await c.query(`
    ALTER TABLE public.weekly_machine_operating_records
        ADD COLUMN "availableMinutes" INTEGER NOT NULL DEFAULT 0;`);

    await runSqlFile(c, M[2]);
    check('B: step 2 (legacy migration) applied', true);

    await runSqlFile(c, M[3]);
    check('B: step 3 (AT/ST/DT-P) applied WITH the NOT NULL+DEFAULT 0 legacy column', true);

    const rows = await q(c, `
    SELECT "id","availableMinutes","totalStoppageMinutes","productionRepairDowntimeMinutes",
           "engineeringDowntimeMinutes","status"
    FROM public.weekly_machine_operating_records ORDER BY "id"`);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));

    check('B: r1 ST derived from splits (380), DT carried (60)',
      by.r1.totalStoppageMinutes === 380 && by.r1.productionRepairDowntimeMinutes === 60,
      JSON.stringify(by.r1));
    check('B: r2 explicit zeros preserved verbatim',
      by.r2.availableMinutes === 0 && by.r2.totalStoppageMinutes === 0 && by.r2.productionRepairDowntimeMinutes === 0,
      JSON.stringify(by.r2));
    check('B: r3 unsent defaults → NULL (missing ≠ zero)',
      by.r3.availableMinutes == null && by.r3.totalStoppageMinutes == null && by.r3.productionRepairDowntimeMinutes == null,
      JSON.stringify(by.r3));
    check('B: r1 seeded engineering snapshot = union of overlapping outages (330, not 420)',
      by.r1.engineeringDowntimeMinutes === 330, String(by.r1.engineeringDowntimeMinutes));

    // ISO boundary outage: Dec 29 22:00 → Jan 3 06:00 lies entirely in ISO
    // week 2026-W53 (Mon Dec 28 → Sun Jan 3) per the week-START rule;
    // total = 4d22h = 6240 min, ALL attributed to W53 — nothing spills to
    // 2027-W01 (whose Monday is Jan 4, after the restoration).
    check('B: ISO boundary outage attributed by week-START rule (r4 W53 = 6240)',
      by.r4.engineeringDowntimeMinutes === 6240, String(by.r4.engineeringDowntimeMinutes));
    check('B: r5 W01 receives zero (outage ended before Mon Jan 4)',
      by.r5.engineeringDowntimeMinutes == null || by.r5.engineeringDowntimeMinutes === 0,
      String(by.r5.engineeringDowntimeMinutes));

    check('B: December Monday belongs to following ISO year (2026-W01 = 60 minutes)',
      by.r6.engineeringDowntimeMinutes === 60, String(by.r6.engineeringDowntimeMinutes));

    const cls = await q(c, `
    SELECT "plannedStoppageMinutes","unplannedStoppageMinutes","maintenanceDowntimeMinutes"
    FROM public.weekly_record_classifications WHERE "recordId"='r1'`);
    check('B: classification audit row preserved for r1 (120/200/60)',
      cls.length === 1 && cls[0].plannedStoppageMinutes === 120
      && cls[0].unplannedStoppageMinutes === 200
      && cls[0].maintenanceDowntimeMinutes === 60,
      JSON.stringify(cls));

    await checkFinalShape(c, 'B');

    // Idempotency on the upgrade path:
    for (const m of [M[2], M[3]]) await runSqlFile(c, m);
    check('B: idempotent re-run of steps 2+3 on the upgraded DB', true);
    const rows2 = await q(c, `
    SELECT "id","availableMinutes","totalStoppageMinutes","productionRepairDowntimeMinutes","engineeringDowntimeMinutes"
    FROM public.weekly_machine_operating_records ORDER BY "id"`);
    const strip = (rs) => rs.map((r) => [
      r.id, r.availableMinutes, r.totalStoppageMinutes,
      r.productionRepairDowntimeMinutes, r.engineeringDowntimeMinutes]);
    check('B: values unchanged after idempotent re-run',
      JSON.stringify(strip(rows)) === JSON.stringify(strip(rows2)));
  } catch (e) {
    check('B: upgrade path', false, String(e).slice(0, 500));
    console.log(String(e).slice(0, 900));
  } finally {
    await c.end();
  }
}

(async () => {
  // CI mode: use the GitHub Actions postgres service via PGURI_OVERRIDE.
  const override = process.env.PGURI_OVERRIDE;
  if (override) {
    console.log('Using external PostgreSQL from PGURI_OVERRIDE (CI service).');
    const db = new URL(override);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) || db.pathname !== '/migtest') {
      throw new Error('PGURI_OVERRIDE must target a local disposable migtest database');
    }
    await runPaths(override);
    await finish();
    return;
  }
  // Local mode: boot a REAL disposable server via pgserver's Python bootstrap.
  // The boot child must keep the server alive for the test's lifetime, so
  // it runs DETACHED and signals readiness via the uri marker file.
  const { spawn } = require('child_process');
  const tmpRoot = fs.mkdtempSync('/tmp/pgmig-');
  const py = `
from pgserver import PostgresServer
import pathlib
srv = PostgresServer(pathlib.Path('${tmpRoot}/pgdata'), cleanup_mode=None)
srv.ensure_postgres_running()
open('${tmpRoot}/uri', 'w').write(srv.get_uri())
import signal
signal.pause()
`;
  fs.writeFileSync(`${tmpRoot}/boot.py`, py);
  console.log('Booting disposable PostgreSQL (pgserver)...');
  const child = spawn('python3', [`${tmpRoot}/boot.py`], { stdio: 'ignore', detached: true });
  child.unref();
  const uriFile = `${tmpRoot}/uri`;
  let baseUri = null;
  for (let i = 0; i < 60; i++) {
    if (fs.existsSync(uriFile)) {
      const t = fs.readFileSync(uriFile, 'utf-8').trim();
      if (t.startsWith('postgres')) { baseUri = t; break; }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!baseUri) {
    check('boot disposable PostgreSQL', false, 'server did not become ready in 120s');
    finish();
    return;
  }
  console.log('Server URI obtained (real PostgreSQL).');
  await runPaths(baseUri);
  finish();
})();

async function finish() {
  const fails = results.filter((r) => !r.ok);
  console.log(`\nTOTAL: ${results.length} checks, ${fails.length} failed`);
  if (fails.length) {
    for (const f of fails) console.log(`  FAILED: ${f.name} — ${f.detail}`);
    process.exit(1);
  }
  console.log('REAL POSTGRESQL MIGRATION VALIDATION: ALL CHECKS PASSED');
  process.exit(0);
}

async function runPaths(baseUri) {
  // Two disposable databases on the one server: clean-install vs upgrade.
  const admin = new Client({ connectionString: baseUri });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS migtest_clean`);
  await admin.query(`DROP DATABASE IF EXISTS migtest_upgrade`);
  await admin.query(`CREATE DATABASE migtest_clean`);
  await admin.query(`CREATE DATABASE migtest_upgrade`);
  await admin.end();
  await pathA(withDb(baseUri, 'migtest_clean'));
  await pathB(withDb(baseUri, 'migtest_upgrade'));
}
