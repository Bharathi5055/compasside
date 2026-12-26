(() => {
  'use strict';

  // Phase 2: Logical Canvas Dimensions & Scaling
  const CHART_WIDTH = 760;
  const CHART_HEIGHT = 500;
  const DIAL_SIZE = 210;
  const PRESSURE_W = 110;
  const PRESSURE_H = 64;
  let canvasDpr = 1;

  // Main Loop Timing State
  let lastFrameTime = 0;
  let fpsEstimate = 60;
  let rafId = null;

  const LEAGUE_PX = 24; // 1 league = 24 chart pixels
  const SURVEY_RADIUS = 28; // how close a plotted point must land to chart a landmark

  // Phase 3: Centralized Game State Enum
  const GAME_STATES = {
    MENU: 'menu',
    PLAYING: 'playing',
    PAUSED: 'paused',
    VICTORY: 'victory',
    DEFEAT: 'defeat'
  };

  // Two-Level Progression Data (with level-specific timers & resources)
  const LEVELS = [
    {
      id: 1,
      title: 'I · Calm Waters',
      ink: 140,
      maxInk: 140,
      provisions: 120,
      maxProvisions: 120,
      hull: 100,
      wax: 2,
      timeLimitSec: 210,
      pressureRate: 0.85, // gentle beginner pressure pace
      guided: true,
      start: { x: 110, y: 400 },
      wind: { angleDeg: 0, strengthPx: 0, label: 'Calm (0°)' },
      fogEnabled: false,
      landmarks: [
        { id: 'lm1', name: 'Coral Lighthouse', x: 255, y: 270, radius: 19, surveyed: false },
        { id: 'lm2', name: 'Saffron Cove', x: 470, y: 175, radius: 19, surveyed: false },
        { id: 'lm3', name: 'Meridian Arch', x: 635, y: 365, radius: 20, surveyed: false }
      ],
      reefs: [
        { x: 410, y: 345, r: 30, label: 'Shoal' },
        { x: 430, y: 105, r: 24, label: 'Barnacle Reef' }
      ]
    },
    {
      id: 2,
      title: 'II · Declination Storm',
      ink: 145,
      maxInk: 145,
      provisions: 115,
      maxProvisions: 115,
      hull: 100,
      wax: 2,
      timeLimitSec: 165,
      pressureRate: 1.45, // balanced storm pressure (tense but fair)
      splitLane: true,
      hasStorms: true,
      start: { x: 90, y: 255 },
      wind: { angleDeg: 20, strengthPx: 26, label: 'E-NE Gust (1.1 lg)' },
      fogEnabled: true,
      landmarks: [
        { id: 'lm1', name: 'Amber Cay', x: 265, y: 125, radius: 17, lane: 'A', surveyed: false },
        { id: 'lm2', name: 'Basalt Spire', x: 470, y: 112, radius: 17, lane: 'A', surveyed: false },
        { id: 'lm3', name: 'Twin Bell Buoy', x: 652, y: 225, radius: 18, lane: 'B', surveyed: false },
        { id: 'lm4', name: 'Whispering Shoal', x: 530, y: 392, radius: 18, lane: 'B', surveyed: false },
        { id: 'lm5', name: 'Crown Atoll', x: 295, y: 396, radius: 19, lane: 'A', surveyed: false }
      ],
      reefs: [
        { x: 345, y: 235, r: 36, label: 'Jagged Reef' },
        { x: 515, y: 255, r: 32, label: 'Squall Rock' },
        { x: 190, y: 355, r: 26, label: 'Fang Shoal' },
        { x: 625, y: 345, r: 25, label: 'Siren Bank' },
        { x: 385, y: 140, r: 21, label: 'Iron Tooth' }
      ],
      storms: [
        { x: 410, y: 290, baseX: 410, baseY: 290, r: 44, phase: 0 },
        { x: 260, y: 210, baseX: 260, baseY: 210, r: 34, phase: 2.1 }
      ]
    }
  ];

  // Centralized Game State
  let gameMode = GAME_STATES.MENU;
  let levelIndex = 0;
  let state = null;
  let soundOn = true;
  let audioCtx = null;

  // Instrument state
  let bearingDeg = 45; // 0 = North, 90 = East, 180 = South, 270 = West
  let beadsFives = 0;  // 0..4
  let beadsOnes = 4;   // 0..4 (default = 4 leagues)

  // Animation / ping / FX particle state
  let pingEffect = null; // { targetX, targetY, startX, startY, timer }
  let animShip = null;   // { fromX, fromY, toX, toY, t, onDone }
  let draggingDial = false;
  let particles = [];    // Phase 17: wax/spark/splash burst particles
  let lastNeedleTickMark = Math.floor(bearingDeg / 15);
  let stormFlash = 0;    // Phase 17: subtle lightning glow pulse

  // DOM References
  const chartCanvas = document.getElementById('chartCanvas');
  const ctx = chartCanvas.getContext('2d');
  const dialCanvas = document.getElementById('dialCanvas');
  const dctx = dialCanvas.getContext('2d');
  const pressureCanvas = document.getElementById('pressureCanvas');
  const pctx = pressureCanvas.getContext('2d');
  const pressureBoxEl = document.getElementById('pressureBox');
  const pressureValEl = document.getElementById('pressureVal');
  const pressureZoneEl = document.getElementById('pressureZone');
  let warnedCritical = false;
  let warnedWarning = false;
  let warnedLowInk = false;
  let warnedLowProv = false;

  // --- Phase 2: Canvas Initialization & HiDPI Scaling ---
  function configureCanvasScale(canvas, context, logicalW, logicalH) {
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    return dpr;
  }

  function initCanvasSystem() {
    canvasDpr = configureCanvasScale(chartCanvas, ctx, CHART_WIDTH, CHART_HEIGHT);
    configureCanvasScale(dialCanvas, dctx, DIAL_SIZE, DIAL_SIZE);
    configureCanvasScale(pressureCanvas, pctx, PRESSURE_W, PRESSURE_H);
    drawDial();
    drawPressureGauge(performance.now());
  }

  const levelTitleEl = document.getElementById('levelTitle');
  const levelCountEl = document.getElementById('levelCount');
  const levelProgressFillEl = document.getElementById('levelProgressFill');
  const levelPctEl = document.getElementById('levelPct');
  const landmarkDotsEl = document.getElementById('landmarkDots');
  const inkValEl = document.getElementById('inkVal');
  const inkBarEl = document.getElementById('inkBar');
  const provValEl = document.getElementById('provVal');
  const provBarEl = document.getElementById('provBar');
  const hullValEl = document.getElementById('hullVal');
  const hullBarEl = document.getElementById('hullBar');
  const waxValEl = document.getElementById('waxVal');
  const timerCard = document.getElementById('timerCard');
  const timerValEl = document.getElementById('timerVal');
  const inkCard = document.getElementById('inkCard');
  const provCard = document.getElementById('provCard');
  const hullCard = document.getElementById('hullCard');
  const windArrowEl = document.getElementById('windArrow');
  const windTextEl = document.getElementById('windText');
  const logTextEl = document.getElementById('logText');
  const feedbackToastEl = document.getElementById('feedbackToast');
  let toastTimeout = null;

  const bearingReadoutEl = document.getElementById('bearingReadout');
  const bearingSlider = document.getElementById('bearingSlider');
  const steerHintEl = document.getElementById('steerHint');
  const distanceReadoutEl = document.getElementById('distanceReadout');
  const estInkEl = document.getElementById('estInk');
  const estProvEl = document.getElementById('estProv');
  const rodFivesEl = document.getElementById('rodFives');
  const rodOnesEl = document.getElementById('rodOnes');
  const countFivesEl = document.getElementById('countFives');
  const countOnesEl = document.getElementById('countOnes');
  const clearAbacusBtn = document.getElementById('clearAbacusBtn');
  const colHundredsEl = document.getElementById('colHundreds');
  const colTensEl = document.getElementById('colTens');
  const colUnitsEl = document.getElementById('colUnits');
  const valHundredsEl = document.getElementById('valHundreds');
  const valTensEl = document.getElementById('valTens');
  const valUnitsEl = document.getElementById('valUnits');
  const sumDistRowEl = document.getElementById('sumDistRow');
  const sumDistValEl = document.getElementById('sumDistVal');
  const sumDistStatusEl = document.getElementById('sumDistStatus');
  const sumDegRowEl = document.getElementById('sumDegRow');
  const sumDegValEl = document.getElementById('sumDegVal');
  const sumDegStatusEl = document.getElementById('sumDegStatus');
  const objectiveListEl = document.getElementById('objectiveList');
  const ledgerBadgeEl = document.getElementById('ledgerBadge');
  const dualTargetNoteEl = document.getElementById('dualTargetNote');
  const abacusFrameEl = document.querySelector('.abacus-frame');
  let lastCountdownTickSec = -1;

  let lastMatchedFlags = { fives: false, ones: false, h: false, t: false, u: false, all: false };

  const plotBtn = document.getElementById('plotBtn');
  const pingBtn = document.getElementById('pingBtn');
  const refillBtn = document.getElementById('refillBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const soundToggle = document.getElementById('soundToggle');
  const designToggle = document.getElementById('designToggle');
  const restartBtn = document.getElementById('restartBtn');

  const menuOverlay = document.getElementById('menuOverlay');
  const startChart1Btn = document.getElementById('startChart1Btn');
  const startChart2Btn = document.getElementById('startChart2Btn');

  const pauseOverlay = document.getElementById('pauseOverlay');
  const resumeBtn = document.getElementById('resumeBtn');
  const pauseRestartBtn = document.getElementById('pauseRestartBtn');
  const pauseMenuBtn = document.getElementById('pauseMenuBtn');

  const modalOverlay = document.getElementById('modalOverlay');
  const modalSeal = document.getElementById('modalSeal');
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const modalStats = document.getElementById('modalStats');
  const modalPrimaryBtn = document.getElementById('modalPrimaryBtn');
  const modalSecondaryBtn = document.getElementById('modalSecondaryBtn');
  const modalMenuBtn = document.getElementById('modalMenuBtn');
  const chart1MetaEl = document.getElementById('chart1Meta');
  const chart2MetaEl = document.getElementById('chart2Meta');

  // Phase 18: Persistent Progression & Best Scores
  const PROGRESS_KEY = 'azimuth_atlas_progress_v1';
  let progressData = { cleared: {}, bestScore: {} };
  try {
    const saved = localStorage.getItem(PROGRESS_KEY);
    if (saved) progressData = JSON.parse(saved);
  } catch (_) {}

  function saveProgress(levelId, score) {
    progressData.cleared[levelId] = true;
    const prev = progressData.bestScore[levelId] || 0;
    if (score > prev) progressData.bestScore[levelId] = score;
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progressData));
    } catch (_) {}
    refreshMenuProgressUI();
  }

  function refreshMenuProgressUI() {
    if (chart1MetaEl) {
      const b1 = progressData.bestScore[1];
      chart1MetaEl.innerHTML = progressData.cleared[1]
        ? `Chart I: <strong>★ Cleared · Best ${b1}</strong>`
        : 'Chart I: <strong>3 Landmarks · 03:30</strong>';
    }
    if (chart2MetaEl) {
      const b2 = progressData.bestScore[2];
      chart2MetaEl.innerHTML = progressData.cleared[2]
        ? `Chart II: <strong>♛ Cleared · Best ${b2}</strong>`
        : 'Chart II: <strong>5 Landmarks · 02:45</strong>';
    }
  }

  const designOverlay = document.getElementById('designOverlay');
  const closeDesignBtn = document.getElementById('closeDesignBtn');

  // --- Sound Effects (Web Audio API) ---
  function playTone(freq, duration = 0.08, type = 'sine', vol = 0.08) {
    if (!soundOn) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {
      // Ignore audio errors when blocked
    }
  }

  function playSfx(kind) {
    if (kind === 'tick') playTone(620, 0.035, 'triangle', 0.045);
    if (kind === 'bead') {
      // Tactile wooden/brass double-clack
      playTone(410, 0.04, 'triangle', 0.065);
      setTimeout(() => playTone(260, 0.045, 'sine', 0.05), 22);
    }
    if (kind === 'plot') {
      playTone(220, 0.14, 'sawtooth', 0.05);
      setTimeout(() => playTone(310, 0.16, 'triangle', 0.05), 80);
    }
    if (kind === 'stamp') {
      playTone(523.25, 0.14, 'triangle', 0.09);
      setTimeout(() => playTone(659.25, 0.18, 'triangle', 0.09), 90);
      setTimeout(() => playTone(783.99, 0.28, 'sine', 0.08), 180);
    }
    if (kind === 'reef') {
      playTone(110, 0.25, 'sawtooth', 0.11);
      setTimeout(() => playTone(82, 0.28, 'square', 0.07), 80);
    }
    if (kind === 'ping') {
      playTone(880, 0.35, 'sine', 0.08);
      setTimeout(() => playTone(1174, 0.28, 'sine', 0.05), 110);
    }
    if (kind === 'match') {
      playTone(660, 0.12, 'triangle', 0.06);
      setTimeout(() => playTone(880, 0.16, 'sine', 0.06), 70);
    }
    if (kind === 'win') {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.26, 'triangle', 0.08), i * 110));
    }
    if (kind === 'lose') {
      [260, 220, 175, 130].forEach((f, i) => setTimeout(() => playTone(f, 0.25, 'sawtooth', 0.06), i * 120));
    }
  }

  // --- Phase 5: Interactive Abacus Rig (Horizontal Tracks + Vertical Columns) ---
  function positionHorizontalBeads(rodEl, activeCount) {
    const beads = Array.from(rodEl.querySelectorAll('.bead'));
    const trackW = rodEl.clientWidth || 196;
    const beadW = 24;
    const gap = 2;
    const pad = 4;

    beads.forEach((bead, idx) => {
      const isActive = idx < activeCount;
      bead.classList.toggle('active', isActive);
      // Active beads slide cleanly to the LEFT active zone; resting beads pack on the RIGHT
      if (isActive) {
        bead.style.left = `${pad + idx * (beadW + gap)}px`;
      } else {
        const restOrder = beads.length - 1 - idx;
        bead.style.left = `${Math.max(pad, trackW - pad - beadW - restOrder * (beadW + gap))}px`;
      }
    });
  }

  function positionVerticalBeads(colEl, activeCount, maxBeads) {
    const beads = Array.from(colEl.querySelectorAll('.v-bead'));
    const trackH = colEl.clientHeight || 92;
    const beadH = 10;
    const step = Math.floor((trackH - 14) / Math.max(1, maxBeads));
    const pad = 4;

    beads.forEach((bead, idx) => {
      const isActive = idx < activeCount;
      bead.classList.toggle('active', isActive);
      // Active beads rise to the TOP counting beam; inactive rest at the BOTTOM
      if (isActive) {
        bead.style.top = `${pad + idx * Math.min(step, 11)}px`;
      } else {
        const restOrder = beads.length - 1 - idx;
        bead.style.top = `${Math.max(pad, trackH - pad - beadH - restOrder * Math.min(step, 11))}px`;
      }
    });
  }

  // --- Phase 6: Bead Dragging, Collision Clamping & Snapping Feedback ---
  function triggerSnapFlash(el) {
    if (!el) return;
    el.classList.remove('snap-flash');
    void el.offsetWidth; // restart CSS keyframe
    el.classList.add('snap-flash');
  }

  function attachHorizontalBeadMechanics(bead, rodEl, idx, total, unit) {
    const beadW = 24;
    const gap = 2;
    const pad = 4;
    let dragging = false;
    let startX = 0;
    let startLeft = 0;
    let moved = false;

    bead.addEventListener('pointerdown', e => {
      if (gameMode !== GAME_STATES.PLAYING || animShip) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startLeft = parseFloat(bead.style.left) || pad;
      bead.classList.add('dragging');
      rodEl.classList.add('track-active');
      bead.setPointerCapture(e.pointerId);
    });

    bead.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;

      // Track boundaries & neighbor bead collision bounds
      const trackW = rodEl.clientWidth || 196;
      const minX = pad + idx * (beadW + gap);
      const maxX = Math.max(minX, trackW - pad - beadW - (total - 1 - idx) * (beadW + gap));
      const clamped = Math.max(minX, Math.min(maxX, startLeft + dx));
      bead.style.left = `${clamped}px`;

      // Push colliding neighbor beads smoothly during drag
      const allBeads = Array.from(rodEl.querySelectorAll('.bead'));
      for (let j = idx - 1; j >= 0; j--) {
        const rightLimit = parseFloat(allBeads[j + 1].style.left) - (beadW + gap);
        const cur = parseFloat(allBeads[j].style.left) || pad;
        if (cur > rightLimit) allBeads[j].style.left = `${rightLimit}px`;
      }
      for (let j = idx + 1; j < total; j++) {
        const leftLimit = parseFloat(allBeads[j - 1].style.left) + (beadW + gap);
        const cur = parseFloat(allBeads[j].style.left) || pad;
        if (cur < leftLimit) allBeads[j].style.left = `${leftLimit}px`;
      }
    });

    const endDrag = e => {
      if (!dragging) return;
      dragging = false;
      bead.classList.remove('dragging');
      rodEl.classList.remove('track-active');

      const beadNumber = idx + 1;
      const currentCount = unit === 5 ? beadsFives : beadsOnes;
      let nextCount = currentCount;

      if (!moved) {
        // Short click toggles this bead cleanly
        nextCount = currentCount === beadNumber ? beadNumber - 1 : beadNumber;
      } else {
        // Snap based on bead position relative to track midpoint
        const trackW = rodEl.clientWidth || 196;
        const beadCenter = (parseFloat(bead.style.left) || 0) + beadW / 2;
        nextCount = beadCenter < trackW / 2 ? Math.max(currentCount, beadNumber) : Math.min(currentCount, beadNumber - 1);
      }

      if (unit === 5) beadsFives = Math.max(0, Math.min(total, nextCount));
      else beadsOnes = Math.max(0, Math.min(total, nextCount));

      playSfx('bead');
      syncAbacusUI();
      triggerSnapFlash(bead);
      triggerSnapFlash(unit === 5 ? countFivesEl : countOnesEl);
      if (e && bead.hasPointerCapture?.(e.pointerId)) bead.releasePointerCapture(e.pointerId);
    };

    bead.addEventListener('pointerup', endDrag);
    bead.addEventListener('pointercancel', endDrag);
  }

  function attachVerticalBeadMechanics(vb, colEl, idx, total, stepVal) {
    const beadH = 10;
    const pad = 4;
    let dragging = false;
    let startY = 0;
    let startTop = 0;
    let moved = false;

    vb.addEventListener('pointerdown', e => {
      if (gameMode !== GAME_STATES.PLAYING || animShip) return;
      dragging = true;
      moved = false;
      startY = e.clientY;
      startTop = parseFloat(vb.style.top) || pad;
      vb.classList.add('dragging');
      colEl.classList.add('track-active');
      vb.setPointerCapture(e.pointerId);
    });

    vb.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 3) moved = true;

      const trackH = colEl.clientHeight || 92;
      const step = Math.min(11, Math.floor((trackH - 14) / Math.max(1, total)));
      const minY = pad + idx * step;
      const maxY = Math.max(minY, trackH - pad - beadH - (total - 1 - idx) * step);
      vb.style.top = `${Math.max(minY, Math.min(maxY, startTop + dy))}px`;
    });

    const endDrag = e => {
      if (!dragging) return;
      dragging = false;
      vb.classList.remove('dragging');
      colEl.classList.remove('track-active');

      const beadNumber = idx + 1;
      const h = Math.floor(bearingDeg / 100);
      const t = Math.floor((bearingDeg % 100) / 10);
      const u = bearingDeg % 10;
      const curPlace = stepVal === 100 ? h : stepVal === 10 ? t : u;
      let nextPlace = curPlace;

      if (!moved) {
        nextPlace = curPlace === beadNumber ? beadNumber - 1 : beadNumber;
      } else {
        const trackH = colEl.clientHeight || 92;
        const centerY = (parseFloat(vb.style.top) || 0) + beadH / 2;
        nextPlace = centerY < trackH / 2 ? Math.max(curPlace, beadNumber) : Math.min(curPlace, beadNumber - 1);
      }

      const nh = stepVal === 100 ? nextPlace : h;
      const nt = stepVal === 10 ? nextPlace : t;
      const nu = stepVal === 1 ? nextPlace : u;
      setBearing(Math.min(359, nh * 100 + nt * 10 + nu));
      playSfx('bead');
      triggerSnapFlash(vb);
      triggerSnapFlash(stepVal === 100 ? valHundredsEl : stepVal === 10 ? valTensEl : valUnitsEl);
      if (e && vb.hasPointerCapture?.(e.pointerId)) vb.releasePointerCapture(e.pointerId);
    };

    vb.addEventListener('pointerup', endDrag);
    vb.addEventListener('pointercancel', endDrag);
  }

  function buildAbacusRods() {
    // Horizontal distance rods (5s and 1s)
    [
      { el: rodFivesEl, unit: 5 },
      { el: rodOnesEl, unit: 1 }
    ].forEach(({ el, unit }) => {
      el.querySelectorAll('.bead').forEach(n => n.remove());
      for (let i = 0; i < 4; i++) {
        const bead = document.createElement('button');
        bead.type = 'button';
        bead.className = 'bead';
        bead.title = `Drag or click to set ${(i + 1) * unit} leagues`;
        el.appendChild(bead);
        attachHorizontalBeadMechanics(bead, el, i, 4, unit);
      }
    });

    // Vertical azimuth-degree counting columns (100s max 3, 10s max 9, 1s max 9)
    [
      { el: colHundredsEl, count: 3, stepVal: 100 },
      { el: colTensEl, count: 9, stepVal: 10 },
      { el: colUnitsEl, count: 9, stepVal: 1 }
    ].forEach(({ el, count, stepVal }) => {
      el.innerHTML = '';
      for (let i = 0; i < count; i++) {
        const vb = document.createElement('button');
        vb.type = 'button';
        vb.className = 'v-bead';
        vb.title = `Drag or click to set ${stepVal}° place to ${i + 1}`;
        el.appendChild(vb);
        attachVerticalBeadMechanics(vb, el, i, count, stepVal);
      }
    });

    clearAbacusBtn.addEventListener('click', () => {
      if (gameMode !== GAME_STATES.PLAYING || animShip) return;
      beadsFives = 0;
      beadsOnes = 0;
      playSfx('tick');
      syncAbacusUI();
      triggerSnapFlash(countFivesEl);
      triggerSnapFlash(countOnesEl);
    });
  }

  // --- Phase 7: Column Sum Calculation & Target Comparison System ---
  function calculateColumnSums() {
    const distFives = beadsFives * 5;
    const distOnes = beadsOnes * 1;
    const distTotal = distFives + distOnes;

    const hDigit = Math.floor(bearingDeg / 100);
    const tDigit = Math.floor((bearingDeg % 100) / 10);
    const uDigit = bearingDeg % 10;

    return {
      distFives,
      distOnes,
      distTotal,
      hDigit,
      tDigit,
      uDigit,
      degHundreds: hDigit * 100,
      degTens: tDigit * 10,
      degUnits: uDigit,
      bearingTotal: bearingDeg
    };
  }

  function getNearestTargetValues() {
    if (!state || !state.landmarks) return null;
    const remaining = state.landmarks.filter(l => !l.surveyed);
    if (remaining.length === 0) return null;
    remaining.sort(
      (a, b) =>
        Math.hypot(a.x - state.ship.x, a.y - state.ship.y) -
        Math.hypot(b.x - state.ship.x, b.y - state.ship.y)
    );
    const target = remaining[0];
    const distPx = Math.hypot(target.x - state.ship.x, target.y - state.ship.y);
    const targetLeagues = Math.max(1, Math.min(24, Math.round(distPx / LEAGUE_PX)));
    const rawDeg = (Math.atan2(target.y - state.ship.y, target.x - state.ship.x) * 180) / Math.PI + 90;
    const targetDeg = ((Math.round(rawDeg) % 360) + 360) % 360;
    return { name: target.name, targetLeagues, targetDeg };
  }

  function updateColumnSumsUI() {
    const sums = calculateColumnSums();
    sumDistValEl.textContent = `${sums.distFives} + ${sums.distOnes} = ${sums.distTotal} lg`;
    sumDegValEl.textContent = `${sums.degHundreds}+${sums.degTens}+${sums.degUnits} = ${String(sums.bearingTotal).padStart(3, '0')}°`;

    const target = getNearestTargetValues();
    if (!target) {
      sumDistStatusEl.textContent = 'Charted';
      sumDegStatusEl.textContent = 'Charted';
      sumDistRowEl.classList.remove('matched');
      sumDegRowEl.classList.remove('matched');
      plotBtn.classList.remove('locked-on');
      plotBtn.textContent = '✒ Plot & Sail Course';
      return;
    }

    const th = Math.floor(target.targetDeg / 100);
    const tt = Math.floor((target.targetDeg % 100) / 10);
    const tu = target.targetDeg % 10;
    const tf = Math.floor(target.targetLeagues / 5);
    const to = target.targetLeagues % 5;

    const fivesDone = beadsFives === tf;
    const onesDone = beadsOnes === to;
    const hDone = sums.hDigit === th;
    const tDone = sums.tDigit === tt;
    const uDone = sums.uDigit === tu;

    // Highlight individual completed rods/columns
    rodFivesEl.parentElement.classList.toggle('col-matched', fivesDone);
    rodOnesEl.parentElement.classList.toggle('col-matched', onesDone);
    colHundredsEl.parentElement.classList.toggle('col-matched', hDone);
    colTensEl.parentElement.classList.toggle('col-matched', tDone);
    colUnitsEl.parentElement.classList.toggle('col-matched', uDone);

    // Overall sum comparison (within tolerance so players can sail smoothly)
    const distDiff = sums.distTotal - target.targetLeagues;
    const degDeltaRaw = Math.abs(sums.bearingTotal - target.targetDeg);
    const degDiff = Math.min(degDeltaRaw, 360 - degDeltaRaw);

    const distMatched = Math.abs(distDiff) <= 1;
    const degMatched = degDiff <= 6;

    sumDistRowEl.classList.toggle('matched', distMatched);
    sumDegRowEl.classList.toggle('matched', degMatched);

    // Keep exact target hint subtle on Chart II (wind/fog mode), clearer on Chart I
    const showHint = !state.fogEnabled;
    sumDistStatusEl.textContent = distMatched
      ? '✓ MATCH'
      : showHint
        ? `Target ${target.targetLeagues} lg`
        : distDiff < 0 ? 'Too short' : 'Too far';

    sumDegStatusEl.textContent = degMatched
      ? '✓ MATCH'
      : showHint
        ? `Target ${String(target.targetDeg).padStart(3, '0')}°`
        : `Off ${degDiff}°`;

    const allLocked = distMatched && degMatched;
    plotBtn.classList.toggle('locked-on', allLocked && gameMode === GAME_STATES.PLAYING);
    plotBtn.textContent = allLocked ? '✓ Locked On — Plot Course!' : '✒ Plot & Sail Course';

    // Phase 12: Highlight next active column to adjust during guided Level 1
    const showGuide = !!state.guided && gameMode === GAME_STATES.PLAYING && !animShip;
    colHundredsEl.parentElement.classList.toggle('tutorial-focus', showGuide && !hDone);
    colTensEl.parentElement.classList.toggle('tutorial-focus', showGuide && hDone && !tDone);
    colUnitsEl.parentElement.classList.toggle('tutorial-focus', showGuide && hDone && tDone && !uDone);
    rodFivesEl.parentElement.classList.toggle('tutorial-focus', showGuide && degMatched && !fivesDone);
    rodOnesEl.parentElement.classList.toggle('tutorial-focus', showGuide && degMatched && fivesDone && !onesDone);

    if (allLocked && !lastMatchedFlags.all && gameMode === GAME_STATES.PLAYING) {
      playSfx('match');
      showToast('✓ Columns Balanced — Ready to Plot!', 'success');
      if (state.guided && state.legs === 0) {
        setLog('Guide (Step 3/3): Target balanced! Click "Locked On — Plot Course!" or press Enter to sail.');
      }
    } else if (state.guided && state.legs === 0 && degMatched && !distMatched && !lastMatchedFlags.degStep && gameMode === GAME_STATES.PLAYING) {
      setLog('Guide (Step 2/3): Bearing aligned! Slide 5s & 1s beads to balance distance with the target.');
      lastMatchedFlags.degStep = true;
    }
    lastMatchedFlags = {
      fives: fivesDone,
      ones: onesDone,
      h: hDone,
      t: tDone,
      u: uDone,
      all: allLocked,
      degStep: lastMatchedFlags.degStep || degMatched
    };
  }

  function syncVerticalAbacusColumns() {
    const h = Math.floor(bearingDeg / 100);
    const t = Math.floor((bearingDeg % 100) / 10);
    const u = bearingDeg % 10;
    valHundredsEl.textContent = h;
    valTensEl.textContent = t;
    valUnitsEl.textContent = u;
    positionVerticalBeads(colHundredsEl, h, 3);
    positionVerticalBeads(colTensEl, t, 9);
    positionVerticalBeads(colUnitsEl, u, 9);
    updateColumnSumsUI();
    if (steerHintEl) steerHintEl.textContent = getSteerFeedback(getNearestTargetValues());
    drawDial();
  }

  function getDistanceLeagues() {
    return beadsFives * 5 + beadsOnes;
  }

  // --- Phase 8: Resource Adjustment Rules (Headwind/Tailwind) ---
  function getCourseCost(leagues) {
    if (leagues <= 0) return { ink: 0, prov: 0, windNote: '' };
    const ink = Math.max(4, Math.round(leagues * 2.5 + 2));
    let prov = Math.max(3, Math.round(leagues * 2.0 + 2));
    let windNote = '';

    if (state && state.wind && state.wind.strengthPx > 0) {
      const diff = Math.abs((((bearingDeg - state.wind.angleDeg) % 360) + 540) % 360 - 180);
      if (diff <= 45) {
        prov = Math.max(2, Math.round(prov * 0.85));
        windNote = ' (Tailwind −15%)';
      } else if (diff >= 135) {
        prov = Math.round(prov * 1.2);
        windNote = ' (Headwind +20%)';
      }
    }
    return { ink, prov, windNote };
  }

  function getSteerFeedback(target) {
    if (!target) return '◎ All landmarks charted';
    const delta = ((((target.targetDeg - bearingDeg) % 360) + 540) % 360) - 180;
    if (Math.abs(delta) <= 4) return `◎ On heading for ${target.name}`;
    if (delta > 0) return `↻ Steer +${delta}° Starboard`;
    return `↺ Steer ${delta}° Port`;
  }

  function syncAbacusUI() {
    positionHorizontalBeads(rodFivesEl, beadsFives);
    positionHorizontalBeads(rodOnesEl, beadsOnes);
    countFivesEl.textContent = beadsFives;
    countOnesEl.textContent = beadsOnes;

    const leagues = getDistanceLeagues();
    distanceReadoutEl.textContent = `${leagues} League${leagues === 1 ? '' : 's'}`;
    const cost = getCourseCost(leagues);
    estInkEl.textContent = `${cost.ink} Ink`;
    estProvEl.textContent = `${cost.prov} Prov${cost.windNote}`;
    plotBtn.disabled = gameMode !== GAME_STATES.PLAYING || !!animShip || leagues === 0;
    updateColumnSumsUI();
    drawDial();
  }

  // --- Bearing helpers ---
  function compassLabel(deg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
    return dirs[idx];
  }

  function bearingToRad(deg) {
    // 0° North = -PI/2 on canvas
    return ((deg - 90) * Math.PI) / 180;
  }

  // --- Phase 17: Particle Burst Effects ---
  function spawnParticles(x, y, color, count = 18, speed = 110) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.75) * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.65 + Math.random() * 0.45,
        maxLife: 1.0,
        size: 2.2 + Math.random() * 3,
        color
      });
    }
  }

  function setBearing(deg) {
    const next = ((Math.round(deg) % 360) + 360) % 360;
    const mark = Math.floor(next / 15);
    if (gameMode === GAME_STATES.PLAYING && mark !== lastNeedleTickMark) {
      lastNeedleTickMark = mark;
      playSfx('tick');
    }
    bearingDeg = next;
    bearingSlider.value = bearingDeg;
    const padded = String(bearingDeg).padStart(3, '0');
    bearingReadoutEl.textContent = `${padded}° ${compassLabel(bearingDeg)}`;

    // Sync cost preview (wind adjustment depends on heading) & directional hint
    const cost = getCourseCost(getDistanceLeagues());
    estInkEl.textContent = `${cost.ink} Ink`;
    estProvEl.textContent = `${cost.prov} Prov${cost.windNote}`;

    if (steerHintEl) {
      steerHintEl.textContent = getSteerFeedback(getNearestTargetValues());
    }

    syncVerticalAbacusColumns();
    drawDial();
  }

  // --- Phase 3: Centralized State Transitions & Timer Helpers ---
  function formatTime(sec) {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function setGameMode(nextMode) {
    gameMode = nextMode;
    if (state) {
      state.finished = nextMode === GAME_STATES.VICTORY || nextMode === GAME_STATES.DEFEAT;
    }

    menuOverlay.classList.toggle('hidden', nextMode !== GAME_STATES.MENU);
    pauseOverlay.classList.toggle('hidden', nextMode !== GAME_STATES.PAUSED);

    const isEnd = nextMode === GAME_STATES.VICTORY || nextMode === GAME_STATES.DEFEAT;
    if (!isEnd) modalOverlay.classList.add('hidden');

    pauseBtn.textContent = nextMode === GAME_STATES.PAUSED ? '▶ Resume' : '⏸ Pause';
    pauseBtn.classList.toggle('active', nextMode === GAME_STATES.PAUSED);
    pauseBtn.disabled = nextMode !== GAME_STATES.PLAYING && nextMode !== GAME_STATES.PAUSED;

    if (state) updateHUD();
  }

  function togglePause() {
    if (gameMode === GAME_STATES.PLAYING) {
      setGameMode(GAME_STATES.PAUSED);
      setLog('Expedition paused. Timer and sailing animations are held.');
    } else if (gameMode === GAME_STATES.PAUSED) {
      setGameMode(GAME_STATES.PLAYING);
      setLog('Expedition resumed. Steady as she goes!');
    }
  }

  // --- Level Loading ---
  function loadLevel(idx, nextMode = GAME_STATES.PLAYING) {
    levelIndex = idx;
    const def = LEVELS[idx];
    state = {
      id: def.id,
      title: def.title,
      ink: def.ink,
      maxInk: def.maxInk,
      provisions: def.provisions,
      maxProvisions: def.maxProvisions,
      hull: def.hull,
      wax: def.wax,
      timeLimitSec: def.timeLimitSec,
      timerRemaining: def.timeLimitSec,
      elapsedTime: 0,
      ledgerLocked: false,
      guided: !!def.guided,
      splitLane: !!def.splitLane,
      hasStorms: !!def.hasStorms,
      stormShiftTimer: 0,
      laneCycleTimer: 0,
      blockedLane: null, // { x1, y1, x2, y2, remainingSec, label }
      laneInk: { A: 0, B: 0 }, // Phase 15: independent lane ink allocation
      laneLegs: { A: 0, B: 0 },
      storms: (def.storms || []).map(s => ({ ...s })),
      pressure: def.guided ? 10 : 18, // slightly higher opening pressure on Level 2
      pressureRate: def.pressureRate || 1.5,
      ship: { x: def.start.x, y: def.start.y },
      wind: { ...def.wind },
      fogEnabled: def.fogEnabled,
      landmarks: def.landmarks.map(l => ({ ...l })),
      reefs: def.reefs.map(r => ({ ...r })),
      lines: [], // { x1, y1, x2, y2, hitReef }
      legs: 0,
      finished: false
    };
    animShip = null;
    pingEffect = null;
    particles = [];
    stormFlash = 0;
    warnedCritical = false;
    warnedWarning = false;
    warnedLowInk = false;
    warnedLowProv = false;
    lastCountdownTickSec = -1;
    lastMatchedFlags = { fives: false, ones: false, h: false, t: false, u: false, all: false, degStep: false };
    syncAbacusUI();
    setGameMode(nextMode);
    setLog(
      idx === 0
        ? 'Guide (Step 1/3): Rotate the Azimuth Needle toward Coral Lighthouse (green rim marker).'
        : 'Chart II (Declination Storm): Dual targets active! Watch the shifting storm cell & split-lane abacus.'
    );
  }

  function setLog(msg) {
    logTextEl.textContent = msg;
  }

  function showToast(msg, kind = 'success') {
    if (!feedbackToastEl) return;
    feedbackToastEl.textContent = msg;
    feedbackToastEl.className = `feedback-toast ${kind}`;
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      feedbackToastEl.classList.add('hidden');
    }, 2200);
  }

  function updateHUD() {
    levelTitleEl.textContent = state.title;
    const doneCount = state.landmarks.filter(l => l.surveyed).length;
    const totalCount = state.landmarks.length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
    if (levelCountEl) levelCountEl.textContent = `LVL ${levelIndex + 1}/${LEVELS.length}`;
    if (levelProgressFillEl) levelProgressFillEl.style.width = `${pct}%`;
    if (levelPctEl) levelPctEl.textContent = `${pct}%`;

    // Progress dots
    landmarkDotsEl.innerHTML = '';
    state.landmarks.forEach(lm => {
      const dot = document.createElement('span');
      dot.className = 'progress-dot' + (lm.surveyed ? ' done' : '');
      dot.title = lm.name;
      landmarkDotsEl.appendChild(dot);
    });

    // Resources
    inkValEl.textContent = state.ink;
    inkBarEl.style.width = `${Math.max(0, (state.ink / state.maxInk) * 100)}%`;
    inkCard.classList.toggle('low', state.ink <= 20);

    provValEl.textContent = state.provisions;
    provBarEl.style.width = `${Math.max(0, (state.provisions / state.maxProvisions) * 100)}%`;
    provCard.classList.toggle('low', state.provisions <= 20);

    hullValEl.textContent = `${state.hull}%`;
    hullBarEl.style.width = `${Math.max(0, state.hull)}%`;
    hullCard.classList.toggle('low', state.hull <= 30);

    waxValEl.textContent = state.wax;

    // Timer
    timerValEl.textContent = formatTime(state.timerRemaining);
    timerCard.classList.toggle('low', state.timerRemaining <= 30);
    timerCard.classList.toggle('urgent', state.timerRemaining <= 10 && gameMode === GAME_STATES.PLAYING);

    // Phase 10: Ledger Lock Badge Sync
    if (ledgerBadgeEl) {
      const done = state.landmarks.filter(l => l.surveyed).length;
      const total = state.landmarks.length;
      if (state.ledgerLocked) {
        ledgerBadgeEl.className = 'ledger-badge locked';
        ledgerBadgeEl.textContent = '🔒 SEALED';
      } else if (done >= total - 1 && done < total) {
        ledgerBadgeEl.className = 'ledger-badge ready';
        ledgerBadgeEl.textContent = `FINAL (${done}/${total})`;
      } else {
        ledgerBadgeEl.className = 'ledger-badge unlocked';
        ledgerBadgeEl.textContent = `OPEN (${done}/${total})`;
      }
    }

    // Wind
    windTextEl.textContent = state.wind.label;
    windArrowEl.style.transform = `rotate(${state.wind.angleDeg - 90}deg)`;

    // Buttons (active only in PLAYING state)
    const isPlaying = gameMode === GAME_STATES.PLAYING;
    const hasWax = isPlaying && state.wax >= 1 && !animShip;
    pingBtn.disabled = !hasWax;
    refillBtn.disabled = !hasWax;
    plotBtn.disabled = !isPlaying || !!animShip || getDistanceLeagues() === 0;

    // Phase 13 & 15: Split-Lane Abacus Mode & Independent Dual-Target Tracking
    if (abacusFrameEl) {
      abacusFrameEl.classList.toggle('split-lane', !!state.splitLane);
    }
    if (dualTargetNoteEl) {
      if (state.splitLane) {
        const lanes = getDualLaneStatus();
        dualTargetNoteEl.classList.remove('hidden');
        const totalAlloc = state.laneInk.A + state.laneInk.B;
        const shareA = totalAlloc > 0 ? Math.round((state.laneInk.A / totalAlloc) * 100) : 50;
        const shareB = totalAlloc > 0 ? 100 - shareA : 50;
        dualTargetNoteEl.innerHTML = `
          <div class="dual-lane-row ${lanes.laneADone ? 'lane-done' : ''}">
            <span>Lane A (Port): ${lanes.laneADoneCount}/${lanes.laneATotal}</span>
            <span>${lanes.laneADone ? '✓ SEALED' : `${state.laneInk.A} Ink`}</span>
          </div>
          <div class="dual-lane-row ${lanes.laneBDone ? 'lane-done' : ''}">
            <span>Lane B (Stbd): ${lanes.laneBDoneCount}/${lanes.laneBTotal}</span>
            <span>${lanes.laneBDone ? '✓ SEALED' : `${state.laneInk.B} Ink`}</span>
          </div>
          <div class="dual-lane-balance">Allocation Split: ${shareA}% Port / ${shareB}% Stbd</div>
        `;
      } else {
        dualTargetNoteEl.classList.add('hidden');
      }
    }

    // Objective checklist
    objectiveListEl.innerHTML = '';
    state.landmarks.forEach(lm => {
      const li = document.createElement('li');
      li.className = lm.surveyed ? 'done' : '';
      li.textContent = `${lm.surveyed ? '●' : '○'} ${lm.name}`;
      objectiveListEl.appendChild(li);
    });

    updateColumnSumsUI();
    if (steerHintEl) steerHintEl.textContent = getSteerFeedback(getNearestTargetValues());
    drawDial();
  }

  // --- Geometry helpers ---
  function computeTargetPoint(startX, startY, deg, leagues, applyWind) {
    const rad = bearingToRad(deg);
    const distPx = leagues * LEAGUE_PX;
    let dx = Math.cos(rad) * distPx;
    let dy = Math.sin(rad) * distPx;
    if (applyWind && state.wind.strengthPx > 0) {
      const wRad = bearingToRad(state.wind.angleDeg);
      dx += Math.cos(wRad) * state.wind.strengthPx;
      dy += Math.sin(wRad) * state.wind.strengthPx;
    }
    const nx = Math.max(24, Math.min(CHART_WIDTH - 24, startX + dx));
    const ny = Math.max(24, Math.min(CHART_HEIGHT - 24, startY + dy));
    return { x: nx, y: ny };
  }

  function distPointToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  // --- Actions ---
  function plotCourse() {
    if (gameMode !== GAME_STATES.PLAYING || animShip) return;
    const leagues = getDistanceLeagues();
    if (leagues <= 0) {
      setLog('Slide at least one bead on the Distance Abacus before plotting.');
      return;
    }
    const cost = getCourseCost(leagues);
    if (state.ink < cost.ink) {
      setLog(`Not enough Ink (need ${cost.ink}). Spend a Wax Seal to Resupply!`);
      showToast(`✕ Need ${cost.ink} Ink — Resupply!`, 'error');
      playSfx('reef');
      return;
    }
    if (state.provisions < cost.prov) {
      setLog(`Not enough Provisions (need ${cost.prov}). Spend a Wax Seal to Resupply!`);
      showToast(`✕ Need ${cost.prov} Prov — Resupply!`, 'error');
      playSfx('reef');
      return;
    }

    const from = { x: state.ship.x, y: state.ship.y };
    const to = computeTargetPoint(from.x, from.y, bearingDeg, leagues, true);

    state.ink -= cost.ink;
    state.provisions -= cost.prov;
    state.legs += 1;

    // Phase 15: Track independent lane resource allocation (Lane A = West/Port, Lane B = East/Stbd)
    const activeLane = to.x < CHART_WIDTH * 0.52 ? 'A' : 'B';
    state.laneInk[activeLane] += cost.ink;
    state.laneLegs[activeLane] += 1;

    // Check reef intersection along leg
    const hitReefs = state.reefs.filter(r =>
      distPointToSegment(r.x, r.y, from.x, from.y, to.x, to.y) < r.r + 4
    );

    // Check shifting declination storm & temporary blocked lane intersections
    const hitStorm = (state.storms || []).some(
      s => distPointToSegment(s.x, s.y, from.x, from.y, to.x, to.y) < s.r
    );
    const hitBlockedLane =
      state.blockedLane &&
      distPointToSegment(
        (state.blockedLane.x1 + state.blockedLane.x2) / 2,
        (state.blockedLane.y1 + state.blockedLane.y2) / 2,
        from.x,
        from.y,
        to.x,
        to.y
      ) < 42;

    playSfx('plot');
    updateHUD();

    animShip = {
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
      t: 0,
      hitReefs,
      hitStorm,
      hitBlockedLane
    };
  }

  function finishLeg(anim) {
    state.ship.x = anim.toX;
    state.ship.y = anim.toY;
    state.lines.push({
      x1: anim.fromX,
      y1: anim.fromY,
      x2: anim.toX,
      y2: anim.toY,
      hitReef: anim.hitReefs.length > 0
    });

    const notes = [];

    if (anim.hitStorm) {
      state.hull = Math.max(0, state.hull - 14);
      state.pressure = Math.min(100, state.pressure + 12);
      notes.push('Crossed Declination Storm (−14% Hull, +12% Pressure).');
      showToast('✕ Storm Squall! −14% Hull', 'error');
      playSfx('reef');
    }

    if (anim.hitBlockedLane) {
      state.hull = Math.max(0, state.hull - 12);
      state.provisions = Math.max(0, state.provisions - 6);
      state.pressure = Math.min(100, state.pressure + 16);
      notes.push('Forced a Blocked Lane (−12% Hull, −6 Prov, +16% Pressure).');
      showToast('✕ Blocked Lane! +16% Pressure', 'error');
      playSfx('reef');
    }

    if (anim.hitReefs.length > 0) {
      const dmg = anim.hitReefs.length * 22;
      const lostProv = anim.hitReefs.length * 6;
      state.hull = Math.max(0, state.hull - dmg);
      state.provisions = Math.max(0, state.provisions - lostProv);
      state.pressure = Math.min(100, state.pressure + anim.hitReefs.length * 18);
      notes.push(`Grazed ${anim.hitReefs.map(r => r.label).join(' & ')} (−${dmg}% Hull, +${anim.hitReefs.length * 18}% Pressure).`);
      spawnParticles(state.ship.x, state.ship.y, '#ef474a', 18, 125);
      showToast(`✕ Reef Hit! −${dmg}% Hull`, 'error');
      playSfx('reef');
    }

    // Check landmarks surveyed
    let newlyFound = 0;
    state.landmarks.forEach(lm => {
      if (!lm.surveyed && Math.hypot(lm.x - state.ship.x, lm.y - state.ship.y) <= lm.radius + SURVEY_RADIUS) {
        lm.surveyed = true;
        state.wax += 1;
        state.pressure = Math.max(0, state.pressure - 28);
        newlyFound += 1;
        spawnParticles(lm.x, lm.y, '#e9c26b', 24, 140);
        notes.push(`Stamped ${lm.name} (+1 Wax Seal, −28% Pressure)!`);
      }
    });

    if (newlyFound > 0) {
      showToast(`✓ Stamped Landmark! −28% Pressure`, 'success');
      playSfx('stamp');
    } else if (anim.hitReefs.length === 0) {
      notes.push(`Plotted ${getDistanceLeagues()} lg on bearing ${String(bearingDeg).padStart(3, '0')}°.`);
    }

    setLog(notes.join(' '));
    animShip = null;
    updateHUD();
    checkEndConditions();
  }

  function pingNearestLandmark() {
    if (gameMode !== GAME_STATES.PLAYING || state.wax < 1 || animShip) return;
    const remaining = state.landmarks.filter(l => !l.surveyed);
    if (remaining.length === 0) return;

    remaining.sort((a, b) =>
      Math.hypot(a.x - state.ship.x, a.y - state.ship.y) -
      Math.hypot(b.x - state.ship.x, b.y - state.ship.y)
    );
    const target = remaining[0];
    state.wax -= 1;

    const angleRad = Math.atan2(target.y - state.ship.y, target.x - state.ship.x);
    const trueDeg = Math.round(((angleRad * 180) / Math.PI + 90 + 360) % 360);
    const distLg = (Math.hypot(target.x - state.ship.x, target.y - state.ship.y) / LEAGUE_PX).toFixed(1);

    pingEffect = {
      startX: state.ship.x,
      startY: state.ship.y,
      targetX: target.x,
      targetY: target.y,
      timer: 1.0
    };

    playSfx('ping');
    showToast(`◎ Bearing Echo: ${String(trueDeg).padStart(3, '0')}° (~${distLg} lg)`, 'info');
    setLog(`Sounding echo: ${target.name} lies near ${String(trueDeg).padStart(3, '0')}° (~${distLg} leagues away).`);
    updateHUD();
  }

  function resupplyShip() {
    if (gameMode !== GAME_STATES.PLAYING || state.wax < 1 || animShip) return;
    state.wax -= 1;
    state.ink = Math.min(state.maxInk, state.ink + 35);
    state.provisions = Math.min(state.maxProvisions, state.provisions + 25);
    state.pressure = Math.max(0, state.pressure - 18);
    warnedCritical = false;
    warnedWarning = false;
    warnedLowInk = false;
    warnedLowProv = false;
    playSfx('stamp');
    showToast('✓ Resupplied: +35 Ink, +25 Prov, −18% Pressure', 'success');
    setLog('Resupplied +35 Ink, +25 Provisions, and vented −18% Pressure (1 Wax Seal).');
    updateHUD();
  }

  function triggerDefeat(failReason) {
    spawnParticles(state.ship.x, state.ship.y, '#ef474a', 34, 165);
    setGameMode(GAME_STATES.DEFEAT);
    playSfx('lose');
    modalSeal.textContent = '☠';
    modalTitle.textContent = 'Expedition Lost';
    modalBody.textContent = failReason;
    const doneCount = state.landmarks.filter(l => l.surveyed).length;
    modalStats.innerHTML = `
      <span>Charted: <strong>${doneCount}/${state.landmarks.length}</strong></span>
      <span>Hull: <strong>${state.hull}%</strong></span>
      <span>Time: <strong>${formatTime(state.timerRemaining)}</strong></span>
    `;
    modalPrimaryBtn.textContent = 'Retry Chart';
    modalSecondaryBtn.textContent = 'Back to Chart I';
    modalOverlay.classList.remove('hidden');
  }

  // --- Phase 10 & 15: Ledger Column Validation & Dual-Lane Completion Gate ---
  function getDualLaneStatus() {
    const laneA = state.landmarks.filter(l => l.lane === 'A');
    const laneB = state.landmarks.filter(l => l.lane === 'B');
    const laneADoneCount = laneA.filter(l => l.surveyed).length;
    const laneBDoneCount = laneB.filter(l => l.surveyed).length;
    return {
      laneATotal: laneA.length,
      laneBTotal: laneB.length,
      laneADoneCount,
      laneBDoneCount,
      laneADone: laneA.length === 0 || laneADoneCount === laneA.length,
      laneBDone: laneB.length === 0 || laneBDoneCount === laneB.length
    };
  }

  function validateLedgerColumns() {
    const total = state.landmarks.length;
    const validCount = state.landmarks.filter(l => l.surveyed).length;
    if (state.splitLane) {
      const lanes = getDualLaneStatus();
      // Prevent completion until BOTH Lane A and Lane B target conditions are satisfied
      return {
        total,
        validCount,
        allValid: validCount === total && lanes.laneADone && lanes.laneBDone
      };
    }
    return {
      total,
      validCount,
      allValid: validCount === total
    };
  }

  function checkEndConditions() {
    const ledger = validateLedgerColumns();
    if (ledger.allValid) {
      state.ledgerLocked = true;
      updateHUD();
      spawnParticles(CHART_WIDTH * 0.5, CHART_HEIGHT * 0.45, '#e9c26b', 38, 190);
      spawnParticles(CHART_WIDTH * 0.5, CHART_HEIGHT * 0.45, '#95d5b2', 24, 155);
      setGameMode(GAME_STATES.VICTORY);
      playSfx('win');
      const isLastLevel = levelIndex === LEVELS.length - 1;
      const rank =
        state.hull >= 80 && state.ink >= 25
          ? 'Master Cartographer'
          : state.hull >= 50
            ? 'Seasoned Navigator'
            : 'Apprentice Drafter';

      modalSeal.textContent = isLastLevel ? '♛' : '🔒';
      modalTitle.textContent = isLastLevel ? 'Grand Ledger Sealed!' : 'Chart I Ledger Locked!';
      modalBody.textContent = isLastLevel
        ? `All ${ledger.total} columns validated before countdown expiry. Royal Rank: ${rank}.`
        : `All ${ledger.validCount}/${ledger.total} landmarks sealed in the ledger! Ready for the Tempest Archipelago?`;
      const score = Math.round(state.hull * 5 + state.ink * 3 + state.timerRemaining * 2);
      saveProgress(state.id, score);
      modalStats.innerHTML = `
        <span>Ledger: <strong>LOCKED</strong></span>
        <span>Score: <strong>${score}</strong></span>
        <span>Time Left: <strong>${formatTime(state.timerRemaining)}</strong></span>
        <span>Hull: <strong>${state.hull}%</strong></span>
      `;
      modalPrimaryBtn.textContent = isLastLevel ? 'Play Again (Chart I)' : 'Sail to Chart II →';
      modalSecondaryBtn.textContent = 'Replay This Chart';
      modalOverlay.classList.remove('hidden');
      return;
    }

    // Lose checks
    let failReason = null;
    if (state.hull <= 0) failReason = 'Your hull shattered upon the jagged reefs.';
    else if (state.pressure >= 100) failReason = 'Barometric pressure exceeded the redline! Storm surge overwhelmed the vessel.';
    else if (state.timerRemaining <= 0) failReason = `Ledger countdown expired (${ledger.validCount}/${ledger.total} landmarks sealed).`;
    else if (state.provisions <= 0 && state.wax === 0) failReason = 'Provisions ran dry with no Wax Seal to resupply.';
    else if (state.ink < 4 && state.wax === 0) failReason = 'Your inkwell is empty with no Wax Seal to refill.';

    if (failReason) triggerDefeat(failReason);
  }

  // Phase 4: Nautical Environment Color Palettes (per chart mood)
  const CHART_PALETTES = {
    1: {
      oceanInner: '#2f6d82',
      oceanMid: '#214d61',
      oceanOuter: '#14313f',
      grid: 'rgba(243, 230, 200, 0.11)',
      route: 'rgba(233, 194, 107, 0.24)',
      rosePrimary: 'rgba(233, 194, 107, 0.5)',
      roseSecondary: 'rgba(243, 230, 200, 0.22)',
      borderLight: '#e6d2a4',
      borderDark: '#2b2015',
      wave: 'rgba(243, 230, 200, 0.08)',
      vignette: 'rgba(10, 22, 28, 0.34)',
      squall: false
    },
    2: {
      oceanInner: '#254a5c',
      oceanMid: '#193342',
      oceanOuter: '#0e1f2a',
      grid: 'rgba(210, 224, 230, 0.09)',
      route: 'rgba(160, 210, 225, 0.2)',
      rosePrimary: 'rgba(220, 185, 110, 0.42)',
      roseSecondary: 'rgba(180, 210, 220, 0.18)',
      borderLight: '#cbb78e',
      borderDark: '#1b1d21',
      wave: 'rgba(190, 220, 235, 0.07)',
      vignette: 'rgba(5, 11, 16, 0.48)',
      squall: true
    }
  };

  // --- Phase 4: Environment Rendering Helpers ---
  function drawOrnateCompassRose(cx, cy, radius, palette) {
    ctx.save();
    ctx.translate(cx, cy);

    // Radiating rhumb rays
    ctx.strokeStyle = palette.roseSecondary;
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 240, Math.sin(a) * 240);
      ctx.stroke();
    }

    // Concentric rings
    ctx.strokeStyle = palette.rosePrimary;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2); ctx.stroke();

    // 8-point compass star petals
    for (let i = 0; i < 8; i++) {
      const isCard = i % 2 === 0;
      const len = isCard ? radius * 0.95 : radius * 0.62;
      const wid = isCard ? 7 : 5;
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      // Light half
      ctx.fillStyle = palette.rosePrimary;
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(wid, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      // Shadow half
      ctx.fillStyle = palette.roseSecondary;
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-wid, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cardinal letters
    ctx.fillStyle = palette.rosePrimary;
    ctx.font = 'bold 11px Georgia';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', 0, -radius - 10);
    ctx.fillText('E', radius + 11, 0);
    ctx.fillText('S', 0, radius + 11);
    ctx.fillText('W', -radius - 11, 0);
    ctx.restore();
  }

  function drawOceanRoutes(palette) {
    ctx.save();
    ctx.strokeStyle = palette.route;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 9]);

    // Decorative antique sea-lane curves framing the chart
    ctx.beginPath();
    ctx.moveTo(45, 420);
    ctx.bezierCurveTo(180, 310, 310, 140, 560, 110);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(140, 85);
    ctx.bezierCurveTo(320, 175, 490, 340, 705, 360);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawOceanWaves(w, h, now, palette) {
    ctx.save();
    ctx.strokeStyle = palette.wave;
    ctx.lineWidth = 1.4;
    const drift = (now * 0.012) % 90;
    for (let row = 0; row < 7; row++) {
      const y = 55 + row * 68;
      for (let col = -1; col < 10; col++) {
        const x = col * 90 + drift + (row % 2) * 40;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 12, y - 5, x + 24, y);
        ctx.quadraticCurveTo(x + 36, y + 5, x + 48, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawChartBorderAndMarkings(w, h, palette) {
    const b = 10; // degree border thickness
    const segX = 48;
    const segY = 42;

    ctx.save();
    // Alternating degree ticks along top & bottom
    for (let x = b, i = 0; x < w - b; x += segX, i++) {
      const segW = Math.min(segX, w - b - x);
      ctx.fillStyle = i % 2 === 0 ? palette.borderDark : palette.borderLight;
      ctx.fillRect(x, 0, segW, b);
      ctx.fillStyle = i % 2 === 1 ? palette.borderDark : palette.borderLight;
      ctx.fillRect(x, h - b, segW, b);
    }

    // Alternating degree ticks along left & right
    for (let y = b, i = 0; y < h - b; y += segY, i++) {
      const segH = Math.min(segY, h - b - y);
      ctx.fillStyle = i % 2 === 0 ? palette.borderDark : palette.borderLight;
      ctx.fillRect(0, y, b, segH);
      ctx.fillStyle = i % 2 === 1 ? palette.borderDark : palette.borderLight;
      ctx.fillRect(w - b, y, b, segH);
    }

    // Inner hairline frame
    ctx.strokeStyle = 'rgba(233, 194, 107, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(b, b, w - b * 2, h - b * 2);

    // Subtle longitude / latitude labels
    ctx.fillStyle = 'rgba(243, 230, 200, 0.55)';
    ctx.font = 'bold 9px Georgia';
    ctx.textAlign = 'center';
    ['60°W', '50°W', '40°W', '30°W'].forEach((lbl, idx) => {
      ctx.fillText(lbl, 150 + idx * 155, 22);
    });
    ctx.textAlign = 'left';
    ['25°N', '20°N', '15°N'].forEach((lbl, idx) => {
      ctx.fillText(lbl, 16, 120 + idx * 130);
    });

    // League Scale Bar (bottom-left)
    const sx = 24;
    const sy = h - 30;
    const fiveLgPx = LEAGUE_PX * 5;
    ctx.fillStyle = 'rgba(18, 35, 45, 0.65)';
    ctx.fillRect(sx - 8, sy - 16, fiveLgPx + 18, 28);
    ctx.strokeStyle = 'rgba(233, 194, 107, 0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx - 8, sy - 16, fiveLgPx + 18, 28);

    ctx.fillStyle = '#e6d2a4';
    ctx.fillRect(sx, sy, fiveLgPx / 2, 5);
    ctx.fillStyle = '#2b2015';
    ctx.fillRect(sx + fiveLgPx / 2, sy, fiveLgPx / 2, 5);
    ctx.strokeStyle = '#e6d2a4';
    ctx.strokeRect(sx, sy, fiveLgPx, 5);

    ctx.fillStyle = '#f3e6c8';
    ctx.font = 'bold 9px Georgia';
    ctx.textAlign = 'center';
    ctx.fillText('0', sx, sy - 5);
    ctx.fillText('2.5', sx + fiveLgPx / 2, sy - 5);
    ctx.fillText('5 LEAGUES', sx + fiveLgPx - 14, sy - 5);
    ctx.restore();
  }

  function drawAtmosphere(w, h, now, palette) {
    // Tempest squall streaks on Chart II
    if (palette.squall) {
      ctx.save();
      ctx.strokeStyle = 'rgba(200, 230, 245, 0.09)';
      ctx.lineWidth = 1;
      const t = now * 0.09;
      for (let i = 0; i < 26; i++) {
        const x = ((i * 97 + t) % (w + 100)) - 50;
        const y = ((i * 61 + t * 0.45) % (h + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 22, y + 8);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Soft antique vignette (cached per chart)
    ctx.fillStyle = getVignetteGradient(w, h, palette, state.id);
    ctx.fillRect(0, 0, w, h);

    // Phase 17: Critical pressure redline pulsing border vignette
    if (state && state.pressure >= 85) {
      const pulseAlpha = 0.16 + (Math.sin(now * 0.009) + 1) * 0.12;
      const danger = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.62);
      danger.addColorStop(0, 'rgba(239, 71, 74, 0)');
      danger.addColorStop(1, `rgba(239, 71, 74, ${pulseAlpha.toFixed(3)})`);
      ctx.fillStyle = danger;
      ctx.fillRect(0, 0, w, h);
    }

    // Phase 17: Subtle storm lightning flash glow
    if (stormFlash > 0.01) {
      ctx.fillStyle = `rgba(220, 240, 255, ${(stormFlash * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Phase 17: Render active particles (wax stamps, splashes, victory sparks)
    particles.forEach(p => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  // Phase 20: Cached static canvas gradients per chart ID
  const oceanGradCache = {};
  const vignetteCache = {};

  function getOceanGradient(w, h, palette, id) {
    if (!oceanGradCache[id]) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 60, w * 0.5, h * 0.5, 520);
      grad.addColorStop(0, palette.oceanInner);
      grad.addColorStop(0.65, palette.oceanMid);
      grad.addColorStop(1, palette.oceanOuter);
      oceanGradCache[id] = grad;
    }
    return oceanGradCache[id];
  }

  function getVignetteGradient(w, h, palette, id) {
    if (!vignetteCache[id]) {
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.3, w * 0.5, h * 0.5, w * 0.65);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, palette.vignette);
      vignetteCache[id] = vig;
    }
    return vignetteCache[id];
  }

  // --- Rendering: Nautical Chart ---
  function drawChart(now) {
    const w = CHART_WIDTH;
    const h = CHART_HEIGHT;
    const palette = CHART_PALETTES[state.id] || CHART_PALETTES[1];

    // Cached ocean gradient base
    ctx.fillStyle = getOceanGradient(w, h, palette, state.id);
    ctx.fillRect(0, 0, w, h);

    // Subtle drifting ocean swells
    drawOceanWaves(w, h, now, palette);

    // Subtle rhumb grid lines
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    for (let x = 40; x < w; x += 60) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 40; y < h; y += 60) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Decorative sea-lane arcs
    drawOceanRoutes(palette);

    // Ornate compass rose (top-right)
    drawOrnateCompassRose(w - 102, 92, 34, palette);

    // Reefs with bathymetry depth contours
    state.reefs.forEach(r => {
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.strokeStyle = 'rgba(200, 225, 230, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, r.r + 12, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(130, 100, 68, 0.38)';
      ctx.beginPath();
      ctx.arc(0, 0, r.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(233, 194, 107, 0.35)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny jagged rock marks
      ctx.fillStyle = '#5c4b39';
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        const rr = r.r * 0.45;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 4 + (i % 2) * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(243, 230, 200, 0.72)';
      ctx.font = 'italic 11px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText(r.label, 0, r.r + 13);
      ctx.restore();
    });

    // Phase 13: Shifting Declination Storm Obstacles
    (state.storms || []).forEach(s => {
      ctx.save();
      ctx.translate(s.x, s.y);
      const sg = ctx.createRadialGradient(0, 0, 4, 0, 0, s.r);
      sg.addColorStop(0, 'rgba(180, 120, 235, 0.38)');
      sg.addColorStop(0.65, 'rgba(90, 160, 210, 0.22)');
      sg.addColorStop(1, 'rgba(90, 160, 210, 0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, s.r, 0, Math.PI * 2);
      ctx.fill();

      // Rotating swirl arc
      const spin = now * 0.0022;
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, s.r * 0.65, spin, spin + Math.PI * 1.15);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(168, 218, 220, 0.5)';
      ctx.beginPath();
      ctx.arc(0, 0, s.r * 0.42, -spin, -spin + Math.PI * 1.1);
      ctx.stroke();

      ctx.fillStyle = 'rgba(233, 213, 255, 0.8)';
      ctx.font = 'bold 9px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText('DECLINATION STORM', 0, -s.r - 4);
      ctx.restore();
    });

    // Phase 14: Temporary Blocked Sea Lane Barrier
    if (state.blockedLane) {
      const bl = state.blockedLane;
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 71, 74, 0.75)';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(bl.x1, bl.y1);
      ctx.lineTo(bl.x2, bl.y2);
      ctx.stroke();
      ctx.setLineDash([]);

      const mx = (bl.x1 + bl.x2) / 2;
      const my = (bl.y1 + bl.y2) / 2;
      ctx.fillStyle = 'rgba(130, 20, 24, 0.88)';
      ctx.fillRect(mx - 62, my - 11, 124, 22);
      ctx.strokeStyle = '#ffb3b3';
      ctx.lineWidth = 1;
      ctx.strokeRect(mx - 62, my - 11, 124, 22);

      ctx.fillStyle = '#fff0f0';
      ctx.font = 'bold 9.5px Georgia';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`BLOCKED LANE (${Math.ceil(bl.remainingSec)}s)`, mx, my + 0.5);
      ctx.restore();
    }

    // Plotted ink lines
    state.lines.forEach(line => {
      ctx.save();
      ctx.strokeStyle = line.hitReef ? '#d96666' : '#f3e6c8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(line.x1, line.y1);
      ctx.lineTo(line.x2, line.y2);
      ctx.stroke();

      ctx.fillStyle = '#f3e6c8';
      ctx.beginPath();
      ctx.arc(line.x1, line.y1, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Live Course Preview (from ship using current azimuth + abacus)
    if (!state.finished && !animShip && getDistanceLeagues() > 0) {
      const leagues = getDistanceLeagues();
      const rawEnd = computeTargetPoint(state.ship.x, state.ship.y, bearingDeg, leagues, false);
      const driftedEnd = computeTargetPoint(state.ship.x, state.ship.y, bearingDeg, leagues, true);

      // Phase 14: Detect route obstruction on preview line
      const crossesStorm = (state.storms || []).some(
        s => distPointToSegment(s.x, s.y, state.ship.x, state.ship.y, driftedEnd.x, driftedEnd.y) < s.r
      );
      const crossesBlocked =
        state.blockedLane &&
        distPointToSegment(
          (state.blockedLane.x1 + state.blockedLane.x2) / 2,
          (state.blockedLane.y1 + state.blockedLane.y2) / 2,
          state.ship.x,
          state.ship.y,
          driftedEnd.x,
          driftedEnd.y
        ) < 42;
      const previewObstructed = crossesStorm || crossesBlocked;

      // Intended bearing preview
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = previewObstructed ? 'rgba(239, 71, 74, 0.95)' : 'rgba(233, 194, 107, 0.85)';
      ctx.lineWidth = previewObstructed ? 2.6 : 2;
      ctx.beginPath();
      ctx.moveTo(state.ship.x, state.ship.y);
      ctx.lineTo(rawEnd.x, rawEnd.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Wind drift indicator on Level 2
      if (state.wind.strengthPx > 0) {
        ctx.strokeStyle = 'rgba(135, 222, 255, 0.8)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(rawEnd.x, rawEnd.y);
        ctx.lineTo(driftedEnd.x, driftedEnd.y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(135, 222, 255, 0.9)';
        ctx.beginPath();
        ctx.arc(driftedEnd.x, driftedEnd.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#e9c26b';
        ctx.beginPath();
        ctx.arc(rawEnd.x, rawEnd.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Landmarks
    const pulse = (Math.sin(now * 0.004) + 1) * 0.5;
    state.landmarks.forEach(lm => {
      ctx.save();
      ctx.translate(lm.x, lm.y);

      // Survey zone ring
      ctx.strokeStyle = lm.surveyed
        ? 'rgba(197, 58, 60, 0.55)'
        : `rgba(233, 194, 107, ${0.35 + pulse * 0.35})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, lm.radius + SURVEY_RADIUS * 0.65, 0, Math.PI * 2);
      ctx.stroke();

      // Island parchment shape
      ctx.fillStyle = lm.surveyed ? '#d8c08c' : '#cbb079';
      ctx.beginPath();
      ctx.arc(0, 0, lm.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6f5120';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Wax stamp if surveyed
      if (lm.surveyed) {
        ctx.fillStyle = '#a8292b';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff0d4';
        ctx.font = 'bold 12px Georgia';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', 0, 1);
      } else {
        ctx.fillStyle = '#4a3210';
        ctx.font = 'bold 13px Georgia';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✦', 0, 1);
      }

      ctx.fillStyle = '#f3e6c8';
      ctx.font = 'bold 12px Georgia';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(lm.name, 0, lm.radius + 7);
      ctx.restore();
    });

    // Optional Level 2 Fog overlay (soft rings around uncharted areas)
    if (state.fogEnabled) {
      ctx.save();
      ctx.fillStyle = 'rgba(13, 30, 39, 0.36)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);

      // Cut out vision around ship
      ctx.moveTo(state.ship.x + 150, state.ship.y);
      ctx.arc(state.ship.x, state.ship.y, 150, 0, Math.PI * 2, true);

      // Cut out vision around surveyed landmarks
      state.landmarks.forEach(lm => {
        if (lm.surveyed) {
          ctx.moveTo(lm.x + 120, lm.y);
          ctx.arc(lm.x, lm.y, 120, 0, Math.PI * 2, true);
        }
      });
      ctx.fill();
      ctx.restore();
    }

    // Sounding Ping Bearing Effect
    if (pingEffect && pingEffect.timer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pingEffect.timer);
      ctx.strokeStyle = '#7ff0d6';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(pingEffect.startX, pingEffect.startY);
      ctx.lineTo(pingEffect.targetX, pingEffect.targetY);
      ctx.stroke();
      ctx.setLineDash([]);

      const ringR = 16 + (1 - pingEffect.timer) * 65;
      ctx.beginPath();
      ctx.arc(pingEffect.targetX, pingEffect.targetY, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Ship marker (interpolated if sailing)
    const sx = animShip
      ? animShip.fromX + (animShip.toX - animShip.fromX) * animShip.t
      : state.ship.x;
    const sy = animShip
      ? animShip.fromY + (animShip.toY - animShip.fromY) * animShip.t
      : state.ship.y;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(bearingToRad(bearingDeg) + Math.PI / 2);
    ctx.fillStyle = '#fff5dc';
    ctx.strokeStyle = '#6c1f1f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Active sailing trail
    if (animShip) {
      ctx.save();
      ctx.strokeStyle = '#f3e6c8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(animShip.fromX, animShip.fromY);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.restore();
    }

    // Atmospheric vignette, squall streaks (Chart II), and chart degree border
    drawAtmosphere(w, h, now, palette);
    drawChartBorderAndMarkings(w, h, palette);
  }

  // --- Rendering: Brass Azimuth Dial ---
  function drawDial() {
    const cx = DIAL_SIZE / 2;
    const cy = DIAL_SIZE / 2;
    const r = 88;
    dctx.clearRect(0, 0, DIAL_SIZE, DIAL_SIZE);

    // Outer brass bezel
    const rim = dctx.createRadialGradient(cx - 18, cy - 18, 12, cx, cy, r + 14);
    rim.addColorStop(0, '#f3d489');
    rim.addColorStop(0.7, '#9c7129');
    rim.addColorStop(1, '#4f350d');
    dctx.fillStyle = rim;
    dctx.beginPath();
    dctx.arc(cx, cy, r + 12, 0, Math.PI * 2);
    dctx.fill();

    // Parchment face
    dctx.fillStyle = '#f4e8ca';
    dctx.beginPath();
    dctx.arc(cx, cy, r, 0, Math.PI * 2);
    dctx.fill();
    dctx.strokeStyle = '#75531a';
    dctx.lineWidth = 2;
    dctx.stroke();

    // Ticks
    for (let d = 0; d < 360; d += 15) {
      const rad = bearingToRad(d);
      const isMajor = d % 90 === 0;
      const inner = isMajor ? r - 15 : d % 45 === 0 ? r - 11 : r - 7;
      dctx.strokeStyle = isMajor ? '#2b2012' : '#7a633b';
      dctx.lineWidth = isMajor ? 2.2 : 1.2;
      dctx.beginPath();
      dctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
      dctx.lineTo(cx + Math.cos(rad) * (r - 2), cy + Math.sin(rad) * (r - 2));
      dctx.stroke();
    }

    // Cardinal letters
    dctx.fillStyle = '#251a0f';
    dctx.font = 'bold 14px Georgia';
    dctx.textAlign = 'center';
    dctx.textBaseline = 'middle';
    dctx.fillText('N', cx, cy - r + 24);
    dctx.fillText('E', cx + r - 24, cy);
    dctx.fillText('S', cx, cy + r - 24);
    dctx.fillText('W', cx - r + 24, cy);

    // Phase 8: Target bearing ghost marker & distance ring echo on dial
    const target = getNearestTargetValues();
    if (target) {
      const tRad = bearingToRad(target.targetDeg);
      const nRadPre = bearingToRad(bearingDeg);
      const delta = ((((target.targetDeg - bearingDeg) % 360) + 540) % 360) - 180;

      // Subtle turn arc between current needle and target heading
      if (Math.abs(delta) > 2 && (!state.fogEnabled || pingEffect)) {
        dctx.strokeStyle = 'rgba(45, 106, 79, 0.45)';
        dctx.lineWidth = 4;
        dctx.beginPath();
        dctx.arc(cx, cy, r - 20, nRadPre, tRad, delta < 0);
        dctx.stroke();
      }

      // Target triangular marker on outer rim
      if (!state.fogEnabled || pingEffect) {
        dctx.save();
        dctx.translate(cx, cy);
        dctx.rotate(tRad + Math.PI / 2);
        dctx.fillStyle = '#2d6a4f';
        dctx.beginPath();
        dctx.moveTo(0, -r + 2);
        dctx.lineTo(5, -r + 11);
        dctx.lineTo(-5, -r + 11);
        dctx.closePath();
        dctx.fill();
        dctx.restore();
      }
    }

    // Distance reach arc reflecting current Abacus leagues (0..24 lg)
    const reachRatio = Math.min(1, getDistanceLeagues() / 24);
    if (reachRatio > 0) {
      dctx.strokeStyle = 'rgba(168, 41, 43, 0.45)';
      dctx.lineWidth = 3;
      dctx.beginPath();
      dctx.arc(cx, cy, r + 5, -Math.PI / 2, -Math.PI / 2 + reachRatio * Math.PI * 2);
      dctx.stroke();
    }

    // Azimuth needle
    const nRad = bearingToRad(bearingDeg);
    dctx.save();
    dctx.translate(cx, cy);
    dctx.rotate(nRad + Math.PI / 2);

    // North (red) blade
    dctx.fillStyle = '#a8292b';
    dctx.beginPath();
    dctx.moveTo(0, -r + 14);
    dctx.lineTo(7, 0);
    dctx.lineTo(-7, 0);
    dctx.closePath();
    dctx.fill();

    // South (dark slate) blade
    dctx.fillStyle = '#2c353d';
    dctx.beginPath();
    dctx.moveTo(0, r - 26);
    dctx.lineTo(6, 0);
    dctx.lineTo(-6, 0);
    dctx.closePath();
    dctx.fill();

    // Center brass pin
    dctx.fillStyle = '#e9c26b';
    dctx.strokeStyle = '#4e350d';
    dctx.lineWidth = 1.5;
    dctx.beginPath();
    dctx.arc(0, 0, 7, 0, Math.PI * 2);
    dctx.fill();
    dctx.stroke();
    dctx.restore();
  }

  // --- Dial Pointer Drag ---
  function updateBearingFromPointer(evt) {
    const rect = dialCanvas.getBoundingClientRect();
    const x = evt.clientX - rect.left - rect.width / 2;
    const y = evt.clientY - rect.top - rect.height / 2;
    const deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    setBearing(deg);
  }

  dialCanvas.addEventListener('pointerdown', e => {
    if (gameMode !== GAME_STATES.PLAYING || animShip) return;
    draggingDial = true;
    dialCanvas.setPointerCapture(e.pointerId);
    updateBearingFromPointer(e);
    playSfx('tick');
  });
  dialCanvas.addEventListener('pointermove', e => {
    if (!draggingDial) return;
    updateBearingFromPointer(e);
  });
  dialCanvas.addEventListener('pointerup', () => {
    draggingDial = false;
  });

  // Also allow clicking directly on chart canvas to aim the Azimuth Needle!
  chartCanvas.addEventListener('click', e => {
    if (gameMode !== GAME_STATES.PLAYING || animShip) return;
    const rect = chartCanvas.getBoundingClientRect();
    const scaleX = CHART_WIDTH / rect.width;
    const scaleY = CHART_HEIGHT / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;
    const deg = (Math.atan2(my - state.ship.y, mx - state.ship.x) * 180) / Math.PI + 90;
    setBearing(deg);
    playSfx('tick');
  });

  // Controls
  bearingSlider.addEventListener('input', () => setBearing(Number(bearingSlider.value)));
  document.getElementById('degMinus5').addEventListener('click', () => { setBearing(bearingDeg - 5); playSfx('tick'); });
  document.getElementById('degPlus5').addEventListener('click', () => { setBearing(bearingDeg + 5); playSfx('tick'); });

  window.addEventListener('keydown', e => {
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
      if (!designOverlay.classList.contains('hidden')) {
        designOverlay.classList.add('hidden');
      } else {
        togglePause();
      }
    } else if (gameMode === GAME_STATES.PLAYING && !animShip) {
      if (e.key === 'ArrowLeft') {
        setBearing(bearingDeg - (e.shiftKey ? 10 : 3));
      } else if (e.key === 'ArrowRight') {
        setBearing(bearingDeg + (e.shiftKey ? 10 : 3));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.shiftKey) {
          beadsFives = Math.min(4, beadsFives + 1);
          triggerSnapFlash(countFivesEl);
        } else {
          beadsOnes = Math.min(4, beadsOnes + 1);
          triggerSnapFlash(countOnesEl);
        }
        playSfx('bead');
        syncAbacusUI();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (e.shiftKey) {
          beadsFives = Math.max(0, beadsFives - 1);
          triggerSnapFlash(countFivesEl);
        } else {
          beadsOnes = Math.max(0, beadsOnes - 1);
          triggerSnapFlash(countOnesEl);
        }
        playSfx('bead');
        syncAbacusUI();
      } else if (e.key === 'Enter' && modalOverlay.classList.contains('hidden')) {
        plotCourse();
      } else if (e.key === 'Enter' && !modalOverlay.classList.contains('hidden')) {
        modalPrimaryBtn.click();
      }
    } else if (e.key === 'Enter' && !modalOverlay.classList.contains('hidden')) {
      modalPrimaryBtn.click();
    } else if ((e.key === 'r' || e.key === 'R') && gameMode !== GAME_STATES.MENU) {
      loadLevel(levelIndex, GAME_STATES.PLAYING);
      showToast('↻ Chart Restarted', 'info');
    }
  });

  plotBtn.addEventListener('click', plotCourse);
  pingBtn.addEventListener('click', pingNearestLandmark);
  refillBtn.addEventListener('click', resupplyShip);
  pauseBtn.addEventListener('click', togglePause);

  startChart1Btn.addEventListener('click', () => loadLevel(0, GAME_STATES.PLAYING));
  startChart2Btn.addEventListener('click', () => loadLevel(1, GAME_STATES.PLAYING));
  resumeBtn.addEventListener('click', () => setGameMode(GAME_STATES.PLAYING));
  pauseRestartBtn.addEventListener('click', () => loadLevel(levelIndex, GAME_STATES.PLAYING));
  pauseMenuBtn.addEventListener('click', () => loadLevel(levelIndex, GAME_STATES.MENU));
  if (modalMenuBtn) {
    modalMenuBtn.addEventListener('click', () => {
      refreshMenuProgressUI();
      loadLevel(levelIndex, GAME_STATES.MENU);
    });
  }

  soundToggle.addEventListener('click', () => {
    soundOn = !soundOn;
    soundToggle.textContent = soundOn ? '🔊' : '🔇';
  });
  designToggle.addEventListener('click', () => designOverlay.classList.remove('hidden'));
  closeDesignBtn.addEventListener('click', () => designOverlay.classList.add('hidden'));
  restartBtn.addEventListener('click', () => loadLevel(levelIndex, GAME_STATES.PLAYING));

  modalPrimaryBtn.addEventListener('click', () => {
    const won = state.landmarks.every(l => l.surveyed);
    if (won) {
      loadLevel(levelIndex === LEVELS.length - 1 ? 0 : levelIndex + 1);
    } else {
      loadLevel(levelIndex);
    }
  });

  modalSecondaryBtn.addEventListener('click', () => {
    const won = state.landmarks.every(l => l.surveyed);
    loadLevel(won ? levelIndex : 0);
  });

  // --- Phase 9: Central Barometric Pressure Gauge Rendering ---
  function drawPressureGauge(now) {
    if (!pctx || !state) return;
    const w = PRESSURE_W;
    const h = PRESSURE_H;
    const cx = w / 2;
    const cy = h - 8;
    const r = 44;

    pctx.clearRect(0, 0, w, h);

    // Subtle dark-brass gauge face
    pctx.fillStyle = '#1d140c';
    pctx.beginPath();
    pctx.arc(cx, cy, r + 5, Math.PI, 0, false);
    pctx.closePath();
    pctx.fill();

    // Arc zones: Safe (0-60%), Warning (60-85%), Critical/Redline (85-100%)
    const zones = [
      { start: 0, end: 0.6, color: '#40916c' },
      { start: 0.6, end: 0.85, color: '#e9b949' },
      { start: 0.85, end: 1.0, color: '#ef474a' }
    ];
    pctx.lineWidth = 8;
    pctx.lineCap = 'butt';
    zones.forEach(z => {
      pctx.strokeStyle = z.color;
      pctx.beginPath();
      pctx.arc(cx, cy, r - 4, Math.PI + z.start * Math.PI, Math.PI + z.end * Math.PI, false);
      pctx.stroke();
    });

    // Tick marks
    pctx.strokeStyle = 'rgba(243, 230, 200, 0.65)';
    pctx.lineWidth = 1.2;
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI + (i / 10) * Math.PI;
      pctx.beginPath();
      pctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
      pctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
      pctx.stroke();
    }

    // Sweeping brass needle with jitter in Warning/Critical
    const pRatio = Math.max(0, Math.min(1, state.pressure / 100));
    const jitter =
      state.pressure >= 85
        ? Math.sin(now * 0.045) * 0.045
        : state.pressure >= 60
          ? Math.sin(now * 0.025) * 0.018
          : 0;
    const nAngle = Math.PI + pRatio * Math.PI + jitter;

    pctx.save();
    pctx.strokeStyle = '#fff5dc';
    pctx.lineWidth = 2.4;
    pctx.beginPath();
    pctx.moveTo(cx, cy);
    pctx.lineTo(cx + Math.cos(nAngle) * (r - 10), cy + Math.sin(nAngle) * (r - 10));
    pctx.stroke();

    // Pivot cap
    pctx.fillStyle = '#e9c26b';
    pctx.beginPath();
    pctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    pctx.fill();
    pctx.restore();

    // Update badge text & zone styling
    const pInt = Math.round(state.pressure);
    pressureValEl.textContent = `${pInt}%`;
    const isCrit = state.pressure >= 85;
    const isWarn = state.pressure >= 60 && !isCrit;

    pressureBoxEl.classList.toggle('zone-warning', isWarn);
    pressureBoxEl.classList.toggle('zone-critical', isCrit);
    pressureZoneEl.className = 'pressure-zone ' + (isCrit ? 'critical' : isWarn ? 'warning' : 'safe');
    pressureZoneEl.textContent = isCrit ? 'CRITICAL' : isWarn ? 'WARNING' : 'SAFE';
  }

  // --- Phase 2 & 3: Main Game Loop (State-Gated Delta-Time Update + Render) ---
  function update(dt) {
    // Phase 17: Always decay particles & storm flash smoothly
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    if (stormFlash > 0) stormFlash = Math.max(0, stormFlash - dt * 2.8);

    if (gameMode !== GAME_STATES.PLAYING) return;

    // Update expedition countdown timer & pressure accumulation
    if (state) {
      state.elapsedTime += dt;
      state.timerRemaining = Math.max(0, state.timerRemaining - dt);
      timerValEl.textContent = formatTime(state.timerRemaining);
      timerCard.classList.toggle('low', state.timerRemaining <= 30);
      timerCard.classList.toggle('urgent', state.timerRemaining <= 10);

      // Final 10-second ledger countdown tick cue
      const secLeft = Math.ceil(state.timerRemaining);
      if (secLeft > 0 && secLeft <= 10 && secLeft !== lastCountdownTickSec) {
        lastCountdownTickSec = secLeft;
        playTone(520 + (10 - secLeft) * 35, 0.05, 'triangle', 0.05);
      }

      // Phase 13: Update drifting declination storms & shifting wind angle
      if (state.hasStorms && state.storms.length > 0) {
        state.stormShiftTimer += dt;
        state.storms.forEach(s => {
          s.phase += dt * 0.55;
          s.x = s.baseX + Math.sin(s.phase) * 95;
          s.y = s.baseY + Math.cos(s.phase * 0.7) * 58;
        });

        if (state.stormShiftTimer >= 12) {
          state.stormShiftTimer = 0;
          const nextAngle = Math.round((state.wind.angleDeg + 45) % 360);
          state.wind.angleDeg = nextAngle;
          state.wind.strengthPx = 20 + Math.round(Math.random() * 14);
          state.wind.label = `Storm Gust (${nextAngle}°)`;
          stormFlash = 1.0; // flash lightning on declination shift!
          windTextEl.textContent = state.wind.label;
          windArrowEl.style.transform = `rotate(${nextAngle - 90}deg)`;
          setLog(`Declination shift! Wind rotated to ${nextAngle}°. Re-check your Azimuth Needle.`);
          showToast(`↻ Wind Shifted to ${nextAngle}°`, 'error');
        }

        // Phase 14: Temporary Blocked Sea Lane cycle (opens & closes every ~14s)
        if (state.blockedLane) {
          state.blockedLane.remainingSec -= dt;
          if (state.blockedLane.remainingSec <= 0) {
            state.blockedLane = null;
            setLog('Blocked sea lane has reopened. Safe passage restored!');
            showToast('✓ Sea Lane Reopened', 'success');
          }
        } else {
          state.laneCycleTimer += dt;
          if (state.laneCycleTimer >= 14) {
            state.laneCycleTimer = 0;
            const useUpper = Math.random() > 0.5;
            state.blockedLane = useUpper
              ? { x1: 250, y1: 185, x2: 510, y2: 145, remainingSec: 8, label: 'Northern Channel' }
              : { x1: 280, y1: 345, x2: 560, y2: 315, remainingSec: 8, label: 'Southern Channel' };
            setLog(`STORM SURGE: ${state.blockedLane.label} temporarily blocked for 8s!`);
            showToast(`⚠ ${state.blockedLane.label} Blocked!`, 'error');
          }
        }
      }

      // Accumulate barometric pressure over time (faster when storm/lane blockade is active!)
      const stormNearShip = (state.storms || []).some(
        s => Math.hypot(s.x - state.ship.x, s.y - state.ship.y) < 95
      );
      const pressureMult = (state.blockedLane ? 1.35 : 1.0) * (stormNearShip ? 1.25 : 1.0);
      state.pressure = Math.min(100, state.pressure + state.pressureRate * pressureMult * dt);
      // Phase 16: Contextual resource & pressure notifications
      if (state.ink <= 20 && !warnedLowInk) {
        warnedLowInk = true;
        showToast('⚠ Low Ink — Consider Resupply', 'warning');
      }
      if (state.provisions <= 20 && !warnedLowProv) {
        warnedLowProv = true;
        showToast('⚠ Low Provisions — Sail Efficiently', 'warning');
      }
      if (state.pressure >= 60 && state.pressure < 85 && !warnedWarning) {
        warnedWarning = true;
        showToast('⚠ Pressure Warning — Stamp or Resupply', 'warning');
      }
      if (state.pressure >= 85 && !warnedCritical) {
        warnedCritical = true;
        playSfx('reef');
        showToast('✕ CRITICAL PRESSURE — Vent Now!', 'error');
        setLog('WARNING: Barometric pressure is CRITICAL! Stamp a landmark or Resupply to vent pressure!');
      }
      if (state.pressure >= 100 && !animShip) {
        triggerDefeat('Barometric pressure exceeded the redline! Storm surge overwhelmed the vessel.');
        return;
      }

      if (state.timerRemaining <= 0 && !animShip) {
        const ledger = validateLedgerColumns();
        triggerDefeat(`Ledger countdown expired (${ledger.validCount}/${ledger.total} landmarks sealed).`);
        return;
      }
    }

    if (animShip) {
      // Complete a plotted voyage in ~0.55 seconds regardless of refresh rate
      animShip.t += dt * 1.8;
      if (animShip.t >= 1) {
        animShip.t = 1;
        finishLeg(animShip);
      }
    }

    if (pingEffect && pingEffect.timer > 0) {
      pingEffect.timer = Math.max(0, pingEffect.timer - dt * 0.55);
      if (pingEffect.timer === 0) pingEffect = null;
    }
  }

  function render(now) {
    drawChart(now);
    // Only redraw pressure gauge actively during play or when particles/flashes run
    if (gameMode === GAME_STATES.PLAYING) {
      drawPressureGauge(now);
    }
  }

  function gameLoop(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const rawDt = (now - lastFrameTime) / 1000;
    const dt = Math.min(0.05, Math.max(0, rawDt)); // clamp dt to prevent jumps on tab switch
    lastFrameTime = now;

    if (rawDt > 0) {
      const instantFps = 1 / rawDt;
      fpsEstimate = fpsEstimate * 0.9 + instantFps * 0.1;
    }

    update(dt);
    render(now);
    rafId = requestAnimationFrame(gameLoop);
  }

  window.addEventListener('resize', () => {
    initCanvasSystem();
    syncAbacusUI();
    syncVerticalAbacusColumns();
  });

  // Boot in MENU state
  buildAbacusRods();
  refreshMenuProgressUI();
  setBearing(45);
  loadLevel(0, GAME_STATES.MENU);
  initCanvasSystem();
  rafId = requestAnimationFrame(gameLoop);
})();
