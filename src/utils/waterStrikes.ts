import type { DrillingEvent, PipeRecord } from '../types';
import { finiteNumber } from './untyped';

/**
 * One definition of a water strike, used by every screen and report.
 *
 * A strike is a pipe saved with `waterStrike`, or a `Water Strike` event. An
 * event belongs to the pipe whose start-to-end time contains its timestamp
 * (inclusive; the earlier-numbered pipe wins a tie), otherwise to the last
 * pipe that ended before it. An event whose pipe is itself marked is the same
 * strike: it is counted once and the pipe's details win.
 */
export interface WaterStrike {
  depth: number;
  flowRateLpm?: number;
  staticWaterLevel?: number;
  timestamp: string;
  pipeId?: string;
  source: 'pipe' | 'event';
}

function pipeOfEvent(sortedPipes: PipeRecord[], timestamp: string): PipeRecord | undefined {
  const t = Date.parse(timestamp);
  const containing = sortedPipes.find((p) => Date.parse(p.startTime) <= t && t <= Date.parse(p.endTime));
  if (containing) return containing;
  let last: PipeRecord | undefined;
  for (const p of sortedPipes) {
    const end = Date.parse(p.endTime);
    if (end < t && (!last || end >= Date.parse(last.endTime))) last = p;
  }
  return last;
}

/** The flow and the water level of a strike, each only when it was saved as a number. */
function measured(flow: unknown, level: unknown): Pick<WaterStrike, 'flowRateLpm' | 'staticWaterLevel'> {
  const flowRateLpm = finiteNumber(flow);
  const staticWaterLevel = finiteNumber(level);
  return {
    ...(flowRateLpm !== undefined ? { flowRateLpm } : {}),
    ...(staticWaterLevel !== undefined ? { staticWaterLevel } : {}),
  };
}

/** Every water strike of a borehole, shallowest first. Inputs are not modified. */
export function listWaterStrikes(pipes: PipeRecord[], events: DrillingEvent[]): WaterStrike[] {
  const sortedPipes = [...pipes].sort((a, b) => a.pipeNumber - b.pipeNumber);
  const strikes: WaterStrike[] = [];

  for (const p of sortedPipes) {
    if (!p.waterStrike) continue;
    const d = p.waterStrikeDetails;
    strikes.push({
      depth: finiteNumber(d?.depth) ?? p.endDepth,
      ...measured(d?.flowRateLpm, d?.staticWaterLevel),
      timestamp: p.endTime,
      pipeId: p.id,
      source: 'pipe',
    });
  }

  for (const e of events) {
    if (e.type !== 'Water Strike') continue;
    const owner = pipeOfEvent(sortedPipes, e.timestamp);
    if (owner?.waterStrike) continue; // the same strike; the pipe's details win
    strikes.push({
      depth: finiteNumber(e.details.waterStrikeDepth) ?? e.depthAtEvent,
      ...measured(e.details.waterStrikeLpm, e.details.staticWaterLevel),
      timestamp: e.timestamp,
      ...(owner ? { pipeId: owner.id } : {}),
      source: 'event',
    });
  }

  return strikes.sort(
    (a, b) =>
      a.depth - b.depth ||
      Date.parse(a.timestamp) - Date.parse(b.timestamp) ||
      (a.pipeId ?? '').localeCompare(b.pipeId ?? '')
  );
}

/** Ids of the pipes that carry at least one strike. */
export function strikePipeIds(strikes: WaterStrike[]): Set<string> {
  return new Set(strikes.flatMap((s) => (s.pipeId ? [s.pipeId] : [])));
}
