import assert from 'node:assert/strict';
import test from 'node:test';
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
