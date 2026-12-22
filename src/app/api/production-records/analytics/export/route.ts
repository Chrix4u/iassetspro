import { NextRequest, NextResponse } from 'next/server';
import { GET as getAnalytics } from '../route';
import {
  createMachinePerformancePdf, createMachinePerformanceWorkbook, MACHINE_REPORT_PRINT_CSP, renderMachinePerformancePrint,
  type MachinePerformanceExportData,
} from '@/lib/machine-performance-export';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

/** Deliberately delegate to the JSON report: one permission/scope/filter/calculation path. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const format = params.get('format');
  if (format !== 'xlsx' && format !== 'print' && format !== 'pdf') {
    return NextResponse.json({ success: false, error: 'Unsupported format (xlsx|print|pdf)' }, { status: 400, headers: privateHeaders });
  }

  const response = await getAnalytics(request);
  if (!response.ok) return response;
  const result = await response.json() as { success?: boolean; data?: MachinePerformanceExportData };
  if (!result.success || !result.data) {
    return NextResponse.json({ success: false, error: 'Report is not available for export' }, { status: 502, headers: privateHeaders });
  }
  // The analytics route already validates this query parameter.
  const groupedBy = params.get('groupBy') ?? 'site';
  if (format === 'print') {
    return new NextResponse(renderMachinePerformancePrint(result.data, groupedBy), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': MACHINE_REPORT_PRINT_CSP + "; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  const period = result.data.period.label.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 70);
  if (format === 'pdf') {
    const pdf = await createMachinePerformancePdf(result.data, groupedBy);
    return new NextResponse(new Uint8Array(pdf), {
      headers: { ...privateHeaders, 'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="machine-performance${period ? '-' + period : ''}.pdf"` },
    });
  }
  const workbook = createMachinePerformanceWorkbook(result.data, groupedBy);
  return new NextResponse(new Uint8Array(workbook), {
    headers: {
      ...privateHeaders,
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="machine-performance${period ? '-' + period : ''}.xlsx"`,
    },
  });
}
