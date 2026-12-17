/**
 * The activity history in words. The actions here are the platform's own; the
 * words for an application's actions come from its configuration.
 */

const ACTIONS: Record<string, string> = {
  'org.create': 'Company created',
  'org.delete': 'Company deleted',
  'org.restore': 'Company restored',
  'subscription.start_trial': 'Trial started',
  'subscription.activate': 'Subscription activated',
  'subscription.reactivate': 'Subscription reactivated',
  'subscription.extend': 'End date changed',
  'subscription.change_plan': 'Plan changed',
  'subscription.override': 'Custom user limit changed',
  'subscription.suspend': 'Subscription suspended',
  'subscription.cancel': 'Subscription canceled',
  'member.add': 'Member added',
  'member.role': 'Role changed',
  'member.badge': 'Badge number changed',
  'member.status': 'Member status changed',
  // The row's details say which of the two it was.
  'member.remove': 'Member removed or deactivated',
  'membership.accept': 'Invitation accepted',
  'membership.decline': 'Invitation declined',
};

/** `labels` are the application's own actions; an action nobody has words for is shown as it is. */
export function describeAction(action: string, labels: Record<string, string> = {}): string {
  return new Map(Object.entries({ ...ACTIONS, ...labels })).get(action) ?? action;
}

const NAMES = new Map([
  ['plan_id', 'Plan'],
  ['starts_at', 'Start date'],
  ['ends_at', 'End date'],
  ['grace_days', 'Extra days after the end date'],
  ['max_users_override', 'Custom user limit'],
  ['features_override', 'Custom features'],
  ['badge', 'Badge number'],
  ['outcome', 'Result'],
]);

/** "borehole_id" as "Borehole id". */
const words = (key: string) => {
  const text = key.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const nameOf = (key: string) => NAMES.get(key) ?? words(key);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function valueOf(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) return value.map((v) => valueOf('', v)).join(', ') || 'none';
  if (isObject(value)) {
    return Object.entries(value).map(([k, v]) => `${nameOf(k)}: ${valueOf(k, v)}`).join(', ') || 'none';
  }
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) {
    // The dates of a subscription are whole days in UTC, as everywhere in the console.
    return key === 'starts_at' || key === 'ends_at' ? value.slice(0, 10) : new Date(value).toLocaleString();
  }
  return String(value);
}

/** One "name: value" per line. Of a before and an after, only what differs: "name: old → new". */
export function describeDetails(details: unknown): string {
  if (details === null || details === undefined) return '';
  if (!isObject(details)) return valueOf('', details);
  const { before, after } = details;
  if (isObject(before) && isObject(after)) {
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
    return changed.map((k) => `${nameOf(k)}: ${valueOf(k, before[k])} → ${valueOf(k, after[k])}`).join('\n')
      || 'No change recorded';
  }
  return Object.entries(details).map(([k, v]) => `${nameOf(k)}: ${valueOf(k, v)}`).join('\n');
}

/** A target that is not a person: "pipe_record:<id>" as "Pipe record <id>". */
export const describeTarget = (target: string): string =>
  target.replace(/^([a-z_]+):/, (_, kind: string) => `${words(kind)} `);
