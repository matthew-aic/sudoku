import { COL_OF, ROW_OF, PEERS, shuffleInPlace } from './constants.js';
import {
  clearCell, createGameState, enterDigit, getBoardStatus, getCellCandidates,
  getHighlightedNumber, resetPuzzle, selectCell, setMode as setEntryMode, undo as undoState,
} from './gameState.js';
import { puzzles } from './puzzles.js';

const byId = id => document.getElementById(id);
const board = byId('board');
const level = byId('difficulty');
const status = byId('status');
const timer = byId('timer');
const undo = byId('undo');
const erase = byId('erase');
const reset = byId('reset');
const modes = [byId('normal'), byId('candidate')];
const decks = new Map();
const lastPuzzle = new Map();
let state, started, finished;
const cells = Array.from({ length: 9 }, (_, row) => {
  const rowElement = document.createElement('div');
  rowElement.className = 'row';
  rowElement.setAttribute('role', 'row');
  board.append(rowElement);
  return Array.from({ length: 9 }, (_, col) => {
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.setAttribute('role', 'gridcell');
    cell.addEventListener('click', () => select(row * 9 + col));
    rowElement.append(cell);
    return cell;
  });
}).flat();

for (const [key, name] of Object.entries({ easy: 'Easy', medium: 'Medium', hard: 'Hard', diabolical: 'Expert' })) {
  level.add(new Option(name, key));
}
for (let digit = 1; digit <= 9; digit++) {
  const button = document.createElement('button');
  button.textContent = digit;
  button.addEventListener('click', () => enter(digit));
  byId('numbers').append(button);
}

function newPuzzle() {
  const difficulty = level.value;
  if (!decks.get(difficulty)?.length) {
    const deck = shuffleInPlace([...puzzles[difficulty]]);
    if (deck.at(-1) === lastPuzzle.get(difficulty)) {
      [deck[0], deck[deck.length - 1]] = [deck.at(-1), deck[0]];
    }
    decks.set(difficulty, deck);
  }
  const puzzle = decks.get(difficulty).pop();
  lastPuzzle.set(difficulty, puzzle);
  state = createGameState({ puzzle, difficulty });
  restart();
}

function restart() {
  resetPuzzle(state);
  selectCell(state, null);
  started = null;
  finished = null;
  setMode(false);
  render();
}

function select(index) {
  selectCell(state, index);
  if (started === null) started = Date.now();
  render();
}

function setMode(useCandidates) {
  setEntryMode(state, useCandidates ? 'candidate' : 'normal');
  const candidate = state.mode === 'candidate';
  modes[0].setAttribute('aria-pressed', String(!candidate));
  modes[1].setAttribute('aria-pressed', String(candidate));
  byId('mode-help').textContent = candidate
    ? 'Tap a number to add or remove a pencil mark in an empty cell.'
    : 'Select a cell, then enter a number.';
}

function enter(digit) {
  if (finished !== null) return;
  if (enterDigit(state, digit).changed) render();
}

function undoMove() {
  if (!undoState(state)) return;
  finished = null;
  render();
}

function eraseCell() {
  if (finished === null && clearCell(state)) render();
}

function tick() {
  const seconds = started === null ? 0 : Math.floor(((finished ?? Date.now()) - started) / 1000);
  const hours = Math.floor(seconds / 3600);
  const pad = n => String(n).padStart(2, '0');
  timer.textContent = [ ...(hours ? [String(hours)] : []), pad(Math.floor(seconds / 60) % 60), pad(seconds % 60) ].join(':');
}

function render() {
  const { givens: clues, values, candidates: notes, selected } = state;
  const { conflicts, hasConflicts: invalid, isFull: full, isSolved: solved } = getBoardStatus(state);
  if (solved && finished === null) finished = Date.now();
  tick();

  const highlight = getHighlightedNumber(state);
  cells.forEach((cell, index) => {
    const value = values[index];
    const mask = notes[index];
    const classes = ['cell'];
    if (clues[index]) classes.push('given');
    if (PEERS[selected]?.includes(index)) classes.push('peer');
    if (highlight && value === highlight) classes.push('match');
    if (index === selected) classes.push('selected');
    if (conflicts.has(index)) classes.push('conflict');
    cell.className = classes.join(' ');
    cell.tabIndex = index === Math.max(0, selected) ? 0 : -1;
    cell.setAttribute('aria-selected', String(index === selected));
    cell.setAttribute('aria-readonly', String(Boolean(clues[index])));
    const description = value || (mask ? `candidates ${getCellCandidates(state, index).join(', ')}` : 'empty');
    cell.setAttribute('aria-label', `Row ${ROW_OF[index] + 1}, column ${COL_OF[index] + 1}: ${description}${conflicts.has(index) ? ', conflict' : ''}`);
    if (value) cell.textContent = value;
    else if (mask) {
      const grid = document.createElement('span');
      grid.className = 'notes';
      grid.setAttribute('aria-hidden', 'true');
      for (let digit = 1; digit <= 9; digit++) {
        const mark = document.createElement('span');
        if (mask & digitBit(digit)) mark.textContent = digit;
        grid.append(mark);
      }
      cell.replaceChildren(grid);
    } else cell.textContent = '';
  });

  undo.disabled = !state.undoStack.length;
  reset.disabled = started === null;
  erase.disabled = selected === null || Boolean(clues[selected]) || solved || !(values[selected] || notes[selected]);
  status.classList.toggle('solved', solved);
  const message = solved ? `Puzzle solved in ${timer.textContent}!`
    : full ? 'The board is full. Resolve the highlighted conflicts to finish.'
    : invalid ? 'Highlighted cells contain a duplicate in a row, column, or box.' : '';
  if (status.textContent !== message) status.textContent = message;
}

modes[0].addEventListener('click', () => setMode(false));
modes[1].addEventListener('click', () => setMode(true));
undo.addEventListener('click', undoMove);
erase.addEventListener('click', eraseCell);
reset.addEventListener('click', restart);
byId('new').addEventListener('click', newPuzzle);
level.addEventListener('change', newPuzzle);

document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLSelectElement || event.altKey) return;
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    undoMove();
    return;
  }
  if (event.metaKey || event.ctrlKey) return;
  if (/^[1-9]$/.test(event.key)) enter(Number(event.key));
  if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    eraseCell();
  }
  if (event.key.toLowerCase() === 'n') setMode(state.mode !== 'candidate');
  const movement = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  if (board.contains(event.target) && Object.hasOwn(movement, event.key)) {
    event.preventDefault();
    const current = cells.indexOf(event.target);
    const [row, col] = movement[event.key];
    const clamp = n => Math.min(8, Math.max(0, n));
    select(clamp(ROW_OF[current] + row) * 9 + clamp(COL_OF[current] + col));
    cells[state.selected].focus();
  }
});

newPuzzle();
setInterval(tick, 250);
