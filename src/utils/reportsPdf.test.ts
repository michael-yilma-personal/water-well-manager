import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import type { Borehole } from '../types';

// RF-304: the PDF export with a borehole position that is not two numbers.
// Under node the PDF library's default export is its whole module, so the
// constructor is handed over under that name, as a bundler does for a browser.
const library = import.meta.resolve('jspdf');
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'jspdf'
      ? { url: `data:text/javascript,import * as m from '${library}'; export default m.jsPDF;`, format: 'module', shortCircuit: true }
      : next(specifier, context),
});

test('RF-304: the PDF export finishes when the position is not two numbers', async (t) => {
  const files: Blob[] = [];
  t.mock.method(URL, 'createObjectURL', (b: Blob) => (files.push(b), 'blob:test'));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = globalThis as { document?: unknown };
  page.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  t.after(() => delete page.document);
  const { generateBoreholePDF } = await import('./reports');

  const formula = { t: 'n', v: 1, f: '1+1' };
  const positions = [{ lat: 'x', lng: null, elevation: 'NaN' }, { lat: formula, lng: formula, elevation: formula },
    { lat: 1.5 }, null, 'x', { lat: -1.3142, lng: 36.7845, elevation: 1680 }];
  for (const gpsCoordinates of positions) {
    const borehole = { name: 'BH-1', status: 'active', currentDepth: 0, targetDepth: 100, rigName: 'Rig', bitType: 'DTH',
      gpsCoordinates } as unknown as Borehole;
    await generateBoreholePDF(borehole, [], []);
  }
  assert.equal(files.length, positions.length, 'one file per position');
  for (const file of files) {
    assert.equal(new TextDecoder('latin1').decode(await file.arrayBuffer()).slice(0, 5), '%PDF-');
  }
});
