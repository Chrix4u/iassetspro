import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { weeklyMetricHeading } from './weekly-reporting-labels';

type Cell = string | number;
type Metrics = Record<string, number | null | undefined>;

/** A serializable view of the same response used by Machine Performance Reports. */
export interface MachinePerformanceExportData {
  period: { kind: string; label: string; since: string; until: string };
  units: string;
  attributionRule: string;
  fleet: Metrics;
  completion: { expected: number; submitted: number; approved: number; incomplete: number; outstanding: number };
  unresolvedDiscrepancies: number;
  hasProvisionalEngineeringData: boolean;
  groups: (Partial<Record<MetricField, number | null>> & {
    group: string; label?: string; machines: number; incomplete: number; outstandingDiscrepancies: number; provisional: boolean;
  })[];
  downtimeRanking: { assetTag: string; dtE: number; nf: number; provisional: boolean }[];
}

const metricFields = [
  ['atTotal', 'at'], ['stTotal', 'st'], ['otTotal', 'ot'], ['dtPTotal', 'dtP'],
  ['dtETotal', 'dtE'], ['nfTotal', 'nf'], ['mtbf', 'mtbf'], ['mttr', 'mttr'],
  ['availabilityPct', 'avail'], ['failureRatePer100OpMinutes', 'failRate'], ['utilizationPct', 'util'],
] as const;
type MetricField = (typeof metricFields)[number][0];

const cell = (v: number | null | undefined): Cell => v == null ? 'N/A' : v;
const groupLabel = (v: string) => v === 'line' ? 'Area / line' : v.charAt(0).toUpperCase() + v.slice(1);
const yesNo = (value: boolean) => value ? 'Yes' : 'No';
const dateOnly = (value: string) => value.slice(0, 10);

function reportSections(data: MachinePerformanceExportData, groupedBy: string) {
  const { period, completion } = data;
  const summary: Cell[][] = [
    ['Item', 'Value'], ['Report', 'Machine Performance Report'],
    ['Period', period.label], ['Starts (inclusive)', dateOnly(period.since)], ['Ends (exclusive)', dateOnly(period.until)],
    ['Grouped by', groupLabel(groupedBy)], ['Units', data.units], ['Attribution', data.attributionRule],
    ['Data source', 'Production records and engineering outage events'],
    ...metricFields.map(([field, label]) => [weeklyMetricHeading(label), cell(data.fleet[field])]),
    ['Expected', completion.expected], ['Submitted', completion.submitted], ['Approved', completion.approved],
    ['Incomplete', completion.incomplete], ['Outstanding', completion.outstanding],
    ['Unresolved discrepancies', data.unresolvedDiscrepancies],
    ['Provisional engineering data', yesNo(data.hasProvisionalEngineeringData)],
  ];
  const groups: Cell[][] = [
    ['Group', 'Machine-weeks', ...metricFields.map(([, label]) => weeklyMetricHeading(label)), 'Incomplete', 'Unresolved discrepancies', 'Provisional'],
    ...data.groups.map((group) => [
      group.label ?? group.group, group.machines, ...metricFields.map(([field]) => cell(group[field])),
      group.incomplete, group.outstandingDiscrepancies, yesNo(group.provisional),
    ]),
  ];
  const ranking: Cell[][] = [
    ['Machine code', weeklyMetricHeading('dtE'), weeklyMetricHeading('nf'), 'Provisional'],
    ...data.downtimeRanking.map(row => [row.assetTag, row.dtE, row.nf, yesNo(row.provisional)]),
  ];
  return { summary, groups, ranking };
}

export function createMachinePerformanceWorkbook(data: MachinePerformanceExportData, groupedBy: string): Buffer {
  const { summary, groups, ranking } = reportSections(data, groupedBy);
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of [['Summary', summary], ['Groups', groups], ['Downtime ranking', ranking]] as const) {
    // Array-of-arrays stores text as strings, never user-supplied Excel formulas.
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = rows[0].map((heading, index) => ({
      wch: Math.max(15, Math.min(name === 'Summary' && index === 1 ? 85 : 36,
        Math.max(String(heading).length, ...rows.slice(1, 60).map(row => String(row[index] ?? '').length)) + 2)),
    }));
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/** Also embedded as HTML metadata, so document-specific policy survives a Blob link. */
export const MACHINE_REPORT_PRINT_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

const esc = (v: Cell): string => String(v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function htmlTable(rows: Cell[][], empty: string): string {
  const [header, ...body] = rows;
  if (body.length === 0) return '<p>' + esc(empty) + '</p>';
  return '<table><thead><tr>' + header.map(v => '<th scope="col">' + esc(v) + '</th>').join('')
    + '</tr></thead><tbody>' + body.map(row => '<tr>' + row.map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('')
    + '</tbody></table>';
}

export function renderMachinePerformancePrint(data: MachinePerformanceExportData, groupedBy: string): string {
  const { summary, groups, ranking } = reportSections(data, groupedBy);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${esc(MACHINE_REPORT_PRINT_CSP)}">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Machine Performance Report</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font: 13px/1.4 system-ui, sans-serif; color: #172733; margin: 1.5rem; }
h1, h2 { margin-bottom: .4em; } table { border-collapse: collapse; width:100%; margin:0 0 1.4rem; }
th, td { border:1px solid #a8b5bf; padding:.32rem .42rem; text-align:left; overflow-wrap:anywhere; }
th { background:#eef3f6; } td { font-variant-numeric:tabular-nums; }
thead { display:table-header-group; } tr { break-inside:avoid; }
.summary { max-width: 55rem; } .table-wrap { overflow:auto; } .print-tip { padding:.6em; background:#eef3f6; }
@media print { body { margin:0; font-size: 8pt; } .print-tip { display:none; } .table-wrap { overflow:visible; }
th, td { padding: 2.5pt; } h1, h2 { break-after:avoid; } }
</style></head><body><main><h1>Machine Performance Report</h1>
<p>${esc(data.period.label)} · Grouped by ${esc(groupLabel(groupedBy))}</p>
<p class="print-tip"><strong>Print / Save as PDF:</strong> use your browser’s Print command (Ctrl+P or Command+P).</p>
<section class="summary"><h2>Summary</h2>${htmlTable(summary, 'No summary available.')}</section>
<section><h2>Grouped results</h2><div class="table-wrap">${htmlTable(groups, 'No groups in this selection.')}</div></section>
<section><h2>Engineering downtime ranking</h2>${htmlTable(ranking, 'No machines in this selection.')}</section>
</main></body></html>`;
}

/** Generate a directly downloadable A4 landscape PDF from the same report sections. */
export function createMachinePerformancePdf(data: MachinePerformanceExportData, groupedBy: string): Promise<Buffer> {
  const { summary, groups, ranking } = reportSections(data, groupedBy);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, info: { Title: 'Machine Performance Report' } });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom;
    function pageHeader() {
      doc.fillColor('#172733').font('Helvetica-Bold').fontSize(16).text('Machine Performance Report', left, 32);
      doc.font('Helvetica').fontSize(9).text(
        `${data.period.label} · ${dateOnly(data.period.since)} to ${dateOnly(data.period.until)} (end exclusive) · ${groupLabel(groupedBy)} grouping`,
        { width },
      ).moveDown(0.65);
    }

    function table(title: string, rows: Cell[][], weights: number[]) {
      const sizes = weights.map(w => width * w / weights.reduce((sum, w) => sum + w, 0));
      function sectionTitle() {
        doc.fillColor('#172733').font('Helvetica-Bold').fontSize(11).text(title, left, doc.y).moveDown(0.3);
      }
      function style(header: boolean) { doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#172733'); }
      function value(val: Cell) {
        return typeof val === 'number' && !Number.isInteger(val) ? val.toFixed(2) : String(val);
      }
      function height(row: Cell[], header: boolean) {
        style(header);
        return Math.min(130, Math.max(14, ...row.map((v, i) => doc.heightOfString(value(v), { width: sizes[i] - 8 }) + 7)));
      }
      function draw(row: Cell[], header: boolean, shade = false) {
        const rowHeight = height(row, header), y = doc.y;
        doc.rect(left, y, width, rowHeight).fill(header ? '#e3eaf0' : shade ? '#f6f8fa' : '#ffffff');
        style(header);
        let x = left;
        row.forEach((v, i) => {
          doc.text(value(v), x + 4, y + 3, { width: sizes[i] - 8, height: rowHeight - 6, ellipsis: true });
          x += sizes[i];
        });
        doc.x = left;
        doc.y = y + rowHeight;
      }
      const [header, ...body] = rows;
      if (doc.y + 32 + height(header, true) + (body.length ? height(body[0], false) : 14) > bottom) {
        doc.addPage();
        pageHeader();
      }
      sectionTitle();
      if (!body.length) {
        doc.font('Helvetica').fontSize(9).text('No data in this selection.').moveDown(0.8);
        return;
      }
      draw(header, true);
      for (const [i, row] of body.entries()) {
        if (doc.y + height(row, false) > bottom) {
          doc.addPage();
          pageHeader();
          sectionTitle();
          draw(header, true);
        }
        draw(row, false, i % 2 === 1);
      }
      doc.moveDown(0.75);
    }

    pageHeader();
    table('Summary', summary, [3, 7]);
    const compact = ['Group', 'Machine-weeks', 'AT', 'ST', 'OT', 'DT-P', 'DT-E', 'NF', 'MTBF', 'MTTR', 'AV %', 'FR /100 min', 'UT %', 'Incomplete', 'Unresolved', 'Provisional'];
    table('Grouped results', [compact, ...groups.slice(1)], [3, 1.4, ...Array<number>(11).fill(1), 1.3, 1.3, 1.3]);
    table('Engineering downtime ranking', ranking, [2, 2, 2, 1]);
    doc.end();
  });
}
