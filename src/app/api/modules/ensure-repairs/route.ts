import { NextRequest, NextResponse } from 'next/server';
import { getSession, isAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Retired bootstrap endpoint. Vendor licensing belongs to deployment provisioning. */
export async function POST(request: NextRequest) {
  const session = getSession(request);
  if (!session) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  if (!isAdmin(session)) return NextResponse.json({ success: false, error: 'Admin only' }, { status: 403 });
  return NextResponse.json({ success: false, error: 'Repairs bootstrap is retired. Use authorized module provisioning and licensing.' }, { status: 410 });
}
