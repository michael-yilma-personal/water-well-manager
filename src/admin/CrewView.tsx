/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, RotateCcw, UserPlus, UserX } from 'lucide-react';
import { saas } from './saas';
import { fetchSuperAdminIds } from './adminApi';
import type { Member } from '../saas/api';
import { askConfirm } from '../saas/confirm';
import { BrandMark } from '../ui/Brand';
import { FIELD } from '../ui/field';

/**
 * Add and remove the members of the active organization.
 *
 * Removing someone who has logged work deactivates their membership instead of
 * removing it: their pipe records name them. The table shows the record count
 * so the outcome is predictable before the button is pressed. None of this
 * touches the person's account: they may belong to other organizations.
 */

const ROLES = ['Driller', 'Data Logger', 'Supervisor', 'Administrator'];

/** The roles that see every crew's records, not only their own. */
const reviews = (role: string) => role === 'Supervisor' || role === 'Administrator';

/** An invited person has no name here until they accept. */
const label = (m: Member) => m.name || m.email;

const ROLE_HELP: Record<string, string> = {
  Driller: 'Logs pipes and events on a rig. Sees only their own boreholes.',
  'Data Logger':
    'Logs pipes and events for the rig, under their own name. Sees only their own boreholes.',
  Supervisor:
    'Sees every crew\'s records, can correct saved pipes, and logs pipes and events on a rig.',
  Administrator:
    'Sees every crew\'s records, can correct saved pipes, and manages crew accounts. Cannot log pipes or events.',
};

function AddForm({ orgId, onAdded }: { orgId: string; onAdded: (notice: string) => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [badge, setBadge] = useState('');
  const [role, setRole] = useState('Driller');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const added = email.trim();
      const { outcome } = await saas.addMember(orgId, {
        email: added, password, name: name.trim(), role, badgeNumber: badge.trim(),
      });
      setEmail(''); setPassword(''); setName(''); setBadge(''); setRole('Driller');
      setOpen(false);
      onAdded(outcome === 'invited'
        ? `${added} already has an account, so they were invited. They must sign in and accept before they can see anything here. Their password was not changed.`
        : 'Account created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider text-xs"
      >
        <UserPlus className="w-4 h-4" /> Add crew member
      </button>
    );
  }

  const field = `${FIELD} p-2.5 text-sm`;

  return (
    <form onSubmit={submit} className="w-full rounded-lg border border-line bg-surface p-4">
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        <label className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                 autoComplete="off" className={`mt-1 ${field}`} />
        </label>
        <label className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Temporary password
          <input type="password" required minLength={8} value={password}
                 onChange={(e) => setPassword(e.target.value)} autoComplete="new-password"
                 placeholder="at least 8 characters" className={`mt-1 ${field}`} />
        </label>
        <label className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Full name
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)}
                 placeholder="Joe Kamau" className={`mt-1 ${field}`} />
        </label>
        <label className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Badge number
          <input type="text" value={badge} onChange={(e) => setBadge(e.target.value)}
                 placeholder="DRL-110" className={`mt-1 ${field}`} />
        </label>
        <label className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)} className={`mt-1 ${field}`}>
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <div className="flex items-end">
          <p className="text-[11px] text-muted font-semibold leading-snug">{ROLE_HELP[role]}</p>
        </div>
      </div>

      {error && (
        <p className="mt-3 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg p-2">
          {error}
        </p>
      )}

      <p className="mt-3 text-[11px] text-muted font-semibold">
        Give them this password yourself. They sign in once on their phone, where
        there is signal. After that the app works without signal. If the email
        already has an account, the person is invited instead and keeps their
        own password.
      </p>

      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy}
                className="px-4 py-2.5 rounded-lg bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider text-xs disabled:opacity-50">
          {busy ? 'Creating…' : 'Create account'}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError(null); }}
                className="px-4 py-2.5 rounded-lg border border-line text-fg font-bold uppercase tracking-wider text-xs">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function CrewView({
  orgId,
  orgName,
  readOnly,
  onBack,
}: {
  orgId: string;
  orgName: string;
  /** The subscription has expired: the server allows only listing and deactivating. */
  readOnly: boolean;
  onBack: () => void;
}) {
  const [crew, setCrew] = useState<Member[] | null>(null);
  // Who holds the Records Manager right. Shown, never changed here: the
  // platform administrator gives and takes it.
  const [superAdmins, setSuperAdmins] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setBusy(true);
    // A failed read marks nobody and must not hide the crew itself.
    fetchSuperAdminIds(orgId).then(setSuperAdmins).catch(() => setSuperAdmins(new Set()));
    saas.listMembers(orgId)
      .then((c) => { setCrew(c); setError(null); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  }, [orgId]);

  useEffect(load, [load]);

  const remove = async (m: Member) => {
    const willDeactivate = readOnly || m.records > 0;
    const message = willDeactivate
      ? `${label(m)} has logged ${m.records} record(s).\n\nTheir membership will be deactivated, so they lose access to this company, but their records and their name stay in the drilling log. Continue?`
      : `${label(m)} has logged nothing here, so they will be removed from this company. Continue?`;
    if (!(await askConfirm(message))) return;
    setBusy(true);
    try {
      // With an expired subscription the server allows deactivating only.
      if (readOnly) await saas.deactivateMember(orgId, m.id);
      const r = readOnly ? null : await saas.removeMember(orgId, m.id);
      setNotice(!r
        ? `${label(m)} was deactivated in this company. The records are untouched.`
        : r.action === 'deactivated'
        ? `${label(m)} was deactivated in this company because they have ${r.records} record(s) here. The records are untouched.`
        : `${label(m)} was removed from this company.`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const changeRole = async (m: Member, role: string) => {
    if (role === m.role) return;
    // A role can change what they see and may do: say what the new one means,
    // what they lose, and what happens to their records. Records still on the
    // phone are refused once the role may not log any (RF-292).
    const loses = [
      ...(reviews(m.role) && !reviews(role) ? ["see other crews' records"] : []),
      ...(m.role === 'Administrator' ? ['manage crew accounts'] : []),
    ].join(' or ');
    const warning =
      `\n\n${role}: ${ROLE_HELP[role]}` +
      (loses && `\n\nThey can no longer ${loses} in this dashboard.`) +
      // The grant is deleted with the role and no later change brings it back
      // (memberships_super_admin_end); it shows only on an Administrator.
      (superAdmins.has(m.id) && m.role === 'Administrator'
        ? '\n\nThey also stop being a Records Manager. Changing them back to Administrator does not return it.'
        : '') +
      (role === 'Administrator'
        ? '\n\nFirst ask them to upload everything on their phone: an Administrator cannot upload drilling records.'
        : '') +
      '\n\nRecords already uploaded do not change.';
    if (!(await askConfirm(`Change ${label(m)} from ${m.role} to ${role}?${warning}`))) return;
    setBusy(true);
    try {
      await saas.setMemberRole(orgId, m.id, role);
      // The crew list takes seconds to reload (it counts every account's
      // records); until then the select would snap back to the old role.
      setCrew((c) => c?.map((x) => (x.id === m.id ? { ...x, role } : x)) ?? c);
      setNotice(`${label(m)} is now ${role === 'Administrator' ? 'an' : 'a'} ${role}. It applies at once. Their app shows it the next time it is opened with signal.`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const reactivate = async (m: Member) => {
    setBusy(true);
    try {
      await saas.reactivateMember(orgId, m.id);
      setNotice(`${label(m)} is active in this company again.`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="bg-navy-900 text-white px-6 py-3.5 flex items-center gap-4 flex-wrap shadow-md">
        <BrandMark className="w-7 text-white" />
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-200 hover:text-white font-bold text-sm">
          <ArrowLeft className="w-4 h-4" /> Boreholes
        </button>
        <h1 className="text-lg font-bold">Crew</h1>
        <span className="text-sm font-bold text-brand-300">{orgName}</span>
        <span className="text-xs text-slate-300 font-medium">
          Accounts that can sign in and log work
        </span>
        <button onClick={load} disabled={busy} title="Reload"
                className="ml-auto p-2 rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/20 disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </header>

      <div className="p-6 flex flex-col gap-4">
        {error && (
          <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm font-bold">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm font-bold flex justify-between gap-3">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="uppercase text-xs underline">Dismiss</button>
          </div>
        )}

        <AddForm orgId={orgId} onAdded={(text) => { setNotice(text); load(); }} />

        {busy && crew && (
          <p role="status" className="text-xs font-bold uppercase tracking-wider text-cyan-700 animate-pulse">Updating…</p>
        )}
        <div className={`overflow-x-auto rounded-xl border border-line bg-surface shadow-sm ${busy && crew ? 'opacity-50' : ''}`}>
          <table className="w-full text-sm">
            <thead className="bg-sunken text-muted text-[11px] uppercase tracking-wider">
              <tr>
                {['Name', 'Email', 'Role', 'Badge', 'Records', 'Last sign-in', 'Status', ''].map((h) => (
                  <th key={h} className="text-left p-3 font-bold whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(crew ?? []).map((m) => (
                <tr key={m.id} className={m.status === 'deactivated' ? 'opacity-50' : 'hover:bg-sunken'}>
                  <td className="p-3 font-bold whitespace-nowrap">
                    {m.name || '—'}{m.isSelf && <span className="ml-2 text-[10px] text-muted">(you)</span>}
                  </td>
                  <td className="p-3">{m.email}</td>
                  <td className="p-3 whitespace-nowrap">
                    {m.isSelf || m.status === 'deactivated' ? (
                      m.role
                    ) : (
                      <select value={m.role} aria-label={`Role for ${label(m)}`}
                              onChange={(e) => changeRole(m, e.target.value)}
                              className="bg-surface border border-line rounded-lg px-2 py-1 text-sm font-bold">
                        {ROLES.map((r) => <option key={r}>{r}</option>)}
                      </select>
                    )}
                    {superAdmins.has(m.id) && m.role === 'Administrator' && m.status === 'active' && (
                      // Not upper-cased by CSS: the row must read "Records Manager" as written.
                      <span className="ml-2 px-2 py-0.5 rounded-lg bg-brand-50 border border-brand-300 text-brand-700 text-[10px] font-bold whitespace-nowrap">
                        Records Manager
                      </span>
                    )}
                  </td>
                  <td className="p-3 whitespace-nowrap">{m.badgeNumber || '—'}</td>
                  <td className="p-3">{m.records}</td>
                  <td className="p-3 whitespace-nowrap text-xs text-muted">
                    {m.lastSignInAt ? new Date(m.lastSignInAt).toLocaleString() : 'never'}
                  </td>
                  <td className="p-3 whitespace-nowrap text-xs font-bold">
                    {m.status === 'deactivated'
                      ? <span className="text-amber-700">Deactivated</span>
                      : m.status === 'invited'
                        ? <span className="text-blue-700">Invited</span>
                        : <span className="text-emerald-700">Active</span>}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    {m.isSelf ? (
                      <span className="text-muted/70 text-xs">—</span>
                    ) : m.status === 'deactivated' ? (
                      <button onClick={() => reactivate(m)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-700 text-xs font-bold uppercase">
                        <RotateCcw className="w-3.5 h-3.5" /> Reactivate
                      </button>
                    ) : (
                      <button onClick={() => remove(m)}
                              title={readOnly || m.records > 0 ? 'They lose access to this company; their records are kept' : 'Removes them from this company'}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-700 text-xs font-bold uppercase">
                        <UserX className="w-3.5 h-3.5" /> {readOnly || m.records > 0 ? 'Deactivate' : 'Remove'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {crew?.every((m) => m.isSelf) && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted">
                    {/* On a phone the table is wider than the screen: the hint stays in view. */}
                    <div className="sticky left-8 max-w-[calc(100vw-7rem)] md:static md:max-w-none">
                      No crew yet.
                      {!readOnly && ' Click “Add crew member” above to create an account for each person who logs pipes.'}
                    </div>
                  </td>
                </tr>
              )}
              {!crew && !error && (
                <tr><td colSpan={8} className="p-8 text-center text-muted">Loading…</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-muted font-semibold max-w-3xl">
          Someone who has logged records is deactivated, not removed, because the
          records carry their name. You can reactivate them later. Neither changes the
          person&apos;s account or password, or their place in any other company.
        </p>
        <p className="text-[11px] text-muted font-semibold max-w-3xl">
          Records Manager is a right on top of the Administrator role: it lets an
          Administrator delete and restore pipe records and events in the office.
          BoreRecord gives it and takes it away; you cannot change it here.
        </p>
      </div>
    </div>
  );
}
