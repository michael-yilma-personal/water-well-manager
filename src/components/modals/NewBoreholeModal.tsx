import React, { useEffect, useRef, useState } from 'react';
import { Borehole } from '../../types';
import {
  BIT_TYPE_OPTIONS,
  BIT_DIAMETER_OPTIONS,
  createRecordId,
} from '../../services/storage';
import { X, Plus, MapPin, Compass, Wrench, Building2 } from 'lucide-react';
import { ModalShell } from '../../ui/ModalShell';
import { FIELD } from '../../ui/field';
import { useInvalidField } from '../../ui/invalidField';
import { geoErrorMessage, geoPermission } from '../../utils/geolocation';
import { typedNumber } from '../../utils/numberInput';

interface NewBoreholeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (borehole: Borehole) => void;
  sunlightMode: boolean;
}

export const NewBoreholeModal: React.FC<NewBoreholeModalProps> = ({
  isOpen,
  onClose,
  onSave,
  sunlightMode,
}) => {
  const [name, setName] = useState('');
  const [project, setProject] = useState('');
  const [client, setClient] = useState('');
  // Measurements are kept as typed and start empty: a sample value in a field
  // is saved as if someone had measured it. Examples are placeholders only.
  const [rigName, setRigName] = useState('');
  const [targetDepth, setTargetDepth] = useState('');
  const [defaultPipeLength, setDefaultPipeLength] = useState('');
  const [bitDiameter, setBitDiameter] = useState('');
  const [bitType, setBitType] = useState(BIT_TYPE_OPTIONS[0]);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [elevation, setElevation] = useState('');
  const [engineHoursStart, setEngineHoursStart] = useState('');
  const [compressorHoursStart, setCompressorHoursStart] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const invalidField = useInvalidField();
  // Which opening of the dialog a GPS request belongs to: a fix that arrives
  // after the dialog was closed and opened again is not written into the new form.
  const opening = useRef(0);

  // Stays mounted between opens, so the initial values above only apply once.
  // Every field is emptied each time it opens: otherwise the second borehole
  // of a session starts with the first one's rig, depths, coordinates and
  // hours, which pass every required check. Nor the last attempt's messages.
  useEffect(() => {
    if (!isOpen) return;
    opening.current += 1;
    setName('');
    setProject('');
    setClient('');
    setRigName('');
    setTargetDepth('');
    setDefaultPipeLength('');
    setBitDiameter('');
    setBitType(BIT_TYPE_OPTIONS[0]);
    setLat('');
    setLng('');
    setElevation('');
    setEngineHoursStart('');
    setCompressorHoursStart('');
    setGpsBusy(false);
    setGpsError(null);
    setFormError(null);
    invalidField.clear();
  }, [isOpen]);

  // Never fails silently: the button says it is working, and a failure is
  // named. The fields are only written on success.
  const handleGetLocation = () => {
    if (gpsBusy) return;
    setGpsError(null);
    if (!('geolocation' in navigator) || !navigator.geolocation) {
      setGpsError(geoErrorMessage(undefined));
      return;
    }
    setGpsBusy(true);
    const asked = opening.current;
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (asked !== opening.current) return;
          setGpsBusy(false);
          setLat(pos.coords.latitude.toFixed(5));
          setLng(pos.coords.longitude.toFixed(5));
          if (pos.coords.altitude !== null && Number.isFinite(pos.coords.altitude)) {
            setElevation(String(Math.round(pos.coords.altitude)));
          }
        },
        (err) => {
          // An unanswered or refused permission prompt ends as a timeout too.
          void geoPermission().then((permission) => {
            if (asked !== opening.current) return;
            setGpsBusy(false);
            setGpsError(geoErrorMessage(err?.code, permission));
          });
        },
        // Without a timeout a device with no fix waits for ever, in silence.
        { enableHighAccuracy: true, timeout: 20000 }
      );
    } catch {
      setGpsBusy(false);
      setGpsError(geoErrorMessage(undefined));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !project) return;

    const depth = typedNumber(targetDepth);
    const pipeLength = typedNumber(defaultPipeLength);
    const diameter = typedNumber(bitDiameter);
    const latitude = typedNumber(lat);
    const longitude = typedNumber(lng);
    const engine = typedNumber(engineHoursStart);
    const compressor = typedNumber(compressorHoursStart);
    // In the order the fields appear: focus goes to the first one refused.
    const refused = (
      [
        [!rigName.trim(), 'nb-rig', 'the drilling rig'],
        [!(depth !== undefined && depth > 0), 'nb-target-depth', 'the target depth'],
        [!(pipeLength !== undefined && pipeLength > 0), 'nb-pipe-length', 'the pipe length'],
        [diameter === undefined, 'nb-bit-diameter', 'the bit diameter'],
        [!(latitude !== undefined && Math.abs(latitude) <= 90), 'nb-lat', 'the latitude (-90 to 90)'],
        [!(longitude !== undefined && Math.abs(longitude) <= 180), 'nb-lng', 'the longitude (-180 to 180)'],
        [!(engine !== undefined && engine >= 0), 'nb-engine-hours', 'the rig engine hours'],
        [!(compressor !== undefined && compressor >= 0), 'nb-compressor-hours', 'the compressor hours'],
      ] as const
    ).filter(([bad]) => bad);
    const missing = refused.map(([, , what]) => what);
    if (
      missing.length > 0 ||
      depth === undefined ||
      pipeLength === undefined ||
      diameter === undefined ||
      latitude === undefined ||
      longitude === undefined ||
      engine === undefined ||
      compressor === undefined
    ) {
      setFormError(`Enter ${missing.join(', ')}.`);
      if (refused.length > 0) invalidField.refuse(refused[0][1]);
      return;
    }
    setFormError(null);
    invalidField.clear();
    const elevationAsl = typedNumber(elevation);

    const newBh: Borehole = {
      // Must be a real UUID: the server's primary key is a uuid column, so a
      // timestamp-shaped id is rejected outright and the borehole - along with
      // every pipe record referencing it - can never sync.
      id: createRecordId('bh'),
      name,
      project,
      // Empty when nobody typed one: a made-up client would be saved as real.
      client: client.trim(),
      rigName: rigName.trim(),
      targetDepth: depth,
      currentDepth: 0,
      defaultPipeLength: pipeLength,
      bitDiameter: diameter,
      bitType,
      gpsCoordinates: {
        lat: latitude,
        lng: longitude,
        // Optional: left out when nobody measured it.
        ...(elevationAsl !== undefined ? { elevation: elevationAsl } : {}),
      },
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      engineHoursStart: engine,
      compressorHoursStart: compressor,
      currentEngineHours: engine,
      currentCompressorHours: compressor,
      casingInstalledDepth: 0,
    };

    onSave(newBh);
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      sunlightMode={sunlightMode}
      maxWidth="max-w-2xl"
      zIndex={50}
      label="New borehole"
    >
      <div
        className="w-full flex flex-col min-h-0 max-h-full rounded-2xl border shadow-2xl overflow-hidden bg-surface border-line text-fg"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-4 border-b flex items-center justify-between bg-navy-900 text-white border-navy-700"
        >
          <div className="flex items-center gap-3">
            <div
              className="p-2 rounded font-black text-sm bg-brand text-white"
            >
              NEW WELL
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                REGISTER NEW BOREHOLE
              </h2>
              <p className="text-xs opacity-80 font-bold uppercase">
                Initialize Rig & Lithology Logging Site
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

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 flex-1 min-h-0 overflow-y-auto">
          {/* Project & Client */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nb-name" className="block text-xs font-black uppercase mb-1 opacity-80">
                Borehole ID / Number *
              </label>
              <input
                id="nb-name"
                type="text"
                required
                placeholder="e.g. BH-2026-08 (Kajiado Well)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`${FIELD} p-3`}
              />
            </div>
            <div>
              <label htmlFor="nb-project" className="block text-xs font-black uppercase mb-1 opacity-80">
                Project Name *
              </label>
              <input
                id="nb-project"
                type="text"
                required
                placeholder="e.g. Rift Valley Water Project"
                value={project}
                onChange={(e) => setProject(e.target.value)}
                className={`${FIELD} p-3`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nb-client" className="block text-xs font-black uppercase mb-1 opacity-80">
                Client / Community
              </label>
              <input
                id="nb-client"
                type="text"
                placeholder="e.g. Nairobi Water Authority"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                className={`${FIELD} p-3`}
              />
            </div>
            <div>
              <label htmlFor="nb-rig" className="block text-xs font-black uppercase mb-1 opacity-80">
                Drilling Rig Unit *
              </label>
              <input
                {...invalidField.attrs('nb-rig')}
                type="text"
                aria-required="true"
                placeholder="e.g. Rig #4 - Schramm T685WS"
                value={rigName}
                onChange={(e) => {
                  setRigName(e.target.value);
                  invalidField.touched('nb-rig');
                }}
                className={`${FIELD} p-3`}
              />
            </div>
          </div>

          {/* Targets & Pipe Length */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="nb-target-depth" className="block text-xs font-black uppercase mb-1 opacity-80">
                Target Depth (m) *
              </label>
              <input
                {...invalidField.attrs('nb-target-depth')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Target depth (m)"
                aria-required="true"
                placeholder="e.g. 160"
                value={targetDepth}
                onChange={(e) => {
                  setTargetDepth(e.target.value);
                  invalidField.touched('nb-target-depth');
                }}
                className={`${FIELD} p-3 text-lg`}
              />
            </div>
            <div>
              <label htmlFor="nb-pipe-length" className="block text-xs font-black uppercase mb-1 opacity-80">
                Pipe Length (m) *
              </label>
              <input
                {...invalidField.attrs('nb-pipe-length')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Pipe length (m)"
                aria-required="true"
                placeholder="e.g. 4.55"
                value={defaultPipeLength}
                onChange={(e) => {
                  setDefaultPipeLength(e.target.value);
                  invalidField.touched('nb-pipe-length');
                }}
                className="w-full p-3 rounded-lg border font-black text-lg text-emerald-700 dark:text-emerald-400 bg-surface border-line"
              />
            </div>
            <div>
              <label htmlFor="nb-bit-diameter" className="block text-xs font-black uppercase mb-1 opacity-80">
                Bit Diameter (in) *
              </label>
              <select
                {...invalidField.attrs('nb-bit-diameter')}
                aria-label="Bit diameter (in)"
                aria-required="true"
                value={bitDiameter}
                onChange={(e) => {
                  setBitDiameter(e.target.value);
                  invalidField.touched('nb-bit-diameter');
                }}
                className={`${FIELD} p-3 text-base`}
              >
                <option value="" disabled>
                  Select…
                </option>
                {BIT_DIAMETER_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}"
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Initial Bit Type */}
          <div>
            <label htmlFor="nb-bit-type" className="block text-xs font-black uppercase mb-1 opacity-80">
              Primary Drill Bit Type
            </label>
            <select
              id="nb-bit-type"
              value={bitType}
              onChange={(e) => setBitType(e.target.value)}
              className={`${FIELD} p-3`}
            >
              {BIT_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          {/* GPS Coordinates */}
          <div className="p-3 rounded-xl border border-line bg-sunken space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-400 flex items-center gap-1">
                <MapPin className="w-4 h-4" /> GPS Field Coordinates
              </span>
              <button
                type="button"
                onClick={handleGetLocation}
                disabled={gpsBusy}
                aria-busy={gpsBusy}
                className="disabled:opacity-70 px-2.5 py-1 rounded-lg bg-brand text-white font-bold text-xs uppercase hover:bg-brand-700 min-h-[36px]"
              >
                {gpsBusy ? 'Detecting GPS…' : 'Auto-Detect GPS'}
              </button>
            </div>
            {gpsError && (
              <p role="alert" className="text-xs font-bold text-red-700 dark:text-red-400">
                {gpsError}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="nb-lat" className="block text-[10px] uppercase font-bold text-muted">
                  Latitude *
                </label>
                <input
                  {...invalidField.attrs('nb-lat')}
                  type="number"
                  step="any"
                  aria-label="Latitude"
                  aria-required="true"
                  placeholder="e.g. -1.31420"
                  value={lat}
                  onChange={(e) => {
                  setLat(e.target.value);
                  invalidField.touched('nb-lat');
                }}
                  className={`${FIELD} p-2 type-data text-sm`}
                />
              </div>
              <div>
                <label htmlFor="nb-lng" className="block text-[10px] uppercase font-bold text-muted">
                  Longitude *
                </label>
                <input
                  {...invalidField.attrs('nb-lng')}
                  type="number"
                  step="any"
                  aria-label="Longitude"
                  aria-required="true"
                  placeholder="e.g. 36.78450"
                  value={lng}
                  onChange={(e) => {
                  setLng(e.target.value);
                  invalidField.touched('nb-lng');
                }}
                  className={`${FIELD} p-2 type-data text-sm`}
                />
              </div>
              <div>
                <label htmlFor="nb-elevation" className="block text-[10px] uppercase font-bold text-muted">
                  Elevation (m ASL)
                </label>
                <input
                  id="nb-elevation"
                  type="number"
                  step="any"
                  aria-label="Elevation (m ASL)"
                  placeholder="Optional, e.g. 1680"
                  value={elevation}
                  onChange={(e) => setElevation(e.target.value)}
                  className={`${FIELD} p-2 type-data text-sm`}
                />
              </div>
            </div>
          </div>

          {/* Rig Hours Initial */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="nb-engine-hours" className="block text-xs font-black uppercase mb-1 opacity-80">
                Rig Engine Hours Start *
              </label>
              <input
                {...invalidField.attrs('nb-engine-hours')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Rig engine hours start"
                aria-required="true"
                placeholder="e.g. 4120.0"
                value={engineHoursStart}
                onChange={(e) => {
                  setEngineHoursStart(e.target.value);
                  invalidField.touched('nb-engine-hours');
                }}
                className={`${FIELD} p-2.5`}
              />
            </div>
            <div>
              <label htmlFor="nb-compressor-hours" className="block text-xs font-black uppercase mb-1 opacity-80">
                Compressor Hours Start *
              </label>
              <input
                {...invalidField.attrs('nb-compressor-hours')}
                type="number"
                step="any"
                inputMode="decimal"
                aria-label="Compressor hours start"
                aria-required="true"
                placeholder="e.g. 3080.0"
                value={compressorHoursStart}
                onChange={(e) => {
                  setCompressorHoursStart(e.target.value);
                  invalidField.touched('nb-compressor-hours');
                }}
                className={`${FIELD} p-2.5`}
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-bold text-red-700 dark:text-red-400">
              {formError}
            </p>
          )}

          {/* Action buttons */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            <button
              type="submit"
              className="flex-1 py-3 px-6 rounded-xl font-black text-base uppercase tracking-wider shadow-sm active:scale-95 border-b-4 bg-brand text-white border-brand-700 hover:bg-brand-700"
            >
              CREATE BOREHOLE SITE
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
