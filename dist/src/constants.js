/**
 * Core 9x9 Sudoku geometry, bitmask constants, and precomputed lookup tables.
 * Digits 1..9 are represented as bits 0..8 (1 << (digit - 1)).
 */

export const ALL_DIGITS = 0x1ff; // 9 bits set: 0b111111111

export const POPCOUNT = new Uint8Array(512);
export const BIT_TO_DIGIT = new Uint8Array(512);
export const MASK_TO_DIGITS = Array.from({ length: 512 }, () => []);

for (let mask = 0; mask < 512; mask++) {
  let count = 0;
  for (let d = 1; d <= 9; d++) {
    if (mask & (1 << (d - 1))) {
      count++;
      MASK_TO_DIGITS[mask].push(d);
    }
  }
  POPCOUNT[mask] = count;
  if (count === 1) {
    BIT_TO_DIGIT[mask] = MASK_TO_DIGITS[mask][0];
  }
}

export const digitBit = (d) => 1 << (d - 1);

export const ROW_OF = new Uint8Array(81);
export const COL_OF = new Uint8Array(81);
export const BOX_OF = new Uint8Array(81);

export const ROWS = Array.from({ length: 9 }, () => []);
export const COLS = Array.from({ length: 9 }, () => []);
export const BOXES = Array.from({ length: 9 }, () => []);

for (let idx = 0; idx < 81; idx++) {
  const r = Math.floor(idx / 9);
  const c = idx % 9;
  const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
  ROW_OF[idx] = r;
  COL_OF[idx] = c;
  BOX_OF[idx] = b;
  ROWS[r].push(idx);
  COLS[c].push(idx);
  BOXES[b].push(idx);
}

/**
 * All 27 houses/units: 0..8 rows, 9..17 cols, 18..26 boxes.
 * Each unit entry also carries its type and index for human-readable traces.
 */
export const UNITS = [
  ...ROWS.map((cells, i) => ({ type: 'row', index: i, cells })),
  ...COLS.map((cells, i) => ({ type: 'col', index: i, cells })),
  ...BOXES.map((cells, i) => ({ type: 'box', index: i, cells })),
];

export const PEERS = Array.from({ length: 81 }, (_, idx) => {
  const r = ROW_OF[idx];
  const c = COL_OF[idx];
  const b = BOX_OF[idx];
  const set = new Set([...ROWS[r], ...COLS[c], ...BOXES[b]]);
  set.delete(idx);
  return Array.from(set);
});

export const CELL_UNITS = Array.from({ length: 81 }, (_, idx) => [
  ROW_OF[idx],
  9 + COL_OF[idx],
  18 + BOX_OF[idx],
]);

export function cellsSeeEachOther(a, b) {
  if (a === b) return false;
  return ROW_OF[a] === ROW_OF[b] || COL_OF[a] === COL_OF[b] || BOX_OF[a] === BOX_OF[b];
}

export function shuffleInPlace(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}
