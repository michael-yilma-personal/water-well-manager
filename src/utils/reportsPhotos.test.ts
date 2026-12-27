import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { inflateSync } from 'node:zlib';
import type { ReportPhoto } from './reports';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';

// R-1: the "5. Site Photos" section, read back from the PDF file itself.
// See reportsPdf.test.ts for why the PDF library is handed over like this.
const library = import.meta.resolve('jspdf');
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'jspdf'
      ? { url: `data:text/javascript,import * as m from '${library}'; export default m.jsPDF;`, format: 'module', shortCircuit: true }
      : next(specifier, context),
});

// ---------------------------------------------------------------------------
// Reading a PDF: what is drawn, where, in mm from the top left of the page
// ---------------------------------------------------------------------------

interface Box { page: number; left: number; right: number; top: number; bottom: number }
interface Text extends Box { text: string; baseline: number }
interface Image extends Box { id: string; pixels: [number, number]; clipped: boolean }
interface Pdf { pages: number; streams: string[]; texts: Text[]; images: Image[]; raw: string }

const MM = 25.4 / 72;
const TOKEN = /\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>|\/[^\s/<>[\]()]+|[-+]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*]+|[[\]]/g;
type Matrix = [number, number, number, number, number, number];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

function bytesOf(token: string): string {
  return token.startsWith('<')
    ? (token.slice(1, -1).replace(/\s/g, '').match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join('')
    : token.slice(1, -1).replace(/\\([0-7]{1,3}|[\s\S])/g, (_, c: string) =>
        /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '\r', t: '\t' } as Record<string, string>)[c] ?? c);
}
function stringOf(token: string): string {
  const plain = bytesOf(token);
  if (!plain.includes('\0')) return plain;
  let wide = '';
  for (let i = 0; i + 1 < plain.length; i += 2) wide += String.fromCharCode(plain.charCodeAt(i) * 256 + plain.charCodeAt(i + 1));
  return wide;
}

async function readPdf(file: Blob): Promise<Pdf> {
  const { jsPDF } = await import(library) as typeof import('jspdf');
  const ruler = new jsPDF({ unit: 'mm', format: 'a4' });
  const raw = Buffer.from(await file.arrayBuffer()).toString('latin1');
  assert.equal(raw.slice(0, 5), '%PDF-');
  const objects = new Map([...raw.matchAll(/(?:^|\n)(\d+) 0 obj\s([\s\S]*?)\bendobj/g)].map((m) => [m[1], m[2]]));
  const named = (name: string) => objects.get(new RegExp(`/${name} (\\d+) 0 R`).exec(raw)?.[1] ?? '') ?? '';
  const streamOf = (object: string): string => {
    const body = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(object)?.[1] ?? '';
    return /\/FlateDecode/.test(object.split('stream')[0]) ? inflateSync(Buffer.from(body, 'latin1')).toString('latin1') : body;
  };

  const kids = /\/Kids \[([^\]]*)\]/.exec(raw)![1].match(/\d+(?= 0 R)/g)!;
  const streams = kids.map((kid) => streamOf(objects.get(/\/Contents (\d+)/.exec(objects.get(kid)!)![1])!));
  const texts: Text[] = [];
  const images: Image[] = [];

  streams.forEach((stream, index) => {
    const page = index + 1;
    const height = Number(/\/MediaBox \[\S+ \S+ \S+ ([\d.]+)/.exec(objects.get(kids[index])!)![1]);
    let state = { ctm: [1, 0, 0, 1, 0, 0] as Matrix, clipped: false, font: '', size: 0, leading: 0 };
    const saved: (typeof state)[] = [];
    let line: Matrix = [1, 0, 0, 1, 0, 0];
    let cursor = line;
    let args: string[] = [];
    const num = (fromEnd: number) => Number(args[args.length - fromEnd]);
    const next = (x: number, y: number) => { line = times([1, 0, 0, 1, x, y], line); cursor = line; };
    const show = (text: string, bytes = '') => {
      const at = times(cursor, state.ctm);
      const size = state.size * Math.hypot(at[2], at[3]);
      ruler.setFont('helvetica', /Bold/.test(named(state.font)) ? 'bold' : 'normal');
      ruler.setFontSize(size);
      // The report's own fonts have one byte per character. A string written with two is
      // drawn byte by byte, each zero as the font's blank (278/1000 of the size).
      const spread = /\/Type1\b/.test(named(state.font)) && bytes.includes('\0');
      const width = spread
        ? ruler.getTextWidth(bytes.replace(/\0/g, '')) + (bytes.split('\0').length - 1) * 0.278 * size * MM
        : ruler.getTextWidth(text);
      cursor = times([1, 0, 0, 1, width / MM, 0], cursor);
      const left = at[4] * MM;
      const baseline = (height - at[5]) * MM;
      if (text.trim()) texts.push({
        page, text, left, right: left + width, baseline, top: baseline - size * MM * 0.72, bottom: baseline + size * MM * 0.21,
      });
    };
    for (const [token] of stream.matchAll(TOKEN)) {
      if (!/^[A-Za-z'"]/.test(token)) { args.push(token); continue; }
      switch (token) {
        case 'q': saved.push({ ...state }); break;
        case 'Q': state = saved.pop() ?? state; break;
        case 'cm': state.ctm = times([6, 5, 4, 3, 2, 1].map(num) as Matrix, state.ctm); break;
        case 'W': state.clipped = true; break;
        case 'BT': line = cursor = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': state.font = args[args.length - 2].slice(1); state.size = num(1); break;
        case 'TL': state.leading = num(1); break;
        case 'Td': next(num(2), num(1)); break;
        case 'TD': state.leading = -num(1); next(num(2), num(1)); break;
        case 'Tm': line = cursor = [6, 5, 4, 3, 2, 1].map(num) as Matrix; break;
        case 'T': case 'T*': next(0, -state.leading); break;
        case "'": next(0, -state.leading); show(stringOf(args[args.length - 1])); break;
        case 'Tj': show(stringOf(args[args.length - 1]), bytesOf(args[args.length - 1])); break;
        case 'TJ': show(args.filter((a) => /^[(<]/.test(a)).map(stringOf).join('')); break;
        case 'Do': {
          const object = named(args[args.length - 1].slice(1));
          assert.match(object, /\/Subtype \/Image/);
          const m = state.ctm;
          assert.ok(Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && m[0] > 0 && m[3] > 0, 'a photo is upright');
          images.push({
            page, left: m[4] * MM, right: (m[4] + m[0]) * MM, top: (height - m[5] - m[3]) * MM, bottom: (height - m[5]) * MM,
            id: /photo-of:([\w-]+);/.exec(object)?.[1] ?? 'unknown', clipped: state.clipped,
            pixels: [Number(/\/Width (\d+)/.exec(object)![1]), Number(/\/Height (\d+)/.exec(object)![1])],
          });
        }
      }
      args = [];
    }
  });
  return { pages: kids.length, streams, texts, images, raw };
}

// ---------------------------------------------------------------------------
// The section, as a reader sees it
// ---------------------------------------------------------------------------

const HEADING = '5. Site Photos';
const NOT_AVAILABLE = 'Photo not available';
const isFooter = (t: Text) => t.baseline > 286.5;
const after = (a: { page: number; top: number }, b: { page: number; top: number }) => a.page > b.page || (a.page === b.page && a.top > b.top);
const words = (s: string) => s.replace(/\s+/g, ' ').trim();
/** 0 for the left half of the page, 1 for the right. */
const column = (b: Box) => ((b.left + b.right) / 2 < 105 ? 0 : 1);

interface Caption extends Box { n: number; text: string; letters: string; column: number; image?: Image; notAvailable: boolean }

function captionsOf(pdf: Pdf): Caption[] {
  const heading = pdf.texts.find((t) => t.text.startsWith(HEADING));
  assert.ok(heading, `the report has a section "${HEADING}"`);
  const section = pdf.texts.filter((t) => after(t, heading) && !isFooter(t) && !t.text.startsWith(HEADING));
  const captions: Caption[] = [];
  for (let page = heading.page; page <= pdf.pages; page++) {
    for (const col of [0, 1]) {
      let open: Caption | null = null;
      let placeholder: Text | null = null;
      const lines = section.filter((t) => t.page === page && column({ ...t, right: t.left }) === col);
      lines.sort((a, b) => (Math.abs(a.baseline - b.baseline) > 0.3 ? a.baseline - b.baseline : a.left - b.left));
      for (const line of lines) {
        if (line.text.includes(NOT_AVAILABLE)) { placeholder = line; open = null; continue; }
        const n = /^Photo (\d+)\b/.exec(line.text)?.[1];
        if (n) {
          open = { ...line, n: Number(n), letters: '', text: '', column: col, notAvailable: placeholder !== null };
          open.image = pdf.images
            .filter((i) => i.page === page && column(i) === col && i.bottom <= line.top + 0.1)
            .sort((a, b) => b.bottom - a.bottom)[0];
          // A photo that belongs to the caption above is not this one's.
          const above = captions.filter((c) => c.page === page && c.column === col).at(-1);
          if (open.image && above && open.image.top < above.top) open.image = undefined;
          placeholder = null;
          captions.push(open);
        }
        assert.ok(open, `"${line.text}" on page ${page} belongs to a caption`);
        open.text = words(`${open.text} ${line.text}`);
        open.letters += line.text.replace(/\s/g, '');
        open.left = Math.min(open.left, line.left);
        open.right = Math.max(open.right, line.right);
        open.bottom = line.bottom;
      }
    }
  }
  return captions.sort((a, b) => a.n - b.n);
}

const overlap = (a: Box, b: Box, slack = 0.1) =>
  a.page === b.page && a.left < b.right - slack && b.left < a.right - slack && a.top < b.bottom - slack && b.top < a.bottom - slack;

/** Criterion 4's layout: nothing covers anything, nothing leaves the page or meets the footer, proportions are kept. */
function assertSound(pdf: Pdf, what = '') {
  for (const [i, image] of pdf.images.entries()) {
    const where = `${what} photo of ${image.id} on page ${image.page}`;
    assert.ok(image.left >= 0 && image.right <= 210 && image.top >= 0, `${where} is on the page`);
    assert.ok(image.bottom <= 285.9, `${where} ends above the footer: ${image.bottom.toFixed(1)} mm`);
    assert.equal(image.clipped, false, `${where} is not cropped`);
    const drawn = (image.right - image.left) / (image.bottom - image.top);
    const real = image.pixels[0] / image.pixels[1];
    assert.ok(Math.abs(drawn / real - 1) < 0.02, `${where} keeps its proportions: ${drawn.toFixed(3)} for ${real.toFixed(3)}`);
    for (const other of pdf.images.slice(i + 1)) assert.ok(!overlap(image, other), `${where} covers the one of ${other.id}`);
    for (const text of pdf.texts) assert.ok(!overlap(image, text), `${where} covers "${text.text}"`);
  }
  const captions = captionsOf(pdf);
  for (const [i, c] of captions.entries()) {
    assert.ok(c.left >= 0 && c.right <= 210, `${what} caption ${c.n} is not cut off by the edge: ${c.left.toFixed(1)} to ${c.right.toFixed(1)} mm`);
    assert.ok(c.bottom <= 285.9, `${what} caption ${c.n} ends above the footer: ${c.bottom.toFixed(1)} mm`);
    for (const other of captions.slice(i + 1)) assert.ok(!overlap(c, other), `${what} captions ${c.n} and ${other.n} overlap`);
  }
  for (let page = 1; page <= pdf.pages; page++) {
    assert.equal(pdf.texts.filter((t) => t.page === page && t.text.includes(`Page ${page} of ${pdf.pages} `)).length, 1,
      `${what} page ${page} has the footer with the page count`);
  }
  return captions;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const borehole = { name: 'BH-1', project: 'P', client: 'C', status: 'active', currentDepth: 40, targetDepth: 100, rigName: 'Rig',
  bitType: 'DTH', gpsCoordinates: { lat: -1.3142, lng: 36.7845, elevation: 1680 } } as unknown as Borehole;
const pipe = { id: 'p1', boreholeId: 'bh', pipeNumber: 1, startDepth: 0, endDepth: 4.55, pipeLength: 4.55, durationSeconds: 1200,
  penetrationRate: 13.65, formation: 'Basalt', bitType: 'DTH', waterStrike: false, operator: 'Asha', remarks: '' } as unknown as PipeRecord;

const event = (n: number, over: Partial<DrillingEvent> = {}): DrillingEvent => ({
  id: `ev-${n}`, boreholeId: 'bh', type: 'Maintenance', title: `Title${n}x`, timestamp: new Date(2026, 10, 3, 9, 10 + n).toISOString(),
  isNPT: false, operator: `Oper${n}x`, depthAtEvent: n + 0.5, details: { photoUrl: `ev-${n}.jpg` } as DrillingEvent['details'], synced: true, ...over,
});
const series = (n: number) => Array.from({ length: n }, (_, i) => event(i + 1));

/**
 * The start of a JPEG file with these dimensions: all the PDF library reads.
 * Its comment names the event, so a photo in the PDF can be told apart.
 */
function photo(e: { id: string }, width = 800, height = 600): ReportPhoto {
  const note = `photo-of:${e.id};`;
  const bytes = [
    0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    0xff, 0xfe, 0, note.length + 2, ...Buffer.from(note),
    0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xd9,
  ];
  return { eventId: e.id, image: { dataUrl: `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`, width, height } };
}
const missing = (e: { id: string }): ReportPhoto => ({ eventId: e.id, image: null });

type Maker = 'generateBoreholePDF' | 'generateShiftReportPDF';
async function make(t: TestContext, events: DrillingEvent[], photos?: ReportPhoto[], maker: Maker = 'generateBoreholePDF'): Promise<Pdf> {
  const files: Blob[] = [];
  const created = t.mock.method(URL, 'createObjectURL', (b: Blob) => (files.push(b), 'blob:test'));
  // The download is tidied up ten seconds later; the test does not wait for it.
  const timer = t.mock.method(globalThis, 'setTimeout', () => 0);
  const page = globalThis as { document?: unknown };
  page.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  try {
    const reports = await import('./reports');
    if (photos) await reports[maker](borehole, [pipe], events, photos);
    else await reports[maker](borehole, [pipe], events);
  } finally {
    delete page.document;
    created.mock.restore();
    timer.mock.restore();
  }
  assert.equal(files.length, 1, 'one file');
  return readPdf(files[0]);
}

/** The rows of the Events & Downtime table: each one's cells, joined. A row runs from its title to the next one's. */
function eventRows(pdf: Pdf, events: DrillingEvent[]): string[] {
  const from = pdf.texts.find((t) => t.text.startsWith('4. Events'))!;
  const to = pdf.texts.find((t) => t.text.startsWith(HEADING));
  const table = pdf.texts.filter((t) => after(t, from) && (!to || after(to, t)) && !isFooter(t));
  const starts = events.map((e) => {
    const title = table.find((t) => t.text.includes(e.title));
    assert.ok(title, `the table has a row for ${e.title}`);
    return title;
  });
  return starts.map((start, i) => {
    const cells = new Map<number, string>();
    for (const t of table) {
      const following = starts[i + 1];
      if (t.page !== start.page || t.top < start.top - 0.5 || (following?.page === t.page && t.top >= following.top - 0.5)) continue;
      const key = Math.round(t.left);
      cells.set(key, words(`${cells.get(key) ?? ''} ${t.text}`));
    }
    return [...cells.values()].join(' | ');
  });
}

// ---------------------------------------------------------------------------
// Criteria 4 and 5: the section and its captions
// ---------------------------------------------------------------------------

test('the report ends with "5. Site Photos": every photo once, numbered in order, each over its own caption', async (t) => {
  const events = series(5);
  const pdf = await make(t, events, events.map((e) => photo(e)));
  const captions = assertSound(pdf);
  assert.equal(pdf.texts.filter((x) => x.text === HEADING).length, 1, 'one heading, exactly as worded');
  assert.equal(pdf.images.length, 5);
  assert.deepEqual(captions.map((c) => c.n), [1, 2, 3, 4, 5]);
  assert.deepEqual(captions.map((c) => c.image?.id), events.map((e) => e.id), 'the photo above each caption is that event\'s');
  const heading = pdf.texts.find((x) => x.text === HEADING)!;
  for (const image of pdf.images) assert.ok(after(image, heading), 'photos come after the heading');
  for (const title of ['1. Borehole', '2. Formations', '3. Pipe Log', '4. Events'])
    assert.ok(after(heading, pdf.texts.find((x) => x.text.startsWith(title))!), `the section is after ${title}`);
});

test('photos are two across, left then right, then the next row', async (t) => {
  const events = series(4);
  const pdf = await make(t, events, events.map((e) => photo(e)));
  const [a, b, c, d] = assertSound(pdf).map((x) => x.image!);
  assert.deepEqual([a, b, c, d].map(column), [0, 1, 0, 1]);
  assert.ok(a.page === b.page && Math.abs(a.top - b.top) < 0.1, 'photos 1 and 2 share a row');
  assert.ok(c.page === d.page && Math.abs(c.top - d.top) < 0.1, 'photos 3 and 4 share a row');
  assert.ok(after(c, a), 'photo 3 is below photo 1');
});

test('the section follows the order of the events table, not that of the photos given', async (t) => {
  const events = series(3);
  const pdf = await make(t, events, [photo(events[2]), photo(events[0]), photo(events[1])]);
  assert.deepEqual(assertSound(pdf).map((c) => c.image?.id), ['ev-1', 'ev-2', 'ev-3']);
  eventRows(pdf, events).forEach((row, i) => assert.match(row, new RegExp(`Photo ${i + 1}\\b`)));
});

test('a caption gives number, type and title, depth, date and time, operator, in that order', async (t) => {
  const at = new Date(2026, 10, 23, 14, 47);
  const e = event(1, { type: 'Bit Change', title: 'Worn button bit', timestamp: at.toISOString(), depthAtEvent: 37.4, operator: 'Asha Wanjiru' });
  const [caption] = assertSound(await make(t, [e], [photo(e)]));
  // The wording between the parts, and the date's format, are not in the criteria.
  const found = [/Photo 1\b/, /Bit Change/, /Worn button bit/, /37\.4/, /\b(?:23|Nov)\b/, /Asha Wanjiru/].map((part) => {
    const index = caption.text.search(part);
    assert.notEqual(index, -1, `${part} is in "${caption.text}"`);
    return index;
  });
  assert.deepEqual(found, [...found].sort((x, y) => x - y), `the order in "${caption.text}"`);
  assert.match(caption.text, /2026/);
  assert.match(caption.text, /\b(?:14|0?2):47\b/, 'the time, on the clock of the person exporting');
});

test('long titles and operators wrap and lose nothing', async (t) => {
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  const unbroken = 'Unbroken'.repeat(20);
  const events = [event(1, { title: long }), event(2, { title: unbroken }), event(3, { operator: long }), event(4, { operator: unbroken }), event(5)];
  const captions = assertSound(await make(t, events, events.map((e) => photo(e))));
  assert.equal(captions.length, 5);
  captions.forEach((c, i) => {
    for (const part of [events[i].title, events[i].operator])
      assert.ok(c.letters.includes(part.replace(/ /g, '')), `caption ${c.n} has all of "${part.slice(0, 30)}": "${c.text}"`);
    assert.equal(c.image?.id, events[i].id, `caption ${c.n} is on the page of its photo`);
  });
});

test('a character the report font does not have does not push a caption out of its column', async (t) => {
  const text = 'Flow \u2265 5 l/s after flushing, crew waited for the second tank to fill before the test';
  const events = [event(1, { title: text }), event(2, { title: text }), event(3, { operator: text }), event(4, { operator: text })];
  assert.equal(assertSound(await make(t, events, events.map((e) => photo(e)))).length, 4);
});

test('in a caption, characters the report font does not have are replaced, and those it has are not', async (t) => {
  const cases: [string, string][] = [
    ['Flow \u2265 5, loss \u2264 2, then \u2192 stop', 'Flow >= 5, loss <= 2, then -> stop'],
    ['Pump ok \u{1F44D} now', 'Pump ok ? now'],
    ['Crew \u1230\u120B\u121D here', 'Crew ??? here'],
    ['It\u2019s \u2018one\u2019 \u201Cbit\u201D \u2013 two \u2014 at 5 \u00B0C', 'It\u2019s \u2018one\u2019 \u201Cbit\u201D \u2013 two \u2014 at 5 \u00B0C'],
    ['Jos\u00E9 Nu\u00F1ez, G\u00FCnther, Fran\u00E7ois, \u00C5se', 'Jos\u00E9 Nu\u00F1ez, G\u00FCnther, Fran\u00E7ois, \u00C5se'],
    ['Really? 100% <ok>', 'Really? 100% <ok>'],
  ];
  const events = cases.flatMap(([given], i) => [event(2 * i + 1, { title: given }), event(2 * i + 2, { operator: given })]);
  const captions = assertSound(await make(t, events, events.map((e) => photo(e))));
  assert.equal(captions.length, events.length);
  captions.forEach((c, i) => {
    // The font's bytes, as the characters they stand for.
    const read = new TextDecoder('windows-1252').decode(Buffer.from(c.text, 'latin1'));
    const wanted = cases[Math.floor(i / 2)][1];
    assert.ok(read.includes(wanted), `the ${i % 2 ? 'operator' : 'title'} reads "${wanted}": "${read}"`);
    assert.equal(read.split('?').length, wanted.split('?').length, `no other "?": "${read}"`);
  });
});

test('a missing or blank title or operator prints no "undefined" or "null"', async (t) => {
  const values = [undefined, null, '', '   '];
  const events = values.flatMap((v, i) => [
    event(2 * i + 1, { title: v as string }), event(2 * i + 2, { operator: v as string }),
  ]);
  events.push(event(9, { title: undefined as unknown as string, operator: null as unknown as string }));
  const pdf = await make(t, events, events.map((e) => photo(e)));
  const captions = assertSound(pdf);
  assert.equal(captions.length, 9);
  for (const x of pdf.texts) assert.doesNotMatch(x.text, /\b(?:undefined|null|NaN)\b|\[object/);
  captions.forEach((c, i) => {
    assert.match(c.text, /Maintenance/);
    assert.ok(c.text.includes(events[i].depthAtEvent.toFixed(1)), c.text);
    if (events[i].title?.trim()) assert.ok(c.text.includes(events[i].title), c.text);
    if (events[i].operator?.trim()) assert.ok(c.text.includes(events[i].operator), c.text);
  });
});

test('landscape, portrait, square, tiny and extreme photos are whole and in proportion', async (t) => {
  const sizes = [[1000, 750], [750, 1000], [1000, 1000], [1000, 50], [50, 1000], [563, 1000], [40, 30], [1000, 333], [30, 40]];
  const events = series(sizes.length);
  const pdf = await make(t, events, events.map((e, i) => photo(e, sizes[i][0], sizes[i][1])));
  const captions = assertSound(pdf);
  assert.deepEqual(captions.map((c) => c.image?.id), events.map((e) => e.id));
  assert.deepEqual(captions.map((c) => c.image?.pixels), sizes);
});

test('many photos run on to new pages, each with its caption and the footer', async (t) => {
  const events = series(31).map((e, i) => (i % 5 === 0 ? { ...e, title: `${e.title} ${'long text '.repeat(25)}` } : e));
  const photos = events.map((e, i) => (i % 7 === 3 ? missing(e) : i % 3 === 0 ? photo(e, 600, 1000) : photo(e, 1000, 600)));
  const pdf = await make(t, events, photos);
  const captions = assertSound(pdf);
  assert.deepEqual(captions.map((c) => c.n), events.map((_, i) => i + 1));
  assert.deepEqual(captions.map((c) => c.image?.id), photos.map((p) => (p.image ? p.eventId : undefined)));
  assert.deepEqual(captions.map((c) => c.notAvailable), photos.map((p) => !p.image));
  assert.ok(new Set(captions.map((c) => c.page)).size >= 3, 'the section takes several pages');
  captions.slice(1).forEach((c, i) => assert.ok(c.page >= captions[i].page, 'numbers go up from page to page'));
});

test('the section is sound wherever the events table ends on the page', async (t) => {
  for (let n = 1; n <= 45; n += 2) {
    const events = series(n);
    const chosen = events.slice(-3);
    const pdf = await make(t, events, [photo(chosen[0], 600, 1000), missing(chosen[1] ?? chosen[0]), photo(chosen[2] ?? chosen[0])].slice(0, chosen.length));
    const captions = assertSound(pdf, `${n} events:`);
    assert.equal(captions.length, chosen.length, `${n} events`);
    const lastRow = pdf.texts.filter((x) => x.text.includes(`Oper${n}x`))[0];
    assert.ok(after(pdf.texts.find((x) => x.text === HEADING)!, lastRow), `${n} events: the section starts below the table`);
  }
});

// ---------------------------------------------------------------------------
// Criteria 6 and 7: the numbers in the table; photos that cannot be had
// ---------------------------------------------------------------------------

test('the events table has "Photo n" on the rows of the photos in the section, and only there', async (t) => {
  const events = series(6);
  const pdf = await make(t, events, [photo(events[1]), missing(events[3]), photo(events[4])]);
  const captions = assertSound(pdf);
  const rows = eventRows(pdf, events);
  assert.deepEqual(rows.map((row) => /Photo (\d+)/.exec(row)?.[1]), [undefined, '1', undefined, '2', '3', undefined], rows.join('\n'));
  assert.deepEqual(captions.map((c) => /Title\d+x/.exec(c.text)?.[0]), ['Title2x', 'Title4x', 'Title5x'], 'the numbers match the captions');
});

test('"Photo n" is in the Title cell, right under the title, also when the title wraps', async (t) => {
  const events = [event(1), event(2, { title: `Title2x ${'and more words '.repeat(12)}` }), event(3)];
  const pdf = await make(t, events, [photo(events[0]), photo(events[1])]);
  const heading = pdf.texts.find((x) => x.text === HEADING)!;
  const cell = (from: string) => {
    const title = pdf.texts.find((x) => x.text.startsWith(from))!;
    const next = pdf.texts.find((x) => x.text.startsWith(`Title${Number(from[5]) + 1}x`)) ?? heading;
    return pdf.texts.filter((x) => x.page === title.page && Math.abs(x.left - title.left) < 0.1 && x.top >= title.top - 0.1 && after(next, x)).map((x) => x.text.trim());
  };
  assert.deepEqual(cell('Title1x'), ['Title1x', 'Photo 1']);
  assert.ok(cell('Title2x').length > 2, 'the title wraps');
  assert.equal(cell('Title2x').at(-1), 'Photo 2');
  assert.equal(words(cell('Title2x').slice(0, -1).join(' ')), words(events[1].title));
  assert.deepEqual(cell('Title3x'), ['Title3x']);
});

test('"Photo n" is on the same page as the title of its row, wherever the table breaks', async (t) => {
  const parted: string[] = [];
  for (let n = 10; n <= 60; n += 1) {
    const events = series(n);
    const pdf = await make(t, events, events.map(missing));
    const heading = pdf.texts.find((x) => x.text === HEADING)!;
    events.forEach((e, i) => {
      const title = pdf.texts.find((x) => x.text === e.title)!;
      const number = pdf.texts.find((x) => x.text === `Photo ${i + 1}` && after(heading, x))!;
      if (title.page !== number.page) parted.push(`${n} events: "${e.title}" on page ${title.page}, "${number.text}" on page ${number.page}`);
    });
  }
  assert.deepEqual(parted, []);
});

test('a photo whose event is not in the list is ignored and takes no number', async (t) => {
  const events = series(3);
  const pdf = await make(t, events, [photo({ id: 'elsewhere' }), missing({ id: 'gone' }), photo(events[2]), photo(events[1])]);
  assert.deepEqual(assertSound(pdf).map((c) => [c.n, c.image?.id]), [[1, 'ev-2'], [2, 'ev-3']]);
  assert.equal(pdf.images.length, 2);
  const none = await make(t, events, [photo({ id: 'elsewhere' })]);
  assert.doesNotMatch(none.texts.map((x) => x.text).join('\n'), /photo/i, 'with no other photo there is no section');
});

test('a photo that cannot be had keeps its number and caption, with "Photo not available" in its place', async (t) => {
  const events = series(3);
  const pdf = await make(t, events, [photo(events[0]), missing(events[1]), photo(events[2])]);
  const captions = assertSound(pdf);
  assert.equal(pdf.images.length, 2);
  assert.deepEqual(captions.map((c) => [c.n, c.notAvailable, c.image?.id]), [[1, false, 'ev-1'], [2, true, undefined], [3, false, 'ev-3']]);
  assert.match(captions[1].text, /Title2x.*Oper2x/);
});

test('a report whose photos all cannot be had still has the section', async (t) => {
  const events = series(3);
  const pdf = await make(t, events, events.map(missing));
  assert.equal(pdf.images.length, 0);
  assert.deepEqual(assertSound(pdf).map((c) => [c.n, c.notAvailable]), [[1, true], [2, true], [3, true]]);
});

// ---------------------------------------------------------------------------
// Criteria 3 and 11: without photos nothing changes
// ---------------------------------------------------------------------------

test('without photos, or with an empty list, the report is the one from before R-1', async (t) => {
  // Fixed words for dates, so the pages do not depend on the machine.
  for (const method of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const)
    t.mock.method(Date.prototype, method, () => 'THEN');
  const events = [event(1, { isNPT: true, durationMinutes: 25 }), event(2), event(3, { type: 'Water Strike' })];
  const seen: string[] = [];
  for (const maker of ['generateBoreholePDF', 'generateShiftReportPDF'] as const) {
    for (const photos of [undefined, []]) {
      const pdf = await make(t, events, photos, maker);
      assert.equal(pdf.images.length, 0);
      assert.doesNotMatch(pdf.texts.map((x) => x.text).join('\n'), /photo/i);
      assert.doesNotMatch(pdf.raw, /\/Subtype \/Image/);
      const head = pdf.texts.filter((x) => Math.abs(x.baseline - pdf.texts.find((y) => y.text === 'Event Type')!.baseline) < 0.1);
      assert.deepEqual(head.map((x) => x.text), ['Time', 'Event Type', 'Depth', 'Duration', 'Downtime', 'Title', 'Operator']);
      seen.push(createHash('sha256').update(pdf.streams.join('\n')).digest('hex'));
    }
  }
  // Of the pages drawn by the code before R-1 (commit c37151a) for this input.
  assert.deepEqual(seen, Array(4).fill('d0b43638a25dea8e85e9ca8ddccc3cee21169fe9adf701f42ed01f6772673a48'));
});

test('without photos a table of several pages breaks where it did before R-1', async (t) => {
  for (const method of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const)
    t.mock.method(Date.prototype, method, () => 'THEN');
  // Titles of several lines, so that rows are parted by the page breaks.
  const events = series(60).map((e, i) => ({ ...e, title: `${e.title} ${'and more words '.repeat(i % 9)}` }));
  const pdf = await make(t, events);
  assert.ok(pdf.pages >= 4, `${pdf.pages} pages`);
  // Of the pages drawn by the code before R-1 (commit c37151a) for this input.
  assert.equal(createHash('sha256').update(pdf.streams.join('\n')).digest('hex'), '219726df02feb6b27d6fe7cf37295061489450b891e1d2d9fe2e0e502323336e');
});

test('the shift report takes photos too', async (t) => {
  const events = series(2);
  const pdf = await make(t, events, events.map((e) => photo(e)), 'generateShiftReportPDF');
  assert.deepEqual(assertSound(pdf).map((c) => c.image?.id), ['ev-1', 'ev-2']);
});
