import assert from 'node:assert/strict';
import test from 'node:test';
import { typedNumber, typedWholeNumber } from './numberInput';

// F-1 fix round, RF-218 (one helper for a number typed into a form) and
// RF-213 (an event's duration is a whole number of minutes: the server column
// is an integer, a decimal is rejected for good and the event never uploads).
//
// The rule, from the brief: empty or whitespace is undefined; a finite number
// is that number; anything else is undefined; typedWholeNumber is undefined
// for a number with a fraction as well.

const NOTHING = ['', ' ', '  ', '\t', '\n', ' \t \n '];
const NOT_A_NUMBER = [
  'abc',
  '12abc',
  'abc12',
  '1 2',
  '7,5', // a comma decimal is not a number here: it must not be read as 7 or 75
  '1,000',
  '7.5.1',
  '--3',
  '3-',
  '.',
  '-',
  '+',
  'e3',
  'NaN',
  'Infinity',
  '-Infinity',
  '+Infinity',
  '1e999', // overflows to Infinity
  'null',
  'undefined',
  'true',
  '١٢', // Arabic-Indic digits
];

test('typedNumber: nothing typed is undefined, never 0', () => {
  for (const text of NOTHING) {
    assert.equal(typedNumber(text), undefined, JSON.stringify(text));
  }
});

test('typedNumber: a finite number is that number', () => {
  const cases: [string, number][] = [
    ['0', 0],
    ['7', 7],
    ['7.0', 7],
    ['7.5', 7.5],
    ['-3', -3],
    ['-3.25', -3.25],
    ['1e3', 1000],
    ['.5', 0.5],
    ['5.', 5],
    ['007', 7],
    ['+4', 4],
    ['0.1', 0.1],
    ['36.8219', 36.8219],
    ['-1.2921', -1.2921],
  ];
  for (const [text, expected] of cases) {
    assert.equal(typedNumber(text), expected, JSON.stringify(text));
  }
});

test('typedNumber: "-0" is zero, not undefined', () => {
  const n = typedNumber('-0');
  assert.equal(typeof n, 'number');
  assert.ok(n === 0, String(n)); // 0 and -0 are both zero; either is "that number"
  assert.equal(JSON.stringify({ n }), '{"n":0}'); // and it is stored as 0
});

test('typedNumber: spaces around a number are ignored', () => {
  assert.equal(typedNumber(' 7'), 7);
  assert.equal(typedNumber('7 '), 7);
  assert.equal(typedNumber('  7.5  '), 7.5);
  assert.equal(typedNumber('\t-3\n'), -3);
});

test('typedNumber: anything that is not a finite number is undefined', () => {
  for (const text of NOT_A_NUMBER) {
    assert.equal(typedNumber(text), undefined, JSON.stringify(text));
  }
});

test('typedNumber: never returns NaN or an infinity', () => {
  for (const text of [...NOTHING, ...NOT_A_NUMBER, '0', '-0', '7', '7.5', '1e3', '1e308', '-1e308']) {
    const n = typedNumber(text);
    assert.ok(n === undefined || Number.isFinite(n), `${JSON.stringify(text)} gave ${n}`);
  }
});

test('typedNumber: a value that is not text is undefined, not a throw', () => {
  for (const value of [undefined, null, 7, 7.5, Number.NaN, {}, [], true]) {
    assert.equal(typedNumber(value as unknown as string), undefined, String(value));
  }
});

test('typedWholeNumber: a whole number is that number', () => {
  const cases: [string, number][] = [
    ['0', 0],
    ['7', 7],
    ['30', 30],
    ['-3', -3], // the sign is the caller's rule (RF-216), not this helper's
    ['1e3', 1000],
    ['007', 7],
    [' 7 ', 7],
  ];
  for (const [text, expected] of cases) {
    assert.equal(typedWholeNumber(text), expected, JSON.stringify(text));
  }
});

test('typedWholeNumber: "7.0" is the whole number 7 (RF-213: it fits an integer column)', () => {
  assert.equal(typedWholeNumber('7.0'), 7);
  assert.equal(typedWholeNumber('7.'), 7);
  assert.equal(typedWholeNumber('7.000'), 7);
  assert.equal(String(typedWholeNumber('7.0')), '7'); // what is sent has no decimal point
});

test('typedWholeNumber: "-0" is zero', () => {
  assert.ok(typedWholeNumber('-0') === 0);
});

test('typedWholeNumber: a number with a fraction is undefined (RF-213)', () => {
  for (const text of ['7.5', '12.5', '0.5', '.5', '-3.5', '0.0001', '1e-3', '7.000001', ' 7.5 ']) {
    assert.equal(typedWholeNumber(text), undefined, JSON.stringify(text));
  }
});

test('typedWholeNumber: nothing typed, or not a number, is undefined', () => {
  for (const text of [...NOTHING, ...NOT_A_NUMBER]) {
    assert.equal(typedWholeNumber(text), undefined, JSON.stringify(text));
  }
});

test('typedWholeNumber: whatever it returns is an integer', () => {
  for (const text of [...NOTHING, ...NOT_A_NUMBER, '0', '-0', '7', '7.0', '7.5', '-3', '1e3', '1e-3', '2.5e1', '25e-1']) {
    const n = typedWholeNumber(text);
    assert.ok(n === undefined || Number.isInteger(n), `${JSON.stringify(text)} gave ${n}`);
  }
});

test('typedWholeNumber agrees with typedNumber on every whole number', () => {
  for (const text of ['0', '7', '7.0', '-3', '1e3', ' 12 ']) {
    assert.equal(typedWholeNumber(text), typedNumber(text), JSON.stringify(text));
  }
});
