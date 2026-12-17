import React, { useState } from 'react';
import { Borehole, DrillingEvent, PipeRecord } from '../../types';
import { listWaterStrikes, strikePipeIds } from '../../utils/waterStrikes';
import {
  FileText,
  Pencil,
  Droplets,
  Layers,
  Search,
  Download,
  Filter,
  CheckCircle,
  Clock,
  ArrowUpDown,
} from 'lucide-react';

interface PipeLogViewProps {
  borehole: Borehole;
  pipeRecords: PipeRecord[];
  /** Water Strike events count as strikes too; see utils/waterStrikes. */
  events: DrillingEvent[];
  /**
   * Opens a pipe for editing (delete lives in there too). Absent when this
   * account may not edit - an Administrator on the rig app.
   */
  onEditPipe?: (record: PipeRecord) => void;
  onExportPDF: () => void;
  onExportExcel: () => void;
}

export const PipeLogView: React.FC<PipeLogViewProps> = ({
  borehole,
  pipeRecords,
  events,
  onEditPipe,
  onExportPDF,
  onExportExcel,
}) => {
  const [search, setSearch] = useState('');
  const [formationFilter, setFormationFilter] = useState<string>('ALL');
  const [showWaterStrikesOnly, setShowWaterStrikesOnly] = useState(false);

  // Extract all unique geological formations for the filter dropdown
  const uniqueFormations = Array.from(
    new Set(pipeRecords.map((r) => r.formation))
  );

  // One definition of a strike for the count, the filter and the row badge:
  // a pipe saved with one, or a Water Strike event that falls on the pipe.
  const strikes = listWaterStrikes(pipeRecords, events);
  const pipesWithStrike = strikePipeIds(strikes);

  // Filter records
  const filtered = pipeRecords.filter((rec) => {
    if (showWaterStrikesOnly && !pipesWithStrike.has(rec.id)) return false;
    if (formationFilter !== 'ALL' && rec.formation !== formationFilter)
      return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        rec.pipeNumber.toString().includes(q) ||
        rec.formation.toLowerCase().includes(q) ||
        rec.operator.toLowerCase().includes(q) ||
        rec.remarks.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Calculate stats for header bar
  const totalMeters = pipeRecords.reduce((sum, r) => sum + r.pipeLength, 0);
  const totalSeconds = pipeRecords.reduce((sum, r) => sum + r.durationSeconds, 0);
  const avgRate =
    totalSeconds > 0
      ? (totalMeters / (totalSeconds / 3600)).toFixed(1)
      : '0.0';
  const strikeCount = strikes.length;

  return (
    <div className="flex flex-col flex-1 max-w-7xl mx-auto w-full px-2 sm:px-4 py-3 sm:py-4 gap-4">
      {/* Top Controls & Summary Banner */}
      <div
        className="p-4 rounded-xl border flex flex-col md:flex-row items-center justify-between gap-4 bg-surface border-line text-fg shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-brand text-white flex items-center justify-center font-black">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black tracking-tight uppercase">
              {borehole.name} — PIPE LOG
            </h2>
            <p className="text-xs opacity-75 font-bold">
              Total Pipes: {pipeRecords.length} | Drilled Depth: {totalMeters.toFixed(2)}m | Drilling Rate: {avgRate} m/hr
            </p>
          </div>
        </div>

        {/* Action Export Buttons */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            onClick={onExportPDF}
            className="flex-1 md:flex-initial py-2 px-3 min-h-[44px] rounded-lg bg-surface border border-line text-fg hover:border-brand-400 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Download className="w-4 h-4" /> Completion Report (PDF)
          </button>
          <button
            onClick={onExportExcel}
            className="flex-1 md:flex-initial py-2 px-3 min-h-[44px] rounded-lg bg-brand hover:bg-brand-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Download className="w-4 h-4" /> Export to Excel
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Search */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3.5 opacity-50" />
          <input
            type="text"
            aria-label="Search pipes"
            placeholder="Search pipe, formation, driller"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border font-bold text-xs sm:text-sm bg-surface border-line text-fg"
          />
        </div>

        {/* Formation Filter */}
        <div className="relative">
          <Filter className="w-4 h-4 absolute left-3 top-3.5 opacity-50" />
          <select
            aria-label="Formation"
            value={formationFilter}
            onChange={(e) => setFormationFilter(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border font-bold text-xs sm:text-sm bg-surface border-line text-fg"
          >
            <option value="ALL">All Formations ({uniqueFormations.length})</option>
            {uniqueFormations.map((form) => (
              <option key={form} value={form}>
                {form}
              </option>
            ))}
          </select>
        </div>

        {/* Water Strike Quick Switch */}
        <button
          onClick={() => setShowWaterStrikesOnly(!showWaterStrikesOnly)}
          className={`py-2.5 px-3 rounded-lg border font-black text-xs uppercase flex items-center justify-center gap-2 transition-colors ${
            showWaterStrikesOnly
              ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
              : 'bg-surface border-line text-fg'
          }`}
        >
          <Droplets className="w-4 h-4" />
          {showWaterStrikesOnly ? 'Showing Water Strikes Only' : `Water Strikes (${strikeCount})`}
        </button>
      </div>

      {onEditPipe && pipeRecords.length > 0 && (
        <p className="text-xs font-bold opacity-70 flex items-center gap-1.5 -mb-1">
          <Pencil className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Tap a pipe to edit or delete it
        </p>
      )}

      {/* Technical Dashboard / Data Grid Table */}
      <div
        className="rounded-xl border overflow-hidden bg-surface border-line shadow-sm"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className="border-b text-xs uppercase tracking-wider font-black bg-sunken text-muted border-line"
              >
                <th className="p-3">Pipe #</th>
                <th className="p-3">Depth From – To</th>
                <th className="p-3">Length</th>
                <th className="p-3">Drilling Time</th>
                <th className="p-3">Drilling Rate</th>
                <th className="p-3">Formation</th>
                <th className="p-3">Water Strike</th>
                <th className="p-3">Air / Compressor (PSI)</th>
                <th className="p-3">Operator & Remarks</th>
              </tr>
            </thead>
            <tbody
              className="divide-y text-xs sm:text-sm font-bold divide-line text-fg"
            >
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center opacity-60">
                    {/* On a phone the table is wider than the screen: the text stays in view. */}
                    <div className="sticky left-8 max-w-[calc(100vw-5.5rem)] md:static md:max-w-none">
                      {pipeRecords.length === 0
                        ? 'No pipes yet. Tap START PIPE on the Rig Control screen to log the first one.'
                        : 'No pipes match your search.'}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const rowStrikes = strikes.filter((s) => s.pipeId === rec.id);
                  const isStrike = rowStrikes.length > 0;
                  return (
                    // The whole row is the edit target. A pencil in a last
                    // column sat two screen-widths off a phone's right edge,
                    // where nobody would ever find it.
                    <tr
                      key={rec.id}
                      onClick={onEditPipe ? () => onEditPipe(rec) : undefined}
                      className={`transition-colors ${onEditPipe ? 'cursor-pointer active:opacity-70' : ''} ${
                        isStrike
                          ? 'bg-cyan-50/80 hover:bg-cyan-100/80 dark:bg-cyan-950/40 dark:hover:bg-cyan-950/70'
                          : 'hover:bg-sunken'
                      }`}
                    >
                      <td className="p-3 font-black text-sm whitespace-nowrap">
                        {onEditPipe ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditPipe(rec);
                            }}
                            aria-label={`Edit pipe ${rec.pipeNumber}`}
                            className="inline-flex items-center gap-1.5 -m-2 p-2 min-h-[44px] rounded-lg text-left"
                          >
                            #{rec.pipeNumber}
                            <Pencil className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          </button>
                        ) : (
                          `#${rec.pipeNumber}`
                        )}
                      </td>
                      <td className="p-3 type-data">
                        {rec.startDepth.toFixed(1)} – {rec.endDepth.toFixed(1)}m
                      </td>
                      <td className="p-3 font-black text-emerald-600 dark:text-emerald-400">
                        {rec.pipeLength.toFixed(2)}m
                      </td>
                      <td className="p-3">
                        {Math.round(rec.durationSeconds / 60)} min
                        {!!rec.pausedSeconds && (
                          <div className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                            +{Math.max(1, Math.round(rec.pausedSeconds / 60))} min paused
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-black">
                          {rec.penetrationRate.toFixed(1)} m/hr
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 opacity-60 shrink-0" />
                          <span className="font-extrabold">
                            {rec.formation}
                          </span>
                        </div>
                      </td>
                      <td className="p-3">
                        {isStrike ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-600 text-white font-black text-[11px] uppercase">
                            <Droplets className="w-3.5 h-3.5" />{' '}
                            {rowStrikes.length > 1
                              ? `${rowStrikes.length} Strikes`
                              : rowStrikes[0].flowRateLpm !== undefined
                                ? `Strike (${rowStrikes[0].flowRateLpm} L/min)`
                                : 'Strike'}
                          </span>
                        ) : (
                          <span className="text-muted font-normal">No</span>
                        )}
                      </td>
                      <td className="p-3 type-data text-xs">
                        {rec.airPressure}/{rec.compressorPressure}
                      </td>
                      <td className="p-3 max-w-xs">
                        <div className="font-black text-xs truncate">
                          {rec.operator}
                        </div>
                        <div className="text-[11px] opacity-75 truncate" title={rec.remarks}>
                          {rec.remarks || '—'}
                        </div>
                        {rec.editedAt && (
                          <div className="text-[10px] font-bold text-blue-600 dark:text-blue-400">
                            Edited {new Date(rec.editedAt).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
