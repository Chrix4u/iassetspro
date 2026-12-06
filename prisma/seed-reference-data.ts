import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createAdapter } = require('../src/lib/create-postgres-adapter');

const databaseUrl = process.env.DATABASE_URL || '';
if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
  throw new Error('seed:constants requires a PostgreSQL DATABASE_URL');
}

const db = new PrismaClient({
  adapter: createAdapter(databaseUrl),
  log: ['warn', 'error'],
});

function runSeed(script: string) {
  const result = spawnSync('bun', ['run', script], {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`Seed step failed: ${script}`);
  }
}

const systemModules = [
  { code: 'core', name: 'Core Platform', description: 'Core EAM platform with authentication, navigation, and base functionality', isCore: true, version: '2.0.0' },
  { code: 'assets', name: 'Asset Management', description: 'Complete asset registry, hierarchy, tracking, and lifecycle management', isCore: false, version: '2.0.0' },
  { code: 'maintenance_requests', name: 'Maintenance Requests', description: 'Submit, review, approve, and convert maintenance requests with full workflow', isCore: false, version: '2.0.0' },
  { code: 'work_orders', name: 'Work Orders', description: 'Plan, assign, execute, and track maintenance work orders with SLA management', isCore: false, version: '2.0.0' },
  { code: 'repairs', name: 'Repairs Maintenance', description: 'Corrective repairs/RWOP execution, resource custody, completion, closure, analytics, and reporting workflows', isCore: false, version: '2.0.0' },
  { code: 'inventory', name: 'Inventory & Spare Parts', description: 'Manage spare parts inventory, stock levels, locations, and replenishment', isCore: false, version: '2.0.0' },
  { code: 'pm_schedules', name: 'PM Schedules', description: 'Preventive maintenance scheduling with auto work order generation', isCore: false, version: '2.0.0' },
  { code: 'analytics', name: 'Analytics & KPI', description: 'Advanced analytics, dashboards, and KPI monitoring', isCore: false, version: '1.5.0' },
  { code: 'production', name: 'Production Management', description: 'Work centers, resource planning, scheduling, and capacity management', isCore: false, version: '1.5.0' },
  { code: 'quality', name: 'Quality Management', description: 'Inspections, NCR, audits, SPC, CAPA, and quality control plans', isCore: false, version: '1.5.0' },
  { code: 'safety', name: 'Safety Management', description: 'Incidents, safety inspections, training, equipment, and permits', isCore: false, version: '1.5.0' },
  { code: 'iot_sensors', name: 'IoT Sensors', description: 'IoT device management, real-time monitoring, and threshold-based alerts', isCore: false, version: '1.3.0' },
  { code: 'calibration', name: 'Calibration', description: 'Instrument calibration schedules, tracking, and compliance records', isCore: false, version: '1.2.0' },
  { code: 'downtime', name: 'Downtime Tracking', description: 'Machine downtime logging, root cause analysis, and MTBF/MTTR analytics', isCore: false, version: '1.2.0' },
  { code: 'meter_readings', name: 'Meter Readings', description: 'Equipment meter readings, meter-based PM triggers, and trending', isCore: false, version: '1.1.0' },
  { code: 'training', name: 'Training Management', description: 'Training programs, certifications, skills tracking, and competency management', isCore: false, version: '1.1.0' },
  { code: 'risk_assessment', name: 'Risk Assessment', description: 'Risk identification, assessment matrices, mitigation planning, and monitoring', isCore: false, version: '1.2.0' },
  { code: 'condition_monitoring', name: 'Condition Monitoring', description: 'Vibration, temperature, and other condition monitoring with trending', isCore: false, version: '1.3.0' },
  { code: 'digital_twin', name: 'Digital Twin', description: '3D asset visualization, digital twin modeling, and real-time state mirroring', isCore: false, version: '1.0.0' },
  { code: 'bom', name: 'Bill of Materials', description: 'Equipment BOM management, spare part lists, and component relationships', isCore: false, version: '1.1.0' },
  { code: 'failure_analysis', name: 'Failure Analysis', description: 'Failure modes, effects analysis, and failure pattern recognition', isCore: false, version: '1.0.0' },
  { code: 'rca_analysis', name: 'Root Cause Analysis', description: '5-Why analysis, fishbone diagrams, and RCA documentation workflows', isCore: false, version: '1.0.0' },
  { code: 'capa', name: 'CAPA Management', description: 'Corrective and preventive actions tracking and verification', isCore: false, version: '1.0.0' },
  { code: 'reports', name: 'Reports & Dashboards', description: 'Custom report builder, scheduled reports, and multi-format export', isCore: false, version: '2.0.0' },
  { code: 'vendors', name: 'Vendor Management', description: 'Supplier management, vendor evaluation, and procurement workflows', isCore: false, version: '1.1.0' },
  { code: 'tools', name: 'Tool Management', description: 'Tool inventory, calibration tracking, assignment, and availability', isCore: false, version: '1.0.0' },
  { code: 'notifications', name: 'Notifications', description: 'In-app notifications, email alerts, and notification preferences', isCore: false, version: '1.5.0' },
  { code: 'documents', name: 'Document Management', description: 'Document storage, versioning, approvals, and file organization', isCore: false, version: '1.2.0' },
  { code: 'modules', name: 'Module Management', description: 'System module licensing, activation, and feature management', isCore: true, version: '2.0.0' },
  { code: 'kpi_dashboard', name: 'KPI Dashboard', description: 'Customizable KPI dashboards with real-time data widgets', isCore: false, version: '1.3.0' },
  { code: 'predictive', name: 'Predictive Maintenance', description: 'ML-based predictive analytics for maintenance planning', isCore: false, version: '1.0.0' },
  { code: 'oee', name: 'OEE Tracking', description: 'Overall Equipment Effectiveness tracking, analysis, and improvement', isCore: false, version: '1.2.0' },
  { code: 'energy', name: 'Energy Management', description: 'Energy consumption monitoring, optimization, and cost tracking', isCore: false, version: '1.1.0' },
  { code: 'shift_management', name: 'Shift Management', description: 'Shift scheduling, handover logs, and workforce planning', isCore: false, version: '1.1.0' },
  { code: 'erp_integration', name: 'ERP Integration', description: 'Integration with external ERP systems via API connectors', isCore: false, version: '1.0.0' },
  { code: 'forecasting', name: 'Demand Forecasting', description: 'AI-powered demand forecasting for spare parts and resources', isCore: false, version: '1.0.0' },
] as const;

async function main() {
  console.log('🌱 iAssetsPro non-destructive reference/RBAC refresh');

  // RBAC and trade catalogues are maintained in their existing authoritative seeds.
  runSeed('prisma/seed-permissions-only.ts');
  runSeed('prisma/seed-trades.ts');

  // Seed a safe starter functional-location hierarchy only for fresh installations.
  // Once any hierarchy system exists, customer configuration is authoritative and untouched.
  const hierarchySystemCount = await db.hierarchySystem.count();
  if (hierarchySystemCount === 0) {
    await db.hierarchySystem.create({
      data: {
        name: 'Primary Functional Location',
        code: 'PRIMARY',
        purpose: 'functional_location',
        description: 'Default configurable asset-path hierarchy. Rename levels to match your organisation.',
        isPrimary: true,
        isActive: true,
        codeMode: 'mixed',
        codeSeparator: '-',
        allowCodeOverride: true,
        levels: {
          create: [
            { order: 1, label: 'Company', isRequired: true, allowAssetAssignment: false, codePrefix: 'CO' },
            { order: 2, label: 'Site / Plant', isRequired: true, allowAssetAssignment: false, codePrefix: 'PLT' },
            { order: 3, label: 'Area', isRequired: false, allowAssetAssignment: false, codePrefix: 'AR' },
            { order: 4, label: 'Line / System', isRequired: false, allowAssetAssignment: false, codePrefix: 'LN' },
            { order: 5, label: 'Functional Location', isRequired: true, allowAssetAssignment: true, codePrefix: 'FL' },
          ],
        },
      },
    });
    console.log('✅ Seeded starter functional-location hierarchy');
  } else {
    console.log(`ℹ️  Functional-location hierarchy already configured (${hierarchySystemCount} system(s)); leaving customer structure unchanged`);
  }

  for (const mod of systemModules) {
    const systemModule = await db.systemModule.upsert({
      where: { code: mod.code },
      update: {
        name: mod.name,
        description: mod.description,
        version: mod.version,
        isCore: mod.isCore,
      },
      create: {
        code: mod.code,
        name: mod.name,
        description: mod.description,
        version: mod.version,
        isCore: mod.isCore,
        isSystemLicensed: mod.isCore,
        validFrom: null,
        validUntil: null,
      },
    });

    // Reference metadata is not a commercial grant. Only create a missing
    // core company row; never modify existing customer entitlement state.
    if (mod.isCore) {
      const existing = await db.companyModule.findFirst({
        where: { systemModuleId: systemModule.id, OR: [{ companyId: '__default__' }, { companyId: null }] },
        select: { id: true },
      });
      if (!existing) {
        await db.companyModule.upsert({
          where: { systemModuleId_companyId: { systemModuleId: systemModule.id, companyId: '__default__' } },
          update: {},
          create: {
            systemModuleId: systemModule.id,
            companyId: '__default__',
            isActive: true,
            isEnabled: true,
            licensedAt: new Date(),
            activatedAt: new Date(),
          },
        });
      }
    }
  }

  runSeed('scripts/seed-transitions.ts');
  const transitionCount = await db.statusTransition.count();

  console.log(`✅ System modules: ${systemModules.length}`);
  console.log(`✅ Canonical transitions: ${transitionCount}`);
  console.log('✅ Non-destructive reference/RBAC refresh complete');
}

main()
  .catch((error) => {
    console.error('❌ Constants-only seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
