/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Borehole, PipeRecord } from '../types';

const usable = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The depth the field app shows and starts the next pipe from: never less
 * than the deepest end depth of the borehole's saved pipes (RF-234). A stored
 * `currentDepth` that fell behind the pipe log must not start the next pipe
 * inside metres already drilled.
 *
 * Pure. Pipes of other boreholes are ignored, as is anything that is not a
 * finite number; with nothing usable the depth is 0. Deleted pipes are the
 * caller's business: they are not in the device's list.
 */
export function effectiveDepth(
  borehole: Pick<Borehole, 'id' | 'currentDepth'>,
  pipes: PipeRecord[]
): number {
  let depth = usable(borehole.currentDepth) ? borehole.currentDepth : 0;
  for (const pipe of pipes) {
    if (pipe.boreholeId === borehole.id && usable(pipe.endDepth) && pipe.endDepth > depth) {
      depth = pipe.endDepth;
    }
  }
  return depth;
}
