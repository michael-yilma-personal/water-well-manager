import React from 'react';
import { Borehole, PipeRecord, DrillingEvent } from '../../types';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { TrendingUp, Layers, Activity, Clock, Droplets } from 'lucide-react';
import { listWaterStrikes, strikePipeIds } from '../../utils/waterStrikes';

const FORMATION_COLORS = [
  '#0E8A86',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
];

const TOOLTIP = {
  backgroundColor: '#0B1F33',
  borderColor: '#0E8A86',
  borderRadius: '8px',
  color: '#FFFFFF',
  fontWeight: 800,
};

/** Formation names are long ("Fractured Basalt (Water Bearing)"): break them on words. */
const LABEL_LINE_CHARS = 16;
function labelLines(name: string): string[] {
  const lines: string[] = [];
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= LABEL_LINE_CHARS) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines.length > 0 ? lines : [name];
}

/**
 * A bar's label, slanted and wrapped. The axis used to drop labels that did
 * not fit side by side; slanted ones need no more room than the bar has.
 */
const FormationTick = ({
  x,
  y,
  payload,
  fill,
}: {
  x?: number | string;
  y?: number | string;
  payload?: { value?: string | number };
  fill?: string;
}) => (
  <g transform={`translate(${Number(x ?? 0)},${Number(y ?? 0) + 8}) rotate(-35)`}>
    <text textAnchor="end" fontSize={10} fontWeight={800} fill={fill}>
      {labelLines(String(payload?.value ?? '')).map((line, i) => (
        <tspan key={i} x={0} dy={i === 0 ? 0 : 11}>
          {line}
        </tspan>
      ))}
    </text>
  </g>
);

interface AnalyticsViewProps {
  borehole: Borehole;
  pipeRecords: PipeRecord[];
  events: DrillingEvent[];
  sunlightMode: boolean;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  borehole,
  pipeRecords,
  events,
  sunlightMode,
}) => {
  const gridStroke = sunlightMode ? '#D9E1E9' : '#22405E';
  const axisStroke = sunlightMode ? '#52637A' : '#9AABBE';

  // The same strikes as the Pipe Log, the Downtime tab and the reports.
  const pipesWithStrike = strikePipeIds(listWaterStrikes(pipeRecords, events));

  // Chart 1: Penetration rate by depth
  const depthChartData = pipeRecords.map((r) => ({
    depth: r.endDepth,
    rate: Number(r.penetrationRate.toFixed(1)),
    pipeNum: r.pipeNumber,
    formation: r.formation,
  }));

  // Chart 2: Total meters drilled per geological formation
  const formationTotals: { [key: string]: number } = {};
  pipeRecords.forEach((r) => {
    formationTotals[r.formation] =
      (formationTotals[r.formation] || 0) + r.pipeLength;
  });
  const formationChartData = Object.keys(formationTotals).map((name) => ({
    name,
    meters: Number(formationTotals[name].toFixed(1)),
  }));
  // Room under the axis for the slanted labels: the longest line sets how far
  // down they reach, the number of lines how thick they are.
  const formationLabels = formationChartData.map((d) => labelLines(d.name));
  const formationAxisHeight =
    14 +
    Math.max(0, ...formationLabels.flat().map((line) => line.length)) * 3.4 +
    Math.max(1, ...formationLabels.map((lines) => lines.length)) * 10;

  // Chart 3: Productive vs NPT hours breakdown
  const totalDrillSecs = pipeRecords.reduce(
    (sum, r) => sum + r.durationSeconds,
    0
  );
  const prodHours = Number((totalDrillSecs / 3600).toFixed(1));
  const nptMinutes = events
    .filter((e) => e.isNPT)
    .reduce((sum, e) => sum + (e.durationMinutes || 0), 0);
  const nptHours = Number((nptMinutes / 60).toFixed(1));

  const timeBreakdownData = [
    { name: 'Drilling (Productive)', value: prodHours, color: '#4ADE80' },
    { name: 'Downtime', value: nptHours, color: '#F87171' },
  ];

  return (
    <div className="flex flex-col flex-1 max-w-7xl mx-auto w-full px-2 sm:px-4 py-3 sm:py-4 gap-4">
      {/* Header Banner */}
      <div
        className="p-4 rounded-xl border flex items-center justify-between bg-surface border-line text-fg shadow-sm"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center font-black">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black tracking-tight uppercase">
              STRATA LITHOLOGY & PENETRATION PERFORMANCE ANALYTICS
            </h2>
            <p className="text-xs opacity-75 font-bold">
              Real-Time ROP Trends, Geological Horizons, & Efficiency Metrics
            </p>
          </div>
        </div>
      </div>

      {/* Grid of Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: ROP vs Depth */}
        <div
          className="p-4 rounded-xl border flex flex-col bg-surface border-line text-fg shadow-sm"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-accent" /> Rate of
              Penetration (m/hr) vs. Depth (m)
            </h3>
            <span className="text-[10px] font-bold opacity-60">
              Pipes #1–#{pipeRecords.length}
            </span>
          </div>

          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={depthChartData}
                margin={{ top: 10, right: 20, left: -10, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={gridStroke}
                />
                <XAxis
                  dataKey="depth"
                  unit="m"
                  stroke={axisStroke}
                  fontSize={11}
                  fontWeight={800}
                />
                <YAxis
                  unit="m/h"
                  stroke={axisStroke}
                  fontSize={11}
                  fontWeight={800}
                />
                <Tooltip
                  contentStyle={TOOLTIP}
                />
                <Area
                  type="monotone"
                  dataKey="rate"
                  name="ROP (m/hr)"
                  stroke="#0E8A86"
                  strokeWidth={3}
                  fill="#0E8A86"
                  fillOpacity={0.25}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Meters per Formation */}
        <div
          className="p-4 rounded-xl border flex flex-col bg-surface border-line text-fg shadow-sm"
        >
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" /> Meters Drilled by
              Geological Formation
            </h3>
            <span className="text-[10px] font-bold opacity-60">
              Lithology Summary
            </span>
          </div>

          <div className="h-64 sm:h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={formationChartData}
                margin={{ top: 10, right: 20, left: 20, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={gridStroke}
                />
                {/* interval 0: every bar is labelled, however long the name. */}
                <XAxis
                  dataKey="name"
                  stroke={axisStroke}
                  interval={0}
                  height={formationAxisHeight}
                  tick={<FormationTick fill={axisStroke} />}
                />
                <YAxis
                  unit="m"
                  stroke={axisStroke}
                  fontSize={11}
                  fontWeight={800}
                />
                <Tooltip
                  contentStyle={TOOLTIP}
                />
                <Bar
                  dataKey="meters"
                  name="Meters Drilled"
                  fill="#3B82F6"
                  radius={[6, 6, 0, 0]}
                >
                  {formationChartData.map((entry, idx) => (
                    <Cell
                      key={`cell-${idx}`}
                      fill={FORMATION_COLORS[idx % FORMATION_COLORS.length]}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Second Row: Time Efficiency & Stratigraphic Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Time Pie Chart */}
        <div
          className="p-4 rounded-xl border flex flex-col items-center justify-center bg-surface border-line text-fg shadow-sm"
        >
          <h3 className="font-black text-xs uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Rig Efficiency
            (Drilling vs Downtime)
          </h3>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={timeBreakdownData}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={70}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {timeBreakdownData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex gap-4 text-xs font-black mt-2">
            <span className="text-emerald-600 dark:text-emerald-400">
              ● Productive: {prodHours} hrs
            </span>
            <span className="text-red-600 dark:text-red-400">● Downtime: {nptHours} hrs</span>
          </div>
        </div>

        {/* Strata Log List */}
        <div
          className="lg:col-span-2 p-4 rounded-xl border flex flex-col bg-surface border-line text-fg shadow-sm"
        >
          <h3 className="font-black text-xs uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-amber-600 dark:text-amber-400" /> Subsurface Lithology
            Profile ({borehole.name})
          </h3>

          <div className="space-y-2 overflow-y-auto max-h-52 pr-1">
            {pipeRecords.length === 0 ? (
              <p className="text-xs opacity-60">No pipes drilled yet.</p>
            ) : (
              pipeRecords.map((r) => (
                <div
                  key={r.id}
                  className={`p-2.5 rounded-lg border flex items-center justify-between text-xs font-bold ${
                    pipesWithStrike.has(r.id)
                      ? 'bg-cyan-50 border-cyan-400 text-cyan-900 dark:bg-cyan-950/50 dark:text-cyan-300'
                      : 'bg-sunken border-line text-fg'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-black px-2 py-0.5 rounded bg-navy-900 text-brand-300">
                      #{r.pipeNumber}
                    </span>
                    <span className="type-data">
                      {r.startDepth}m → {r.endDepth}m
                    </span>
                    <span className="font-extrabold uppercase">
                      {r.formation}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {pipesWithStrike.has(r.id) && (
                      <span className="px-2 py-0.5 rounded bg-cyan-600 text-white font-black uppercase text-[10px] flex items-center gap-1">
                        <Droplets className="w-3 h-3" /> Water Strike
                      </span>
                    )}
                    <span className="type-data opacity-80">
                      {r.penetrationRate.toFixed(1)} m/hr
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
