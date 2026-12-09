/**
 * Difficulty-targeted Sudoku puzzle generator.
 *
 * Methodology:
 * 1. Generate a uniformly random valid complete 9x9 grid.
 * 2. Dig clues out while strictly maintaining a unique solution (verified by the exact solver).
 * 3. For Easy: stop with ~36-42 clues and verify Tier 1 (Naked/Hidden Singles) solves it.
 * 4. For Medium & Hard: dig to a minimal unique puzzle and grade with the human logic solver.
 * 5. For Diabolical ("Truly Hard"): use Ruin-and-Recreate hill-climbing over minimal puzzles
 *    for a grid — restoring 3-5 clues and re-digging in new orders to maximize the stall
 *    depth of Tier 1-3 logic and search-tree branching — until we obtain a unique puzzle
 *    that defeats all Tier 1-3 human techniques and requires Tier 4 chains or Tier 5
 *    forcing/bifurcation with meaningful remaining cell count and search complexity.
 */

import { shuffleInPlace } from './constants.js';
import { puzzles } from './puzzles.js';
import { gradePuzzle, solveWithHumanLogic } from './logicSolver.js';
import { analyzeExact, generateSolvedGrid, hasUniqueSolution } from './solver.js';

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'diabolical'];

/**
 * Dig clues from `puzzle` in `order` while keeping a unique solution.
 */
function digFromPuzzle(puzzle, order, minClues = 17) {
  let clues = 0;
  for (let i = 0; i < 81; i++) {
    if (puzzle[i] !== 0) clues++;
  }

  for (let k = 0; k < order.length && clues > minClues; k++) {
    const idx = order[k];
    if (puzzle[idx] === 0) continue;
    const saved = puzzle[idx];
    puzzle[idx] = 0;
    if (hasUniqueSolution(puzzle)) {
      clues--;
    } else {
      puzzle[idx] = saved;
    }
  }
  return clues;
}

/**
 * Dig symmetrically (180-degree rotational pairs) first, then optionally continue to minimal.
 */
function digSymmetricMinimal(solved, { rng = Math.random, minClues = 17, completeToMinimal = true } = {}) {
  const puzzle = new Uint8Array(solved);
  const halfIndices = [];
  for (let i = 0; i < 40; i++) halfIndices.push(i);
  shuffleInPlace(halfIndices, rng);

  let clues = 81;
  for (let k = 0; k < halfIndices.length && clues > minClues + 1; k++) {
    const a = halfIndices[k];
    const b = 80 - a;
    const savedA = puzzle[a];
    const savedB = puzzle[b];
    puzzle[a] = 0;
    puzzle[b] = 0;
    if (hasUniqueSolution(puzzle)) {
      clues -= 2;
    } else {
      puzzle[a] = savedA;
      puzzle[b] = savedB;
    }
  }

  // Center cell (40)
  if (clues > minClues && puzzle[40] !== 0) {
    const saved = puzzle[40];
    puzzle[40] = 0;
    if (hasUniqueSolution(puzzle)) {
      clues--;
    } else {
      puzzle[40] = saved;
    }
  }

  if (completeToMinimal && clues > minClues) {
    const rem = [];
    for (let i = 0; i < 81; i++) {
      if (puzzle[i] !== 0) rem.push(i);
    }
    shuffleInPlace(rem, rng);
    digFromPuzzle(puzzle, rem, minClues);
  }

  return puzzle;
}

function generateEasy(rng) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const solved = generateSolvedGrid(rng);
    const targetClues = 36 + Math.floor(rng() * 7); // 36..42 clues
    const puzzle = digSymmetricMinimal(solved, {
      rng,
      minClues: targetClues,
      completeToMinimal: false,
    });
    const grade = gradePuzzle(puzzle);
    if (grade.valid && grade.difficulty === 'easy') {
      return { puzzle, grade };
    }
  }
  // Fallback: dig less aggressively so singles definitely suffice
  const solved = generateSolvedGrid(rng);
  const puzzle = digSymmetricMinimal(solved, { rng, minClues: 44, completeToMinimal: false });
  return { puzzle, grade: gradePuzzle(puzzle) };
}

function generateMedium(rng) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const solved = generateSolvedGrid(rng);
    // Dig down to ~32 clues first, then remove clues gradually to catch the Tier 2 window
    const puzzle = digSymmetricMinimal(solved, {
      rng,
      minClues: 31,
      completeToMinimal: false,
    });
    let grade = gradePuzzle(puzzle);
    if (grade.valid && grade.difficulty === 'medium') {
      return { puzzle, grade };
    }
    if (grade.valid && grade.difficulty === 'easy') {
      const rem = [];
      for (let i = 0; i < 81; i++) {
        if (puzzle[i] !== 0) rem.push(i);
      }
      shuffleInPlace(rem, rng);
      for (let k = 0; k < rem.length; k++) {
        const idx = rem[k];
        const saved = puzzle[idx];
        puzzle[idx] = 0;
        if (!hasUniqueSolution(puzzle)) {
          puzzle[idx] = saved;
          continue;
        }
        grade = gradePuzzle(puzzle);
        if (grade.valid && grade.difficulty === 'medium') {
          return { puzzle, grade };
        }
        if (!grade.valid || grade.effectiveTier > 2) {
          puzzle[idx] = saved;
        }
      }
    }
  }
  return generateEasy(rng);
}

function generateHard(rng) {
  let bestFallback = null;
  for (let gridAttempt = 0; gridAttempt < 25; gridAttempt++) {
    const solved = generateSolvedGrid(rng);
    let current = digSymmetricMinimal(solved, { rng, minClues: 17, completeToMinimal: true });

    // Local hill-climbing: up to 6 ruin-and-recreate steps per solved grid
    for (let step = 0; step < 6; step++) {
      const grade = gradePuzzle(current);
      if (grade.valid && grade.difficulty === 'hard') {
        return { puzzle: current, grade };
      }
      if (
        grade.valid &&
        grade.effectiveTier >= 3 &&
        (!bestFallback || grade.effectiveTier === 3 || grade.score < bestFallback.grade.score)
      ) {
        bestFallback = { puzzle: current, grade };
      }

      // Restore 3-4 clues and re-dig in a fresh order
      const candidate = new Uint8Array(current);
      const holes = [];
      for (let i = 0; i < 81; i++) {
        if (candidate[i] === 0) holes.push(i);
      }
      shuffleInPlace(holes, rng);
      const restoreCount = Math.min(4, holes.length);
      for (let r = 0; r < restoreCount; r++) {
        candidate[holes[r]] = solved[holes[r]];
      }
      const present = [];
      for (let i = 0; i < 81; i++) {
        if (candidate[i] !== 0) present.push(i);
      }
      shuffleInPlace(present, rng);
      digFromPuzzle(candidate, present, 17);
      current = candidate;
    }
  }
  return bestFallback || generateMedium(rng);
}

/**
 * Score a puzzle quickly for how "truly hard" it is during hill-climbing.
 * Higher score = Tier 1-3 stall earlier + deeper exact search + fewer givens.
 */
function fastHardnessScore(puzzle) {
  const tier3 = solveWithHumanLogic(puzzle, { maxTier: 3 });
  const exact = analyzeExact(puzzle, { maxSolutions: 2 });
  if (exact.count !== 1) return { score: -1, tier3, exact };

  const tierScore = tier3.solved ? tier3.maxTierUsed * 20 : 200;
  const score =
    tierScore +
    tier3.remainingCells * 3 +
    exact.guesses * 25 +
    exact.nodes * 2 +
    tier3.score * 0.5;
  return { score, tier3, exact };
}

function isTrulyDiabolical(grade) {
  return grade.valid && grade.effectiveTier === 5 &&
    grade.remainingAfterTier4 >= 30 && grade.exactGuesses >= 8;
}

function generateDiabolical(rng, timeBudgetMs = 3000) {
  const startTime = Date.now();
  let best = null;

  for (let gridAttempt = 0; gridAttempt < 60; gridAttempt++) {
    if (gridAttempt > 0 && Date.now() - startTime > timeBudgetMs) break;

    const solved = generateSolvedGrid(rng);
    let current = digSymmetricMinimal(solved, { rng, minClues: 17, completeToMinimal: true });
    let currentEval = fastHardnessScore(current);

    // Quick check if already truly diabolical
    if (!currentEval.tier3.solved) {
      const grade = gradePuzzle(current);
      if (isTrulyDiabolical(grade)) {
        return { puzzle: current, grade };
      }
      if (!best || grade.score > best.grade.score) {
        best = { puzzle: current, grade };
      }
    }

    // Ruin-and-recreate hill-climbing from this grid
    for (let step = 0; step < 12; step++) {
      if (Date.now() - startTime > timeBudgetMs) break;

      const candidate = new Uint8Array(current);
      const holes = [];
      for (let i = 0; i < 81; i++) {
        if (candidate[i] === 0) holes.push(i);
      }
      shuffleInPlace(holes, rng);
      const restoreCount = Math.min(3 + Math.floor(rng() * 3), holes.length);
      for (let r = 0; r < restoreCount; r++) {
        candidate[holes[r]] = solved[holes[r]];
      }

      const present = [];
      for (let i = 0; i < 81; i++) {
        if (candidate[i] !== 0) present.push(i);
      }
      shuffleInPlace(present, rng);
      digFromPuzzle(candidate, present, 17);

      const candEval = fastHardnessScore(candidate);
      if (!candEval.tier3.solved) {
        const grade = gradePuzzle(candidate);
        if (isTrulyDiabolical(grade)) {
          return { puzzle: candidate, grade };
        }
        if (!best || grade.score > best.grade.score) {
          best = { puzzle: candidate, grade };
        }
      }

      // Accept improvement or occasional lateral/slight-downhill move (simulated annealing feel)
      if (candEval.score >= currentEval.score - 10) {
        current = candidate;
        currentEval = candEval;
      }
    }

    if (!best) {
      const grade = gradePuzzle(current);
      if (grade.valid) best = { puzzle: current, grade };
    }
  }

  return best;
}

/**
 * Generate a puzzle at the requested difficulty level:
 *   'easy' | 'medium' | 'hard' | 'diabolical'
 */
export function generatePuzzle(difficulty = 'medium', { rng = Math.random, timeBudgetMs = 3000 } = {}) {
  const generators = {
    easy: generateEasy,
    medium: generateMedium,
    hard: generateHard,
    diabolical: generateDiabolical,
  };
  if (!Object.hasOwn(generators, difficulty)) throw new Error(`Unknown difficulty: ${difficulty}`);
  const result = generators[difficulty](rng, timeBudgetMs);
  if (result?.grade.difficulty === difficulty &&
      (difficulty !== 'diabolical' || isTrulyDiabolical(result.grade))) return result;

  const bank = puzzles[difficulty];
  const puzzle = Uint8Array.from(bank[Math.floor(rng() * bank.length)]);
  return { puzzle, grade: gradePuzzle(puzzle) };
}
