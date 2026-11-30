import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

/**
 * Retired legacy automatic scene publication. These endpoints previously
 * stored generated geometry as active CAD or reused an existing model ID.
 * No provider requests, filesystem changes or database writes are permitted.
 * The authenticated Visual Explorer now separates schematic 3D from private,
 * independently reviewed CAD. Existing stored files are not modified.
 */
export function retiredLegacy3D(request: NextRequest) {
 if (!getSession(request)) return NextResponse.json({success:false,error:'Not authenticated'},{status:401,headers:{'Cache-Control':'private, no-store'}});
 return NextResponse.json({
  success:false,code:'LEGACY_3D_PUBLICATION_RETIRED',
  error:'Automatic publication of speculative geometry is no longer supported. Open the machine Visual Explorer for hierarchy 3D, engineering illustrations or protected CAD review.',
 },{status:410,headers:{'Cache-Control':'private, no-store'}});
}
