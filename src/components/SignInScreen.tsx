/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { LogIn, WifiOff } from 'lucide-react';
import { signIn } from '../services/auth';
import { getOutbox } from '../services/storage';
import { getSupabase, isSupabaseConfigured } from '../services/supabaseClient';
import { ForgotPassword } from '../saas/PasswordForms';
import { BrandLockup } from '../ui/Brand';

// A reset link opens the dashboard's page (D5-2): this phone cannot receive it.
const dashboardUrl = () => import.meta.env.VITE_DASHBOARD_URL || new URL('admin.html', window.location.href).href;

/**
 * One-time device provisioning.
 *
 * Shown only until a session exists on the device. After that the driller is
 * never asked again, because a rig with no signal cannot complete a sign-in and
 * a login wall there would stop work entirely.
 */
export function SignInScreen({
  onSignedIn,
  onSkip,
}: {
  /** May reject: linking is not finished until this has settled. */
  onSignedIn: (previousId: string | null) => void | Promise<void>;
  onSkip: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const configured = isSupabaseConfigured();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const outbox = getOutbox();
      const { previousId } = await signIn(
        email.trim(),
        password,
        outbox.depth() + outbox.parked().length > 0
      );
      await onSignedIn(previousId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="strata-bg min-h-screen bg-canvas text-fg flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl mb-4">
          <BrandLockup product="Field" className="w-60" />
        </h1>
        <p className="text-sm text-muted font-medium mb-6">
          Sign in once to link this device to your rig. You will not be asked
          again, and the app keeps working with no signal.
        </p>

        {!configured && (
          <div className="mb-4 p-3 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 text-xs font-bold">
            This build has no Supabase project configured. Data will stay on
            this device only.
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="type-label text-[11px] font-semibold uppercase text-muted">
            Email
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full p-3 min-h-[48px] rounded-lg border border-line bg-surface text-fg font-semibold text-base shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
            />
          </label>

          <label className="type-label text-[11px] font-semibold uppercase text-muted">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full p-3 min-h-[48px] rounded-lg border border-line bg-surface text-fg font-semibold text-base shadow-sm focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
            />
          </label>

          {error && (
            <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 dark:text-rose-300 dark:bg-rose-500/10 dark:border-rose-500/30 rounded-lg p-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !configured}
            className="mt-2 w-full py-3.5 min-h-[48px] rounded-xl bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider text-base shadow-sm active:translate-y-px disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <LogIn className="w-5 h-5" />
            {busy ? 'Linking device…' : 'Link this device'}
          </button>
        </form>
        {configured && (
          <div className="mt-3 flex flex-col">
            <ForgotPassword client={getSupabase()} redirectTo={dashboardUrl()} />
          </div>
        )}

        <button
          type="button"
          onClick={onSkip}
          className="mt-4 w-full py-3 min-h-[48px] rounded-xl border border-line bg-surface/70 text-fg hover:border-brand-400 font-bold uppercase tracking-wider text-xs flex items-center justify-center gap-2"
        >
          <WifiOff className="w-4 h-4" />
          Work offline for now
        </button>
        <p className="mt-2 text-[11px] text-muted font-medium text-center">
          Records are kept on the device and upload once this device is linked.
        </p>
      </div>
    </div>
  );
}
