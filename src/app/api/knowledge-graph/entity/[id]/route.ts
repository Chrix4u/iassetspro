import { NextRequest, NextResponse } from 'next/server';
import { authorizeKnowledgeGraph } from '@/lib/knowledge-graph-access';
import { KnowledgeGraphService } from '@/services/knowledgeGraph.service';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access=await authorizeKnowledgeGraph(request);
    if(!access.ok)return access.response;

    const { id } = await params;
    const plantId=access.plantId;

    const details = await KnowledgeGraphService.getEntityDetails(id, plantId);

    return NextResponse.json({ success: true, data: details },{headers:{'Cache-Control':'private, no-store'}});
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: 'Entity lookup failed' }, { status: 500 });
  }
}
