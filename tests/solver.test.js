import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeExact,
  generateSolvedGrid,
  hasUniqueSolution,
  isValidCompleteGrid,
  solvePuzzle,
} from '../src/solver.js';

test('generateSolvedGrid produces valid complete grids', () => {
  for (let i = 0; i < 10; i++) {
    const grid = generateSolvedGrid();
    assert.equal(isValidCompleteGrid(grid), true);
  }
});

test('analyzeExact detects unique, multiple, and zero solutions', () => {
  const uniquePuzzle =
    '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
  assert.equal(hasUniqueSolution(uniquePuzzle), true);
  const sol = solvePuzzle(uniquePuzzle);
  assert.equal(isValidCompleteGrid(sol), true);

  // Removing a critical clue creates multiple solutions
  const multiPuzzle =
    '000070000600195000098000060800060003400803001700020006060000280000419005000080079';
  const multiRes = analyzeExact(multiPuzzle, { maxSolutions: 2 });
  assert.equal(multiRes.count, 2);
  assert.equal(hasUniqueSolution(multiPuzzle), false);
  assert.equal(solvePuzzle(multiPuzzle), null);

  // Impossible puzzle (two 5s in row 0)
  const impossible =
    '550070000600195000098000060800060003400803001700020006060000280000419005000080079';
  assert.equal(analyzeExact(impossible).count, 0);
});
