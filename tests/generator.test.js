import test from 'node:test';
import assert from 'node:assert/strict';
import { DIFFICULTIES, generatePuzzle } from '../src/generator.js';
import { solveWithHumanLogic } from '../src/logicSolver.js';
import { hasUniqueSolution, isValidCompleteGrid } from '../src/solver.js';

test('generates unique valid puzzles strictly matching each difficulty tier', () => {
  for (const diff of DIFFICULTIES) {
    const { puzzle, grade } = generatePuzzle(diff);
    assert.equal(puzzle.length, 81);
    assert.equal(hasUniqueSolution(puzzle), true, `${diff} puzzle must have unique solution`);
    assert.equal(isValidCompleteGrid(grade.solution), true);
    assert.equal(grade.difficulty, diff, `expected ${diff}, got ${grade.difficulty}`);

    if (diff === 'easy') {
      assert.equal(grade.effectiveTier, 1);
    } else if (diff === 'medium') {
      assert.equal(grade.effectiveTier, 2);
      assert.equal(solveWithHumanLogic(puzzle, { maxTier: 1 }).solved, false);
    } else if (diff === 'hard') {
      assert.equal(grade.effectiveTier, 3);
      assert.equal(solveWithHumanLogic(puzzle, { maxTier: 2 }).solved, false);
    } else if (diff === 'diabolical') {
      assert.ok(grade.effectiveTier >= 4, 'diabolical must require Tier 4 or higher');
      const tier3 = solveWithHumanLogic(puzzle, { maxTier: 3 });
      assert.equal(tier3.solved, false, 'diabolical must defeat Tier 1-3 logic');
      assert.ok(tier3.remainingCells >= 20, 'diabolical must stall with >= 20 cells remaining');
    }
  }
});
