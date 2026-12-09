/**
 * Pure, testable Sudoku game state manager.
 *
 * Supports:
 * - Normal mode (digit placement) & Candidate mode (multiple penciled digits per cell)
 * - Unlimited undo stack (full snapshots of values & candidates)
 * - Reset to initial puzzle state
 * - Same-number highlighting when selecting a filled cell
 * - Row, column, and 3x3 box conflict detection against current board state
 * - Last-cell-entered detection (both solved and full-with-conflicts)
 * - Serialization for localStorage persistence
 */

import { MASK_TO_DIGITS, UNITS, digitBit } from './constants.js';

export function createGameState({ puzzle, difficulty = 'medium', meta = null }) {
  const givens = new Uint8Array(81);
  for (let i = 0; i < 81; i++) {
    const ch = typeof puzzle === 'string' ? puzzle.charCodeAt(i) - 48 : puzzle[i];
    givens[i] = ch >= 1 && ch <= 9 ? ch : 0;
  }

  return {
    difficulty,
    meta,
    givens,
    values: new Uint8Array(givens),
    candidates: new Uint16Array(81),
    mode: 'normal', // 'normal' | 'candidate'
    selected: null,
    undoStack: [],
    moveCount: 0,
    solved: false,
  };
}

function pushUndo(state) {
  state.undoStack.push({
    values: new Uint8Array(state.values),
    candidates: new Uint16Array(state.candidates),
    selected: state.selected,
  });
}

export function selectCell(state, idx) {
  if (idx === null || idx === undefined || idx < 0 || idx >= 81) {
    state.selected = null;
    return;
  }
  state.selected = idx;
}

export function setMode(state, mode) {
  if (mode === 'normal' || mode === 'candidate') {
    state.mode = mode;
  }
}

export function toggleMode(state) {
  state.mode = state.mode === 'normal' ? 'candidate' : 'normal';
  return state.mode;
}

/**
 * Enter a digit 1..9 in the currently selected cell according to state.mode.
 * Returns { changed, justCompletedFull, solved, hasConflicts }.
 */
export function enterDigit(state, digit) {
  if (digit < 1 || digit > 9) return { changed: false };
  const idx = state.selected;
  if (idx === null || idx < 0 || idx >= 81) return { changed: false };
  if (state.givens[idx] !== 0) return { changed: false };

  const wasFull = countFilled(state) === 81;

  if (state.mode === 'normal') {
    pushUndo(state);
    if (state.values[idx] === digit) {
      state.values[idx] = 0;
    } else {
      state.values[idx] = digit;
      state.candidates[idx] = 0;
    }
    state.moveCount++;
  } else {
    // Candidate mode: multiple candidates can be toggled in a cell
    pushUndo(state);
    if (state.values[idx] !== 0) {
      state.values[idx] = 0;
    }
    state.candidates[idx] ^= digitBit(digit);
    state.moveCount++;
  }

  const status = getBoardStatus(state);
  if (status.isSolved) {
    state.solved = true;
  }
  return {
    changed: true,
    justFilledLastCell: !wasFull && status.isFull,
    ...status,
  };
}

/**
 * Clear the selected editable cell (both normal value and candidates).
 */
export function clearCell(state) {
  const idx = state.selected;
  if (idx === null || idx < 0 || idx >= 81) return false;
  if (state.givens[idx] !== 0) return false;
  if (state.values[idx] === 0 && state.candidates[idx] === 0) return false;

  pushUndo(state);
  state.values[idx] = 0;
  state.candidates[idx] = 0;
  state.moveCount++;
  return true;
}

/**
 * Undo the most recent move. Supports unlimited undos.
 */
export function undo(state) {
  if (state.undoStack.length === 0) return false;
  const prev = state.undoStack.pop();
  state.values = prev.values;
  state.candidates = prev.candidates;
  state.selected = prev.selected;
  state.solved = getBoardStatus(state).isSolved;
  return true;
}

/**
 * Reset the puzzle back to its initial given state.
 */
export function resetPuzzle(state) {
  state.values = new Uint8Array(state.givens);
  state.candidates = new Uint16Array(81);
  state.undoStack = [];
  state.solved = false;
}

/**
 * Returns the digit to highlight across the board when the selected cell has a filled number,
 * or 0 if no cell is selected or the selected cell is empty.
 */
export function getHighlightedNumber(state) {
  if (state.selected === null) return 0;
  return state.values[state.selected] || 0;
}

/**
 * Detect all cells involved in a row, column, or 3x3 box conflict
 * with the current state of the board.
 * Returns a Set<number> of cell indices that conflict.
 */
export function getConflicts(state) {
  const conflicts = new Set();
  for (let u = 0; u < 27; u++) {
    const cells = UNITS[u].cells;
    const byDigit = Array.from({ length: 10 }, () => []);
    for (let k = 0; k < 9; k++) {
      const idx = cells[k];
      const v = state.values[idx];
      if (v >= 1 && v <= 9) {
        byDigit[v].push(idx);
      }
    }
    for (let d = 1; d <= 9; d++) {
      if (byDigit[d].length > 1) {
        for (let i = 0; i < byDigit[d].length; i++) {
          conflicts.add(byDigit[d][i]);
        }
      }
    }
  }
  return conflicts;
}

export function countFilled(state) {
  let filled = 0;
  for (let i = 0; i < 81; i++) {
    if (state.values[i] !== 0) filled++;
  }
  return filled;
}

export function getBoardStatus(state) {
  const filledCount = countFilled(state);
  const conflicts = getConflicts(state);
  const isFull = filledCount === 81;
  const hasConflicts = conflicts.size > 0;
  return {
    filledCount,
    remainingCount: 81 - filledCount,
    isFull,
    hasConflicts,
    isSolved: isFull && !hasConflicts,
    conflicts,
  };
}

export function getCellCandidates(state, idx) {
  return MASK_TO_DIGITS[state.candidates[idx]];
}

export function serializeGameState(state, elapsedSeconds = 0) {
  return JSON.stringify({
    difficulty: state.difficulty,
    meta: state.meta,
    givens: Array.from(state.givens),
    values: Array.from(state.values),
    candidates: Array.from(state.candidates),
    mode: state.mode,
    selected: state.selected,
    moveCount: state.moveCount,
    solved: state.solved,
    elapsedSeconds,
    undoStack: state.undoStack.map((u) => ({
      values: Array.from(u.values),
      candidates: Array.from(u.candidates),
      selected: u.selected,
    })),
  });
}

export function deserializeGameState(json) {
  const raw = JSON.parse(json);
  const state = createGameState({
    puzzle: raw.givens,
    difficulty: raw.difficulty,
    meta: raw.meta || null,
  });
  state.values = Uint8Array.from(raw.values);
  state.candidates = Uint16Array.from(raw.candidates);
  state.mode = raw.mode === 'candidate' ? 'candidate' : 'normal';
  state.selected = typeof raw.selected === 'number' ? raw.selected : null;
  state.moveCount = raw.moveCount || 0;
  state.solved = Boolean(raw.solved);
  state.undoStack = (raw.undoStack || []).map((u) => ({
    values: Uint8Array.from(u.values),
    candidates: Uint16Array.from(u.candidates),
    selected: u.selected,
  }));
  return { state, elapsedSeconds: raw.elapsedSeconds || 0 };
}
