// B-1 criteria 1 and 2: the BoreRecord name, the unchanged appId, and the logo files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const title = (p: string) => read(p).match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
const androidString = (name: string) =>
  read('android/app/src/main/res/values/strings.xml').match(new RegExp(`<string name="${name}">([^<]*)</string>`))?.[1];

test('page titles name BoreRecord Field, its Office dashboard and BoreRecord Console', () => {
  assert.match(title('index.html'), /BoreRecord Field/);
  assert.match(title('admin.html'), /BoreRecord Field/);
  assert.match(title('platform.html'), /BoreRecord Console/);
});

test('the phone app is named BoreRecord Field and keeps appId com.jaguarsllc.drillpro', () => {
  const cap = read('capacitor.config.ts');
  assert.match(cap, /appName:\s*['"]BoreRecord Field['"]/);
  assert.match(cap, /appId:\s*['"]com\.jaguarsllc\.drillpro['"]/);
  assert.equal(androidString('app_name'), 'BoreRecord Field');
  assert.equal(androidString('title_activity_main'), 'BoreRecord Field');
  assert.equal(androidString('package_name'), 'com.jaguarsllc.drillpro');
  assert.equal(androidString('custom_url_scheme'), 'com.jaguarsllc.drillpro');
});

test('no old product name remains in the screens or page files', () => {
  const files = ['index.html', 'admin.html', 'platform.html',
    ...readdirSync(new URL('src', root), { recursive: true }).map(String)
      .filter((f) => f.endsWith('.tsx')).map((f) => `src/${f}`)];
  const hits = files.filter((f) => /periplus|drill-pro|water well manager/i.test(read(f)));
  assert.deepEqual(hits, []);
});

test('the BoreRecord logo and mark exist as SVG files', () => {
  for (const p of ['src/assets/borerecord-logo.svg', 'src/assets/borerecord-mark.svg']) {
    assert.ok(existsSync(new URL(p, root)), p);
    assert.match(read(p), /<svg[\s>]/, p);
  }
});
