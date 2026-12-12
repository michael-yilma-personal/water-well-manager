/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ActivePipeTimer, PipePause } from '../types';
import { closeOpenPause, drillingSeconds, pausedSeconds } from './pipePause';

export interface PipeEndMetrics {
  endTime: string;
  pauses: PipePause[];
  pausedSeconds: number;
  durationSeconds: number;
  penetrationRate: number;
}

/**
 * What a pipe's record says about its end, given the instant End Pipe was
 * pressed. Pure: nothing here reads the clock, so the time the End Pipe
 * dialog stays open is not drilling time, and what the dialog shows is what
 * is saved. A pause still open at `endIso` is closed at that instant.
 */
export function pipeEndMetrics(
  timer: Pick<ActivePipeTimer, 'startTime' | 'pauses'>,
  pipeLength: number,
  endIso: string
): PipeEndMetrics {
  const endMs = Date.parse(endIso);
  const pauses = closeOpenPause(timer.pauses, endIso);
  // An unreadable instant (a damaged stored timer) gives NaN, and Math.max
  // passes NaN on: a record is never saved with NaN seconds or a NaN rate.
  const drilled = drillingSeconds({ startTime: timer.startTime, pauses }, endMs);
  const durationSeconds = Number.isFinite(drilled) ? Math.max(1, drilled) : 1;
  const paused = pausedSeconds(pauses, endMs);
  const rate = pipeLength / (durationSeconds / 3600);
  return {
    endTime: endIso,
    pauses,
    pausedSeconds: Number.isFinite(paused) ? paused : 0,
    durationSeconds,
    penetrationRate: Number.isFinite(rate) ? Math.round(rate * 100) / 100 : 0,
  };
}
