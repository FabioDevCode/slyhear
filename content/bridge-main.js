// Pont MAIN world : s'injecte dans toutes les frames youtube.com mais ne
// s'active QUE dans notre iframe de lecture masquée (id 'yta-player-iframe').
// Il contrôle le player interne de la page de lecture (#movie_player) —
// playVideo, pauseVideo, seekTo, getCurrentTime, getDuration, getPlayerState,
// setVolume, loadVideoById (lecture immédiate), cueVideoById (chargé en
// pause) — et communique avec player.js (monde isolé de la page parente) par
// postMessage same-origin : messages préfixés « yta- », origine vérifiée.
// Le changement de piste via loadVideoById/cueVideoById reste dans le même
// document : l'activation utilisateur survit, l'autoplay n'est plus bloqué.

(() => {
  if (window.top === window.self) return;
  let frameId = null;
  try {
    frameId = window.frameElement ? window.frameElement.id : null;
  } catch {
    return;
  }
  if (frameId !== 'yta-player-iframe') return;

  const VALID_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?youtube\.com$/;
  const POLL_MS = 250;
  const PROGRESS_MS = 1000;
  const QUALITY_RETRY_MAX = 12;
  const QUALITY_RETRY_MS = 500;

  let api = null;
  let lastVideoId = null;
  let lastState = null;
  let lastProgressAt = 0;
  let qualityTimer = null;

  function post(message) {
    try {
      window.parent.postMessage(message, '*');
    } catch {
      /* iframe détachée : ignore */
    }
  }

  function call(method, args) {
    if (!api || typeof api[method] !== 'function') return undefined;
    return api[method].apply(api, args || []);
  }

  function snapshot() {
    let videoId = null;
    let state = null;
    let currentTime = null;
    let duration = null;
    try {
      videoId = typeof api.getVideoId === 'function' ? api.getVideoId() : null;
    } catch {
      videoId = null;
    }
    try {
      state = typeof api.getPlayerState === 'function' ? api.getPlayerState() : null;
    } catch {
      state = null;
    }
    try {
      currentTime = typeof api.getCurrentTime === 'function' ? api.getCurrentTime() : null;
    } catch {
      currentTime = null;
    }
    try {
      duration = typeof api.getDuration === 'function' ? api.getDuration() : null;
    } catch {
      duration = null;
    }
    return { videoId, state, currentTime, duration };
  }

  // Qualité vidéo minimale systématique (AGENTS.md) : l'image n'est jamais
  // affichée, on force la plus petite qualité disponible après chaque
  // chargement de piste. Le niveau le plus bas est pris DYNAMIQUEMENT comme
  // dernier élément de getAvailableQualityLevels() (souvent 'tiny'/144p,
  // mais certaines vidéos ne l'offrent pas — jamais codé en dur). L'audio
  // est un flux DASH indépendant : son débit n'est pas affecté.
  function scheduleMinQuality() {
    if (qualityTimer) {
      clearTimeout(qualityTimer);
      qualityTimer = null;
    }
    let attempts = 0;
    const attempt = () => {
      qualityTimer = null;
      // Repli sans #movie_player (pilotage direct du <video>) : aucun
      // contrôle de qualité possible via l'API interne, on n'y touche pas.
      if (!api || typeof api.getAvailableQualityLevels !== 'function') return;
      let levels = null;
      try {
        levels = api.getAvailableQualityLevels();
      } catch {
        levels = null;
      }
      // Timing YouTube : niveaux pas encore annoncés → court retry borné
      // (pas de boucle agressive), les changements d'état relanceront aussi.
      if (!Array.isArray(levels) || levels.length === 0) {
        if (attempts < QUALITY_RETRY_MAX) {
          attempts += 1;
          qualityTimer = setTimeout(attempt, QUALITY_RETRY_MS);
        }
        return;
      }
      const target = levels[levels.length - 1];
      let current = null;
      try {
        current = typeof api.getPlaybackQuality === 'function' ? api.getPlaybackQuality() : null;
      } catch {
        current = null;
      }
      if (current === target) return;
      try {
        if (typeof api.setPlaybackQuality === 'function') api.setPlaybackQuality(target);
      } catch {
        /* qualité non appliquable : ignore */
      }
    };
    attempt();
  }

  const COMMANDS = {
    playVideo: () => call('playVideo'),
    pauseVideo: () => call('pauseVideo'),
    seekTo: (args) => call('seekTo', [Number(args[0]) || 0, true]),
    getCurrentTime: () => call('getCurrentTime'),
    getDuration: () => call('getDuration'),
    getPlayerState: () => call('getPlayerState'),
    setVolume: (args) => call('setVolume', [Math.min(100, Math.max(0, Number(args[0]) || 0))]),
    loadVideoById: (args) => {
      const r = call('loadVideoById', [String(args[0] || '')]);
      scheduleMinQuality();
      return r;
    },
    cueVideoById: (args) => {
      const r = call('cueVideoById', [String(args[0] || '')]);
      scheduleMinQuality();
      return r;
    }
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent) return;
    if (!VALID_ORIGIN.test(event.origin)) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'yta-cmd') return;
    const execute = COMMANDS[data.cmd];
    if (!execute) {
      post({ type: 'yta-ack', id: data.id, ok: false, error: 'commande inconnue' });
      return;
    }
    try {
      const result = execute(data.args || []);
      post({ type: 'yta-ack', id: data.id, ok: true, result });
    } catch (error) {
      post({ type: 'yta-ack', id: data.id, ok: false, error: String(error && error.message ? error.message : error) });
    }
  });

  function findApi() {
    const el = document.querySelector('#movie_player');
    if (!el || !el.isConnected) return null;
    if (typeof el.getPlayerState !== 'function' || typeof el.getVideoId !== 'function') return null;
    return el;
  }

  function emitState() {
    const snap = snapshot();
    if (snap.videoId === null) return;
    const changed = snap.videoId !== lastVideoId || snap.state !== lastState;
    lastVideoId = snap.videoId;
    lastState = snap.state;
    if (changed) {
      // Changement de piste (load/cue, suivant/précédent, fin, boucle,
      // aléatoire, sélection directe) ou transition d'état : re-vérifie la
      // qualité et re-force si YouTube est repassé en adaptatif. Un seul
      // essai par transition (retries bornés si niveaux pas prêts) : pas de
      // boucle agressive, les ticks de progression ne déclenchent rien.
      scheduleMinQuality();
    }
    if (!changed) {
      if (snap.state !== 1 && snap.state !== 3) return;
      const now = Date.now();
      if (now - lastProgressAt < PROGRESS_MS) return;
      lastProgressAt = now;
    } else {
      lastProgressAt = Date.now();
    }
    post({
      type: 'yta-state',
      videoId: snap.videoId,
      state: snap.state,
      currentTime: snap.currentTime,
      duration: snap.duration
    });
  }

  function tick() {
    if (!api || !api.isConnected) {
      api = findApi();
      if (!api) return;
      lastVideoId = null;
      lastState = null;
      // Premier chargement de l'iframe (repli « reload src ») : le pont
      // vient de trouver le player interne, force la qualité minimale.
      scheduleMinQuality();
      const snap = snapshot();
      if (snap.videoId !== null) {
        lastVideoId = snap.videoId;
        lastState = snap.state;
        lastProgressAt = Date.now();
        post({
          type: 'yta-ready',
          videoId: snap.videoId,
          state: snap.state,
          currentTime: snap.currentTime,
          duration: snap.duration
        });
      }
      return;
    }
    emitState();
  }

  setInterval(tick, POLL_MS);
})();
