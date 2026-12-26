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

import { COL_OF, MASK_TO_DIGITS, POPCOUNT, ROW_OF, UNITS, digitBit } from './constants.js';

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

function pushUndo(state, extra = null) {
  const entry = {
    values: new Uint8Array(state.values),
    candidates: new Uint16Array(state.candidates),
    selected: state.selected,
  };
  if (extra) Object.assign(entry, extra);
  state.undoStack.push(entry);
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

export function cloneGameState(state, { clearUndo = false } = {}) {
  return {
    difficulty: state.difficulty,
    meta: state.meta,
    givens: new Uint8Array(state.givens),
    values: new Uint8Array(state.values),
    candidates: new Uint16Array(state.candidates),
    mode: state.mode,
    selected: state.selected,
    undoStack: clearUndo
      ? []
      : state.undoStack.map((u) => ({
          values: new Uint8Array(u.values),
          candidates: new Uint16Array(u.candidates),
          selected: u.selected,
        })),
    moveCount: state.moveCount,
    solved: state.solved,
  };
}

export function createGameSession({ puzzle, difficulty = 'medium', meta = null }) {
  return {
    rootState: createGameState({ puzzle, difficulty, meta }),
    splitStack: [],
    splitCount: 0,
  };
}

export function getActiveState(session) {
  if (!session) return null;
  if (session.splitStack.length === 0) return session.rootState;
  const top = session.splitStack[session.splitStack.length - 1];
  return top.branches[top.activeBranchIndex].state;
}

export function getCurrentSplit(session) {
  if (!session || session.splitStack.length === 0) return null;
  return session.splitStack[session.splitStack.length - 1];
}

/**
 * Split is enabled whenever a cell is selected that has 2 or more values penciled in.
 */
export function canSplit(session) {
  const active = getActiveState(session);
  if (!active) return false;
  const idx = active.selected;
  if (idx === null || idx < 0 || idx >= 81) return false;
  if (active.givens[idx] !== 0 || active.values[idx] !== 0) return false;
  return POPCOUNT[active.candidates[idx]] >= 2;
}

/**
 * Create hypothetical branch states for each penciled-in candidate of the selected cell.
 */
export function splitSelectedCell(session) {
  if (!canSplit(session)) return false;
  const parent = getActiveState(session);
  const idx = parent.selected;
  const digits = MASK_TO_DIGITS[parent.candidates[idx]];
  const row = ROW_OF[idx] + 1;
  const col = COL_OF[idx] + 1;

  const branches = digits.map((digit) => {
    const branchState = cloneGameState(parent, { clearUndo: true });
    branchState.values[idx] = digit;
    branchState.candidates[idx] = 0;
    branchState.solved = getBoardStatus(branchState).isSolved;
    return {
      digit,
      label: `r${row},c${col} = ${digit}`,
      state: branchState,
    };
  });

  session.splitStack.push({
    cellIndex: idx,
    parentState: parent,
    activeBranchIndex: 0,
    branches,
    rejectedHistory: [],
  });
  session.splitCount = (session.splitCount || 0) + 1;
  return true;
}

export function selectSplitBranch(session, branchIndex) {
  const top = getCurrentSplit(session);
  if (!top) return false;
  if (branchIndex < 0 || branchIndex >= top.branches.length) return false;
  top.activeBranchIndex = branchIndex;
  return true;
}

export function canMerge(session) {
  return Boolean(session && session.splitStack.length > 0);
}

export function canReject(session) {
  return Boolean(session && session.splitStack.length > 0);
}

/**
 * Merge `branchStates` into `targetState` according to the split-merge rules:
 * 1. Empty with no penciled-in values in ANY split -> empty with no penciled-in values.
 * 2. Same filled value in ALL splits -> that same value.
 * 3. Different filled values or penciled-in values across splits -> empty with union of values/candidates.
 */
export function mergeGameStates(branchStates, targetState, undoExtra = null) {
  pushUndo(targetState, undoExtra);

  for (let i = 0; i < 81; i++) {
    let anyBlank = false;
    let allFilled = true;
    let firstVal = branchStates[0].values[i];
    let allSameVal = firstVal !== 0;
    let unionCands = 0;

    for (let k = 0; k < branchStates.length; k++) {
      const v = branchStates[k].values[i];
      const c = branchStates[k].candidates[i];
      if (v === 0 && c === 0) {
        anyBlank = true;
        allFilled = false;
        allSameVal = false;
        break;
      }
      if (v !== 0) {
        unionCands |= digitBit(v);
        if (v !== firstVal) allSameVal = false;
      } else {
        allFilled = false;
        allSameVal = false;
        unionCands |= c;
      }
    }

    if (anyBlank) {
      targetState.values[i] = 0;
      targetState.candidates[i] = 0;
    } else if (allFilled && allSameVal) {
      targetState.values[i] = firstVal;
      targetState.candidates[i] = 0;
    } else {
      targetState.values[i] = 0;
      targetState.candidates[i] = unionCands;
    }
  }

  targetState.moveCount++;
  targetState.solved = getBoardStatus(targetState).isSolved;
  return targetState;
}

export function mergeCurrentSplit(session) {
  if (!canMerge(session)) return false;
  const top = session.splitStack.pop();
  mergeGameStates(
    top.branches.map((b) => b.state),
    top.parentState
  );
  return true;
}

function cloneSplitFrame(frame) {
  return {
    cellIndex: frame.cellIndex,
    parentState: frame.parentState,
    activeBranchIndex: frame.activeBranchIndex,
    branches: frame.branches.map((b) => ({
      digit: b.digit,
      label: b.label,
      state: cloneGameState(b.state),
    })),
    rejectedHistory: (frame.rejectedHistory || []).map((r) => ({
      index: r.index,
      prevActiveIndex: r.prevActiveIndex,
      branch: {
        digit: r.branch.digit,
        label: r.branch.label,
        state: cloneGameState(r.branch.state),
      },
    })),
  };
}

/**
 * Reject (prune) the currently active split branch because it reached a contradiction.
 * If only one branch remains after pruning, it automatically merges into the parent board.
 */
export function rejectActiveBranch(session) {
  if (!canReject(session)) return { changed: false, autoMerged: false };
  const top = getCurrentSplit(session);
  const rejectedIdx = top.activeBranchIndex;

  if (top.branches.length <= 2) {
    const restoreFrame = cloneSplitFrame(top);
    top.branches.splice(rejectedIdx, 1);
    const remaining = top.branches[0];
    session.splitStack.pop();
    if (remaining) {
      mergeGameStates([remaining.state], top.parentState, { restoreFrame });
    }
    return { changed: true, autoMerged: true };
  }

  const [removed] = top.branches.splice(rejectedIdx, 1);
  top.rejectedHistory = top.rejectedHistory || [];
  top.rejectedHistory.push({
    index: rejectedIdx,
    prevActiveIndex: rejectedIdx,
    branch: removed,
  });
  top.activeBranchIndex = Math.min(rejectedIdx, top.branches.length - 1);
  return { changed: true, autoMerged: false };
}

export function getSessionUndoCount(session) {
  const active = getActiveState(session);
  if (!active) return 0;
  const top = getCurrentSplit(session);
  return active.undoStack.length + (top?.rejectedHistory?.length || 0);
}

export function undoSession(session) {
  const active = getActiveState(session);
  if (!active) return false;
  if (active.undoStack.length > 0) {
    const prev = active.undoStack.pop();
    active.values = prev.values;
    active.candidates = prev.candidates;
    active.selected = prev.selected;
    active.solved = getBoardStatus(active).isSolved;
    if (prev.restoreFrame) {
      const frame = cloneSplitFrame(prev.restoreFrame);
      frame.parentState = active;
      session.splitStack.push(frame);
    }
    return true;
  }

  const top = getCurrentSplit(session);
  if (top && top.rejectedHistory && top.rejectedHistory.length > 0) {
    const entry = top.rejectedHistory.pop();
    top.branches.splice(entry.index, 0, entry.branch);
    top.activeBranchIndex = entry.prevActiveIndex;
    return true;
  }
  return false;
}

export function resetSession(session) {
  if (!session) return;
  session.splitStack = [];
  session.splitCount = 0;
  resetPuzzle(session.rootState);
}

function serializeFrameObj(frame) {
  return {
    cellIndex: frame.cellIndex,
    activeBranchIndex: frame.activeBranchIndex,
    branches: frame.branches.map((b) => ({
      digit: b.digit,
      label: b.label,
      state: serializeStateObj(b.state),
    })),
    rejectedHistory: (frame.rejectedHistory || []).map((r) => ({
      index: r.index,
      prevActiveIndex: r.prevActiveIndex,
      branch: {
        digit: r.branch.digit,
        label: r.branch.label,
        state: serializeStateObj(r.branch.state),
      },
    })),
  };
}

function deserializeFrameObj(rawFrame, parentState) {
  const branches = (rawFrame.branches || []).map((b) => ({
    digit: b.digit,
    label: b.label,
    state: deserializeStateObj(b.state),
  }));
  const activeBranchIndex = Math.min(
    Math.max(0, rawFrame.activeBranchIndex || 0),
    Math.max(0, branches.length - 1)
  );
  const rejectedHistory = (rawFrame.rejectedHistory || []).map((r) => ({
    index: r.index,
    prevActiveIndex: r.prevActiveIndex,
    branch: {
      digit: r.branch.digit,
      label: r.branch.label,
      state: deserializeStateObj(r.branch.state),
    },
  }));
  return {
    cellIndex: rawFrame.cellIndex,
    parentState,
    activeBranchIndex,
    branches,
    rejectedHistory,
  };
}

function serializeStateObj(state) {
  return {
    difficulty: state.difficulty,
    meta: state.meta,
    givens: Array.from(state.givens),
    values: Array.from(state.values),
    candidates: Array.from(state.candidates),
    mode: state.mode,
    selected: state.selected,
    moveCount: state.moveCount,
    solved: state.solved,
    undoStack: state.undoStack.map((u) => {
      const entry = {
        values: Array.from(u.values),
        candidates: Array.from(u.candidates),
        selected: u.selected,
      };
      if (u.restoreFrame) {
        entry.restoreFrame = serializeFrameObj(u.restoreFrame);
      }
      return entry;
    }),
  };
}

function deserializeStateObj(raw) {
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
  state.undoStack = (raw.undoStack || []).map((u) => {
    const entry = {
      values: Uint8Array.from(u.values),
      candidates: Uint16Array.from(u.candidates),
      selected: u.selected,
    };
    if (u.restoreFrame) {
      entry.restoreFrame = deserializeFrameObj(u.restoreFrame, state);
    }
    return entry;
  });
  return state;
}

export function serializeGameState(state, elapsedSeconds = 0) {
  return JSON.stringify({
    ...serializeStateObj(state),
    elapsedSeconds,
  });
}

export function deserializeGameState(json) {
  const raw = JSON.parse(json);
  return { state: deserializeStateObj(raw), elapsedSeconds: raw.elapsedSeconds || 0 };
}

export function serializeGameSession(session, elapsedSeconds = 0) {
  return JSON.stringify({
    version: 2,
    elapsedSeconds,
    splitCount: session.splitCount || 0,
    rootState: serializeStateObj(session.rootState),
    splitStack: session.splitStack.map(serializeFrameObj),
  });
}

export function deserializeGameSession(json) {
  const raw = JSON.parse(json);
  if (!raw || raw.version !== 2) {
    // Backward compatibility with v1 single-state saves
    const { state, elapsedSeconds } = deserializeGameState(json);
    return {
      session: { rootState: state, splitStack: [], splitCount: 0 },
      elapsedSeconds,
    };
  }

  const rootState = deserializeStateObj(raw.rootState);
  const splitStack = [];
  let currentParent = rootState;

  for (const rawFrame of raw.splitStack || []) {
    const frame = deserializeFrameObj(rawFrame, currentParent);
    splitStack.push(frame);
    currentParent = frame.branches[frame.activeBranchIndex]?.state || currentParent;
  }

  return {
    session: { rootState, splitStack, splitCount: raw.splitCount || 0 },
    elapsedSeconds: raw.elapsedSeconds || 0,
  };
}
