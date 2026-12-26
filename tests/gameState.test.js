import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canMerge,
  canReject,
  canSplit,
  clearCell,
  createGameSession,
  createGameState,
  deserializeGameSession,
  deserializeGameState,
  enterDigit,
  getActiveState,
  getBoardStatus,
  getCellCandidates,
  getConflicts,
  getCurrentSplit,
  getHighlightedNumber,
  getSessionUndoCount,
  mergeCurrentSplit,
  rejectActiveBranch,
  resetPuzzle,
  resetSession,
  selectCell,
  selectSplitBranch,
  serializeGameSession,
  serializeGameState,
  setMode,
  splitSelectedCell,
  undo,
  undoSession,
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

test('canSplit is enabled only when selected empty cell has 2+ penciled candidates', () => {
  const session = createGameSession({ puzzle: SAMPLE_PUZZLE });
  const root = getActiveState(session);
  assert.equal(canSplit(session), false);

  // Select given cell (idx 0)
  selectCell(root, 0);
  assert.equal(canSplit(session), false);

  // Select empty cell r2,c2 (idx = 1*9 + 1 = 10)
  selectCell(root, 10);
  assert.equal(canSplit(session), false);

  // 1 candidate -> still false
  setMode(root, 'candidate');
  enterDigit(root, 3);
  assert.equal(canSplit(session), false);

  // 2 candidates -> true
  enterDigit(root, 4);
  assert.equal(canSplit(session), true);

  // Normal value placed -> false
  setMode(root, 'normal');
  enterDigit(root, 3);
  assert.equal(canSplit(session), false);
});

test('splitSelectedCell creates isolated branches with rX,cY = d labels and merge applies all 4 rules', () => {
  const session = createGameSession({ puzzle: SAMPLE_PUZZLE });
  const root = getActiveState(session);

  // Cell r2,c2 is index 10 (row 1, col 1 0-based)
  selectCell(root, 10);
  setMode(root, 'candidate');
  enterDigit(root, 3);
  enterDigit(root, 4);
  enterDigit(root, 5);

  // Pre-seed another empty cell (idx 2) with candidates {1, 2}
  selectCell(root, 2);
  enterDigit(root, 1);
  enterDigit(root, 2);

  // Select r2,c2 again and split
  selectCell(root, 10);
  assert.equal(splitSelectedCell(session), true);
  assert.equal(canMerge(session), true);

  const split = getCurrentSplit(session);
  assert.deepEqual(
    split.branches.map((b) => b.label),
    ['r2,c2 = 3', 'r2,c2 = 4', 'r2,c2 = 5']
  );

  // Verify initial branch states have r2,c2 set to 3, 4, 5 respectively
  assert.equal(split.branches[0].state.values[10], 3);
  assert.equal(split.branches[1].state.values[10], 4);
  assert.equal(split.branches[2].state.values[10], 5);

  // Rule 1 test: set idx 3 to SAME value (6) in all 3 branches
  // Rule 2 test: set idx 5 to DIFFERENT values (2, 8, 9) across branches
  // Rule 3 test: set idx 2 to different penciled candidates ({1}, {2, 4}, {4, 7}) -> union {1, 2, 4, 7}
  // Rule 4 test: set idx 11 to value 7 in branch 0 & 1, but leave empty with NO candidates in branch 2 -> merged empty with no candidates
  // Hybrid test: set idx 19? (19 is given 9) use idx 15: value 2 in branch 0, penciled {6, 8} in branch 1 & 2 -> merged empty with {2, 6, 8}

  // Branch 0 (r2,c2 = 3)
  let b = getActiveState(session);
  setMode(b, 'normal');
  selectCell(b, 3);
  enterDigit(b, 6);
  selectCell(b, 5);
  enterDigit(b, 2);
  selectCell(b, 11);
  enterDigit(b, 7);
  selectCell(b, 15);
  enterDigit(b, 2);
  selectCell(b, 2);
  setMode(b, 'candidate');
  enterDigit(b, 2); // had {1,2} -> now {1}

  // Branch 1 (r2,c2 = 4)
  selectSplitBranch(session, 1);
  b = getActiveState(session);
  assert.equal(b.values[10], 4);
  assert.equal(b.values[3], 0); // isolated from branch 0
  setMode(b, 'normal');
  selectCell(b, 3);
  enterDigit(b, 6);
  selectCell(b, 5);
  enterDigit(b, 8);
  selectCell(b, 11);
  enterDigit(b, 7);
  selectCell(b, 2);
  setMode(b, 'candidate');
  enterDigit(b, 1); // had {1,2} -> {2}
  enterDigit(b, 4); // -> {2,4}
  selectCell(b, 15);
  enterDigit(b, 6);
  enterDigit(b, 8);

  // Branch 2 (r2,c2 = 5)
  selectSplitBranch(session, 2);
  b = getActiveState(session);
  setMode(b, 'normal');
  selectCell(b, 3);
  enterDigit(b, 6);
  selectCell(b, 5);
  enterDigit(b, 9);
  // idx 11 left completely blank (empty with no penciled values)
  selectCell(b, 2);
  setMode(b, 'candidate');
  enterDigit(b, 1);
  enterDigit(b, 2);
  enterDigit(b, 4);
  enterDigit(b, 7); // {4, 7}
  selectCell(b, 15);
  enterDigit(b, 6);
  enterDigit(b, 8);

  // Merge!
  assert.equal(mergeCurrentSplit(session), true);
  assert.equal(canMerge(session), false);
  const merged = getActiveState(session);

  // r2,c2 (idx 10): had 3, 4, 5 -> empty with {3, 4, 5}
  assert.equal(merged.values[10], 0);
  assert.deepEqual(getCellCandidates(merged, 10), [3, 4, 5]);

  // Rule 1: idx 3 had 6 in all 3 splits -> 6
  assert.equal(merged.values[3], 6);
  assert.deepEqual(getCellCandidates(merged, 3), []);

  // Rule 2: idx 5 had 2, 8, 9 -> empty with {2, 8, 9}
  assert.equal(merged.values[5], 0);
  assert.deepEqual(getCellCandidates(merged, 5), [2, 8, 9]);

  // Rule 3: idx 2 had {1}, {2,4}, {4,7} -> union {1, 2, 4, 7}
  assert.equal(merged.values[2], 0);
  assert.deepEqual(getCellCandidates(merged, 2), [1, 2, 4, 7]);

  // Rule 4: idx 11 was blank in branch 2 -> empty with NO penciled values
  assert.equal(merged.values[11], 0);
  assert.deepEqual(getCellCandidates(merged, 11), []);

  // Hybrid: idx 15 had 2 and {6, 8} -> empty with {2, 6, 8}
  assert.equal(merged.values[15], 0);
  assert.deepEqual(getCellCandidates(merged, 15), [2, 6, 8]);

  // Undo after merge restores pre-merge root state
  assert.equal(undo(merged), true);
  assert.equal(merged.values[3], 0);
  assert.deepEqual(getCellCandidates(merged, 2), [1, 2]);
});

test('supports nested splits, session serialization, and resetSession', () => {
  const session = createGameSession({ puzzle: SAMPLE_PUZZLE });
  const root = getActiveState(session);

  selectCell(root, 2);
  setMode(root, 'candidate');
  enterDigit(root, 1);
  enterDigit(root, 4);
  assert.equal(splitSelectedCell(session), true);

  const branch0 = getActiveState(session);
  selectCell(branch0, 3);
  setMode(branch0, 'candidate');
  enterDigit(branch0, 2);
  enterDigit(branch0, 6);
  assert.equal(splitSelectedCell(session), true);
  assert.equal(session.splitStack.length, 2);

  // Serialize and deserialize mid-nested-split
  assert.equal(session.splitCount, 2);
  const restored = deserializeGameSession(serializeGameSession(session, 42));
  assert.equal(restored.elapsedSeconds, 42);
  assert.equal(restored.session.splitCount, 2);
  assert.equal(restored.session.splitStack.length, 2);
  assert.equal(getCurrentSplit(restored.session).branches[0].label, 'r1,c4 = 2');

  // Merge inner then outer
  assert.equal(mergeCurrentSplit(restored.session), true);
  assert.equal(restored.session.splitStack.length, 1);
  assert.equal(getCurrentSplit(restored.session).branches[0].label, 'r1,c3 = 1');

  resetSession(restored.session);
  assert.equal(restored.session.splitStack.length, 0);
  assert.equal(restored.session.splitCount, 0);
  assert.equal(getActiveState(restored.session).values[2], 0);
});

test('rejectActiveBranch prunes branches and auto-merges when 1 remains, with full undo support', () => {
  const session = createGameSession({ puzzle: SAMPLE_PUZZLE });
  const root = getActiveState(session);
  assert.equal(canReject(session), false);

  // Split r2,c2 (idx 10) on {3, 4, 5}
  selectCell(root, 10);
  setMode(root, 'candidate');
  enterDigit(root, 3);
  enterDigit(root, 4);
  enterDigit(root, 5);
  assert.equal(splitSelectedCell(session), true);
  assert.equal(canReject(session), true);

  // Work in branch 2 (r2,c2 = 5): place 7 in idx 3, pencil {1,2} in idx 2
  selectSplitBranch(session, 2);
  let b5 = getActiveState(session);
  setMode(b5, 'normal');
  selectCell(b5, 3);
  enterDigit(b5, 7);
  setMode(b5, 'candidate');
  selectCell(b5, 2);
  enterDigit(b5, 1);
  enterDigit(b5, 2);

  // Switch to branch 0 (r2,c2 = 3) and reject it -> leaves [4, 5]
  selectSplitBranch(session, 0);
  const res1 = rejectActiveBranch(session);
  assert.deepEqual(res1, { changed: true, autoMerged: false });
  assert.equal(getCurrentSplit(session).branches.length, 2);
  assert.deepEqual(
    getCurrentSplit(session).branches.map((b) => b.label),
    ['r2,c2 = 4', 'r2,c2 = 5']
  );
  assert.equal(getSessionUndoCount(session) >= 1, true);

  // Undo restores branch 0 ('r2,c2 = 3')
  assert.equal(undoSession(session), true);
  assert.equal(getCurrentSplit(session).branches.length, 3);
  assert.equal(getCurrentSplit(session).branches[0].label, 'r2,c2 = 3');
  assert.equal(getCurrentSplit(session).activeBranchIndex, 0);

  // Reject branch 0 ('3'), then reject branch '4' -> only '5' remains -> auto-merges into root!
  rejectActiveBranch(session);
  // Active branch is now index 0 ('r2,c2 = 4'); serialize & deserialize mid-split first
  const rehydrated = deserializeGameSession(serializeGameSession(session, 10)).session;
  const res2 = rejectActiveBranch(rehydrated);
  assert.deepEqual(res2, { changed: true, autoMerged: true });
  assert.equal(rehydrated.splitStack.length, 0);
  assert.equal(canReject(rehydrated), false);

  const mergedRoot = getActiveState(rehydrated);
  assert.equal(mergedRoot.values[10], 5);
  assert.equal(mergedRoot.values[3], 7);
  assert.deepEqual(getCellCandidates(mergedRoot, 2), [1, 2]);
  assert.equal(mergedRoot.values[5], 0); // stayed blank

  // Undo after auto-merge restores the 2-branch split [4, 5] cleanly!
  const rehydratedAfterAutoMerge = deserializeGameSession(serializeGameSession(rehydrated, 15)).session;
  assert.equal(undoSession(rehydratedAfterAutoMerge), true);
  assert.equal(rehydratedAfterAutoMerge.splitStack.length, 1);
  assert.deepEqual(
    getCurrentSplit(rehydratedAfterAutoMerge).branches.map((b) => b.label),
    ['r2,c2 = 4', 'r2,c2 = 5']
  );
});
