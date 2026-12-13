/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What to do when an organization is about to become the one a device works
 * for.
 *
 * A device holds one organization's records at a time, so leaving another one
 * - or settling the first while the device may hold several's - clears it.
 * Clearing follows the rules of signing out, and this function is the only
 * place they are decided: never unless the person chose it, never while work
 * is unsent, and over parked work only once they have agreed.
 */
export type Activation =
  | 'activate'
  | 'activate-and-clear'
  | 'confirm-then-clear'
  | 'refuse-pending'
  | 'ignore';

export function decideActivation(input: {
  cachedOrgId: string | null;
  targetOrgId: string;
  /** The account's active memberships. */
  activeCount: number;
  /** Boreholes, pending or parked work on the device. */
  deviceHoldsData: boolean;
  pending: number;
  parked: number;
  /** The person picked it (organization screen or Settings). */
  chosen: boolean;
}): Activation {
  const mustClear =
    input.cachedOrgId !== null
      ? input.cachedOrgId !== input.targetOrgId
      : input.activeCount > 1 && input.deviceHoldsData;
  if (!mustClear) return 'activate';
  if (!input.chosen) return 'ignore';
  if (input.pending > 0) return 'refuse-pending';
  if (input.parked > 0) return 'confirm-then-clear';
  return 'activate-and-clear';
}

/**
 * Whether signing out is offered, and what it costs (RF-231).
 *
 * Work that is only waiting, for a connection or for the subscription, blocks:
 * it can still be uploaded, and clearing the phone would destroy it. Work that
 * this account can never upload does not block: parked work, and everything
 * unsent once the account has lost its membership of the device's organization
 * or its session is gone for good. That work is discarded, and the person is
 * told how many records before agreeing.
 */
export function decideSignOut(input: {
  pending: number;
  parked: number;
  /** The account no longer has an active membership of the device's organization. */
  membershipLost: boolean;
  /** The device is linked but holds no session (RF-130). */
  sessionGone: boolean;
}): { kind: 'refuse'; waiting: number } | { kind: 'discard'; count: number } | { kind: 'allow' } {
  const unsendable = input.membershipLost || input.sessionGone;
  if (input.pending > 0 && !unsendable) return { kind: 'refuse', waiting: input.pending };
  const count = input.parked + (unsendable ? input.pending : 0);
  return count > 0 ? { kind: 'discard', count } : { kind: 'allow' };
}

/**
 * Sign out, decided after the membership was read again (RF-245).
 *
 * The person asked to sign out while the device said the membership was lost.
 * If the read made at that moment finds it active again, the records on the
 * phone can upload after all: nothing is discarded and nobody is signed out
 * ('restored', with how many records are now being uploaded). With nothing
 * unsent there is nothing to protect and the sign-out goes ahead. In every
 * other case the answer is `decideSignOut`'s, on the membership as it is now.
 *
 * `pending` and `parked` are the counts at the time of the decision; whether
 * parked work was re-armed in between does not change the answer.
 */
export function decideSignOutAfterReread(input: {
  pending: number;
  parked: number;
  /** The membership was lost when Sign out was pressed. */
  wasLost: boolean;
  /** It is lost now: after the read, or as before when it could not be read. */
  isLost: boolean;
  sessionGone: boolean;
}): { kind: 'restored'; uploading: number } | ReturnType<typeof decideSignOut> {
  const unsent = input.pending + input.parked;
  if (input.wasLost && !input.isLost && !input.sessionGone && unsent > 0) {
    return { kind: 'restored', uploading: unsent };
  }
  return decideSignOut({
    pending: input.pending,
    parked: input.parked,
    membershipLost: input.isLost,
    sessionGone: input.sessionGone,
  });
}

/**
 * What to tell the person when `decideSignOutAfterReread` answers 'restored'.
 * `heldForSubscription`: the organization's subscription is not active, so the
 * records wait for its renewal instead of uploading now.
 */
export function membershipRestoredNotice(
  orgName: string | null | undefined,
  uploading: number,
  heldForSubscription = false
): string {
  const org = orgName || 'the organization this phone is linked to';
  const what = heldForSubscription
    ? 'are kept until the subscription is renewed'
    : 'are being uploaded';
  return `Your membership of ${org} is active again. ${uploading} record(s) on this phone ${what}. You are still signed in and nothing was discarded.`;
}

/**
 * What to tell a person who picks another organization while unsent work
 * blocks the change. Ordinarily the work is on its way, or held until the
 * subscription is renewed. Once the membership is lost it never uploads, and
 * waiting is no way out (RF-248): signing out is.
 */
export function pendingBlocksSwitchText(
  pending: number,
  state: { membershipLost: boolean; heldForSubscription: boolean }
): string {
  if (state.membershipLost) {
    return `${pending} record(s) on this phone cannot be uploaded by this account. To work for another organization, sign out (you can export the records to Excel first) and sign in again.`;
  }
  return state.heldForSubscription
    ? `${pending} record(s) are kept on this phone until the subscription is renewed.`
    : `${pending} record(s) still uploading. Wait until they are sent.`;
}

/**
 * What to tell a person whose device is linked to an organization the account
 * no longer works for: the reason, and how many records on the device cannot
 * be uploaded (left out when there are none).
 */
export function lostMembershipNotice(
  reason: 'removed' | 'deactivated',
  orgName: string | null | undefined,
  unsent: number
): string {
  const org = orgName || 'the organization this phone is linked to';
  const why =
    reason === 'deactivated'
      ? `Your membership of ${org} has been deactivated. Ask an Administrator of your organization to restore it.`
      : `This account is no longer a member of ${org}, or that organization no longer exists.`;
  if (!(unsent > 0)) return why;
  return `${why} ${unsent} record(s) on this phone cannot be uploaded. Sign out to discard them; you can export them to Excel first.`;
}
