/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Append-only queue of mutations waiting to reach the server.
 *
 * A rig phone may be offline for days, so writes never touch the network on the
 * UI path: they land in localStorage and are enqueued here. A worker drains the
 * queue whenever connectivity returns.
 *
 * Two properties matter more than throughput:
 *
 *  - **Nothing is discarded.** An operation that keeps failing is parked with
 *    its payload intact, never dropped. Losing a borehole log is worse than
 *    surfacing an error.
 *  - **No head-of-line blocking.** A 300KB photo failing on a bad connection
 *    must not hold up the 2KB pipe records behind it, so each item carries its
 *    own attempt count and backoff.
 */

import { getCachedOrgId } from './auth';

const STORAGE_KEY = 'wwdm_outbox';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Give up retrying automatically after this many failures and park the item. */
export const MAX_ATTEMPTS = 8;

const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 6 * 3600 * 1000; // 6 hours

export type OutboxOp = 'upsert' | 'delete' | 'upload';

export type OutboxEntity =
  | 'borehole'
  | 'pipeRecord'
  | 'event'
  | 'shiftLog'
  | 'photo';

export interface OutboxItem {
  /** Identifier of the operation itself, distinct from the record it carries. */
  id: string;
  op: OutboxOp;
  entity: OutboxEntity;
  /** UUID of the record being sent; the server upserts on this. */
  entityId: string;
  payload: unknown;
  attempts: number;
  lastError?: string;
  enqueuedAt: string;
  /** Epoch ms before which this item should not be retried. */
  nextAttemptAt: number;
  /** Exhausted its retries; held for recovery rather than deleted. */
  parked?: boolean;
  /**
   * The organization the work was captured in. Set once at enqueue and never
   * changed; absent on items queued by a build that knew no organizations.
   */
  orgId?: string;
  /** Parked because the server refused it for permission (RF-257). */
  refusal?: 'permission';
  /** Already given its one automatic second try after such a refusal. */
  rearmed?: boolean;
}

export type OutboxTransport = (item: OutboxItem) => Promise<void>;

/**
 * A failure that retrying cannot fix - the row belongs to another user, or it
 * violates a constraint. Backing off for days before surfacing it just delays
 * the moment someone can act, so these park on the first attempt.
 */
export class PermanentSyncError extends Error {
  readonly permanent = true;
  constructor(message: string) {
    super(message);
    this.name = 'PermanentSyncError';
  }
}

/**
 * The server refused the write for permission. Permanent like any other, but
 * told apart: a membership found active right after it earns the item one
 * more try (RF-257).
 */
export class PermissionRefusedError extends PermanentSyncError {
  readonly permission = true;
}

/**
 * Nothing was sent: the device has no session. Not counted as an attempt
 * (RF-125), or a device waiting for a sign-in would give up on its queue.
 */
export class NoSessionError extends Error {}

/**
 * The organization's subscription refused the work. It is held like work
 * waiting for a session: never counted, backed off or parked, so it uploads
 * after renewal.
 */
export class SubscriptionHeldError extends Error {}

function isPermanent(err: unknown): boolean {
  return (err as { permanent?: boolean } | null)?.permanent === true;
}

function isPermissionRefusal(err: unknown): boolean {
  return (err as { permission?: boolean } | null)?.permission === true;
}

/**
 * The records this device has worked on since a moment: those unsent at that
 * moment and every one queued after it, whether or not it has been sent since.
 */
export interface OutboxWatch {
  /** Ids of those records (the records', not the operations'). */
  ids(): Set<string>;
  /** Stop recording. The ids seen so far stay readable. */
  stop(): void;
}

export interface DrainResult {
  sent: number;
  failed: number;
  parked: number;
}

function newId(): string {
  // Available in browsers, the Android WebView (https://localhost is a secure
  // context), and Node 19+.
  return crypto.randomUUID();
}

/** Demo seed rows are identical on every install and must never reach the server. */
function isDemoPayload(payload: unknown): boolean {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as { isDemo?: unknown }).isDemo === true
  );
}

/**
 * What the device holds now for a record, in the shape storage passes to
 * `enqueue` for an upsert of it; undefined when the device no longer holds
 * the record. Given by storage: the queue does not read records itself.
 */
export type CurrentPayload = (entity: OutboxEntity, entityId: string) => unknown | undefined;

export interface OutboxOptions {
  /** Used only to tidy a queue stored with two upserts of one record (RF-261). */
  currentPayload?: CurrentPayload;
}

/** An item's `enqueuedAt` as text that can always be compared (RF-262). */
function stamp(item: OutboxItem): string {
  const at: unknown = item.enqueuedAt;
  if (typeof at === 'string') return at;
  try {
    return String(at);
  } catch {
    return '';
  }
}

export class Outbox {
  private items: OutboxItem[];
  private listeners = new Set<() => void>();
  private watches = new Set<Set<string>>();
  /** Operation id -> how many times its payload was replaced while queued. */
  private edits = new Map<string, number>();

  private currentPayload?: CurrentPayload;

  constructor(options: OutboxOptions = {}) {
    this.currentPayload = options.currentPayload;
    this.items = this.read();
    // A queue stored by an earlier build may hold two upserts of one record.
    // Neither the tidying nor its write may stop the app from opening.
    try {
      if (this.collapseUpserts()) this.write();
    } catch {
      // Stored as it was; tidied again at the next load.
    }
  }

  /**
   * Leave one upsert per record (RF-258), for a queue stored with two by an
   * earlier build, at the position of the oldest so a parent stays ahead of
   * its children. An older payload sent after a newer one would be the state
   * the server ends on.
   *
   * The survivor carries what the device holds for the record now (RF-261):
   * earlier builds folded an edit into the first live upsert without moving
   * its `enqueuedAt`, so the stored order does not say which payload is the
   * newest. Without a resolver, or for a record the device no longer holds,
   * it is the newest by `enqueuedAt` (the later in the queue when equal).
   * When any of them was live the survivor is live, with the attempts and
   * backoff of the live one; otherwise it stays parked with its own marks.
   *
   * Returns whether anything was removed. Never throws (RF-262): the queue
   * is changed only once everything that could fail has been worked out.
   */
  private collapseUpserts(): boolean {
    try {
      const newest = new Map<string, OutboxItem>();
      /** The live upsert of a record that has more than one (the newest live). */
      const live = new Map<string, OutboxItem>();
      const doubled = new Set<string>();
      for (const item of this.items) {
        if (item?.op !== 'upsert') continue;
        const key = `${item.entity}:${item.entityId}`;
        const held = newest.get(key);
        if (held) doubled.add(key);
        if (!held || stamp(item) >= stamp(held)) newest.set(key, item);
        if (!item.parked) {
          const heldLive = live.get(key);
          if (!heldLive || stamp(item) >= stamp(heldLive)) live.set(key, item);
        }
      }
      if (doubled.size === 0) return false;

      /** What the device holds now, for the records that had more than one. */
      const current = new Map<string, unknown>();
      for (const key of doubled) {
        const survivor = newest.get(key) as OutboxItem;
        const payload = this.resolveCurrent(survivor);
        if (payload !== undefined) current.set(key, payload);
      }

      const placed = new Set<string>();
      const kept: OutboxItem[] = [];
      for (const item of this.items) {
        if (item?.op !== 'upsert') {
          kept.push(item);
          continue;
        }
        const key = `${item.entity}:${item.entityId}`;
        if (placed.has(key)) continue;
        placed.add(key);
        kept.push(newest.get(key) as OutboxItem);
      }

      // Nothing below can fail.
      for (const key of doubled) {
        const survivor = newest.get(key) as OutboxItem;
        const liveOne = live.get(key);
        if (survivor.parked && liveOne) {
          delete survivor.parked;
          delete survivor.refusal;
          survivor.attempts = liveOne.attempts;
          survivor.nextAttemptAt = liveOne.nextAttemptAt;
        }
        if (current.has(key)) survivor.payload = current.get(key);
      }
      this.items = kept;
      return true;
    } catch {
      return false;
    }
  }

  /** The record as the device holds it now; undefined when that is not known. */
  private resolveCurrent(item: OutboxItem): unknown {
    if (!this.currentPayload) return undefined;
    try {
      const payload = this.currentPayload(item.entity, item.entityId);
      if (payload === undefined || payload === null || isDemoPayload(payload)) return undefined;
      return payload;
    } catch {
      return undefined;
    }
  }

  /**
   * Notified whenever work is added.
   *
   * Without this the queue only drained on a network change, an app resume, or
   * a manual tap - so a device that was already online when the driller started
   * logging would accumulate records all day and upload none of them.
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // A misbehaving listener must not break the write path.
      }
    }
  }

  private read(): OutboxItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as OutboxItem[]) : [];
    } catch {
      // A corrupt queue must not brick the app; better to lose the queue than
      // to prevent the driller from logging anything at all.
      return [];
    }
  }

  private write(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.items));
  }

  /**
   * Queue a mutation. Returns the stored item, or null when the write was
   * deliberately not queued (demo data).
   */
  enqueue(
    op: OutboxOp,
    entity: OutboxEntity,
    entityId: string,
    payload: unknown
  ): OutboxItem | null {
    if (isDemoPayload(payload)) return null;

    // The server's primary keys are uuid columns, so a hand-rolled id shaped
    // like `bh-1786022504143` is rejected outright and the record - plus
    // everything referencing it - can never sync. Catching it here turns a
    // silent, permanent sync failure into an obvious one at the point of the
    // mistake.
    if (!UUID_RE.test(entityId)) {
      console.error(
        `[outbox] refusing to queue ${entity} with non-uuid id "${entityId}". ` +
          `Use createRecordId(); the server will not accept this.`
      );
      return null;
    }

    for (const seen of this.watches) seen.add(entityId);

    if (op === 'delete') {
      // A record deleted before its upsert went out has nothing worth sending
      // first; uploading state we are about to retract wastes a metered
      // connection. The delete itself is still queued, because an earlier drain
      // may already have delivered the record - and a soft delete is idempotent
      // either way.
      this.items = this.items.filter(
        (i) => !(i.entity === entity && i.entityId === entityId && i.op === 'upsert')
      );
    } else if (op === 'upsert') {
      // Only the final state of a record matters to an upsert, so collapse
      // repeated edits into the existing queue slot and keep its position.
      const at = this.items.findIndex(
        (i) => i.entity === entity && i.entityId === entityId && i.op === 'upsert'
      );
      const existing = at === -1 ? undefined : this.items[at];
      if (existing?.parked) {
        // A parked upsert is superseded (RF-258): this payload is new work
        // and goes out by itself, from the parked one's place so a parent
        // stays ahead of its children. Left parked beside a second slot, the
        // older payload could be sent after the newer one; kept parked with
        // this payload, a borehole would no longer heal when its next pipe
        // is saved. The organization is the one the record was captured in.
        const superseding: OutboxItem = {
          id: newId(),
          op,
          entity,
          entityId,
          payload,
          attempts: 0,
          enqueuedAt: new Date().toISOString(),
          nextAttemptAt: 0,
        };
        if (existing.orgId) superseding.orgId = existing.orgId;
        this.edits.delete(existing.id);
        this.items[at] = superseding;
        this.write();
        this.notify();
        return superseding;
      }
      if (existing) {
        existing.payload = payload;
        // Told to a send of this item that may be on the wire (RF-252).
        this.edits.set(existing.id, (this.edits.get(existing.id) ?? 0) + 1);
        this.write();
        this.notify();
        return existing;
      }
    }

    const item: OutboxItem = {
      id: newId(),
      op,
      entity,
      entityId,
      payload,
      attempts: 0,
      enqueuedAt: new Date().toISOString(),
      nextAttemptAt: 0,
    };
    const orgId = getCachedOrgId();
    if (orgId) item.orgId = orgId;
    this.items.push(item);
    this.write();
    this.notify();
    return item;
  }

  /**
   * Start recording which records this device works on (RF-234).
   *
   * A download asked for before an upload finished brings the row as the
   * server had it, and by the time it answers the queue may be empty: nothing
   * would then say that the device's copy is the newer one. The watch does. It
   * starts with every record unsent now (pending or parked) and adds each one
   * queued until `stop()`, sent or not. Kept in memory only: a download does
   * not outlive the page that asked for it.
   */
  watch(): OutboxWatch {
    const seen = new Set(this.items.map((i) => i.entityId));
    this.watches.add(seen);
    return {
      ids: () => new Set(seen),
      stop: () => void this.watches.delete(seen),
    };
  }

  /**
   * Remove every operation, pending or parked, that `match` accepts; returns
   * how many went. For work whose record was removed from this device for
   * good (RF-232). Listeners are told, so the badge follows at once.
   */
  discardWhere(match: (item: OutboxItem) => boolean): number {
    const kept = this.items.filter((item) => !match(item));
    const removed = this.items.length - kept.length;
    if (removed === 0) return 0;
    this.items = kept;
    this.write();
    this.notify();
    return removed;
  }

  /** Operations still waiting to be sent, oldest first. Excludes parked work. */
  pending(): OutboxItem[] {
    return this.items.filter((i) => !i.parked);
  }

  /** Count shown in the header's offline badge. */
  depth(): number {
    return this.pending().length;
  }

  /** Operations that exhausted their retries and need attention. */
  parked(): OutboxItem[] {
    return this.items.filter((i) => i.parked);
  }

  /**
   * Throw away work that was given up on, keeping everything still retryable.
   *
   * Only for handing the phone to another driller. A parked record cannot be
   * uploaded by this account - that is what parked it - and carrying it into
   * the next session would credit this driller's work to whoever signs in
   * next, since created_by is stamped when a record drains rather than when it
   * was logged.
   */
  discardParked(): void {
    this.items = this.items.filter((item) => !item.parked);
    this.write();
  }

  /** Re-arm parked work, e.g. after the user fixes a server-side problem. */
  retryParked(): void {
    this.collapseUpserts();
    for (const item of this.items) {
      if (item.parked) {
        item.parked = false;
        item.attempts = 0;
        item.nextAttemptAt = 0;
      }
    }
    this.write();
  }

  /**
   * Give work parked by a permission refusal its one automatic second try
   * (RF-257): for when the account's membership is found active right after
   * the refusal. Returns how many were re-armed. An item is re-armed this way
   * once only; refused again, it stays parked until someone asks
   * (`retryParked`).
   */
  rearmPermissionRefused(): number {
    let rearmed = 0;
    const collapsed = this.collapseUpserts();
    for (const item of this.items) {
      if (!item.parked || item.refusal !== 'permission' || item.rearmed) continue;
      item.parked = false;
      item.attempts = 0;
      item.nextAttemptAt = 0;
      item.rearmed = true;
      delete item.refusal;
      rearmed++;
    }
    if (rearmed > 0 || collapsed) this.write();
    return rearmed;
  }

  /**
   * Attempt every item whose backoff has elapsed, oldest first.
   *
   * Each item is attempted independently: one failure does not abort the drain,
   * which is what keeps a stuck photo from blocking the rest of the queue.
   */
  async drain(transport: OutboxTransport, now: number = Date.now()): Promise<DrainResult> {
    const result: DrainResult = { sent: 0, failed: 0, parked: 0 };
    const due = this.items.filter((i) => !i.parked && i.nextAttemptAt <= now);

    for (const item of due) {
      // The list was taken before the first send. Work removed from the queue
      // since (a project deleted, the device cleared) must not go out with
      // this round (RF-243); the item on the wire at that moment may complete.
      if (!this.items.some((i) => i.id === item.id)) continue;
      try {
        // An upsert queued for this record while it is on the wire is folded
        // into this same slot: what was just delivered is then not its last
        // state, and it goes again before the slot is given up (RF-252).
        // Not when the item was discarded meanwhile (RF-243).
        let edited: boolean;
        do {
          const before = this.edits.get(item.id);
          await transport(item);
          edited =
            this.edits.get(item.id) !== before && this.items.some((i) => i.id === item.id);
        } while (edited);
        this.items = this.items.filter((i) => i.id !== item.id);
        this.edits.delete(item.id);
        result.sent++;
      } catch (err) {
        item.lastError = err instanceof Error ? err.message : String(err);
        // The subscription refuses everything behind it too, and a record sent
        // without its held borehole would be refused for good: stop here.
        if (err instanceof SubscriptionHeldError) break;
        result.failed++;
        if (err instanceof NoSessionError) continue;
        item.attempts++;
        if (isPermanent(err) || item.attempts >= MAX_ATTEMPTS) {
          item.parked = true;
          if (isPermissionRefusal(err)) item.refusal = 'permission';
          else delete item.refusal;
          result.parked++;
        } else {
          item.nextAttemptAt = now + backoffFor(item.attempts);
        }
      }
    }

    // Counts of edits are only of use while their item is queued.
    for (const id of this.edits.keys()) {
      if (!this.items.some((i) => i.id === id)) this.edits.delete(id);
    }
    this.write();
    return result;
  }

  /** Test/debug helper. */
  clear(): void {
    this.items = [];
    this.write();
  }
}

function backoffFor(attempts: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS);
}
