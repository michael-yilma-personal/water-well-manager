// W-1: the words a person reads, in all three apps. Derived from the W-1 criteria in
// docs/saas/IMPLEMENTATION_STATUS.md ("Plain wording in all three apps"), not from the screens.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const root = new URL('..', import.meta.url);

type App = 'field' | 'office' | 'console' | 'shared';
const appOf = (file: string): App =>
  /^src\/admin\//.test(file) ? 'office'
  : /^src\/platform/.test(file) ? 'console'
  : /^src\/(saas|ui)\//.test(file) ? 'shared'
  : 'field';

/** A word that may not be read any more, what replaces it, and the one app or file it is limited to. */
const RULES: { old: RegExp; use: string; only?: App | string }[] = [
  // Criterion 2, one row per row of its table.
  { old: /\borgani[sz]ations?\b/i, use: 'company' },
  { old: /\bwells?\b|\bsite\b(?! (photo|sample))|\b(this|current) project\b|\bdelete project\b/i, use: 'borehole' },
  { old: /\bstrata\b|\blithology\b|\bhorizons?\b/i, use: 'formation' },
  { old: /\bROP\b|\bpenetration\b|\b(avg|average) speed\b/i, use: 'drilling rate' },
  { old: /\bNPT\b/, use: 'downtime' },
  { old: /\bproductive\b|\bprod\. time\b/i, use: 'drilling time' },
  { old: /\bsync(ed|ing|hroni[sz]ed)?\b|\bpending\b|\bnot sent\b|\bgiven up on\b/i, use: 'uploaded, waiting to upload, not uploaded' },
  { old: /\bunlinks?\b|\blink(ed|ing)\b|\blink (this|the|your) (device|phone)\b/i, use: 'sign in, sign out' },
  { old: /\bthe dashboard\b/i, use: 'the office dashboard', only: 'field' },
  { old: /\bdisabl(e|ed|es|ing)\b(?!:)|\bmembership\b.*\brestore\b/i, use: 'deactivate, reactivate' },
  { old: /^(restore|delete)$/i, use: 'reactivate, remove (a person)', only: 'src/admin/CrewView.tsx' },
  { old: /\bclick\b/i, use: 'tap', only: 'field' },
  { old: /\btap\b/i, use: 'click', only: 'office' },
  { old: /\btap\b/i, use: 'click', only: 'console' },
  // Criterion 3.
  { old: /\bidentical to Driller\b/i, use: 'what a Supervisor can do' },
  { old: /^Administrator sign-in/i, use: 'Office sign-in', only: 'office' },
  { old: /\bsupabase\b|\bbackend\b|\bthis build\b/i, use: 'This copy of the app is not connected to a server' },
  // The words criteria 4, 5 and 8 name.
  { old: /\bindustrial\b|\bhaptic\b|\bRIG-CONFIG\b|\btelemetry\b/i, use: 'plain words (criterion 4)' },
  { old: /\baudit history\b|^actor$|\bgrace days\b|\buser limit override\b|\boverride the user limit\b/i, use: 'plain words (criterion 5)' },
  { old: /\bsuper (administrator|…)/i, use: 'Records Manager' },
];

/** Text in the source that is not wording: the declaration holding it, and why. */
const NOT_WORDING: Record<string, string> = {
  generateExcelReport: 'the Excel export keeps its headings (criterion 1)',
  DEMO_BOREHOLES: 'sample records, stored as they are (criterion 1)',
  DEMO_SHIFT_LOGS: 'sample records, stored as they are (criterion 1)',
};

/** Every piece of text in a file that can reach the screen: JSX text, and any string that is not an identifier. */
function textsOf(file: string): { line: number; text: string }[] {
  const source = ts.createSourceFile(file, readFileSync(new URL(file, root), 'utf8'), ts.ScriptTarget.Latest, true);
  const out: { line: number; text: string }[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isJsxAttribute(n) && n.name.getText() === 'className') return;
    if (ts.isCallExpression(n) && /^console\.|\.select$/.test(n.expression.getText())) return;
    if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) && n.name && n.name.getText() in NOT_WORDING) return;
    const text = ts.isJsxText(n) ? n.text
      : ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? (/[A-Z\s]/.test(n.text) ? n.text : '')
      : ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join('…')
      : '';
    if (/[a-z]{2}/i.test(text)) {
      out.push({ line: source.getLineAndCharacterOfPosition(n.getStart()).line + 1, text: text.replace(/\s+/g, ' ').trim() });
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  return out;
}

const files = readdirSync(new URL('src', root), { recursive: true }).map((f) => `src/${String(f).replaceAll('\\', '/')}`)
  .filter((f) => /\.tsx?$/.test(f) && !/\.(test|d)\.ts$/.test(f)).sort();

test('no screen of the three apps uses a word that W-1 replaced', () => {
  const hits = files.flatMap((file) => textsOf(file).flatMap(({ line, text }) =>
    RULES.filter((r) => (!r.only || r.only === file || r.only === appOf(file)) && r.old.test(text))
      .map((r) => `${file}:${line}  "${text}"  -> ${r.use}`)));
  assert.equal(hits.length, 0, `${hits.length} text(s) to reword:\n${hits.join('\n')}`);
});

test('the Crew screen says what a Supervisor can do: read every crew\'s records, correct pipes, log field data', () => {
  const facts = [/every crew/i, /correct.*pipe|pipe.*correct/i, /\blogs? /i];
  assert.ok(textsOf('src/admin/CrewView.tsx').some(({ text }) => facts.every((f) => f.test(text)) && !/cannot log/i.test(text)));
});
