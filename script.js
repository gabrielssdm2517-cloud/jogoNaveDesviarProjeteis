(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    console.error('Elemento #game-canvas não encontrado.');
    return;
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    console.error('Contexto 2D indisponível no canvas.');
    return;
  }

  // =========================================================================
  // 1. ÁUDIO SINTETIZADO VIA WEB AUDIO API
  // =========================================================================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.loadMutePreference();
    }

    loadMutePreference() {
      try {
        const saved = localStorage.getItem('neon_pulse_muted_v1');
        if (saved !== null) {
          this.muted = saved === 'true';
        }
      } catch (_) {}
    }

    saveMutePreference() {
      try {
        localStorage.setItem('neon_pulse_muted_v1', String(this.muted));
      } catch (_) {}
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = muted;
      this.saveMutePreference();
    }

    toggleMute() {
      this.setMuted(!this.muted);
      if (!this.muted) {
        this.ensureContext();
        this.playClick();
      }
      return this.muted;
    }

    playTone(type, startFreq, endFreq, duration, gainPeak) {
      const audioCtx = this.ensureContext();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      gain.gain.setValueAtTime(gainPeak, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration + 0.01);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.015);
    }

    playClick() {
      this.playTone('triangle', 520, 780, 0.06, 0.08);
    }

    playCrystal(comboStep = 0) {
      const baseFreq = 640 + Math.min(comboStep, 8) * 45;
      this.playTone('sine', baseFreq, baseFreq * 1.45, 0.12, 0.11);
    }

    playPulseWave() {
      this.playTone('sawtooth', 190, 560, 0.24, 0.12);
    }

    playExplosion() {
      this.playTone('square', 160, 42, 0.28, 0.13);
    }

    playLevelClear() {
      const audioCtx = this.ensureContext();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const start = now + idx * 0.065;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.09, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + 0.17);
      });
    }
  }

  // =========================================================================
  // 2. OBJECT POOLING GENÉRICO
  // =========================================================================
  class ObjectPool {
    constructor(factoryFn, initialSize = 32) {
      this.factoryFn = factoryFn;
      this.pool = [];
      this.active = [];
      for (let i = 0; i < initialSize; i++) {
        const item = this.factoryFn();
        item._pooledActive = false;
        this.pool.push(item);
      }
    }

    acquire() {
      const item = this.pool.pop() || this.factoryFn();
      item._pooledActive = true;
      this.active.push(item);
      return item;
    }

    releaseAt(index) {
      const item = this.active[index];
      if (!item) return;
      item._pooledActive = false;
      const last = this.active.pop();
      if (index < this.active.length) {
        this.active[index] = last;
      }
      this.pool.push(item);
    }

    releaseAll() {
      while (this.active.length > 0) {
        const item = this.active.pop();
        item._pooledActive = false;
        this.pool.push(item);
      }
    }
  }

  // =========================================================================
  // 3. NÍVEIS SEQUENCIAIS DO MODO DESAFIOS
  // =========================================================================
  const CHALLENGE_LEVELS = [
    {
      level: 1,
      name: 'Coleta Orbital',
      kind: 'crystals',
      target: 6,
      goalLabel: 'Colete 6 cristais verdes',
      speedMult: 1.0,
      spawnMult: 1.0
    },
    {
      level: 2,
      name: 'Sobrevivência Cronometrada',
      kind: 'survive',
      target: 20,
      goalLabel: 'Sobreviva por 20 segundos',
      speedMult: 1.15,
      spawnMult: 1.12
    },
    {
      level: 3,
      name: 'Varredura EMP',
      kind: 'pulseKills',
      target: 8,
      goalLabel: 'Destrua 8 ameaças usando o Pulso',
      speedMult: 1.2,
      spawnMult: 1.25
    },
    {
      level: 4,
      name: 'Tempestade de Pontos',
      kind: 'score',
      target: 450,
      goalLabel: 'Alcance 450 pontos neste nível',
      speedMult: 1.32,
      spawnMult: 1.3
    },
    {
      level: 5,
      name: 'Enxame de Cristais',
      kind: 'crystals',
      target: 14,
      goalLabel: 'Colete 14 cristais verdes em alta pressão',
      speedMult: 1.42,
      spawnMult: 1.42
    },
    {
      level: 6,
      name: 'Núcleo Inabalável',
      kind: 'survive',
      target: 32,
      goalLabel: 'Sobreviva por 32 segundos no setor denso',
      speedMult: 1.52,
      spawnMult: 1.5
    }
  ];

  // =========================================================================
  // 4. REFERÊNCIAS DE DOM E ESTADO DO JOGO
  // =========================================================================
  const primaryStatLabelEl = document.getElementById('primary-stat-label');
  const secondaryStatLabelEl = document.getElementById('secondary-stat-label');
  const scoreEl = document.getElementById('score-value');
  const bestEl = document.getElementById('best-value');
  const pulseStatusEl = document.getElementById('pulse-status-text');
  const pulseBarFillEl = document.getElementById('pulse-bar-fill');
  const pulseBtn = document.getElementById('pulse-btn');
  const pulseBtnSubEl = document.getElementById('pulse-btn-sub');

  const challengeHudPillEl = document.getElementById('challenge-hud-pill');
  const challengeLevelLabelEl = document.getElementById('challenge-level-label');
  const challengeProgressTextEl = document.getElementById('challenge-progress-text');

  const modeDescriptionEl = document.getElementById('mode-description');
  const modeRecordBtn = document.getElementById('mode-record-btn');
  const modeChallengeBtn = document.getElementById('mode-challenge-btn');
  const challengeMenuBoxEl = document.getElementById('challenge-menu-box');
  const menuLevelTitleEl = document.getElementById('menu-level-title');
  const menuLevelGoalEl = document.getElementById('menu-level-goal');

  const startOverlay = document.getElementById('start-overlay');
  const pauseOverlay = document.getElementById('pause-overlay');
  const gameoverOverlay = document.getElementById('gameover-overlay');

  const startBtn = document.getElementById('start-btn');
  const resumeBtn = document.getElementById('resume-btn');
  const restartFromPauseBtn = document.getElementById('restart-from-pause-btn');
  const retryBtn = document.getElementById('retry-btn');
  const menuBtn = document.getElementById('menu-btn');
  const pauseBtn = document.getElementById('pause-btn');
  const soundBtn = document.getElementById('sound-btn');

  const endBadgeEl = document.getElementById('end-badge');
  const endTitleEl = document.getElementById('end-title');
  const endSubtitleEl = document.getElementById('end-subtitle');
  const finalLeftLabelEl = document.getElementById('final-left-label');
  const finalRightLabelEl = document.getElementById('final-right-label');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');
  const newRecordTagEl = document.getElementById('new-record-tag');

  const sound = new SoundEngine();

  let gameState = 'menu';
  let previousStateBeforePause = 'playing';
  let gameMode = 'record';
  let unlockedChallengeLevel = 1;
  let currentChallengeLevelIndex = 0;

  let viewWidth = window.innerWidth;
  let viewHeight = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let score = 0;
  let bestScore = 0;
  let elapsedTime = 0;
  let crystalCombo = 0;
  let crystalsInRun = 0;
  let pulseKillsInRun = 0;
  let screenShake = 0;
  let hitFlash = 0;

  const PULSE_DURATION = 2.6;
  const PULSE_PASSIVE_CHARGE_PER_SEC = 7.5;
  let pulseCharge = 45;
  let pulseActiveTimer = 0;
  let pulseWaveRadius = 0;
  let pulseWaveAlpha = 0;

  const player = {
    x: 0,
    y: 0,
    radius: 18,
    tilt: 0,
    targetX: 0,
    targetY: 0,
    trail: []
  };

  const pointerState = {
    activeId: null,
    secondaryPointers: new Set(),
    hasTarget: false
  };

  const keys = {
    ArrowLeft: false,
    ArrowRight: false,
    ArrowUp: false,
    ArrowDown: false,
    KeyA: false,
    KeyD: false,
    KeyW: false,
    KeyS: false
  };

  function clearKeys() {
    Object.keys(keys).forEach((k) => {
      keys[k] = false;
    });
  }

  let obstacleSpawnTimer = 0;
  let crystalSpawnTimer = 0;
  const bgStars = [];

  function createMeteorShape() {
    const vertices = [];
    const count = 9;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const distFactor = 0.76 + Math.random() * 0.34;
      vertices.push({
        x: Math.cos(angle) * distFactor,
        y: Math.sin(angle) * distFactor
      });
    }
    const craters = [];
    const craterCount = 3 + Math.floor(Math.random() * 2);
    for (let c = 0; c < craterCount; c++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * 0.42;
      craters.push({
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        r: 0.14 + Math.random() * 0.14
      });
    }
    return { vertices, craters };
  }

  const obstaclePool = new ObjectPool(() => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 22,
    rot: 0,
    rotSpeed: 0,
    kind: 'meteor',
    color: '#ff6b2b',
    shape: createMeteorShape(),
    _pooledActive: false
  }), 28);

  const crystalPool = new ObjectPool(() => ({
    x: 0,
    y: 0,
    vy: 0,
    radius: 12,
    phase: 0,
    _pooledActive: false
  }), 18);

  const particlePool = new ObjectPool(() => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 3,
    life: 0,
    maxLife: 0.5,
    color: '#2cf5ff',
    _pooledActive: false
  }), 90);

  // =========================================================================
  // 5. PERSISTÊNCIA E UI
  // =========================================================================
  function getActiveChallenge() {
    const idx = Math.max(0, Math.min(CHALLENGE_LEVELS.length - 1, currentChallengeLevelIndex));
    return CHALLENGE_LEVELS[idx];
  }

  function getChallengeProgressValue() {
    const ch = getActiveChallenge();
    if (ch.kind === 'crystals') return crystalsInRun;
    if (ch.kind === 'survive') return Math.floor(elapsedTime);
    if (ch.kind === 'pulseKills') return pulseKillsInRun;
    if (ch.kind === 'score') return Math.floor(score);
    return 0;
  }

  function loadProgress() {
    try {
      const val = parseInt(localStorage.getItem('neon_pulse_best_v1') || '0', 10);
      bestScore = Number.isFinite(val) && val > 0 ? val : 0;
    } catch (_) {
      bestScore = 0;
    }

    try {
      const savedLvl = parseInt(localStorage.getItem('neon_pulse_unlocked_level_v1') || '1', 10);
      if (Number.isFinite(savedLvl) && savedLvl >= 1) {
        unlockedChallengeLevel = Math.min(CHALLENGE_LEVELS.length, savedLvl);
      }
    } catch (_) {
      unlockedChallengeLevel = 1;
    }

    currentChallengeLevelIndex = unlockedChallengeLevel - 1;
    bestEl.textContent = String(bestScore);
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem('neon_pulse_best_v1', String(value));
    } catch (_) {}
  }

  function saveUnlockedLevel(levelNum) {
    try {
      localStorage.setItem('neon_pulse_unlocked_level_v1', String(levelNum));
    } catch (_) {}
  }

  function syncModeMenuUI() {
    const isChallenge = gameMode === 'challenge';
    modeRecordBtn.classList.toggle('selected', !isChallenge);
    modeChallengeBtn.classList.toggle('selected', isChallenge);
    challengeMenuBoxEl.classList.toggle('show', isChallenge);

    if (!isChallenge) {
      modeDescriptionEl.textContent = 'Modo Recorde: pilote sua nave, sobreviva o máximo que puder e bata sua maior pontuação.';
      startBtn.textContent = 'Jogar';
    } else {
      const ch = getActiveChallenge();
      modeDescriptionEl.textContent = `Você está no Nível ${ch.level} de ${CHALLENGE_LEVELS.length}. Conclua este nível para liberar o próximo!`;
      menuLevelTitleEl.textContent = `Nível ${ch.level}: ${ch.name}`;
      menuLevelGoalEl.textContent = `Objetivo: ${ch.goalLabel}`;
      startBtn.textContent = `Iniciar Nível ${ch.level}`;
    }
  }

  function setMode(mode) {
    sound.ensureContext();
    sound.playClick();
    gameMode = mode;
    if (mode === 'challenge') {
      currentChallengeLevelIndex = Math.max(0, Math.min(CHALLENGE_LEVELS.length - 1, unlockedChallengeLevel - 1));
    }
    syncModeMenuUI();
    updateHud();
  }

  function renderSoundButton() {
    soundBtn.classList.toggle('muted', sound.muted);
    soundBtn.title = sound.muted ? 'Ativar som' : 'Silenciar som';
    soundBtn.setAttribute('aria-label', soundBtn.title);
    if (sound.muted) {
      soundBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"></path>
        </svg>
      `;
    } else {
      soundBtn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"></path>
        </svg>
      `;
    }
  }

  // =========================================================================
  // 6. DIMENSIONAMENTO RESPONSIVO DO CANVAS
  // =========================================================================
  function initBackgroundStars() {
    bgStars.length = 0;
    const count = Math.min(70, Math.max(28, Math.floor((viewWidth * viewHeight) / 14000)));
    for (let i = 0; i < count; i++) {
      bgStars.push({
        x: Math.random() * viewWidth,
        y: Math.random() * viewHeight,
        r: 0.8 + Math.random() * 1.8,
        speed: 18 + Math.random() * 45,
        alpha: 0.2 + Math.random() * 0.55
      });
    }
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    viewWidth = Math.max(300, Math.floor(rect.width || window.innerWidth));
    viewHeight = Math.max(400, Math.floor(rect.height || window.innerHeight));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(viewWidth * dpr);
    canvas.height = Math.floor(viewHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const margin = player.radius + 14;
    player.x = Math.min(Math.max(player.x || viewWidth * 0.5, margin), viewWidth - margin);
    player.y = Math.min(Math.max(player.y || viewHeight * 0.76, margin + 96), viewHeight - margin);
    player.targetX = Math.min(Math.max(player.targetX || player.x, margin), viewWidth - margin);
    player.targetY = Math.min(Math.max(player.targetY || player.y, margin + 96), viewHeight - margin);

    initBackgroundStars();
  }

  // =========================================================================
  // 7. CONTROLE DE TELAS E CICLO DE VIDA
  // =========================================================================
  function syncOverlays() {
    const showStart = gameState === 'menu';
    const showPause = gameState === 'paused';
    const showEnd = gameState === 'gameover' || gameState === 'levelclear';

    startOverlay.classList.toggle('visible', showStart);
    startOverlay.setAttribute('aria-hidden', String(!showStart));

    pauseOverlay.classList.toggle('visible', showPause);
    pauseOverlay.setAttribute('aria-hidden', String(!showPause));

    gameoverOverlay.classList.toggle('visible', showEnd);
    gameoverOverlay.setAttribute('aria-hidden', String(!showEnd));
  }

  function updateHud() {
    const isChallenge = gameMode === 'challenge';
    challengeHudPillEl.classList.toggle('show', isChallenge);

    if (!isChallenge) {
      primaryStatLabelEl.textContent = 'Pontos';
      secondaryStatLabelEl.textContent = 'Recorde';
      scoreEl.textContent = String(Math.floor(score));
      bestEl.textContent = String(bestScore);
    } else {
      const ch = getActiveChallenge();
      const prog = Math.min(ch.target, getChallengeProgressValue());
      primaryStatLabelEl.textContent = 'Pontos';
      secondaryStatLabelEl.textContent = 'Nível';
      scoreEl.textContent = String(Math.floor(score));
      bestEl.textContent = `${ch.level}/${CHALLENGE_LEVELS.length}`;
      challengeLevelLabelEl.textContent = `Nível ${ch.level}`;
      challengeProgressTextEl.textContent = ch.kind === 'survive' ? `${prog}/${ch.target}s` : `${prog}/${ch.target}`;
    }

    const canUsePulse = gameState === 'playing' && pulseCharge >= 100 && pulseActiveTimer <= 0;
    pulseBtn.disabled = !canUsePulse;
    pulseBtn.classList.toggle('ready', canUsePulse);
    pulseBtn.classList.toggle('active', gameState === 'playing' && pulseActiveTimer > 0);

    if (pulseActiveTimer > 0) {
      const pct = Math.max(0, Math.min(100, (pulseActiveTimer / PULSE_DURATION) * 100));
      pulseBarFillEl.style.width = `${pct}%`;
      pulseBarFillEl.classList.add('active');
      pulseStatusEl.textContent = 'ATIVO!';
      pulseStatusEl.className = 'active';
      pulseBtnSubEl.textContent = `${pulseActiveTimer.toFixed(1)}s`;
    } else {
      const pct = Math.max(0, Math.min(100, pulseCharge));
      pulseBarFillEl.style.width = `${pct}%`;
      pulseBarFillEl.classList.remove('active');
      if (pulseCharge >= 100) {
        pulseStatusEl.textContent = 'PRONTO';
        pulseStatusEl.className = 'ready';
        pulseBtnSubEl.textContent = 'ATIVAR';
      } else {
        pulseStatusEl.textContent = `${Math.floor(pct)}%`;
        pulseStatusEl.className = '';
        pulseBtnSubEl.textContent = `${Math.floor(pct)}%`;
      }
    }
  }

  function resetRunState() {
    obstaclePool.releaseAll();
    crystalPool.releaseAll();
    particlePool.releaseAll();
    player.trail.length = 0;

    score = 0;
    elapsedTime = 0;
    crystalCombo = 0;
    crystalsInRun = 0;
    pulseKillsInRun = 0;
    screenShake = 0;
    hitFlash = 0;
    pulseCharge = 45;
    pulseActiveTimer = 0;
    pulseWaveRadius = 0;
    pulseWaveAlpha = 0;
    obstacleSpawnTimer = 0.35;
    crystalSpawnTimer = 0.75;

    player.x = viewWidth * 0.5;
    player.y = viewHeight * 0.76;
    player.tilt = 0;
    player.targetX = player.x;
    player.targetY = player.y;

    pointerState.activeId = null;
    pointerState.secondaryPointers.clear();
    pointerState.hasTarget = false;
    clearKeys();

    lastFrameTime = performance.now();
    updateHud();
  }

  function startGame() {
    sound.ensureContext();
    sound.playClick();
    resetRunState();
    gameState = 'playing';
    updateHud();
    syncOverlays();
  }

  function pauseGame() {
    if (gameState === 'playing') {
      previousStateBeforePause = 'playing';
      gameState = 'paused';
      pointerState.activeId = null;
      pointerState.secondaryPointers.clear();
      clearKeys();
      updateHud();
      syncOverlays();
    }
  }

  function resumeGame() {
    if (gameState === 'paused') {
      sound.ensureContext();
      sound.playClick();
      gameState = previousStateBeforePause;
      clearKeys();
      lastFrameTime = performance.now();
      updateHud();
      syncOverlays();
    }
  }

  function completeChallengeLevel() {
    if (gameState !== 'playing' || gameMode !== 'challenge') return;
    const ch = getActiveChallenge();
    gameState = 'levelclear';
    clearKeys();
    sound.playLevelClear();
    spawnBurst(player.x, player.y, '#38ff9c', 26, 230);

    const hasNextLevel = currentChallengeLevelIndex < CHALLENGE_LEVELS.length - 1;
    if (hasNextLevel) {
      const nextLvlNumber = ch.level + 1;
      if (nextLvlNumber > unlockedChallengeLevel) {
        unlockedChallengeLevel = nextLvlNumber;
        saveUnlockedLevel(unlockedChallengeLevel);
      }
      endBadgeEl.textContent = `Nível ${ch.level} Concluído`;
      endTitleEl.textContent = 'Fase Superada!';
      endSubtitleEl.textContent = `Você cumpriu: ${ch.goalLabel}. O Nível ${nextLvlNumber} agora está liberado!`;
      finalLeftLabelEl.textContent = 'Meta';
      finalRightLabelEl.textContent = 'Próximo';
      finalScoreEl.textContent = `${ch.target}/${ch.target}`;
      finalBestEl.textContent = `Nível ${nextLvlNumber}`;
      retryBtn.textContent = `Ir para Nível ${nextLvlNumber}`;
    } else {
      endBadgeEl.textContent = 'Todos os Níveis Concluídos';
      endTitleEl.textContent = 'Campeão Neon!';
      endSubtitleEl.textContent = 'Você superou todos os desafios disponíveis. Deseja rejogar a campanha?';
      finalLeftLabelEl.textContent = 'Pontos';
      finalRightLabelEl.textContent = 'Níveis';
      finalScoreEl.textContent = String(Math.floor(score));
      finalBestEl.textContent = `${CHALLENGE_LEVELS.length}/${CHALLENGE_LEVELS.length}`;
      retryBtn.textContent = 'Jogar Nível 1';
    }

    newRecordTagEl.classList.remove('show');
    updateHud();
    syncModeMenuUI();
    syncOverlays();
  }

  function triggerGameOver() {
    if (gameState === 'gameover' || gameState === 'levelclear') return;
    gameState = 'gameover';
    clearKeys();
    screenShake = 14;
    hitFlash = 0.45;
    sound.playExplosion();

    spawnBurst(player.x, player.y, '#ff2e93', 28, 260);
    spawnBurst(player.x, player.y, '#2cf5ff', 16, 190);

    const finalPts = Math.floor(score);
    let isNewRecord = false;
    if (gameMode === 'record' && finalPts > bestScore) {
      bestScore = finalPts;
      saveBestScore(bestScore);
      isNewRecord = true;
    }

    endBadgeEl.textContent = 'Nave Destruída';
    endTitleEl.textContent = 'Game Over';
    newRecordTagEl.classList.toggle('show', isNewRecord);

    if (gameMode === 'record') {
      endSubtitleEl.textContent = 'Sua nave foi atingida no Modo Recorde.';
      finalLeftLabelEl.textContent = 'Pontuação';
      finalRightLabelEl.textContent = 'Melhor';
      finalScoreEl.textContent = String(finalPts);
      finalBestEl.textContent = String(bestScore);
      bestEl.textContent = String(bestScore);
      retryBtn.textContent = 'Jogar Novamente';
    } else {
      const ch = getActiveChallenge();
      endSubtitleEl.textContent = `Você precisa concluir o Nível ${ch.level} (${ch.goalLabel}) para avançar.`;
      finalLeftLabelEl.textContent = 'Progresso';
      finalRightLabelEl.textContent = 'Nível Atual';
      finalScoreEl.textContent = `${Math.min(ch.target, getChallengeProgressValue())}/${ch.target}`;
      finalBestEl.textContent = `${ch.level}`;
      retryBtn.textContent = `Tentar Nível ${ch.level} Novamente`;
    }

    updateHud();
    syncOverlays();
  }

  function handleRetryButton() {
    if (gameState === 'levelclear' && gameMode === 'challenge') {
      currentChallengeLevelIndex = currentChallengeLevelIndex < CHALLENGE_LEVELS.length - 1
        ? currentChallengeLevelIndex + 1
        : 0;
      syncModeMenuUI();
    }
    startGame();
  }

  function goToMenu() {
    sound.playClick();
    resetRunState();
    gameState = 'menu';
    updateHud();
    syncModeMenuUI();
    syncOverlays();
  }

  // =========================================================================
  // 8. PARTÍCULAS, OBSTÁCULOS, CRISTAIS E PULSO PROTETOR
  // =========================================================================
  function spawnBurst(x, y, color, count, maxSpeed) {
    for (let i = 0; i < count; i++) {
      const p = particlePool.acquire();
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * maxSpeed;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.size = 2.2 + Math.random() * 3.4;
      p.maxLife = 0.28 + Math.random() * 0.36;
      p.life = p.maxLife;
      p.color = color;
    }
  }

  function spawnObstacle() {
    const obs = obstaclePool.acquire();
    const ch = gameMode === 'challenge' ? getActiveChallenge() : null;
    const speedMult = ch ? ch.speedMult : 1;
    const difficulty = Math.min(elapsedTime / 55, 1.5);
    const roll = Math.random();

    if (roll < 0.55) {
      obs.kind = 'meteor';
      obs.radius = 18 + Math.random() * 13;
      obs.color = '#ff7a33';
      obs.shape = createMeteorShape();
    } else if (roll < 0.85) {
      obs.kind = 'orb';
      obs.radius = 13 + Math.random() * 6;
      obs.color = '#ff2e93';
    } else {
      obs.kind = 'block';
      obs.radius = 18 + Math.random() * 10;
      obs.color = '#ff2e93';
    }

    obs.x = obs.radius + 16 + Math.random() * Math.max(40, viewWidth - (obs.radius + 16) * 2);
    obs.y = -obs.radius - 18;

    const baseSpeed = (165 + difficulty * 170) * (0.85 + Math.random() * 0.45) * speedMult;
    obs.vy = obs.kind === 'orb' ? baseSpeed * 1.18 : baseSpeed;
    obs.vx = obs.kind === 'orb'
      ? ((Math.random() < 0.5 ? -1 : 1) * (50 + Math.random() * 90) * speedMult)
      : ((Math.random() - 0.5) * 42 * speedMult);

    obs.rot = Math.random() * Math.PI * 2;
    obs.rotSpeed = obs.kind === 'orb' ? 0 : ((Math.random() - 0.5) * 3.6);
  }

  function spawnCrystal() {
    const c = crystalPool.acquire();
    const speedMult = gameMode === 'challenge' ? getActiveChallenge().speedMult : 1;
    c.radius = 12;
    c.x = 26 + Math.random() * Math.max(40, viewWidth - 52);
    c.y = -20;
    c.vy = (135 + Math.random() * 65 + Math.min(elapsedTime * 1.4, 95)) * Math.min(1.45, 0.85 + speedMult * 0.2);
    c.phase = Math.random() * Math.PI * 2;
  }

  function activateShieldPulse() {
    if (gameState !== 'playing' || pulseCharge < 100 || pulseActiveTimer > 0) return;

    pulseCharge = 0;
    pulseActiveTimer = PULSE_DURATION;
    pulseWaveRadius = player.radius;
    pulseWaveAlpha = 0.95;
    screenShake = 7;
    sound.playPulseWave();

    spawnBurst(player.x, player.y, '#38ff9c', 22, 240);

    const blastRadius = Math.max(150, Math.min(viewWidth, viewHeight) * 0.36);
    for (let i = obstaclePool.active.length - 1; i >= 0; i--) {
      const obs = obstaclePool.active[i];
      if (Math.hypot(obs.x - player.x, obs.y - player.y) <= blastRadius + obs.radius) {
        spawnBurst(obs.x, obs.y, obs.color, 10, 180);
        score += 25;
        pulseKillsInRun += 1;
        obstaclePool.releaseAt(i);
      }
    }
    updateHud();
  }

  // =========================================================================
  // 9. ATUALIZAÇÃO DA FÍSICA E MECÂNICAS
  // =========================================================================
  function updateBackground(dt) {
    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      s.y += s.speed * dt;
      if (s.y > viewHeight + 6) {
        s.y = -6;
        s.x = Math.random() * viewWidth;
      }
    }
  }

  function updateParticles(dt) {
    for (let i = particlePool.active.length - 1; i >= 0; i--) {
      const p = particlePool.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        particlePool.releaseAt(i);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.15, dt);
      p.vy *= Math.pow(0.15, dt);
    }
  }

  function updatePlaying(dt) {
    elapsedTime += dt;
    score += dt * (14 + Math.min(elapsedTime * 0.45, 25));

    if (pulseActiveTimer > 0) {
      pulseActiveTimer = Math.max(0, pulseActiveTimer - dt);
    } else if (pulseCharge < 100) {
      pulseCharge = Math.min(100, pulseCharge + PULSE_PASSIVE_CHARGE_PER_SEC * dt);
    }

    if (pulseWaveAlpha > 0) {
      pulseWaveRadius += 540 * dt;
      pulseWaveAlpha = Math.max(0, pulseWaveAlpha - 1.9 * dt);
    }

    const prevX = player.x;
    let moveX = 0;
    let moveY = 0;
    if (keys.ArrowLeft || keys.KeyA) moveX -= 1;
    if (keys.ArrowRight || keys.KeyD) moveX += 1;
    if (keys.ArrowUp || keys.KeyW) moveY -= 1;
    if (keys.ArrowDown || keys.KeyS) moveY += 1;

    const margin = player.radius + 14;
    const minY = margin + 96;
    const maxY = viewHeight - margin;
    const minX = margin;
    const maxX = viewWidth - margin;

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      const keyboardSpeed = Math.max(360, viewWidth * 0.85);
      player.x = Math.min(Math.max(player.x + (moveX / len) * keyboardSpeed * dt, minX), maxX);
      player.y = Math.min(Math.max(player.y + (moveY / len) * keyboardSpeed * dt, minY), maxY);
      player.targetX = player.x;
      player.targetY = player.y;
      pointerState.hasTarget = false;
    } else if (pointerState.hasTarget) {
      const followFactor = 1 - Math.exp(-24 * dt);
      const clampedTargetX = Math.min(Math.max(player.targetX, minX), maxX);
      const clampedTargetY = Math.min(Math.max(player.targetY, minY), maxY);
      player.x += (clampedTargetX - player.x) * followFactor;
      player.y += (clampedTargetY - player.y) * followFactor;
    }

    player.x = Math.min(Math.max(player.x, minX), maxX);
    player.y = Math.min(Math.max(player.y, minY), maxY);

    const vxFrame = (player.x - prevX) / Math.max(dt, 0.001);
    const desiredTilt = Math.max(-0.34, Math.min(0.34, vxFrame * 0.00065));
    player.tilt += (desiredTilt - player.tilt) * (1 - Math.exp(-18 * dt));

    player.trail.unshift({ x: player.x, y: player.y, tilt: player.tilt });
    if (player.trail.length > 8) {
      player.trail.pop();
    }

    const ch = gameMode === 'challenge' ? getActiveChallenge() : null;
    const spawnMult = ch ? ch.spawnMult : 1;

    obstacleSpawnTimer -= dt;
    if (obstacleSpawnTimer <= 0) {
      spawnObstacle();
      const interval = Math.max(0.24, (0.78 - elapsedTime * 0.011) / spawnMult);
      obstacleSpawnTimer = interval * (0.75 + Math.random() * 0.5);
    }

    crystalSpawnTimer -= dt;
    if (crystalSpawnTimer <= 0) {
      spawnCrystal();
      crystalSpawnTimer = (ch && ch.kind === 'crystals' ? 0.85 : 1.15) + Math.random() * 0.8;
    }

    for (let i = crystalPool.active.length - 1; i >= 0; i--) {
      const c = crystalPool.active[i];
      c.y += c.vy * dt;
      c.phase += 6 * dt;
      c.x += Math.sin(c.phase) * 28 * dt;

      if (c.y - c.radius > viewHeight + 30) {
        crystalCombo = 0;
        crystalPool.releaseAt(i);
        continue;
      }

      if (Math.hypot(c.x - player.x, c.y - player.y) < c.radius + player.radius + 5) {
        crystalCombo += 1;
        crystalsInRun += 1;
        score += 40 + Math.min(crystalCombo * 10, 60);
        pulseCharge = Math.min(100, pulseCharge + 24);
        sound.playCrystal(crystalCombo);
        spawnBurst(c.x, c.y, '#38ff9c', 12, 160);
        crystalPool.releaseAt(i);
      }
    }

    const shieldActive = pulseActiveTimer > 0;
    for (let i = obstaclePool.active.length - 1; i >= 0; i--) {
      const obs = obstaclePool.active[i];
      obs.x += obs.vx * dt;
      obs.y += obs.vy * dt;
      obs.rot += obs.rotSpeed * dt;

      if (obs.x - obs.radius < 10) {
        obs.x = 10 + obs.radius;
        obs.vx = Math.abs(obs.vx);
      } else if (obs.x + obs.radius > viewWidth - 10) {
        obs.x = viewWidth - 10 - obs.radius;
        obs.vx = -Math.abs(obs.vx);
      }

      if (obs.y - obs.radius > viewHeight + 40) {
        obstaclePool.releaseAt(i);
        continue;
      }

      const dist = Math.hypot(obs.x - player.x, obs.y - player.y);
      if (dist < obs.radius + player.radius - 3) {
        if (shieldActive) {
          score += 30;
          pulseKillsInRun += 1;
          screenShake = Math.max(screenShake, 5);
          sound.playCrystal(2);
          spawnBurst(obs.x, obs.y, '#ffbe2e', 14, 190);
          obstaclePool.releaseAt(i);
        } else {
          triggerGameOver();
          return;
        }
      }
    }

    if (screenShake > 0) screenShake = Math.max(0, screenShake - 36 * dt);
    if (hitFlash > 0) hitFlash = Math.max(0, hitFlash - 1.4 * dt);

    if (gameMode === 'challenge' && ch && getChallengeProgressValue() >= ch.target) {
      completeChallengeLevel();
      return;
    }

    updateHud();
  }

  // =========================================================================
  // 10. RENDERIZAÇÃO NO CANVAS 2D
  // =========================================================================
  function drawShip(x, y, r, tilt, timeSec, hasShield) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    const flameLen = r * (0.72 + Math.sin(timeSec * 36) * 0.22);
    const flameGrad = ctx.createLinearGradient(0, r * 0.65, 0, r * 0.65 + flameLen);
    flameGrad.addColorStop(0, '#ffffff');
    flameGrad.addColorStop(0.35, '#2cf5ff');
    flameGrad.addColorStop(1, 'rgba(44, 245, 255, 0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, r * 0.65);
    ctx.lineTo(0, r * 0.65 + flameLen);
    ctx.lineTo(r * 0.34, r * 0.65);
    ctx.closePath();
    ctx.fill();

    if (hasShield) {
      const shieldRadius = r + 11 + Math.sin(timeSec * 18) * 2.5;
      ctx.strokeStyle = 'rgba(255, 190, 46, 0.92)';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#ffbe2e';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(0, 0, shieldRadius, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = '#2cf5ff';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#13274c';
    ctx.strokeStyle = '#2cf5ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.15);
    ctx.lineTo(-r * 1.15, r * 0.78);
    ctx.lineTo(-r * 0.35, r * 0.62);
    ctx.lineTo(r * 0.35, r * 0.62);
    ctx.lineTo(r * 1.15, r * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1b3b6f';
    ctx.strokeStyle = '#9cfaff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.18);
    ctx.lineTo(r * 0.56, r * 0.66);
    ctx.lineTo(0, r * 0.44);
    ctx.lineTo(-r * 0.56, r * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#2cf5ff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.18, r * 0.2, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawMeteor(obs) {
    ctx.save();
    ctx.translate(obs.x, obs.y);

    const tailGrad = ctx.createLinearGradient(0, -obs.radius * 0.4, 0, -obs.radius * 2.3);
    tailGrad.addColorStop(0, 'rgba(255, 122, 51, 0.34)');
    tailGrad.addColorStop(1, 'rgba(255, 46, 147, 0)');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(-obs.radius * 0.65, -obs.radius * 0.35);
    ctx.lineTo(0, -obs.radius * 2.25);
    ctx.lineTo(obs.radius * 0.65, -obs.radius * 0.35);
    ctx.closePath();
    ctx.fill();

    ctx.rotate(obs.rot);

    const bodyGrad = ctx.createRadialGradient(
      -obs.radius * 0.25,
      -obs.radius * 0.25,
      obs.radius * 0.1,
      0,
      0,
      obs.radius * 1.15
    );
    bodyGrad.addColorStop(0, '#5a2b2d');
    bodyGrad.addColorStop(0.65, '#2b1526');
    bodyGrad.addColorStop(1, '#160b18');

    ctx.shadowColor = '#ff6b2b';
    ctx.shadowBlur = 16;
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#ff8533';
    ctx.lineWidth = 2.4;

    const verts = obs.shape.vertices;
    ctx.beginPath();
    for (let i = 0; i < verts.length; i++) {
      const vx = verts[i].x * obs.radius;
      const vy = verts[i].y * obs.radius;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    for (let i = 0; i < obs.shape.craters.length; i++) {
      const cr = obs.shape.craters[i];
      const cx = cr.x * obs.radius;
      const cy = cr.y * obs.radius;
      const crR = cr.r * obs.radius;

      ctx.fillStyle = 'rgba(10, 6, 14, 0.68)';
      ctx.beginPath();
      ctx.arc(cx, cy, crR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 155, 82, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, crR, Math.PI * 0.9, Math.PI * 1.9);
      ctx.stroke();
    }

    ctx.restore();
  }

  function render() {
    ctx.save();

    if (screenShake > 0.2) {
      ctx.translate((Math.random() - 0.5) * screenShake, (Math.random() - 0.5) * screenShake);
    }

    ctx.fillStyle = '#070913';
    ctx.fillRect(-20, -20, viewWidth + 40, viewHeight + 40);

    ctx.strokeStyle = 'rgba(44, 245, 255, 0.045)';
    ctx.lineWidth = 1;
    const gridStep = 48;
    const gridOffset = (elapsedTime * 36) % gridStep;
    for (let x = 0; x <= viewWidth; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, viewHeight);
      ctx.stroke();
    }
    for (let y = gridOffset - gridStep; y <= viewHeight + gridStep; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(viewWidth, y);
      ctx.stroke();
    }

    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      ctx.fillStyle = `rgba(195, 225, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < crystalPool.active.length; i++) {
      const c = crystalPool.active[i];
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(Math.sin(c.phase) * 0.35);
      ctx.shadowColor = '#38ff9c';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#38ff9c';
      ctx.beginPath();
      ctx.moveTo(0, -c.radius);
      ctx.lineTo(c.radius * 0.82, 0);
      ctx.lineTo(0, c.radius);
      ctx.lineTo(-c.radius * 0.82, 0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#eafff3';
      ctx.beginPath();
      ctx.arc(0, 0, c.radius * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = 0; i < obstaclePool.active.length; i++) {
      const obs = obstaclePool.active[i];
      if (obs.kind === 'meteor') {
        drawMeteor(obs);
        continue;
      }

      ctx.save();
      ctx.translate(obs.x, obs.y);
      ctx.rotate(obs.rot);
      ctx.shadowColor = obs.color;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = obs.color;
      ctx.lineWidth = 2.6;
      ctx.fillStyle = 'rgba(255, 46, 147, 0.16)';

      if (obs.kind === 'orb') {
        ctx.beginPath();
        ctx.arc(0, 0, obs.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 190, 46, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, obs.radius * 0.68, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, obs.radius * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const half = obs.radius * 0.88;
        ctx.beginPath();
        ctx.roundRect(-half, -half, half * 2, half * 2, 6);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    if (pulseWaveAlpha > 0.01) {
      ctx.save();
      ctx.strokeStyle = `rgba(56, 255, 156, ${pulseWaveAlpha})`;
      ctx.lineWidth = 4;
      ctx.shadowColor = '#38ff9c';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(player.x, player.y, pulseWaveRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = player.trail.length - 1; i >= 0; i--) {
      const t = player.trail[i];
      const ratio = 1 - i / player.trail.length;
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.tilt || 0);
      ctx.fillStyle = `rgba(44, 245, 255, ${ratio * 0.14})`;
      ctx.beginPath();
      ctx.moveTo(0, -player.radius * 0.9);
      ctx.lineTo(player.radius * 0.65, player.radius * 0.65);
      ctx.lineTo(-player.radius * 0.65, player.radius * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (gameState !== 'gameover') {
      drawShip(player.x, player.y, player.radius, player.tilt, elapsedTime, pulseActiveTimer > 0);
    }

    for (let i = 0; i < particlePool.active.length; i++) {
      const p = particlePool.active[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha + 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (hitFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 46, 147, ${hitFlash * 0.35})`;
      ctx.fillRect(0, 0, viewWidth, viewHeight);
    }

    ctx.restore();
  }

  // =========================================================================
  // 11. LOOP PRINCIPAL E EVENTOS
  // =========================================================================
  let lastFrameTime = performance.now();
  const MAX_DELTA_TIME = 0.05;

  function gameLoop(now) {
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DELTA_TIME);

    if (gameState !== 'paused') {
      updateBackground(dt);
      updateParticles(dt);
      if (gameState === 'playing') {
        updatePlaying(dt);
      }
    }

    render();
    requestAnimationFrame(gameLoop);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (gameState !== 'playing') return;
    sound.ensureContext();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {}

    if (pointerState.activeId === null) {
      pointerState.activeId = e.pointerId;
      pointerState.hasTarget = true;
      const rect = canvas.getBoundingClientRect();
      player.targetX = e.clientX - rect.left;
      player.targetY = e.clientY - rect.top - 26;
    } else {
      pointerState.secondaryPointers.add(e.pointerId);
      activateShieldPulse();
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (gameState !== 'playing') return;
    if (e.pointerId !== pointerState.activeId) return;
    const rect = canvas.getBoundingClientRect();
    player.targetX = e.clientX - rect.left;
    player.targetY = e.clientY - rect.top - 26;
    pointerState.hasTarget = true;
  });

  function releasePointer(e) {
    if (e.pointerId === pointerState.activeId) {
      pointerState.activeId = null;
    }
    pointerState.secondaryPointers.delete(e.pointerId);
  }

  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);

  window.addEventListener('keydown', (e) => {
    if (e.code in keys) keys[e.code] = true;
    if (e.code === 'Space') {
      if (gameState === 'playing') {
        e.preventDefault();
        activateShieldPulse();
      }
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (gameState === 'playing') pauseGame();
      else if (gameState === 'paused') resumeGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code in keys) keys[e.code] = false;
  });

  pulseBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });

  pulseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.ensureContext();
    activateShieldPulse();
  });

  modeRecordBtn.addEventListener('click', () => setMode('record'));
  modeChallengeBtn.addEventListener('click', () => setMode('challenge'));
  startBtn.addEventListener('click', startGame);
  resumeBtn.addEventListener('click', resumeGame);
  restartFromPauseBtn.addEventListener('click', startGame);
  retryBtn.addEventListener('click', handleRetryButton);
  menuBtn.addEventListener('click', goToMenu);
  pauseBtn.addEventListener('click', () => {
    if (gameState === 'playing') pauseGame();
    else if (gameState === 'paused') resumeGame();
  });

  soundBtn.addEventListener('click', () => {
    sound.toggleMute();
    renderSoundButton();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && gameState === 'playing') pauseGame();
  });

  window.addEventListener('blur', () => {
    clearKeys();
    if (gameState === 'playing') pauseGame();
  });

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => {
    setTimeout(resizeCanvas, 80);
  });

  loadProgress();
  renderSoundButton();
  resizeCanvas();
  resetRunState();
  syncModeMenuUI();
  syncOverlays();
  requestAnimationFrame(gameLoop);
})();