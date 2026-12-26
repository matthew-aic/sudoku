import { BOX_OF, COL_OF, ROW_OF } from './constants.js';
import {
  canMerge,
  canReject,
  canSplit,
  clearCell,
  createGameSession,
  deserializeGameSession,
  enterDigit,
  getActiveState,
  getBoardStatus,
  getCellCandidates,
  getCurrentSplit,
  getHighlightedNumber,
  getSessionUndoCount,
  mergeCurrentSplit,
  rejectActiveBranch,
  resetSession,
  selectCell,
  selectSplitBranch,
  serializeGameSession,
  setMode,
  splitSelectedCell,
  toggleMode,
  undoSession,
} from './gameState.js';
import { generatePuzzle } from './generator.js';

const STORAGE_KEY = 'logic_sudoku_save_v1';

const DIFFICULTY_LABELS = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  diabolical: 'Diabolical',
};

const boardEl = document.getElementById('sudokuBoard');
const numberPadEl = document.getElementById('numberPad');
const difficultyBadgeBtn = document.getElementById('difficultyBadgeBtn');
const difficultyLabelEl = document.getElementById('difficultyLabel');
const timerDisplayEl = document.getElementById('timerDisplay');
const pauseBtn = document.getElementById('pauseBtn');
const pauseIconEl = document.getElementById('pauseIcon');
const resumeBtn = document.getElementById('resumeBtn');
const pauseOverlayEl = document.getElementById('pauseOverlay');
const loadingOverlayEl = document.getElementById('loadingOverlay');
const loadingTextEl = document.getElementById('loadingText');
const statusBannerEl = document.getElementById('statusBanner');
const statusBannerTextEl = document.getElementById('statusBannerText');
const statusBannerCloseEl = document.getElementById('statusBannerClose');

const normalModeBtn = document.getElementById('normalModeBtn');
const candidateModeBtn = document.getElementById('candidateModeBtn');
const undoBtn = document.getElementById('undoBtn');
const resetBtn = document.getElementById('resetBtn');
const splitBtn = document.getElementById('splitBtn');
const mergeBtn = document.getElementById('mergeBtn');
const rejectBtn = document.getElementById('rejectBtn');
const splitMetaEl = document.getElementById('splitMeta');
const splitBranchBarEl = document.getElementById('splitBranchBar');
const newPuzzleBtn = document.getElementById('newPuzzleBtn');
const infoBtn = document.getElementById('infoBtn');

const newGameModal = document.getElementById('newGameModal');
const resetModal = document.getElementById('resetModal');
const confirmResetBtn = document.getElementById('confirmResetBtn');
const winModal = document.getElementById('winModal');
const winSummaryEl = document.getElementById('winSummary');
const winDiffEl = document.getElementById('winDiff');
const winTimeEl = document.getElementById('winTime');
const winMovesEl = document.getElementById('winMoves');
const winSplitsEl = document.getElementById('winSplits');
const winNewPuzzleBtn = document.getElementById('winNewPuzzleBtn');
const infoModal = document.getElementById('infoModal');

let session = null;
let elapsedSeconds = 0;
let paused = false;
let isGenerating = false;
let timerHandle = null;

// Pre-generated puzzle cache keyed by difficulty
const puzzleCache = new Map();
let worker = null;
let workerReqId = 0;
const pendingWorkerReqs = new Map();

function initWorker() {
  if (typeof Worker === 'undefined') return;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      const { id, ok, puzzle, meta, difficulty, error } = event.data;
      const pending = pendingWorkerReqs.get(id);
      if (pending) {
        pendingWorkerReqs.delete(id);
        if (ok) pending.resolve({ puzzle, meta, difficulty });
        else pending.reject(new Error(error || 'Worker generation error'));
      }
    };
    worker.onerror = () => {
      // Fallback to main thread generation if module worker fails
      for (const [, pending] of pendingWorkerReqs) {
        pending.reject(new Error('Worker error'));
      }
      pendingWorkerReqs.clear();
      worker = null;
    };
  } catch {
    worker = null;
  }
}

function requestGeneratedPuzzle(difficulty) {
  if (worker) {
    return new Promise((resolve, reject) => {
      const id = ++workerReqId;
      pendingWorkerReqs.set(id, { resolve, reject });
      worker.postMessage({ id, difficulty });
    }).catch(() => {
      const { puzzle, grade } = generatePuzzle(difficulty);
      return {
        puzzle,
        difficulty,
        meta: {
          givens: grade.givens,
          effectiveTier: grade.effectiveTier,
          hardestTechnique: grade.hardestTechnique,
          score: grade.score,
        },
      };
    });
  }
  return Promise.resolve().then(() => {
    const { puzzle, grade } = generatePuzzle(difficulty);
    return {
      puzzle,
      difficulty,
      meta: {
        givens: grade.givens,
        effectiveTier: grade.effectiveTier,
        hardestTechnique: grade.hardestTechnique,
        score: grade.score,
      },
    };
  });
}

function prewarmCache(difficulty) {
  if (puzzleCache.has(difficulty)) return;
  requestGeneratedPuzzle(difficulty)
    .then((res) => {
      if (!puzzleCache.has(difficulty)) {
        puzzleCache.set(difficulty, res);
      }
    })
    .catch(() => {});
}

// Build DOM cells and number pad once
const cellElements = [];
const padDigitButtons = [];

function buildBoardDom() {
  boardEl.innerHTML = '';
  for (let idx = 0; idx < 81; idx++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cell';
    btn.dataset.index = String(idx);
    btn.dataset.row = String(ROW_OF[idx]);
    btn.dataset.col = String(COL_OF[idx]);
    btn.setAttribute('role', 'gridcell');
    btn.addEventListener('click', () => onCellSelect(idx));
    boardEl.appendChild(btn);
    cellElements.push(btn);
  }
}

function buildNumberPadDom() {
  numberPadEl.innerHTML = '';
  for (let d = 1; d <= 9; d++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pad-btn';
    btn.dataset.digit = String(d);
    btn.innerHTML = `<span>${d}</span><span class="pad-rem" aria-hidden="true"></span>`;
    btn.addEventListener('click', () => onDigitInput(d));
    numberPadEl.appendChild(btn);
    padDigitButtons.push(btn);
  }

  const eraseBtn = document.createElement('button');
  eraseBtn.type = 'button';
  eraseBtn.className = 'pad-btn pad-erase';
  eraseBtn.textContent = 'Erase';
  eraseBtn.addEventListener('click', onErase);
  numberPadEl.appendChild(eraseBtn);
}

function formatTime(totalSeconds) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function showBanner(message, type = 'warning') {
  statusBannerTextEl.textContent = message;
  statusBannerEl.className = `status-banner ${type}`;
}

function hideBanner() {
  statusBannerEl.classList.add('hidden');
}

function saveToStorage() {
  if (!session) return;
  try {
    localStorage.setItem(STORAGE_KEY, serializeGameSession(session, elapsedSeconds));
  } catch {
    // Ignore quota errors
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return deserializeGameSession(raw);
  } catch {
    return null;
  }
}

function startTimer() {
  stopTimer();
  timerHandle = setInterval(() => {
    const active = getActiveState(session);
    if (!paused && active && !session.rootState.solved && !active.solved && !isGenerating) {
      elapsedSeconds++;
      timerDisplayEl.textContent = formatTime(elapsedSeconds);
      if (elapsedSeconds % 5 === 0) saveToStorage();
    }
  }, 1000);
}

function stopTimer() {
  if (timerHandle !== null) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function setPaused(nextPaused) {
  paused = nextPaused;
  pauseOverlayEl.classList.toggle('hidden', !paused);
  pauseIconEl.textContent = paused ? '▶' : '❚❚';
  pauseBtn.setAttribute('aria-label', paused ? 'Resume timer' : 'Pause timer');
}

function openModal(modal) {
  closeAllModals();
  modal.classList.remove('hidden');
}

function closeModal(modal) {
  modal.classList.add('hidden');
}

function closeAllModals() {
  [newGameModal, resetModal, winModal, infoModal].forEach(closeModal);
}

function renderSplitBar() {
  const split = getCurrentSplit(session);
  const hasSplit = Boolean(split);
  document.body.classList.toggle('has-split', hasSplit);
  splitBranchBarEl.classList.toggle('hidden', !hasSplit);

  splitBtn.disabled = !canSplit(session);
  mergeBtn.disabled = !canMerge(session);
  rejectBtn.disabled = !canReject(session);

  if (!hasSplit) {
    splitBranchBarEl.innerHTML = '';
    splitMetaEl.textContent = canSplit(session)
      ? 'Ready to split selected cell'
      : 'Select cell with 2+ candidates';
    return;
  }

  const depthPrefix = session.splitStack.length > 1 ? `Depth ${session.splitStack.length} · ` : '';
  const activeBranch = split.branches[split.activeBranchIndex];
  splitMetaEl.textContent = `${depthPrefix}${activeBranch.label} (${split.activeBranchIndex + 1}/${split.branches.length})`;

  splitBranchBarEl.innerHTML = '';
  split.branches.forEach((branch, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const branchStatus = getBoardStatus(branch.state);
    btn.className = 'split-branch-btn';
    if (index === split.activeBranchIndex) btn.classList.add('active');
    if (branchStatus.hasConflicts) btn.classList.add('has-conflict');
    btn.textContent = branch.label;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(index === split.activeBranchIndex));
    btn.addEventListener('click', () => onSelectSplitBranch(index));
    splitBranchBarEl.appendChild(btn);
  });
}

function render() {
  const state = getActiveState(session);
  if (!state) return;

  renderSplitBar();

  const status = getBoardStatus(state);
  const highlightNum = getHighlightedNumber(state);
  const sel = state.selected;
  const selRow = sel !== null ? ROW_OF[sel] : -1;
  const selCol = sel !== null ? COL_OF[sel] : -1;
  const selBox = sel !== null ? BOX_OF[sel] : -1;

  // Difficulty pill
  const diffLabel = DIFFICULTY_LABELS[state.difficulty] || state.difficulty;
  difficultyLabelEl.textContent = diffLabel;
  difficultyBadgeBtn.className = `difficulty-pill diff-${state.difficulty}`;

  // Highlight active difficulty in modal
  document.querySelectorAll('.diff-option').forEach((opt) => {
    opt.classList.toggle('current', opt.dataset.difficulty === state.difficulty);
  });

  // Timer
  timerDisplayEl.textContent = formatTime(elapsedSeconds);

  // Mode toggle & pad styling
  const isCandidate = state.mode === 'candidate';
  normalModeBtn.classList.toggle('active', !isCandidate);
  normalModeBtn.setAttribute('aria-pressed', String(!isCandidate));
  candidateModeBtn.classList.toggle('active', isCandidate);
  candidateModeBtn.setAttribute('aria-pressed', String(isCandidate));

  // Undo & Reset buttons
  const undoCount = getSessionUndoCount(session);
  undoBtn.disabled = undoCount === 0;
  undoBtn.textContent = undoCount > 0 ? `↶ Undo (${undoCount})` : '↶ Undo';

  // Count digit occurrences for pad remaining indicator
  const digitCounts = new Uint8Array(10);
  for (let i = 0; i < 81; i++) {
    const v = state.values[i];
    if (v >= 1 && v <= 9) digitCounts[v]++;
  }

  for (let d = 1; d <= 9; d++) {
    const btn = padDigitButtons[d - 1];
    btn.classList.toggle('candidate-active', isCandidate);
    const rem = Math.max(0, 9 - digitCounts[d]);
    btn.classList.toggle('completed', !isCandidate && digitCounts[d] >= 9);
    const remEl = btn.querySelector('.pad-rem');
    remEl.textContent = !isCandidate && rem > 0 ? `${rem}` : '';
  }

  // Render cells
  for (let idx = 0; idx < 81; idx++) {
    const cellEl = cellElements[idx];
    const val = state.values[idx];
    const isGiven = state.givens[idx] !== 0;
    const isSelected = idx === sel;
    const isPeer =
      sel !== null &&
      !isSelected &&
      (ROW_OF[idx] === selRow || COL_OF[idx] === selCol || BOX_OF[idx] === selBox);
    const isSameNum = highlightNum !== 0 && val === highlightNum;
    const isConflict = status.conflicts.has(idx);

    cellEl.classList.toggle('given', isGiven);
    cellEl.classList.toggle('selected', isSelected);
    cellEl.classList.toggle('peer', isPeer);
    cellEl.classList.toggle('same-number', isSameNum);
    cellEl.classList.toggle('conflict', isConflict);

    const row1 = ROW_OF[idx] + 1;
    const col1 = COL_OF[idx] + 1;
    const cands = val === 0 ? getCellCandidates(state, idx) : [];
    cellEl.setAttribute(
      'aria-label',
      `Row ${row1} Column ${col1}, ${val ? (isGiven ? `given ${val}` : `entered ${val}`) : 'empty'}`
    );

    if (val !== 0) {
      cellEl.innerHTML = `<span class="cell-value">${val}</span>`;
    } else if (cands.length > 0) {
      const candMask = state.candidates[idx];
      let html = '<div class="cand-grid">';
      for (let d = 1; d <= 9; d++) {
        const present = (candMask & (1 << (d - 1))) !== 0;
        const match = present && highlightNum === d;
        html += `<span class="cand-item${match ? ' match' : ''}">${present ? d : ''}</span>`;
      }
      html += '</div>';
      cellEl.innerHTML = html;
    } else {
      cellEl.innerHTML = '';
    }
  }
}

function handleAfterBoardChange(res) {
  const state = getActiveState(session);
  const status = getBoardStatus(state);

  if (status.isSolved) {
    state.solved = true;
    setPaused(false);
    const formattedTime = formatTime(elapsedSeconds);
    const diffName = DIFFICULTY_LABELS[state.difficulty] || state.difficulty;
    showBanner(`Puzzle solved in ${formattedTime}!`, 'success');
    winSummaryEl.textContent = `You solved this ${diffName} puzzle without a single conflict.`;
    winDiffEl.textContent = diffName;
    winTimeEl.textContent = formattedTime;
    winMovesEl.textContent = String(state.moveCount);
    winSplitsEl.textContent = String(session.splitCount || 0);
    openModal(winModal);
  } else if (res?.justFilledLastCell && status.hasConflicts) {
    showBanner(
      'All cells are filled, but there are conflicting numbers highlighted in red. Fix them to complete the puzzle!',
      'warning'
    );
  } else if (status.isFull && status.hasConflicts) {
    showBanner(
      'Board is full, but conflicting entries remain highlighted in red.',
      'warning'
    );
  } else if (!status.hasConflicts && statusBannerEl.classList.contains('warning')) {
    hideBanner();
  }

  saveToStorage();
  render();
}

function onCellSelect(idx) {
  const state = getActiveState(session);
  if (!state || paused || isGenerating) return;
  selectCell(state, idx);
  saveToStorage();
  render();
}

function onDigitInput(digit) {
  const state = getActiveState(session);
  if (!state || paused || isGenerating || state.solved) return;
  const wasSolved = state.solved;
  const res = enterDigit(state, digit);
  if (!res.changed) return;
  if (!wasSolved) {
    handleAfterBoardChange(res);
  }
}

function onErase() {
  const state = getActiveState(session);
  if (!state || paused || isGenerating || state.solved) return;
  if (clearCell(state)) {
    handleAfterBoardChange({ justFilledLastCell: false });
  }
}

function onUndo() {
  if (!session || paused || isGenerating) return;
  if (undoSession(session)) {
    const active = getActiveState(session);
    if (!active.solved && statusBannerEl.classList.contains('success')) {
      hideBanner();
    }
    handleAfterBoardChange({ justFilledLastCell: false });
  }
}

function onSplit() {
  if (!session || paused || isGenerating) return;
  if (splitSelectedCell(session)) {
    hideBanner();
    saveToStorage();
    render();
  }
}

function onSelectSplitBranch(index) {
  if (!session || paused || isGenerating) return;
  if (selectSplitBranch(session, index)) {
    hideBanner();
    saveToStorage();
    render();
  }
}

function onMerge() {
  if (!session || paused || isGenerating) return;
  if (mergeCurrentSplit(session)) {
    hideBanner();
    handleAfterBoardChange({ justFilledLastCell: false });
  }
}

function onReject() {
  if (!session || paused || isGenerating) return;
  const res = rejectActiveBranch(session);
  if (res.changed) {
    hideBanner();
    handleAfterBoardChange({ justFilledLastCell: false });
  }
}

function onConfirmReset() {
  if (!session) return;
  resetSession(session);
  hideBanner();
  closeModal(resetModal);
  saveToStorage();
  render();
}

async function startNewGame(difficulty) {
  closeAllModals();
  hideBanner();
  setPaused(false);
  isGenerating = true;
  loadingTextEl.textContent = `Generating ${DIFFICULTY_LABELS[difficulty]} puzzle…`;
  loadingOverlayEl.classList.remove('hidden');

  try {
    let generated;
    if (puzzleCache.has(difficulty)) {
      generated = puzzleCache.get(difficulty);
      puzzleCache.delete(difficulty);
    } else {
      // Allow UI paint before synchronous fallback if needed
      await new Promise((r) => setTimeout(r, 16));
      generated = await requestGeneratedPuzzle(difficulty);
    }

    session = createGameSession({
      puzzle: generated.puzzle,
      difficulty,
      meta: generated.meta,
    });
    elapsedSeconds = 0;
    saveToStorage();
    startTimer();
    prewarmCache(difficulty);
  } finally {
    isGenerating = false;
    loadingOverlayEl.classList.add('hidden');
    render();
  }
}

function setupEventListeners() {
  normalModeBtn.addEventListener('click', () => {
    const state = getActiveState(session);
    if (!state) return;
    setMode(state, 'normal');
    saveToStorage();
    render();
  });

  candidateModeBtn.addEventListener('click', () => {
    const state = getActiveState(session);
    if (!state) return;
    setMode(state, 'candidate');
    saveToStorage();
    render();
  });

  undoBtn.addEventListener('click', onUndo);
  splitBtn.addEventListener('click', onSplit);
  mergeBtn.addEventListener('click', onMerge);
  rejectBtn.addEventListener('click', onReject);

  resetBtn.addEventListener('click', () => {
    if (!session || isGenerating) return;
    openModal(resetModal);
  });

  confirmResetBtn.addEventListener('click', onConfirmReset);

  newPuzzleBtn.addEventListener('click', () => openModal(newGameModal));
  difficultyBadgeBtn.addEventListener('click', () => openModal(newGameModal));
  winNewPuzzleBtn.addEventListener('click', () => openModal(newGameModal));
  infoBtn.addEventListener('click', () => openModal(infoModal));

  pauseBtn.addEventListener('click', () => {
    const state = getActiveState(session);
    if (!state || state.solved || isGenerating) return;
    setPaused(!paused);
  });

  resumeBtn.addEventListener('click', () => setPaused(false));

  statusBannerCloseEl.addEventListener('click', hideBanner);

  document.querySelectorAll('.diff-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      startNewGame(btn.dataset.difficulty);
    });
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeModal);
      if (target) closeModal(target);
    });
  });

  [newGameModal, resetModal, winModal, infoModal].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop);
    });
  });

  // Keyboard support for desktop players
  document.addEventListener('keydown', (e) => {
    const state = getActiveState(session);
    if (!state || paused || isGenerating) return;
    const anyModalOpen = [newGameModal, resetModal, winModal, infoModal].some(
      (m) => !m.classList.contains('hidden')
    );
    if (e.key === 'Escape') {
      closeAllModals();
      return;
    }
    if (anyModalOpen) return;

    if (e.key >= '1' && e.key <= '9') {
      e.preventDefault();
      onDigitInput(Number(e.key));
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
      e.preventDefault();
      onErase();
    } else if (e.key === 'c' || e.key === 'C' || e.key === 'n' || e.key === 'N' || e.key === ' ') {
      e.preventDefault();
      toggleMode(state);
      saveToStorage();
      render();
    } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
      e.preventDefault();
      onUndo();
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      let idx = state.selected ?? 40;
      let r = ROW_OF[idx];
      let c = COL_OF[idx];
      if (e.key === 'ArrowUp') r = (r + 8) % 9;
      else if (e.key === 'ArrowDown') r = (r + 1) % 9;
      else if (e.key === 'ArrowLeft') c = (c + 8) % 9;
      else if (e.key === 'ArrowRight') c = (c + 1) % 9;
      onCellSelect(r * 9 + c);
    }
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    return;
  }
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
}

async function init() {
  registerServiceWorker();
  initWorker();
  buildBoardDom();
  buildNumberPadDom();
  setupEventListeners();

  const saved = loadFromStorage();
  if (saved && saved.session) {
    session = saved.session;
    elapsedSeconds = saved.elapsedSeconds;
    const active = getActiveState(session);
    render();
    startTimer();
    prewarmCache(active.difficulty);
    if (active.solved) {
      showBanner(`Puzzle solved in ${formatTime(elapsedSeconds)}!`, 'success');
    }
  } else {
    await startNewGame('medium');
  }

  // Warm hard & diabolical in background for instant switching
  setTimeout(() => prewarmCache('hard'), 400);
  setTimeout(() => prewarmCache('diabolical'), 900);
}

init();
