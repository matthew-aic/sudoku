/**
 * Human-style deductive Sudoku solver and difficulty grader.
 *
 * Implements explicit logical deduction rules in increasing order of human difficulty:
 *   Tier 1 (Easy):       Naked Single, Hidden Single
 *   Tier 2 (Medium):     Locked Candidates (Pointing/Claiming), Naked/Hidden Pair & Triple
 *   Tier 3 (Hard):       Naked/Hidden Quad, X-Wing, XY-Wing, XYZ-Wing, Swordfish
 *   Tier 4 (Diabolical): Simple Coloring (Conjugate Chains), W-Wing, XY-Chain
 *
 * If all rules up to Tier 4 stall, the puzzle requires deeper forcing chains or bifurcation
 * (Tier 5), which together with exact MRV search metrics characterizes "Truly Hard" puzzles.
 */

import {
  ALL_DIGITS,
  BIT_TO_DIGIT,
  BOXES,
  BOX_OF,
  COLS,
  COL_OF,
  MASK_TO_DIGITS,
  PEERS,
  POPCOUNT,
  ROWS,
  ROW_OF,
  UNITS,
  cellsSeeEachOther,
  digitBit,
} from './constants.js';
import { analyzeExact } from './solver.js';

export const TECHNIQUE_META = {
  nakedSingle: { tier: 1, weight: 1, label: 'Naked Single' },
  hiddenSingle: { tier: 1, weight: 1.5, label: 'Hidden Single' },
  lockedCandidates: { tier: 2, weight: 3, label: 'Locked Candidates' },
  nakedPair: { tier: 2, weight: 3.5, label: 'Naked Pair' },
  hiddenPair: { tier: 2, weight: 4.5, label: 'Hidden Pair' },
  nakedTriple: { tier: 2, weight: 5.5, label: 'Naked Triple' },
  hiddenTriple: { tier: 2, weight: 6.5, label: 'Hidden Triple' },
  nakedQuad: { tier: 3, weight: 8, label: 'Naked Quad' },
  hiddenQuad: { tier: 3, weight: 9.5, label: 'Hidden Quad' },
  xWing: { tier: 3, weight: 11, label: 'X-Wing' },
  xyWing: { tier: 3, weight: 13, label: 'XY-Wing' },
  xyzWing: { tier: 3, weight: 15, label: 'XYZ-Wing' },
  swordfish: { tier: 3, weight: 17, label: 'Swordfish' },
  simpleColoring: { tier: 4, weight: 22, label: 'Simple Coloring' },
  wWing: { tier: 4, weight: 24, label: 'W-Wing' },
  xyChain: { tier: 4, weight: 28, label: 'XY-Chain' },
};

function createLogicState(puzzle) {
  const values = new Uint8Array(81);
  const cands = new Uint16Array(81);
  cands.fill(ALL_DIGITS);

  for (let i = 0; i < 81; i++) {
    const ch = typeof puzzle === 'string' ? puzzle.charCodeAt(i) - 48 : puzzle[i];
    const v = ch >= 1 && ch <= 9 ? ch : 0;
    if (v !== 0) {
      if (!placeDigit(values, cands, i, v)) return null;
    }
  }
  return { values, cands };
}

function placeDigit(values, cands, idx, digit) {
  const bit = digitBit(digit);
  if ((cands[idx] & bit) === 0) return false;
  values[idx] = digit;
  cands[idx] = 0;
  const peers = PEERS[idx];
  for (let p = 0; p < 20; p++) {
    cands[peers[p]] &= ~bit;
  }
  return true;
}

function eliminateBits(cands, indices, mask) {
  let changed = false;
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    if (cands[idx] & mask) {
      cands[idx] &= ~mask;
      changed = true;
    }
  }
  return changed;
}

// --- Tier 1 ---

function stepNakedSingle(state) {
  const { values, cands } = state;
  for (let i = 0; i < 81; i++) {
    if (values[i] === 0 && POPCOUNT[cands[i]] === 1) {
      placeDigit(values, cands, i, BIT_TO_DIGIT[cands[i]]);
      return true;
    }
  }
  return false;
}

function stepHiddenSingle(state) {
  const { values, cands } = state;
  for (let u = 0; u < 27; u++) {
    const cells = UNITS[u].cells;
    for (let d = 1; d <= 9; d++) {
      const bit = digitBit(d);
      let count = 0;
      let target = -1;
      for (let k = 0; k < 9; k++) {
        const idx = cells[k];
        if (values[idx] === d) {
          count = -1;
          break;
        }
        if (values[idx] === 0 && (cands[idx] & bit)) {
          count++;
          target = idx;
          if (count > 1) break;
        }
      }
      if (count === 1) {
        placeDigit(values, cands, target, d);
        return true;
      }
    }
  }
  return false;
}

// --- Tier 2 ---

function stepLockedCandidates(state) {
  const { cands } = state;
  let progress = false;

  // Pointing: candidates for d inside a box all lie in one row or one col
  for (let b = 0; b < 9; b++) {
    const boxCells = BOXES[b];
    for (let d = 1; d <= 9; d++) {
      const bit = digitBit(d);
      let rowMask = 0;
      let colMask = 0;
      let count = 0;
      for (let k = 0; k < 9; k++) {
        const idx = boxCells[k];
        if (cands[idx] & bit) {
          count++;
          rowMask |= 1 << ROW_OF[idx];
          colMask |= 1 << COL_OF[idx];
        }
      }
      if (count < 2) continue;
      if (POPCOUNT[rowMask] === 1) {
        const r = BIT_TO_DIGIT[rowMask] - 1;
        for (let c = 0; c < 9; c++) {
          const idx = r * 9 + c;
          if (BOX_OF[idx] !== b && (cands[idx] & bit)) {
            cands[idx] &= ~bit;
            progress = true;
          }
        }
      }
      if (POPCOUNT[colMask] === 1) {
        const c = BIT_TO_DIGIT[colMask] - 1;
        for (let r = 0; r < 9; r++) {
          const idx = r * 9 + c;
          if (BOX_OF[idx] !== b && (cands[idx] & bit)) {
            cands[idx] &= ~bit;
            progress = true;
          }
        }
      }
      if (progress) return true;
    }
  }

  // Claiming (Box-Line Reduction): candidates for d in a row or col all lie in one box
  for (let lineSet = 0; lineSet < 2; lineSet++) {
    const lines = lineSet === 0 ? ROWS : COLS;
    for (let l = 0; l < 9; l++) {
      const lineCells = lines[l];
      for (let d = 1; d <= 9; d++) {
        const bit = digitBit(d);
        let boxMask = 0;
        let count = 0;
        for (let k = 0; k < 9; k++) {
          const idx = lineCells[k];
          if (cands[idx] & bit) {
            count++;
            boxMask |= 1 << BOX_OF[idx];
          }
        }
        if (count >= 2 && POPCOUNT[boxMask] === 1) {
          const b = BIT_TO_DIGIT[boxMask] - 1;
          const boxCells = BOXES[b];
          for (let k = 0; k < 9; k++) {
            const idx = boxCells[k];
            const sameLine = lineSet === 0 ? ROW_OF[idx] === l : COL_OF[idx] === l;
            if (!sameLine && (cands[idx] & bit)) {
              cands[idx] &= ~bit;
              progress = true;
            }
          }
          if (progress) return true;
        }
      }
    }
  }

  return false;
}

function stepNakedSubset(state, size) {
  const { values, cands } = state;
  for (let u = 0; u < 27; u++) {
    const cells = UNITS[u].cells;
    const eligible = [];
    for (let k = 0; k < 9; k++) {
      const idx = cells[k];
      const cnt = POPCOUNT[cands[idx]];
      if (values[idx] === 0 && cnt >= 2 && cnt <= size) {
        eligible.push(idx);
      }
    }
    if (eligible.length < size) continue;

    // Enumerate combinations of `size` cells
    const combo = [];
    function search(start, unionMask) {
      if (POPCOUNT[unionMask] > size) return false;
      if (combo.length === size) {
        if (POPCOUNT[unionMask] === size) {
          const targets = [];
          for (let k = 0; k < 9; k++) {
            const idx = cells[k];
            if (values[idx] === 0 && !combo.includes(idx) && (cands[idx] & unionMask)) {
              targets.push(idx);
            }
          }
          if (targets.length > 0) {
            eliminateBits(cands, targets, unionMask);
            return true;
          }
        }
        return false;
      }
      for (let i = start; i <= eligible.length - (size - combo.length); i++) {
        const idx = eligible[i];
        combo.push(idx);
        if (search(i + 1, unionMask | cands[idx])) return true;
        combo.pop();
      }
      return false;
    }

    if (search(0, 0)) return true;
  }
  return false;
}

function stepHiddenSubset(state, size) {
  const { values, cands } = state;
  for (let u = 0; u < 27; u++) {
    const cells = UNITS[u].cells;
    // Map each missing digit to a 9-bit mask of positions in `cells`
    const digitPosMask = new Uint16Array(10);
    const eligibleDigits = [];
    let unsolvedCount = 0;

    for (let k = 0; k < 9; k++) {
      if (values[cells[k]] === 0) unsolvedCount++;
    }
    if (unsolvedCount <= size) continue;

    for (let d = 1; d <= 9; d++) {
      const bit = digitBit(d);
      let posMask = 0;
      for (let k = 0; k < 9; k++) {
        if (cands[cells[k]] & bit) {
          posMask |= 1 << k;
        }
      }
      const cnt = POPCOUNT[posMask];
      if (cnt >= 2 && cnt <= size) {
        digitPosMask[d] = posMask;
        eligibleDigits.push(d);
      }
    }
    if (eligibleDigits.length < size) continue;

    const combo = [];
    function search(start, posUnion, digitMask) {
      if (POPCOUNT[posUnion] > size) return false;
      if (combo.length === size) {
        if (POPCOUNT[posUnion] === size) {
          let changed = false;
          for (let k = 0; k < 9; k++) {
            if (posUnion & (1 << k)) {
              const idx = cells[k];
              if (cands[idx] & ~digitMask) {
                cands[idx] &= digitMask;
                changed = true;
              }
            }
          }
          return changed;
        }
        return false;
      }
      for (let i = start; i <= eligibleDigits.length - (size - combo.length); i++) {
        const d = eligibleDigits[i];
        combo.push(d);
        if (search(i + 1, posUnion | digitPosMask[d], digitMask | digitBit(d))) return true;
        combo.pop();
      }
      return false;
    }

    if (search(0, 0, 0)) return true;
  }
  return false;
}

// --- Tier 3 ---

function stepFish(state, size) {
  const { cands } = state;
  for (let d = 1; d <= 9; d++) {
    const bit = digitBit(d);
    for (let orient = 0; orient < 2; orient++) {
      const primaryLines = orient === 0 ? ROWS : COLS;
      const candidateLines = [];
      const lineCrossMask = new Uint16Array(9);

      for (let l = 0; l < 9; l++) {
        let mask = 0;
        const cells = primaryLines[l];
        for (let k = 0; k < 9; k++) {
          if (cands[cells[k]] & bit) {
            mask |= 1 << k;
          }
        }
        const cnt = POPCOUNT[mask];
        if (cnt >= 2 && cnt <= size) {
          lineCrossMask[l] = mask;
          candidateLines.push(l);
        }
      }

      if (candidateLines.length < size) continue;

      const chosen = [];
      function search(start, crossUnion) {
        if (POPCOUNT[crossUnion] > size) return false;
        if (chosen.length === size) {
          if (POPCOUNT[crossUnion] === size) {
            let changed = false;
            for (let k = 0; k < 9; k++) {
              if (!(crossUnion & (1 << k))) continue;
              for (let l = 0; l < 9; l++) {
                if (chosen.includes(l)) continue;
                const idx = orient === 0 ? l * 9 + k : k * 9 + l;
                if (cands[idx] & bit) {
                  cands[idx] &= ~bit;
                  changed = true;
                }
              }
            }
            return changed;
          }
          return false;
        }
        for (let i = start; i <= candidateLines.length - (size - chosen.length); i++) {
          const l = candidateLines[i];
          chosen.push(l);
          if (search(i + 1, crossUnion | lineCrossMask[l])) return true;
          chosen.pop();
        }
        return false;
      }

      if (search(0, 0)) return true;
    }
  }
  return false;
}

function stepXYWing(state) {
  const { cands } = state;
  const bivalues = [];
  for (let i = 0; i < 81; i++) {
    if (POPCOUNT[cands[i]] === 2) bivalues.push(i);
  }

  for (let pIdx = 0; pIdx < bivalues.length; pIdx++) {
    const pivot = bivalues[pIdx];
    const [a, b] = MASK_TO_DIGITS[cands[pivot]];
    const bitA = digitBit(a);
    const bitB = digitBit(b);

    const aPincers = [];
    const bPincers = [];
    for (let j = 0; j < bivalues.length; j++) {
      const other = bivalues[j];
      if (other === pivot || !cellsSeeEachOther(pivot, other)) continue;
      const m = cands[other];
      if ((m & bitA) && !(m & bitB)) aPincers.push(other);
      else if ((m & bitB) && !(m & bitA)) bPincers.push(other);
    }

    for (let i = 0; i < aPincers.length; i++) {
      const q = aPincers[i];
      const remQ = cands[q] & ~bitA;
      for (let j = 0; j < bPincers.length; j++) {
        const r = bPincers[j];
        const remR = cands[r] & ~bitB;
        if (remQ !== remR) continue;
        // remQ holds single digit C
        let changed = false;
        const peersQ = PEERS[q];
        for (let k = 0; k < 20; k++) {
          const target = peersQ[k];
          if (target !== pivot && target !== r && cellsSeeEachOther(target, r) && (cands[target] & remQ)) {
            cands[target] &= ~remQ;
            changed = true;
          }
        }
        if (changed) return true;
      }
    }
  }
  return false;
}

function stepXYZWing(state) {
  const { cands } = state;
  const trivalues = [];
  const bivalues = [];
  for (let i = 0; i < 81; i++) {
    const cnt = POPCOUNT[cands[i]];
    if (cnt === 3) trivalues.push(i);
    else if (cnt === 2) bivalues.push(i);
  }

  for (let pIdx = 0; pIdx < trivalues.length; pIdx++) {
    const pivot = trivalues[pIdx];
    const pMask = cands[pivot];
    const pincers = [];
    for (let j = 0; j < bivalues.length; j++) {
      const bCell = bivalues[j];
      if (cellsSeeEachOther(pivot, bCell) && (cands[bCell] & pMask) === cands[bCell]) {
        pincers.push(bCell);
      }
    }
    for (let i = 0; i < pincers.length; i++) {
      for (let j = i + 1; j < pincers.length; j++) {
        const q = pincers[i];
        const r = pincers[j];
        if ((cands[q] | cands[r]) !== pMask) continue;
        const common = cands[q] & cands[r];
        if (POPCOUNT[common] !== 1) continue;
        let changed = false;
        const peersP = PEERS[pivot];
        for (let k = 0; k < 20; k++) {
          const target = peersP[k];
          if (
            target !== q &&
            target !== r &&
            cellsSeeEachOther(target, q) &&
            cellsSeeEachOther(target, r) &&
            (cands[target] & common)
          ) {
            cands[target] &= ~common;
            changed = true;
          }
        }
        if (changed) return true;
      }
    }
  }
  return false;
}

// --- Tier 4 ---

function stepSimpleColoring(state) {
  const { cands } = state;
  for (let d = 1; d <= 9; d++) {
    const bit = digitBit(d);
    const adj = new Map();

    for (let u = 0; u < 27; u++) {
      const cells = UNITS[u].cells;
      const hits = [];
      for (let k = 0; k < 9; k++) {
        if (cands[cells[k]] & bit) hits.push(cells[k]);
      }
      if (hits.length === 2) {
        const [a, b] = hits;
        if (!adj.has(a)) adj.set(a, []);
        if (!adj.has(b)) adj.set(b, []);
        adj.get(a).push(b);
        adj.get(b).push(a);
      }
    }

    if (adj.size === 0) continue;

    const visited = new Set();
    for (const start of adj.keys()) {
      if (visited.has(start)) continue;
      const color0 = [];
      const color1 = [];
      const colorOf = new Map();
      const queue = [[start, 0]];
      visited.add(start);
      colorOf.set(start, 0);

      while (queue.length > 0) {
        const [node, col] = queue.shift();
        if (col === 0) color0.push(node);
        else color1.push(node);

        for (const nxt of adj.get(node)) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            colorOf.set(nxt, 1 - col);
            queue.push([nxt, 1 - col]);
          }
        }
      }

      if (color0.length + color1.length < 3) continue;

      // Rule 1: Color contradiction (two nodes of same color see each other)
      for (const group of [color0, color1]) {
        let contradiction = false;
        for (let i = 0; i < group.length && !contradiction; i++) {
          for (let j = i + 1; j < group.length; j++) {
            if (cellsSeeEachOther(group[i], group[j])) {
              contradiction = true;
              break;
            }
          }
        }
        if (contradiction) {
          let changed = false;
          for (let i = 0; i < group.length; i++) {
            if (cands[group[i]] & bit) {
              cands[group[i]] &= ~bit;
              changed = true;
            }
          }
          if (changed) return true;
        }
      }

      // Rule 2: Any uncolored cell with candidate d seeing both colors cannot be d
      let changed = false;
      for (let idx = 0; idx < 81; idx++) {
        if ((cands[idx] & bit) === 0 || colorOf.has(idx)) continue;
        let sees0 = false;
        let sees1 = false;
        for (let i = 0; i < color0.length; i++) {
          if (cellsSeeEachOther(idx, color0[i])) {
            sees0 = true;
            break;
          }
        }
        if (!sees0) continue;
        for (let i = 0; i < color1.length; i++) {
          if (cellsSeeEachOther(idx, color1[i])) {
            sees1 = true;
            break;
          }
        }
        if (sees0 && sees1) {
          cands[idx] &= ~bit;
          changed = true;
        }
      }
      if (changed) return true;
    }
  }
  return false;
}

function stepWWing(state) {
  const { cands } = state;
  const bivalues = [];
  for (let i = 0; i < 81; i++) {
    if (POPCOUNT[cands[i]] === 2) bivalues.push(i);
  }

  for (let i = 0; i < bivalues.length; i++) {
    for (let j = i + 1; j < bivalues.length; j++) {
      const a = bivalues[i];
      const b = bivalues[j];
      if (cands[a] !== cands[b]) continue;
      const [d1, d2] = MASK_TO_DIGITS[cands[a]];

      // Test strong link on one digit, eliminate the other digit from common peers
      for (const [linkDigit, elimDigit] of [
        [d1, d2],
        [d2, d1],
      ]) {
        const linkBit = digitBit(linkDigit);
        const elimBit = digitBit(elimDigit);
        for (let u = 0; u < 27; u++) {
          const cells = UNITS[u].cells;
          const hits = [];
          for (let k = 0; k < 9; k++) {
            if (cands[cells[k]] & linkBit) hits.push(cells[k]);
          }
          if (hits.length !== 2) continue;
          const [h1, h2] = hits;
          if (h1 === a || h1 === b || h2 === a || h2 === b) continue;
          const connected =
            (cellsSeeEachOther(a, h1) && cellsSeeEachOther(b, h2)) ||
            (cellsSeeEachOther(a, h2) && cellsSeeEachOther(b, h1));
          if (!connected) continue;

          let changed = false;
          const peersA = PEERS[a];
          for (let p = 0; p < 20; p++) {
            const target = peersA[p];
            if (target !== b && cellsSeeEachOther(target, b) && (cands[target] & elimBit)) {
              cands[target] &= ~elimBit;
              changed = true;
            }
          }
          if (changed) return true;
        }
      }
    }
  }
  return false;
}

function stepXYChain(state) {
  const { cands } = state;
  const bivalues = [];
  for (let i = 0; i < 81; i++) {
    if (POPCOUNT[cands[i]] === 2) bivalues.push(i);
  }
  if (bivalues.length < 3) return false;

  // Build peer adjacency among bivalue cells
  const bvPeers = new Map();
  for (let i = 0; i < bivalues.length; i++) {
    const a = bivalues[i];
    const list = [];
    for (let j = 0; j < bivalues.length; j++) {
      const b = bivalues[j];
      if (a !== b && cellsSeeEachOther(a, b) && (cands[a] & cands[b])) {
        list.push(b);
      }
    }
    bvPeers.set(a, list);
  }

  const MAX_DEPTH = 7;

  for (let sIdx = 0; sIdx < bivalues.length; sIdx++) {
    const startCell = bivalues[sIdx];
    const startDigits = MASK_TO_DIGITS[cands[startCell]];

    for (const targetDigit of startDigits) {
      const targetBit = digitBit(targetDigit);
      const firstOutMask = cands[startCell] & ~targetBit;

      // BFS over states (cell, incomingDigitMask) to find shortest valid XY-chain
      const visited = new Set();
      const queue = [[startCell, firstOutMask, 1]];
      visited.add((startCell << 10) | firstOutMask);

      while (queue.length > 0) {
        const [curCell, outMask, len] = queue.shift();
        if (len >= 3 && outMask === targetBit) {
          // Eliminate targetDigit from common peers of startCell and curCell
          let changed = false;
          const peersStart = PEERS[startCell];
          for (let p = 0; p < 20; p++) {
            const cell = peersStart[p];
            if (
              cell !== curCell &&
              cellsSeeEachOther(cell, curCell) &&
              (cands[cell] & targetBit)
            ) {
              cands[cell] &= ~targetBit;
              changed = true;
            }
          }
          if (changed) return true;
        }

        if (len >= MAX_DEPTH) continue;

        const nextList = bvPeers.get(curCell);
        for (let i = 0; i < nextList.length; i++) {
          const nxt = nextList[i];
          if (nxt === startCell) continue;
          if ((cands[nxt] & outMask) === 0) continue;
          const nextOut = cands[nxt] & ~outMask;
          if (POPCOUNT[nextOut] !== 1) continue;
          const key = (nxt << 10) | nextOut;
          if (!visited.has(key)) {
            visited.add(key);
            queue.push([nxt, nextOut, len + 1]);
          }
        }
      }
    }
  }
  return false;
}

const RULE_PIPELINE = [
  { key: 'nakedSingle', fn: stepNakedSingle },
  { key: 'hiddenSingle', fn: stepHiddenSingle },
  { key: 'lockedCandidates', fn: stepLockedCandidates },
  { key: 'nakedPair', fn: (s) => stepNakedSubset(s, 2) },
  { key: 'hiddenPair', fn: (s) => stepHiddenSubset(s, 2) },
  { key: 'nakedTriple', fn: (s) => stepNakedSubset(s, 3) },
  { key: 'hiddenTriple', fn: (s) => stepHiddenSubset(s, 3) },
  { key: 'nakedQuad', fn: (s) => stepNakedSubset(s, 4) },
  { key: 'hiddenQuad', fn: (s) => stepHiddenSubset(s, 4) },
  { key: 'xWing', fn: (s) => stepFish(s, 2) },
  { key: 'xyWing', fn: stepXYWing },
  { key: 'xyzWing', fn: stepXYZWing },
  { key: 'swordfish', fn: (s) => stepFish(s, 3) },
  { key: 'simpleColoring', fn: stepSimpleColoring },
  { key: 'wWing', fn: stepWWing },
  { key: 'xyChain', fn: stepXYChain },
];

/**
 * Attempt to solve the puzzle using only deductive human techniques up to `maxTier`.
 */
export function solveWithHumanLogic(puzzle, { maxTier = 4 } = {}) {
  const state = createLogicState(puzzle);
  if (!state) {
    return {
      solved: false,
      invalid: true,
      maxTierUsed: 0,
      hardestTechnique: null,
      score: 0,
      techniques: {},
      remainingCells: 81,
    };
  }

  const techniques = {};
  let maxTierUsed = 1;
  let maxWeightUsed = 0;
  let hardestTechnique = null;
  let score = 0;

  while (true) {
    let remaining = 0;
    let emptyCand = false;
    for (let i = 0; i < 81; i++) {
      if (state.values[i] === 0) {
        remaining++;
        if (state.cands[i] === 0) emptyCand = true;
      }
    }
    if (remaining === 0) {
      return {
        solved: true,
        invalid: false,
        maxTierUsed,
        hardestTechnique,
        score: Math.round(score * 10) / 10,
        techniques,
        remainingCells: 0,
      };
    }
    if (emptyCand) {
      return {
        solved: false,
        invalid: true,
        maxTierUsed,
        hardestTechnique,
        score: Math.round(score * 10) / 10,
        techniques,
        remainingCells: remaining,
      };
    }

    let stepped = false;
    for (let r = 0; r < RULE_PIPELINE.length; r++) {
      const rule = RULE_PIPELINE[r];
      const meta = TECHNIQUE_META[rule.key];
      if (meta.tier > maxTier) break;

      if (rule.fn(state)) {
        techniques[rule.key] = (techniques[rule.key] || 0) + 1;
        score += meta.weight;
        if (meta.tier > maxTierUsed) {
          maxTierUsed = meta.tier;
        }
        if (meta.weight > maxWeightUsed) {
          maxWeightUsed = meta.weight;
          hardestTechnique = rule.key;
        }
        stepped = true;
        break;
      }
    }

    if (!stepped) {
      return {
        solved: false,
        invalid: false,
        maxTierUsed,
        hardestTechnique,
        score: Math.round(score * 10) / 10,
        techniques,
        remainingCells: remaining,
      };
    }
  }
}

/**
 * Grade a puzzle's difficulty across both deductive logic and exact search complexity.
 *
 * Difficulty bands:
 *   - easy:       Solvable using Tier 1 only (Naked & Hidden Singles).
 *   - medium:     Requires Tier 2 (Locked Candidates / Pairs / Triples) and fails Tier 1 alone.
 *   - hard:       Requires Tier 3 (Quads, X-Wing, XY-Wing, XYZ-Wing, Swordfish) and fails Tier 2 alone.
 *   - diabolical: Fails Tier 1-3 completely; requires Tier 4 chains/coloring OR defeats all Tier 1-4
 *                 deductive rules (Tier 5 forcing chains / bifurcation) with non-trivial search effort.
 */
export function gradePuzzle(puzzle) {
  const exact = analyzeExact(puzzle, { maxSolutions: 2 });
  if (exact.count !== 1) {
    return {
      valid: false,
      solutionCount: exact.count,
      difficulty: null,
    };
  }

  let givens = 0;
  for (let i = 0; i < 81; i++) {
    const ch = typeof puzzle === 'string' ? puzzle.charCodeAt(i) - 48 : puzzle[i];
    if (ch >= 1 && ch <= 9) givens++;
  }

  const logic = solveWithHumanLogic(puzzle, { maxTier: 4 });
  const tier3Check = logic.maxTierUsed <= 3 && logic.solved ? logic : solveWithHumanLogic(puzzle, { maxTier: 3 });

  let difficulty;
  let effectiveTier = logic.solved ? logic.maxTierUsed : 5;
  let totalScore = logic.score;

  if (!logic.solved) {
    // Stalled after Tier 1-4: requires forcing chains / bifurcation (Tier 5)
    totalScore += logic.remainingCells * 1.5 + exact.guesses * 15 + exact.nodes * 1.5;
  }

  if (effectiveTier === 1) {
    difficulty = 'easy';
  } else if (effectiveTier === 2) {
    difficulty = 'medium';
  } else if (effectiveTier === 3) {
    difficulty = 'hard';
  } else {
    difficulty = 'diabolical';
  }

  return {
    valid: true,
    solutionCount: 1,
    solution: exact.solution,
    givens,
    difficulty,
    effectiveTier,
    solvedByLogic: logic.solved,
    hardestTechnique: logic.solved ? logic.hardestTechnique : 'forcingChain',
    techniques: logic.techniques,
    score: Math.round(totalScore * 10) / 10,
    remainingAfterTier3: tier3Check.remainingCells,
    remainingAfterTier4: logic.remainingCells,
    exactGuesses: exact.guesses,
    exactNodes: exact.nodes,
  };
}
