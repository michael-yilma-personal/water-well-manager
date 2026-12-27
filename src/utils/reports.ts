import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Borehole, DrillingEvent, PipeRecord, ShiftLog } from '../types';
import { MIME_PDF, MIME_XLSX, saveReportFile } from './fileExport';
import { savedFuelCost } from './currency';
import { finiteNumber, pauseReasons, plainText } from './untyped';
import { listWaterStrikes, strikePipeIds } from './waterStrikes';

export interface StrataBand {
  formation: string;
  startDepth: number;
  endDepth: number;
  thickness: number;
  pipes: number;
  avgRate: number;
}

/**
 * Collapse a pipe log into the stratigraphic column the report prints.
 *
 * Bands are *contiguous runs* of one formation, not one row per formation name.
 * Grouping by name reported a formation the hole re-entered as a single band
 * spanning everything between the two encounters - basalt at 0-10m and 40-60m
 * became one 0-60m/60m-thick row that overlapped the granite in between, and
 * the thicknesses summed to more than the hole is deep.
 *
 * The rate is metres over hours for the whole band. Averaging the per-pipe
 * rates instead is an average of averages: it weights a 20-second pipe the same
 * as a two-hour one and reads far too fast.
 */
export function summariseStrata(pipeRecords: PipeRecord[]): StrataBand[] {
  interface Accumulator {
    formation: string;
    startDepth: number;
    endDepth: number;
    pipes: number;
    metres: number;
    seconds: number;
  }

  const ordered = [...pipeRecords].sort((a, b) => a.startDepth - b.startDepth);
  const bands: Accumulator[] = [];

  for (const r of ordered) {
    const current = bands[bands.length - 1];
    if (current && current.formation === r.formation) {
      current.endDepth = r.endDepth;
      current.pipes++;
      current.metres += r.endDepth - r.startDepth;
      current.seconds += r.durationSeconds;
    } else {
      bands.push({
        formation: r.formation,
        startDepth: r.startDepth,
        endDepth: r.endDepth,
        pipes: 1,
        metres: r.endDepth - r.startDepth,
        seconds: r.durationSeconds,
      });
    }
  }

  return bands.map((b) => {
    const hours = b.seconds / 3600;
    return {
      formation: b.formation,
      startDepth: b.startDepth,
      endDepth: b.endDepth,
      thickness: Number((b.endDepth - b.startDepth).toFixed(2)),
      pipes: b.pipes,
      // A pipe saved with no elapsed time would divide by zero and print Infinity.
      avgRate: hours > 0 ? b.metres / hours : 0,
    };
  });
}

/**
 * jsPDF's own `doc.save()` uses a browser-only download path that does nothing
 * inside the Android WebView, so we pull the bytes out and route them through
 * `saveReportFile` instead. See `fileExport.ts` for the details.
 */
function pdfToBase64(doc: jsPDF): string {
  const dataUri = doc.output('datauristring');
  return dataUri.substring(dataUri.indexOf('base64,') + 'base64,'.length);
}

/**
 * The borehole's position as the exports print it. The position is free-form
 * JSON on the server: a latitude and longitude are printed only when both are
 * numbers, and an elevation only when it is one (RF-304).
 */
function savedPosition(borehole: Borehole) {
  const gps: { lat?: unknown; lng?: unknown; elevation?: unknown } | null | undefined =
    borehole.gpsCoordinates;
  const lat = finiteNumber(gps?.lat);
  const lng = finiteNumber(gps?.lng);
  return {
    position: lat !== undefined && lng !== undefined ? { lat, lng } : null,
    elevation: finiteNumber(gps?.elevation),
  };
}

/** The photo of an event, for the "5. Site Photos" section. */
export interface ReportPhoto {
  eventId: string;
  /** Null when the photo could not be had: the section says so in its place. */
  image: { dataUrl: string; width: number; height: number } | null;
}

/** An event with its place in the section: "Photo n". */
interface NumberedPhoto {
  n: number;
  event: DrillingEvent;
  image: ReportPhoto['image'];
}

const eventTime = (ev: DrillingEvent) =>
  new Date(ev.timestamp).toLocaleDateString() + ' ' + new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// The page as the photo section uses it, in mm. The tables have the same side
// margins; the footer's text starts at 286.
const PAGE_TOP = 20;
const PAGE_BOTTOM = 282;
const COLUMN_LEFT = [14, 108];
const COLUMN_WIDTH = 88;
// A 4:3 photo fills the column, and three rows with short captions fill a page.
const PHOTO_MAX_HEIGHT = 66;
const NO_PHOTO_HEIGHT = 40;
const CAPTION_SIZE = 8;
const MM_PER_POINT = 25.4 / 72;

// What the PDF's own fonts have: Latin-1, and the rest of Windows-1252.
const IN_FONT = /[\n\x20-\x7E\xA0-\xFFŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™]/;
const PLAIN_SYMBOLS: Record<string, string> = {
  '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '→': '->', '←': '<-', '↔': '<->', '⇒': '=>',
  '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u2015': '—', '\u2032': "'", '\u2033': '"', '\u2044': '/',
  '\u03BC': 'µ', '\u03A9': 'ohm', '₂': '2', '₃': '3', '\t': ' ', '\r': ' ',
};

/**
 * The text with only characters the PDF's font has. One other character would
 * make jsPDF write the whole line in a two-byte form, which prints as garbage
 * and wider than it was measured (RF-309).
 */
const printable = (text: string): string =>
  // By code point, so that an emoji is one character; composed, so that an
  // accent typed separately joins its letter.
  Array.from(text.normalize('NFC'), (c) => {
    if (IN_FONT.test(c)) return c;
    if (c in PLAIN_SYMBOLS) return PLAIN_SYMBOLS[c];
    if (/\p{Zs}/u.test(c)) return ' ';
    // Joiners, control characters and marks on the character before: nothing of their own.
    return /[\p{Cf}\p{Cc}\p{Mn}]/u.test(c) ? '' : '?';
  }).join('');

/** A photo with its caption, measured: what one cell of the section holds. */
function layOutPhoto(doc: jsPDF, { n, event, image }: NumberedPhoto) {
  const scale = image ? Math.min(COLUMN_WIDTH / image.width, PHOTO_MAX_HEIGHT / image.height) : 0;
  const width = image ? image.width * scale : COLUMN_WIDTH;
  const height = image ? image.height * scale : NO_PHOTO_HEIGHT;

  const type = printable(event.type);
  const title = printable(plainText(event.title)).trim();
  const operator = printable(plainText(event.operator)).trim();
  const details = [
    title ? `${type}: ${title}` : type,
    `Depth ${event.depthAtEvent.toFixed(1)} m, ${printable(eventTime(event))}`,
    ...(operator ? [`Operator: ${operator}`] : []),
  ];

  // A title has no limit. A caption too long for a page of its own, together
  // with its photo, is set smaller, since the two stay on one page.
  const room = PAGE_BOTTOM - PAGE_TOP - 6 - height;
  let size = CAPTION_SIZE;
  let lines: string[];
  let lineHeight: number;
  do {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    lines = [`Photo ${n}`, ...details.flatMap((d) => doc.splitTextToSize(d, COLUMN_WIDTH) as string[])];
    lineHeight = size * MM_PER_POINT * 1.25;
    size -= 0.5;
  } while (lines.length * lineHeight > room && size >= 3);

  return { image, width, height, lines, lineHeight, fontSize: size + 0.5, total: height + 1.5 + lines.length * lineHeight };
}

/** Section 5: two photos across, each over its caption, on as many pages as they take. */
function addPhotoSection(doc: jsPDF, photos: NumberedPhoto[], startY: number): void {
  let y = startY;
  for (let i = 0; i < photos.length; i += 2) {
    const row = photos.slice(i, i + 2).map((p) => layOutPhoto(doc, p));
    const rowHeight = Math.max(...row.map((cell) => cell.total));
    const headingHeight = i === 0 ? 4 : 0;

    if (y + headingHeight + rowHeight > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE_TOP;
    }
    doc.setTextColor(30, 41, 59);
    if (i === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('5. Site Photos', 14, y);
      y += headingHeight;
    }

    row.forEach((cell, column) => {
      const x = COLUMN_LEFT[column];
      if (cell.image) {
        doc.addImage(cell.image.dataUrl, 'JPEG', x, y, cell.width, cell.height);
      } else {
        doc.setFillColor(241, 245, 249);
        doc.rect(x, y, cell.width, cell.height, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.text('Photo not available', x + cell.width / 2, y + cell.height / 2, { align: 'center' });
      }
      doc.setFontSize(cell.fontSize);
      cell.lines.forEach((line, l) => {
        doc.setFont('helvetica', l === 0 ? 'bold' : 'normal');
        doc.text(line, x, y + cell.height + 1.5 + (l + 0.8) * cell.lineHeight);
      });
    });
    y += rowHeight + 6;
  }
}

/**
 * Generate a professional Borehole Completion & Pipe Log PDF Report.
 * With `photos`, it ends with a section of them, in the order of `events`.
 */
export async function generateBoreholePDF(
  borehole: Borehole,
  pipeRecords: PipeRecord[],
  events: DrillingEvent[],
  photos: ReportPhoto[] = []
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Color theme: Deep Navy and Slate Gray
  const primaryColor: [number, number, number] = [15, 32, 67];
  const secondaryColor: [number, number, number] = [70, 80, 95];

  // Header banner
  doc.setFillColor(...primaryColor);
  doc.rect(0, 0, 210, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('BOREHOLE COMPLETION REPORT', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Project: ${borehole.project} | Borehole: ${borehole.name}`, 14, 21);

  // Metadata block
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Borehole & Rig Details', 14, 38);

  const totalPipes = pipeRecords.length;
  const totalDepth = borehole.currentDepth;
  const totalSeconds = pipeRecords.reduce((acc, r) => acc + r.durationSeconds, 0);
  const avgPenRate =
    totalSeconds > 0 ? (totalDepth / (totalSeconds / 3600)).toFixed(2) : '0.00';
  // The same strikes every screen counts: marked pipes and Water Strike events.
  const strikes = listWaterStrikes(pipeRecords, events);
  const { position, elevation } = savedPosition(borehole);
  const pipesWithStrike = strikePipeIds(strikes);
  const waterStrikeDepth =
    strikes.length === 0
      ? 'None recorded'
      : strikes.length === 1
        ? `${strikes[0].depth} m`
        : `${strikes[0].depth} m (shallowest of ${strikes.length})`;

  autoTable(doc, {
    startY: 42,
    head: [['Detail', 'Value', 'Detail', 'Value']],
    body: [
      ['Borehole Name', borehole.name, 'Client / Community', borehole.client || ''],
      ['Drilling Rig', borehole.rigName, 'Target Depth (m)', `${borehole.targetDepth} m`],
      ['Current Depth (m)', `${borehole.currentDepth} m`, 'Casing Depth (m)', `${borehole.casingInstalledDepth || 0} m`],
      ['Total Pipes Drilled', `${totalPipes}`, 'Average Drilling Rate', `${avgPenRate} m/hr`],
      ['Water Strike Depth', waterStrikeDepth, 'Drill Bit Type', borehole.bitType],
      [
        'GPS Position',
        position ? `${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}` : 'Not recorded',
        'Elevation (m)',
        elevation !== undefined ? `${elevation} m above sea level` : 'Not recorded',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: primaryColor, textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    styles: { cellPadding: 2.5 },
  });

  // Section 2: Formations
  const yAfterMeta = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('2. Formations', 14, yAfterMeta);

  const strataRows = summariseStrata(pipeRecords).map((band) => [
    `${band.startDepth.toFixed(2)} m - ${band.endDepth.toFixed(2)} m`,
    band.formation,
    `${band.thickness.toFixed(2)} m`,
    band.pipes,
    `${band.avgRate.toFixed(2)} m/hr`,
  ]);

  autoTable(doc, {
    startY: yAfterMeta + 4,
    head: [['Depth From - To', 'Formation', 'Thickness', 'Pipes', 'Drilling Rate (m/hr)']],
    body: strataRows.length > 0 ? strataRows : [['No formation logged yet', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: secondaryColor, textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 8.5 },
    styles: { cellPadding: 2.5 },
  });

  // Section 3: Complete Pipe Log Table
  const yAfterLith = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('3. Pipe Log', 14, yAfterLith);

  const pipeRows = pipeRecords.map((r) => [
    `#${r.pipeNumber}`,
    `${r.startDepth.toFixed(2)} - ${r.endDepth.toFixed(2)}m`,
    `${r.pipeLength.toFixed(2)}m`,
    `${Math.round(r.durationSeconds / 60)} min`,
    `${r.penetrationRate.toFixed(1)}`,
    r.formation,
    r.bitType,
    pipesWithStrike.has(r.id) ? 'YES (Strike)' : 'No',
    r.operator,
    r.remarks || '',
  ]);

  autoTable(doc, {
    startY: yAfterLith + 4,
    head: [['Pipe #', 'Depth From - To', 'Length', 'Drilling Time', 'Drilling Rate (m/hr)', 'Formation', 'Bit', 'Water Strike', 'Operator', 'Remarks']],
    body: pipeRows.length > 0 ? pipeRows : [['-', 'No pipes logged yet', '-', '-', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    headStyles: { fillColor: primaryColor, textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
    bodyStyles: { fontSize: 7 },
    styles: { cellPadding: 1.5 },
    // Remarks are free text; give them the room and let them wrap.
    columnStyles: { 9: { cellWidth: 38 } },
  });

  // Section 4: NPT & Field Operations Events
  const yAfterPipes = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Add new page if close to bottom
  if (yAfterPipes > 240) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('4. Events & Downtime', 14, 20);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('4. Events & Downtime', 14, yAfterPipes);
  }

  const imageOf = new Map(photos.map((p) => [p.eventId, p.image]));
  const numbered: NumberedPhoto[] = events
    .filter((ev) => imageOf.has(ev.id))
    .map((event, i) => ({ n: i + 1, event, image: imageOf.get(event.id) ?? null }));
  const numberOf = new Map(numbered.map((p) => [p.event.id, p.n]));

  const eventRows = events.map((ev) => [
    eventTime(ev),
    ev.type,
    `${ev.depthAtEvent.toFixed(1)} m`,
    ev.durationMinutes ? `${ev.durationMinutes} min` : '-',
    ev.isNPT ? 'Downtime' : '-',
    numberOf.has(ev.id)
      ? [plainText(ev.title).trim(), `Photo ${numberOf.get(ev.id)}`].filter(Boolean).join('\n')
      : ev.title,
    ev.operator,
  ]);

  const eventStartY = yAfterPipes > 240 ? 24 : yAfterPipes + 4;
  autoTable(doc, {
    startY: eventStartY,
    head: [['Time', 'Event Type', 'Depth', 'Duration', 'Downtime', 'Title', 'Operator']],
    body: eventRows.length > 0 ? eventRows : [['-', 'No events logged', '-', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: secondaryColor, textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8 },
    styles: { cellPadding: 2 },
    // A row is not parted, so that "Photo n" stays with its title (RF-308).
    // Without photos the table breaks as it always has.
    rowPageBreak: numbered.length > 0 ? 'avoid' : 'auto',
  });

  if (numbered.length > 0) {
    const yAfterEvents = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
    addPhotoSection(doc, numbered, yAfterEvents);
  }

  // Footer on all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 140, 160);
    doc.text(
      `BoreRecord Field - ${borehole.name} | Page ${i} of ${totalPages} | Generated: ${new Date().toLocaleString()}`,
      14,
      288
    );
  }

  // Save PDF
  const filename = `${borehole.name.replace(/[^a-zA-Z0-9-_]/g, '_')}_Completion_Report.pdf`;
  await saveReportFile(pdfToBase64(doc), filename, MIME_PDF);
}

/**
 * Generate a multi-sheet Excel Workbook (.xlsx) with all borehole data, pipes, lithology, and events
 */
export async function generateExcelReport(
  borehole: Borehole,
  pipeRecords: PipeRecord[],
  events: DrillingEvent[],
  shiftLogs: ShiftLog[] = []
): Promise<void> {
  const wb = XLSX.utils.book_new();
  // The same strikes every screen counts: marked pipes and Water Strike events.
  const strikes = listWaterStrikes(pipeRecords, events);
  const { position, elevation } = savedPosition(borehole);

  // Sheet 1: Borehole Summary
  const summaryData = [
    ['WATER WELL DRILLING MANAGEMENT - BOREHOLE SUMMARY'],
    ['Generated At', new Date().toLocaleString()],
    [],
    ['Borehole Name', borehole.name],
    ['Project', borehole.project],
    ['Client', borehole.client || '—'],
    ['Rig Name', borehole.rigName],
    ['Target Depth (m)', borehole.targetDepth],
    ['Current Depth (m)', borehole.currentDepth],
    ['Default Pipe Length (m)', borehole.defaultPipeLength],
    ['Primary Bit Type', borehole.bitType],
    ['Bit Diameter (in)', borehole.bitDiameter],
    ['GPS Coordinates', position ? `${position.lat}, ${position.lng}` : 'Not recorded'],
    ['Elevation ASL (m)', elevation ?? ''],
    ['Status', borehole.status.toUpperCase()],
    ['Total Pipes Drilled', pipeRecords.length],
    ['Water Strikes', strikes.length],
    [
      'Avg Penetration Rate (m/hr)',
      pipeRecords.length > 0
        ? (
            borehole.currentDepth /
            (pipeRecords.reduce((s, p) => s + p.durationSeconds, 0) / 3600 || 1)
          ).toFixed(2)
        : '0.00',
    ],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Borehole Summary');

  // Sheet 2: Pipe Log
  // A pipe's strike columns come from its shallowest strike, whether it was
  // saved on the pipe or logged as a Water Strike event that falls on it.
  const strikeOfPipe = (id: string) => strikes.find((s) => s.pipeId === id);
  const pipeTable = pipeRecords.map((r) => ({
    'Pipe #': r.pipeNumber,
    'Start Depth (m)': r.startDepth,
    'End Depth (m)': r.endDepth,
    'Pipe Length (m)': r.pipeLength,
    'Start Time': new Date(r.startTime).toLocaleString(),
    'End Time': new Date(r.endTime).toLocaleString(),
    'Drilling Time (min)': Math.round(r.durationSeconds / 60),
    'Paused (min)': r.pausedSeconds ? Math.round(r.pausedSeconds / 60) : 0,
    'Pause Reasons': pauseReasons(r.pauses).join('; '),
    'Penetration Rate (m/hr)': r.penetrationRate,
    'Geological Formation': r.formation,
    'Water Strike?': strikeOfPipe(r.id) ? 'YES' : 'No',
    'Water Strike Flow (L/min)': strikeOfPipe(r.id)?.flowRateLpm ?? '',
    'Static Water Level (m)': strikeOfPipe(r.id)?.staticWaterLevel ?? '',
    'Air Pressure (PSI)': r.airPressure,
    'Compressor Pressure (PSI)': r.compressorPressure,
    'Bit Type': r.bitType,
    'Bit Diameter': r.bitDiameter,
    Operator: r.operator,
    Remarks: r.remarks,
  }));
  const wsPipes = XLSX.utils.json_to_sheet(pipeTable);
  XLSX.utils.book_append_sheet(wb, wsPipes, 'Pipe Log');

  // Sheet 3: Events & NPT
  const eventTable = events.map((ev) => {
    const fuel = savedFuelCost(ev.details);
    return {
      Timestamp: new Date(ev.timestamp).toLocaleString(),
      'Event Type': ev.type,
      Title: ev.title,
      'Depth at Event (m)': ev.depthAtEvent,
      'Duration (min)': ev.durationMinutes ?? '',
      'Downtime / Drilling': ev.isNPT ? 'Downtime' : 'Operational',
      Operator: ev.operator,
      'Fuel Liters': finiteNumber(ev.details.fuelLiters) ?? '',
      'Water Strike L/min': finiteNumber(ev.details.waterStrikeLpm) ?? '',
      Notes: plainText(ev.details.notes),
      'Fuel Cost': fuel?.cost ?? '',
      Currency: fuel ? fuel.currency ?? 'not recorded' : '',
    };
  });
  const wsEvents = XLSX.utils.json_to_sheet(eventTable);
  XLSX.utils.book_append_sheet(wb, wsEvents, 'Events & Downtime');

  // Sheet 4: Shift Logs
  const shiftTable = shiftLogs.map((sh) => ({
    Date: sh.date,
    Shift: sh.shiftName,
    Driller: sh.drillerName,
    Supervisor: sh.supervisorName,
    'Start Depth (m)': sh.startDepth,
    'End Depth (m)': sh.endDepth,
    'Meters Drilled': sh.metersDrilledToday,
    'Productive Hours': sh.productiveHours,
    'Downtime Hours': sh.nonProductiveHours,
    'Fuel Used (L)': sh.fuelUsedLiters,
    Notes: sh.notes,
  }));
  const wsShifts = XLSX.utils.json_to_sheet(shiftTable);
  XLSX.utils.book_append_sheet(wb, wsShifts, 'Shift Logs');

  // Save Workbook
  const filename = `${borehole.name.replace(/[^a-zA-Z0-9-_]/g, '_')}_Drilling_Data.xlsx`;
  const base64 = XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
  await saveReportFile(base64, filename, MIME_XLSX);
}

/**
 * Convenience wrapper for generating shift report PDF directly from current records
 */
export function generateShiftReportPDF(
  borehole: Borehole,
  pipeRecords: PipeRecord[],
  events: DrillingEvent[],
  photos?: ReportPhoto[]
): Promise<void> {
  return generateBoreholePDF(borehole, pipeRecords, events, photos);
}

/**
 * Convenience wrapper for generating Excel report
 */
export function generateBoreholeExcelReport(
  borehole: Borehole,
  pipeRecords: PipeRecord[],
  events: DrillingEvent[]
): Promise<void> {
  return generateExcelReport(borehole, pipeRecords, events);
}
