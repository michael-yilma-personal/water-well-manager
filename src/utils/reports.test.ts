import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import * as XLSX from 'xlsx';
import { generateExcelReport, summariseStrata } from './reports';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';

/**
 * Builds a pipe record with only the fields the strata summary reads. The rest
 * of PipeRecord is irrelevant here and filling it in would bury the intent.
 */
function pipe(
  n: number,
  startDepth: number,
  endDepth: number,
  formation: string,
  durationSeconds: number
): PipeRecord {
  const hours = durationSeconds / 3600;
  return {
    id: `pipe-${n}`,
    boreholeId: 'bh-1',
    pipeNumber: n,
    startDepth,
    endDepth,
    pipeLength: Number((endDepth - startDepth).toFixed(2)),
    startTime: new Date().toISOString(),
    endTime: new Date().toISOString(),
    durationSeconds,
    penetrationRate: Number(((endDepth - startDepth) / hours).toFixed(2)),
    formation,
    waterStrike: false,
    airPressure: 250,
    compressorPressure: 220,
    bitType: 'DTH Hammer - Button Bit',
    bitDiameter: 8.5,
    operator: 'James Wanjala',
    gpsCoordinates: { lat: 0, lng: 0 },
    remarks: '',
    synced: false,
  } as PipeRecord;
}

test('consecutive pipes through one formation collapse into a single band', () => {
  const bands = summariseStrata([
    pipe(1, 0, 5, 'Weathered Basalt', 3600),
    pipe(2, 5, 10, 'Weathered Basalt', 3600),
  ]);

  assert.equal(bands.length, 1);
  assert.equal(bands[0].formation, 'Weathered Basalt');
  assert.equal(bands[0].startDepth, 0);
  assert.equal(bands[0].endDepth, 10);
  assert.equal(bands[0].thickness, 10);
  assert.equal(bands[0].pipes, 2);
});

test('re-entering a formation reports two bands, not one that swallows the layer between', () => {
  // Basalt 0-10, granite 10-40, basalt again 40-60. Grouping by formation name
  // reported basalt as a single 0-60m/60m-thick band overlapping the granite,
  // so the summary claimed 90m of strata in a 60m hole.
  const bands = summariseStrata([
    pipe(1, 0, 10, 'Fresh Basalt', 1800),
    pipe(2, 10, 40, 'Fresh Granite', 21600),
    pipe(3, 40, 60, 'Fresh Basalt', 3600),
  ]);

  assert.equal(bands.length, 3);
  assert.deepEqual(
    bands.map((b) => [b.formation, b.startDepth, b.endDepth]),
    [
      ['Fresh Basalt', 0, 10],
      ['Fresh Granite', 10, 40],
      ['Fresh Basalt', 40, 60],
    ]
  );
  // The whole point: thicknesses tile the hole exactly once.
  assert.equal(
    bands.reduce((s, b) => s + b.thickness, 0),
    60
  );
});

test('average speed is weighted by time, so one fast thin pipe cannot inflate it', () => {
  // 90m in 9h (10 m/hr) and 1m in 0.01h (100 m/hr).
  // Unweighted mean of rates = 55 m/hr. Time-weighted truth = 91m / 9.01h ≈ 10.10.
  const bands = summariseStrata([
    pipe(1, 0, 90, 'Fresh Granite', 32400),
    pipe(2, 90, 91, 'Fresh Granite', 36),
  ]);

  assert.equal(bands.length, 1);
  assert.equal(Number(bands[0].avgRate.toFixed(2)), 10.1);
});

test('records arriving out of order are banded by depth, not by array order', () => {
  const bands = summariseStrata([
    pipe(3, 40, 60, 'Fresh Basalt', 3600),
    pipe(1, 0, 10, 'Fresh Basalt', 1800),
    pipe(2, 10, 40, 'Fresh Granite', 21600),
  ]);

  assert.deepEqual(
    bands.map((b) => [b.formation, b.startDepth, b.endDepth]),
    [
      ['Fresh Basalt', 0, 10],
      ['Fresh Granite', 10, 40],
      ['Fresh Basalt', 40, 60],
    ]
  );
});

test('a borehole with no pipes summarises to nothing rather than throwing', () => {
  assert.deepEqual(summariseStrata([]), []);
});

test('a zero-duration pipe does not produce an infinite rate', () => {
  const bands = summariseStrata([pipe(1, 0, 4.55, 'Topsoil & Alluvium', 0)]);

  assert.equal(bands.length, 1);
  assert.equal(Number.isFinite(bands[0].avgRate), true);
  assert.equal(bands[0].avgRate, 0);
});

/** The files an export hands over, in order. In a browser that is a blob behind a link; this catches the blobs. */
function handedOver(t: TestContext): Blob[] {
  const files: Blob[] = [];
  t.mock.method(URL, 'createObjectURL', (b: Blob) => (files.push(b), 'blob:test'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = globalThis as { document?: unknown };
  page.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  t.after(() => delete page.document);
  return files;
}

const hole = (more: object = {}) =>
  ({ name: 'BH-1', status: 'active', currentDepth: 0, gpsCoordinates: { lat: 0, lng: 0 }, ...more }) as Borehole;

/** The workbook the Excel export hands over. */
async function exported(t: TestContext, borehole: object, pipes: PipeRecord[], events: DrillingEvent[]) {
  const files = handedOver(t);
  await generateExcelReport(hole(borehole), pipes, events);
  return XLSX.read(await files[0].arrayBuffer());
}

const POSITIONS_NOT_RECORDED = (formula: object) =>
  [{ lat: 'x', lng: null, elevation: 'NaN' }, { lat: formula, lng: formula, elevation: formula }, { lat: 1.5 }, null, 'x'];

const formulaCells = (book: XLSX.WorkBook) => book.SheetNames.flatMap((name) => Object.entries(book.Sheets[name])
  .filter(([, cell]) => cell && typeof cell === 'object' && 'f' in cell).map(([at]) => `${name}!${at}`));

const refuelling = (details: unknown) => ({
  id: 'ev-1', boreholeId: 'bh-1', type: 'Refueling', title: 'Diesel', timestamp: '2026-12-15T08:00:00.000Z',
  isNPT: true, operator: 'A', depthAtEvent: 0, synced: true, details,
}) as DrillingEvent;

test('W-2: the Excel events sheet ends with Fuel Cost and Currency, after the headings it already had', async (t) => {
  const book = await exported(t, {}, [], [
    refuelling({ fuelLiters: 200, fuelCost: 32000, fuelCurrency: 'KES' }),
    refuelling({ fuelCost: 35200 }),
    refuelling({ fuelLiters: 200 }),
  ]);
  const [headings, ...rows] = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['Events & Downtime'], { header: 1, defval: '' });
  assert.deepEqual(headings, ['Timestamp', 'Event Type', 'Title', 'Depth at Event (m)', 'Duration (min)',
    'Downtime / Drilling', 'Operator', 'Fuel Liters', 'Water Strike L/min', 'Notes', 'Fuel Cost', 'Currency']);
  assert.deepEqual(rows.map((r) => r.slice(-2)), [[32000, 'KES'], [35200, 'not recorded'], ['', '']]);
});

test('RF-293: hand-made values in the free-form fields put no formula anywhere in the workbook', async (t) => {
  // An object with these keys is what the Excel library takes for a cell of its own.
  const formula = { t: 'n', v: 1, f: 'HYPERLINK("http://x.invalid","1")' };
  const everyField = {
    fuelLiters: formula, fuelCost: formula, fuelCurrency: formula, waterStrikeLpm: formula,
    waterStrikeDepth: formula, staticWaterLevel: formula, notes: formula,
  };
  const hostilePipe = {
    ...pipe(1, 0, 5, 'Weathered Basalt', 3600), waterStrike: true, pausedSeconds: 60, pauses: [{ reason: formula }],
    waterStrikeDetails: { depth: formula, flowRateLpm: formula, staticWaterLevel: formula },
  } as unknown as PipeRecord;
  const book = await exported(t, { gpsCoordinates: { lat: 0, lng: 0, elevation: formula } }, [hostilePipe], [
    refuelling(everyField),
    { ...refuelling(everyField), id: 'ev-2', type: 'Water Strike' },
    refuelling({ fuelCost: 100, fuelCurrency: formula, notes: '=1+1' }),
  ]);

  assert.deepEqual(formulaCells(book), []);

  const events = book.Sheets['Events & Downtime'];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(events, { header: 1, defval: '' }).slice(1);
  assert.deepEqual(rows[0].slice(-5), ['', '', '', '', ''], 'liters, L/min, notes, cost and currency are left empty');
  assert.deepEqual(rows[2].slice(-2), [100, 'not recorded'], 'a real cost stays, without the made-up currency');
  assert.deepEqual([events.J4.t, events.J4.v], ['s', '=1+1'], 'a note that starts with "=" is text');
});

test('RF-304: a position that is not two numbers is "Not recorded" in the Excel export, with no formula cell', async (t) => {
  const formula = { t: 'n', v: 1, f: '1+1' };
  const files = handedOver(t);
  for (const gpsCoordinates of POSITIONS_NOT_RECORDED(formula)) {
    await generateExcelReport(hole({ gpsCoordinates }), [], []);
    const book = XLSX.read(await files.pop()!.arrayBuffer());
    assert.deepEqual(formulaCells(book), []);
    const summary = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['Borehole Summary'], { header: 1, defval: '' });
    assert.deepEqual(summary.filter(([label]) => /GPS|Elevation/.test(String(label))),
      [['GPS Coordinates', 'Not recorded'], ['Elevation ASL (m)', '']], JSON.stringify(gpsCoordinates));
  }
});

test('RF-304: a real position is still printed in the Excel export', async (t) => {
  const book = await exported(t, { gpsCoordinates: { lat: -1.3142, lng: 36.7845, elevation: 1680 } }, [], []);
  const summary = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['Borehole Summary'], { header: 1, defval: '' });
  assert.deepEqual(summary.filter(([label]) => /GPS|Elevation/.test(String(label))),
    [['GPS Coordinates', '-1.3142, 36.7845'], ['Elevation ASL (m)', 1680]]);
});
