// ============================================================================
// API ROUTE — /api/observability/backups — GET status, POST trigger backup
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { authorizeSystemBackup,OPERATOR_RECOVERY_REQUIRED } from '@/lib/system-backup-access';
import { DisasterRecoveryService } from '@/services/observability/disasterRecovery.service';

export async function GET(request: NextRequest) {
  try {
    const access=await authorizeSystemBackup(request);
    if(!access.ok)return access.response;

    const { searchParams } = new URL(request.url);
    const view = searchParams.get('view') || 'dashboard';

    // The retired SQLite simulation is not connected to the verified operator
    // backup system. Never expose invented backup health or RTO/RPO.
    if(['dashboard','rto-rpo','list','schedules','restore-tests'].includes(view))
      return NextResponse.json({success:false,error:OPERATOR_RECOVERY_REQUIRED,data:{evidenceMode:'operator_managed',recoveryVerified:false}},{status:503,headers:{'Cache-Control':'private, no-store'}});

    // Runbooks
    if (view === 'runbooks') {
      const runbooks = DisasterRecoveryService.listRunbooks();
      return NextResponse.json({ success: true, data: { runbooks, total: runbooks.length } });
    }

    // Drills
    if (view === 'drills') {
      const drillStatus = searchParams.get('status') || undefined;
      const limit = parseInt(searchParams.get('limit') || '20', 10);
      const drills = DisasterRecoveryService.listDrills({
        status: drillStatus as 'planned' | 'in_progress' | 'completed' | 'failed' | 'cancelled' | undefined,
        limit,
      });
      return NextResponse.json({ success: true, data: { drills, total: drills.length } });
    }

    return NextResponse.json({ success: false, error: `Unknown view: ${view}` }, { status: 400 });
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: 'Failed to get backup status' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const access=await authorizeSystemBackup(request);
    if(!access.ok)return access.response;

    const body = await request.json();
    const action = body.action || 'backup';

    if(['backup','verify','delete','enforce-retention','create-schedule'].includes(action))
      return NextResponse.json({success:false,error:OPERATOR_RECOVERY_REQUIRED},{status:409});

    // Create runbook
    if (action === 'create-runbook') {
      const runbook = DisasterRecoveryService.createRunbook({
        name: body.name,
        description: body.description,
        responsibleTeam: body.responsibleTeam,
        estimatedRTO: body.estimatedRTO || 60,
        estimatedRPO: body.estimatedRPO || 1440,
        scenarios: body.scenarios || [],
      });
      return NextResponse.json({ success: true, data: runbook });
    }

    // Create drill
    if (action === 'create-drill') {
      const drill = DisasterRecoveryService.createDrill({
        runbookId: body.runbookId,
        scenarioId: body.scenarioId,
        participants: body.participants || [],
      });
      return NextResponse.json({ success: true, data: drill });
    }

    return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: 'Backup operation failed' }, { status: 500 });
  }
}
