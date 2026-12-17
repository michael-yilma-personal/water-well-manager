import React, { useState } from 'react';
import { AppSettings, Borehole } from '../../types';
import {
  FORMATION_OPTIONS,
  BIT_TYPE_OPTIONS,
  BIT_DIAMETER_OPTIONS,
} from '../../services/storage';
import { X, Settings, Sun, Volume2, HardDrive, RefreshCw, AlertTriangle, Users } from 'lucide-react';
import { ModalShell } from '../../ui/ModalShell';
import { FIELD } from '../../ui/field';
import { getSupabase } from '../../services/supabaseClient';
import { ChangePassword } from '../../saas/PasswordForms';
import { askConfirm } from '../../saas/confirm';
import { deleteProjectQuestion, type UnsentOfProject } from '../../services/storage';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSaveSettings: (settings: AppSettings) => void;
  activeBorehole: Borehole;
  onUpdateBoreholePipeLength: (length: number) => void;
  sunlightMode: boolean;
  onResetDemoData: () => void;
  onDeleteCurrentProject: () => void;
  /** Hand the phone to another driller. */
  onSignOut: () => void;
  /** Active memberships; switching is offered only when there are several. */
  organizations: { orgId: string; name: string }[];
  activeOrgId: string | null;
  /** Null when switched; otherwise why not ('' when there is nothing to say). */
  onSwitchOrg: (orgId: string) => Promise<string | null>;
  /** Waiting invitations; answering one does not switch organization. */
  invitations?: { orgId: string; name: string; role: string }[];
  /** Rejects with the server's sentence. */
  onAnswerInvitation?: (orgId: string, accept: boolean) => Promise<void>;
  /** Still retryable. Signing out is refused while any remain. */
  pendingCount: number;
  /** Given up on. This account can never upload it, so it does not block. */
  parkedCount: number;
  /** The unsent work waits for the subscription, not for signal. */
  heldForSubscription?: boolean;
  /** The Excel export of what is on the phone, offered before records are discarded. */
  onExportBeforeDiscard?: () => void | Promise<void>;
  /** How many records of the current project are not uploaded, read when Delete is pressed. */
  unsentInProject?: () => number | UnsentOfProject;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  activeBorehole,
  onUpdateBoreholePipeLength,
  sunlightMode,
  onResetDemoData,
  onDeleteCurrentProject,
  onSignOut,
  organizations,
  activeOrgId,
  onSwitchOrg,
  invitations = [],
  onAnswerInvitation,
  pendingCount,
  parkedCount,
  heldForSubscription,
  onExportBeforeDiscard,
  unsentInProject,
}) => {
  const pendingText = pendingWorkText(pendingCount, heldForSubscription);
  const [defaultPipeLength, setDefaultPipeLength] = useState(
    activeBorehole.defaultPipeLength || settings.defaultPipeLength || 4.55
  );
  const [defaultFormation, setDefaultFormation] = useState(
    settings.defaultFormation
  );
  const [defaultBitType, setDefaultBitType] = useState(settings.defaultBitType);
  const [defaultBitDiameter, setDefaultBitDiameter] = useState(
    settings.defaultBitDiameter
  );
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [vibrationEnabled, setVibrationEnabled] = useState(
    settings.vibrationEnabled
  );
  const [sunlight, setSunlight] = useState(settings.sunlightMode);
  const [switchRefused, setSwitchRefused] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<{ orgId: string; message: string } | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...settings,
      defaultPipeLength: Number(defaultPipeLength),
      defaultFormation,
      defaultBitType,
      defaultBitDiameter: Number(defaultBitDiameter),
      soundEnabled,
      vibrationEnabled,
      sunlightMode: sunlight,
    });
    onUpdateBoreholePipeLength(Number(defaultPipeLength));
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      sunlightMode={sunlightMode}
      maxWidth="max-w-lg"
      zIndex={50}
      label="Rig settings"
    >
      <div
        className="w-full flex flex-col min-h-0 max-h-full rounded-2xl border shadow-2xl overflow-hidden bg-surface border-line text-fg"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 border-b flex items-center justify-between bg-navy-900 text-white border-navy-700"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded bg-brand text-white">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                Rig Settings
              </h2>
              <p className="text-xs opacity-80 font-bold">
                Pipe length, sounds, password and sign out
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded hover:bg-white/10 transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {/* Primary Setting: Drill Pipe Length */}
          <div className="p-4 rounded-xl border border-brand/40 bg-brand-50 dark:bg-brand-500/10 space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="settings-pipe-length" className="text-xs font-bold uppercase text-accent tracking-wider">
                Drill Pipe Length (Meters) *
              </label>
              <span className="text-xs opacity-75 font-bold">
                Default: 4.55m
              </span>
            </div>
            {/* A flex item defaults to min-width:auto, so this text-2xl input
                refused to shrink and pushed the 3m/4.55m/6m presets ~130px past
                the modal edge on every phone width. min-w-28 lets it shrink as
                far as its value stays readable;
                flex-wrap drops the presets to their own line when it can't. */}
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="settings-pipe-length"
                type="number"
                step="0.05"
                required
                value={defaultPipeLength}
                onChange={(e) => setDefaultPipeLength(Number(e.target.value))}
                className="flex-1 min-w-28 p-3 rounded-lg border border-line bg-surface font-bold text-2xl text-emerald-700 dark:text-emerald-400"
              />
              <div className="flex gap-1 shrink-0">
                {[3.0, 4.55, 6.0].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDefaultPipeLength(val)}
                    className={`px-3 py-3 rounded-lg font-black text-xs uppercase border ${
                      defaultPipeLength === val
                        ? 'bg-brand text-white border-brand'
                        : 'bg-surface text-fg border-line'
                    }`}
                  >
                    {val}m
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] opacity-75 font-semibold">
              Each time you end a pipe, this length is added to the depth.
            </p>
          </div>

          {/* Default Formation / Bit Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="settings-formation" className="block text-xs font-black uppercase mb-1 opacity-80">
                Default Formation
              </label>
              <select
                id="settings-formation"
                value={defaultFormation}
                onChange={(e) => setDefaultFormation(e.target.value)}
                className={`${FIELD} p-2.5`}
              >
                {FORMATION_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="settings-bit-diameter" className="block text-xs font-black uppercase mb-1 opacity-80">
                Default Bit Diameter (Inches)
              </label>
              <select
                id="settings-bit-diameter"
                value={defaultBitDiameter}
                onChange={(e) =>
                  setDefaultBitDiameter(Number(e.target.value))
                }
                className={`${FIELD} p-2.5`}
              >
                {BIT_DIAMETER_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}"
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="settings-bit-type" className="block text-xs font-black uppercase mb-1 opacity-80">
              Default Drill Bit Type
            </label>
            <select
              id="settings-bit-type"
              value={defaultBitType}
              onChange={(e) => setDefaultBitType(e.target.value)}
              className={`${FIELD} p-2.5`}
            >
              {BIT_TYPE_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {/* Sounds, vibration and look */}
          <div className="p-3 rounded-xl border border-line bg-sunken space-y-3">
            <div className="text-xs font-black uppercase text-muted">
              Sounds, vibration and screen
            </div>
            <div className="flex items-center justify-between">
              <label htmlFor="settings-sounds" className="font-bold text-sm">Sounds</label>
              <input
                id="settings-sounds"
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="w-5 h-5 accent-brand"
              />
            </div>
            <div className="flex items-center justify-between">
              <label htmlFor="settings-vibration" className="font-bold text-sm">
                Vibrate on button press
              </label>
              <input
                id="settings-vibration"
                type="checkbox"
                checked={vibrationEnabled}
                onChange={(e) => setVibrationEnabled(e.target.checked)}
                className="w-5 h-5 accent-brand"
              />
            </div>
            <div className="flex items-center justify-between">
              <label htmlFor="settings-light" className="font-bold text-sm">
                Light look (best in bright sun)
              </label>
              <input
                id="settings-light"
                type="checkbox"
                checked={sunlight}
                onChange={(e) => setSunlight(e.target.checked)}
                className="w-5 h-5 accent-brand"
              />
            </div>
          </div>

          {/*
            Crew used to be editable here, but the list was local and invented:
            those people could not sign in, own a record, or reach the server,
            and adopting the signed-in profile wiped them seconds later. Only an
            administrator can mint a real account, and only from the dashboard.
          */}
          <div className="p-3 rounded-xl border border-line bg-sunken flex items-start gap-2.5">
            <Users className="w-4 h-4 text-muted shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-black uppercase text-muted">
                Crew Accounts
              </div>
              <div className="text-[11px] opacity-70">
                An Administrator manages crew accounts in the office dashboard.
                This phone saves everything under the account that is signed in.
              </div>
            </div>
          </div>

          {getSupabase() && (
            <div className="p-3 rounded-xl border border-line bg-sunken space-y-2">
              <div className="text-xs font-black uppercase text-muted">Change Password</div>
              <ChangePassword client={getSupabase()} />
            </div>
          )}

          {/* Danger zone */}
          <div className="pt-3 border-t border-line">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Danger zone
            </div>

            <div className="rounded-lg border border-rose-500/40 bg-gradient-to-br from-rose-500/15 to-red-600/10 p-3 space-y-3 shadow-inner">
              {/* Sample data is for the development server only: in a built
                  app it would replace a crew's records with a made-up job. */}
              {import.meta.env.DEV && (
              <div className="flex justify-between items-center gap-2">
                <div>
                  <div className="text-xs font-black uppercase text-rose-700 dark:text-rose-300">Reset Demo Data</div>
                  <div className="text-[11px] opacity-70">Restore factory sample logs.</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await askConfirm(
                        'Reset all drilling data to initial demo borehole sample?'
                      )
                    ) {
                      onResetDemoData();
                      onClose();
                    }
                  }}
                  className="px-3 py-1.5 rounded text-xs font-black bg-red-600/20 text-red-700 dark:text-red-400 border border-red-500/50 hover:bg-red-600/40"
                >
                  Reset Demo Data
                </button>
              </div>
              )}

              {organizations.length > 1 && (
                <div className="flex justify-between items-center gap-2">
                  <div>
                    <div className="text-xs font-black uppercase text-rose-700 dark:text-rose-300">Switch Company</div>
                    <div className="text-[11px] opacity-70">
                      {switchRefused
                        ? switchRefused
                        : pendingCount > 0
                          ? pendingText
                          : parkedCount > 0
                            ? `${parkedCount} record(s) could not be uploaded and will be discarded.`
                            : 'Clears this phone and loads the other company\'s records. This company\'s records stay on the server.'}
                    </div>
                  </div>
                  <select
                    aria-label="Company"
                    // Unsent work blocks the switch for the reason it blocks
                    // signing out: clearing the phone would destroy it.
                    disabled={pendingCount > 0}
                    value={activeOrgId ?? ''}
                    onChange={async (e) => {
                      const orgId = e.target.value;
                      // With parked work the switch itself asks, in the words
                      // signing out uses; asking here too would ask twice.
                      if (
                        parkedCount === 0 &&
                        !(await askConfirm(
                          'Switch company and clear this phone? Records already uploaded stay safe on the server.'
                        ))
                      ) {
                        return;
                      }
                      const refused = await onSwitchOrg(orgId);
                      setSwitchRefused(refused ?? '');
                      if (refused === null) onClose();
                    }}
                    className="max-w-[45%] px-2 py-1.5 rounded-lg text-xs font-black bg-surface text-fg border border-line disabled:opacity-50"
                  >
                    {organizations.map((o) => (
                      <option key={o.orgId} value={o.orgId}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {onAnswerInvitation &&
                invitations.map((m) => (
                  <div key={m.orgId} className="flex justify-between items-center gap-2">
                    <div className="text-[11px] font-bold text-blue-800 dark:text-blue-200">
                      You have been invited to join {m.name} as {m.role}.
                      {inviteError?.orgId === m.orgId && <div className="text-rose-700 dark:text-rose-400">{inviteError.message}</div>}
                    </div>
                    <div className="flex gap-1.5">
                      {[true, false].map((accept) => (
                        <button
                          key={String(accept)}
                          type="button"
                          disabled={inviteBusy}
                          onClick={async () => {
                            setInviteBusy(true);
                            setInviteError(null);
                            try {
                              await onAnswerInvitation(m.orgId, accept);
                            } catch (e) {
                              setInviteError({ orgId: m.orgId, message: e instanceof Error ? e.message : String(e) });
                            } finally {
                              setInviteBusy(false);
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase disabled:opacity-50 ${
                            accept ? 'bg-brand text-white' : 'border border-line text-fg'
                          }`}
                        >
                          {accept ? 'Accept' : 'Decline'}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

              <SignOutRow
                pendingCount={pendingCount}
                parkedCount={parkedCount}
                heldForSubscription={heldForSubscription}
                onExport={onExportBeforeDiscard}
                onSignOut={() => {
                  onSignOut();
                  onClose();
                }}
              />

              <div className="flex justify-between items-center gap-2">
                <div>
                  <div className="text-xs font-black uppercase text-rose-700 dark:text-rose-300">Delete this borehole</div>
                  <div className="text-[11px] opacity-70">Removes this borehole and all its records from this phone.</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (await askConfirm(deleteProjectQuestion(activeBorehole.name, unsentInProject?.() ?? 0))) {
                      onDeleteCurrentProject();
                      onClose();
                    }
                  }}
                  className="px-3 py-1.5 rounded text-xs font-black bg-rose-600/20 text-rose-700 dark:text-rose-400 border border-rose-500/50 hover:bg-rose-600/40"
                >
                  Delete Borehole
                </button>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="pt-2 flex gap-3">
            <button
              type="submit"
              className="flex-1 py-3 px-6 rounded-xl font-bold text-base uppercase tracking-wider bg-brand text-white border-b-4 border-brand-700 hover:bg-brand-700 active:translate-y-px transition-colors duration-150"
            >
              SAVE SETTINGS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-3 px-6 rounded-xl font-bold text-sm bg-surface border border-line text-fg hover:border-brand-400"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </ModalShell>
  );
};

const pendingWorkText = (pendingCount: number, heldForSubscription?: boolean, noUploadButton?: boolean) =>
  heldForSubscription
    ? `${pendingCount} record(s) are kept on this phone until the subscription is renewed.`
    : noUploadButton
      ? `${pendingCount} record(s) are not uploaded yet. Keep the app open: they are uploaded by themselves when there is signal.`
      : `${pendingCount} record(s) still uploading. Wait, or tap the upload button at the top of the screen.`;

/**
 * Ask before signing out over records that cannot be uploaded (RF-231): how
 * many are discarded, with the Excel export offered first when there is one.
 * The export button leaves the question open.
 */
export const confirmDiscard = (
  count: number,
  onExport?: () => void | Promise<void>
): Promise<boolean> =>
  askConfirm(
    `${count} record(s) could not be uploaded by this account and will be permanently discarded from this phone.` +
      (onExport ? ' Export them to Excel first if they are needed.' : '') +
      ' Continue?',
    onExport ? { extraLabel: 'Export to Excel', onExtra: onExport } : {}
  );

/**
 * Sign Out with its rules; used by Rig Settings and the screen shown before the first borehole.
 * `pendingCount` is the work that blocks, `parkedCount` the work that is discarded
 * (see `decideSignOut`).
 */
export const SignOutRow: React.FC<{
  pendingCount: number;
  parkedCount: number;
  heldForSubscription?: boolean;
  /** The screen has no header, so no upload button to point at. */
  noUploadButton?: boolean;
  /** A rejection is shown in the open question (see `ConfirmDialog`). */
  onExport?: () => void | Promise<void>;
  onSignOut: () => void;
}> = ({ pendingCount, parkedCount, heldForSubscription, noUploadButton, onExport, onSignOut }) => (
  <div className="flex justify-between items-center gap-2 text-left">
    <div>
      <div className="text-xs font-black uppercase text-rose-700 dark:text-rose-300">Sign Out / Switch Driller</div>
      <div className="text-[11px] opacity-70">
        {pendingCount > 0
          ? pendingWorkText(pendingCount, heldForSubscription, noUploadButton)
          : parkedCount > 0
            ? `${parkedCount} record(s) could not be uploaded and will be discarded.`
            : 'Signs you out and clears the records from this phone. They stay on the server.'}
      </div>
    </div>
    <button
      type="button"
      disabled={pendingCount > 0}
      onClick={async () => {
        // The transport stamps created_by when a record drains, so
        // work still queued here would be credited to whoever signs
        // in next. Retryable work therefore blocks the switch.
        // Parked work must not: this account can never upload it, so
        // blocking would strand the driller with no way out of the
        // account short of a reinstall.
        if (pendingCount > 0) return;
        const agreed =
          parkedCount > 0
            ? await confirmDiscard(parkedCount, onExport)
            : await askConfirm(
                'Sign out and clear this phone? Records already uploaded stay safe on the server and return when you sign in again.'
              );
        if (agreed) onSignOut();
      }}
      className={`px-3 py-1.5 rounded-lg text-xs font-black border ${
        pendingCount > 0
          ? 'bg-sunken text-muted border-line cursor-not-allowed'
          : 'bg-red-600/20 text-red-700 dark:text-red-400 border-red-500/50 hover:bg-red-600/40'
      }`}
    >
      Sign Out
    </button>
  </div>
);
