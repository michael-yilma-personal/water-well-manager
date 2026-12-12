import React, { useEffect, useState } from 'react';
import {
  ActivePipeTimer,
  Borehole,
  PipeRecord,
  WaterStrikeDetails,
} from '../../types';
import { FORMATION_OPTIONS, BIT_TYPE_OPTIONS } from '../../services/storage';
import {
  X,
  CheckCircle2,
  Droplets,
  Clock,
  Gauge,
  Layers,
  Wrench,
  AlertTriangle,
} from 'lucide-react';
import { ModalShell } from '../../ui/ModalShell';
import { FIELD } from '../../ui/field';
import { useInvalidField } from '../../ui/invalidField';
import { pipeEndMetrics } from '../../services/pipeEnd';
import { typedNumber } from '../../utils/numberInput';

/** A pressure carried over from a saved pipe; nothing when that pipe has none. */
const carried = (psi: number | undefined): string =>
  typeof psi === 'number' && psi > 0 ? String(psi) : '';

interface EndPipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTimer: ActivePipeTimer;
  borehole: Borehole;
  /** This borehole's latest saved pipe: its pressures are where the fields start. */
  previousPipe?: Pick<PipeRecord, 'airPressure' | 'compressorPressure'>;
  onSavePipe: (record: Omit<PipeRecord, 'id'>) => void;
  sunlightMode: boolean;
}

export const EndPipeModal: React.FC<EndPipeModalProps> = ({
  isOpen,
  onClose,
  activeTimer,
  borehole,
  previousPipe,
  onSavePipe,
  sunlightMode,
}) => {
  const [formation, setFormation] = useState<string>(
    activeTimer.formation || 'Weathered Basalt'
  );
  const [waterStrike, setWaterStrike] = useState<boolean>(false);
  // Measurements are kept as typed, so a field can be empty: nothing here is
  // offered as a value the crew did not read off a gauge.
  const [waterFlowRate, setWaterFlowRate] = useState<string>('');
  const [staticWaterLevel, setStaticWaterLevel] = useState<string>('');
  const [airPressure, setAirPressure] = useState<string>(
    carried(previousPipe?.airPressure)
  );
  const [compressorPressure, setCompressorPressure] = useState<string>(
    carried(previousPipe?.compressorPressure)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const invalidField = useInvalidField();
  const [bitType, setBitType] = useState<string>(
    activeTimer.bitType || borehole.bitType
  );
  const [bitDiameter, setBitDiameter] = useState<number>(
    activeTimer.bitDiameter || borehole.bitDiameter
  );
  const [remarks, setRemarks] = useState<string>(activeTimer.remarks || '');

  // This modal stays mounted between pipes, so the initialisers above only ever
  // run once. Re-seed the form each time it opens, otherwise the previous pipe's
  // remarks — and a stuck water-strike toggle — get saved onto the next pipe.
  useEffect(() => {
    if (!isOpen) return;
    setFormation(activeTimer.formation || 'Weathered Basalt');
    setWaterStrike(false);
    setWaterFlowRate('');
    setStaticWaterLevel('');
    setAirPressure(carried(previousPipe?.airPressure));
    setCompressorPressure(carried(previousPipe?.compressorPressure));
    setFormError(null);
    invalidField.clear();
    setBitType(activeTimer.bitType || borehole.bitType);
    setBitDiameter(activeTimer.bitDiameter || borehole.bitDiameter);
    setRemarks(activeTimer.remarks || '');
  }, [isOpen, activeTimer.pipeNumber]);

  // The pipe ends at the moment END PIPE was pressed, which is when this
  // dialog opened - not when it is saved. The instant is fixed once per open
  // (and per pipe), during render, so the first frame already shows it and the
  // time the dialog stays open is never counted as drilling.
  const openKey = isOpen
    ? `${activeTimer.pipeNumber}|${activeTimer.startTime}`
    : null;
  const [pressed, setPressed] = useState<{ key: string | null; endIso: string }>(
    () => ({ key: openKey, endIso: new Date().toISOString() })
  );
  if (pressed.key !== openKey) {
    setPressed({
      key: openKey,
      endIso: openKey === null ? pressed.endIso : new Date().toISOString(),
    });
  }

  const pipeLength = Number(
    activeTimer.pipeLength ?? borehole.defaultPipeLength ?? 4.55
  );
  const startDepth = Number(activeTimer.startDepth ?? 0);
  // Ending while paused closes the pause at that same instant. Duration is
  // drilling time only, so the rate reflects the rock rather than how long the
  // crew stood down. What is shown below is exactly what is saved.
  const {
    endTime,
    pauses,
    pausedSeconds: pausedSecs,
    durationSeconds,
    penetrationRate,
  } = pipeEndMetrics(activeTimer, pipeLength, pressed.endIso);
  const newEndDepth = parseFloat((startDepth + pipeLength).toFixed(2));

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s}s`;
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const air = typedNumber(airPressure);
    const compressor = typedNumber(compressorPressure);
    const flow = typedNumber(waterFlowRate);
    const staticLevel = typedNumber(staticWaterLevel);
    const airMissing = air === undefined || air < 0;
    // In the order the fields appear, so focus lands on the first one refused.
    if (waterStrike && (flow === undefined || flow < 0)) {
      setFormError('Enter the estimated flow rate of the water strike.');
      invalidField.refuse('endpipe-flow');
      return;
    }
    if (air === undefined || compressor === undefined || air < 0 || compressor < 0) {
      setFormError('Enter the air pressure and the compressor pressure for this pipe.');
      invalidField.refuse(airMissing ? 'endpipe-air' : 'endpipe-compressor');
      return;
    }
    setFormError(null);
    invalidField.clear();
    const waterDetails: WaterStrikeDetails | undefined =
      waterStrike && flow !== undefined
        ? {
            depth: parseFloat(newEndDepth.toFixed(1)),
            flowRateLpm: flow,
            // Optional: left out when the crew did not measure it.
            ...(staticLevel !== undefined ? { staticWaterLevel: staticLevel } : {}),
          }
        : undefined;

    onSavePipe({
      boreholeId: borehole.id,
      pipeNumber: activeTimer.pipeNumber,
      startDepth,
      endDepth: newEndDepth,
      pipeLength,
      startTime: activeTimer.startTime,
      endTime,
      durationSeconds,
      pausedSeconds: pausedSecs,
      pauses: pauses.length > 0 ? pauses : undefined,
      penetrationRate,
      formation,
      waterStrike,
      waterStrikeDetails: waterDetails,
      airPressure: air,
      compressorPressure: compressor,
      bitType,
      bitDiameter: Number(bitDiameter),
      operator: activeTimer.operator,
      gpsCoordinates: borehole.gpsCoordinates,
      // Only what the crew wrote. An auto-written sentence here used to name
      // the formation, and went on naming it after the formation was corrected.
      remarks: remarks.trim(),
      synced: false, // offline first!
    });
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      sunlightMode={sunlightMode}
      maxWidth="max-w-2xl"
      zIndex={50}
      label="End pipe"
    >
      <div
        className="w-full flex flex-col min-h-0 max-h-full rounded-2xl border shadow-2xl overflow-hidden transition-colors bg-surface border-line text-fg"
      >
        {/* Header Banner */}
        <div
          className="px-4 sm:px-6 py-4 border-b flex items-center justify-between bg-red-600 text-white border-red-700"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-black/20 flex items-center justify-center font-black text-lg">
              #{activeTimer.pipeNumber}
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black leading-tight">
                END PIPE RECORDING
              </h2>
              <p className="text-xs opacity-90 font-bold">
                Confirm drilling telemetry & save to pipe log
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-black/20 hover:bg-black/40 transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {/* Automatic Telemetry Card */}
          <div
            className="p-4 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-3 text-center bg-sunken border-line"
          >
            <div>
              <div className="text-xs opacity-75 font-bold uppercase tracking-wider">
                Start Depth
              </div>
              <div className="text-lg sm:text-xl font-black text-cyan-700 dark:text-cyan-400">
                {activeTimer.startDepth.toFixed(2)} m
              </div>
            </div>
            <div>
              <div className="text-xs opacity-75 font-bold uppercase tracking-wider">
                End Depth
              </div>
              <div className="text-lg sm:text-xl font-black text-emerald-700 dark:text-emerald-400">
                {newEndDepth.toFixed(2)} m
              </div>
            </div>
            <div>
              <div className="text-xs opacity-75 font-bold uppercase tracking-wider">
                Drilling Time
              </div>
              <div className="text-lg sm:text-xl font-black text-amber-700 dark:text-amber-400">
                {formatDuration(durationSeconds)}
              </div>
            </div>
            <div>
              <div className="text-xs opacity-75 font-bold uppercase tracking-wider">
                Rate (m/hr)
              </div>
              <div className="text-lg sm:text-xl font-black text-purple-700 dark:text-purple-400">
                {penetrationRate.toFixed(1)} m/hr
              </div>
            </div>
          </div>

          {pauses.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs font-bold">
              Paused {pauses.length === 1 ? 'once' : `${pauses.length} times`} for{' '}
              {formatDuration(pausedSecs)} ({pauses.map((p) => p.reason).join(', ')}).
              Not counted in drilling time or rate.
            </div>
          )}

          {/* Geological Formation (Lithology) */}
          <div className="space-y-2">
            <label htmlFor="endpipe-formation" className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider">
              <Layers className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
              Geological Formation / Lithology
            </label>
            <select
              id="endpipe-formation"
              value={formation}
              onChange={(e) => setFormation(e.target.value)}
              className={`${FIELD} p-3 text-sm sm:text-base`}
            >
              {FORMATION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          {/* Water Strike Section */}
          <div
            className={`p-4 rounded-xl border transition-colors ${
              waterStrike
                ? 'bg-blue-50 border-blue-400 dark:bg-blue-900/30 dark:border-blue-500'
                : 'bg-sunken border-line'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Droplets
                  className={`w-5 h-5 ${
                    waterStrike ? 'text-cyan-700 dark:text-cyan-400' : 'opacity-60'
                  }`}
                />
                <div>
                  <div className="font-black text-sm uppercase">
                    Water Strike Encountered?
                  </div>
                  <div className="text-xs opacity-75">
                    Toggle if groundwater was struck during this pipe
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaterStrike(!waterStrike)}
                className={`px-4 py-2 rounded-xl font-black text-xs tracking-wider uppercase transition-colors duration-150 active:scale-95 ${
                  waterStrike
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'bg-sunken text-muted border border-line hover:border-brand-400'
                }`}
              >
                {waterStrike ? 'YES - STRIKE RECORDED' : 'NO'}
              </button>
            </div>

            {waterStrike && (
              <div className="mt-4 pt-4 border-t border-cyan-500/40 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="endpipe-flow" className="block text-xs font-bold uppercase mb-1">
                    Est. Flow Rate (L/min) *
                  </label>
                  <input
                    {...invalidField.attrs('endpipe-flow')}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Estimated flow rate (L/min)"
                    aria-required="true"
                    placeholder="e.g. 120"
                    value={waterFlowRate}
                    onChange={(e) => {
                      setWaterFlowRate(e.target.value);
                      invalidField.touched('endpipe-flow');
                    }}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
                <div>
                  <label htmlFor="endpipe-static-level" className="block text-xs font-bold uppercase mb-1">
                    Static Water Level (m)
                  </label>
                  <input
                    id="endpipe-static-level"
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Static water level (m)"
                    placeholder="Optional, e.g. 24.0"
                    value={staticWaterLevel}
                    onChange={(e) => setStaticWaterLevel(e.target.value)}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Air & Compressor Pressures */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="endpipe-air" className="flex items-center gap-1.5 text-xs font-bold uppercase mb-1">
                <Gauge className="w-4 h-4 text-amber-700 dark:text-amber-400" /> Air Pressure (PSI) *
              </label>
              <input
                {...invalidField.attrs('endpipe-air')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Air pressure (PSI)"
                aria-required="true"
                placeholder="e.g. 250"
                value={airPressure}
                onChange={(e) => {
                  setAirPressure(e.target.value);
                  invalidField.touched('endpipe-air');
                }}
                className={`${FIELD} p-2.5`}
              />
            </div>
            <div>
              <label htmlFor="endpipe-compressor" className="flex items-center gap-1.5 text-xs font-bold uppercase mb-1">
                <Gauge className="w-4 h-4 text-orange-700 dark:text-orange-400" /> Compressor Pressure (PSI) *
              </label>
              <input
                {...invalidField.attrs('endpipe-compressor')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Compressor pressure (PSI)"
                aria-required="true"
                placeholder="e.g. 220"
                value={compressorPressure}
                onChange={(e) => {
                  setCompressorPressure(e.target.value);
                  invalidField.touched('endpipe-compressor');
                }}
                className={`${FIELD} p-2.5`}
              />
            </div>
          </div>

          {/* Bit specs & Remarks */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="endpipe-bit-type" className="flex items-center gap-1 text-xs font-bold uppercase mb-1">
                <Wrench className="w-4 h-4 text-cyan-700 dark:text-cyan-400" /> Bit Type
              </label>
              <select
                id="endpipe-bit-type"
                value={bitType}
                onChange={(e) => setBitType(e.target.value)}
                className={`${FIELD} p-2.5`}
              >
                {BIT_TYPE_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="endpipe-remarks" className="flex items-center gap-1 text-xs font-bold uppercase mb-1">
                Remarks
              </label>
              <input
                id="endpipe-remarks"
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="e.g. Hard Quartzite band, smooth rotation..."
                className={`${FIELD} p-2.5`}
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-400">
              {formError}
            </p>
          )}

          {/* Action Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="submit"
              className="flex-1 py-4 px-6 rounded-2xl font-black text-base sm:text-lg uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg active:scale-95 bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-900/20"
            >
              <CheckCircle2 className="w-6 h-6" />
              SAVE PIPE RECORD
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-4 px-6 rounded-2xl font-bold text-sm bg-surface border border-line text-fg hover:border-brand-400"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </ModalShell>
  );
};
