import { NextRequest, NextResponse } from 'next/server';
import { documentScope,documentPlantFilter,assertDocumentPlant,requireDocument,documentAccessFailure,DocumentAccessError } from '@/lib/document-access';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { EdmsService,DOCUMENT_CATEGORIES,DOCUMENT_STATUSES,type DocumentCategory,type DocumentStatus,type DocumentDiscipline } from '@/services/documents/edms.service';

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'documents.view') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '20', 10);
    const search = searchParams.get('search') || undefined;
    const category = searchParams.get('category') as DocumentCategory|null;
    const status = searchParams.get('status') as DocumentStatus|null;
    const discipline = searchParams.get('discipline') as DocumentDiscipline|null;
    if((category&&!DOCUMENT_CATEGORIES.includes(category))||(status&&!DOCUMENT_STATUSES.includes(status)))throw new DocumentAccessError(400,'Invalid document filter');
    const scope=await documentScope(request,session);
    const plantFilter=documentPlantFilter(scope,searchParams.get('plantId'));
    const area = searchParams.get('area') || undefined;
    const folderPath = searchParams.get('folderPath') || undefined;
    const sortBy = searchParams.get('sortBy') || undefined;
    const sortOrder = (searchParams.get('sortOrder') || 'desc') as 'asc' | 'desc';

    const result = await EdmsService.listDocuments({
      page, limit, search, category:category??undefined, status:status??undefined, discipline:discipline??undefined,
      ...plantFilter, area, folderPath, sortBy, sortOrder,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    const denied=documentAccessFailure(error);if(denied)return denied;
    const message = error instanceof Error ? error.message : 'Failed to list documents';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'documents.upload') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json();
    const { title, description, category, subcategory, discipline, plantId, area, folderPath, fileSize, fileMimeType, fileUrl, thumbnailUrl } = body;

    if (!title) {
      return NextResponse.json({ success: false, error: 'Title is required' }, { status: 400 });
    }
    if (!category) {
      return NextResponse.json({ success: false, error: 'Category is required' }, { status: 400 });
    }

    const scope=await documentScope(request,session);
    const target=plantId??scope.plantId;
    if(typeof target!=='string'||!target.trim())throw new DocumentAccessError(400,'Select a plant for the document');
    await assertDocumentPlant(scope,session,target,true);
    const document = await EdmsService.createDocument({
      title,
      description,
      category,
      subcategory,
      discipline,
      plantId:target,
      area,
      folderPath,
      fileSize,
      fileMimeType,
      fileUrl,
      thumbnailUrl,
      createdById: session.userId,
    });

    return NextResponse.json({ success: true, data: document }, { status: 201 });
  } catch (error: unknown) {
    const denied=documentAccessFailure(error);if(denied)return denied;
    const message = error instanceof Error ? error.message : 'Failed to create document';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
