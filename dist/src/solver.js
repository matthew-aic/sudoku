/**
 * Fast bitmask Sudoku exact solver and complete grid generator.
 * Uses constraint propagation (naked + hidden singles) combined with
 * Minimum Remaining Values (MRV) backtracking.
 */

import {
  ALL_DIGITS,
  BIT_TO_DIGIT,
  MASK_TO_DIGITS,
  PEERS,
  POPCOUNT,
  UNITS,
  digitBit,
  shuffleInPlace,
} from './constants.js';

/**
 * Initialize grid values and candidate bitmasks from an 81-element array or string.
 * Returns null if the initial clues already contain a conflict.
 */
export function initSearchState(puzzle) {
  const values = new Uint8Array(81);
  const cands = new Uint16Array(81);
  cands.fill(ALL_DIGITS);

  for (let i = 0; i < 81; i++) {
    const ch = typeof puzzle === 'string' ? puzzle.charCodeAt(i) - 48 : puzzle[i];
    const v = ch >= 1 && ch <= 9 ? ch : 0;
    if (v !== 0) {
      if (!assign(values, cands, i, v)) {
        return null;
      }
    }
  }
  return { values, cands };
}

/**
 * Assign digit v to cell idx and eliminate v from all peers, propagating naked singles.
 */
function assign(values, cands, idx, v) {
  const bit = digitBit(v);
  if ((cands[idx] & bit) === 0) return false;
  if (values[idx] === v) return true;
  if (values[idx] !== 0) return false;

  values[idx] = v;
  cands[idx] = bit;

  // Stack-based propagation avoids recursion overhead
  const queue = [idx];
  while (queue.length > 0) {
    const cur = queue.pop();
    const curBit = digitBit(values[cur]);
    const peers = PEERS[cur];
    for (let p = 0; p < 20; p++) {
      const peer = peers[p];
      if (cands[peer] & curBit) {
        cands[peer] &= ~curBit;
        const rem = cands[peer];
        if (rem === 0) return false;
        if (values[peer] === 0 && POPCOUNT[rem] === 1) {
          values[peer] = BIT_TO_DIGIT[rem];
          queue.push(peer);
        }
      }
    }
  }
  return true;
}

/**
 * Propagate both naked and hidden singles until fixpoint.
 */
function propagate(values, cands) {
  let progress = true;
  while (progress) {
    progress = false;
    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u].cells;
      let seenOnce = 0;
      let seenTwice = 0;
      let assignedMask = 0;

      for (let k = 0; k < 9; k++) {
        const idx = cells[k];
        const m = cands[idx];
        if (m === 0) return false;
        if (values[idx] !== 0) {
          const b = digitBit(values[idx]);
          if (assignedMask & b) return false;
          assignedMask |= b;
        }
        seenTwice |= seenOnce & m;
        seenOnce |= m;
      }

      // Every digit 1..9 must appear at least once in the unit's candidates
      if (seenOnce !== ALL_DIGITS) return false;

      const unique = seenOnce & ~seenTwice & ~assignedMask;
      if (unique !== 0) {
        for (let k = 0; k < 9; k++) {
          const idx = cells[k];
          const hit = cands[idx] & unique;
          if (hit !== 0 && values[idx] === 0) {
            if (POPCOUNT[hit] > 1) return false; // Two hidden singles in same cell -> contradiction
            const d = BIT_TO_DIGIT[hit];
            if (!assign(values, cands, idx, d)) return false;
            progress = true;
          }
        }
      }
    }
  }
  return true;
}

/**
 * Solve a puzzle and count solutions up to `maxSolutions` (default 2 for uniqueness).
 * Also measures search metrics: `guesses` (branch points) and `nodes` (search states visited).
 */
export function analyzeExact(puzzle, { maxSolutions = 2, randomize = false, rng = Math.random } = {}) {
  const state = initSearchState(puzzle);
  if (!state) {
    return { count: 0, solution: null, nodes: 0, guesses: 0 };
  }

  let count = 0;
  let firstSolution = null;
  let nodes = 0;
  let guesses = 0;

  function search(values, cands) {
    nodes++;
    if (!propagate(values, cands)) return;

    // Pick unassigned cell with minimum remaining candidates (MRV)
    let bestIdx = -1;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (values[i] === 0) {
        const cnt = POPCOUNT[cands[i]];
        if (cnt === 0) return;
        if (cnt < bestCount) {
          bestCount = cnt;
          bestIdx = i;
          if (cnt === 2) break;
        }
      }
    }

    if (bestIdx === -1) {
      count++;
      if (!firstSolution) {
        firstSolution = new Uint8Array(values);
      }
      return;
    }

    guesses++;
    const digits = MASK_TO_DIGITS[cands[bestIdx]];
    const order = randomize ? shuffleInPlace([...digits], rng) : digits;

    for (let k = 0; k < order.length; k++) {
      const nextValues = new Uint8Array(values);
      const nextCands = new Uint16Array(cands);
      if (assign(nextValues, nextCands, bestIdx, order[k])) {
        search(nextValues, nextCands);
        if (count >= maxSolutions) return;
      }
    }
  }

  search(state.values, state.cands);
  return { count, solution: firstSolution, nodes, guesses };
}

export function hasUniqueSolution(puzzle) {
  return analyzeExact(puzzle, { maxSolutions: 2 }).count === 1;
}

export function solvePuzzle(puzzle) {
  const res = analyzeExact(puzzle, { maxSolutions: 2 });
  return res.count === 1 ? res.solution : null;
}

/**
 * Generate a uniformly random valid completed 9x9 Sudoku board.
 */
export function generateSolvedGrid(rng = Math.random) {
  const empty = new Uint8Array(81);
  // Seed top-left box with a random permutation of 1..9 for instant diversity
  const topLeft = shuffleInPlace([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
  let p = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      empty[r * 9 + c] = topLeft[p++];
    }
  }
  const res = analyzeExact(empty, { maxSolutions: 1, randomize: true, rng });
  return res.solution;
}

/**
 * Validate a completed 81-cell grid has no conflicts and all cells 1..9.
 */
export function isValidCompleteGrid(grid) {
  if (!grid || grid.length !== 81) return false;
  for (let u = 0; u < 27; u++) {
    let seen = 0;
    const cells = UNITS[u].cells;
    for (let k = 0; k < 9; k++) {
      const v = grid[cells[k]];
      if (v < 1 || v > 9) return false;
      const b = digitBit(v);
      if (seen & b) return false;
      seen |= b;
    }
    if (seen !== ALL_DIGITS) return false;
  }
  return true;
}
