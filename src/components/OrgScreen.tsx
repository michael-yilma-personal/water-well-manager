/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import type { Membership } from '../saas/api';
import { BrandLockup } from '../ui/Brand';

// The same wording as the dashboard's, so support hears one description.
export const NO_ORG_MESSAGE = {
  'no-membership':
    'This account does not belong to any organization. Ask an Administrator to add you.',
  'invited-only':
    "You have an invitation waiting. Accept it to see that organization's records.",
  deactivated:
    'Your membership has been deactivated. Ask an Administrator of your organization to restore it.',
};

/**
 * Shown instead of the rig screens while no organization is active: either the
 * person has several and must choose, or has none and is told why.
 */
export function OrgScreen({
  message,
  memberships,
  onChoose,
  onAnswer,
  onSignOut,
  pendingCount,
  heldForSubscription,
}: {
  message: string;
  memberships: Membership[];
  /** Null when done; otherwise why not ('' when there is nothing to say). */
  onChoose: (orgId: string) => Promise<string | null>;
  onAnswer: (orgId: string, accept: boolean) => Promise<void>;
  onSignOut: () => void;
  /** Unsent work. Signing out is refused while any remains. */
  pendingCount: number;
  /** The unsent work waits for the subscription, not for signal. */
  heldForSubscription?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="strata-bg min-h-screen bg-canvas text-fg flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-sm flex flex-col gap-3">
        <h1 className="text-2xl mb-2">
          <BrandLockup product="Field" className="w-52" />
        </h1>
        <p className="text-sm text-muted font-semibold">{message}</p>

        {memberships
          .filter((m) => m.status === 'active')
          .map((m) => (
            <button
              key={m.orgId}
              type="button"
              onClick={async () => setError(await onChoose(m.orgId))}
              className="p-3 min-h-[48px] rounded-xl border border-line bg-surface shadow-sm hover:border-brand-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 text-left font-bold"
            >
              {m.name}
              <span className="ml-2 text-xs text-muted font-semibold">{m.role}</span>
            </button>
          ))}

        {memberships
          .filter((m) => m.status === 'invited')
          .map((m) => (
            <div
              key={m.orgId}
              className="p-3 rounded-xl border border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-200 text-sm font-bold flex items-center gap-3 flex-wrap"
            >
              <span>
                You have been invited to join {m.name} as {m.role}.
              </span>
              <button
                type="button"
                onClick={() => answer(m.orgId, true)}
                disabled={busy}
                className="px-3 py-1.5 min-h-[44px] rounded-lg bg-brand hover:bg-brand-700 text-white text-xs font-bold uppercase disabled:opacity-50"
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => answer(m.orgId, false)}
                disabled={busy}
                className="px-3 py-1.5 min-h-[44px] rounded-lg border border-current/40 text-xs font-bold uppercase disabled:opacity-50"
              >
                Decline
              </button>
            </div>
          ))}

        {error && (
          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 dark:text-rose-300 dark:bg-rose-500/10 dark:border-rose-500/30 rounded-lg p-2">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={onSignOut}
          disabled={pendingCount > 0}
          className="self-start flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-surface border border-line hover:border-brand-400 text-xs font-bold uppercase disabled:opacity-50"
        >
          <LogOut className="w-4 h-4" /> Sign out
        </button>
        {pendingCount > 0 && (
          <p className="text-[11px] text-muted font-semibold">
            {pendingCount} record(s){' '}
            {heldForSubscription
              ? 'are kept on this phone until the subscription is renewed.'
              : 'still uploading. They are kept on this phone.'}
          </p>
        )}
      </div>
    </div>
  );
}
