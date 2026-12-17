/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useReducer, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ActivePipeTimer,
  AppSettings,
  Borehole,
  DrillingEvent,
  EventType,
  PipePause,
  PipeRecord,
  User,
  CANNOT_LOG_FIELD_DATA,
  canLogFieldData,
} from './types';
import { DrillingStorage, SAMPLE_USERS, createRecordId } from './services/storage';
import { effectiveDepth } from './services/depth';
import { App as CapacitorApp } from '@capacitor/app';
import { Header } from './components/Header';
import { BottomNav, NavTab } from './components/BottomNav';
import { RigControlView } from './components/views/RigControlView';
import { PipeLogView } from './components/views/PipeLogView';
import { NPTView } from './components/views/NPTView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { EndPipeModal } from './components/modals/EndPipeModal';
import { EventModal } from './components/modals/EventModal';
import { NewBoreholeModal } from './components/modals/NewBoreholeModal';
import { SettingsModal, SignOutRow, confirmDiscard } from './components/modals/SettingsModal';
import { PausePipeModal } from './components/modals/PausePipeModal';
import { EditPipeModal } from './components/modals/EditPipeModal';
import { applyCorrection, type PipeCorrection } from './services/pipeCorrection';
import {
  drillingSeconds,
  isPaused,
  openPause,
  pauseTimer,
  resumeTimer,
} from './services/pipePause';
import {
  generateShiftReportPDF,
  generateBoreholeExcelReport,
} from './utils/reports';
import { playAlertSound, setFeedback, triggerVibration } from './utils/audio';
import { useAndroidBackButton } from './utils/useAndroidBackButton';
import { getOutbox } from './services/storage';
import { SyncWorker } from './services/syncWorker';
import { createSupabaseTransport } from './services/syncTransport';
import { createPullRunner, createSupabasePull } from './services/pullTransport';
import { createCompositeTransport, createPhotoTransport } from './services/photoTransport';
import { getSupabase, isSupabaseConfigured } from './services/supabaseClient';
import {
  getCachedAccess,
  getCachedMembershipLost,
  getCachedOrgId,
  getCachedOrgName,
  getCachedUserId,
  getLinkedStanding,
  getCurrentUserId,
  getSession,
  isProvisioned,
  sessionLost,
  fetchMyProfile,
  setCachedAccess,
  setCachedMembershipLost,
  setCachedOrgId,
  signOut,
  undoSignIn,
} from './services/auth';
import { saas } from './services/saas';
import {
  decideActivation,
  decideSignOut,
  decideSignOutAfterReread,
  lostMembershipNotice,
  membershipRestoredNotice,
  pendingBlocksSwitchText,
} from './services/orgSwitch';
import type { Membership } from './saas/api';
import {
  invitationsToOffer,
  linkedMembership,
  mayActivate,
  rememberOrg,
  rememberedOrg,
  resolveActiveOrg,
  subscriptionNotice,
} from './saas/orgContext';
import { SignInScreen } from './components/SignInScreen';
import { NO_ORG_MESSAGE, OrgScreen } from './components/OrgScreen';
import { SPRING_DEFAULT, CROSSFADE } from './ui/springs';
import { askConfirm, confirmStore, notify } from './saas/confirm';
import { useReducedMotion } from './ui/prefs';
import { BrandLockup } from './ui/Brand';

/** Unsent work on this phone waits for the subscription, as last read. */
const heldForSubscription = () => (getCachedAccess() ?? 'full') !== 'full';

/** Nothing known stands between this phone's work and the server. */
const uploadsAllowed = () => getCachedMembershipLost() === null && !heldForSubscription();

/**
 * How often the account is read again while uploads are not allowed (RF-233).
 * Never while they are: a phone with full access does not poll.
 */
const ACCESS_RECHECK_MS = 30_000;

// The tabs sit in a row, so moving right in the nav has to move the content
// left - if the panel slid the same way regardless, the bar and the screen
// would be telling you two different stories about where you just went.
const TAB_ORDER: NavTab[] = ['rig', 'logs', 'npt', 'analytics'];

/** A borehole's timer with no pipe running. */
const idleTimer = (boreholeId: string, formation: string): ActivePipeTimer => ({
  boreholeId,
  pipeNumber: 1,
  startTime: '',
  startDepth: 0,
  formation,
  isActive: false,
});

export default function App() {
  // Storage instance
  const [storage] = useState(() => new DrillingStorage());

  // Application state
  const [settings, setSettings] = useState<AppSettings>(() =>
    storage.getSettings()
  );
  // `sunlightMode` is the light look (the default); off is the dark look. The
  // attribute on <html> is what the palette in index.css reads, modals included.
  useEffect(() => {
    if (settings.sunlightMode) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', 'dark');
  }, [settings.sunlightMode]);
  // Every beep and vibration in the app, buttons included, follows these (RF-188).
  useEffect(() => {
    setFeedback(settings.soundEnabled, settings.vibrationEnabled);
  }, [settings.soundEnabled, settings.vibrationEnabled]);
  const [currentUser, setCurrentUser] = useState<User>(
    () => storage.getCurrentUser() || SAMPLE_USERS[0]
  );
  const [boreholes, setBoreholes] = useState<Borehole[]>(() =>
    storage.getBoreholes()
  );
  const [activeBoreholeId, setActiveBoreholeId] = useState<string>(() => {
    const active = storage.getActiveBorehole();
    return active?.id || storage.getBoreholes()[0]?.id || '';
  });

  const activeBorehole =
    boreholes.find((b) => b.id === activeBoreholeId) || boreholes[0];

  const [pipeRecords, setPipeRecords] = useState<PipeRecord[]>(() =>
    activeBorehole ? storage.getPipeRecords(activeBorehole.id) : []
  );
  const [events, setEvents] = useState<DrillingEvent[]>(() =>
    activeBorehole ? storage.getEvents(activeBorehole.id) : []
  );

  // Active pipe timer
  const [activeTimer, setActiveTimer] = useState<ActivePipeTimer>(() =>
    activeBorehole
      ? storage.getActiveTimer(activeBorehole.id)
      : idleTimer('', 'Topsoil')
  );

  const reducedMotion = useReducedMotion();

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<NavTab>('rig');

  // Which way the next view should travel (see TAB_ORDER).
  const tabDirection = useRef(1);
  const handleSelectTab = (tab: NavTab) => {
    tabDirection.current =
      TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(activeTab) ? 1 : -1;
    setActiveTab(tab);
  };

  // Modals state
  const [isEndPipeModalOpen, setIsEndPipeModalOpen] = useState(false);
  const [isPauseModalOpen, setIsPauseModalOpen] = useState(false);
  const [editingPipe, setEditingPipe] = useState<PipeRecord | null>(null);
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [selectedEventType, setSelectedEventType] =
    useState<EventType>('Breakdown');
  const [isNewBoreholeModalOpen, setIsNewBoreholeModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Sync state
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSync, setPendingSync] = useState(() =>
    DrillingStorage.getPendingSyncCount()
  );
  // Tracked separately from pendingSync: parked work has stopped retrying, so
  // it needs a person rather than more patience, and the badge says so.
  const [parkedSync, setParkedSync] = useState(() =>
    DrillingStorage.getParkedSyncCount()
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(() => isProvisioned());
  // Why this account can no longer upload to the device's organization, or
  // null (RF-230). A state of its own: neither an inactive subscription nor
  // work waiting on a connection.
  const [membershipLost, setMembershipLost] = useState(() => getCachedMembershipLost());
  // The cached access level is read during render; this makes a change show.
  const [, accessChanged] = useReducer((n: number) => n + 1, 0);
  // Shown with the name, so a shared phone's account can be told apart.
  const [signedInEmail, setSignedInEmail] = useState('');
  useEffect(() => {
    if (!signedIn) return setSignedInEmail('');
    void getSession().then((s) => setSignedInEmail(s?.user?.email ?? '')).catch(() => {});
  }, [signedIn]);

  // Bumped after a pull merges, to make the views re-read local storage.
  const [dataVersion, setDataVersion] = useState(0);

  // The backend has no organizations at all (no tenancy migrations): the app
  // then works as it did before them.
  const noOrgBackend = useRef(false);

  const [pullRunner] = useState(() => {
    const pull = createSupabasePull({
      getClient: getSupabase,
      getUserId: getCurrentUserId,
      getOrgId: getCachedOrgId,
    });
    return createPullRunner({
      // Nothing is downloaded until the organization is settled: an unscoped
      // pull would bring every organization's records onto the device.
      pull: async (since) =>
        getCachedOrgId() !== null || noOrgBackend.current ? pull(since) : null,
      readWatermark: () => DrillingStorage.getPullWatermark(),
      writeWatermark: (w) => DrillingStorage.setPullWatermark(w),
      merge: (snapshot) => DrillingStorage.mergeRemote(snapshot),
    });
  });

  // The access level as the server gives it now, for the transports. A failed
  // read rejects, and the transport then holds the work.
  /**
   * Take in the memberships the server just returned: whether the account
   * still works for the device's organization, and with what access. Every
   * read of them passes through here - at start, on a sync that was refused,
   * on each re-check - so the state on screen is never older than the last
   * answer, whatever else of that read failed.
   */
  const noteMemberships = (memberships: Membership[]) => {
    const orgId = getCachedOrgId();
    const state = linkedMembership(memberships, orgId);
    const lost = state === 'removed' || state === 'deactivated' ? state : null;
    const restored = getCachedMembershipLost() !== null && state === 'active';
    const access =
      memberships.find((m) => m.orgId === orgId && m.status === 'active')?.access ?? null;
    // No longer a member: refusals are then permission errors, not the subscription's.
    setCachedAccess(access);
    setCachedMembershipLost(lost);
    setMembershipLost(lost);
    linkedActive.current = state === 'active';
    // The notice follows without a restart.
    setAccount((a) => a && { ...a, memberships });
    accessChanged();
    // The membership is back (RF-245), whichever read found it: what was
    // refused while it was lost was given up on, and can go now.
    if (restored) resendAfterRestore.current();
    return access;
  };
  // Set once the sync worker exists, below.
  const resendAfterRestore = useRef<() => void>(() => {});
  const resendAfterRefusal = useRef<() => void>(() => {});
  const resendWanted = useRef(false);

  // Whether the last memberships read found the linked one active.
  const linkedActive = useRef(false);

  // Sign-out ends every account read asked for before it: the effect cleanups
  // run only once the screen has been drawn again, and an answer landing in
  // between would link the signed-out device to an organization again.
  const signOuts = useRef(0);
  const staleAfterNow = () => {
    const at = signOuts.current;
    return () => signOuts.current !== at;
  };

  const accessRead = useRef<Promise<'full' | 'read_only' | 'none' | null> | null>(null);
  const refreshAccess = () => {
    if (noOrgBackend.current) return Promise.resolve(null);
    // One read at a time: a refused upload and a re-check may ask together.
    if (!accessRead.current) {
      const isStale = staleAfterNow();
      const read: Promise<'full' | 'read_only' | 'none' | null> = saas
        .fetchMyOrganizations()
        .then((list) => {
          // An answer for the account that signed out meanwhile is nobody's
          // (RF-253): nothing is noted, and whoever asked holds its work.
          if (isStale()) throw new Error('signed out before the account was read');
          return noteMemberships(list);
        })
        .finally(() => {
          // Sign-out may have cleared it, and a later account started its own.
          if (accessRead.current === read) accessRead.current = null;
        });
      accessRead.current = read;
    }
    return accessRead.current;
  };

  const [syncWorker] = useState(
    () =>
      new SyncWorker({
        outbox: getOutbox(),
        // Photos go to object storage, records go to tables, but they share
        // one queue so ordering and retry behaviour stay consistent.
        transport: createCompositeTransport(
          createSupabaseTransport({
            getClient: getSupabase,
            getUserId: getCurrentUserId,
            getAccess: getCachedAccess,
            refreshAccess,
          }),
          createPhotoTransport({
            getClient: getSupabase,
            getUserId: getCurrentUserId,
            getAccess: getCachedAccess,
            refreshAccess,
          })
        ),
        hasSession: async () => {
          if (await getCurrentUserId()) return true;
          // The session went while the app was open: stop and ask (RF-123).
          if (await sessionLost()) setSignedIn(false);
          return false;
        },
        onChange: (result) => {
          setPendingSync(DrillingStorage.getPendingSyncCount());
          setParkedSync(DrillingStorage.getParkedSyncCount());
          // Something went through although the last level read was not full:
          // the subscription was renewed, so the notice must go by itself.
          // Or something was refused for good: the account may have lost its
          // membership, which is told apart from any other refusal (RF-230).
          if ((result.sent > 0 && heldForSubscription()) || result.parked > 0) {
            const refused = result.parked > 0;
            void refreshAccess()
              .then(() => {
                // Refused for permission, and the membership is active after
                // all (RF-257): the answer about the account was late, the
                // lost notice never shown. One more try, once per record.
                if (refused && linkedActive.current) resendAfterRefusal.current();
              })
              .catch(() => {});
          }
          // The membership came back while a round was running: one more, for
          // the work re-armed since that round took its list (RF-245).
          if (resendWanted.current) {
            resendWanted.current = false;
            setTimeout(() => void syncWorker.syncNow(), 0);
          }
        },
        pull: pullRunner,
        onPulled: () => setDataVersion((v) => v + 1),
      })
  );

  resendAfterRefusal.current = () => {
    if (getOutbox().rearmPermissionRefused() === 0) return;
    setPendingSync(DrillingStorage.getPendingSyncCount());
    setParkedSync(DrillingStorage.getParkedSyncCount());
    // As below: asked for again when a round already running ends.
    resendWanted.current = true;
    void syncWorker.syncNow();
  };

  resendAfterRestore.current = () => {
    getOutbox().retryParked();
    setPendingSync(DrillingStorage.getPendingSyncCount());
    setParkedSync(DrillingStorage.getParkedSyncCount());
    // A round already running does not send what was re-armed during it, and
    // a round asked for meanwhile is dropped: it is asked for again when that
    // one ends (see `onChange`).
    resendWanted.current = true;
    void syncWorker.syncNow();
    void syncWorker.pullNow();
  };

  // Keep the badge honest. The pending count was previously refreshed only
  // after a drain or a manual tap, never when a record was saved - so the
  // header sat on "Cloud Synced" while work was queued and unsent, which is
  // precisely the reassurance a driller must not be given falsely.
  useEffect(() => {
    const refresh = () => {
      setPendingSync(DrillingStorage.getPendingSyncCount());
      setParkedSync(DrillingStorage.getParkedSyncCount());
    };
    const unsubscribe = getOutbox().subscribe(refresh);
    refresh();
    return unsubscribe;
  }, []);

  // The worker listens for network-regained and app-resume, so a device that
  // spent the day out of coverage uploads as soon as it is opened in range.
  useEffect(() => {
    if (!signedIn || !isSupabaseConfigured()) return;
    // RF-123: with no session nothing can be sent, and every failed try brings
    // queued work nearer to being given up on. The sign-in screen is shown
    // instead; the queue and the cached identity stay as they are.
    let alive = true;
    void sessionLost().then((lost) => {
      if (!alive) return;
      if (lost) setSignedIn(false);
      else void syncWorker.start();
    });
    return () => {
      alive = false;
      syncWorker.stop();
    };
  }, [syncWorker, signedIn]);

  // The borehole picker lists every borehole with its depth: each one's own
  // pipe log counts there too (RF-234).
  const listedBoreholes = useMemo(() => {
    const allPipes = storage.getPipeRecords();
    return boreholes.map((b) => {
      const depth = effectiveDepth(b, allPipes);
      return depth === b.currentDepth ? b : { ...b, currentDepth: depth };
    });
  }, [boreholes, pipeRecords, storage]);

  // Reload records when active borehole changes
  useEffect(() => {
    // dataVersion is in the deps because a pull rewrites these collections
    // directly in localStorage; without it the driller would keep looking at
    // the pre-download state until they switched borehole.
    setBoreholes(storage.getBoreholes());
    if (activeBorehole) {
      setPipeRecords(storage.getPipeRecords(activeBorehole.id));
      setEvents(storage.getEvents(activeBorehole.id));
      setActiveTimer(storage.getActiveTimer(activeBorehole.id));
    }
  }, [activeBoreholeId, activeBorehole?.id, storage, dataVersion]);

  // Connectivity is tracked only to label the UI. The actual upload trigger
  // lives in SyncWorker, which uses @capacitor/network - navigator.onLine
  // reports "online" for a WiFi association that has no route anywhere, which
  // is exactly a rig-side access point with no uplink.
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  type Profile = NonNullable<Awaited<ReturnType<typeof fetchMyProfile>>>;
  // The account as the server last described it. Null until read online, and
  // while it is null the cached organization and role stand.
  const [account, setAccount] = useState<{
    profile: Profile;
    memberships: Membership[];
  } | null>(null);
  const [orgReload, setOrgReload] = useState(0);

  /**
   * Make `m` the organization this device works for. Returns null when done,
   * otherwise why not ('' when there is nothing to tell the person).
   *
   * Whether the device is cleared first, and whether that is allowed, is
   * decided by `decideActivation` alone.
   */
  const activateOrg = async (
    m: Membership,
    who: { profile: Profile; memberships: Membership[] },
    chosen: boolean
  ): Promise<string | null> => {
    const previous = getCachedOrgId();
    const pending = DrillingStorage.getPendingSyncCount();
    const parked = DrillingStorage.getParkedSyncCount();
    const decision = decideActivation({
      cachedOrgId: previous,
      targetOrgId: m.orgId,
      activeCount: who.memberships.filter((x) => x.status === 'active').length,
      deviceHoldsData: pending > 0 || parked > 0 || storage.getBoreholes().length > 0,
      pending,
      parked,
      chosen,
    });
    if (decision === 'ignore') return '';
    if (decision === 'refuse-pending') {
      return pendingBlocksSwitchText(pending, {
        membershipLost: getCachedMembershipLost() !== null,
        heldForSubscription: heldForSubscription(),
      });
    }
    if (
      decision === 'confirm-then-clear' &&
      !(await askConfirm(
        `${parked} record(s) could not be uploaded by this account and will be permanently discarded. Continue?`
      ))
    ) {
      return '';
    }
    const mustClear = decision !== 'activate';
    if (mustClear) DrillingStorage.clearForAccountSwitch();
    setCachedOrgId(m.orgId, m.name);
    setMembershipLost(null);
    // Read again on launch, when signal returns and on a manual sync, so work
    // held during a lapse goes out after renewal.
    setCachedAccess(m.access);
    // The role is the one held in this organization, not the profile's.
    const me = DrillingStorage.adoptSignedInUser({ ...who.profile, role: m.role });
    setCurrentUser(me);
    accessChanged();
    if (mustClear) {
      setBoreholes(storage.getBoreholes());
      setActiveBoreholeId('');
      setDataVersion((v) => v + 1);
    }
    if (previous !== m.orgId) void syncWorker.pullNow();
    return null;
  };

  /**
   * Read who this account is and which organization it works for. Resolves
   * 'unread' when the organization is still unknown and nothing cached stands
   * in for it, and rejects when the profile could not be read.
   */
  const refreshAccount = async (
    isStale: () => boolean = () => false,
    // Runs once the answer is known to be 'ok', before anything is activated.
    beforeActivate: () => void = () => {}
  ): Promise<'ok' | 'no-profile' | 'unread'> => {
    const [profile, memberships] = await Promise.all([
      fetchMyProfile(),
      saas.fetchMyOrganizations().then(
        (list) => {
          noOrgBackend.current = false;
          // Before the profile is looked at: a lost membership is known from
          // this list alone, and must show even when the profile cannot be read.
          if (!isStale()) noteMemberships(list);
          return list;
        },
        (e: { code?: string } | null) => {
          // PostgREST's answer for a function that does not exist. A migrated
          // backend can give it too while its schema cache is stale, so a
          // device that already has an organization takes no notice.
          if (e?.code === 'PGRST202' && getCachedOrgId() === null && !isStale()) {
            noOrgBackend.current = true;
          }
          return null;
        }
      ),
    ]);
    if (isStale()) return 'ok';
    if (!profile) return 'no-profile';
    if (!memberships) {
      if (getCachedOrgId() === null && !noOrgBackend.current) return 'unread';
      beforeActivate();
      // The organizations could not be read. Name and badge are refreshed as
      // before; a role already taken from a membership is not overwritten.
      const me = DrillingStorage.adoptSignedInUser({
        ...profile,
        role: getCachedOrgId()
          ? storage.getCurrentUser()?.role ?? profile.role
          : profile.role,
      });
      setCurrentUser(me);
      if (noOrgBackend.current) void syncWorker.pullNow();
      return 'ok';
    }
    beforeActivate();
    const who = { profile, memberships };
    setAccount(who);
    const cached = getCachedOrgId();
    // A cached organization is never left from here: when it is no longer an
    // active membership the person is shown the screen and decides.
    let orgId: string | null = null;
    if (cached) {
      if (mayActivate(cached, memberships)) orgId = cached;
      // No longer a member: refusals are then permission errors, not the subscription's.
      else setCachedAccess(null);
    } else {
      const resolved = resolveActiveOrg(memberships, rememberedOrg(localStorage, profile.id));
      if (resolved.kind === 'active') orgId = resolved.orgId;
    }
    const m = memberships.find((x) => x.orgId === orgId);
    // Not chosen: never asks, so this settles before the answer is returned.
    if (m) await activateOrg(m, who, false);
    return 'ok';
  };

  /**
   * Read the account again. When that is what makes uploading possible again
   * (the subscription was renewed, the membership restored), the held work is
   * sent at once: no reload, no waiting for the worker's next round (RF-233).
   */
  const recheckAccount = async (isStale: () => boolean = () => false) => {
    const blocked = !uploadsAllowed();
    const wasLost = getCachedMembershipLost() !== null;
    const outcome = await refreshAccount(isStale);
    if (blocked && uploadsAllowed() && !isStale()) {
      // Refusals for a lost membership are given up on; they can go now.
      if (wasLost) getOutbox().retryParked();
      void syncWorker.syncNow();
      void syncWorker.pullNow();
    }
    return outcome;
  };

  // While uploads are not allowed the account is read again on a timer and
  // when the app comes back to the front (the browser's own return and signal
  // coming back are handled below). Not while they are allowed.
  const watchAccess = signedIn && isSupabaseConfigured() && !uploadsAllowed();
  useEffect(() => {
    if (!watchAccess) return;
    // As at launch: an answer that lands after sign-out, or after this watch
    // ended, writes nothing (RF-246).
    const isStale = staleAfterNow();
    let alive = true;
    const recheck = () => {
      if (navigator.onLine) void recheckAccount(() => !alive || isStale()).catch(() => {});
    };
    const timer = setInterval(recheck, ACCESS_RECHECK_MS);
    const resumed = CapacitorApp.addListener('resume', recheck);
    return () => {
      alive = false;
      clearInterval(timer);
      void resumed.then((handle) => handle.remove()).catch(() => {});
    };
  }, [watchAccess]);

  // Coming back to the app: the subscription may have changed meanwhile.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setOrgReload((k) => k + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // On every launch, and again when signal returns: a role, a badge or a
  // membership changed in the office must reach a device that is already linked.
  useEffect(() => {
    if (!signedIn || !isOnline || !isSupabaseConfigured()) return;
    const isStale = staleAfterNow();
    let alive = true;
    recheckAccount(() => !alive || isStale()).catch(() => {
      // Offline: the cached identity from the last successful link stands.
    });
    return () => {
      alive = false;
    };
  }, [signedIn, isOnline, orgReload]);

  /** The person's own choice. Returns null when done, as `activateOrg` does. */
  const chooseOrg = async (orgId: string): Promise<string | null> => {
    if (!account || !mayActivate(orgId, account.memberships)) return '';
    const m = account.memberships.find((x) => x.orgId === orgId)!;
    const refused = await activateOrg(m, account, true);
    if (refused === null) rememberOrg(localStorage, account.profile.id, orgId);
    return refused;
  };

  // Checked again on save: the role may have changed while a form was open.
  const refuseFieldData = () => {
    if (canLogFieldData(currentUser.role)) return false;
    void notify(CANNOT_LOG_FIELD_DATA);
    return true;
  };

  // Handle START PIPE
  const handleStartPipe = () => {
    if (!activeBorehole || refuseFieldData()) return;

    const nextPipeNum =
      pipeRecords.length > 0
        ? Math.max(...pipeRecords.map((r) => r.pipeNumber)) + 1
        : 1;

    const nowIso = new Date().toISOString();
    const defaultPipeLength = Number(
      activeBorehole.defaultPipeLength || settings.defaultPipeLength || 4.55
    );
    const newTimer: ActivePipeTimer = {
      boreholeId: activeBorehole.id,
      pipeNumber: nextPipeNum,
      startTime: nowIso,
      // Never above the bottom of the last saved pipe (RF-234).
      startDepth: effectiveDepth(activeBorehole, pipeRecords),
      pipeLength: defaultPipeLength,
      formation:
        pipeRecords.length > 0
          ? pipeRecords[pipeRecords.length - 1].formation
          : settings.defaultFormation || 'Topsoil',
      bitType: activeBorehole.bitType || settings.defaultBitType || 'DTH Hammer - Button Bit',
      bitDiameter: activeBorehole.bitDiameter || settings.defaultBitDiameter || 8.5,
      operator: currentUser.name,
      isActive: true,
    };

    storage.saveActiveTimer(newTimer);
    setActiveTimer(newTimer);
  };

  /**
   * Close the Drilling Paused event that reports `pause`, now that drilling
   * has picked up again (or the pipe ended or was cancelled while paused).
   * Re-saving under the same id updates the row the office already has.
   */
  const finishPauseEvent = (pause: PipePause, endIso: string) => {
    if (!activeBorehole) return;
    const event = storage
      .getEvents(activeBorehole.id)
      .find((e) => e.id === pause.eventId);
    // Deleted from the downtime list in the meantime: nothing to close.
    if (!event) return;
    storage.saveEvent({
      ...event,
      durationMinutes: Math.max(
        1,
        Math.round((Date.parse(endIso) - Date.parse(pause.start)) / 60000)
      ),
      details: { ...event.details, resumedAt: endIso },
    });
  };

  /**
   * Pause the pipe in progress. The timer stops counting drilling time, and a
   * Drilling Paused event is queued straight away - not at END PIPE - so the
   * office can see a stopped rig as soon as the phone has signal.
   */
  const handlePausePipe = (reason: string, note: string, pressedIso: string) => {
    if (!activeBorehole || !activeTimer.isActive || isPaused(activeTimer) || refuseFieldData()) return;
    // The pause starts when PAUSE was pressed (when the sheet opened), not when
    // a reason was picked: the seconds spent on the sheet are not drilling.
    // Never earlier than the pipe's start or the end of its last pause.
    const earliest = Math.max(
      Date.parse(activeTimer.startTime),
      ...(activeTimer.pauses ?? []).map((p) => Date.parse(p.end ?? p.start))
    );
    const pressedMs = Date.parse(pressedIso);
    const nowIso =
      pressedMs >= earliest && pressedMs <= Date.now()
        ? pressedIso
        : new Date().toISOString();
    const eventId = createRecordId('ev');
    storage.saveEvent({
      id: eventId,
      boreholeId: activeBorehole.id,
      type: 'Drilling Paused',
      title: `Pipe #${activeTimer.pipeNumber} paused: ${reason}`,
      timestamp: nowIso,
      isNPT: true,
      operator: currentUser.name,
      depthAtEvent: effectiveDepth(activeBorehole, pipeRecords),
      details: {
        pipeNumber: activeTimer.pipeNumber,
        pauseReason: reason,
        ...(note.trim() ? { notes: note.trim() } : {}),
      },
      synced: false,
    });
    const next = pauseTimer(activeTimer, reason, nowIso, eventId);
    storage.saveActiveTimer(next);
    setActiveTimer(next);
    setEvents(storage.getEvents(activeBorehole.id));
    triggerVibration([60, 30, 60]);
  };

  // Resume, End Pipe and Cancel Pipe are not re-checked on purpose: refusing
  // them would throw away a measurement already under way.
  const handleResumePipe = () => {
    const pause = openPause(activeTimer);
    if (!activeBorehole || !pause) return;
    const nowIso = new Date().toISOString();
    finishPauseEvent(pause, nowIso);
    const next = resumeTimer(activeTimer, nowIso);
    storage.saveActiveTimer(next);
    setActiveTimer(next);
    setEvents(storage.getEvents(activeBorehole.id));
    triggerVibration([60, 40, 80]);
  };

  // Handle END PIPE submit. The modal emits a draft without an id — mint one here
  // so every save appends instead of matching a previous record on `undefined`.
  const handleSavePipeRecord = (draft: Omit<PipeRecord, 'id'>) => {
    if (!activeBorehole) return;

    const record: PipeRecord = { ...draft, id: createRecordId('pipe') };

    // Ended while paused: the pause stops where the pipe does.
    const pausedAtEnd = openPause(activeTimer);
    if (pausedAtEnd) finishPauseEvent(pausedAtEnd, record.endTime);

    // Save record to local storage & queue cloud sync. Storage owns the depth
    // update (currentDepth only ever advances to the deepest recorded pipe).
    storage.savePipeRecord(record);
    const nextBoreholes = storage.getBoreholes();
    setBoreholes(nextBoreholes);

    const updatedBorehole =
      nextBoreholes.find((b) => b.id === activeBorehole.id) || activeBorehole;

    // Reset active timer, ready for the next pipe
    const resetTimer: ActivePipeTimer = {
      boreholeId: activeBorehole.id,
      pipeNumber: record.pipeNumber + 1,
      startTime: '',
      startDepth: effectiveDepth(updatedBorehole, storage.getPipeRecords(activeBorehole.id)),
      formation: record.formation,
      operator: currentUser.name,
      isActive: false,
    };
    storage.saveActiveTimer(resetTimer);
    setActiveTimer(resetTimer);

    // Refresh state
    setPipeRecords(storage.getPipeRecords(activeBorehole.id));
    setEvents(storage.getEvents(activeBorehole.id));
  };

  // Handle saving NPT / Drilling Event
  const handleSaveEvent = (draft: Omit<DrillingEvent, 'id'>) => {
    if (!activeBorehole || refuseFieldData()) return;
    storage.saveEvent({ ...draft, id: createRecordId('ev') });
    setEvents(storage.getEvents(activeBorehole.id));
  };

  // Correct a saved pipe. Re-saving under the same id queues an upsert, which
  // the server applies as an update to the row it already has.
  const handleEditPipeRecord = (correction: PipeCorrection) => {
    if (!activeBorehole || !editingPipe || refuseFieldData()) return;
    storage.savePipeRecord(
      applyCorrection(editingPipe, correction, new Date().toISOString())
    );
    setPipeRecords(storage.getPipeRecords(activeBorehole.id));
  };

  // Handle deleting pipe record
  const handleDeletePipeRecord = (id: string) => {
    if (!activeBorehole) return;
    storage.deletePipeRecord(activeBorehole.id, id);
    setPipeRecords(storage.getPipeRecords(activeBorehole.id));
    // Deleting a pipe rolls the borehole's depth back, so the cached borehole
    // is now stale. Without this the header keeps showing the deleted pipe's
    // depth and - worse - the next pipe starts from it, leaving a gap of
    // undrilled metres in the log.
    setBoreholes(storage.getBoreholes());
  };

  // Handle deleting event
  const handleDeleteEvent = (id: string) => {
    if (!activeBorehole) return;
    storage.deleteEvent(activeBorehole.id, id);
    setEvents(storage.getEvents(activeBorehole.id));
  };

  const handleSelectBorehole = (boreholeId: string) => {
    storage.setActiveBorehole(boreholeId);
    setActiveBoreholeId(boreholeId);
  };

  // Handle creating new borehole
  const handleCreateBorehole = (newBh: Borehole) => {
    if (refuseFieldData()) return;
    storage.saveBorehole(newBh);
    storage.setActiveBorehole(newBh.id);
    const list = storage.getBoreholes();
    setBoreholes(list);
    setActiveBoreholeId(newBh.id);
    setPipeRecords([]);
    setEvents([]);
    setActiveTimer(idleTimer(newBh.id, settings.defaultFormation || 'Topsoil'));
    setIsNewBoreholeModalOpen(false);
    setActiveTab('rig');
  };

  const handleDeleteBorehole = (boreholeId: string) => {
    if (!boreholeId) return;
    storage.deleteBorehole(boreholeId);
    const list = storage.getBoreholes();
    setBoreholes(list);
    const nextActive = list.find((bh) => bh.id === boreholeId)
      ? list[0]
      : list.find((bh) => bh.id === activeBoreholeId) || list[0];
    if (nextActive) {
      storage.setActiveBorehole(nextActive.id);
      setActiveBoreholeId(nextActive.id);
      setPipeRecords(storage.getPipeRecords(nextActive.id));
      setEvents(storage.getEvents(nextActive.id));
      setActiveTimer(storage.getActiveTimer(nextActive.id));
    } else {
      setActiveBoreholeId('');
      setPipeRecords([]);
      setEvents([]);
      setActiveTimer(idleTimer('', settings.defaultFormation || 'Topsoil'));
    }
  };

  // Handle updating borehole default pipe length
  const handleUpdateBoreholePipeLength = (newLen: number) => {
    if (!activeBorehole) return;
    const updated: Borehole = {
      ...activeBorehole,
      defaultPipeLength: newLen,
      updatedAt: new Date().toISOString(),
    };
    storage.saveBorehole(updated);
    setBoreholes(storage.getBoreholes());
  };

  // Handle saving App settings
  const handleSaveSettings = (newSet: AppSettings) => {
    storage.saveSettings(newSet);
    setSettings(newSet);
  };

  // Handle resetting demo data
  const handleResetDemoData = () => {
    storage.resetToDemoData();
    const list = storage.getBoreholes();
    setBoreholes(list);
    if (list[0]) {
      storage.setActiveBorehole(list[0].id);
      setActiveBoreholeId(list[0].id);
      setPipeRecords(storage.getPipeRecords(list[0].id));
      setEvents(storage.getEvents(list[0].id));
      setActiveTimer(storage.getActiveTimer(list[0].id));
    }
  };

  // Manual cloud sync
  const handleManualSync = async () => {
    if (isSyncing) return;
    // Nothing can be sent without a session (RF-132): ask for the sign-in
    // instead of re-arming refused work and reporting a sync.
    if (await sessionLost()) {
      setSignedIn(false);
      setSkippedSignIn(false);
      return;
    }
    setIsSyncing(true);
    try {
      // Tapping the badge is the driller asking for another go, so give parked
      // work one - otherwise the only route out of a parked queue is a
      // reinstall, which takes the records with it.
      if (getOutbox().parked().length > 0) getOutbox().retryParked();
      // The subscription may have been renewed, or have lapsed, since launch.
      // Not for an account that signs out before the answer (RF-253).
      await refreshAccount(staleAfterNow()).catch(() => {});
      const result = await syncWorker.syncNow();
      setPendingSync(storage.getPendingSyncCount());
      setParkedSync(storage.getParkedSyncCount());
      // Work held for the subscription is not counted as failed: the notice explains it.
      if (result.failed > 0 && result.sent === 0) {
        // Silence here would look identical to a successful upload, which is
        // the failure mode this whole feature exists to remove.
        // What is not parked stays queued and the worker sends it again. A
        // missing connection is named only when the phone reports one (RF-296).
        const parked = getOutbox().parked();
        setSyncError(
          parked.length > 0
            ? `Could not upload ${result.failed} change(s): ${parked[0].lastError ?? 'the server did not take them'}`
            : (navigator.onLine ? 'The upload did not finish.' : 'There is no connection.') +
                ` ${result.failed} change(s) are safe on this phone. The app will try again by itself.`
        );
      } else {
        setSyncError(null);
      }
      playAlertSound();
      triggerVibration([80, 40, 80]);
    } finally {
      setIsSyncing(false);
    }
  };

  // A linked device whose session is gone (RF-130). If its account can never
  // sign in again, waiting sends nothing: Sign Out is then offered over unsent
  // work too, behind the confirmation that names what is discarded.
  const sessionGone = !signedIn && isProvisioned();

  /**
   * Hand the phone to another driller.
   *
   * Refused while anything is unsent: the transport stamps created_by at drain
   * time, so a record logged by this driller and uploaded after the next one
   * signs in would be credited to the wrong person - and clearing the device
   * with work still queued destroys it outright.
   */
  const handleSignOut = async () => {
    // Only retryable work blocks. Parked work can never be uploaded by this
    // account, so blocking on it would leave no way out of the account at all.
    // Checked again here, not trusted from the last render (RF-141).
    const gone = sessionGone && (await sessionLost());
    // The membership too (RF-231): if it has been restored since the notice
    // was shown, the records can upload and are not thrown away. When it
    // cannot be read now, what was last read stands.
    const wasLost = getCachedMembershipLost() !== null;
    const orgName = getCachedOrgName();
    if (!gone && wasLost) await refreshAccess().catch(() => {});
    const rule = decideSignOutAfterReread({
      pending: DrillingStorage.getPendingSyncCount(),
      parked: DrillingStorage.getParkedSyncCount(),
      wasLost,
      isLost: getCachedMembershipLost() !== null,
      sessionGone: gone,
    });
    if (rule.kind === 'restored') {
      // Restored since the notice was shown (RF-245): the read that found it
      // has re-armed the records and started the upload. Nothing is discarded
      // and the person stays signed in.
      void notify(membershipRestoredNotice(orgName, rule.uploading, heldForSubscription()));
      return;
    }
    if (rule.kind === 'refuse') return;
    const discard = gone || getCachedMembershipLost() !== null;
    signOuts.current += 1;
    // A read still in flight is the account's that is leaving: the next one
    // must start its own (RF-253).
    accessRead.current = null;
    syncWorker.stop();
    await signOut();
    // The person confirmed that the unsent work is discarded (RF-130, RF-231).
    if (discard) getOutbox().clear();
    DrillingStorage.clearForAccountSwitch();
    setMembershipLost(null);
    setAccount(null);
    setSignedIn(false);
    setSkippedSignIn(false);
    setDataVersion((v) => v + 1);
  };

  // Android Back: unwind one layer of UI rather than closing the app.
  const closeTopModal = React.useCallback(() => {
    // A question or notice on screen is answered first; the modal behind stays.
    if (confirmStore.dismiss()) return true;
    const open: [boolean, (v: boolean) => void][] = [
      [isEndPipeModalOpen, setIsEndPipeModalOpen],
      [isPauseModalOpen, setIsPauseModalOpen],
      [editingPipe !== null, (open: boolean) => { if (!open) setEditingPipe(null); }],
      [isEventModalOpen, setIsEventModalOpen],
      [isNewBoreholeModalOpen, setIsNewBoreholeModalOpen],
      [isSettingsModalOpen, setIsSettingsModalOpen],
    ];
    const top = open.find(([isOpen]) => isOpen);
    if (!top) return false;
    top[1](false);
    return true;
  }, [
    isEndPipeModalOpen,
    isPauseModalOpen,
    editingPipe,
    isEventModalOpen,
    isNewBoreholeModalOpen,
    isSettingsModalOpen,
  ]);

  const goToRootTab = React.useCallback(() => {
    if (activeTab === 'rig') return false;
    setActiveTab('rig');
    return true;
  }, [activeTab]);

  useAndroidBackButton({ closeTopModal, goToRootTab });

  /**
   * Stop a pipe that was started by mistake.
   *
   * Previously the only exit from a running pipe was to save a record, which
   * wrote fabricated depth into the drilling log - a two-second pipe once
   * produced a penetration rate of 8190 m/hr. Cancelling records the lost time
   * as a downtime event instead, so the abandonment is visible in the report
   * rather than silently erased, and depth is untouched.
   */
  const handleCancelPipe = async () => {
    if (!activeBorehole || !activeTimer.isActive) return;
    const startedAt = new Date(activeTimer.startTime);
    // The pipe is cancelled at the press. The confirmation that follows shows
    // the minutes of that moment, and the time it stays open changes nothing.
    const pressedIso = new Date().toISOString();
    // Pauses are already logged as downtime of their own; counting them here
    // too would report the same minutes twice.
    const minutes = Math.max(
      1,
      Math.round(drillingSeconds(activeTimer, Date.parse(pressedIso)) / 60)
    );
    if (
      !(await askConfirm(
        `Cancel pipe #${activeTimer.pipeNumber}?\n\n` +
          `No depth will be recorded. ${minutes} minute(s) will be logged as ` +
          `downtime so the time is still accounted for.`
      ))
    ) {
      return;
    }

    const pausedAtCancel = openPause(activeTimer);
    if (pausedAtCancel) finishPauseEvent(pausedAtCancel, pressedIso);

    storage.saveEvent({
      id: createRecordId('ev'),
      boreholeId: activeBorehole.id,
      type: 'General Note',
      title: `Pipe #${activeTimer.pipeNumber} cancelled before completion`,
      timestamp: pressedIso,
      durationMinutes: minutes,
      isNPT: true,
      operator: currentUser.name,
      depthAtEvent: effectiveDepth(activeBorehole, pipeRecords),
      details: {
        notes:
          `Pipe #${activeTimer.pipeNumber} was started at ` +
          `${startedAt.toLocaleTimeString()} and cancelled without recording ` +
          `depth. Formation at the time: ${activeTimer.formation}.`,
      },
      synced: false,
    });

    storage.clearActiveTimer(activeBorehole.id);
    setActiveTimer(storage.getActiveTimer(activeBorehole.id));
    setEvents(storage.getEvents(activeBorehole.id));
    setPendingSync(DrillingStorage.getPendingSyncCount());
    triggerVibration([60, 30, 60]);
  };

  const sunlightMode = settings.sunlightMode;

  // Exports are async now that they write through the native filesystem. A
  // rejected promise here would otherwise fail exactly the way the Android
  // download bug did — silently, with the driller left staring at a button
  // that appears to do nothing.
  const runExport = (task: () => Promise<void>) => {
    task().catch((err) => {
      console.error('Export failed', err);
      void notify(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`
      );
    });
  };

  /**
   * The Excel export of every borehole on this phone, offered before records
   * that cannot be uploaded are discarded: one workbook per borehole.
   */
  // A failure rejects, and the question it was asked from shows it while it is
  // still open (RF-251): a notice would wait behind the question, and be read
  // only after the records were discarded.
  const exportDeviceToExcel = async () => {
    try {
      for (const bh of storage.getBoreholes().filter((b) => !b.isDemo)) {
        const pipes = storage.getPipeRecords(bh.id);
        await generateBoreholeExcelReport(
          { ...bh, currentDepth: effectiveDepth(bh, pipes) },
          pipes,
          storage.getEvents(bh.id)
        );
      }
    } catch (err) {
      console.error('Export failed', err);
      throw new Error(
        `Export failed: ${err instanceof Error ? err.message : String(err)}\n` +
          'The records were not all exported. Export again before you continue if they are needed.'
      );
    }
  };
  const exportBeforeDiscard = boreholes.some((b) => !b.isDemo) ? exportDeviceToExcel : undefined;
  const signOutRule = decideSignOut({
    pending: pendingSync,
    parked: parkedSync,
    membershipLost: membershipLost !== null,
    sessionGone,
  });
  // What blocks signing out, and what signing out would discard.
  const blockingCount = signOutRule.kind === 'refuse' ? signOutRule.waiting : 0;
  const discardCount = signOutRule.kind === 'discard' ? signOutRule.count : 0;

  // Provisioning happens once, where there is signal. "Continue without
  // signing in" is deliberately offered: a crew must be able to start logging before
  // anyone has issued them an account.
  const [skippedSignIn, setSkippedSignIn] = useState(false);
  if (!signedIn && !skippedSignIn) {
    return (
      <SignInScreen
        onSignedIn={async (previousId) => {
          // A linked device belongs to a real crew, so the seeded sample job
          // is just a confusing fake borehole on the rig. Anything actually
          // recorded before linking is kept and will still sync.
          const removed = DrillingStorage.clearDemoData();
          if (removed > 0) {
            console.info(`[storage] cleared ${removed} sample record(s) on link`);
          }

          // The signed-in account becomes the operator. Previously the operator
          // name came from a picker seeded with three fictional people, so a
          // real driller's pipes were stamped with a demo name while created_by
          // recorded the true account - the log and the audit trail disagreed.
          // Its organization is settled here too, before the rig screens show.
          // When it cannot be read the device is not linked: the rig screens
          // must not open for an account whose organization is unknown.
          // Another account than the one this device was linked to (RF-131):
          // it must not see that account's records or inherit its watermark.
          // Cleared only once the sign-in is known to stand (RF-140).
          const standing = getLinkedStanding();
          const wasLinkedActive = linkedActive.current;
          const outcome = await refreshAccount(undefined, () => {
            if (previousId && previousId !== getCachedUserId()) {
              DrillingStorage.clearForAccountSwitch();
            }
          }).catch(() => 'unread' as const);
          if (outcome !== 'ok') {
            // What the other account's memberships said is not kept (RF-259).
            if (await undoSignIn(previousId, standing)) {
              setMembershipLost(standing.membershipLost);
              linkedActive.current = wasLinkedActive;
              accessChanged();
            }
            throw new Error(
              outcome === 'no-profile'
                ? 'This account is not set up yet. Ask an Administrator.'
                : 'Signed in, but your company could not be read. Check the connection and try again.'
            );
          }

          setBoreholes(storage.getBoreholes());
          setActiveBoreholeId(storage.getActiveBorehole()?.id ?? '');
          setSignedIn(true);
        }}
        onSkip={() => setSkippedSignIn(true)}
      />
    );
  }

  const activeOrgs = (account?.memberships ?? []).filter((m) => m.status === 'active');
  const activeOrgId = getCachedOrgId();
  // Only with an answer from the server: offline, the cached organization stands.
  const activeOrg = activeOrgs.find((m) => m.orgId === activeOrgId);
  const orgName = account ? activeOrg?.name : getCachedOrgName() ?? undefined;
  const notice = subscriptionNotice(activeOrg?.access, activeOrg?.endsAt, Date.now());
  // The blocking notice. With a lost membership it shows whether or not the
  // rest of the account could be read, and no record can be added behind it.
  if (signedIn && (membershipLost || (account && (!activeOrg || notice === 'inactive')))) {
    const memberships = account?.memberships ?? [];
    const resolved = resolveActiveOrg(memberships, null);
    return (
      <OrgScreen
        message={
          membershipLost
            ? lostMembershipNotice(membershipLost, getCachedOrgName(), pendingSync + parkedSync) +
              (resolved.kind === 'none' ? '' : ' Choose a company.')
            : activeOrg
              ? "This company's subscription is not active."
              : resolved.kind === 'none'
                ? NO_ORG_MESSAGE[resolved.reason]
                : 'Choose a company.'
        }
        memberships={memberships}
        onChoose={chooseOrg}
        onAnswer={async (orgId, accept) => {
          await (accept ? saas.acceptMembership(orgId) : saas.declineMembership(orgId));
          setOrgReload((k) => k + 1);
        }}
        onSignOut={async () => {
          if (discardCount > 0 && !(await confirmDiscard(discardCount, exportBeforeDiscard))) return;
          void handleSignOut();
        }}
        pendingCount={blockingCount}
        heldForSubscription={heldForSubscription()}
      />
    );
  }

  const subscriptionBanner = notice && (
    <div className="mx-3 mt-2 p-2.5 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 text-[11px] font-bold">
      {notice === 'grace'
        ? `This company's subscription ended on ${new Date(activeOrg!.endsAt!).toLocaleDateString()}. Renew it to keep uploading.`
        : "This company's subscription has expired. Records are kept on this phone and are uploaded after it is renewed."}
    </div>
  );

  // Only the roles the database lets author field records may start one;
  // anything else would be queued and later given up on.
  const mayLog = canLogFieldData(currentUser.role);
  // End Pipe starts its pressure fields from this borehole's latest pipe.
  const previousPipe = pipeRecords.reduce<PipeRecord | undefined>(
    (latest, r) => (!latest || r.pipeNumber > latest.pipeNumber ? r : latest),
    undefined
  );
  const openNewBorehole = () => {
    if (mayLog) setIsNewBoreholeModalOpen(true);
    else void notify(CANNOT_LOG_FIELD_DATA);
  };
  const openEventModal = (type?: EventType) => {
    if (!mayLog) return void notify(CANNOT_LOG_FIELD_DATA);
    if (type) setSelectedEventType(type);
    setIsEventModalOpen(true);
  };
  const signOutRow = (signedIn || sessionGone) && (
    <SignOutRow
      pendingCount={blockingCount}
      parkedCount={discardCount}
      heldForSubscription={heldForSubscription()}
      noUploadButton
      onExport={exportBeforeDiscard}
      onSignOut={handleSignOut}
    />
  );

  // A device with no boreholes is a real state, not an error: it is exactly what
  // a crew sees the moment their device is linked and the sample job is cleared.
  // Rendering the rig UI here would dereference an undefined active borehole.
  if (!activeBorehole) {
    return (
      <div className="strata-bg min-h-screen bg-canvas text-fg flex flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl">
          <BrandLockup product="Field" className="w-52" />
        </h1>
        {signedIn && (
          <p className="mt-2 text-xs text-muted font-semibold">
            Signed in as <span className="text-fg">{currentUser.name}</span>
            {signedInEmail && ` (${signedInEmail})`}
            {orgName && <> · <span className="text-accent">{orgName}</span></>}
          </p>
        )}
        {subscriptionBanner}
        <p className="mt-2 mb-6 text-sm text-muted font-medium max-w-xs">
          {mayLog
            ? 'No borehole on this phone yet. Create one to start logging pipes. Everything is saved on the phone and uploaded when there is signal.'
            : CANNOT_LOG_FIELD_DATA}
        </p>
        <button
          onClick={openNewBorehole}
          disabled={!mayLog}
          className="px-6 py-3.5 min-h-[48px] rounded-xl bg-brand hover:bg-brand-700 text-white font-bold uppercase tracking-wider shadow-sm active:translate-y-px disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Create a borehole
        </button>
        {signOutRow && (
          <div className="mt-8 w-full max-w-sm rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-500/10 p-3">{signOutRow}</div>
        )}
        <NewBoreholeModal
          isOpen={isNewBoreholeModalOpen}
          onClose={() => setIsNewBoreholeModalOpen(false)}
          onSave={handleCreateBorehole}
          sunlightMode={sunlightMode}
        />
      </div>
    );
  }

  // What the screens, the event forms and the exports are given: the borehole
  // with the depth its pipe log proves (RF-234). Never saved: what is stored
  // and synced is `activeBorehole`, as it is.
  const shownBorehole: Borehole = {
    ...activeBorehole,
    currentDepth: effectiveDepth(activeBorehole, pipeRecords),
  };

  const exportPdf = () =>
    runExport(() => generateShiftReportPDF(shownBorehole, pipeRecords, events));
  const exportExcel = () =>
    runExport(() => generateBoreholeExcelReport(shownBorehole, pipeRecords, events));

  return (
    <div
      className="min-h-screen flex flex-col font-sans select-none antialiased bg-canvas text-fg"
    >
      {/* Header with Rig Info, Status, Role Switcher, & Theme */}
      <Header
        activeBorehole={shownBorehole}
        allBoreholes={listedBoreholes}
        onSelectBorehole={handleSelectBorehole}
        onOpenNewBorehole={openNewBorehole}
        orgName={orgName}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        currentUser={currentUser}
        sunlightMode={sunlightMode}
        onToggleSunlightMode={() =>
          handleSaveSettings({
            ...settings,
            sunlightMode: !settings.sunlightMode,
          })
        }
        soundEnabled={settings.soundEnabled}
        onToggleSound={() =>
          handleSaveSettings({
            ...settings,
            soundEnabled: !settings.soundEnabled,
          })
        }
        pendingSyncCount={pendingSync}
        isOnline={isOnline}
        parkedSyncCount={parkedSync}
        isSyncing={isSyncing}
        onSyncNow={handleManualSync}
      />

      {/* Main Content Area */}
      {subscriptionBanner}
      {syncError && (
        <div className="mx-3 mt-2 p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300 text-[11px] font-bold flex items-start justify-between gap-2">
          <span>{syncError}</span>
          <button
            onClick={() => setSyncError(null)}
            className="shrink-0 underline uppercase tracking-wider"
          >
            Dismiss
          </button>
        </div>
      )}

      <main
        className="flex-1 flex flex-col"
        // Clearance for the nav bar plus whatever the gesture bar takes, so
        // the last row of a pipe log is not parked underneath either.
        style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
      >
        <AnimatePresence mode="wait" initial={false} custom={tabDirection.current}>
          <motion.div
            key={activeTab}
            className="flex-1 flex flex-col"
            custom={tabDirection.current}
            initial={
              reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, x: 24 * tabDirection.current }
            }
            animate={{ opacity: 1, x: 0 }}
            // Out the way it came in: a view that arrived from the right
            // leaves to the right.
            exit={
              reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, x: -24 * tabDirection.current }
            }
            transition={reducedMotion ? CROSSFADE : SPRING_DEFAULT}
          >
        {activeTab === 'rig' && (
          <RigControlView
            activeBorehole={shownBorehole}
            activeTimer={activeTimer}
            onStartPipe={handleStartPipe}
            onOpenEndPipeModal={() => setIsEndPipeModalOpen(true)}
            onPausePipe={() => setIsPauseModalOpen(true)}
            onResumePipe={handleResumePipe}
            onCancelPipe={handleCancelPipe}
            onOpenEventModal={openEventModal}
            onOpenSettings={() => setIsSettingsModalOpen(true)}
            pipeRecords={pipeRecords}
            events={events}
            currentUser={currentUser}
            onGenerateShiftReport={exportPdf}
            onExportExcel={exportExcel}
          />
        )}

        {activeTab === 'logs' && (
          <PipeLogView
            borehole={shownBorehole}
            pipeRecords={pipeRecords}
            events={events}
            // The server refuses writes from other roles; corrections from
            // the office go through the dashboard.
            onEditPipe={mayLog ? setEditingPipe : undefined}
            onExportPDF={exportPdf}
            onExportExcel={exportExcel}
          />
        )}

        {activeTab === 'npt' && (
          <NPTView
            borehole={shownBorehole}
            pipeRecords={pipeRecords}
            events={events}
            onOpenEventModal={openEventModal}
            onDeleteEvent={handleDeleteEvent}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            borehole={shownBorehole}
            pipeRecords={pipeRecords}
            events={events}
            sunlightMode={sunlightMode}
          />
        )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Fixed Bottom Navigation Bar (Driller Gloves Friendly) */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        sunlightMode={sunlightMode}
        pipeCount={pipeRecords.length}
        nptCount={events.filter((e) => e.isNPT).length}
      />

      {/* MODALS */}
      <EndPipeModal
        isOpen={isEndPipeModalOpen}
        onClose={() => setIsEndPipeModalOpen(false)}
        activeTimer={activeTimer}
        borehole={shownBorehole}
        previousPipe={previousPipe}
        onSavePipe={handleSavePipeRecord}
        sunlightMode={sunlightMode}
      />

      <EditPipeModal
        isOpen={editingPipe !== null}
        onClose={() => setEditingPipe(null)}
        record={editingPipe}
        onSave={handleEditPipeRecord}
        onDelete={(rec) => handleDeletePipeRecord(rec.id)}
        sunlightMode={sunlightMode}
      />

      <PausePipeModal
        isOpen={isPauseModalOpen}
        onClose={() => setIsPauseModalOpen(false)}
        pipeNumber={activeTimer.pipeNumber}
        onPause={handlePausePipe}
        sunlightMode={sunlightMode}
      />

      <EventModal
        isOpen={isEventModalOpen}
        onClose={() => setIsEventModalOpen(false)}
        eventType={selectedEventType}
        borehole={shownBorehole}
        operator={currentUser.name}
        onSaveEvent={handleSaveEvent}
        sunlightMode={sunlightMode}
      />

      <NewBoreholeModal
        isOpen={isNewBoreholeModalOpen}
        onClose={() => setIsNewBoreholeModalOpen(false)}
        onSave={handleCreateBorehole}
        sunlightMode={sunlightMode}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        settings={settings}
        onSaveSettings={handleSaveSettings}
        activeBorehole={activeBorehole}
        onUpdateBoreholePipeLength={handleUpdateBoreholePipeLength}
        sunlightMode={sunlightMode}
        onSignOut={handleSignOut}
        organizations={activeOrgs}
        activeOrgId={activeOrgId}
        onSwitchOrg={chooseOrg}
        invitations={invitationsToOffer(account?.memberships ?? [], activeOrgId)}
        onAnswerInvitation={async (orgId, accept) => {
          // Remembered first, so a second active membership still opens this one.
          if (account && activeOrgId) rememberOrg(localStorage, account.profile.id, activeOrgId);
          await (accept ? saas.acceptMembership(orgId) : saas.declineMembership(orgId));
          setOrgReload((k) => k + 1);
        }}
        pendingCount={blockingCount}
        heldForSubscription={heldForSubscription()}
        parkedCount={discardCount}
        onExportBeforeDiscard={exportBeforeDiscard}
        onResetDemoData={handleResetDemoData}
        unsentInProject={() =>
          activeBorehole ? DrillingStorage.getUnsentForBorehole(activeBorehole.id) : 0
        }
        onDeleteCurrentProject={() => {
          if (activeBorehole) {
            handleDeleteBorehole(activeBorehole.id);
          }
        }}
      />
    </div>
  );
}
