import {NextRequest} from 'next/server';
import {retiredLegacy3D} from '@/lib/assets/retired-legacy-3d';
export function GET(request:NextRequest){return retiredLegacy3D(request);}
