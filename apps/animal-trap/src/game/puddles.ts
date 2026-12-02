/** 판마다 생기는 통과 불가 웅덩이. 덫·출발 구역·오아시스와 겹치지 않고 모든 팀의 길을 남긴다. */
import { OASIS, SPAWN_CELL, ZONES, cellOf, neighbors, rowOf, colOf } from './board.ts';
import type { Cell } from './board.ts';
import { shuffle } from './rng.ts';
import type { Trap } from './types.ts';

function distance(start: Cell, blocked: ReadonlySet<Cell>): number {
  const queue: { cell: Cell; steps: number }[] = [{cell:start,steps:0}], seen = new Set<Cell>([start]);
  for (let head = 0; head < queue.length; head++) {
    const {cell,steps} = queue[head];
    if (OASIS.includes(cell)) return steps;
    for (const next of neighbors(cell)) if (!blocked.has(next) && !seen.has(next)) { seen.add(next); queue.push({cell:next,steps:steps+1}); }
  }
  return Infinity;
}

export function placePuddles(rng: () => number, traps: readonly Trap[], zones: readonly number[]): Cell[] {
  const forbidden = new Set([...OASIS, ...ZONES.flat(), ...traps.map((trap) => trap.cell)]);
  const patches: Cell[][] = [];
  for (let r = 2; r <= 12; r++) for (let c = 2; c <= 12; c++) {
    const cells = [cellOf(r,c),cellOf(r,c+1),cellOf(r+1,c),cellOf(r+1,c+1)];
    if (cells.every((cell) => !forbidden.has(cell))) patches.push(cells);
  }
  let best: Cell[] = [], bestDetour = -1;
  const starts = zones.map((zone) => SPAWN_CELL[zone]);
  const candidates = shuffle(rng, patches).slice(0, 32);
  for (const first of candidates) for (const second of candidates) {
    if (first === second || second.some((cell) => first.includes(cell))) continue;
    const cells = [...first, ...second], blocked = new Set(cells);
    if (starts.some((start) => !Number.isFinite(distance(start, blocked)))) continue;
    const detour = starts.reduce((sum, start) => {
      const direct = Math.min(...OASIS.map((cell) => Math.max(Math.abs(rowOf(start) - rowOf(cell)), Math.abs(colOf(start) - colOf(cell)))));
      return sum + Math.max(0, distance(start, blocked) - direct);
    }, 0);
    if (detour > bestDetour) { best = cells; bestDetour = detour; }
    if (detour >= 2) return best;
  }
  return best;
}
