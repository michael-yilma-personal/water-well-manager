// T-1 criterion 6 (first half): who may log field data, as the database decides today.
// supabase/migrations/20261116010000_drill_tenancy.sql: inserts on the field tables need
// has_org_role(org_id, 'Driller', 'Data Logger', 'Supervisor'); Administrators author nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canLogFieldData } from './types.ts';

test('Drillers, Data Loggers and Supervisors may log field data; an Administrator, no role or an unknown role may not', () => {
  for (const role of ['Driller', 'Data Logger', 'Supervisor']) assert.equal(canLogFieldData(role), true, role);
  for (const role of ['Administrator', 'administrator', 'driller', ' Driller', 'Owner', '', null, undefined]) {
    assert.equal(canLogFieldData(role), false, String(role));
  }
});
