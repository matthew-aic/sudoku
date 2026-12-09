import { generatePuzzle } from './generator.js';

self.onmessage = (event) => {
  const { id, difficulty } = event.data;
  try {
    const { puzzle, grade } = generatePuzzle(difficulty);
    self.postMessage({
      id,
      ok: true,
      difficulty,
      puzzle: Array.from(puzzle),
      meta: {
        givens: grade.givens,
        effectiveTier: grade.effectiveTier,
        hardestTechnique: grade.hardestTechnique,
        score: grade.score,
        remainingAfterTier3: grade.remainingAfterTier3,
        exactGuesses: grade.exactGuesses,
      },
    });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err?.message || 'Generation failed',
    });
  }
};
