import React, { useState } from 'react';
import { Borehole, DrillingEvent, EventType, PipeRecord } from '../../types';
import { localDateTime } from '../../utils/localDate';
import { fuelCostText } from '../../utils/currency';
import { plainText } from '../../utils/untyped';
import { listWaterStrikes } from '../../utils/waterStrikes';
import { askConfirm } from '../../saas/confirm';
import {
  AlertTriangle,
  Clock,
  Wrench,
  Droplets,
  Plus,
  Trash2,
  FileText,
  Filter,
} from 'lucide-react';

interface NPTViewProps {
  borehole: Borehole;
  /** Needed to count water strikes the same way every other screen does. */
  pipeRecords: PipeRecord[];
  events: DrillingEvent[];
  onOpenEventModal: (type?: EventType) => void;
  onDeleteEvent: (id: string) => void;
}

export const NPTView: React.FC<NPTViewProps> = ({
  borehole,
  pipeRecords,
  events,
  onOpenEventModal,
  onDeleteEvent,
}) => {
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const uniqueTypes = Array.from(new Set(events.map((e) => e.type)));

  const filtered = events.filter((e) => {
    if (typeFilter !== 'ALL' && e.type !== typeFilter) return false;
    return true;
  });

  const totalNPTMinutes = events
    .filter((e) => e.isNPT)
    .reduce((sum, e) => sum + (e.durationMinutes || 0), 0);
  const totalNPTHours = (totalNPTMinutes / 60).toFixed(1);

  const breakdownCount = events.filter((e) => e.type === 'Breakdown').length;
  const bitChangeCount = events.filter((e) => e.type === 'Bit Change').length;
  const waterStrikeCount = listWaterStrikes(pipeRecords, events).length;

  return (
    <div className="flex flex-col flex-1 max-w-7xl mx-auto w-full px-2 sm:px-4 py-3 sm:py-4 gap-4">
      {/* Header / Summary Card */}
      <div
        className="p-4 sm:p-5 rounded-xl border flex flex-col md:flex-row items-center justify-between gap-4 bg-surface border-line text-fg shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg bg-red-600 text-white flex items-center justify-center font-black">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight">
              Downtime &amp; Events
            </h2>
            <p className="text-xs opacity-80 font-bold">
              Breakdowns, bit changes, refueling, water strikes and other events
            </p>
          </div>
        </div>

        <button
          onClick={() => onOpenEventModal('Breakdown')}
          className="w-full md:w-auto px-4 py-2.5 min-h-[44px] rounded-lg bg-brand hover:bg-brand-700 text-white font-bold text-xs uppercase flex items-center justify-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" /> Log a Breakdown
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          className="border p-3 rounded-lg flex flex-col justify-between bg-surface border-line text-fg shadow-sm"
        >
          <span className="text-[10px] uppercase font-black opacity-60">
            Total Downtime
          </span>
          <span className="text-3xl font-black text-red-600 dark:text-red-400 mt-1">
            {totalNPTHours} <span className="text-base font-bold">hrs</span>
          </span>
          <span className="text-[10px] font-bold opacity-60">
            {totalNPTMinutes} min in total
          </span>
        </div>

        <div
          className="border p-3 rounded-lg flex flex-col justify-between bg-surface border-line text-fg shadow-sm"
        >
          <span className="text-[10px] uppercase font-black opacity-60">
            Breakdowns
          </span>
          <span className="text-3xl font-black mt-1">
            {breakdownCount}
          </span>
          <span className="text-[10px] font-bold opacity-60">
            The rig stopped working
          </span>
        </div>

        <div
          className="border p-3 rounded-lg flex flex-col justify-between bg-surface border-line text-fg shadow-sm"
        >
          <span className="text-[10px] uppercase font-black opacity-60">
            Bit Changes
          </span>
          <span className="text-3xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {bitChangeCount}
          </span>
          <span className="text-[10px] font-bold opacity-60">
            A new drill bit was fitted
          </span>
        </div>

        <div
          className="border p-3 rounded-lg flex flex-col justify-between bg-surface border-line text-fg shadow-sm"
        >
          <span className="text-[10px] uppercase font-black opacity-60">
            Water Strikes
          </span>
          <span className="text-3xl font-black text-cyan-600 dark:text-cyan-400 mt-1">
            {waterStrikeCount}
          </span>
          <span className="text-[10px] font-bold opacity-60">
            Water was found
          </span>
        </div>
      </div>

      {/* Event Filter & Table */}
      <div
        className="rounded-xl border overflow-hidden bg-surface border-line shadow-sm"
      >
        <div className="p-3 border-b border-line flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-black uppercase">
            <Filter className="w-4 h-4 opacity-60" /> Show:
          </div>
          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => setTypeFilter('ALL')}
              className={`px-3 py-1 rounded-lg text-xs font-black uppercase border ${
                typeFilter === 'ALL'
                  ? 'bg-brand text-white border-brand'
                  : 'bg-surface text-fg border-line'
              }`}
            >
              All ({events.length})
            </button>
            {uniqueTypes.map((type) => (
              <button
                key={type}
                onClick={() => setTypeFilter(type)}
                className={`px-3 py-1 rounded-lg text-xs font-black uppercase border ${
                  typeFilter === type
                    ? 'bg-brand text-white border-brand'
                    : 'bg-surface text-fg border-line'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className="border-b text-xs uppercase tracking-wider font-black bg-sunken text-muted border-line"
              >
                <th className="p-3">Time & Date</th>
                <th className="p-3">Event Type</th>
                <th className="p-3">Downtime</th>
                <th className="p-3">Depth (m)</th>
                <th className="p-3">Description</th>
                <th className="p-3">Logged By</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody
              className="divide-y text-xs sm:text-sm font-bold divide-line text-fg"
            >
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center opacity-60">
                    {/* On a phone the table is wider than the screen: the text stays in view. */}
                    <div className="sticky left-8 max-w-[calc(100vw-5.5rem)] md:static md:max-w-none">
                      {events.length === 0
                        ? 'No events yet. Log one with the buttons on the Rig Control screen.'
                        : 'No events of this type. Tap All to see every event.'}
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((evt) => (
                  <tr
                    key={evt.id}
                    className="transition-colors hover:bg-sunken"
                  >
                    <td className="p-3 type-data text-xs">
                      {localDateTime(evt.timestamp)}
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-1 rounded whitespace-nowrap font-black text-xs uppercase ${
                          evt.type === 'Breakdown'
                            ? 'bg-red-50 text-red-700 border border-red-300 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40'
                            : evt.type === 'Water Strike'
                              ? 'bg-cyan-50 text-cyan-800 border border-cyan-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                              : 'bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40'
                        }`}
                      >
                        {evt.type}
                      </span>
                    </td>
                    <td className="p-3 font-black">
                      {evt.type === 'Drilling Paused' && !evt.details?.resumedAt ? (
                        <span className="text-amber-600 dark:text-amber-400 uppercase">Paused now</span>
                      ) : evt.isNPT ? (
                        <span className="text-red-600 dark:text-red-400">
                          {evt.durationMinutes ?? 0} min
                        </span>
                      ) : (
                        <span className="text-muted">0 min</span>
                      )}
                    </td>
                    <td className="p-3 type-data">
                      {evt.depthAtEvent ? `${evt.depthAtEvent}m` : '—'}
                    </td>
                    <td className="p-3 max-w-sm">
                      <div className="font-bold">{evt.title}</div>
                      {fuelCostText(evt.details) && (
                        <div className="text-xs mt-0.5">Fuel cost: {fuelCostText(evt.details)}</div>
                      )}
                      {plainText(evt.details?.notes) && (
                        <div className="text-xs opacity-75 mt-0.5">
                          {plainText(evt.details.notes)}
                        </div>
                      )}
                    </td>
                    <td className="p-3 font-semibold">{evt.operator}</td>
                    <td className="p-3 text-right">
                      <button
                        onClick={async () => {
                          if (
                            await askConfirm(
                              `Delete the event “${evt.type}”?`
                            )
                          ) {
                            onDeleteEvent(evt.id);
                          }
                        }}
                        className="p-1.5 rounded hover:bg-red-500/20 text-red-600 dark:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
