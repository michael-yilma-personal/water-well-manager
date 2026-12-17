import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuditEntry, DeletedOrganization, Organization, Plan, PlatformApi, PlatformMember } from './api';
import { ChangePassword, ForgotPassword } from '../saas/PasswordForms';
import { askConfirm } from '../saas/confirm';
import { describeAction, describeDetails, describeTarget } from './describe';

/**
 * The platform administrator's console: organizations, their first
 * administrator, subscriptions and the audit history. One page, no router.
 * The server decides everything; an account that is not a platform
 * administrator is shown no data.
 */

type User = { id: string; email?: string };
type Person = { email: string; name: string; password: string };
/** The application's own words; nothing here knows what it is. */
export type AppWords = {
  /** The right on top of the administrator role: its name, and what its holder can do ("the person can …"). */
  adminRight: { name: string; allows: string };
  /** What the history calls the application's own actions, by action. */
  actions: Record<string, string>;
};
type Run = (work: () => Promise<unknown>, done: string) => Promise<void>;

const field = 'p-2 rounded-lg border border-line bg-surface text-sm font-bold focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30';
const label = 'flex flex-col gap-1 text-[11px] uppercase tracking-wider font-bold text-muted';
const primary = 'px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider text-xs disabled:opacity-50';
const plain = 'px-3 py-2 rounded-lg border border-line bg-surface text-fg hover:border-brand-400 font-bold uppercase tracking-wider text-xs';
const danger = 'px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold uppercase tracking-wider text-xs disabled:opacity-50';
const onBar = 'px-3 py-2 rounded-lg border border-white/15 bg-white/10 text-white hover:bg-white/20 font-bold uppercase tracking-wider text-xs';
const card = 'rounded-xl border border-line bg-surface shadow-sm p-4 flex flex-wrap items-end gap-3';
const heading = 'text-sm font-bold uppercase tracking-wider text-muted';
const errorBox = 'p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm font-bold';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
// End dates are whole days: entered as a date, sent as the end of that day (UTC), shown as the date.
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '—');
const endOfDay = (date: string) => `${date}T23:59:59Z`;
// What org_access() allows now: an active subscription past its end date is no longer full.
const ACCESS: Record<string, string> = { full: 'Full', read_only: 'View only', none: 'No access' };
const access = (a: string) => ACCESS[a] ?? a;

const ACTIONS = [
  ['start_trial', 'Start trial'], ['activate', 'Activate'], ['extend', 'Extend'], ['change_plan', 'Change plan'],
  ['override', 'Set a custom user limit'], ['suspend', 'Suspend'], ['reactivate', 'Reactivate'], ['cancel', 'Cancel subscription'],
];
const MAX_REASON = 500;
const NO_PERSON: Person = { email: '', name: '', password: '' };

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][] | null; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-sm">
      <table className="w-full text-sm">
        <thead className="bg-sunken text-muted text-[11px] uppercase tracking-wider">
          <tr>{head.map((h) => <th key={h} className="text-left p-3 font-bold whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows?.map((cells, i) => (
            <tr key={i}>{cells.map((c, j) => <td key={j} className="p-3 align-top">{c}</td>)}</tr>
          ))}
          {!rows?.length && (
            <tr><td colSpan={head.length} className="p-6 text-center text-muted">
              {/* On a phone the table is wider than the screen: the text stays in view. */}
              <div className="sticky left-6 max-w-[calc(100vw-6rem)] md:static md:max-w-none">{rows ? empty : 'Loading…'}</div>
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** `role` is the application's name for the administrator role. */
function PersonFields({ role, value, onChange }: { role: string; value: Person; onChange: (p: Person) => void }) {
  const set = (key: keyof Person) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: e.target.value });
  return (
    <>
      <label className={label}>{`${role}'s email`}
        <input type="email" required autoComplete="off" value={value.email} onChange={set('email')} className={field} />
      </label>
      <label className={label}>Name
        <input required value={value.name} onChange={set('name')} className={field} />
      </label>
      <label className={label}>Temporary password
        <input type="password" required minLength={8} autoComplete="new-password" placeholder="at least 8 characters"
               value={value.password} onChange={set('password')} className={field} />
      </label>
    </>
  );
}

function Audit({ api, app, orgId, names }: { api: PlatformApi; app: AppWords; orgId?: string; names: Record<string, string> }) {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    api.listAudit(orgId).then((r) => { if (!stale) setRows(r); }, (e) => { if (!stale) setError(message(e)); });
    return () => { stale = true; };
  }, [api, orgId]);
  const name = (id: string | null) => (id ? names[id] ?? id : '—');
  // Ids of people this page can name are shown as their email.
  const named = (text: string) => text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, name);
  return (
    <section className="flex flex-col gap-2">
      <h2 className={heading}>Activity history</h2>
      {error ? <div className={errorBox}>{error}</div> : (
        <Table
          head={['Time', 'Done by', ...(orgId ? [] : ['Company']), 'Action', 'Details']}
          empty="Nothing recorded yet."
          rows={rows && rows.map((a) => [
            <span className="whitespace-nowrap text-xs">{new Date(a.at).toLocaleString()}</span>,
            <span className="text-xs">{a.actorEmail ?? name(a.actorId)}</span>,
            ...(orgId ? [] : [<span className="text-xs">{a.orgName ?? name(a.orgId)}</span>]),
            <span className="whitespace-nowrap font-bold">{describeAction(a.action, app.actions)}</span>,
            <div className="text-xs min-w-48 whitespace-pre-line wrap-anywhere text-fg">
              {a.target && <div>{a.targetEmail ?? named(describeTarget(a.target))}</div>}
              {named(describeDetails(a.details))}
            </div>,
          ])}
        />
      )}
    </section>
  );
}

function CreateForm({ api, plans, onCreated }: {
  api: PlatformApi;
  plans: Plan[];
  onCreated: (orgId: string, notice: string | null, error: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [plan, setPlan] = useState('');
  const [status, setStatus] = useState('trial');
  const [ends, setEnds] = useState('');
  const [person, setPerson] = useState(NO_PERSON);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const email = person.email.trim();
    try {
      const id = await api.createOrganization({
        name: name.trim(), plan: plan || plans[0]?.id, status, endsAt: ends ? endOfDay(ends) : null,
      });
      // The organization now exists: a failure from here on must not read as "nothing happened".
      try {
        const { outcome } = await api.addFirstAdmin(id, { ...person, email, name: person.name.trim() });
        onCreated(id, outcome === 'created'
          ? `${name.trim()} was created. ${email} is its administrator and signs in with the temporary password.`
          : `${name.trim()} was created. ${email} already has an account and was invited as its administrator; the password entered was not used.`, null);
      } catch (err) {
        onCreated(id, null, `${name.trim()} was created, but its administrator was not added: ${message(err)} — add the administrator below.`);
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={card}>
      <h2 className={`${heading} w-full`}>New company</h2>
      <label className={label}>Company name
        <input required value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </label>
      <label className={label}>Plan
        <select required value={plan || plans[0]?.id || ''} onChange={(e) => setPlan(e.target.value)} className={field}>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label className={label}>Starts as
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={field}>
          <option value="trial">Trial</option>
          <option value="active">Active</option>
        </select>
      </label>
      <label className={label}>End date (optional)
        <input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} className={field} />
      </label>
      <PersonFields role={api.adminRole} value={person} onChange={setPerson} />
      <button type="submit" disabled={busy} className={primary}>{busy ? 'Creating…' : 'Create'}</button>
      {error && <p className={`${errorBox} w-full`}>{error}</p>}
    </form>
  );
}

/**
 * Asks for the reason and for the organization's name, typed exactly, and
 * deletes it. A refusal is shown here and the dialog stays open.
 */
function DeleteDialog({ api, org, onClose, onDeleted }: {
  api: PlatformApi; org: Organization; onClose: () => void; onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Modal: the browser keeps the focus inside and the page behind out of reach.
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  // Trimmed and counted in characters, as the database does.
  const length = Array.from(reason.trim()).length;
  const valid = length > 0 && length <= MAX_REASON && typed === org.name;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteOrganization(org.id, reason.trim());
      onDeleted();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-labelledby="delete-org-title"
      // Escape, or Back on a phone. While the request runs the dialog stays:
      // its answer must have somewhere to be shown.
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      // A browser may close it without asking, or although that was refused.
      onClose={() => {
        if (dialog.current?.open) return;
        if (busy) dialog.current?.showModal();
        else onClose();
      }}
      className="m-auto w-full max-w-md rounded-xl border border-line bg-surface text-fg p-5 shadow-2xl backdrop:bg-ink/60"
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <h2 id="delete-org-title" className="text-lg font-bold break-words">Delete {org.name}?</h2>
        <p className="text-sm text-muted">
          Its members lose access at once. Everything already uploaded is kept. The company can be
          restored.
        </p>
        <label htmlFor="delete-org-reason" className={label}>Reason</label>
        <textarea id="delete-org-reason" autoFocus required rows={3} value={reason} aria-describedby="delete-org-reason-hint"
                  onChange={(e) => setReason(e.target.value)} className={`${field} -mt-2`} />
        <p id="delete-org-reason-hint" className={`text-xs -mt-2 ${length > MAX_REASON ? 'font-bold text-rose-700' : 'text-muted'}`}>
          {length} of {MAX_REASON} characters. Seen by platform administrators only.
        </p>
        <label htmlFor="delete-org-name" className={label}>Company name</label>
        <input id="delete-org-name" required autoComplete="off" value={typed} aria-describedby="delete-org-name-hint"
               onChange={(e) => setTyped(e.target.value)} className={`${field} -mt-2`} />
        <p id="delete-org-name-hint" className="text-xs text-muted -mt-2">
          Type <span className="font-bold text-fg whitespace-pre-wrap break-words">{org.name}</span> to confirm.
        </p>
        {error && <p role="alert" className={errorBox}>{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={`${plain} disabled:opacity-50`}>Cancel</button>
          <button type="submit" disabled={!valid || busy} aria-busy={busy} className={danger}>Delete company</button>
        </div>
      </form>
    </dialog>
  );
}

function OrgPage({ api, app, org, plans, me, version, busy, run, canDelete, onDeleted }: {
  api: PlatformApi; app: AppWords; org: Organization; plans: Plan[]; me: User; version: number; busy: boolean; run: Run;
  canDelete: boolean; onDeleted: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [members, setMembers] = useState<PlatformMember[] | null>(null);
  // The members holding the "super" grant on top of the administrator role; null when that cannot be read.
  const [superAdmins, setSuperAdmins] = useState<Set<string> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState('extend');
  const [ends, setEnds] = useState('');
  const [noEnd, setNoEnd] = useState(false);
  // The form starts from what the organization has, so applying it unchanged changes nothing.
  const [plan, setPlan] = useState(org.plan ?? '');
  const [maxUsers, setMaxUsers] = useState(org.maxUsersOverride == null ? '' : String(org.maxUsersOverride));
  const [note, setNote] = useState(org.notes ?? '');
  const [person, setPerson] = useState(NO_PERSON);

  useEffect(() => {
    let stale = false;
    api.listMembers(org.id).then((m) => { if (!stale) setMembers(m); }, (e) => { if (!stale) setLoadError(message(e)); });
    // A failed read offers no control and must not hide the members.
    api.superAdmins(org.id).then((ids) => { if (!stale) setSuperAdmins(new Set(ids)); }, () => { if (!stale) setSuperAdmins(null); });
    return () => { stale = true; };
  }, [api, org.id, version]);

  const takesDate = ['start_trial', 'activate', 'reactivate', 'extend'].includes(action);
  // A current plan that is no longer offered cannot be chosen again.
  const chosenPlan = plans.find((p) => p.id === plan)?.id ?? plans[0]?.id ?? '';
  const actionLabel = ACTIONS.find(([id]) => id === action)?.[1] ?? action;

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    const args: Record<string, unknown> = {};
    if (takesDate && ends) args.ends_at = endOfDay(ends);
    else if (takesDate && action !== 'extend' && noEnd) args.ends_at = null;
    if (action === 'change_plan') args.plan = chosenPlan;
    if (action === 'override') args.max_users = maxUsers === '' ? null : Number(maxUsers);
    if (note !== (org.notes ?? '')) args.notes = note;
    if (action === 'suspend' || action === 'cancel') {
      const what = action === 'suspend' ? 'Suspend' : 'Cancel the subscription of';
      if (!(await askConfirm(`${what} ${org.name}? Its members lose access until it is reactivated.`,
        { confirmLabel: actionLabel, cancelLabel: 'Go back' }))) return;
    }
    void run(() => api.updateSubscription(org.id, action, args), `${actionLabel}: done.`);
    // Nothing about the end date carries over to the next action.
    setEnds('');
    setNoEnd(false);
  };

  const addPerson = (e: React.FormEvent) => {
    e.preventDefault();
    const email = person.email.trim();
    void run(async () => {
      await api.addFirstAdmin(org.id, { ...person, email, name: person.name.trim() });
      setPerson(NO_PERSON);
    }, `${email} was added as the administrator.`);
  };

  // The grant's name and what it allows are the application's: configuration.
  const { name: superName, allows } = app.adminRight;
  const aboutSuper = `${superName} is a right on top of the ${api.adminRole} role: the person can ${allows}.`;
  const setSuper = async (m: PlatformMember, value: boolean) => {
    const who = m.name || m.email;
    const question = value
      ? `Make ${who} a ${superName} of ${org.name}?\n\n${aboutSuper}`
      : `Remove ${who} as a ${superName} of ${org.name}?\n\nThey keep the ${api.adminRole} role, and can no longer ${allows}.`;
    if (!(await askConfirm(question))) return;
    void run(() => api.setSuperAdmin(org.id, m.id, value),
      value ? `${who} is now a ${superName}.` : `${who} is no longer a ${superName}.`);
  };
  // Offered for an active administrator only: nobody else can hold the grant.
  const superCell = (m: PlatformMember) => {
    if (!superAdmins || m.role !== api.adminRole || m.status !== 'active') return '—';
    const holds = superAdmins.has(m.id);
    return (
      <button type="button" disabled={busy} onClick={() => void setSuper(m, !holds)} className={plain}>
        {`${holds ? 'Remove' : 'Make'} ${superName}`}
      </button>
    );
  };

  const names: Record<string, string> = { [org.id]: org.name };
  if (me.email) names[me.id] = me.email;
  for (const m of members ?? []) names[m.id] = m.email;
  const hasAdmin = members?.some((m) => m.role === api.adminRole && m.status === 'active');

  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className={heading}>Subscription</h2>
        <Table
          head={['Plan', 'Status', 'Access', 'Started', 'End date', 'Extra days after the end date', 'Custom user limit', 'Members', 'Note']}
          empty=""
          rows={[[
            org.plan ?? '—', org.status ?? 'No subscription', access(org.access), day(org.startsAt), day(org.endsAt),
            org.graceDays ?? '—', org.maxUsersOverride ?? '—', org.members, org.notes || '—',
          ]]}
        />
        <form onSubmit={change} className={card}>
          <label className={label}>Action
            <select value={action} onChange={(e) => { setAction(e.target.value); setEnds(''); setNoEnd(false); }} className={field}>
              {ACTIONS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
            </select>
          </label>
          {takesDate && (
            <label className={label}>{action === 'extend' ? 'New end date' : 'End date (blank: unchanged)'}
              <input type="date" required={action === 'extend'} value={ends} onChange={(e) => setEnds(e.target.value)} className={field} />
            </label>
          )}
          {takesDate && action !== 'extend' && !ends && (
            <label className="flex items-center gap-2 text-xs font-bold text-fg pb-2">
              <input type="checkbox" checked={noEnd} onChange={(e) => setNoEnd(e.target.checked)} /> Remove the end date
            </label>
          )}
          {action === 'change_plan' && (
            <label className={label}>Plan
              <select value={chosenPlan} onChange={(e) => setPlan(e.target.value)} className={field}>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          {action === 'override' && (
            <label className={label}>User limit (blank: the plan's)
              <input type="number" min={0} step={1} value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} className={field} />
            </label>
          )}
          <label className={`${label} grow`}>Note (seen by platform administrators only)
            <input value={note} onChange={(e) => setNote(e.target.value)} className={field} />
          </label>
          <button type="submit" disabled={busy} className={primary}>Apply</button>
        </form>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className={heading}>Members</h2>
        {loadError ? <div className={errorBox}>{loadError}</div> : (
          <Table
            head={['Name', 'Email', 'Role', 'Status', superName]}
            empty="No members yet."
            rows={members && members.map((m) => [m.name || '—', m.email, m.role, m.status, superCell(m)])}
          />
        )}
        <p className="text-xs text-muted">
          {aboutSuper} Only an active {api.adminRole} can have it.
        </p>
        {members && !hasAdmin && (
          <form onSubmit={addPerson} className={card}>
            <h3 className={`${heading} w-full`}>This company has no active administrator</h3>
            <PersonFields role={api.adminRole} value={person} onChange={setPerson} />
            <button type="submit" disabled={busy} className={primary}>Add administrator</button>
          </form>
        )}
      </section>

      {canDelete && (
        <section className={card}>
          <p className="text-sm text-muted grow">
            Deleting locks out every member of {org.name}. Everything already uploaded is kept. The company can be restored.
          </p>
          <button type="button" disabled={busy} onClick={() => setDeleting(true)} className={danger}>Delete company</button>
        </section>
      )}
      {deleting && <DeleteDialog api={api} org={org} onClose={() => setDeleting(false)} onDeleted={onDeleted} />}

      <Audit key={version} api={api} app={app} orgId={org.id} names={names} />
    </>
  );
}

/** The deleted organizations; none where the database does not have that migration yet. */
const listDeleted = (api: PlatformApi): Promise<DeletedOrganization[]> =>
  api.listDeletedOrganizations().catch((e) => {
    if ((e as { code?: string }).code === 'PGRST202') return [];
    // Any other failure is shown: a deleted organization must not be listed as a live one.
    throw e;
  });

function Console({ api, app, me }: { api: PlatformApi; app: AppWords; me: User }) {
  // Every organization, the deleted ones included.
  const [orgs, setOrgs] = useState<Organization[] | null>(null);
  const [deleted, setDeleted] = useState<DeletedOrganization[]>([]);
  const [superLevel, setSuperLevel] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [o, p, d, s] = await Promise.all([
        api.listOrganizations(), api.listPlans(), listDeleted(api),
        // A failed check offers no control; the server decides in any case.
        api.isPlatformSuperAdmin().catch(() => false),
      ]);
      setOrgs(o);
      setDeleted(d);
      setSuperLevel(s);
      setPlans(p.filter((x) => x.isActive));
    } catch (e) {
      setError(message(e));
    }
    setVersion((v) => v + 1);
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);

  const run: Run = async (work, done) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      setNotice(done);
    } catch (e) {
      setError(message(e));
    }
    await reload();
    setBusy(false);
  };

  const go = (id: string | null) => { setOpenId(id); setNotice(null); setError(null); };
  const live = orgs && orgs.filter((o) => !deleted.some((d) => d.orgId === o.id));
  const open = live?.find((o) => o.id === openId);
  const names: Record<string, string> = Object.fromEntries((orgs ?? []).map((o) => [o.id, o.name]));
  if (me.email) names[me.id] = me.email;

  const restore = async (id: string) => {
    const name = names[id] ?? id;
    if (!(await askConfirm(`Restore ${name}?\n\nIts members get back the access its subscription gives.`, { confirmLabel: 'Restore' }))) return;
    void run(() => api.restoreOrganization(id), `${name} was restored.`);
  };

  return (
    <div className="p-6 flex flex-col gap-6">
      {open && (
        <div className="flex items-center gap-4">
          <button onClick={() => go(null)} className={plain}>← All companies</button>
          <h1 className="text-lg font-bold">{open.name}</h1>
        </div>
      )}
      {error && <div className={errorBox}>{error}</div>}
      {notice && (
        <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm font-bold">{notice}</div>
      )}
      {open ? (
        <OrgPage key={open.id} api={api} app={app} org={open} plans={plans} me={me} version={version} busy={busy} run={run}
                 canDelete={superLevel}
                 onDeleted={() => { go(null); setNotice(`${open.name} was deleted.`); void reload(); }} />
      ) : (
        <>
          <CreateForm
            api={api}
            plans={plans}
            onCreated={(id, n, e) => { setOpenId(id); setNotice(n); setError(e); void reload(); }}
          />
          <section className="flex flex-col gap-2">
            <h2 className={heading}>Companies</h2>
            <Table
              head={['Name', 'Plan', 'Status', 'Access', 'End date', 'Members']}
              empty="No companies yet. Fill in “New company” above and click Create."
              rows={live && live.map((o) => [
                <button onClick={() => go(o.id)} className="font-bold underline text-left">{o.name}</button>,
                o.plan ?? '—', o.status ?? 'No subscription', access(o.access), day(o.endsAt), o.members,
              ])}
            />
          </section>
          {deleted.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className={heading}>Deleted companies</h2>
              <Table
                head={['Name', 'Deleted', 'By', 'Reason', ...(superLevel ? ['Restore'] : [])]}
                empty=""
                rows={deleted.map((d) => [
                  <span className="font-bold">{names[d.orgId] ?? d.orgId}</span>,
                  <span className="whitespace-nowrap">{new Date(d.deletedAt).toLocaleString()}</span>,
                  d.deletedByEmail ?? '—',
                  <span className="whitespace-pre-line break-words">{d.reason}</span>,
                  ...(superLevel ? [
                    <button type="button" disabled={busy} onClick={() => void restore(d.orgId)} className={`${plain} disabled:opacity-50`}>Restore</button>,
                  ] : []),
                ])}
              />
            </section>
          )}
          <Audit key={version} api={api} app={app} names={names} />
        </>
      )}
    </div>
  );
}

function SignIn({ client, title, logo, onIn }: {
  client: SupabaseClient | null; title: string; logo?: React.ReactNode; onIn: (u: User) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(client ? null : 'This copy of the app is not connected to a server, so you cannot sign in.');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    setBusy(true);
    setError(null);
    const { data, error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (failure || !data.user) setError(failure?.message ?? 'Sign-in returned no user');
    else onIn(data.user);
  };

  return (
    <div className="strata-bg min-h-screen flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{logo ?? title}</h1>
        <p className="text-sm text-muted font-semibold mb-3">Platform administrator sign-in.</p>
        <input type="email" required aria-label="Email" placeholder="Email" autoComplete="username" value={email}
               onChange={(e) => setEmail(e.target.value)} className="p-3 rounded-lg border border-line bg-surface shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 font-bold" />
        <input type="password" required aria-label="Password" placeholder="Password" autoComplete="current-password" value={password}
               onChange={(e) => setPassword(e.target.value)} className="p-3 rounded-lg border border-line bg-surface shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 font-bold" />
        {error && <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg p-2">{error}</p>}
        <button type="submit" disabled={busy} className={`mt-1 py-3 ${primary}`}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <ForgotPassword client={client} redirectTo={new URL('admin.html', window.location.href).href} />
      </form>
    </div>
  );
}

/** `logo`, when given, stands for the title on the sign-in screen and the top bar (drawn in white there). */
export default function PlatformApp({ api, app, client, title, logo }: {
  api: PlatformApi; app: AppWords; client: SupabaseClient | null; title: string; logo?: React.ReactNode;
}) {
  // undefined: not known yet.
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [admin, setAdmin] = useState<boolean | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);

  // Follows the session, also when it changes in another tab: the first event carries the stored one.
  useEffect(() => {
    if (!client) return setUser(null);
    const { data } = client.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, [client]);

  const userId = user?.id;
  useEffect(() => {
    setAdmin(undefined);
    setError(null);
    if (!userId) return;
    let stale = false;
    // Only a plain yes opens the console: an error is shown and counts as no.
    api.isPlatformAdmin().then(
      (yes) => { if (!stale) setAdmin(yes); },
      (e) => { if (!stale) { setAdmin(false); setError(message(e)); } },
    );
    return () => { stale = true; };
  }, [api, userId]);

  const signOut = async () => {
    // This browser's console session only.
    await client?.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setUser(null);
  };

  if (user === null) return <SignIn client={client} title={title} logo={logo} onIn={setUser} />;
  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="bg-navy-900 text-white [--br-accent:var(--color-brand-300)] px-6 py-3.5 flex items-center gap-4 flex-wrap shadow-md">
        <h1 className="text-lg font-bold">{logo ?? title}</h1>
        {!logo && <span className="text-xs text-slate-300 font-medium">Platform console</span>}
        {user && (
          <>
            <span className="text-xs text-slate-300 font-medium ml-auto">{user.email}</span>
            <button onClick={() => setPasswordOpen((o) => !o)} className={onBar}>Password</button>
            <button onClick={signOut} className={onBar}>Sign out</button>
          </>
        )}
      </header>
      {user && passwordOpen && <div className="p-6 max-w-sm"><ChangePassword client={client} /></div>}
      {user && admin === true ? <Console key={user.id} api={api} app={app} me={user} /> : (
        <div className="p-6 flex flex-col gap-3">
          {admin === undefined && <p className="text-muted">Checking…</p>}
          {admin === false && !error && <p className="font-bold">This account is not a platform administrator.</p>}
          {error && <div className={errorBox}>Could not check whether this account is a platform administrator: {error}</div>}
        </div>
      )}
    </div>
  );
}
