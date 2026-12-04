/** 히든 스팟은 판마다 20곳. 효과는 밟기 전까지 공개하지 않는다. */
import { CELLS, OASIS, ZONES, colOf, rowOf } from './board.ts';
import type { Cell } from './board.ts';
import { shuffle } from './rng.ts';
import type { Trap } from './types.ts';

export const HIDDEN_EFFECTS = ['swap', 'drain', 'gain', 'teleport', 'stride', 'trap'] as const;
export type HiddenEffect = typeof HIDDEN_EFFECTS[number];
export type ChoiceEffect = Extract<HiddenEffect, 'swap' | 'drain' | 'teleport' | 'trap'>;
export interface HiddenSpot { cell: Cell; effect: HiddenEffect; claimedBy: number | null }

export const HIDDEN_GAIN = 8;
export const HIDDEN_DRAIN = -10;

/** Add six safe spots when the game reaches its midpoint. */
export function placeSupplySpots(rng: () => number, traps: readonly Trap[], puddles: readonly Cell[], existing: readonly HiddenSpot[], occupied: readonly Cell[]): HiddenSpot[] {
  const blocked = new Set([...traps.map((trap) => trap.cell), ...puddles, ...existing.map((spot) => spot.cell), ...occupied]);
  const protectedCells = [...OASIS, ...ZONES.flat()];
  const cells = shuffle(rng, [...Array(CELLS).keys()].filter((cell) => !blocked.has(cell) && protectedCells.every((safe) =>
    Math.max(Math.abs(rowOf(cell) - rowOf(safe)), Math.abs(colOf(cell) - colOf(safe))) > 1)));
  const effects = shuffle(rng, [...HIDDEN_EFFECTS]);
  return cells.slice(0, 6).map((cell, i) => ({ cell, effect: effects[i], claimedBy: null }));
}

export function placeHiddenSpots(rng: () => number, traps: readonly Trap[], puddles: readonly Cell[] = []): HiddenSpot[] {
  const blocked = new Set([...traps.map((trap) => trap.cell), ...puddles]);
  const protectedCells = [...OASIS, ...ZONES.flat()];
  const cells = [...Array(CELLS).keys()].filter((cell) => !blocked.has(cell) && protectedCells.every((safe) =>
    Math.max(Math.abs(rowOf(cell) - rowOf(safe)), Math.abs(colOf(cell) - colOf(safe))) > 1));
  const spots: Cell[] = [];
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const candidates = cells.filter((cell) => (rowOf(cell) >= 8 ? 2 : 0) + (colOf(cell) >= 8 ? 1 : 0) === quadrant);
    spots.push(...shuffle(rng, candidates).slice(0, 5));
  }
  if (spots.length < 20) spots.push(...shuffle(rng, cells.filter((cell) => !spots.includes(cell))).slice(0, 20 - spots.length));
  if (spots.length !== 20) throw new Error('HIDDEN_SPOT_SPACE');
  const effects: HiddenEffect[] = shuffle(rng, [...HIDDEN_EFFECTS, ...HIDDEN_EFFECTS, ...HIDDEN_EFFECTS, 'swap', 'teleport'] as HiddenEffect[]);
  return spots.map((cell, i) => ({ cell, effect: effects[i], claimedBy: null }));
}
