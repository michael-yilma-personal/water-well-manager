import React, { useState } from 'react';
import { AppSettings, Borehole } from '../../types';
import {
  FORMATION_OPTIONS,
  BIT_TYPE_OPTIONS,
  BIT_DIAMETER_OPTIONS,
} from '../../services/storage';
import { X, Settings, Sun, Volume2, HardDrive, RefreshCw, AlertTriangle, Users } from 'lucide-react';
import { ModalShell } from '../../ui/ModalShell';
import { getSupabase } from '../../services/supabaseClient';
import { ChangePassword } from '../../saas/PasswordForms';
import { askConfirm } from '../../saas/confirm';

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
        className={`w-full flex flex-col min-h-0 max-h-full rounded-xl border-2 shadow-2xl overflow-hidden ${
          sunlightMode
            ? 'bg-zinc-950 border-[#FFD700] text-[#FFD700]'
            : 'bg-[#1A1A1A] border-[#D1D1D1]/40 text-white'
        }`}
      >
        {/* Header */}
        <div
          className={`px-4 sm:px-6 py-4 border-b-2 flex items-center justify-between ${
            sunlightMode
              ? 'bg-[#FFD700] text-black border-black'
              : 'bg-black text-white border-[#FFD700]/50'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`p-2 rounded font-black text-sm ${
                sunlightMode
                  ? 'bg-black text-[#FFD700]'
                  : 'bg-[#FFD700] text-black'
              }`}
            >
              RIG-CONFIG
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                DRILLING RIG & PIPE SETTINGS
              </h2>
              <p className="text-xs opacity-80 font-bold uppercase">
                Configure Pipe Lengths & Field Preferences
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
          <div className="p-4 rounded-lg border-2 border-[#FFD700] bg-black/40 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black uppercase text-[#FFD700] tracking-wider">
                Drill Pipe Length (Meters) *
              </label>
              <span className="text-xs opacity-75 font-bold">
                Default: 4.55m
              </span>
            </div>
            {/* A flex item defaults to min-width:auto, so this text-2xl input
                refused to shrink and pushed the 3m/4.55m/6m presets ~130px past
                the modal edge on every phone width. min-w-0 lets it shrink;
                flex-wrap drops the presets to their own line when it can't. */}
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="number"
                step="0.05"
                required
                value={defaultPipeLength}
                onChange={(e) => setDefaultPipeLength(Number(e.target.value))}
                className="flex-1 min-w-0 p-3 rounded border-2 border-white/30 bg-black font-black text-2xl text-emerald-400"
              />
              <div className="flex gap-1 shrink-0">
                {[3.0, 4.55, 6.0].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDefaultPipeLength(val)}
                    className={`px-3 py-3 rounded font-black text-xs uppercase border ${
                      defaultPipeLength === val
                        ? 'bg-[#FFD700] text-black border-[#FFD700]'
                        : 'bg-zinc-800 text-white border-zinc-700'
                    }`}
                  >
                    {val}m
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[11px] opacity-75 font-semibold">
              When you press END PIPE, depth will automatically increment by
              this pipe length.
            </p>
          </div>

          {/* Default Strata / Bit Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-black uppercase mb-1 opacity-80">
                Default Geological Strata
              </label>
              <select
                value={defaultFormation}
                onChange={(e) => setDefaultFormation(e.target.value)}
                className="w-full p-2.5 rounded border-2 bg-zinc-900 border-zinc-700 font-bold"
              >
                {FORMATION_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-black uppercase mb-1 opacity-80">
                Default Bit Diameter (Inches)
              </label>
              <select
                value={defaultBitDiameter}
                onChange={(e) =>
                  setDefaultBitDiameter(Number(e.target.value))
                }
                className="w-full p-2.5 rounded border-2 bg-zinc-900 border-zinc-700 font-bold"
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
            <label className="block text-xs font-black uppercase mb-1 opacity-80">
              Default Drill Bit Type
            </label>
            <select
              value={defaultBitType}
              onChange={(e) => setDefaultBitType(e.target.value)}
              className="w-full p-2.5 rounded border-2 bg-zinc-900 border-zinc-700 font-bold"
            >
              {BIT_TYPE_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {/* Audio & Haptic Options */}
          <div className="p-3 rounded border-2 border-zinc-700 bg-zinc-900/40 space-y-3">
            <div className="text-xs font-black uppercase text-gray-400">
              Field Rig Alerts & Glove Mode
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">Industrial Audio Beeps</span>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                className="w-5 h-5 accent-[#FFD700]"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">
                Haptic Vibration on Button Press
              </span>
              <input
                type="checkbox"
                checked={vibrationEnabled}
                onChange={(e) => setVibrationEnabled(e.target.checked)}
                className="w-5 h-5 accent-[#FFD700]"
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm">
                High Contrast Sunlight Mode
              </span>
              <input
                type="checkbox"
                checked={sunlight}
                onChange={(e) => setSunlight(e.target.checked)}
                className="w-5 h-5 accent-[#FFD700]"
              />
            </div>
          </div>

          {/*
            Crew used to be editable here, but the list was local and invented:
            those people could not sign in, own a record, or reach the server,
            and adopting the signed-in profile wiped them seconds later. Only an
            administrator can mint a real account, and only from the dashboard.
          */}
          <div className="p-3 rounded border-2 border-zinc-700 bg-zinc-900/40 flex items-start gap-2.5">
            <Users className="w-4 h-4 text-gray-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-black uppercase text-gray-400">
                Crew Accounts
              </div>
              <div className="text-[11px] opacity-70">
                Crew accounts are managed by an administrator in the dashboard.
                This phone logs everything under the account signed in above.
              </div>
            </div>
          </div>

          {getSupabase() && (
            <div className="p-3 rounded border-2 border-zinc-700 bg-zinc-900/40 space-y-2">
              <div className="text-xs font-black uppercase text-gray-400">Change Password</div>
              <ChangePassword client={getSupabase()} />
            </div>
          )}

          {/* Advanced / Destructive Actions */}
          <div className="pt-3 border-t border-zinc-800">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-rose-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Advanced / Destructive Actions
            </div>

            <div className="rounded-lg border border-rose-500/40 bg-gradient-to-br from-rose-500/15 to-red-600/10 p-3 space-y-3 shadow-inner">
              <div className="flex justify-between items-center gap-2">
                <div>
                  <div className="text-xs font-black uppercase text-rose-300">Reset Demo Data</div>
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
                  className="px-3 py-1.5 rounded text-xs font-black bg-red-600/20 text-red-400 border border-red-500/50 hover:bg-red-600/40"
                >
                  Reset Demo Data
                </button>
              </div>

              {organizations.length > 1 && (
                <div className="flex justify-between items-center gap-2">
                  <div>
                    <div className="text-xs font-black uppercase text-rose-300">Switch Organization</div>
                    <div className="text-[11px] opacity-70">
                      {switchRefused
                        ? switchRefused
                        : pendingCount > 0
                          ? pendingText
                          : parkedCount > 0
                            ? `${parkedCount} record(s) could not be uploaded and will be discarded.`
                            : 'Clears this phone and loads the other organization\'s records. They stay on the server.'}
                    </div>
                  </div>
                  <select
                    aria-label="Organization"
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
                          'Switch organization and clear this phone? Records already uploaded stay safe on the server.'
                        ))
                      ) {
                        return;
                      }
                      const refused = await onSwitchOrg(orgId);
                      setSwitchRefused(refused ?? '');
                      if (refused === null) onClose();
                    }}
                    className="max-w-[45%] px-2 py-1.5 rounded text-xs font-black bg-black text-white border border-white/20 disabled:opacity-50"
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
                    <div className="text-[11px] font-bold text-blue-200">
                      You have been invited to join {m.name} as {m.role}.
                      {inviteError?.orgId === m.orgId && <div className="text-rose-400">{inviteError.message}</div>}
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
                          className={`px-3 py-1.5 rounded text-xs font-black uppercase disabled:opacity-50 ${
                            accept ? 'bg-[#FFD700] text-black' : 'border border-slate-600 text-slate-300'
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
                onSignOut={() => {
                  onSignOut();
                  onClose();
                }}
              />

              <div className="flex justify-between items-center gap-2">
                <div>
                  <div className="text-xs font-black uppercase text-rose-300">Delete Current Project</div>
                  <div className="text-[11px] opacity-70">Removes this project and all related records.</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await askConfirm(
                        `Delete the current project “${activeBorehole.name}” and all of its records? This cannot be undone.`
                      )
                    ) {
                      onDeleteCurrentProject();
                      onClose();
                    }
                  }}
                  className="px-3 py-1.5 rounded text-xs font-black bg-rose-600/20 text-rose-400 border border-rose-500/50 hover:bg-rose-600/40"
                >
                  Delete Project
                </button>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="pt-2 flex gap-3">
            <button
              type="submit"
              className="flex-1 py-3 px-6 rounded font-black text-base uppercase tracking-wider bg-[#FFD700] text-black border-b-4 border-yellow-700 hover:bg-[#e6c200] active:translate-y-1 transition-colors duration-150"
            >
              SAVE SETTINGS
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-3 px-6 rounded font-bold text-sm bg-zinc-800 border-2 border-zinc-700 hover:bg-zinc-700"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </ModalShell>
  );
};

const pendingWorkText = (pendingCount: number, heldForSubscription?: boolean) =>
  heldForSubscription
    ? `${pendingCount} record(s) are kept on this phone until the subscription is renewed.`
    : `${pendingCount} record(s) still uploading. Wait, or tap the sync badge.`;

/** Sign Out with its rules; used by Rig Settings and the screen shown before the first borehole. */
export const SignOutRow: React.FC<{
  pendingCount: number;
  parkedCount: number;
  heldForSubscription?: boolean;
  onSignOut: () => void;
}> = ({ pendingCount, parkedCount, heldForSubscription, onSignOut }) => (
  <div className="flex justify-between items-center gap-2 text-left">
    <div>
      <div className="text-xs font-black uppercase text-rose-300">Sign Out / Switch Driller</div>
      <div className="text-[11px] opacity-70">
        {pendingCount > 0
          ? pendingWorkText(pendingCount, heldForSubscription)
          : parkedCount > 0
            ? `${parkedCount} record(s) could not be uploaded and will be discarded.`
            : 'Unlinks this phone and clears its records. They stay on the server.'}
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
        const warning =
          parkedCount > 0
            ? `${parkedCount} record(s) could not be uploaded by this account and will be permanently discarded. Continue?`
            : 'Sign out and clear this phone? Records already uploaded stay safe on the server and return when you sign in again.';
        if (await askConfirm(warning)) onSignOut();
      }}
      className={`px-3 py-1.5 rounded text-xs font-black border ${
        pendingCount > 0
          ? 'bg-zinc-700/40 text-zinc-500 border-zinc-600/50 cursor-not-allowed'
          : 'bg-red-600/20 text-red-400 border-red-500/50 hover:bg-red-600/40'
      }`}
    >
      Sign Out
    </button>
  </div>
);
