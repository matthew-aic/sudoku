import test from 'node:test';
import assert from 'node:assert/strict';
import { gradePuzzle, solveWithHumanLogic } from '../src/logicSolver.js';

test('grades classic easy puzzle as Tier 1 easy', () => {
  const easyPuzzle =
    '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
  const grade = gradePuzzle(easyPuzzle);
  assert.equal(grade.valid, true);
  assert.equal(grade.difficulty, 'easy');
  assert.equal(grade.effectiveTier, 1);
  assert.equal(grade.solvedByLogic, true);
});

test('grades AI Escargot as diabolical and defeats Tier 1-4 logic solver', () => {
  const escargot =
    '100007090030020008009600500005300900010080002600004000300000010040000007007000300';
  const tier3 = solveWithHumanLogic(escargot, { maxTier: 3 });
  assert.equal(tier3.solved, false);
  assert.ok(tier3.remainingCells > 40);

  const grade = gradePuzzle(escargot);
  assert.equal(grade.valid, true);
  assert.equal(grade.difficulty, 'diabolical');
  assert.equal(grade.effectiveTier, 5);
  assert.equal(grade.solvedByLogic, false);
  assert.ok(grade.exactGuesses >= 10);
});
