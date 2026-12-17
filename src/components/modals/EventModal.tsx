import React, { useRef, useState } from 'react';
import {
  Borehole,
  DrillingEvent,
  EventType,
} from '../../types';
import {
  FORMATION_OPTIONS,
  BIT_TYPE_OPTIONS,
  BIT_DIAMETER_OPTIONS,
  DrillingStorage,
} from '../../services/storage';
import { preparePhoto } from '../../services/photos';
import { queuePhotoUpload } from '../../services/photoQueue';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Droplets,
  Fuel,
  Camera,
  Layers,
  Link2,
  Clock,
  MapPin,
} from 'lucide-react';
import { ModalShell } from '../../ui/ModalShell';
import { FIELD } from '../../ui/field';
import { useInvalidField } from '../../ui/invalidField';
import { typedNumber, typedWholeNumber } from '../../utils/numberInput';
import { CURRENCIES, fuelCostError } from '../../utils/currency';

/** Downtime: these are the event types whose duration is counted as lost time. */
const isDowntime = (type: EventType): boolean =>
  type === 'Breakdown' ||
  type === 'Bit Change' ||
  type === 'Refueling' ||
  type === 'Maintenance';

interface EventModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventType: EventType | null;
  borehole: Borehole;
  operator: string;
  onSaveEvent: (event: Omit<DrillingEvent, 'id'>) => void;
  sunlightMode: boolean;
}

export const EventModal: React.FC<EventModalProps> = ({
  isOpen,
  onClose,
  eventType,
  borehole,
  operator,
  onSaveEvent,
  sunlightMode,
}) => {
  const [title, setTitle] = useState<string>('');
  // Measurements are kept as typed, so a field can be empty: nothing here is
  // offered as a value nobody measured. Hours carried from the borehole stay.
  const [durationMinutes, setDurationMinutes] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [fuelLiters, setFuelLiters] = useState<string>('');
  const [fuelCost, setFuelCost] = useState<string>('');
  const [fuelCurrency, setFuelCurrency] = useState<string>('');
  const [engineHours, setEngineHours] = useState<string>(
    String(borehole.currentEngineHours)
  );
  const [compressorHours, setCompressorHours] = useState<string>(
    String(borehole.currentCompressorHours)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const invalidField = useInvalidField();
  // The event happened when its button was pressed, which is when this dialog
  // opened; the time spent filling it in does not move the saved timestamp.
  const openedAt = useRef(new Date().toISOString());
  const [newBitType, setNewBitType] = useState<string>(
    borehole.bitType || BIT_TYPE_OPTIONS[0]
  );
  const [newBitDiameter, setNewBitDiameter] = useState<number>(
    borehole.bitDiameter || 8.5
  );
  const [newFormation, setNewFormation] = useState<string>(
    FORMATION_OPTIONS[0]
  );
  const [waterStrikeLpm, setWaterStrikeLpm] = useState<string>('');
  const [staticWaterLevel, setStaticWaterLevel] = useState<string>('');
  // previewUrl is a small data URL for display only. The record stores the
  // photo's filename; the bytes live on the filesystem and upload separately.
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [photoPreview, setPhotoPreview] = useState<string | undefined>(undefined);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // This modal stays mounted between opens, so reset every field each time it
  // opens — not just when the event type changes. Otherwise the previous event's
  // notes and photo are silently saved onto the next event of the same type.
  React.useEffect(() => {
    if (!isOpen || !eventType) return;

    openedAt.current = new Date().toISOString();
    setFormError(null);
    invalidField.clear();
    setNotes('');
    setPhotoUrl(undefined);
    setDurationMinutes('');
    setFuelLiters('');
    setFuelCost('');
    setFuelCurrency(DrillingStorage.getFuelCurrency());
    setEngineHours(String(borehole.currentEngineHours));
    setCompressorHours(String(borehole.currentCompressorHours));
    setNewBitType(borehole.bitType || BIT_TYPE_OPTIONS[0]);
    setNewBitDiameter(borehole.bitDiameter || 8.5);
    setNewFormation(FORMATION_OPTIONS[0]);
    setWaterStrikeLpm('');
    setStaticWaterLevel('');

    if (eventType) {
      switch (eventType) {
        case 'Breakdown':
          setTitle('Hydraulic / Rig Breakdown');
          break;
        case 'Rod Connection':
          setTitle('Add drill rod / Pipe Connection');
          break;
        case 'Bit Change':
          setTitle('Changed Drill Bit');
          break;
        case 'Refueling':
          setTitle('Rig Diesel Refueling');
          break;
        case 'Maintenance':
          setTitle('Rig Maintenance');
          break;
        case 'Water Strike':
          setTitle('Water Strike');
          break;
        case 'Change Formation':
          setTitle('Formation Change');
          break;
        case 'Take Photo':
          setTitle('Site Photo');
          break;
        default:
          setTitle(eventType);
      }
    }
  }, [isOpen, eventType, borehole.id]);

  if (!eventType) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      // Downscale and write to the filesystem rather than holding a base64
      // copy in the record: a single 3MB photo would otherwise consume most of
      // the ~5MB localStorage quota and take the rest of the log down with it.
      const prepared = await preparePhoto(file);
      setPhotoUrl(prepared.fileName);
      setPhotoPreview(prepared.previewUrl);
      queuePhotoUpload(prepared);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : String(err));
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    const isNPT = isDowntime(eventType);
    // Minutes are stored in an integer column: a decimal there is rejected by
    // the database for good and the event would never upload.
    const duration = typedWholeNumber(durationMinutes);
    const litres = typedNumber(fuelLiters);
    const cost = typedNumber(fuelCost);
    const strikeLpm = typedNumber(waterStrikeLpm);
    const invalid = (n: number | undefined) => n === undefined || n < 0;
    const refuse = (fieldId: string, message: string) => {
      setFormError(message);
      invalidField.refuse(fieldId);
    };
    if (durationMinutes.trim() !== '' && duration === undefined) {
      return refuse('event-duration', 'Enter the duration in whole minutes, without a decimal.');
    }
    if (duration !== undefined && duration < 0) {
      return refuse('event-duration', 'The duration cannot be negative.');
    }
    if (isNPT && duration === undefined) {
      return refuse('event-duration', 'Enter how long this stopped drilling, in minutes.');
    }
    if (eventType === 'Refueling' && invalid(litres)) {
      return refuse('event-fuel-liters', 'Enter the litres of diesel added.');
    }
    // The cost is optional: a driller may not know it at the rig.
    if (eventType === 'Refueling' && cost !== undefined && cost < 0) {
      return refuse('event-fuel-cost', 'The total cost cannot be negative.');
    }
    const costError = eventType === 'Refueling' ? fuelCostError(cost, fuelCurrency) : null;
    if (costError) return refuse('event-fuel-currency', costError);
    const currency = eventType === 'Refueling' && cost !== undefined ? fuelCurrency : undefined;
    if (eventType === 'Water Strike' && invalid(strikeLpm)) {
      return refuse('event-strike-lpm', 'Enter the estimated discharge of the water strike.');
    }
    setFormError(null);
    invalidField.clear();

    onSaveEvent({
      boreholeId: borehole.id,
      type: eventType,
      title: title || eventType,
      timestamp: openedAt.current,
      durationMinutes: duration,
      isNPT,
      operator,
      depthAtEvent: borehole.currentDepth,
      details: {
        fuelLiters: eventType === 'Refueling' ? litres : undefined,
        fuelCost: eventType === 'Refueling' ? cost : undefined,
        fuelCurrency: currency,
        engineHours:
          eventType === 'Refueling' ? typedNumber(engineHours) : undefined,
        compressorHours:
          eventType === 'Refueling' ? typedNumber(compressorHours) : undefined,
        newBitType: eventType === 'Bit Change' ? newBitType : undefined,
        newBitDiameter:
          eventType === 'Bit Change' ? Number(newBitDiameter) : undefined,
        newFormation:
          eventType === 'Change Formation' ? newFormation : undefined,
        waterStrikeLpm:
          eventType === 'Water Strike' ? strikeLpm : undefined,
        waterStrikeDepth:
          eventType === 'Water Strike' ? borehole.currentDepth : undefined,
        staticWaterLevel:
          eventType === 'Water Strike' ? typedNumber(staticWaterLevel) : undefined,
        photoUrl,
        notes,
      },
      synced: false,
    });
    if (currency) DrillingStorage.saveFuelCurrency(currency);
    onClose();
  };

  const getEventIcon = () => {
    switch (eventType) {
      case 'Breakdown':
        return <AlertTriangle className="w-6 h-6 text-red-700 dark:text-red-400" />;
      case 'Rod Connection':
        return <Link2 className="w-6 h-6 text-cyan-700 dark:text-cyan-400" />;
      case 'Bit Change':
        return <Wrench className="w-6 h-6 text-amber-700 dark:text-amber-400" />;
      case 'Refueling':
        return <Fuel className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />;
      case 'Maintenance':
        return <Wrench className="w-6 h-6 text-purple-700 dark:text-purple-400" />;
      case 'Water Strike':
        return <Droplets className="w-6 h-6 text-cyan-700 dark:text-cyan-400" />;
      case 'Change Formation':
        return <Layers className="w-6 h-6 text-blue-700 dark:text-blue-400" />;
      case 'Take Photo':
        return <Camera className="w-6 h-6 text-amber-700 dark:text-amber-400" />;
      default:
        return <Clock className="w-6 h-6 text-fg" />;
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      sunlightMode={sunlightMode}
      maxWidth="max-w-xl"
      zIndex={50}
      label="Log drilling event"
    >
      <div
        className="w-full flex flex-col min-h-0 max-h-full rounded-2xl border shadow-2xl overflow-hidden transition-colors bg-surface border-line text-fg"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 border-b flex items-center justify-between bg-sunken border-line text-fg"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-surface border border-line">{getEventIcon()}</div>
            <div>
              <h2 className="text-lg sm:text-xl font-black leading-tight uppercase">
                {eventType}
              </h2>
              <p className="text-xs opacity-80 font-bold">
                Depth: {borehole.currentDepth.toFixed(2)} m
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-surface border border-line hover:border-brand-400"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* Common Event Title & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="event-title" className="block text-xs font-bold uppercase mb-1">
                Event Title
              </label>
              <input
                id="event-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`${FIELD} p-3`}
              />
            </div>
            <div>
              <label htmlFor="event-duration" className="block text-xs font-bold uppercase mb-1">
                Duration (min){isDowntime(eventType) ? ' *' : ''}
              </label>
              {/* step stays "any": with a step of 1 the browser blocks a decimal
                  with its own bubble and the form's message is never shown. */}
              <input
                {...invalidField.attrs('event-duration')}
                type="number"
                step="any"
                inputMode="numeric"
                aria-label="Duration (min)"
                aria-required={isDowntime(eventType)}
                placeholder={isDowntime(eventType) ? 'e.g. 30' : 'Optional'}
                value={durationMinutes}
                onChange={(e) => {
                  setDurationMinutes(e.target.value);
                  invalidField.touched('event-duration');
                }}
                className={`${FIELD} p-3`}
              />
            </div>
          </div>

          {/* Special Field: REFUELING */}
          {eventType === 'Refueling' && (
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 space-y-3">
              <div className="font-black text-sm uppercase text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <Fuel className="w-4 h-4" /> Refueling Details
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div className="col-span-2">
                  <label htmlFor="event-fuel-liters" className="block text-xs font-bold uppercase mb-1">
                    Diesel Added (Liters) *
                  </label>
                  <input
                    {...invalidField.attrs('event-fuel-liters')}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Diesel added (liters)"
                    aria-required="true"
                    placeholder="e.g. 200"
                    value={fuelLiters}
                    onChange={(e) => {
                      setFuelLiters(e.target.value);
                      invalidField.touched('event-fuel-liters');
                    }}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
                <div>
                  <label htmlFor="event-fuel-cost" className="block text-xs font-bold uppercase mb-1">
                    Total Cost
                  </label>
                  <input
                    {...invalidField.attrs('event-fuel-cost')}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Total cost"
                    placeholder="Optional"
                    value={fuelCost}
                    onChange={(e) => {
                      setFuelCost(e.target.value);
                      invalidField.touched('event-fuel-cost');
                    }}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
                <div>
                  <label htmlFor="event-fuel-currency" className="block text-xs font-bold uppercase mb-1">
                    Currency
                  </label>
                  <select
                    {...invalidField.attrs('event-fuel-currency')}
                    aria-label="Currency"
                    value={fuelCurrency}
                    onChange={(e) => {
                      setFuelCurrency(e.target.value);
                      invalidField.touched('event-fuel-currency');
                    }}
                    className={`${FIELD} p-2.5`}
                  >
                    <option value="">Choose…</option>
                    {CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} – {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="event-engine-hours" className="block text-xs font-bold uppercase mb-1">
                    Rig Engine Hours
                  </label>
                  <input
                    id="event-engine-hours"
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={engineHours}
                    onChange={(e) => setEngineHours(e.target.value)}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
                <div>
                  <label htmlFor="event-compressor-hours" className="block text-xs font-bold uppercase mb-1">
                    Compressor Hours
                  </label>
                  <input
                    id="event-compressor-hours"
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={compressorHours}
                    onChange={(e) => setCompressorHours(e.target.value)}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Special Field: BIT CHANGE */}
          {eventType === 'Bit Change' && (
            <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-50 dark:bg-amber-950/20 space-y-3">
              <div className="font-black text-sm uppercase text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                <Wrench className="w-4 h-4" /> New Drill Bit
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="event-bit-type" className="block text-xs font-bold uppercase mb-1">
                    New Bit Type
                  </label>
                  <select
                    id="event-bit-type"
                    value={newBitType}
                    onChange={(e) => setNewBitType(e.target.value)}
                    className={`${FIELD} p-2.5`}
                  >
                    {BIT_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="event-bit-diameter" className="block text-xs font-bold uppercase mb-1">
                    Bit Diameter (Inches)
                  </label>
                  <select
                    id="event-bit-diameter"
                    value={newBitDiameter}
                    onChange={(e) => setNewBitDiameter(Number(e.target.value))}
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
            </div>
          )}

          {/* Special Field: WATER STRIKE */}
          {eventType === 'Water Strike' && (
            <div className="p-4 rounded-xl border border-cyan-500/40 bg-cyan-50 dark:bg-cyan-950/20 space-y-3">
              <div className="font-black text-sm uppercase text-cyan-700 dark:text-cyan-400 flex items-center gap-1.5">
                <Droplets className="w-4 h-4" /> Water Strike Details
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label htmlFor="event-strike-lpm" className="block text-xs font-bold uppercase mb-1">
                    Estimated Discharge (L/min) *
                  </label>
                  <input
                    {...invalidField.attrs('event-strike-lpm')}
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Estimated discharge (L/min)"
                    aria-required="true"
                    placeholder="e.g. 180"
                    value={waterStrikeLpm}
                    onChange={(e) => {
                      setWaterStrikeLpm(e.target.value);
                      invalidField.touched('event-strike-lpm');
                    }}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
                <div>
                  <label htmlFor="event-static-level" className="block text-xs font-bold uppercase mb-1">
                    Static Water Level (m)
                  </label>
                  <input
                    id="event-static-level"
                    type="number"
                    step="any"
                    inputMode="decimal"
                    aria-label="Static water level (m)"
                    placeholder="Optional"
                    value={staticWaterLevel}
                    onChange={(e) => setStaticWaterLevel(e.target.value)}
                    className={`${FIELD} p-2.5`}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Special Field: CHANGE FORMATION */}
          {eventType === 'Change Formation' && (
            <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-50 dark:bg-blue-950/20 space-y-3">
              <div className="font-black text-sm uppercase text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                <Layers className="w-4 h-4" /> New Formation
              </div>
              <select
                aria-label="New formation"
                value={newFormation}
                onChange={(e) => setNewFormation(e.target.value)}
                className={`${FIELD} p-3`}
              >
                {FORMATION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Special Field: TAKE PHOTO / ATTACH IMAGE */}
          <div className="p-4 rounded-xl border border-line space-y-3">
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase">
              <Camera className="w-4 h-4 text-amber-700 dark:text-amber-400" />
              Add a Site Photo
            </label>
            <div className="flex items-center gap-3">
              <label className="cursor-pointer py-2 px-4 rounded-lg bg-surface border border-line text-fg hover:border-brand-400 font-bold text-xs">
                Take or Choose a Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
              {photoPreview && (
                <span className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                  ✓ Photo added
                </span>
              )}
            </div>
            {photoPreview && (
              <div className="relative mt-2 rounded-lg overflow-hidden border border-line max-h-48">
                <img
                  src={photoPreview}
                  alt="Site photo"
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-0 inset-x-0 bg-black/70 p-1.5 text-[10px] text-white type-data flex justify-between">
                  <span>Depth: {borehole.currentDepth}m</span>
                  <span>{new Date().toLocaleTimeString()}</span>
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="event-notes" className="block text-xs font-bold uppercase mb-1">
              Remarks
            </label>
            <textarea
              id="event-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Enter additional details..."
              className={`${FIELD} p-3 text-sm`}
            />
          </div>

          {formError && (
            <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-400">
              {formError}
            </p>
          )}

          {/* Submit Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="submit"
              className="flex-1 py-4 px-6 rounded-2xl font-black text-base uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg active:scale-95 bg-brand text-white hover:bg-brand-700"
            >
              <CheckCircle2 className="w-5 h-5" />
              SAVE FIELD EVENT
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
