import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearCell,
  createGameState,
  deserializeGameState,
  enterDigit,
  getBoardStatus,
  getCellCandidates,
  getConflicts,
  getHighlightedNumber,
  resetPuzzle,
  selectCell,
  serializeGameState,
  setMode,
  undo,
} from '../src/gameState.js';
import { solvePuzzle } from '../src/solver.js';

const SAMPLE_PUZZLE =
  '530070000600195000098000060800060003400803001700020006060000280000419005000080079';

test('normal mode places guesses and cannot overwrite givens', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE, difficulty: 'easy' });
  // Cell 0 is a given (5)
  selectCell(state, 0);
  const resGiven = enterDigit(state, 4);
  assert.equal(resGiven.changed, false);
  assert.equal(state.values[0], 5);

  // Cell 2 is empty
  selectCell(state, 2);
  const resEmpty = enterDigit(state, 4);
  assert.equal(resEmpty.changed, true);
  assert.equal(state.values[2], 4);

  // Re-entering same digit clears it
  enterDigit(state, 4);
  assert.equal(state.values[2], 0);
});

test('candidate mode allows penciling multiple candidates in a cell', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });
  selectCell(state, 2);
  setMode(state, 'candidate');

  enterDigit(state, 1);
  enterDigit(state, 4);
  enterDigit(state, 9);
  assert.equal(state.values[2], 0);
  assert.deepEqual(getCellCandidates(state, 2), [1, 4, 9]);

  // Toggle one off
  enterDigit(state, 4);
  assert.deepEqual(getCellCandidates(state, 2), [1, 9]);

  // Switching to normal mode and placing a guess replaces candidates, and undo restores them
  setMode(state, 'normal');
  enterDigit(state, 4);
  assert.equal(state.values[2], 4);
  assert.deepEqual(getCellCandidates(state, 2), []);

  assert.equal(undo(state), true);
  assert.equal(state.values[2], 0);
  assert.deepEqual(getCellCandidates(state, 2), [1, 9]);
});

test('supports unlimited undos across hundreds of moves', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });
  selectCell(state, 2);

  for (let i = 0; i < 250; i++) {
    setMode(state, i % 2 === 0 ? 'candidate' : 'normal');
    enterDigit(state, (i % 9) + 1);
  }
  assert.equal(state.undoStack.length, 250);

  let undos = 0;
  while (undo(state)) {
    undos++;
  }
  assert.equal(undos, 250);
  assert.equal(state.values[2], 0);
  assert.deepEqual(getCellCandidates(state, 2), []);
});

test('resetPuzzle restores initial givens and clears user guesses and candidates', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });
  selectCell(state, 2);
  setMode(state, 'normal');
  enterDigit(state, 4);
  selectCell(state, 3);
  setMode(state, 'candidate');
  enterDigit(state, 2);
  enterDigit(state, 6);

  resetPuzzle(state);
  assert.equal(state.values[2], 0);
  assert.deepEqual(getCellCandidates(state, 3), []);
  assert.equal(state.values[0], 5);
  assert.equal(state.undoStack.length, 0);
});

test('clicking a filled cell highlights that number across the board', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });
  selectCell(state, 0); // given 5
  assert.equal(getHighlightedNumber(state), 5);

  selectCell(state, 2); // empty
  assert.equal(getHighlightedNumber(state), 0);

  enterDigit(state, 4);
  assert.equal(getHighlightedNumber(state), 4);
});

test('detects row, column, and box conflicts against current board state', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });

  // Row conflict: cell 0 has 5, enter 5 in cell 2 (same row 0 and same box 0)
  selectCell(state, 2);
  enterDigit(state, 5);
  let conflicts = getConflicts(state);
  assert.equal(conflicts.has(0), true);
  assert.equal(conflicts.has(2), true);

  // Clear and test column-only conflict: cell 0 has 5, cell 27 (row 3, col 0) is empty? No, 8.
  // Cell 1 has 3 (row 0, col 1), cell 19 (row 2, col 1) is 9, cell 28 (row 3, col 1) is empty!
  clearCell(state);
  selectCell(state, 28);
  enterDigit(state, 3);
  conflicts = getConflicts(state);
  assert.equal(conflicts.has(1), true);
  assert.equal(conflicts.has(28), true);

  // Clear and test box-only conflict: cell 12 (row 1, col 3) is 1; cell 3 (row 0, col 3) is empty,
  // cell 21 (row 2, col 3) is empty; cell 5 (row 0, col 5) is 5, cell 14 (row 1, col 5) is 5? No, 5 is at 14.
  // Box 1 has 1 at cell 12 (row 1, col 3). Put 1 at cell 22 (row 2, col 4 -> same box 1, diff row/col).
  clearCell(state);
  selectCell(state, 22);
  enterDigit(state, 1);
  conflicts = getConflicts(state);
  assert.equal(conflicts.has(12), true);
  assert.equal(conflicts.has(22), true);
});

test('reports completion when last cell is entered validly and flags conflicts when last cell is invalid', () => {
  const solution = solvePuzzle(SAMPLE_PUZZLE);
  const state = createGameState({ puzzle: SAMPLE_PUZZLE });

  const emptyIndices = [];
  for (let i = 0; i < 81; i++) {
    if (state.givens[i] === 0) emptyIndices.push(i);
  }

  // Fill all except last empty cell correctly
  for (let i = 0; i < emptyIndices.length - 1; i++) {
    selectCell(state, emptyIndices[i]);
    enterDigit(state, solution[emptyIndices[i]]);
  }

  const lastIdx = emptyIndices[emptyIndices.length - 1];
  const wrongDigit = solution[lastIdx] === 9 ? 1 : solution[lastIdx] + 1;

  // Enter wrong digit in last cell -> justFilledLastCell true, isFull true, hasConflicts true, isSolved false
  selectCell(state, lastIdx);
  const badRes = enterDigit(state, wrongDigit);
  assert.equal(badRes.justFilledLastCell, true);
  assert.equal(badRes.isFull, true);
  assert.equal(badRes.hasConflicts, true);
  assert.equal(badRes.isSolved, false);

  // Undo and enter right digit -> isSolved true
  undo(state);
  selectCell(state, lastIdx);
  const goodRes = enterDigit(state, solution[lastIdx]);
  assert.equal(goodRes.justFilledLastCell, true);
  assert.equal(goodRes.isFull, true);
  assert.equal(goodRes.hasConflicts, false);
  assert.equal(goodRes.isSolved, true);
  assert.equal(getBoardStatus(state).isSolved, true);
});

test('serializes and deserializes state cleanly', () => {
  const state = createGameState({ puzzle: SAMPLE_PUZZLE, difficulty: 'hard' });
  selectCell(state, 2);
  enterDigit(state, 4);
  const json = serializeGameState(state, 125);
  const restored = deserializeGameState(json);
  assert.equal(restored.elapsedSeconds, 125);
  assert.equal(restored.state.difficulty, 'hard');
  assert.equal(restored.state.values[2], 4);
  assert.equal(restored.state.undoStack.length, 1);
});
