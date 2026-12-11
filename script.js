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

  // Opcional: informe o endpoint do seu servidor/API de ranking caso queira persistência em nuvem compartilhada.
  // Quando vazio, o ranking sincroniza localmente e mantém estrutura pronta para HTTP GET/POST.
  const LEADERBOARD_API_URL = '';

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

    playCoin() {
      this.playTone('sine', 880, 1320, 0.09, 0.1);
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
  // 3. IDIOMAS, CATÁLOGO COMPLETO DE PAÍSES, DIFICULDADE, LOJA E TRILHA
  // =========================================================================
  const PT_BASE_LOCALE = {
    code: 'pt',
    nativeName: '🇧🇷 Português',
    difficultyLabel: 'Dificuldade',
    settingsBtn: 'Configurações',
    settingsTitle: 'Configurações do Jogo',
    settingsSubtitle: 'Personalize apelido, idioma, país e efeitos da partida.',
    nicknameLabel: 'Apelido do piloto',
    nicknamePlaceholder: 'Ex: AstroBR',
    languageLabel: 'Idioma',
    countryLabel: 'País de origem',
    soundEffectsLabel: 'Efeitos sonoros',
    screenShakeLabel: 'Tremor de tela (impactos)',
    enabledLabel: 'Ativado',
    disabledLabel: 'Desativado',
    closeSettingsBtn: 'Concluir',
    leaderboardTitle: 'Ranking Online',
    leaderboardBtn: 'Ranking Online',
    shopBtn: 'Loja de Melhorias',
    shopTitle: 'Loja Espacial',
    shopSubtitle: 'Use suas moedas para melhorar a nave e desbloquear visuais.',
    buyBtn: 'Comprar',
    equipBtn: 'Equipar',
    equippedBtn: 'Equipado',
    maxLevelBtn: 'Máximo',
    insufficientCoinsLabel: 'Moedas insuficientes',
    coinsLabel: 'Moedas',
    nationalTab: (countryLabel) => `Nacional (${countryLabel})`,
    internationalTab: 'Internacional',
    rankingEmpty: 'Nenhum jogador registrado neste ranking ainda.',
    modeRecordBtn: 'Modo Recorde',
    modeChallengeBtn: 'Modo Desafios',
    playBtn: 'Jogar',
    startChallengeBtn: (lvl) => `Iniciar Nível ${lvl}`,
    pauseTitle: 'Jogo Pausado',
    resumeBtn: 'Continuar',
    restartBtn: 'Reiniciar',
    menuBtn: 'Menu Principal',
    recordDesc: 'Modo Recorde: pilote sua nave, colete moedas, sobreviva e bata seu maior recorde.',
    challengeDesc: (lvl, tier, nextLvl) =>
      `Trilha Infinita: você está no Nível ${lvl} (Patamar ${tier}). A dificuldade sobe a partir do Nível ${nextLvl}!`,
    menuLevelTitle: (lvl, name, tier) => `Nível ${lvl}: ${name} • Patamar ${tier}`,
    menuLevelGoal: (goal) => `Objetivo: ${goal}`,
    pointsStat: 'Pontos',
    recordStat: 'Recorde',
    tierStat: 'Patamar',
    levelPrefix: 'Nível',
    pulseActive: 'ATIVO!',
    pulseReady: 'PRONTO',
    pulseActivate: 'ATIVAR',
    soundOn: 'Ativar som',
    soundOff: 'Silenciar som',
    levelClearedBadge: (lvl) => `Nível ${lvl} Concluído`,
    tierUnlockedTitle: (tier) => `Patamar ${tier} Liberado!`,
    levelClearedTitle: 'Fase Superada!',
    tierUnlockedSub: (nextLvl, nextTier) =>
      `Você completou 5 níveis! No Nível ${nextLvl}, a velocidade e densidade aumentam para o Patamar ${nextTier}.`,
    levelClearedSub: (goal, nextLvl) => `Você cumpriu: ${goal}. Avance para o Nível ${nextLvl}!`,
    goalLabel: 'Meta',
    nextLabel: 'Próximo',
    nextLevelBtn: (nextLvl) => `Ir para Nível ${nextLvl}`,
    shipDestroyedBadge: 'Nave Destruída',
    gameOverTitle: 'Game Over',
    gameOverRecordSub: (diffLabel, countryLabel) =>
      `Nave atingida no Modo Recorde (${diffLabel}) • ${countryLabel}.`,
    gameOverChallengeSub: (lvl, goal, tier) =>
      `Conclua o Nível ${lvl} (${goal}) no Patamar ${tier} para avançar.`,
    scoreLabel: 'Pontuação',
    bestLabel: 'Melhor',
    progressLabel: 'Progresso',
    currentLevelLabel: 'Nível Atual',
    retryBtn: 'Jogar Novamente',
    retryChallengeBtn: (lvl) => `Tentar Nível ${lvl} Novamente`,
    shopItems: {
      capacitor: {
        name: 'Capacitor Inicial',
        desc: '+15% de carga inicial no Pulso por nível'
      },
      dynamo: {
        name: 'Dínamo de Cristais',
        desc: '+20% de carga extra ao coletar cristais verdes'
      },
      magnet: {
        name: 'Ímã Orbital',
        desc: 'Atrai moedas e cristais próximos com maior alcance'
      },
      goldCore: {
        name: 'Núcleo Solar Dourado',
        desc: 'Visual exclusivo dourado e ciano para a sua nave'
      }
    },
    difficulties: {
      easy: { label: 'Fácil', summary: 'Obstáculos mais lentos e intervalos maiores para aquecer.' },
      normal: { label: 'Normal', summary: 'Ritmo equilibrado com pressão crescente.' },
      hard: { label: 'Difícil', summary: 'Ameaças rápidas, enxames densos e bônus de pontos.' },
      extreme: { label: 'Extremo', summary: 'Velocidade máxima, chuva constante e maior multiplicador.' }
    },
    challenges: {
      crystals: {
        name: 'Coleta Orbital',
        swarmName: 'Enxame de Cristais',
        goal: (target) => `Colete ${target} cristais verdes`
      },
      survive: {
        name: 'Sobrevivência Cronometrada',
        goal: (target) => `Sobreviva por ${target} segundos`
      },
      pulseKills: {
        name: 'Varredura EMP',
        goal: (target) => `Destrua ${target} ameaças usando o Pulso`
      },
      score: {
        name: 'Tempestade de Pontos',
        goal: (target) => `Alcance ${target} pontos neste nível`
      }
    }
  };

  function makeLocalizedLocale(overrides) {
    return {
      ...PT_BASE_LOCALE,
      ...overrides,
      shopItems: {
        ...PT_BASE_LOCALE.shopItems,
        ...(overrides.shopItems || {})
      },
      difficulties: {
        ...PT_BASE_LOCALE.difficulties,
        ...(overrides.difficulties || {})
      },
      challenges: {
        ...PT_BASE_LOCALE.challenges,
        ...(overrides.challenges || {})
      }
    };
  }

  const LANGUAGES = {
    pt: PT_BASE_LOCALE,
    en: makeLocalizedLocale({
      code: 'en',
      nativeName: '🇺🇸 English',
      difficultyLabel: 'Difficulty',
      settingsBtn: 'Settings',
      settingsTitle: 'Game Settings',
      settingsSubtitle: 'Customize nickname, language, country, and match effects.',
      nicknameLabel: 'Pilot nickname',
      nicknamePlaceholder: 'Ex: AstroUS',
      languageLabel: 'Language',
      countryLabel: 'Country of origin',
      soundEffectsLabel: 'Sound effects',
      screenShakeLabel: 'Screen shake (impacts)',
      enabledLabel: 'Enabled',
      disabledLabel: 'Disabled',
      closeSettingsBtn: 'Done',
      leaderboardTitle: 'Online Leaderboard',
      leaderboardBtn: 'Online Leaderboard',
      shopBtn: 'Upgrade Shop',
      shopTitle: 'Space Shop',
      shopSubtitle: 'Spend your coins to upgrade your ship and unlock skins.',
      buyBtn: 'Buy',
      equipBtn: 'Equip',
      equippedBtn: 'Equipped',
      maxLevelBtn: 'Max',
      insufficientCoinsLabel: 'Not enough coins',
      coinsLabel: 'Coins',
      nationalTab: (countryLabel) => `National (${countryLabel})`,
      internationalTab: 'International',
      rankingEmpty: 'No players recorded in this leaderboard yet.',
      modeRecordBtn: 'Record Mode',
      modeChallengeBtn: 'Challenge Mode',
      playBtn: 'Play',
      startChallengeBtn: (lvl) => `Start Level ${lvl}`,
      pauseTitle: 'Game Paused',
      resumeBtn: 'Resume',
      restartBtn: 'Restart',
      menuBtn: 'Main Menu',
      recordDesc: 'Record Mode: pilot your ship, collect coins, survive, and beat your high score.',
      challengeDesc: (lvl, tier, nextLvl) =>
        `Endless Trail: you are at Level ${lvl} (Tier ${tier}). Difficulty increases starting at Level ${nextLvl}!`,
      menuLevelTitle: (lvl, name, tier) => `Level ${lvl}: ${name} • Tier ${tier}`,
      menuLevelGoal: (goal) => `Goal: ${goal}`,
      pointsStat: 'Score',
      recordStat: 'Best',
      tierStat: 'Tier',
      levelPrefix: 'Level',
      pulseActive: 'ACTIVE!',
      pulseReady: 'READY',
      pulseActivate: 'ACTIVATE',
      soundOn: 'Unmute sound',
      soundOff: 'Mute sound',
      levelClearedBadge: (lvl) => `Level ${lvl} Cleared`,
      tierUnlockedTitle: (tier) => `Tier ${tier} Unlocked!`,
      levelClearedTitle: 'Stage Cleared!',
      tierUnlockedSub: (nextLvl, nextTier) =>
        `You completed 5 levels! In Level ${nextLvl}, speed and density increase to Tier ${nextTier}.`,
      levelClearedSub: (goal, nextLvl) => `You completed: ${goal}. Advance to Level ${nextLvl}!`,
      goalLabel: 'Goal',
      nextLabel: 'Next',
      nextLevelBtn: (nextLvl) => `Go to Level ${nextLvl}`,
      shipDestroyedBadge: 'Ship Destroyed',
      gameOverTitle: 'Game Over',
      gameOverRecordSub: (diffLabel, countryLabel) =>
        `Ship hit in Record Mode (${diffLabel}) • ${countryLabel}.`,
      gameOverChallengeSub: (lvl, goal, tier) =>
        `Clear Level ${lvl} (${goal}) in Tier ${tier} to advance.`,
      scoreLabel: 'Score',
      bestLabel: 'Best',
      progressLabel: 'Progress',
      currentLevelLabel: 'Current Level',
      retryBtn: 'Play Again',
      retryChallengeBtn: (lvl) => `Retry Level ${lvl}`,
      shopItems: {
        capacitor: {
          name: 'Starter Capacitor',
          desc: '+15% starting Pulse charge per level'
        },
        dynamo: {
          name: 'Crystal Dynamo',
          desc: '+20% extra charge when collecting green crystals'
        },
        magnet: {
          name: 'Orbital Magnet',
          desc: 'Pulls nearby coins and crystals from farther away'
        },
        goldCore: {
          name: 'Golden Solar Core',
          desc: 'Exclusive gold and cyan ship appearance'
        }
      },
      difficulties: {
        easy: { label: 'Easy', summary: 'Slower hazards and wider intervals to warm up.' },
        normal: { label: 'Normal', summary: 'Balanced pace with rising pressure.' },
        hard: { label: 'Hard', summary: 'Fast hazards, dense swarms, and bonus points.' },
        extreme: { label: 'Extreme', summary: 'Max speed, relentless rain, and highest score multiplier.' }
      },
      challenges: {
        crystals: {
          name: 'Orbital Collection',
          swarmName: 'Crystal Swarm',
          goal: (target) => `Collect ${target} green crystals`
        },
        survive: {
          name: 'Timed Survival',
          goal: (target) => `Survive for ${target} seconds`
        },
        pulseKills: {
          name: 'EMP Sweep',
          goal: (target) => `Destroy ${target} hazards with Pulse`
        },
        score: {
          name: 'Score Storm',
          goal: (target) => `Reach ${target} points in this level`
        }
      }
    }),
    es: makeLocalizedLocale({
      code: 'es',
      nativeName: '🇪🇸 Español',
      difficultyLabel: 'Dificultad',
      settingsBtn: 'Configuración',
      settingsTitle: 'Configuración del Juego',
      settingsSubtitle: 'Personaliza apodo, idioma, país y efectos de la partida.',
      nicknameLabel: 'Apodo del piloto',
      nicknamePlaceholder: 'Ej: AstroES',
      languageLabel: 'Idioma',
      countryLabel: 'País de origen',
      soundEffectsLabel: 'Efectos de sonido',
      screenShakeLabel: 'Vibración de pantalla',
      enabledLabel: 'Activado',
      disabledLabel: 'Desactivado',
      closeSettingsBtn: 'Listo',
      leaderboardTitle: 'Ranking Online',
      leaderboardBtn: 'Ranking Online',
      shopBtn: 'Tienda de Mejoras',
      shopTitle: 'Tienda Espacial',
      shopSubtitle: 'Usa tus monedas para mejorar la nave y desbloquear aspectos.',
      buyBtn: 'Comprar',
      equipBtn: 'Equipar',
      equippedBtn: 'Equipado',
      maxLevelBtn: 'Máximo',
      insufficientCoinsLabel: 'Monedas insuficientes',
      coinsLabel: 'Monedas',
      nationalTab: (countryLabel) => `Nacional (${countryLabel})`,
      internationalTab: 'Internacional',
      rankingEmpty: 'Aún no hay jugadores en este ranking.',
      modeRecordBtn: 'Modo Récord',
      modeChallengeBtn: 'Modo Desafíos',
      playBtn: 'Jugar',
      startChallengeBtn: (lvl) => `Iniciar Nivel ${lvl}`,
      pauseTitle: 'Juego Pausado',
      resumeBtn: 'Continuar',
      restartBtn: 'Reiniciar',
      menuBtn: 'Menú Principal',
      recordDesc: 'Modo Récord: pilota tu nave, recoge monedas, sobrevive y supera tu mejor puntuación.',
      challengeDesc: (lvl, tier, nextLvl) =>
        `Ruta Infinita: estás en el Nivel ${lvl} (Sector ${tier}). ¡La dificultad sube desde el Nivel ${nextLvl}!`,
      menuLevelTitle: (lvl, name, tier) => `Nivel ${lvl}: ${name} • Sector ${tier}`,
      menuLevelGoal: (goal) => `Objetivo: ${goal}`,
      pointsStat: 'Puntos',
      recordStat: 'Récord',
      tierStat: 'Sector',
      levelPrefix: 'Nivel',
      pulseActive: '¡ACTIVO!',
      pulseReady: 'LISTO',
      pulseActivate: 'ACTIVAR',
      soundOn: 'Activar sonido',
      soundOff: 'Silenciar sonido',
      levelClearedBadge: (lvl) => `Nivel ${lvl} Completado`,
      tierUnlockedTitle: (tier) => `¡Sector ${tier} Desbloqueado!`,
      levelClearedTitle: '¡Fase Superada!',
      tierUnlockedSub: (nextLvl, nextTier) =>
        `¡Completaste 5 niveles! En el Nivel ${nextLvl}, la velocidad y densidad suben al Sector ${nextTier}.`,
      levelClearedSub: (goal, nextLvl) => `Cumpliste: ${goal}. ¡Avanza al Nivel ${nextLvl}!`,
      goalLabel: 'Meta',
      nextLabel: 'Siguiente',
      nextLevelBtn: (nextLvl) => `Ir al Nivel ${nextLvl}`,
      shipDestroyedBadge: 'Nave Destruida',
      gameOverTitle: 'Game Over',
      gameOverRecordSub: (diffLabel, countryLabel) =>
        `Nave golpeada en Modo Récord (${diffLabel}) • ${countryLabel}.`,
      gameOverChallengeSub: (lvl, goal, tier) =>
        `Completa el Nivel ${lvl} (${goal}) en el Sector ${tier} para avanzar.`,
      scoreLabel: 'Puntuación',
      bestLabel: 'Mejor',
      progressLabel: 'Progreso',
      currentLevelLabel: 'Nivel Actual',
      retryBtn: 'Jugar de Nuevo',
      retryChallengeBtn: (lvl) => `Reintentar Nivel ${lvl}`,
      shopItems: {
        capacitor: {
          name: 'Capacitor Inicial',
          desc: '+15% de carga inicial en el Pulso por nivel'
        },
        dynamo: {
          name: 'Dínamo de Cristales',
          desc: '+20% de carga extra al recoger cristales verdes'
        },
        magnet: {
          name: 'Imán Orbital',
          desc: 'Atrae monedas y cristales cercanos a mayor distancia'
        },
        goldCore: {
          name: 'Núcleo Solar Dorado',
          desc: 'Aspecto exclusivo dorado y cian para tu nave'
        }
      },
      difficulties: {
        easy: { label: 'Fácil', summary: 'Obstáculos más lentos y mayores intervalos para calentar.' },
        normal: { label: 'Normal', summary: 'Ritmo equilibrado con presión creciente.' },
        hard: { label: 'Difícil', summary: 'Amenazas rápidas, enjambres densos y puntos extra.' },
        extreme: { label: 'Extremo', summary: 'Velocidad máxima, lluvia constante y mayor multiplicador.' }
      },
      challenges: {
        crystals: {
          name: 'Recolección Orbital',
          swarmName: 'Enjambre de Cristales',
          goal: (target) => `Recoge ${target} cristales verdes`
        },
        survive: {
          name: 'Supervivencia Cronometrada',
          goal: (target) => `Sobrevive durante ${target} segundos`
        },
        pulseKills: {
          name: 'Barrido EMP',
          goal: (target) => `Destruye ${target} amenazas con el Pulso`
        },
        score: {
          name: 'Tormenta de Puntos',
          goal: (target) => `Alcanza ${target} puntos en este nivel`
        }
      }
    }),
    fr: makeLocalizedLocale({
      code: 'fr',
      nativeName: '🇫🇷 Français',
      shopBtn: 'Boutique',
      shopTitle: 'Boutique Spatiale',
      coinsLabel: 'Pièces',
      buyBtn: 'Acheter',
      equipBtn: 'Équiper',
      equippedBtn: 'Équipé'
    }),
    de: makeLocalizedLocale({
      code: 'de',
      nativeName: '🇩🇪 Deutsch',
      shopBtn: 'Shop',
      shopTitle: 'Weltraum-Shop',
      coinsLabel: 'Münzen',
      buyBtn: 'Kaufen',
      equipBtn: 'Ausrüsten',
      equippedBtn: 'Ausgerüstet'
    }),
    it: makeLocalizedLocale({
      code: 'it',
      nativeName: '🇮🇹 Italiano',
      shopBtn: 'Negozio',
      shopTitle: 'Negozio Spaziale',
      coinsLabel: 'Monete',
      buyBtn: 'Compra',
      equipBtn: 'Equipaggia',
      equippedBtn: 'Equipaggiato'
    }),
    ja: makeLocalizedLocale({
      code: 'ja',
      nativeName: '🇯🇵 日本語',
      shopBtn: 'ショップ',
      shopTitle: 'スペースショップ',
      coinsLabel: 'コイン',
      buyBtn: '購入',
      equipBtn: '装備',
      equippedBtn: '装備中'
    }),
    ko: makeLocalizedLocale({
      code: 'ko',
      nativeName: '🇰🇷 한국어',
      shopBtn: '상점',
      shopTitle: '우주 상점',
      coinsLabel: '코인',
      buyBtn: '구매',
      equipBtn: '장착',
      equippedBtn: '장착됨'
    }),
    ru: makeLocalizedLocale({
      code: 'ru',
      nativeName: '🇷🇺 Русский',
      shopBtn: 'Магазин',
      shopTitle: 'Космический магазин',
      coinsLabel: 'Монеты',
      buyBtn: 'Купить',
      equipBtn: 'Надеть',
      equippedBtn: 'Надето'
    }),
    zh: makeLocalizedLocale({
      code: 'zh',
      nativeName: '🇨🇳 中文',
      shopBtn: '商店',
      shopTitle: '星际商店',
      coinsLabel: '金币',
      buyBtn: '购买',
      equipBtn: '装备',
      equippedBtn: '已装备'
    }),
    ar: makeLocalizedLocale({ code: 'ar', nativeName: '🇸🇦 العربية' }),
    hi: makeLocalizedLocale({ code: 'hi', nativeName: '🇮🇳 हिन्दी' }),
    tr: makeLocalizedLocale({ code: 'tr', nativeName: '🇹🇷 Türkçe' }),
    pl: makeLocalizedLocale({ code: 'pl', nativeName: '🇵🇱 Polski' }),
    nl: makeLocalizedLocale({ code: 'nl', nativeName: '🇳🇱 Nederlands' }),
    sv: makeLocalizedLocale({ code: 'sv', nativeName: '🇸🇪 Svenska' }),
    no: makeLocalizedLocale({ code: 'no', nativeName: '🇳🇴 Norsk' }),
    da: makeLocalizedLocale({ code: 'da', nativeName: '🇩🇰 Dansk' }),
    fi: makeLocalizedLocale({ code: 'fi', nativeName: '🇫🇮 Suomi' }),
    el: makeLocalizedLocale({ code: 'el', nativeName: '🇬🇷 Ελληνικά' }),
    cs: makeLocalizedLocale({ code: 'cs', nativeName: '🇨🇿 Čeština' }),
    ro: makeLocalizedLocale({ code: 'ro', nativeName: '🇷🇴 Română' }),
    hu: makeLocalizedLocale({ code: 'hu', nativeName: '🇭🇺 Magyar' }),
    uk: makeLocalizedLocale({ code: 'uk', nativeName: '🇺🇦 Українська' })
  };

  const LANGUAGE_CODES = Object.keys(LANGUAGES);

  // Lista completa de países e territórios (ISO 3166-1 + bandeira + nomes em PT/EN/ES)
  const COUNTRY_CATALOG = [
    { code: 'AF', flag: '🇦🇫', pt: 'Afeganistão', en: 'Afghanistan', es: 'Afganistán' },
    { code: 'ZA', flag: '🇿🇦', pt: 'África do Sul', en: 'South Africa', es: 'Sudáfrica' },
    { code: 'AL', flag: '🇦🇱', pt: 'Albânia', en: 'Albania', es: 'Albania' },
    { code: 'DE', flag: '🇩🇪', pt: 'Alemanha', en: 'Germany', es: 'Alemania' },
    { code: 'AD', flag: '🇦🇩', pt: 'Andorra', en: 'Andorra', es: 'Andorra' },
    { code: 'AO', flag: '🇦🇴', pt: 'Angola', en: 'Angola', es: 'Angola' },
    { code: 'AG', flag: '🇦🇬', pt: 'Antígua e Barbuda', en: 'Antigua and Barbuda', es: 'Antigua y Barbuda' },
    { code: 'SA', flag: '🇸🇦', pt: 'Arábia Saudita', en: 'Saudi Arabia', es: 'Arabia Saudita' },
    { code: 'DZ', flag: '🇩🇿', pt: 'Argélia', en: 'Algeria', es: 'Argelia' },
    { code: 'AR', flag: '🇦🇷', pt: 'Argentina', en: 'Argentina', es: 'Argentina' },
    { code: 'AM', flag: '🇦🇲', pt: 'Armênia', en: 'Armenia', es: 'Armenia' },
    { code: 'AU', flag: '🇦🇺', pt: 'Austrália', en: 'Australia', es: 'Australia' },
    { code: 'AT', flag: '🇦🇹', pt: 'Áustria', en: 'Austria', es: 'Austria' },
    { code: 'AZ', flag: '🇦🇿', pt: 'Azerbaijão', en: 'Azerbaijan', es: 'Azerbaiyán' },
    { code: 'BS', flag: '🇧🇸', pt: 'Bahamas', en: 'Bahamas', es: 'Bahamas' },
    { code: 'BH', flag: '🇧🇭', pt: 'Bahrein', en: 'Bahrain', es: 'Baréin' },
    { code: 'BD', flag: '🇧🇩', pt: 'Bangladesh', en: 'Bangladesh', es: 'Bangladés' },
    { code: 'BB', flag: '🇧🇧', pt: 'Barbados', en: 'Barbados', es: 'Barbados' },
    { code: 'BY', flag: '🇧🇾', pt: 'Belarus', en: 'Belarus', es: 'Bielorrusia' },
    { code: 'BE', flag: '🇧🇪', pt: 'Bélgica', en: 'Belgium', es: 'Bélgica' },
    { code: 'BZ', flag: '🇧🇿', pt: 'Belize', en: 'Belize', es: 'Belice' },
    { code: 'BJ', flag: '🇧🇯', pt: 'Benin', en: 'Benin', es: 'Benín' },
    { code: 'BO', flag: '🇧🇴', pt: 'Bolívia', en: 'Bolivia', es: 'Bolivia' },
    { code: 'BA', flag: '🇧🇦', pt: 'Bósnia e Herzegovina', en: 'Bosnia and Herzegovina', es: 'Bosnia y Herzegovina' },
    { code: 'BW', flag: '🇧🇼', pt: 'Botsuana', en: 'Botswana', es: 'Botsuana' },
    { code: 'BR', flag: '🇧🇷', pt: 'Brasil', en: 'Brazil', es: 'Brasil' },
    { code: 'BN', flag: '🇧🇳', pt: 'Brunei', en: 'Brunei', es: 'Brunéi' },
    { code: 'BG', flag: '🇧🇬', pt: 'Bulgária', en: 'Bulgaria', es: 'Bulgaria' },
    { code: 'BF', flag: '🇧🇫', pt: 'Burkina Faso', en: 'Burkina Faso', es: 'Burkina Faso' },
    { code: 'BI', flag: '🇧🇮', pt: 'Burundi', en: 'Burundi', es: 'Burundi' },
    { code: 'BT', flag: '🇧🇹', pt: 'Butão', en: 'Bhutan', es: 'Bután' },
    { code: 'CV', flag: '🇨🇻', pt: 'Cabo Verde', en: 'Cabo Verde', es: 'Cabo Verde' },
    { code: 'CM', flag: '🇨🇲', pt: 'Camarões', en: 'Cameroon', es: 'Camerún' },
    { code: 'KH', flag: '🇰🇭', pt: 'Camboja', en: 'Cambodia', es: 'Camboya' },
    { code: 'CA', flag: '🇨🇦', pt: 'Canadá', en: 'Canada', es: 'Canadá' },
    { code: 'QA', flag: '🇶🇦', pt: 'Catar', en: 'Qatar', es: 'Catar' },
    { code: 'KZ', flag: '🇰🇿', pt: 'Cazaquistão', en: 'Kazakhstan', es: 'Kazajistán' },
    { code: 'TD', flag: '🇹🇩', pt: 'Chade', en: 'Chad', es: 'Chad' },
    { code: 'CL', flag: '🇨🇱', pt: 'Chile', en: 'Chile', es: 'Chile' },
    { code: 'CN', flag: '🇨🇳', pt: 'China', en: 'China', es: 'China' },
    { code: 'CY', flag: '🇨🇾', pt: 'Chipre', en: 'Cyprus', es: 'Chipre' },
    { code: 'CO', flag: '🇨🇴', pt: 'Colômbia', en: 'Colombia', es: 'Colombia' },
    { code: 'KM', flag: '🇰🇲', pt: 'Comores', en: 'Comoros', es: 'Comoras' },
    { code: 'CG', flag: '🇨🇬', pt: 'Congo', en: 'Republic of the Congo', es: 'Congo' },
    { code: 'CD', flag: '🇨🇩', pt: 'Congo (RDC)', en: 'DR Congo', es: 'RD del Congo' },
    { code: 'KP', flag: '🇰🇵', pt: 'Coreia do Norte', en: 'North Korea', es: 'Corea del Norte' },
    { code: 'KR', flag: '🇰🇷', pt: 'Coreia do Sul', en: 'South Korea', es: 'Corea del Sur' },
    { code: 'CI', flag: '🇨🇮', pt: 'Costa do Marfim', en: 'Côte d’Ivoire', es: 'Costa de Marfil' },
    { code: 'CR', flag: '🇨🇷', pt: 'Costa Rica', en: 'Costa Rica', es: 'Costa Rica' },
    { code: 'HR', flag: '🇭🇷', pt: 'Croácia', en: 'Croatia', es: 'Croacia' },
    { code: 'CU', flag: '🇨🇺', pt: 'Cuba', en: 'Cuba', es: 'Cuba' },
    { code: 'DK', flag: '🇩🇰', pt: 'Dinamarca', en: 'Denmark', es: 'Dinamarca' },
    { code: 'DJ', flag: '🇩🇯', pt: 'Djibuti', en: 'Djibouti', es: 'Yibuti' },
    { code: 'DM', flag: '🇩🇲', pt: 'Dominica', en: 'Dominica', es: 'Dominica' },
    { code: 'EG', flag: '🇪🇬', pt: 'Egito', en: 'Egypt', es: 'Egipto' },
    { code: 'SV', flag: '🇸🇻', pt: 'El Salvador', en: 'El Salvador', es: 'El Salvador' },
    { code: 'AE', flag: '🇦🇪', pt: 'Emirados Árabes Unidos', en: 'United Arab Emirates', es: 'Emiratos Árabes Unidos' },
    { code: 'EC', flag: '🇪🇨', pt: 'Equador', en: 'Ecuador', es: 'Ecuador' },
    { code: 'ER', flag: '🇪🇷', pt: 'Eritreia', en: 'Eritrea', es: 'Eritrea' },
    { code: 'SK', flag: '🇸🇰', pt: 'Eslováquia', en: 'Slovakia', es: 'Eslovaquia' },
    { code: 'SI', flag: '🇸🇮', pt: 'Eslovênia', en: 'Slovenia', es: 'Eslovenia' },
    { code: 'ES', flag: '🇪🇸', pt: 'Espanha', en: 'Spain', es: 'España' },
    { code: 'US', flag: '🇺🇸', pt: 'Estados Unidos', en: 'United States', es: 'Estados Unidos' },
    { code: 'EE', flag: '🇪🇪', pt: 'Estônia', en: 'Estonia', es: 'Estonia' },
    { code: 'SZ', flag: '🇸🇿', pt: 'Essuatíni', en: 'Eswatini', es: 'Esuatini' },
    { code: 'ET', flag: '🇪🇹', pt: 'Etiópia', en: 'Ethiopia', es: 'Etiopía' },
    { code: 'FJ', flag: '🇫🇯', pt: 'Fiji', en: 'Fiji', es: 'Fiyi' },
    { code: 'PH', flag: '🇵🇭', pt: 'Filipinas', en: 'Philippines', es: 'Filipinas' },
    { code: 'FI', flag: '🇫🇮', pt: 'Finlândia', en: 'Finland', es: 'Finlandia' },
    { code: 'FR', flag: '🇫🇷', pt: 'França', en: 'France', es: 'Francia' },
    { code: 'GA', flag: '🇬🇦', pt: 'Gabão', en: 'Gabon', es: 'Gabón' },
    { code: 'GM', flag: '🇬🇲', pt: 'Gâmbia', en: 'Gambia', es: 'Gambia' },
    { code: 'GH', flag: '🇬🇭', pt: 'Gana', en: 'Ghana', es: 'Ghana' },
    { code: 'GE', flag: '🇬🇪', pt: 'Geórgia', en: 'Georgia', es: 'Georgia' },
    { code: 'GD', flag: '🇬🇩', pt: 'Granada', en: 'Grenada', es: 'Granada' },
    { code: 'GR', flag: '🇬🇷', pt: 'Grécia', en: 'Greece', es: 'Grecia' },
    { code: 'GT', flag: '🇬🇹', pt: 'Guatemala', en: 'Guatemala', es: 'Guatemala' },
    { code: 'GY', flag: '🇬🇾', pt: 'Guiana', en: 'Guyana', es: 'Guyana' },
    { code: 'GN', flag: '🇬🇳', pt: 'Guiné', en: 'Guinea', es: 'Guinea' },
    { code: 'GQ', flag: '🇬🇶', pt: 'Guiné Equatorial', en: 'Equatorial Guinea', es: 'Guinea Ecuatorial' },
    { code: 'GW', flag: '🇬🇼', pt: 'Guiné-Bissau', en: 'Guinea-Bissau', es: 'Guinea-Bisáu' },
    { code: 'HT', flag: '🇭🇹', pt: 'Haiti', en: 'Haiti', es: 'Haití' },
    { code: 'HN', flag: '🇭🇳', pt: 'Honduras', en: 'Honduras', es: 'Honduras' },
    { code: 'HU', flag: '🇭🇺', pt: 'Hungria', en: 'Hungary', es: 'Hungría' },
    { code: 'YE', flag: '🇾🇪', pt: 'Iêmen', en: 'Yemen', es: 'Yemen' },
    { code: 'MH', flag: '🇲🇭', pt: 'Ilhas Marshall', en: 'Marshall Islands', es: 'Islas Marshall' },
    { code: 'SB', flag: '🇸🇧', pt: 'Ilhas Salomão', en: 'Solomon Islands', es: 'Islas Salomón' },
    { code: 'IN', flag: '🇮🇳', pt: 'Índia', en: 'India', es: 'India' },
    { code: 'ID', flag: '🇮🇩', pt: 'Indonésia', en: 'Indonesia', es: 'Indonesia' },
    { code: 'IR', flag: '🇮🇷', pt: 'Irã', en: 'Iran', es: 'Irán' },
    { code: 'IQ', flag: '🇮🇶', pt: 'Iraque', en: 'Iraq', es: 'Irak' },
    { code: 'IE', flag: '🇮🇪', pt: 'Irlanda', en: 'Ireland', es: 'Irlanda' },
    { code: 'IS', flag: '🇮🇸', pt: 'Islândia', en: 'Iceland', es: 'Islandia' },
    { code: 'IL', flag: '🇮🇱', pt: 'Israel', en: 'Israel', es: 'Israel' },
    { code: 'IT', flag: '🇮🇹', pt: 'Itália', en: 'Italy', es: 'Italia' },
    { code: 'JM', flag: '🇯🇲', pt: 'Jamaica', en: 'Jamaica', es: 'Jamaica' },
    { code: 'JP', flag: '🇯🇵', pt: 'Japão', en: 'Japan', es: 'Japón' },
    { code: 'JO', flag: '🇯🇴', pt: 'Jordânia', en: 'Jordan', es: 'Jordania' },
    { code: 'KW', flag: '🇰🇼', pt: 'Kuwait', en: 'Kuwait', es: 'Kuwait' },
    { code: 'LA', flag: '🇱🇦', pt: 'Laos', en: 'Laos', es: 'Laos' },
    { code: 'LS', flag: '🇱🇸', pt: 'Lesoto', en: 'Lesotho', es: 'Lesoto' },
    { code: 'LV', flag: '🇱🇻', pt: 'Letônia', en: 'Latvia', es: 'Letonia' },
    { code: 'LB', flag: '🇱🇧', pt: 'Líbano', en: 'Lebanon', es: 'Líbano' },
    { code: 'LR', flag: '🇱🇷', pt: 'Libéria', en: 'Liberia', es: 'Liberia' },
    { code: 'LY', flag: '🇱🇾', pt: 'Líbia', en: 'Libya', es: 'Libia' },
    { code: 'LI', flag: '🇱🇮', pt: 'Liechtenstein', en: 'Liechtenstein', es: 'Liechtenstein' },
    { code: 'LT', flag: '🇱🇹', pt: 'Lituânia', en: 'Lithuania', es: 'Lituania' },
    { code: 'LU', flag: '🇱🇺', pt: 'Luxemburgo', en: 'Luxembourg', es: 'Luxemburgo' },
    { code: 'MK', flag: '🇲🇰', pt: 'Macedônia do Norte', en: 'North Macedonia', es: 'Macedonia del Norte' },
    { code: 'MG', flag: '🇲🇬', pt: 'Madagascar', en: 'Madagascar', es: 'Madagascar' },
    { code: 'MY', flag: '🇲🇾', pt: 'Malásia', en: 'Malaysia', es: 'Malasia' },
    { code: 'MW', flag: '🇲🇼', pt: 'Malawi', en: 'Malawi', es: 'Malaui' },
    { code: 'MV', flag: '🇲🇻', pt: 'Maldivas', en: 'Maldives', es: 'Maldivas' },
    { code: 'ML', flag: '🇲🇱', pt: 'Mali', en: 'Mali', es: 'Malí' },
    { code: 'MT', flag: '🇲🇹', pt: 'Malta', en: 'Malta', es: 'Malta' },
    { code: 'MA', flag: '🇲🇦', pt: 'Marrocos', en: 'Morocco', es: 'Marruecos' },
    { code: 'MU', flag: '🇲🇺', pt: 'Maurício', en: 'Mauritius', es: 'Mauricio' },
    { code: 'MR', flag: '🇲🇷', pt: 'Mauritânia', en: 'Mauritania', es: 'Mauritania' },
    { code: 'MX', flag: '🇲🇽', pt: 'México', en: 'Mexico', es: 'México' },
    { code: 'MM', flag: '🇲🇲', pt: 'Myanmar', en: 'Myanmar', es: 'Myanmar' },
    { code: 'FM', flag: '🇫🇲', pt: 'Micronésia', en: 'Micronesia', es: 'Micronesia' },
    { code: 'MZ', flag: '🇲🇿', pt: 'Moçambique', en: 'Mozambique', es: 'Mozambique' },
    { code: 'MD', flag: '🇲🇩', pt: 'Moldávia', en: 'Moldova', es: 'Moldavia' },
    { code: 'MC', flag: '🇲🇨', pt: 'Mônaco', en: 'Monaco', es: 'Mónaco' },
    { code: 'MN', flag: '🇲🇳', pt: 'Mongólia', en: 'Mongolia', es: 'Mongolia' },
    { code: 'ME', flag: '🇲🇪', pt: 'Montenegro', en: 'Montenegro', es: 'Montenegro' },
    { code: 'NA', flag: '🇳🇦', pt: 'Namíbia', en: 'Namibia', es: 'Namibia' },
    { code: 'NR', flag: '🇳🇷', pt: 'Nauru', en: 'Nauru', es: 'Nauru' },
    { code: 'NP', flag: '🇳🇵', pt: 'Nepal', en: 'Nepal', es: 'Nepal' },
    { code: 'NI', flag: '🇳🇮', pt: 'Nicarágua', en: 'Nicaragua', es: 'Nicaragua' },
    { code: 'NE', flag: '🇳🇪', pt: 'Níger', en: 'Niger', es: 'Níger' },
    { code: 'NG', flag: '🇳🇬', pt: 'Nigéria', en: 'Nigeria', es: 'Nigeria' },
    { code: 'NO', flag: '🇳🇴', pt: 'Noruega', en: 'Norway', es: 'Noruega' },
    { code: 'NZ', flag: '🇳🇿', pt: 'Nova Zelândia', en: 'New Zealand', es: 'Nueva Zelanda' },
    { code: 'OM', flag: '🇴🇲', pt: 'Omã', en: 'Oman', es: 'Omán' },
    { code: 'NL', flag: '🇳🇱', pt: 'Países Baixos', en: 'Netherlands', es: 'Países Bajos' },
    { code: 'PW', flag: '🇵🇼', pt: 'Palau', en: 'Palau', es: 'Palaos' },
    { code: 'PA', flag: '🇵🇦', pt: 'Panamá', en: 'Panama', es: 'Panamá' },
    { code: 'PG', flag: '🇵🇬', pt: 'Papua-Nova Guiné', en: 'Papua New Guinea', es: 'Papúa Nueva Guinea' },
    { code: 'PK', flag: '🇵🇰', pt: 'Paquistão', en: 'Pakistan', es: 'Pakistán' },
    { code: 'PY', flag: '🇵🇾', pt: 'Paraguai', en: 'Paraguay', es: 'Paraguay' },
    { code: 'PE', flag: '🇵🇪', pt: 'Peru', en: 'Peru', es: 'Perú' },
    { code: 'PL', flag: '🇵🇱', pt: 'Polônia', en: 'Poland', es: 'Polonia' },
    { code: 'PT', flag: '🇵🇹', pt: 'Portugal', en: 'Portugal', es: 'Portugal' },
    { code: 'KE', flag: '🇰🇪', pt: 'Quênia', en: 'Kenya', es: 'Kenia' },
    { code: 'KG', flag: '🇰🇬', pt: 'Quirguistão', en: 'Kyrgyzstan', es: 'Kirguistán' },
    { code: 'KI', flag: '🇰🇮', pt: 'Quiribati', en: 'Kiribati', es: 'Kiribati' },
    { code: 'GB', flag: '🇬🇧', pt: 'Reino Unido', en: 'United Kingdom', es: 'Reino Unido' },
    { code: 'CF', flag: '🇨🇫', pt: 'República Centro-Africana', en: 'Central African Republic', es: 'República Centroafricana' },
    { code: 'DO', flag: '🇩🇴', pt: 'República Dominicana', en: 'Dominican Republic', es: 'República Dominicana' },
    { code: 'CZ', flag: '🇨🇿', pt: 'República Tcheca', en: 'Czechia', es: 'Chequia' },
    { code: 'RO', flag: '🇷🇴', pt: 'Romênia', en: 'Romania', es: 'Rumania' },
    { code: 'RW', flag: '🇷🇼', pt: 'Ruanda', en: 'Rwanda', es: 'Ruanda' },
    { code: 'RU', flag: '🇷🇺', pt: 'Rússia', en: 'Russia', es: 'Rusia' },
    { code: 'WS', flag: '🇼🇸', pt: 'Samoa', en: 'Samoa', es: 'Samoa' },
    { code: 'SM', flag: '🇸🇲', pt: 'San Marino', en: 'San Marino', es: 'San Marino' },
    { code: 'LC', flag: '🇱🇨', pt: 'Santa Lúcia', en: 'Saint Lucia', es: 'Santa Lucía' },
    { code: 'KN', flag: '🇰🇳', pt: 'São Cristóvão e Névis', en: 'Saint Kitts and Nevis', es: 'San Cristóbal y Nieves' },
    { code: 'ST', flag: '🇸🇹', pt: 'São Tomé e Príncipe', en: 'São Tomé and Príncipe', es: 'Santo Tomé y Príncipe' },
    { code: 'VC', flag: '🇻🇨', pt: 'São Vicente e Granadinas', en: 'Saint Vincent and the Grenadines', es: 'San Vicente y las Granadinas' },
    { code: 'SC', flag: '🇸🇨', pt: 'Seicheles', en: 'Seychelles', es: 'Seychelles' },
    { code: 'SN', flag: '🇸🇳', pt: 'Senegal', en: 'Senegal', es: 'Senegal' },
    { code: 'SL', flag: '🇸🇱', pt: 'Serra Leoa', en: 'Sierra Leone', es: 'Sierra Leona' },
    { code: 'RS', flag: '🇷🇸', pt: 'Sérvia', en: 'Serbia', es: 'Serbia' },
    { code: 'SG', flag: '🇸🇬', pt: 'Singapura', en: 'Singapore', es: 'Singapur' },
    { code: 'SY', flag: '🇸🇾', pt: 'Síria', en: 'Syria', es: 'Siria' },
    { code: 'SO', flag: '🇸🇴', pt: 'Somália', en: 'Somalia', es: 'Somalia' },
    { code: 'LK', flag: '🇱🇰', pt: 'Sri Lanka', en: 'Sri Lanka', es: 'Sri Lanka' },
    { code: 'SD', flag: '🇸🇩', pt: 'Sudão', en: 'Sudan', es: 'Sudán' },
    { code: 'SS', flag: '🇸🇸', pt: 'Sudão do Sul', en: 'South Sudan', es: 'Sudán del Sur' },
    { code: 'SE', flag: '🇸🇪', pt: 'Suécia', en: 'Sweden', es: 'Suecia' },
    { code: 'CH', flag: '🇨🇭', pt: 'Suíça', en: 'Switzerland', es: 'Suiza' },
    { code: 'SR', flag: '🇸🇷', pt: 'Suriname', en: 'Suriname', es: 'Surinam' },
    { code: 'TJ', flag: '🇹🇯', pt: 'Tajiquistão', en: 'Tajikistan', es: 'Tayikistán' },
    { code: 'TH', flag: '🇹🇭', pt: 'Tailândia', en: 'Thailand', es: 'Tailandia' },
    { code: 'TZ', flag: '🇹🇿', pt: 'Tanzânia', en: 'Tanzania', es: 'Tanzania' },
    { code: 'TL', flag: '🇹🇱', pt: 'Timor-Leste', en: 'Timor-Leste', es: 'Timor Oriental' },
    { code: 'TG', flag: '🇹🇬', pt: 'Togo', en: 'Togo', es: 'Togo' },
    { code: 'TO', flag: '🇹🇴', pt: 'Tonga', en: 'Tonga', es: 'Tonga' },
    { code: 'TT', flag: '🇹🇹', pt: 'Trinidad e Tobago', en: 'Trinidad and Tobago', es: 'Trinidad y Tobago' },
    { code: 'TN', flag: '🇹🇳', pt: 'Tunísia', en: 'Tunisia', es: 'Túnez' },
    { code: 'TM', flag: '🇹🇲', pt: 'Turcomenistão', en: 'Turkmenistan', es: 'Turkmenistán' },
    { code: 'TR', flag: '🇹🇷', pt: 'Turquia', en: 'Türkiye', es: 'Turquía' },
    { code: 'TV', flag: '🇹🇻', pt: 'Tuvalu', en: 'Tuvalu', es: 'Tuvalu' },
    { code: 'UA', flag: '🇺🇦', pt: 'Ucrânia', en: 'Ukraine', es: 'Ucrania' },
    { code: 'UG', flag: '🇺🇬', pt: 'Uganda', en: 'Uganda', es: 'Uganda' },
    { code: 'UY', flag: '🇺🇾', pt: 'Uruguai', en: 'Uruguay', es: 'Uruguay' },
    { code: 'UZ', flag: '🇺🇿', pt: 'Uzbequistão', en: 'Uzbekistan', es: 'Uzbekistán' },
    { code: 'VU', flag: '🇻🇺', pt: 'Vanuatu', en: 'Vanuatu', es: 'Vanuatu' },
    { code: 'VA', flag: '🇻🇦', pt: 'Vaticano', en: 'Vatican City', es: 'Ciudad del Vaticano' },
    { code: 'VE', flag: '🇻🇪', pt: 'Venezuela', en: 'Venezuela', es: 'Venezuela' },
    { code: 'VN', flag: '🇻🇳', pt: 'Vietnã', en: 'Vietnam', es: 'Vietnam' },
    { code: 'ZM', flag: '🇿🇲', pt: 'Zâmbia', en: 'Zambia', es: 'Zambia' },
    { code: 'ZW', flag: '🇿🇼', pt: 'Zimbábue', en: 'Zimbabwe', es: 'Zimbabue' },
    { code: 'HK', flag: '🇭🇰', pt: 'Hong Kong', en: 'Hong Kong', es: 'Hong Kong' },
    { code: 'MO', flag: '🇲🇴', pt: 'Macau', en: 'Macao', es: 'Macao' },
    { code: 'TW', flag: '🇹🇼', pt: 'Taiwan', en: 'Taiwan', es: 'Taiwán' },
    { code: 'PR', flag: '🇵🇷', pt: 'Porto Rico', en: 'Puerto Rico', es: 'Puerto Rico' },
    { code: 'PS', flag: '🇵🇸', pt: 'Palestina', en: 'Palestine', es: 'Palestina' },
    { code: 'XK', flag: '🇽🇰', pt: 'Kosovo', en: 'Kosovo', es: 'Kosovo' },
    { code: 'OTHER', flag: '🌍', pt: 'Outro país / região', en: 'Other country / region', es: 'Otro país / región' }
  ];

  const COUNTRY_MAP = {};
  COUNTRY_CATALOG.forEach((item) => {
    COUNTRY_MAP[item.code] = item;
  });
  const COUNTRY_CODES = COUNTRY_CATALOG.map((item) => item.code);

  const DIFFICULTY_PRESETS = {
    easy: {
      id: 'easy',
      speedMult: 0.78,
      spawnMult: 0.76,
      playerSpeedMult: 1.05,
      scoreMult: 0.85,
      hitboxPadding: 3.5
    },
    normal: {
      id: 'normal',
      speedMult: 1.0,
      spawnMult: 1.0,
      playerSpeedMult: 1.0,
      scoreMult: 1.0,
      hitboxPadding: 1.5
    },
    hard: {
      id: 'hard',
      speedMult: 1.24,
      spawnMult: 1.26,
      playerSpeedMult: 1.08,
      scoreMult: 1.3,
      hitboxPadding: 0.5
    },
    extreme: {
      id: 'extreme',
      speedMult: 1.48,
      spawnMult: 1.52,
      playerSpeedMult: 1.14,
      scoreMult: 1.65,
      hitboxPadding: 0
    }
  };

  const BASE_CHALLENGES = [
    { kind: 'crystals', isSwarm: false },
    { kind: 'survive', isSwarm: false },
    { kind: 'pulseKills', isSwarm: false },
    { kind: 'score', isSwarm: false },
    { kind: 'crystals', isSwarm: true }
  ];

  const UPGRADE_CATALOG = [
    { id: 'capacitor', type: 'level', maxLevel: 5, baseCost: 45, stepCost: 35 },
    { id: 'dynamo', type: 'level', maxLevel: 5, baseCost: 50, stepCost: 40 },
    { id: 'magnet', type: 'level', maxLevel: 5, baseCost: 60, stepCost: 45 },
    { id: 'goldCore', type: 'skin', cost: 180 }
  ];

  function getLang() {
    return LANGUAGES[languageKey] || LANGUAGES.pt;
  }

  function getCountryLabel(code = countryCode) {
    const entry = COUNTRY_MAP[code] || COUNTRY_MAP.OTHER;
    if (languageKey === 'en') return `${entry.flag} ${entry.en}`;
    if (languageKey === 'es') return `${entry.flag} ${entry.es}`;
    return `${entry.flag} ${entry.pt}`;
  }

  function getChallengeForLevel(levelNumber) {
    const lang = getLang();
    const level = Math.max(1, Math.floor(levelNumber));
    const tier = Math.floor((level - 1) / 5) + 1;
    const tierStep = tier - 1;
    const cycleIndex = (level - 1) % BASE_CHALLENGES.length;
    const template = BASE_CHALLENGES[cycleIndex];

    const speedMult = 1 + tierStep * 0.22;
    const spawnMult = 1 + tierStep * 0.24;

    let target = 0;
    let baseName = '';
    let goalLabel = '';

    if (template.kind === 'crystals') {
      target = 6 + tierStep * 3 + (template.isSwarm ? 2 : 0);
      baseName = template.isSwarm ? lang.challenges.crystals.swarmName : lang.challenges.crystals.name;
      goalLabel = lang.challenges.crystals.goal(target);
    } else if (template.kind === 'survive') {
      target = 18 + tierStep * 6;
      baseName = lang.challenges.survive.name;
      goalLabel = lang.challenges.survive.goal(target);
    } else if (template.kind === 'pulseKills') {
      target = 6 + tierStep * 3;
      baseName = lang.challenges.pulseKills.name;
      goalLabel = lang.challenges.pulseKills.goal(target);
    } else {
      target = 420 + tierStep * 220;
      baseName = lang.challenges.score.name;
      goalLabel = lang.challenges.score.goal(target);
    }

    return {
      level,
      tier,
      baseName,
      name: `${baseName}`,
      kind: template.kind,
      target,
      goalLabel,
      speedMult,
      spawnMult
    };
  }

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
  let difficultyKey = 'normal';
  let languageKey = 'pt';
  let countryCode = 'BR';
  let pilotNickname = 'AstroBR';
  let screenShakeEnabled = true;
  let unlockedChallengeLevel = 1;
  let currentChallengeLevel = 1;

  // Moedas e melhorias da loja
  let coinsBalance = 0;
  let coinsEarnedInRun = 0;
  let upgradesState = {
    capacitor: 0,
    dynamo: 0,
    magnet: 0,
    goldCoreUnlocked: false,
    goldCoreEquipped: false
  };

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
  const PULSE_BASE_INITIAL_CHARGE = 8;
  const PULSE_PASSIVE_CHARGE_PER_SEC = 1.4;
  const PULSE_BASE_CRYSTAL_CHARGE = 7.5;

  let pulseCharge = PULSE_BASE_INITIAL_CHARGE;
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
  let coinSpawnTimer = 0;
  const bgStars = [];

  // Controles superiores: ⚙️, 🏪, 🏆, moedas e dificuldade
  let difficultyTitleEl = null;
  let difficultyHintEl = null;
  const difficultyButtons = {};

  let topRightGearBtn = null;
  let topShopBtn = null;
  let topLeaderboardBtn = null;
  let coinsHudBadgeEl = null;

  let settingsModalEl = null;
  let settingsTitleEl = null;
  let settingsSubtitleEl = null;
  let settingsNicknameLabelEl = null;
  let settingsNicknameInputEl = null;
  let settingsLangLabelEl = null;
  let settingsLangSelectEl = null;
  let settingsCountryLabelEl = null;
  let settingsCountrySelectEl = null;
  let settingsSoundLabelEl = null;
  let settingsSoundToggleBtn = null;
  let settingsShakeLabelEl = null;
  let settingsShakeToggleBtn = null;
  let settingsCloseBtn = null;

  let leaderboardModalEl = null;
  let leaderboardTitleEl = null;
  let leaderboardNationalTabEl = null;
  let leaderboardInternationalTabEl = null;
  let leaderboardListEl = null;
  let leaderboardCloseBtn = null;
  let activeLeaderboardScope = 'international';

  let shopModalEl = null;
  let shopTitleEl = null;
  let shopSubtitleEl = null;
  let shopCoinsBannerEl = null;
  let shopItemsContainerEl = null;
  let shopCloseBtn = null;

  // =========================================================================
  // 4B. SERVIÇO DE RANKING ONLINE (SOMENTE QUEM JOGOU + RECORDE SALVO)
  // =========================================================================
  class OnlineLeaderboardService {
    constructor(apiUrl) {
      this.apiUrl = (apiUrl || '').trim();
      this.storageKey = 'neon_pulse_online_leaderboard_v3';
      this.entries = this.loadLocalEntries();
    }

    loadLocalEntries() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return this.normalizeEntries(parsed);
          }
        }
      } catch (_) {}
      return [];
    }

    saveLocalEntries() {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(this.entries.slice(0, 300)));
      } catch (_) {}
    }

    normalizeEntries(list) {
      const byPlayer = new Map();

      (Array.isArray(list) ? list : []).forEach((item) => {
        if (!item || item.played !== true) return;
        const recordScore = Math.floor(Number(item.score));
        if (!Number.isFinite(recordScore) || recordScore <= 0) return;

        const cleanName = String(item.name || '').trim().slice(0, 18);
        if (!cleanName) return;

        const cleanCountry = COUNTRY_MAP[item.country] ? item.country : 'OTHER';
        const key = `${cleanCountry}::${cleanName.toLowerCase()}`;
        const prev = byPlayer.get(key);

        if (!prev || recordScore > prev.score) {
          byPlayer.set(key, {
            id: String(item.id || key),
            name: cleanName,
            country: cleanCountry,
            score: recordScore,
            played: true
          });
        }
      });

      return Array.from(byPlayer.values()).sort((a, b) => b.score - a.score);
    }

    async fetchRemoteEntries() {
      if (!this.apiUrl) return null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await fetch(this.apiUrl, { method: 'GET', signal: controller.signal });
        if (!res.ok) return null;
        const data = await res.json();
        const list = Array.isArray(data) ? data : Array.isArray(data.entries) ? data.entries : null;
        if (!list) return null;
        this.entries = this.normalizeEntries([...this.entries, ...list]);
        this.saveLocalEntries();
        return this.entries;
      } catch (_) {
        return null;
      } finally {
        clearTimeout(timeout);
      }
    }

    async savePlayerRecord({ name, country, score: rawScore }) {
      const cleanScore = Math.max(0, Math.floor(Number(rawScore) || 0));
      if (cleanScore <= 0) return false;

      const cleanName = (String(name || '').trim() || 'Pilot').slice(0, 18);
      const cleanCountry = COUNTRY_MAP[country] ? country : 'OTHER';
      const key = `${cleanCountry}::${cleanName.toLowerCase()}`;

      const existing = this.entries.find(
        (item) => item.played === true && `${item.country}::${item.name.toLowerCase()}` === key
      );

      const savedRecord = {
        id: key,
        name: cleanName,
        country: cleanCountry,
        score: existing ? Math.max(existing.score, cleanScore) : cleanScore,
        played: true
      };

      this.entries = this.normalizeEntries([...this.entries, savedRecord]);
      this.saveLocalEntries();

      if (this.apiUrl) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
          await fetch(this.apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(savedRecord),
            signal: controller.signal
          });
        } catch (_) {}
        finally {
          clearTimeout(timeout);
        }
      }

      return true;
    }

    getNationalRanking(targetCountry = 'BR', limit = 20) {
      return this.normalizeEntries(this.entries)
        .filter((item) => item.played === true && item.country === targetCountry && item.score > 0)
        .slice(0, limit);
    }

    getInternationalRanking(limit = 20) {
      return this.normalizeEntries(this.entries)
        .filter((item) => item.played === true && item.score > 0)
        .slice(0, limit);
    }

    getRanking(scope = 'international', targetCountry = 'BR', limit = 20) {
      if (scope === 'national') {
        return this.getNationalRanking(targetCountry, limit);
      }
      return this.getInternationalRanking(limit);
    }
  }

  const onlineLeaderboard = new OnlineLeaderboardService(LEADERBOARD_API_URL);

  function persistCurrentRecordToRanking() {
    if (bestScore <= 0) return;
    onlineLeaderboard.savePlayerRecord({
      name: pilotNickname || `Pilot_${countryCode}`,
      country: countryCode,
      score: bestScore
    });
    renderLeaderboardList();
  }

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

  const coinPool = new ObjectPool(() => ({
    x: 0,
    y: 0,
    vy: 0,
    radius: 11,
    value: 5,
    phase: 0,
    _pooledActive: false
  }), 20);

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
  // 5. PERSISTÊNCIA, MOEDAS, LOJA, CONFIGURAÇÕES E RANKING
  // =========================================================================
  function getDifficulty() {
    return DIFFICULTY_PRESETS[difficultyKey] || DIFFICULTY_PRESETS.normal;
  }

  function getActiveChallenge() {
    return getChallengeForLevel(currentChallengeLevel);
  }

  function getChallengeProgressValue() {
    const ch = getActiveChallenge();
    if (ch.kind === 'crystals') return crystalsInRun;
    if (ch.kind === 'survive') return Math.floor(elapsedTime);
    if (ch.kind === 'pulseKills') return pulseKillsInRun;
    if (ch.kind === 'score') return Math.floor(score);
    return 0;
  }

  function getInitialPulseCharge() {
    return Math.min(80, PULSE_BASE_INITIAL_CHARGE + upgradesState.capacitor * 15);
  }

  function getCrystalPulseGain() {
    return PULSE_BASE_CRYSTAL_CHARGE * (1 + upgradesState.dynamo * 0.2);
  }

  function getMagnetRadius() {
    if (upgradesState.magnet <= 0) return 0;
    return 75 + upgradesState.magnet * 42;
  }

  function saveCoins() {
    try {
      localStorage.setItem('neon_pulse_coins_v1', String(Math.max(0, Math.floor(coinsBalance))));
    } catch (_) {}
  }

  function saveUpgrades() {
    try {
      localStorage.setItem('neon_pulse_upgrades_v1', JSON.stringify(upgradesState));
    } catch (_) {}
  }

  function updateCoinsHud() {
    const lang = getLang();
    if (coinsHudBadgeEl) {
      coinsHudBadgeEl.textContent = `🪙 ${Math.floor(coinsBalance)}`;
      coinsHudBadgeEl.title = lang.coinsLabel;
    }
    if (shopCoinsBannerEl) {
      shopCoinsBannerEl.textContent = `🪙 ${lang.coinsLabel}: ${Math.floor(coinsBalance)}`;
    }
  }

  function addCoins(amount) {
    const gain = Math.max(0, Math.floor(Number(amount) || 0));
    if (gain <= 0) return;
    coinsBalance += gain;
    coinsEarnedInRun += gain;
    saveCoins();
    updateCoinsHud();
  }

  function loadProgress() {
    try {
      const val = parseInt(localStorage.getItem('neon_pulse_best_v1') || '0', 10);
      bestScore = Number.isFinite(val) && val > 0 ? val : 0;
    } catch (_) {
      bestScore = 0;
    }

    try {
      const coinsVal = parseInt(localStorage.getItem('neon_pulse_coins_v1') || '0', 10);
      coinsBalance = Number.isFinite(coinsVal) && coinsVal > 0 ? coinsVal : 0;
    } catch (_) {
      coinsBalance = 0;
    }

    try {
      const rawUpgrades = localStorage.getItem('neon_pulse_upgrades_v1');
      if (rawUpgrades) {
        const parsed = JSON.parse(rawUpgrades);
        upgradesState = {
          capacitor: Math.max(0, Math.min(5, parseInt(parsed.capacitor, 10) || 0)),
          dynamo: Math.max(0, Math.min(5, parseInt(parsed.dynamo, 10) || 0)),
          magnet: Math.max(0, Math.min(5, parseInt(parsed.magnet, 10) || 0)),
          goldCoreUnlocked: Boolean(parsed.goldCoreUnlocked),
          goldCoreEquipped: Boolean(parsed.goldCoreUnlocked && parsed.goldCoreEquipped)
        };
      }
    } catch (_) {}

    try {
      const savedLvl = parseInt(localStorage.getItem('neon_pulse_unlocked_level_v1') || '1', 10);
      if (Number.isFinite(savedLvl) && savedLvl >= 1) {
        unlockedChallengeLevel = savedLvl;
      }
    } catch (_) {
      unlockedChallengeLevel = 1;
    }

    try {
      const savedDiff = localStorage.getItem('neon_pulse_difficulty_v1');
      if (savedDiff && DIFFICULTY_PRESETS[savedDiff]) {
        difficultyKey = savedDiff;
      }
    } catch (_) {}

    try {
      const savedLang = localStorage.getItem('neon_pulse_language_v1');
      if (savedLang && LANGUAGES[savedLang]) {
        languageKey = savedLang;
      }
    } catch (_) {}

    try {
      const savedCountry = localStorage.getItem('neon_pulse_country_v1');
      if (savedCountry && COUNTRY_MAP[savedCountry]) {
        countryCode = savedCountry;
      }
    } catch (_) {}

    try {
      const savedNick = localStorage.getItem('neon_pulse_nickname_v1');
      if (savedNick && savedNick.trim()) {
        pilotNickname = savedNick.trim().slice(0, 18);
      } else {
        pilotNickname = `Pilot_${countryCode}`;
      }
    } catch (_) {
      pilotNickname = `Pilot_${countryCode}`;
    }

    try {
      const savedShake = localStorage.getItem('neon_pulse_shake_v1');
      if (savedShake !== null) {
        screenShakeEnabled = savedShake === 'true';
      }
    } catch (_) {}

    currentChallengeLevel = unlockedChallengeLevel;
    bestEl.textContent = String(bestScore);
    updateCoinsHud();
    persistCurrentRecordToRanking();
  }

  function saveBestScore(value) {
    const clean = Math.max(0, Math.floor(Number(value) || 0));
    bestScore = Math.max(bestScore, clean);
    try {
      localStorage.setItem('neon_pulse_best_v1', String(bestScore));
    } catch (_) {}
    persistCurrentRecordToRanking();
  }

  function saveUnlockedLevel(levelNum) {
    try {
      localStorage.setItem('neon_pulse_unlocked_level_v1', String(levelNum));
    } catch (_) {}
  }

  function saveDifficulty(diffId) {
    try {
      localStorage.setItem('neon_pulse_difficulty_v1', diffId);
    } catch (_) {}
  }

  function saveLanguage(langId) {
    try {
      localStorage.setItem('neon_pulse_language_v1', langId);
    } catch (_) {}
  }

  function saveCountry(code) {
    try {
      localStorage.setItem('neon_pulse_country_v1', code);
    } catch (_) {}
  }

  function saveNickname(nick) {
    try {
      localStorage.setItem('neon_pulse_nickname_v1', nick);
    } catch (_) {}
  }

  function saveScreenShake(enabled) {
    try {
      localStorage.setItem('neon_pulse_shake_v1', String(enabled));
    } catch (_) {}
  }

  function styleSectionLabel(el) {
    el.style.fontSize = '11px';
    el.style.fontWeight = '700';
    el.style.letterSpacing = '0.08em';
    el.style.textTransform = 'uppercase';
    el.style.color = '#9fb4d8';
    el.style.marginBottom = '6px';
  }

  function styleSelectElement(selectEl) {
    selectEl.style.width = '100%';
    selectEl.style.padding = '10px 12px';
    selectEl.style.borderRadius = '11px';
    selectEl.style.border = '1px solid rgba(44, 245, 255, 0.35)';
    selectEl.style.background = '#0c1529';
    selectEl.style.color = '#eef6ff';
    selectEl.style.fontSize = '13.5px';
    selectEl.style.fontWeight = '600';
    selectEl.style.cursor = 'pointer';
    selectEl.style.outline = 'none';
  }

  function styleInputElement(inputEl) {
    inputEl.style.width = '100%';
    inputEl.style.padding = '10px 12px';
    inputEl.style.borderRadius = '11px';
    inputEl.style.border = '1px solid rgba(44, 245, 255, 0.35)';
    inputEl.style.background = '#0c1529';
    inputEl.style.color = '#eef6ff';
    inputEl.style.fontSize = '13.5px';
    inputEl.style.fontWeight = '600';
    inputEl.style.outline = 'none';
    inputEl.style.boxSizing = 'border-box';
  }

  function getUpgradeCost(item) {
    if (item.type === 'skin') return item.cost;
    const currentLvl = upgradesState[item.id] || 0;
    return item.baseCost + currentLvl * item.stepCost;
  }

  function handleShopAction(item) {
    sound.ensureContext();
    if (item.type === 'skin') {
      if (!upgradesState.goldCoreUnlocked) {
        if (coinsBalance < item.cost) return;
        coinsBalance -= item.cost;
        upgradesState.goldCoreUnlocked = true;
        upgradesState.goldCoreEquipped = true;
        saveCoins();
        saveUpgrades();
        sound.playCoin();
      } else {
        upgradesState.goldCoreEquipped = !upgradesState.goldCoreEquipped;
        saveUpgrades();
        sound.playClick();
      }
    } else {
      const currentLvl = upgradesState[item.id] || 0;
      if (currentLvl >= item.maxLevel) return;
      const cost = getUpgradeCost(item);
      if (coinsBalance < cost) return;
      coinsBalance -= cost;
      upgradesState[item.id] = currentLvl + 1;
      saveCoins();
      saveUpgrades();
      sound.playCoin();
    }

    updateCoinsHud();
    renderShopItems();
  }

  function renderShopItems() {
    if (!shopItemsContainerEl) return;
    const lang = getLang();
    updateCoinsHud();
    shopItemsContainerEl.innerHTML = '';

    UPGRADE_CATALOG.forEach((item) => {
      const info = lang.shopItems[item.id] || { name: item.id, desc: '' };
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '10px';
      row.style.padding = '10px 12px';
      row.style.borderRadius = '12px';
      row.style.background = 'rgba(8, 14, 28, 0.78)';
      row.style.border = '1px solid rgba(156, 250, 255, 0.14)';

      const textCol = document.createElement('div');
      textCol.style.minWidth = '0';

      const title = document.createElement('div');
      title.style.fontSize = '13.5px';
      title.style.fontWeight = '700';
      title.style.color = '#ffffff';
      if (item.type === 'level') {
        const lvl = upgradesState[item.id] || 0;
        title.textContent = `${info.name} (${lvl}/${item.maxLevel})`;
      } else {
        title.textContent = info.name;
      }

      const desc = document.createElement('div');
      desc.style.fontSize = '11.5px';
      desc.style.color = '#9fb4d8';
      desc.style.marginTop = '2px';
      desc.textContent = info.desc;

      textCol.appendChild(title);
      textCol.appendChild(desc);

      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.style.padding = '8px 12px';
      actionBtn.style.borderRadius = '10px';
      actionBtn.style.border = '1px solid rgba(255, 190, 46, 0.45)';
      actionBtn.style.fontSize = '12px';
      actionBtn.style.fontWeight = '800';
      actionBtn.style.cursor = 'pointer';
      actionBtn.style.flexShrink = '0';
      actionBtn.style.minWidth = '96px';

      if (item.type === 'skin' && upgradesState.goldCoreUnlocked) {
        const equipped = upgradesState.goldCoreEquipped;
        actionBtn.textContent = equipped ? lang.equippedBtn : lang.equipBtn;
        actionBtn.style.background = equipped
          ? 'rgba(56, 255, 156, 0.2)'
          : 'rgba(44, 245, 255, 0.18)';
        actionBtn.style.borderColor = equipped ? '#38ff9c' : '#2cf5ff';
        actionBtn.style.color = equipped ? '#b8ffda' : '#9cfaff';
      } else if (item.type === 'level' && (upgradesState[item.id] || 0) >= item.maxLevel) {
        actionBtn.textContent = lang.maxLevelBtn;
        actionBtn.disabled = true;
        actionBtn.style.opacity = '0.6';
        actionBtn.style.cursor = 'default';
        actionBtn.style.background = 'rgba(255, 255, 255, 0.08)';
        actionBtn.style.color = '#dce8ff';
      } else {
        const cost = getUpgradeCost(item);
        const canAfford = coinsBalance >= cost;
        actionBtn.textContent = `🪙 ${cost} • ${lang.buyBtn}`;
        actionBtn.disabled = !canAfford;
        actionBtn.style.opacity = canAfford ? '1' : '0.48';
        actionBtn.style.cursor = canAfford ? 'pointer' : 'not-allowed';
        actionBtn.style.background = canAfford
          ? 'linear-gradient(135deg, rgba(255, 190, 46, 0.3), rgba(255, 122, 51, 0.22))'
          : 'rgba(15, 23, 42, 0.75)';
        actionBtn.style.color = canAfford ? '#ffe699' : '#9fb4d8';
      }

      actionBtn.addEventListener('click', () => handleShopAction(item));

      row.appendChild(textCol);
      row.appendChild(actionBtn);
      shopItemsContainerEl.appendChild(row);
    });
  }

  function openShopModal() {
    sound.ensureContext();
    sound.playClick();
    if (!shopModalEl) buildShopModal();
    syncLocalizationAndSettingsUI();
    renderShopItems();
    shopModalEl.style.display = 'flex';
    shopModalEl.setAttribute('aria-hidden', 'false');
  }

  function closeShopModal() {
    sound.playClick();
    if (shopModalEl) {
      shopModalEl.style.display = 'none';
      shopModalEl.setAttribute('aria-hidden', 'true');
    }
  }

  function buildShopModal() {
    if (document.getElementById('game-shop-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'game-shop-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.style.position = 'fixed';
    modal.style.inset = '0';
    modal.style.zIndex = '9998';
    modal.style.display = 'none';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.padding = '18px';
    modal.style.background = 'rgba(4, 7, 16, 0.84)';
    modal.style.backdropFilter = 'blur(10px)';

    const card = document.createElement('div');
    card.style.width = '100%';
    card.style.maxWidth = '430px';
    card.style.background = 'linear-gradient(180deg, rgba(16, 26, 52, 0.98), rgba(10, 16, 34, 0.98))';
    card.style.border = '1px solid rgba(255, 190, 46, 0.36)';
    card.style.borderRadius = '20px';
    card.style.padding = '20px';
    card.style.boxShadow = '0 20px 55px rgba(0, 0, 0, 0.65), 0 0 28px rgba(255, 190, 46, 0.14)';
    card.style.color = '#eef6ff';
    card.style.textAlign = 'left';

    shopTitleEl = document.createElement('h2');
    shopTitleEl.style.margin = '0 0 4px';
    shopTitleEl.style.fontSize = '19px';
    shopTitleEl.style.fontWeight = '800';
    shopTitleEl.style.color = '#ffffff';

    shopSubtitleEl = document.createElement('p');
    shopSubtitleEl.style.margin = '0 0 12px';
    shopSubtitleEl.style.fontSize = '12.5px';
    shopSubtitleEl.style.color = '#9fb4d8';

    shopCoinsBannerEl = document.createElement('div');
    shopCoinsBannerEl.style.padding = '9px 12px';
    shopCoinsBannerEl.style.borderRadius = '11px';
    shopCoinsBannerEl.style.background = 'rgba(255, 190, 46, 0.14)';
    shopCoinsBannerEl.style.border = '1px solid rgba(255, 190, 46, 0.35)';
    shopCoinsBannerEl.style.color = '#ffd666';
    shopCoinsBannerEl.style.fontSize = '13px';
    shopCoinsBannerEl.style.fontWeight = '800';
    shopCoinsBannerEl.style.marginBottom = '12px';

    shopItemsContainerEl = document.createElement('div');
    shopItemsContainerEl.style.display = 'grid';
    shopItemsContainerEl.style.gap = '8px';
    shopItemsContainerEl.style.maxHeight = '310px';
    shopItemsContainerEl.style.overflowY = 'auto';
    shopItemsContainerEl.style.marginBottom = '14px';

    shopCloseBtn = document.createElement('button');
    shopCloseBtn.type = 'button';
    shopCloseBtn.style.width = '100%';
    shopCloseBtn.style.padding = '11px 16px';
    shopCloseBtn.style.borderRadius = '12px';
    shopCloseBtn.style.border = 'none';
    shopCloseBtn.style.background = 'linear-gradient(135deg, #2cf5ff, #38ff9c)';
    shopCloseBtn.style.color = '#061021';
    shopCloseBtn.style.fontSize = '13.5px';
    shopCloseBtn.style.fontWeight = '800';
    shopCloseBtn.style.cursor = 'pointer';
    shopCloseBtn.addEventListener('click', closeShopModal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeShopModal();
    });

    card.appendChild(shopTitleEl);
    card.appendChild(shopSubtitleEl);
    card.appendChild(shopCoinsBannerEl);
    card.appendChild(shopItemsContainerEl);
    card.appendChild(shopCloseBtn);
    modal.appendChild(card);
    document.body.appendChild(modal);
    shopModalEl = modal;
  }

  function openSettingsModal() {
    sound.ensureContext();
    sound.playClick();
    if (!settingsModalEl) buildSettingsModal();
    syncLocalizationAndSettingsUI();
    settingsModalEl.style.display = 'flex';
    settingsModalEl.setAttribute('aria-hidden', 'false');
  }

  function closeSettingsModal() {
    sound.playClick();
    if (settingsNicknameInputEl) {
      const val = settingsNicknameInputEl.value.trim().slice(0, 18);
      pilotNickname = val || `Pilot_${countryCode}`;
      saveNickname(pilotNickname);
      persistCurrentRecordToRanking();
    }
    if (settingsModalEl) {
      settingsModalEl.style.display = 'none';
      settingsModalEl.setAttribute('aria-hidden', 'true');
    }
    renderLeaderboardList();
  }

  async function openLeaderboardModal(scope = activeLeaderboardScope) {
    sound.ensureContext();
    sound.playClick();
    activeLeaderboardScope = scope === 'national' ? 'national' : 'international';
    if (!leaderboardModalEl) buildLeaderboardModal();
    syncLocalizationAndSettingsUI();
    renderLeaderboardList();
    leaderboardModalEl.style.display = 'flex';
    leaderboardModalEl.setAttribute('aria-hidden', 'false');

    await onlineLeaderboard.fetchRemoteEntries();
    renderLeaderboardList();
  }

  function closeLeaderboardModal() {
    sound.playClick();
    if (leaderboardModalEl) {
      leaderboardModalEl.style.display = 'none';
      leaderboardModalEl.setAttribute('aria-hidden', 'true');
    }
  }

  function renderLeaderboardList() {
    if (!leaderboardListEl) return;
    const lang = getLang();
    const rows = onlineLeaderboard.getRanking(activeLeaderboardScope, countryCode, 20);

    leaderboardNationalTabEl.style.background = activeLeaderboardScope === 'national'
      ? 'linear-gradient(135deg, rgba(44, 245, 255, 0.28), rgba(56, 255, 156, 0.2))'
      : 'rgba(12, 21, 41, 0.8)';
    leaderboardNationalTabEl.style.borderColor = activeLeaderboardScope === 'national'
      ? '#2cf5ff'
      : 'rgba(156, 250, 255, 0.2)';
    leaderboardNationalTabEl.style.color = activeLeaderboardScope === 'national' ? '#ffffff' : '#b7cbe8';

    leaderboardInternationalTabEl.style.background = activeLeaderboardScope === 'international'
      ? 'linear-gradient(135deg, rgba(44, 245, 255, 0.28), rgba(56, 255, 156, 0.2))'
      : 'rgba(12, 21, 41, 0.8)';
    leaderboardInternationalTabEl.style.borderColor = activeLeaderboardScope === 'international'
      ? '#2cf5ff'
      : 'rgba(156, 250, 255, 0.2)';
    leaderboardInternationalTabEl.style.color = activeLeaderboardScope === 'international' ? '#ffffff' : '#b7cbe8';

    leaderboardListEl.innerHTML = '';
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.style.padding = '22px 12px';
      empty.style.textAlign = 'center';
      empty.style.fontSize = '13px';
      empty.style.color = '#9fb4d8';
      empty.textContent = lang.rankingEmpty;
      leaderboardListEl.appendChild(empty);
      return;
    }

    rows.forEach((item, index) => {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '10px';
      row.style.padding = '9px 11px';
      row.style.borderRadius = '11px';
      row.style.background = 'rgba(8, 14, 28, 0.72)';
      row.style.border = '1px solid rgba(156, 250, 255, 0.1)';

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '9px';
      left.style.minWidth = '0';

      const rankBadge = document.createElement('span');
      rankBadge.style.width = '24px';
      rankBadge.style.fontWeight = '800';
      rankBadge.style.fontSize = '13px';
      rankBadge.style.color = index === 0 ? '#ffbe2e' : index === 1 ? '#e2ecff' : index === 2 ? '#ff9d66' : '#8ea6cf';
      rankBadge.textContent = `#${index + 1}`;

      const cEntry = COUNTRY_MAP[item.country] || COUNTRY_MAP.OTHER;
      const flagSpan = document.createElement('span');
      flagSpan.style.fontSize = '15px';
      flagSpan.textContent = cEntry.flag;

      const nameSpan = document.createElement('span');
      nameSpan.style.fontWeight = '700';
      nameSpan.style.fontSize = '13px';
      nameSpan.style.color = '#eef6ff';
      nameSpan.style.overflow = 'hidden';
      nameSpan.style.textOverflow = 'ellipsis';
      nameSpan.style.whiteSpace = 'nowrap';
      nameSpan.textContent = item.name;

      left.appendChild(rankBadge);
      left.appendChild(flagSpan);
      left.appendChild(nameSpan);

      const scoreSpan = document.createElement('span');
      scoreSpan.style.fontWeight = '800';
      scoreSpan.style.fontSize = '13.5px';
      scoreSpan.style.color = '#38ff9c';
      scoreSpan.style.flexShrink = '0';
      scoreSpan.textContent = String(item.score);

      row.appendChild(left);
      row.appendChild(scoreSpan);
      leaderboardListEl.appendChild(row);
    });
  }

  function buildLeaderboardModal() {
    if (document.getElementById('game-leaderboard-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'game-leaderboard-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.style.position = 'fixed';
    modal.style.inset = '0';
    modal.style.zIndex = '9998';
    modal.style.display = 'none';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.padding = '18px';
    modal.style.background = 'rgba(4, 7, 16, 0.84)';
    modal.style.backdropFilter = 'blur(10px)';

    const card = document.createElement('div');
    card.style.width = '100%';
    card.style.maxWidth = '420px';
    card.style.background = 'linear-gradient(180deg, rgba(16, 26, 52, 0.98), rgba(10, 16, 34, 0.98))';
    card.style.border = '1px solid rgba(44, 245, 255, 0.32)';
    card.style.borderRadius = '20px';
    card.style.padding = '20px';
    card.style.boxShadow = '0 20px 55px rgba(0, 0, 0, 0.65), 0 0 28px rgba(44, 245, 255, 0.14)';
    card.style.color = '#eef6ff';
    card.style.textAlign = 'left';

    leaderboardTitleEl = document.createElement('h2');
    leaderboardTitleEl.style.margin = '0 0 12px';
    leaderboardTitleEl.style.fontSize = '19px';
    leaderboardTitleEl.style.fontWeight = '800';
    leaderboardTitleEl.style.color = '#ffffff';

    const tabsRow = document.createElement('div');
    tabsRow.style.display = 'grid';
    tabsRow.style.gridTemplateColumns = '1fr 1fr';
    tabsRow.style.gap = '8px';
    tabsRow.style.marginBottom = '12px';

    leaderboardNationalTabEl = document.createElement('button');
    leaderboardNationalTabEl.type = 'button';
    leaderboardNationalTabEl.style.padding = '8px 10px';
    leaderboardNationalTabEl.style.borderRadius = '11px';
    leaderboardNationalTabEl.style.border = '1px solid rgba(156, 250, 255, 0.2)';
    leaderboardNationalTabEl.style.fontSize = '12px';
    leaderboardNationalTabEl.style.fontWeight = '700';
    leaderboardNationalTabEl.style.cursor = 'pointer';
    leaderboardNationalTabEl.style.overflow = 'hidden';
    leaderboardNationalTabEl.style.textOverflow = 'ellipsis';
    leaderboardNationalTabEl.style.whiteSpace = 'nowrap';
    leaderboardNationalTabEl.addEventListener('click', () => openLeaderboardModal('national'));

    leaderboardInternationalTabEl = document.createElement('button');
    leaderboardInternationalTabEl.type = 'button';
    leaderboardInternationalTabEl.style.padding = '8px 10px';
    leaderboardInternationalTabEl.style.borderRadius = '11px';
    leaderboardInternationalTabEl.style.border = '1px solid rgba(156, 250, 255, 0.2)';
    leaderboardInternationalTabEl.style.fontSize = '12px';
    leaderboardInternationalTabEl.style.fontWeight = '700';
    leaderboardInternationalTabEl.style.cursor = 'pointer';
    leaderboardInternationalTabEl.addEventListener('click', () => openLeaderboardModal('international'));

    tabsRow.appendChild(leaderboardNationalTabEl);
    tabsRow.appendChild(leaderboardInternationalTabEl);

    leaderboardListEl = document.createElement('div');
    leaderboardListEl.style.display = 'grid';
    leaderboardListEl.style.gap = '7px';
    leaderboardListEl.style.maxHeight = '300px';
    leaderboardListEl.style.overflowY = 'auto';
    leaderboardListEl.style.marginBottom = '14px';

    leaderboardCloseBtn = document.createElement('button');
    leaderboardCloseBtn.type = 'button';
    leaderboardCloseBtn.style.width = '100%';
    leaderboardCloseBtn.style.padding = '11px 16px';
    leaderboardCloseBtn.style.borderRadius = '12px';
    leaderboardCloseBtn.style.border = 'none';
    leaderboardCloseBtn.style.background = 'linear-gradient(135deg, #2cf5ff, #38ff9c)';
    leaderboardCloseBtn.style.color = '#061021';
    leaderboardCloseBtn.style.fontSize = '13.5px';
    leaderboardCloseBtn.style.fontWeight = '800';
    leaderboardCloseBtn.style.cursor = 'pointer';
    leaderboardCloseBtn.addEventListener('click', closeLeaderboardModal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeLeaderboardModal();
    });

    card.appendChild(leaderboardTitleEl);
    card.appendChild(tabsRow);
    card.appendChild(leaderboardListEl);
    card.appendChild(leaderboardCloseBtn);
    modal.appendChild(card);
    document.body.appendChild(modal);
    leaderboardModalEl = modal;
  }

  function createTopIconButton(id, emoji, rightOffsetPx, borderRgba, glowRgba, onClick) {
    if (document.getElementById(id)) return document.getElementById(id);

    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.textContent = emoji;
    btn.style.position = 'fixed';
    btn.style.top = 'calc(14px + env(safe-area-inset-top, 0px))';
    btn.style.right = `calc(${rightOffsetPx}px + env(safe-area-inset-right, 0px))`;
    btn.style.zIndex = '9995';
    btn.style.width = '40px';
    btn.style.height = '40px';
    btn.style.borderRadius = '13px';
    btn.style.border = `1px solid ${borderRgba}`;
    btn.style.background = 'rgba(11, 19, 38, 0.86)';
    btn.style.backdropFilter = 'blur(8px)';
    btn.style.color = '#eef6ff';
    btn.style.fontSize = '18px';
    btn.style.lineHeight = '1';
    btn.style.display = 'flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';
    btn.style.cursor = 'pointer';
    btn.style.boxShadow = `0 8px 24px rgba(0, 0, 0, 0.45), 0 0 14px ${glowRgba}`;
    btn.style.transition = 'transform 0.14s ease, border-color 0.14s ease, background 0.14s ease';

    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      btn.style.transform = 'scale(0.94)';
    });

    btn.addEventListener('pointerup', () => {
      btn.style.transform = 'scale(1)';
    });

    btn.addEventListener('pointerleave', () => {
      btn.style.transform = 'scale(1)';
    });

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });

    document.body.appendChild(btn);
    return btn;
  }

  function buildTopRightSettingsButton() {
    if (!document.getElementById('coins-hud-badge')) {
      const coinBadge = document.createElement('div');
      coinBadge.id = 'coins-hud-badge';
      coinBadge.style.position = 'fixed';
      coinBadge.style.top = 'calc(14px + env(safe-area-inset-top, 0px))';
      coinBadge.style.right = 'calc(152px + env(safe-area-inset-right, 0px))';
      coinBadge.style.zIndex = '9995';
      coinBadge.style.height = '40px';
      coinBadge.style.padding = '0 11px';
      coinBadge.style.borderRadius = '13px';
      coinBadge.style.border = '1px solid rgba(255, 190, 46, 0.42)';
      coinBadge.style.background = 'rgba(11, 19, 38, 0.86)';
      coinBadge.style.backdropFilter = 'blur(8px)';
      coinBadge.style.color = '#ffd666';
      coinBadge.style.fontSize = '13px';
      coinBadge.style.fontWeight = '800';
      coinBadge.style.display = 'flex';
      coinBadge.style.alignItems = 'center';
      coinBadge.style.justifyContent = 'center';
      coinBadge.style.cursor = 'pointer';
      coinBadge.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.45), 0 0 14px rgba(255, 190, 46, 0.14)';
      coinBadge.addEventListener('click', (e) => {
        e.stopPropagation();
        openShopModal();
      });
      document.body.appendChild(coinBadge);
      coinsHudBadgeEl = coinBadge;
      updateCoinsHud();
    }

    topShopBtn = createTopIconButton(
      'top-shop-btn',
      '🏪',
      106,
      'rgba(255, 190, 46, 0.42)',
      'rgba(255, 190, 46, 0.14)',
      openShopModal
    );

    topLeaderboardBtn = createTopIconButton(
      'top-leaderboard-btn',
      '🏆',
      60,
      'rgba(44, 245, 255, 0.36)',
      'rgba(44, 245, 255, 0.14)',
      () => openLeaderboardModal(activeLeaderboardScope)
    );

    topRightGearBtn = createTopIconButton(
      'top-right-settings-btn',
      '⚙️',
      14,
      'rgba(44, 245, 255, 0.36)',
      'rgba(44, 245, 255, 0.14)',
      openSettingsModal
    );
  }

  function buildSettingsModal() {
    if (document.getElementById('game-settings-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'game-settings-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.style.position = 'fixed';
    modal.style.inset = '0';
    modal.style.zIndex = '9999';
    modal.style.display = 'none';
    modal.style.alignItems = 'center';
    modal.style.justifyContent = 'center';
    modal.style.padding = '18px';
    modal.style.background = 'rgba(4, 7, 16, 0.84)';
    modal.style.backdropFilter = 'blur(10px)';

    const card = document.createElement('div');
    card.style.width = '100%';
    card.style.maxWidth = '410px';
    card.style.background = 'linear-gradient(180deg, rgba(16, 26, 52, 0.98), rgba(10, 16, 34, 0.98))';
    card.style.border = '1px solid rgba(44, 245, 255, 0.32)';
    card.style.borderRadius = '20px';
    card.style.padding = '22px 20px';
    card.style.boxShadow = '0 20px 55px rgba(0, 0, 0, 0.65), 0 0 28px rgba(44, 245, 255, 0.14)';
    card.style.color = '#eef6ff';
    card.style.textAlign = 'left';

    settingsTitleEl = document.createElement('h2');
    settingsTitleEl.style.margin = '0 0 4px';
    settingsTitleEl.style.fontSize = '20px';
    settingsTitleEl.style.fontWeight = '800';
    settingsTitleEl.style.color = '#ffffff';

    settingsSubtitleEl = document.createElement('p');
    settingsSubtitleEl.style.margin = '0 0 14px';
    settingsSubtitleEl.style.fontSize = '13px';
    settingsSubtitleEl.style.color = '#9fb4d8';

    // Apelido
    const nickGroup = document.createElement('div');
    nickGroup.style.marginBottom = '12px';
    settingsNicknameLabelEl = document.createElement('div');
    styleSectionLabel(settingsNicknameLabelEl);

    settingsNicknameInputEl = document.createElement('input');
    settingsNicknameInputEl.type = 'text';
    settingsNicknameInputEl.maxLength = 18;
    styleInputElement(settingsNicknameInputEl);
    settingsNicknameInputEl.addEventListener('change', (e) => {
      const val = e.target.value.trim().slice(0, 18);
      pilotNickname = val || `Pilot_${countryCode}`;
      saveNickname(pilotNickname);
      persistCurrentRecordToRanking();
    });
    nickGroup.appendChild(settingsNicknameLabelEl);
    nickGroup.appendChild(settingsNicknameInputEl);

    // Idioma
    const langGroup = document.createElement('div');
    langGroup.style.marginBottom = '12px';
    settingsLangLabelEl = document.createElement('div');
    styleSectionLabel(settingsLangLabelEl);

    settingsLangSelectEl = document.createElement('select');
    styleSelectElement(settingsLangSelectEl);
    LANGUAGE_CODES.forEach((code) => {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = LANGUAGES[code].nativeName;
      settingsLangSelectEl.appendChild(opt);
    });
    settingsLangSelectEl.addEventListener('change', (e) => {
      setLanguage(e.target.value);
    });
    langGroup.appendChild(settingsLangLabelEl);
    langGroup.appendChild(settingsLangSelectEl);

    // País (catálogo completo)
    const countryGroup = document.createElement('div');
    countryGroup.style.marginBottom = '14px';
    settingsCountryLabelEl = document.createElement('div');
    styleSectionLabel(settingsCountryLabelEl);

    settingsCountrySelectEl = document.createElement('select');
    styleSelectElement(settingsCountrySelectEl);
    COUNTRY_CODES.forEach((code) => {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = getCountryLabel(code);
      settingsCountrySelectEl.appendChild(opt);
    });
    settingsCountrySelectEl.addEventListener('change', (e) => {
      setCountry(e.target.value);
    });
    countryGroup.appendChild(settingsCountryLabelEl);
    countryGroup.appendChild(settingsCountrySelectEl);

    // Toggles de Áudio e Tremor de Tela
    const togglesBox = document.createElement('div');
    togglesBox.style.display = 'grid';
    togglesBox.style.gap = '10px';
    togglesBox.style.marginBottom = '16px';
    togglesBox.style.padding = '12px';
    togglesBox.style.borderRadius = '12px';
    togglesBox.style.background = 'rgba(8, 14, 28, 0.72)';
    togglesBox.style.border = '1px solid rgba(156, 250, 255, 0.14)';

    function createToggleRow() {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '10px';

      const label = document.createElement('span');
      label.style.fontSize = '13px';
      label.style.fontWeight = '600';
      label.style.color = '#dce8ff';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.padding = '6px 12px';
      btn.style.borderRadius = '999px';
      btn.style.border = '1px solid rgba(44, 245, 255, 0.35)';
      btn.style.fontSize = '12px';
      btn.style.fontWeight = '700';
      btn.style.cursor = 'pointer';
      btn.style.minWidth = '92px';

      row.appendChild(label);
      row.appendChild(btn);
      return { row, label, btn };
    }

    const soundRow = createToggleRow();
    settingsSoundLabelEl = soundRow.label;
    settingsSoundToggleBtn = soundRow.btn;
    settingsSoundToggleBtn.addEventListener('click', () => {
      sound.toggleMute();
      renderSoundButton();
      syncLocalizationAndSettingsUI();
    });

    const shakeRow = createToggleRow();
    settingsShakeLabelEl = shakeRow.label;
    settingsShakeToggleBtn = shakeRow.btn;
    settingsShakeToggleBtn.addEventListener('click', () => {
      sound.ensureContext();
      sound.playClick();
      screenShakeEnabled = !screenShakeEnabled;
      if (!screenShakeEnabled) screenShake = 0;
      saveScreenShake(screenShakeEnabled);
      syncLocalizationAndSettingsUI();
    });

    togglesBox.appendChild(soundRow.row);
    togglesBox.appendChild(shakeRow.row);

    settingsCloseBtn = document.createElement('button');
    settingsCloseBtn.type = 'button';
    settingsCloseBtn.style.width = '100%';
    settingsCloseBtn.style.padding = '12px 16px';
    settingsCloseBtn.style.borderRadius = '12px';
    settingsCloseBtn.style.border = 'none';
    settingsCloseBtn.style.background = 'linear-gradient(135deg, #2cf5ff, #38ff9c)';
    settingsCloseBtn.style.color = '#061021';
    settingsCloseBtn.style.fontSize = '14px';
    settingsCloseBtn.style.fontWeight = '800';
    settingsCloseBtn.style.cursor = 'pointer';
    settingsCloseBtn.addEventListener('click', closeSettingsModal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeSettingsModal();
    });

    card.appendChild(settingsTitleEl);
    card.appendChild(settingsSubtitleEl);
    card.appendChild(nickGroup);
    card.appendChild(langGroup);
    card.appendChild(countryGroup);
    card.appendChild(togglesBox);
    card.appendChild(settingsCloseBtn);
    modal.appendChild(card);
    document.body.appendChild(modal);
    settingsModalEl = modal;
  }

  function buildMenuControls() {
    if (!startOverlay) return;
    const anchor = modeDescriptionEl ? modeDescriptionEl.parentNode : startOverlay;
    if (!anchor || document.getElementById('menu-difficulty-and-settings')) return;

    const container = document.createElement('div');
    container.id = 'menu-difficulty-and-settings';
    container.style.margin = '10px 0 8px';
    container.style.textAlign = 'center';

    difficultyTitleEl = document.createElement('div');
    styleSectionLabel(difficultyTitleEl);

    const diffRow = document.createElement('div');
    diffRow.style.display = 'grid';
    diffRow.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
    diffRow.style.gap = '6px';

    Object.keys(DIFFICULTY_PRESETS).forEach((id) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.padding = '7px 5px';
      btn.style.borderRadius = '10px';
      btn.style.border = '1px solid rgba(156, 250, 255, 0.22)';
      btn.style.background = 'rgba(13, 23, 45, 0.75)';
      btn.style.color = '#dce8ff';
      btn.style.fontSize = '12px';
      btn.style.fontWeight = '700';
      btn.style.cursor = 'pointer';
      btn.style.transition = 'all 0.15s ease';
      btn.addEventListener('click', () => setDifficulty(id));
      difficultyButtons[id] = btn;
      diffRow.appendChild(btn);
    });

    difficultyHintEl = document.createElement('div');
    difficultyHintEl.style.fontSize = '11.5px';
    difficultyHintEl.style.color = '#8ea6cf';
    difficultyHintEl.style.marginTop = '6px';
    difficultyHintEl.style.minHeight = '16px';

    container.appendChild(difficultyTitleEl);
    container.appendChild(diffRow);
    container.appendChild(difficultyHintEl);

    if (modeDescriptionEl && modeDescriptionEl.nextSibling) {
      anchor.insertBefore(container, modeDescriptionEl.nextSibling);
    } else {
      anchor.appendChild(container);
    }
  }

  function applyToggleBtnStyle(btn, isOn) {
    if (!btn) return;
    const lang = getLang();
    btn.textContent = isOn ? lang.enabledLabel : lang.disabledLabel;
    btn.style.background = isOn ? 'rgba(56, 255, 156, 0.2)' : 'rgba(255, 46, 147, 0.16)';
    btn.style.borderColor = isOn ? '#38ff9c' : 'rgba(255, 46, 147, 0.45)';
    btn.style.color = isOn ? '#b8ffda' : '#ffb8d9';
  }

  function syncLocalizationAndSettingsUI() {
    const lang = getLang();
    const diff = getDifficulty();

    updateCoinsHud();

    if (topShopBtn) {
      topShopBtn.title = lang.shopBtn;
      topShopBtn.setAttribute('aria-label', lang.shopBtn);
    }

    if (topLeaderboardBtn) {
      topLeaderboardBtn.title = lang.leaderboardBtn;
      topLeaderboardBtn.setAttribute('aria-label', lang.leaderboardBtn);
    }

    if (topRightGearBtn) {
      topRightGearBtn.title = lang.settingsBtn;
      topRightGearBtn.setAttribute('aria-label', lang.settingsBtn);
    }

    if (modeRecordBtn) modeRecordBtn.textContent = lang.modeRecordBtn;
    if (modeChallengeBtn) modeChallengeBtn.textContent = lang.modeChallengeBtn;
    if (resumeBtn) resumeBtn.textContent = lang.resumeBtn;
    if (restartFromPauseBtn) restartFromPauseBtn.textContent = lang.restartBtn;
    if (menuBtn) menuBtn.textContent = lang.menuBtn;

    const pauseHeading = pauseOverlay ? pauseOverlay.querySelector('h2') : null;
    if (pauseHeading) pauseHeading.textContent = lang.pauseTitle;

    if (difficultyTitleEl) difficultyTitleEl.textContent = lang.difficultyLabel;

    Object.entries(difficultyButtons).forEach(([id, btn]) => {
      const selected = id === diff.id;
      const dText = lang.difficulties[id];
      btn.textContent = dText ? dText.label : id;
      btn.classList.toggle('selected', selected);
      btn.style.background = selected
        ? 'linear-gradient(135deg, rgba(44, 245, 255, 0.26), rgba(56, 255, 156, 0.2))'
        : 'rgba(13, 23, 45, 0.75)';
      btn.style.borderColor = selected ? '#2cf5ff' : 'rgba(156, 250, 255, 0.22)';
      btn.style.color = selected ? '#ffffff' : '#c3d5f5';
      btn.style.boxShadow = selected ? '0 0 12px rgba(44, 245, 255, 0.22)' : 'none';
    });

    if (difficultyHintEl) {
      const dText = lang.difficulties[diff.id] || lang.difficulties.normal;
      difficultyHintEl.textContent = `${dText.label} (${diff.scoreMult.toFixed(2).replace('.', ',')}x) — ${dText.summary}`;
    }

    if (shopModalEl) {
      shopTitleEl.textContent = `🏪 ${lang.shopTitle}`;
      shopSubtitleEl.textContent = lang.shopSubtitle;
      shopCloseBtn.textContent = lang.closeSettingsBtn;
      renderShopItems();
    }

    if (settingsModalEl) {
      settingsTitleEl.textContent = lang.settingsTitle;
      settingsSubtitleEl.textContent = lang.settingsSubtitle;
      settingsNicknameLabelEl.textContent = lang.nicknameLabel;
      settingsNicknameInputEl.placeholder = lang.nicknamePlaceholder;
      settingsNicknameInputEl.value = pilotNickname;
      settingsLangLabelEl.textContent = lang.languageLabel;
      settingsCountryLabelEl.textContent = lang.countryLabel;
      settingsSoundLabelEl.textContent = lang.soundEffectsLabel;
      settingsShakeLabelEl.textContent = lang.screenShakeLabel;
      settingsCloseBtn.textContent = lang.closeSettingsBtn;

      settingsLangSelectEl.value = languageKey;

      Array.from(settingsCountrySelectEl.options).forEach((opt) => {
        opt.textContent = getCountryLabel(opt.value);
      });
      settingsCountrySelectEl.value = countryCode;

      applyToggleBtnStyle(settingsSoundToggleBtn, !sound.muted);
      applyToggleBtnStyle(settingsShakeToggleBtn, screenShakeEnabled);
    }

    if (leaderboardModalEl) {
      leaderboardTitleEl.textContent = `🏆 ${lang.leaderboardTitle}`;
      leaderboardNationalTabEl.textContent = lang.nationalTab(getCountryLabel(countryCode));
      leaderboardInternationalTabEl.textContent = lang.internationalTab;
      leaderboardCloseBtn.textContent = lang.closeSettingsBtn;
      renderLeaderboardList();
    }

    renderSoundButton();
  }

  function setDifficulty(diffId) {
    if (!DIFFICULTY_PRESETS[diffId]) return;
    sound.ensureContext();
    sound.playClick();
    difficultyKey = diffId;
    saveDifficulty(diffId);
    syncLocalizationAndSettingsUI();
  }

  function setLanguage(langId) {
    if (!LANGUAGES[langId]) return;
    sound.ensureContext();
    sound.playClick();
    languageKey = langId;
    saveLanguage(langId);
    syncModeMenuUI();
    updateHud();
  }

  function setCountry(code) {
    if (!COUNTRY_MAP[code]) return;
    sound.ensureContext();
    sound.playClick();
    countryCode = code;
    saveCountry(code);
    persistCurrentRecordToRanking();
    syncLocalizationAndSettingsUI();
  }

  function syncModeMenuUI() {
    const lang = getLang();
    const isChallenge = gameMode === 'challenge';
    modeRecordBtn.classList.toggle('selected', !isChallenge);
    modeChallengeBtn.classList.toggle('selected', isChallenge);
    challengeMenuBoxEl.classList.toggle('show', isChallenge);

    if (!isChallenge) {
      modeDescriptionEl.textContent = lang.recordDesc;
      startBtn.textContent = lang.playBtn;
    } else {
      const ch = getActiveChallenge();
      const nextDifficultyLevel = ch.tier * 5 + 1;
      modeDescriptionEl.textContent = lang.challengeDesc(ch.level, ch.tier, nextDifficultyLevel);
      menuLevelTitleEl.textContent = lang.menuLevelTitle(ch.level, ch.name, ch.tier);
      menuLevelGoalEl.textContent = lang.menuLevelGoal(ch.goalLabel);
      startBtn.textContent = lang.startChallengeBtn(ch.level);
    }

    syncLocalizationAndSettingsUI();
  }

  function setMode(mode) {
    sound.ensureContext();
    sound.playClick();
    gameMode = mode;
    if (mode === 'challenge') {
      currentChallengeLevel = Math.max(1, unlockedChallengeLevel);
    }
    syncModeMenuUI();
    updateHud();
  }

  function renderSoundButton() {
    const lang = getLang();
    soundBtn.classList.toggle('muted', sound.muted);
    soundBtn.title = sound.muted ? lang.soundOn : lang.soundOff;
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
    const lang = getLang();
    const isChallenge = gameMode === 'challenge';
    challengeHudPillEl.classList.toggle('show', isChallenge);
    updateCoinsHud();

    if (!isChallenge) {
      primaryStatLabelEl.textContent = lang.pointsStat;
      secondaryStatLabelEl.textContent = lang.recordStat;
      scoreEl.textContent = String(Math.floor(score));
      bestEl.textContent = String(bestScore);
    } else {
      const ch = getActiveChallenge();
      const prog = Math.min(ch.target, getChallengeProgressValue());
      primaryStatLabelEl.textContent = lang.pointsStat;
      secondaryStatLabelEl.textContent = lang.tierStat;
      scoreEl.textContent = String(Math.floor(score));
      bestEl.textContent = `${ch.tier}x`;
      challengeLevelLabelEl.textContent = `${lang.levelPrefix} ${ch.level}`;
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
      pulseStatusEl.textContent = lang.pulseActive;
      pulseStatusEl.className = 'active';
      pulseBtnSubEl.textContent = `${pulseActiveTimer.toFixed(1)}s`;
    } else {
      const pct = Math.max(0, Math.min(100, pulseCharge));
      pulseBarFillEl.style.width = `${pct}%`;
      pulseBarFillEl.classList.remove('active');
      if (pulseCharge >= 100) {
        pulseStatusEl.textContent = lang.pulseReady;
        pulseStatusEl.className = 'ready';
        pulseBtnSubEl.textContent = lang.pulseActivate;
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
    coinPool.releaseAll();
    particlePool.releaseAll();
    player.trail.length = 0;

    score = 0;
    coinsEarnedInRun = 0;
    elapsedTime = 0;
    crystalCombo = 0;
    crystalsInRun = 0;
    pulseKillsInRun = 0;
    screenShake = 0;
    hitFlash = 0;
    pulseCharge = getInitialPulseCharge();
    pulseActiveTimer = 0;
    pulseWaveRadius = 0;
    pulseWaveAlpha = 0;
    obstacleSpawnTimer = 0.25;
    crystalSpawnTimer = 0.75;
    coinSpawnTimer = 1.05;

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
    const lang = getLang();
    const ch = getActiveChallenge();
    gameState = 'levelclear';
    clearKeys();
    sound.playLevelClear();
    addCoins(15 + ch.tier * 5);
    spawnBurst(player.x, player.y, '#38ff9c', 26, 230);

    const nextLvlNumber = ch.level + 1;
    const nextChallenge = getChallengeForLevel(nextLvlNumber);
    const tierIncreased = nextChallenge.tier > ch.tier;

    if (nextLvlNumber > unlockedChallengeLevel) {
      unlockedChallengeLevel = nextLvlNumber;
      saveUnlockedLevel(unlockedChallengeLevel);
    }

    endBadgeEl.textContent = lang.levelClearedBadge(ch.level);
    endTitleEl.textContent = tierIncreased ? lang.tierUnlockedTitle(nextChallenge.tier) : lang.levelClearedTitle;
    endSubtitleEl.textContent = tierIncreased
      ? lang.tierUnlockedSub(nextLvlNumber, nextChallenge.tier)
      : lang.levelClearedSub(ch.goalLabel, nextLvlNumber);
    finalLeftLabelEl.textContent = lang.goalLabel;
    finalRightLabelEl.textContent = lang.nextLabel;
    finalScoreEl.textContent = `${ch.target}/${ch.target}`;
    finalBestEl.textContent = `${lang.levelPrefix} ${nextLvlNumber}`;
    retryBtn.textContent = lang.nextLevelBtn(nextLvlNumber);

    newRecordTagEl.classList.remove('show');
    updateHud();
    syncModeMenuUI();
    syncOverlays();
  }

  function triggerGameOver() {
    if (gameState === 'gameover' || gameState === 'levelclear') return;
    const lang = getLang();
    const diff = getDifficulty();
    const diffText = lang.difficulties[diff.id] ? lang.difficulties[diff.id].label : diff.id;

    gameState = 'gameover';
    clearKeys();
    screenShake = screenShakeEnabled ? 14 : 0;
    hitFlash = 0.45;
    sound.playExplosion();

    spawnBurst(player.x, player.y, '#ff2e93', 28, 260);
    spawnBurst(player.x, player.y, '#2cf5ff', 16, 190);

    const finalPts = Math.floor(score);
    let isNewRecord = false;
    if (gameMode === 'record' && finalPts > bestScore) {
      saveBestScore(finalPts);
      isNewRecord = true;
    } else if (bestScore > 0) {
      persistCurrentRecordToRanking();
    }

    endBadgeEl.textContent = lang.shipDestroyedBadge;
    endTitleEl.textContent = lang.gameOverTitle;
    newRecordTagEl.classList.toggle('show', isNewRecord);

    if (gameMode === 'record') {
      endSubtitleEl.textContent = lang.gameOverRecordSub(diffText, getCountryLabel(countryCode));
      finalLeftLabelEl.textContent = lang.scoreLabel;
      finalRightLabelEl.textContent = lang.bestLabel;
      finalScoreEl.textContent = String(finalPts);
      finalBestEl.textContent = String(bestScore);
      bestEl.textContent = String(bestScore);
      retryBtn.textContent = lang.retryBtn;
    } else {
      const ch = getActiveChallenge();
      endSubtitleEl.textContent = lang.gameOverChallengeSub(ch.level, ch.goalLabel, ch.tier);
      finalLeftLabelEl.textContent = lang.progressLabel;
      finalRightLabelEl.textContent = lang.currentLevelLabel;
      finalScoreEl.textContent = `${Math.min(ch.target, getChallengeProgressValue())}/${ch.target}`;
      finalBestEl.textContent = `${ch.level}`;
      retryBtn.textContent = lang.retryChallengeBtn(ch.level);
    }

    updateHud();
    syncOverlays();
  }

  function handleRetryButton() {
    if (gameState === 'levelclear' && gameMode === 'challenge') {
      currentChallengeLevel += 1;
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
  // 8. PARTÍCULAS, OBSTÁCULOS, CRISTAIS, MOEDAS E PULSO PROTETOR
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
    const diff = getDifficulty();
    const ch = gameMode === 'challenge' ? getActiveChallenge() : null;
    const speedMult = (ch ? ch.speedMult : 1) * diff.speedMult;
    const difficulty = Math.min(elapsedTime / 42, 1.95);
    const roll = Math.random();

    if (roll < 0.55) {
      obs.kind = 'meteor';
      obs.radius = 18 + Math.random() * 14;
      obs.color = '#ff7a33';
      obs.shape = createMeteorShape();
    } else if (roll < 0.85) {
      obs.kind = 'orb';
      obs.radius = 13 + Math.random() * 6;
      obs.color = '#ff2e93';
    } else {
      obs.kind = 'block';
      obs.radius = 18 + Math.random() * 11;
      obs.color = '#ff2e93';
    }

    obs.x = obs.radius + 16 + Math.random() * Math.max(40, viewWidth - (obs.radius + 16) * 2);
    obs.y = -obs.radius - 18;

    const baseSpeed = (195 + difficulty * 195) * (0.9 + Math.random() * 0.45) * speedMult;
    obs.vy = obs.kind === 'orb' ? baseSpeed * 1.24 : baseSpeed;
    obs.vx = obs.kind === 'orb'
      ? ((Math.random() < 0.5 ? -1 : 1) * (65 + Math.random() * 105) * speedMult)
      : ((Math.random() - 0.5) * 55 * speedMult);

    obs.rot = Math.random() * Math.PI * 2;
    obs.rotSpeed = obs.kind === 'orb' ? 0 : ((Math.random() - 0.5) * 4.4);
  }

  function spawnCrystal() {
    const c = crystalPool.acquire();
    const diff = getDifficulty();
    const speedMult = (gameMode === 'challenge' ? getActiveChallenge().speedMult : 1) * Math.sqrt(diff.speedMult);
    c.radius = 12;
    c.x = 26 + Math.random() * Math.max(40, viewWidth - 52);
    c.y = -20;
    c.vy = (145 + Math.random() * 70 + Math.min(elapsedTime * 1.6, 105)) * Math.min(1.85, 0.9 + speedMult * 0.2);
    c.phase = Math.random() * Math.PI * 2;
  }

  function spawnCoin() {
    const m = coinPool.acquire();
    m.radius = 11;
    m.x = 26 + Math.random() * Math.max(40, viewWidth - 52);
    m.y = -20;
    m.vy = 150 + Math.random() * 65;
    m.value = Math.random() < 0.2 ? 10 : 5;
    m.phase = Math.random() * Math.PI * 2;
  }

  function activateShieldPulse() {
    if (gameState !== 'playing' || pulseCharge < 100 || pulseActiveTimer > 0) return;

    const diff = getDifficulty();
    pulseCharge = 0;
    pulseActiveTimer = PULSE_DURATION;
    pulseWaveRadius = player.radius;
    pulseWaveAlpha = 0.95;
    if (screenShakeEnabled) screenShake = 7;
    sound.playPulseWave();

    spawnBurst(player.x, player.y, '#38ff9c', 22, 240);

    const blastRadius = Math.max(150, Math.min(viewWidth, viewHeight) * 0.36);
    for (let i = obstaclePool.active.length - 1; i >= 0; i--) {
      const obs = obstaclePool.active[i];
      if (Math.hypot(obs.x - player.x, obs.y - player.y) <= blastRadius + obs.radius) {
        spawnBurst(obs.x, obs.y, obs.color, 10, 180);
        score += 25 * diff.scoreMult;
        addCoins(1);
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

  function applyMagnetPull(item, dt, magnetRadius) {
    if (magnetRadius <= 0) return;
    const dx = player.x - item.x;
    const dy = player.y - item.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1 && dist < magnetRadius) {
      const pullSpeed = 290 * (1 - dist / magnetRadius) + 120;
      item.x += (dx / dist) * pullSpeed * dt;
      item.y += (dy / dist) * pullSpeed * dt;
    }
  }

  function updatePlaying(dt) {
    const diff = getDifficulty();
    const magnetRadius = getMagnetRadius();
    elapsedTime += dt;
    score += dt * (15 + Math.min(elapsedTime * 0.5, 28)) * diff.scoreMult;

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
      const keyboardSpeed = Math.max(360, viewWidth * 0.85) * diff.playerSpeedMult;
      player.x = Math.min(Math.max(player.x + (moveX / len) * keyboardSpeed * dt, minX), maxX);
      player.y = Math.min(Math.max(player.y + (moveY / len) * keyboardSpeed * dt, minY), maxY);
      player.targetX = player.x;
      player.targetY = player.y;
      pointerState.hasTarget = false;
    } else if (pointerState.hasTarget) {
      const followFactor = 1 - Math.exp(-24 * diff.playerSpeedMult * dt);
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
    const spawnMult = (ch ? ch.spawnMult : 1) * diff.spawnMult;

    obstacleSpawnTimer -= dt;
    if (obstacleSpawnTimer <= 0) {
      spawnObstacle();
      const interval = Math.max(0.14, (0.62 - elapsedTime * 0.014) / spawnMult);
      obstacleSpawnTimer = interval * (0.72 + Math.random() * 0.45);
    }

    crystalSpawnTimer -= dt;
    if (crystalSpawnTimer <= 0) {
      spawnCrystal();
      crystalSpawnTimer = (ch && ch.kind === 'crystals' ? 0.85 : 1.15) + Math.random() * 0.8;
    }

    coinSpawnTimer -= dt;
    if (coinSpawnTimer <= 0) {
      spawnCoin();
      coinSpawnTimer = 1.25 + Math.random() * 1.1;
    }

    for (let i = coinPool.active.length - 1; i >= 0; i--) {
      const m = coinPool.active[i];
      m.y += m.vy * dt;
      m.phase += 5 * dt;
      m.x += Math.cos(m.phase) * 20 * dt;
      applyMagnetPull(m, dt, magnetRadius);

      if (m.y - m.radius > viewHeight + 30) {
        coinPool.releaseAt(i);
        continue;
      }

      if (Math.hypot(m.x - player.x, m.y - player.y) < m.radius + player.radius + 6) {
        addCoins(m.value);
        score += 15 * diff.scoreMult;
        sound.playCoin();
        spawnBurst(m.x, m.y, '#ffbe2e', 10, 140);
        coinPool.releaseAt(i);
      }
    }

    for (let i = crystalPool.active.length - 1; i >= 0; i--) {
      const c = crystalPool.active[i];
      c.y += c.vy * dt;
      c.phase += 6 * dt;
      c.x += Math.sin(c.phase) * 28 * dt;
      applyMagnetPull(c, dt, magnetRadius);

      if (c.y - c.radius > viewHeight + 30) {
        crystalCombo = 0;
        crystalPool.releaseAt(i);
        continue;
      }

      if (Math.hypot(c.x - player.x, c.y - player.y) < c.radius + player.radius + 5) {
        crystalCombo += 1;
        crystalsInRun += 1;
        score += (40 + Math.min(crystalCombo * 10, 60)) * diff.scoreMult;
        pulseCharge = Math.min(100, pulseCharge + getCrystalPulseGain());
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
      if (dist < obs.radius + player.radius - diff.hitboxPadding) {
        if (shieldActive) {
          score += 30 * diff.scoreMult;
          addCoins(1);
          pulseKillsInRun += 1;
          if (screenShakeEnabled) screenShake = Math.max(screenShake, 5);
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
    const useGoldCore = Boolean(upgradesState.goldCoreUnlocked && upgradesState.goldCoreEquipped);
    const primaryStroke = useGoldCore ? '#ffbe2e' : '#2cf5ff';
    const primaryFill = useGoldCore ? '#472c09' : '#13274c';
    const hullFill = useGoldCore ? '#6e430c' : '#1b3b6f';
    const hullStroke = useGoldCore ? '#ffe07d' : '#9cfaff';

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    const flameLen = r * (0.72 + Math.sin(timeSec * 36) * 0.22);
    const flameGrad = ctx.createLinearGradient(0, r * 0.65, 0, r * 0.65 + flameLen);
    flameGrad.addColorStop(0, '#ffffff');
    flameGrad.addColorStop(0.35, primaryStroke);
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

    ctx.shadowColor = primaryStroke;
    ctx.shadowBlur = 16;
    ctx.fillStyle = primaryFill;
    ctx.strokeStyle = primaryStroke;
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

    ctx.fillStyle = hullFill;
    ctx.strokeStyle = hullStroke;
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
    ctx.shadowColor = primaryStroke;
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

    if (screenShakeEnabled && screenShake > 0.2) {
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

    for (let i = 0; i < coinPool.active.length; i++) {
      const m = coinPool.active[i];
      const scaleX = Math.max(0.28, Math.abs(Math.cos(m.phase)));
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(scaleX, 1);
      ctx.shadowColor = '#ffbe2e';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffbe2e';
      ctx.strokeStyle = '#fff0a8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#7a4900';
      ctx.beginPath();
      ctx.arc(0, 0, m.radius * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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

    const trailColor = (upgradesState.goldCoreUnlocked && upgradesState.goldCoreEquipped)
      ? '255, 190, 46'
      : '44, 245, 255';

    for (let i = player.trail.length - 1; i >= 0; i--) {
      const t = player.trail[i];
      const ratio = 1 - i / player.trail.length;
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.tilt || 0);
      ctx.fillStyle = `rgba(${trailColor}, ${ratio * 0.14})`;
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
      if (shopModalEl && shopModalEl.style.display === 'flex') {
        closeShopModal();
        return;
      }
      if (settingsModalEl && settingsModalEl.style.display === 'flex') {
        closeSettingsModal();
        return;
      }
      if (leaderboardModalEl && leaderboardModalEl.style.display === 'flex') {
        closeLeaderboardModal();
        return;
      }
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
    syncLocalizationAndSettingsUI();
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
  buildTopRightSettingsButton();
  buildMenuControls();
  buildSettingsModal();
  buildLeaderboardModal();
  buildShopModal();
  renderSoundButton();
  resizeCanvas();
  resetRunState();
  syncModeMenuUI();
  syncOverlays();
  onlineLeaderboard.fetchRemoteEntries().then(() => renderLeaderboardList());
  requestAnimationFrame(gameLoop);
})();