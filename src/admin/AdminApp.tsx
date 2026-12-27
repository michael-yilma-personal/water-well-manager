/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  KeyRound,
  LogOut,
  Pause,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  deleteRecordFromOffice,
  fetchBoreholes,
  fetchEvents,
  fetchIsSuperAdmin,
  fetchOngoingPauses,
  fetchPipeRecords,
  fetchProfiles,
  isOngoingPause,
  measuredDepth,
  restoreRecordFromOffice,
  savePipeCorrection,
  signedPhotoUrl,
  type AdminBorehole,
  type AdminEvent,
  type AdminPipeRecord,
  type Profile,
} from './adminApi';
import { signIn, signOut, getSession } from '../services/auth';
import { EditPipeModal } from '../components/modals/EditPipeModal';
import {
  canOfficeDelete,
  canOfficeRestore,
  deleteReasonError,
  MAX_DELETE_REASON,
  type OfficeRecordKind,
} from '../services/officeDelete';
import { ModalShell } from '../ui/ModalShell';
import { ExportPdfDialog } from './ExportPdfDialog';
import { loadReportPhotos, photoEvents } from './reportPhotos';
import { FIELD } from '../ui/field';
import { CrewView } from './CrewView';
import { fuelCostText } from '../utils/currency';
import { finiteNumber, pauseReasons, plainText } from '../utils/untyped';
import { listWaterStrikes, strikePipeIds } from '../utils/waterStrikes';
import { BrandLockup, BrandMark } from '../ui/Brand';
import { getSupabase, isSupabaseConfigured } from '../services/supabaseClient';
import { FORBIDDEN_EVENT, dashboardUrl, saas } from './saas';
import { ChangePassword, ForgotPassword, RecoverPassword } from '../saas/PasswordForms';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Membership } from '../saas/api';
import { mayActivate, rememberOrg, rememberedOrg, resolveActiveOrg, subscriptionNotice } from '../saas/orgContext';
import { askConfirm, notify } from '../saas/confirm';

// Controls on the navy top bar.
const onNavy = 'rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/20';

// Loads the report module on demand. A failed load (stale chunk, offline) and
// a report that could not be made are both shown, not swallowed (RF-304).
// Resolves to whether the report was made. One cancelled through `signal` was
// not, and that is not an error to show.
const withReports = async (
  run: (r: typeof import('../utils/reports')) => Promise<void>,
  signal?: AbortSignal
): Promise<boolean> => {
  let reports: typeof import('../utils/reports');
  try {
    reports = await import('../utils/reports');
  } catch {
    if (!signal?.aborted) await notify("Couldn't load the report tool. Reload the page and try again.");
    return false;
  }
  if (signal?.aborted) return false;
  try {
    await run(reports);
    return true;
  } catch (err) {
    if (signal?.aborted) return false;
    console.error('Export failed', err);
    await notify('The report could not be made. Reload the page and try again.');
    return false;
  }
};

/**
 * The office's view of every crew's drilling record.
 *
 * Deliberately a laptop layout rather than a phone one: a pipe log is a
 * twenty-column table, and the field app's 360px-wide UI cannot show it.
 *
 * Two writes are offered here. Correcting a saved pipe's End Pipe fields is
 * open to Supervisors, Administrators and the record's author. Deleting a
 * pipe record or an event, with a reason, and restoring it, is open to a
 * Records Manager only. The database enforces who and what in both; the
 * buttons only mirror it.
 */

/**
 * Who is signed in to the dashboard, for deciding what to offer. The role is
 * the one held in the active organization, not the account-wide profile role.
 */
interface Me {
  id: string;
  role: string;
}

const isReviewer = (me: Me | null) =>
  me?.role === 'Supervisor' || me?.role === 'Administrator';

function useSession() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');
  useEffect(() => {
    getSession()
      .then((s) => setState(s ? 'in' : 'out'))
      .catch(() => setState('out'));
  }, []);
  return [state, setState] as const;
}

function SignIn({ onIn }: { onIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      onIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="strata-bg min-h-screen bg-canvas text-fg flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm flex flex-col gap-3">
        <h1 className="text-2xl mb-2">
          <BrandLockup product="Field · Office" className="w-56" />
        </h1>
        <p className="text-sm text-muted font-semibold mb-3">
          Office sign-in.
        </p>
        {!isSupabaseConfigured() && (
          <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-bold">
            This copy of the app is not connected to a server, so you cannot sign in. Ask the
            person who set it up.
          </div>
        )}
        <input
          type="email"
          required
          aria-label="Email"
          placeholder="Email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="p-3 rounded-lg border border-line bg-surface shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 font-bold"
        />
        <input
          type="password"
          required
          aria-label="Password"
          placeholder="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="p-3 rounded-lg border border-line bg-surface shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 font-bold"
        />
        {error && (
          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg p-2">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-1 py-3 rounded-lg bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider disabled:opacity-50"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <ForgotPassword client={getSupabase()} redirectTo={dashboardUrl()} />
      </form>
    </div>
  );
}

/** Opened by a password-reset link: only the new password, nothing of the dashboard (D5-2). */
export function Recovery({ client, session }: { client: SupabaseClient; session: Promise<boolean> }) {
  const [state, setState] = useState<'checking' | 'ready' | 'expired'>('checking');
  // The session comes from the link's tokens only: this client keeps nothing.
  useEffect(() => { void session.then((ok) => setState(ok ? 'ready' : 'expired')); }, [session]);
  return (
    <div className="min-h-screen bg-canvas text-fg flex items-center justify-center p-6">
      <div className="w-full max-w-sm flex flex-col gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Set a new password</h1>
        {state === 'checking' && <p className="text-muted">Loading…</p>}
        {state === 'expired' && (
          <p className="text-sm font-bold text-rose-700">
            This link is invalid or has expired. Ask for a new one with “Forgot password?”.
          </p>
        )}
        {state === 'ready' && <RecoverPassword client={client} />}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <div className="text-[10px] uppercase tracking-wider font-bold text-muted">
        {label}
      </div>
      <div className={`text-xl font-bold ${tone ?? 'text-fg'}`}>{value}</div>
    </div>
  );
}

/** Minutes as "1 h 05 min" once they pass an hour, so long stoppages read at a glance. */
function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

function PausedBadge({ pause }: { pause: AdminEvent }) {
  return (
    <span
      title={pause.title}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 text-[11px] font-bold uppercase whitespace-nowrap"
    >
      <Pause className="w-3 h-3 fill-current" />
      Paused since {new Date(pause.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
    </span>
  );
}

function EventPhoto({ event, orgId }: { event: AdminEvent; orgId: string }) {
  // undefined while it is asked for; null when it cannot be had, which is also
  // what the storage policy answers for a photo this role may not open (RF-305).
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [full, setFull] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (event.photoPath) {
      signedPhotoUrl(orgId, event.createdBy, event.photoPath, 'thumb').then(
        (u) => {
          if (alive) setUrl(u);
        },
        () => {
          if (alive) setUrl(null);
        }
      );
    }
    return () => {
      alive = false;
    };
  }, [event.photoPath, event.createdBy, orgId]);

  if (!event.photoPath) return <span className="text-muted/70">—</span>;
  if (url === undefined) return <span className="text-muted text-xs">loading…</span>;
  if (!url) return <span className="text-muted text-xs">Photo not available</span>;

  return (
    <>
      <img
        src={url}
        alt="Site photo"
        title="Click to view full size"
        onClick={async () => setFull(await signedPhotoUrl(orgId, event.createdBy, event.photoPath!, 'full'))}
        className="h-12 w-16 object-cover rounded-lg border border-line cursor-zoom-in"
      />
      {full && (
        <div
          onClick={() => setFull(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img src={full} alt="Site photo, full size" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </>
  );
}

/** A struck-through row: every cell but the last, which holds the note and the buttons. */
const DELETED_ROW = '[&>td:not(:last-child)]:line-through [&>td:not(:last-child)]:opacity-40';

const rowButton =
  'inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface border border-line text-xs font-bold uppercase';

/** The record the Delete dialog is open for, in the words shown to the person. */
interface DeleteTarget {
  kind: OfficeRecordKind;
  id: string;
  /** "Pipe #3", or the event's type. */
  name: string;
  /** The depths, or the time and title. */
  detail: string;
}

/**
 * Asks for the reason and deletes the record from the office. A refusal is
 * shown here and the dialog stays open; nothing on the page changes until the
 * server has taken the deletion.
 */
function DeleteRecordDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: DeleteTarget | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason('');
    setError(null);
    setBusy(false);
  }, [target]);

  const close = () => {
    if (!busy) onClose();
  };

  if (!target) {
    return <ModalShell isOpen={false} onClose={close} sunlightMode>{null}</ModalShell>;
  }

  const invalid = deleteReasonError(reason);
  const typed = reason.trim() !== '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invalid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteRecordFromOffice(target.kind, target.id, reason);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <ModalShell isOpen onClose={close} sunlightMode label={`Delete ${target.name}`}>
      <form
        onSubmit={submit}
        className="w-full flex flex-col gap-3 rounded-2xl border shadow-2xl bg-surface border-line text-fg p-5"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-300 text-rose-700 flex items-center justify-center shrink-0">
            <Trash2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold leading-tight">Delete {target.name}?</h2>
            <p className="text-xs font-bold text-muted">{target.detail}</p>
          </div>
        </div>
        <p className="text-xs font-semibold text-muted">
          The record stays in the log, struck through, with your name and this reason, and is
          left out of the depth, the totals and the reports. It disappears from its
          author&apos;s phone. A Records Manager can restore it.
        </p>
        <label htmlFor="office-delete-reason" className="text-[11px] uppercase tracking-wider font-bold text-muted">
          Reason
        </label>
        <textarea
          id="office-delete-reason"
          autoFocus
          required
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={`${FIELD} p-2.5 text-sm -mt-2`}
        />
        <p className="text-[11px] font-semibold text-muted -mt-2">
          Required. {Array.from(reason.trim()).length} of {MAX_DELETE_REASON} characters.
        </p>
        {(error || (typed && invalid)) && (
          <p role="alert" className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg p-2">
            {error ?? invalid}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="px-4 py-2.5 rounded-lg border border-line text-fg hover:border-brand-400 text-xs font-bold uppercase disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || invalid !== null}
            aria-busy={busy}
            className="px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Delete record
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/**
 * Who deleted a record from the office, when and why: shown in the row
 * itself, to everyone who can see the row. A name this account may not read
 * (a crew member reads only their own), or one that is blank, is given as the
 * right, which is known: only a Records Manager can delete from the office.
 */
function OfficeDeletionNote({
  record,
  profiles,
}: {
  record: { deletedAt: string | null; deletedBy: string | null; deleteReason: string | null };
  profiles: Map<string, Profile>;
}) {
  if (!record.deletedAt || record.deleteReason === null) return null;
  const deleter = profiles.get(record.deletedBy ?? '')?.name?.trim() || 'a Records Manager';
  return (
    <div className="text-left text-[11px] font-semibold min-w-[12rem] max-w-xs whitespace-normal">
      <div className="text-rose-700">
        Deleted by {deleter} ·{' '}
        {new Date(record.deletedAt).toLocaleString()}
      </div>
      <div className="text-fg">Reason: {record.deleteReason}</div>
    </div>
  );
}

function BoreholeDetail({
  borehole,
  orgId,
  readOnly,
  profiles,
  me,
  onBack,
}: {
  borehole: AdminBorehole;
  orgId: string;
  /** The subscription has expired: records are read and exported, not edited. */
  readOnly: boolean;
  profiles: Map<string, Profile>;
  me: Me | null;
  onBack: () => void;
}) {
  const [pipes, setPipes] = useState<AdminPipeRecord[] | null>(null);
  const [events, setEvents] = useState<AdminEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminPipeRecord | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [superAdmin, setSuperAdmin] = useState(false);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  // A delete or restore the server refused: shown, and nothing else changes.
  const [actionError, setActionError] = useState<string | null>(null);

  // Whether Delete and Restore are offered. Only an Administrator can hold
  // the grant, so nobody else asks; a failed check offers neither.
  const myId = me?.id;
  const myRole = me?.role;
  useEffect(() => {
    let alive = true;
    setSuperAdmin(false);
    if (myRole !== 'Administrator') return;
    fetchIsSuperAdmin(orgId)
      .then((yes) => alive && setSuperAdmin(yes))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orgId, myId, myRole]);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchPipeRecords(borehole.id), fetchEvents(borehole.id)])
      .then(([p, e]) => {
        if (!alive) return;
        setPipes(p);
        setEvents(e);
      })
      .catch((err) => alive && setError(String(err)));
    return () => {
      alive = false;
    };
  }, [borehole.id, reloadKey]);

  const canEdit = (p: AdminPipeRecord) =>
    !readOnly && !p.deletedAt && (isReviewer(me) || p.createdBy === me?.id);

  const restore = async (kind: OfficeRecordKind, id: string, what: string) => {
    const yes = await askConfirm(
      `Restore ${what}?\n\nIt counts again in the depth, the totals and the reports, and returns to its author's phone.`,
      { confirmLabel: 'Restore record' }
    );
    if (!yes) return;
    setActionError(null);
    try {
      await restoreRecordFromOffice(kind, id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const live = (pipes ?? []).filter((p) => !p.deletedAt);
  const depth = measuredDepth(pipes ?? []);
  const nptMinutes = (events ?? [])
    .filter((e) => !e.deletedAt && e.isNPT)
    .reduce((s, e) => s + (e.durationMinutes ?? 0), 0);
  const drillSeconds = live.reduce((s, p) => s + p.durationSeconds, 0);
  const avgRate = drillSeconds > 0 ? depth / (drillSeconds / 3600) : 0;
  // The same definition as the rig app and the reports: a pipe saved with a
  // strike, or a Water Strike event. Shallowest first.
  const strikes = useMemo(
    () =>
      listWaterStrikes(
        (pipes ?? []).filter((p) => !p.deletedAt),
        (events ?? []).filter((e) => !e.deletedAt)
      ),
    [pipes, events]
  );
  const pipesWithStrike = useMemo(() => strikePipeIds(strikes), [strikes]);
  const ongoingPause = (events ?? []).find(isOngoingPause);

  const exportable = useMemo(
    () => ({ ...borehole, currentDepth: depth }),
    [borehole, depth]
  );

  const liveEvents = (events ?? []).filter((e) => !e.deletedAt);
  const photoCount = photoEvents(liveEvents).length;
  const exportPdf = (
    withPhotos: boolean,
    signal?: AbortSignal,
    onProgress?: (done: number) => void
  ) =>
    withReports(async (r) => {
      const photos = withPhotos
        ? await loadReportPhotos(orgId, liveEvents, { signal, onProgress })
        : undefined;
      await r.generateShiftReportPDF(exportable, live, liveEvents, photos);
      const missing = photos?.filter((p) => !p.image).length;
      if (photos && missing) {
        // Not waited for: the export is done, and its dialog closes now.
        void notify(
          `The PDF was saved, but ${missing} of ${photos.length} photos were not available. ` +
            "They may still be waiting to upload from the crew's phone, the connection may have failed, or this account may not be allowed to open them."
        );
      }
    }, signal);

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="bg-navy-900 text-white px-6 py-3.5 flex items-center gap-4 flex-wrap shadow-md">
        <BrandMark className="w-7 text-white" />
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-200 hover:text-white font-bold text-sm">
          <ArrowLeft className="w-4 h-4" /> All boreholes
        </button>
        <h1 className="text-lg font-bold">{borehole.name}</h1>
        <span className="text-xs text-slate-300 font-medium">
          {[borehole.project, borehole.client, borehole.rigName].filter(Boolean).join(' · ')}
        </span>
        <span className="text-xs text-slate-300 font-medium ml-auto">
          Logged by {profiles.get(borehole.createdBy)?.name ?? 'unknown'}
        </span>
        <div className="flex gap-2">
          <button
            onClick={() => (photoCount > 0 ? setExportingPdf(true) : void exportPdf(false))}
            // A report made before the records are here would leave them out.
            disabled={!pipes || !events}
            className={`flex items-center gap-1.5 px-3 py-2 ${onNavy} text-xs font-bold uppercase disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            <FileText className="w-4 h-4" /> PDF
          </button>
          <button
            onClick={() =>
              withReports((r) =>
                r.generateBoreholeExcelReport(exportable, live, liveEvents)
              )
            }
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand hover:bg-brand-700 text-white text-xs font-bold uppercase"
          >
            <Download className="w-4 h-4" /> Excel
          </button>
        </div>
      </header>

      {error && (
        <div className="m-6 p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm font-bold">
          {error}
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="m-6 p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm font-bold flex justify-between gap-3"
        >
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="uppercase text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="p-6 grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Measured depth" value={`${depth.toFixed(2)} m`} />
        <Stat label="Target depth" value={`${borehole.targetDepth} m`} />
        <Stat label="Pipes" value={String(live.length)} />
        <Stat label="Drilling rate" value={`${avgRate.toFixed(1)} m/hr`} />
        <Stat
          label="Downtime"
          value={`${(nptMinutes / 60).toFixed(1)} hrs`}
          tone={nptMinutes > 0 ? 'text-rose-700' : undefined}
        />
      </div>

      {ongoingPause && (
        <div className="mx-6 mb-4 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm font-bold flex items-center gap-2 flex-wrap">
          <Pause className="w-4 h-4 fill-current" />
          Drilling paused on pipe #{finiteNumber(ongoingPause.details.pipeNumber) ?? '?'} since{' '}
          {new Date(ongoingPause.timestamp).toLocaleString()} ·{' '}
          {plainText(ongoingPause.details.pauseReason) || ongoingPause.title}
          {plainText(ongoingPause.details.notes) && ` · "${plainText(ongoingPause.details.notes)}"`}
          <span className="text-amber-800/80 font-semibold">
            — {ongoingPause.operator}. As of the rig&apos;s last upload.
          </span>
        </div>
      )}

      {strikes.length > 0 && (
        <div className="mx-6 mb-4 p-3 rounded-lg border border-cyan-300 bg-cyan-50 text-cyan-900 text-sm font-bold">
          Water struck at {strikes[0].depth.toFixed(1)}m
          {strikes[0].flowRateLpm !== undefined ? ` · ${strikes[0].flowRateLpm} L/min` : ''}
          {strikes.length > 1 ? ` (shallowest of ${strikes.length} strikes)` : ''}
        </div>
      )}

      <section className="px-6 pb-8">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted mb-2">
          Pipe log {pipes ? `(${live.length})` : ''}
        </h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-sunken text-muted text-[11px] uppercase tracking-wider">
              <tr>
                {['#', 'Depth from – to', 'Length', 'Drilling time', 'Paused', 'Drilling rate', 'Formation', 'Bit', 'Water strike', 'Air / Compressor (PSI)', 'Operator', 'Remarks', ''].map(
                  (h) => (
                    <th key={h} className="text-left p-2.5 font-bold whitespace-nowrap">
                      {h}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(pipes ?? []).map((p) => (
                <tr
                  key={p.id}
                  className={p.deletedAt ? DELETED_ROW : 'hover:bg-sunken'}
                  title={p.deletedAt ? `Deleted ${new Date(p.deletedAt).toLocaleString()}` : undefined}
                >
                  <td className="p-2.5 font-bold">#{p.pipeNumber}</td>
                  <td className="p-2.5 whitespace-nowrap type-data text-xs">
                    {p.startDepth.toFixed(1)}–{p.endDepth.toFixed(1)}m
                  </td>
                  <td className="p-2.5">{p.pipeLength.toFixed(2)}m</td>
                  <td className="p-2.5 whitespace-nowrap">{Math.round(p.durationSeconds / 60)} min</td>
                  <td
                    className={`p-2.5 whitespace-nowrap ${p.pausedSeconds ? 'text-amber-700 font-bold' : 'text-muted/70'}`}
                    title={pauseReasons(p.pauses).join(', ') || undefined}
                  >
                    {p.pausedSeconds
                      ? `${formatMinutes(Math.max(1, Math.round(p.pausedSeconds / 60)))}${
                          pauseReasons(p.pauses).length > 1 ? ` (${pauseReasons(p.pauses).length}×)` : ''
                        }`
                      : '—'}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{p.penetrationRate.toFixed(1)} m/hr</td>
                  <td className="p-2.5 whitespace-nowrap">{p.formation}</td>
                  <td className="p-2.5 whitespace-nowrap text-xs">
                    {p.bitType} {p.bitDiameter ? `${p.bitDiameter}"` : ''}
                  </td>
                  <td className="p-2.5">
                    {(p.deletedAt ? p.waterStrike : pipesWithStrike.has(p.id)) ? 'YES' : '—'}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">
                    {p.airPressure}/{p.compressorPressure}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{p.operator}</td>
                  <td className="p-2.5 max-w-xs">
                    {p.remarks || <span className="text-muted/70">—</span>}
                    {p.editedAt && (
                      <div className="text-[11px] text-blue-700 font-semibold mt-0.5">
                        Edited by {profiles.get(p.editedBy ?? '')?.name ?? 'unknown'} ·{' '}
                        {new Date(p.editedAt).toLocaleString()}
                      </div>
                    )}
                  </td>
                  <td className="p-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      {canEdit(p) && (
                        <button
                          onClick={() => setEditing(p)}
                          aria-label={`Edit pipe ${p.pipeNumber}`}
                          className={`${rowButton} hover:border-brand-400`}
                        >
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                      )}
                      {canOfficeDelete(superAdmin, readOnly, p) && (
                        <button
                          onClick={() =>
                            setDeleting({
                              kind: 'pipe_record',
                              id: p.id,
                              name: `pipe #${p.pipeNumber}`,
                              detail: `${p.startDepth.toFixed(1)}–${p.endDepth.toFixed(1)} m · ${p.formation}`,
                            })
                          }
                          aria-label={`Delete pipe ${p.pipeNumber}`}
                          className={`${rowButton} text-rose-700 hover:border-rose-400`}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                      <OfficeDeletionNote record={p} profiles={profiles} />
                      {canOfficeRestore(superAdmin, readOnly, p) && (
                        <button
                          onClick={() => restore('pipe_record', p.id, `pipe #${p.pipeNumber}`)}
                          aria-label={`Restore pipe ${p.pipeNumber}`}
                          className={`${rowButton} text-emerald-700 hover:border-emerald-400`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {pipes && pipes.length === 0 && (
                <tr>
                  <td colSpan={13} className="p-6 text-center text-muted">
                    No pipes uploaded for this borehole yet. They appear here when the crew’s phone has signal.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <EditPipeModal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        record={editing}
        onSave={async (correction) => {
          if (!editing) return;
          await savePipeCorrection(editing, correction);
          setReloadKey((k) => k + 1);
        }}
        sunlightMode
      />

      <DeleteRecordDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          setActionError(null);
          setReloadKey((k) => k + 1);
        }}
      />

      <ExportPdfDialog
        isOpen={exportingPdf}
        photoCount={photoCount}
        onClose={() => setExportingPdf(false)}
        onExport={exportPdf}
      />

      <section className="px-6 pb-12">
        <h2 className="text-sm font-bold uppercase tracking-wider text-muted mb-2">
          Downtime &amp; events {events ? `(${events.filter((e) => !e.deletedAt).length})` : ''}
        </h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-sunken text-muted text-[11px] uppercase tracking-wider">
              <tr>
                {['When', 'Type', 'Title', 'Depth', 'Duration', 'Downtime', 'Operator', 'Photo', ''].map((h) => (
                  <th key={h} className="text-left p-2.5 font-bold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(events ?? []).map((e) => (
                <tr key={e.id} className={e.deletedAt ? DELETED_ROW : 'hover:bg-sunken'}>
                  <td className="p-2.5 whitespace-nowrap text-xs">
                    {new Date(e.timestamp).toLocaleString()}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{e.type}</td>
                  <td className="p-2.5">
                    {e.title}
                    {fuelCostText(e.details) && (
                      <div className="text-xs text-muted font-semibold mt-0.5">
                        Fuel cost: {fuelCostText(e.details)}
                      </div>
                    )}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{e.depthAtEvent?.toFixed(1)}m</td>
                  <td className="p-2.5 whitespace-nowrap">
                    {isOngoingPause(e) ? (
                      <span className="text-amber-700 font-bold uppercase text-xs">Ongoing</span>
                    ) : e.durationMinutes ? (
                      formatMinutes(e.durationMinutes)
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`p-2.5 font-bold ${e.isNPT ? 'text-rose-700' : 'text-muted'}`}>
                    {e.isNPT ? 'YES' : '—'}
                  </td>
                  <td className="p-2.5 whitespace-nowrap">{e.operator}</td>
                  <td className="p-2.5">
                    <EventPhoto event={e} orgId={orgId} />
                  </td>
                  <td className="p-2.5">
                    <div className="flex items-center justify-end gap-1.5">
                      {canOfficeDelete(superAdmin, readOnly, e) && (
                        <button
                          onClick={() =>
                            setDeleting({
                              kind: 'drilling_event',
                              id: e.id,
                              name: `the event “${e.type}”`,
                              detail: `${new Date(e.timestamp).toLocaleString()} · ${e.title}`,
                            })
                          }
                          aria-label={`Delete event ${e.title || e.type}`}
                          className={`${rowButton} text-rose-700 hover:border-rose-400`}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                      <OfficeDeletionNote record={e} profiles={profiles} />
                      {canOfficeRestore(superAdmin, readOnly, e) && (
                        <button
                          onClick={() => restore('drilling_event', e.id, `the event “${e.type}” (${e.title})`)}
                          aria-label={`Restore event ${e.title || e.type}`}
                          className={`${rowButton} text-emerald-700 hover:border-emerald-400`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {events && events.length === 0 && (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-muted">
                    No events uploaded for this borehole yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** How often an open, visible borehole list is read again. */
const LIST_RELOAD_MS = 60_000;

function BoreholeList({
  orgId,
  orgName,
  readOnly,
  switcher,
  notice,
  onOpen,
  profiles,
  onSignOut,
  onOpenCrew,
}: {
  /** The active organization: the only one whose rows are listed. */
  orgId: string;
  orgName: string;
  /** The subscription has expired: nobody can be added. */
  readOnly: boolean;
  switcher?: React.ReactNode;
  notice?: React.ReactNode;
  onOpen: (b: AdminBorehole) => void;
  profiles: Map<string, Profile>;
  onSignOut: () => void;
  /** Absent for Supervisors: managing accounts stays with Administrators. */
  onOpenCrew?: () => void;
}) {
  const [rows, setRows] = useState<AdminBorehole[] | null>(null);
  const [pauses, setPauses] = useState<Map<string, AdminEvent>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const load = useCallback(() => {
    setBusy(true);
    // A failed pause lookup must not hide the boreholes themselves.
    fetchOngoingPauses(orgId).then(setPauses).catch(() => setPauses(new Map()));
    fetchBoreholes(orgId)
      .then(setRows)
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  }, [orgId]);

  useEffect(load, [load]);

  // An open tab must not go stale (RF-238): the list is read again when the
  // tab regains focus or becomes visible, and every minute while it is
  // visible. Quietly: the rows on screen stay until the new ones arrive, and a
  // read that fails leaves them (and no message) for the next one.
  useEffect(() => {
    let alive = true;
    let reading = false;
    const reload = () => {
      if (reading || document.visibilityState !== 'visible') return;
      reading = true;
      void Promise.allSettled([
        fetchOngoingPauses(orgId).then((p) => alive && setPauses(p)),
        fetchBoreholes(orgId).then((r) => alive && setRows(r)),
      ]).then(() => {
        reading = false;
      });
    };
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      if (timer !== null) clearInterval(timer);
      timer = document.visibilityState === 'visible' ? setInterval(reload, LIST_RELOAD_MS) : null;
    };
    const onVisibility = () => {
      tick();
      reload();
    };
    tick();
    window.addEventListener('focus', reload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      if (timer !== null) clearInterval(timer);
      window.removeEventListener('focus', reload);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [orgId]);

  const filtered = (rows ?? []).filter((b) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [b.name, b.project, b.client, b.rigName, profiles.get(b.createdBy)?.name ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <header className="bg-navy-900 text-white px-6 py-3.5 flex items-center gap-4 flex-wrap shadow-md">
        <h1 className="text-lg">
          <BrandLockup product="Field · Office" className="w-36" productClassName="text-brand-300" />
        </h1>
        <span className="text-sm font-bold text-brand-300">{orgName}</span>
        <span className="text-xs text-slate-300 font-medium">
          Every borehole reported from the field
        </span>
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          {switcher}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-300" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search boreholes"
              placeholder="Search project, client, rig, driller…"
              className="pl-8 pr-3 py-2 rounded-lg bg-white/10 border border-white/15 text-white placeholder:text-slate-400 text-sm w-72 focus:outline-none focus:border-brand-300 focus:ring-2 focus:ring-brand-300/30"
            />
          </div>
          <button
            onClick={load}
            disabled={busy}
            title="Reload"
            className={`p-2 ${onNavy} disabled:opacity-50`}
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          </button>
          {onOpenCrew && (
            <button
              onClick={onOpenCrew}
              className={`flex items-center gap-1.5 px-3 py-2 ${onNavy} text-xs font-bold uppercase`}
            >
              <Users className="w-4 h-4" /> Crew
            </button>
          )}
          <button
            onClick={() => setPasswordOpen((o) => !o)}
            className={`flex items-center gap-1.5 px-3 py-2 ${onNavy} text-xs font-bold uppercase`}
          >
            <KeyRound className="w-4 h-4" /> Password
          </button>
          <button
            onClick={onSignOut}
            className={`flex items-center gap-1.5 px-3 py-2 ${onNavy} text-xs font-bold uppercase`}
          >
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        </div>
      </header>

      {passwordOpen && (
        <div className="m-6 max-w-sm">
          <ChangePassword client={getSupabase()} />
        </div>
      )}

      {error && (
        <div className="m-6 p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-sm font-bold">
          {error}
        </div>
      )}

      {notice && <div className="px-6 pt-6">{notice}</div>}

      <div className="p-6">
        <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-sunken text-muted text-[11px] uppercase tracking-wider">
              <tr>
                {['Borehole', 'Project', 'Client', 'Rig', 'Depth / Target', 'Status', 'Created by', 'Last upload'].map(
                  (h) => (
                    <th key={h} className="text-left p-3 font-bold whitespace-nowrap">
                      {h}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((b) => (
                <tr
                  key={b.id}
                  onClick={() => onOpen(b)}
                  className={`cursor-pointer hover:bg-sunken ${b.deletedAt ? 'line-through opacity-40' : ''}`}
                >
                  <td className="p-3 font-bold">{b.name}</td>
                  <td className="p-3">{b.project}</td>
                  <td className="p-3">{b.client || '—'}</td>
                  <td className="p-3 whitespace-nowrap">{b.rigName}</td>
                  <td className="p-3 whitespace-nowrap">
                    {b.currentDepth.toFixed(1)} / {b.targetDepth} m
                  </td>
                  <td className="p-3 uppercase text-xs font-bold">
                    {pauses.get(b.id) ? <PausedBadge pause={pauses.get(b.id)!} /> : b.status}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    {profiles.get(b.createdBy)?.name ?? '—'}
                  </td>
                  <td className="p-3 whitespace-nowrap text-xs text-muted">
                    {new Date(b.lastReceivedAt).toLocaleString()}
                  </td>
                </tr>
              ))}
              {rows && filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted">
                    {rows.length > 0 ? (
                      'No boreholes match that search.'
                    ) : (
                      // On a phone the table is wider than the screen: the hint stays in view.
                      <div className="sticky left-8 max-w-[calc(100vw-7rem)] md:static md:max-w-none">
                        No boreholes yet. A borehole appears here after a crew creates it in the
                        field app and the phone has signal.
                        {onOpenCrew && !readOnly && (
                          <span className="block mt-1">
                            To add the people who will log pipes, click Crew at the top.
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              )}
              {!rows && !error && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** Invitations waiting for the signed-in person: nothing is shared until they accept. */
function Invitations({
  memberships,
  onAnswer,
}: {
  memberships: Membership[];
  onAnswer: (orgId: string, accept: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invited = memberships.filter((m) => m.status === 'invited');
  if (invited.length === 0) return null;

  const answer = async (orgId: string, accept: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onAnswer(orgId, accept);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {invited.map((m) => (
        <div
          key={m.orgId}
          className="p-3 rounded-lg border border-blue-300 bg-blue-50 text-blue-900 text-sm font-bold flex items-center gap-3 flex-wrap"
        >
          <span>
            You have been invited to join {m.name} as {m.role}.
          </span>
          <button
            onClick={() => answer(m.orgId, true)}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg bg-brand hover:bg-brand-700 text-white text-xs font-bold uppercase disabled:opacity-50"
          >
            Accept
          </button>
          <button
            onClick={() => answer(m.orgId, false)}
            disabled={busy}
            className="px-3 py-1.5 rounded-lg border border-line text-fg text-xs font-bold uppercase disabled:opacity-50"
          >
            Decline
          </button>
          <span className="basis-full text-xs font-semibold text-blue-800">
            A phone still on app version 1.1.7 stops uploading new boreholes once you belong to two
            companies, until the app is updated.
          </span>
        </div>
      ))}
      {error && (
        <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 rounded-lg p-2">
          {error}
        </p>
      )}
    </div>
  );
}

/** Shown instead of any record while no organization is active. */
function OrgGate({
  message,
  choices,
  onChoose,
  invitations,
  onSignOut,
}: {
  message: string;
  choices: Membership[];
  onChoose: (orgId: string) => void;
  invitations?: React.ReactNode;
  onSignOut: () => void;
}) {
  return (
    <div className="min-h-screen bg-canvas text-fg flex items-center justify-center p-6">
      <div className="w-full max-w-md flex flex-col gap-3">
        <h1 className="text-2xl mb-2">
          <BrandLockup product="Field · Office" className="w-52" />
        </h1>
        <p className="text-sm text-muted font-semibold">{message}</p>
        {choices.map((m) => (
          <button
            key={m.orgId}
            onClick={() => onChoose(m.orgId)}
            className="p-3 rounded-lg border border-line bg-surface shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 text-left font-bold"
          >
            {m.name}
            <span className="ml-2 text-xs text-muted font-semibold">{m.role}</span>
          </button>
        ))}
        {invitations}
        <button
          onClick={onSignOut}
          className="self-start flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface border border-line text-xs font-bold uppercase"
        >
          <LogOut className="w-4 h-4" /> Sign out
        </button>
      </div>
    </div>
  );
}

const NO_ORG_MESSAGE = {
  'no-membership':
    'This account does not belong to any company. Ask an Administrator to add you.',
  'invited-only':
    'You have an invitation waiting. Accept it to see that company\'s records.',
  deactivated:
    'Your membership has been deactivated. Ask an Administrator of your company to reactivate it.',
};

export default function AdminApp() {
  const [session, setSession] = useSession();
  const [selected, setSelected] = useState<AdminBorehole | null>(null);
  const [showCrew, setShowCrew] = useState(false);
  const [profiles, setProfiles] = useState<Map<string, Profile>>(new Map());
  // The signed-in person's memberships, as the server returned them.
  const [orgs, setOrgs] = useState<{ userId: string; memberships: Membership[] } | null>(null);
  const [orgError, setOrgError] = useState<string | null>(null);
  // The organization picked in this session; the stored choice is per user.
  const [chosen, setChosen] = useState<string | null>(null);
  const [orgReload, setOrgReload] = useState(0);

  useEffect(() => {
    if (session !== 'in') return;
    let alive = true;
    fetchProfiles().then((p) => alive && setProfiles(p)).catch(() => {});
    (async () => {
      try {
        const s = await getSession();
        if (!s) throw new Error('Your session has expired - sign in again');
        const memberships = await saas.fetchMyOrganizations();
        if (!alive) return;
        setOrgs({ userId: s.user.id, memberships });
        setOrgError(null);
      } catch (e) {
        if (alive) setOrgError(e instanceof Error ? e.message : String(e));
      }
    })();
    // A result that arrives after sign-out must not reach the next person.
    return () => {
      alive = false;
    };
  }, [session, orgReload]);

  // A refusal means the role or membership changed since sign-in: read them again.
  useEffect(() => {
    const reload = () => setOrgReload((k) => k + 1);
    window.addEventListener(FORBIDDEN_EVENT, reload);
    return () => window.removeEventListener(FORBIDDEN_EVENT, reload);
  }, []);

  const leave = async () => {
    await signOut();
    setOrgs(null);
    setOrgError(null);
    setChosen(null);
    setSelected(null);
    setShowCrew(false);
    setProfiles(new Map());
    setSession('out');
  };

  if (session === 'checking') {
    return <div className="min-h-screen bg-canvas text-muted grid place-items-center">Loading…</div>;
  }
  if (session === 'out') return <SignIn onIn={() => setSession('in')} />;

  if (!orgs) {
    return orgError ? (
      <OrgGate message={orgError} choices={[]} onChoose={() => {}} onSignOut={leave} />
    ) : (
      <div className="min-h-screen bg-canvas text-muted grid place-items-center">Loading…</div>
    );
  }

  const resolved = resolveActiveOrg(
    orgs.memberships,
    chosen ?? rememberedOrg(localStorage, orgs.userId)
  );
  const active = orgs.memberships.filter((m) => m.status === 'active');
  const current =
    resolved.kind === 'active' ? active.find((m) => m.orgId === resolved.orgId) : undefined;

  const choose = (orgId: string) => {
    if (!mayActivate(orgId, orgs.memberships)) return;
    rememberOrg(localStorage, orgs.userId, orgId);
    setChosen(orgId);
    setSelected(null);
    setShowCrew(false);
    setOrgReload((k) => k + 1);
  };

  const invitations = (
    <Invitations
      memberships={orgs.memberships}
      onAnswer={async (orgId, accept) => {
        // Accepting must not move the person out of the organization on screen.
        if (current) setChosen(current.orgId);
        await (accept ? saas.acceptMembership(orgId) : saas.declineMembership(orgId));
        setOrgReload((k) => k + 1);
      }}
    />
  );

  if (!current) {
    return (
      <OrgGate
        message={
          resolved.kind === 'none' ? NO_ORG_MESSAGE[resolved.reason] : 'Choose a company.'
        }
        choices={resolved.kind === 'choose' ? active : []}
        onChoose={choose}
        invitations={invitations}
        onSignOut={leave}
      />
    );
  }

  const subscription = subscriptionNotice(current.access, current.endsAt, Date.now());
  if (subscription === 'inactive') {
    return (
      <OrgGate
        message="This company's subscription is not active."
        choices={active.filter((m) => m.orgId !== current.orgId)}
        onChoose={choose}
        invitations={invitations}
        onSignOut={leave}
      />
    );
  }
  const readOnly = subscription === 'expired';

  const me: Me = { id: orgs.userId, role: current.role };
  const invited = orgs.memberships.some((m) => m.status === 'invited');

  if (showCrew && me.role === 'Administrator') {
    return (
      <CrewView
        key={current.orgId}
        orgId={current.orgId}
        orgName={current.name}
        readOnly={readOnly}
        onBack={() => setShowCrew(false)}
      />
    );
  }

  if (selected) {
    return (
      <BoreholeDetail
        borehole={selected}
        orgId={current.orgId}
        readOnly={readOnly}
        profiles={profiles}
        me={me}
        onBack={() => setSelected(null)}
      />
    );
  }
  return (
    <BoreholeList
      key={current.orgId}
      orgId={current.orgId}
      orgName={current.name}
      readOnly={readOnly}
      switcher={
        active.length > 1 && (
          <select
            aria-label="Company"
            value={current.orgId}
            onChange={(e) => choose(e.target.value)}
            className={`px-3 py-2 ${onNavy} text-sm font-bold [&>option]:text-ink`}
          >
            {active.map((m) => (
              <option key={m.orgId} value={m.orgId}>
                {m.name}
              </option>
            ))}
          </select>
        )
      }
      notice={
        (subscription || invited) && (
          <>
            {subscription && (
              <div className="mb-3 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm font-bold">
                {subscription === 'grace'
                  ? `This company's subscription ended on ${new Date(current.endsAt!).toLocaleDateString()}. Renew it to keep access.`
                  : "This company's subscription has expired. Records can be read and exported, but not changed."}
              </div>
            )}
            {invited && invitations}
          </>
        )
      }
      profiles={profiles}
      onOpen={setSelected}
      onOpenCrew={me.role === 'Administrator' ? () => setShowCrew(true) : undefined}
      onSignOut={leave}
    />
  );
}
