import assert from 'node:assert/strict';
import test from 'node:test';
import * as localDate from './localDate';
import { localDateKey } from './localDate';

// RF-189: "Today's progress" uses the device's calendar day, not the UTC day.
test('localDateKey gives the local calendar day where it differs from the UTC day', (t) => {
  const tz = process.env.TZ;
  t.after(() => { process.env.TZ = tz; });

  process.env.TZ = 'Pacific/Auckland'; // UTC+13: local is the next day
  assert.equal(localDateKey('2026-01-04T20:00:00.000Z'), '2026-01-05');

  process.env.TZ = 'America/Los_Angeles'; // UTC-8: local is the day before
  assert.equal(localDateKey(new Date(Date.parse('2026-03-05T03:00:00.000Z'))), '2026-03-04');
  assert.equal(localDateKey(Date.parse('2026-03-05T03:00:00.000Z')), '2026-03-04');
});

// F-1 criterion 3 (RF-203, tester BUG-3): the Downtime tab shows event times
// in the device's time zone. Reached through the namespace so that the test
// above does not depend on this export.
const localDateTime = (iso: string): string =>
  (localDate as unknown as { localDateTime: (iso: string) => string }).localDateTime(iso);

function underZone(t: { after: (fn: () => void) => void }, zone: string) {
  const tz = process.env.TZ;
  t.after(() => {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  });
  process.env.TZ = zone;
}

test('localDateTime is YYYY-MM-DD HH:mm', (t) => {
  underZone(t, 'UTC');
  assert.match(localDateTime('2026-12-12T16:40:21.500Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(localDateTime('2026-12-12T16:40:21.500Z'), '2026-12-12 16:40');
});

test('localDateTime pads single digits and uses a 24 hour clock', (t) => {
  underZone(t, 'UTC');
  assert.equal(localDateTime('2026-03-05T04:07:00.000Z'), '2026-03-05 04:07');
  assert.equal(localDateTime('2026-03-05T00:00:00.000Z'), '2026-03-05 00:00');
  assert.equal(localDateTime('2026-03-05T12:00:00.000Z'), '2026-03-05 12:00');
  assert.equal(localDateTime('2026-03-05T23:59:59.999Z'), '2026-03-05 23:59');
});

test('localDateTime is the local time, not the UTC time', (t) => {
  underZone(t, 'America/Los_Angeles'); // UTC-8 in December
  assert.equal(localDateTime('2026-12-12T16:40:21.500Z'), '2026-12-12 08:40');

  process.env.TZ = 'Pacific/Auckland'; // UTC+13 in January: the next local day
  assert.equal(localDateTime('2026-01-04T20:15:00.000Z'), '2026-01-05 09:15');

  process.env.TZ = 'Asia/Kolkata'; // UTC+5:30: the minutes move too
  assert.equal(localDateTime('2026-12-12T16:40:00.000Z'), '2026-12-12 22:10');
});

test('localDateTime: just after midnight UTC is the previous local day west of Greenwich', (t) => {
  underZone(t, 'America/Los_Angeles'); // UTC-8
  assert.equal(localDateTime('2026-03-05T00:05:00.000Z'), '2026-03-04 16:05');
  // The year and month roll back as well.
  assert.equal(localDateTime('2027-01-01T00:30:00.000Z'), '2026-12-31 16:30');
});

test('localDateTime agrees with the local Date getters in whatever zone the device is in', () => {
  const iso = '2026-07-19T21:03:44.000Z';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  const expected = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  assert.equal(localDateTime(iso), expected);
});

test('localDateTime and localDateKey agree on the day', (t) => {
  underZone(t, 'America/Los_Angeles');
  const iso = '2026-03-05T03:00:00.000Z';
  assert.equal(localDateTime(iso).slice(0, 10), localDateKey(iso));
});
