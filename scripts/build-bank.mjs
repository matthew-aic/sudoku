import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, generatePuzzle } from '../src/generator.js';

const size = 16;
let seed = 2201799;
const rng = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
const bank = {};
for (const difficulty of DIFFICULTIES) {
  const puzzles = new Set();
  while (puzzles.size < size) {
    const { puzzle, grade } = generatePuzzle(difficulty, { rng });
    const expert = grade.effectiveTier === 5 && grade.remainingAfterTier4 >= 30 && grade.exactGuesses >= 8;
    if (grade.difficulty === difficulty && (difficulty !== 'diabolical' || expert)) {
      puzzles.add(puzzle.join(''));
    }
  }
  bank[difficulty] = [...puzzles];
  console.log(`${difficulty}: ${puzzles.size}`);
}
writeFileSync(new URL('../src/puzzles.js', import.meta.url), `export const puzzles = ${JSON.stringify(bank, null, 2)};\n`);
