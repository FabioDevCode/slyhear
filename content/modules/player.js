// Player YouTube masqué : iframe de la page de lecture réelle
// (youtube.com/watch?v=<id>) attachée à document.documentElement.
// Pilotage prioritaire via le pont MAIN world (bridge-main.js) qui commande
// le player interne de la page (#movie_player) : le changement de piste se
// fait par loadVideoById (lecture immédiate) / cueVideoById (en pause)
// SANS recharger l'iframe, ce qui préserve l'activation utilisateur et
// l'enchaînement automatique. Le rechargement de l'iframe (changement de src)
// reste le repli du premier chargement, tout comme le pilotage direct de
// l'élément <video> si #movie_player ou le pont est indisponible.
// L'iframe reste rendue (1x1 px, opacité 0, jamais display:none) pour que
// l'audio continue même quand l'overlay est masqué.

const PLAYER_IFRAME_ID = 'yta-player-iframe';
const WATCH_ORIGIN = 'https://www.youtube.com';
const VOLUME_STORAGE_KEY = 'volume';
const READY_TIMEOUT_MS = 15000;
const POLL_MS = 250;
const AUTOPLAY_UNMUTE_DELAY_MS = 1000;

export const PlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5
};

let iframe = null;
let video = null;
let mode = 'none'; // 'bridge' | 'video' | 'none' : mode de pilotage courant
let currentVideoId = null;
let pendingVideoId = null;
let autoplayRequested = false;
let desiredPlaying = false; // dernier ordre utilisateur : lecture attendue ?
let repausedThisCycle = false; // garde « rester en pause » : re-pause unique
let bridgeReady = false;
let bridgeVideoId = null;
let playerState = PlayerState.UNSTARTED;
let currentTime = 0;
let duration = 0;
let volume = 100;
let waitTimer = null;
let generation = 0;
let listener = null;

function emit(event, payload) {
  if (listener) listener({ event, payload });
}

function ensureIframe() {
  let el = document.getElementById(PLAYER_IFRAME_ID);
  if (el) {
    iframe = el;
    return iframe;
  }
  iframe = document.createElement('iframe');
  iframe.id = PLAYER_IFRAME_ID;
  iframe.className = 'yta-player-iframe';
  iframe.setAttribute('tabindex', '-1');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.allow = 'autoplay; encrypted-media';
  document.documentElement.append(iframe);
  return iframe;
}

// Commande vers le pont MAIN world de l'iframe (postMessage same-origin,
// préfixe « yta- », origine vérifiée côté pont et côté réception).
function sendCmd(cmd, args) {
  const target = iframe && iframe.contentWindow;
  if (!target) return;
  target.postMessage({ type: 'yta-cmd', cmd, args: args || [], id: `${cmd}-${Date.now()}` }, WATCH_ORIGIN);
}

function setState(state) {
  if (state === playerState) return;
  playerState = state;
  emit('state', { state, videoId: currentVideoId });
}

// ------------------------------------------------------------------- Pont ---

function handleBridgeMessage(data) {
  if (data.type === 'yta-ready') bridgeReady = true;
  if (data.type !== 'yta-ready' && data.type !== 'yta-state') return;
  if (mode === 'video') return;
  const videoId = data.videoId || null;
  if (videoId === null) return;

  // Fin de chargement : le player interne annonce la vidéo demandée.
  if (pendingVideoId !== null && videoId === pendingVideoId) {
    mode = 'bridge';
    bridgeVideoId = videoId;
    pendingVideoId = null;
    stopWaiting();
    duration = Number(data.duration) > 0 ? Number(data.duration) : duration;
    currentTime = Number(data.currentTime) || 0;
    sendCmd('setVolume', [volume]);
    if (autoplayRequested) {
      autoplayRequested = false;
      desiredPlaying = true;
      sendCmd('playVideo');
      setState(PlayerState.BUFFERING);
    } else {
      desiredPlaying = false;
      if (data.state === 1) sendCmd('pauseVideo');
      setState(data.state === 1 ? PlayerState.PAUSED : normalizeState(data.state));
    }
    emit('ready', { videoId });
    emit('progress', { videoId, currentTime, duration, state: playerState });
    return;
  }

  // Événement d'état de la vidéo courante.
  if (pendingVideoId === null && videoId === currentVideoId) {
    mode = 'bridge';
    bridgeVideoId = videoId;
    if (Number.isFinite(Number(data.currentTime))) {
      currentTime = Math.max(0, Number(data.currentTime) || 0);
    }
    if (Number(data.duration) > 0) {
      duration = Number(data.duration);
    }
    const state = normalizeState(data.state);
    // Garde « rester en pause » : une lecture non demandée (autoplay de la
    // page après un rechargement d'iframe, par exemple) est re-pause une
    // seule fois par cycle, sans boucle.
    if (state === PlayerState.PLAYING && !desiredPlaying) {
      if (!repausedThisCycle) {
        repausedThisCycle = true;
        sendCmd('pauseVideo');
        setState(PlayerState.PAUSED);
      }
      return;
    }
    setState(state);
    if (state === PlayerState.ENDED) {
      currentTime = duration;
      emit('ended', { videoId: currentVideoId });
    }
    emit('progress', { videoId: currentVideoId, currentTime, duration, state: playerState });
  }
}

function normalizeState(raw) {
  switch (Number(raw)) {
    case 0: return PlayerState.ENDED;
    case 1: return PlayerState.PLAYING;
    case 2: return PlayerState.PAUSED;
    case 3: return PlayerState.BUFFERING;
    case 5: return PlayerState.CUED;
    default: return PlayerState.UNSTARTED;
  }
}

window.addEventListener('message', (event) => {
  const target = iframe ? iframe.contentWindow : null;
  if (!target || event.source !== target) return;
  if (event.origin !== WATCH_ORIGIN) return;
  const data = event.data;
  if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
  if (!data.type.startsWith('yta-')) return;
  if (data.type === 'yta-ready' || data.type === 'yta-state') {
    handleBridgeMessage(data);
  }
  // 'yta-ack' : accusé de commande, rien à propager (les états réels
  // arrivent par les événements 'yta-state').
});

// -------------------------------------------------- Repli <video> direct ---

// Retourne le <video> jouable de l'iframe s'il appartient bien à la page de
// lecture de la vidéo demandée et a assez de données (readyState >= 2).
function findReadyVideo(videoId) {
  const doc = iframe && iframe.contentDocument;
  if (!doc) return null;
  try {
    const url = new URL(iframe.contentWindow.location.href);
    if (url.searchParams.get('v') !== videoId) return null;
  } catch {
    return null;
  }
  const el = doc.querySelector('video');
  if (!el || el.readyState < 2) return null;
  return el;
}

function handleVideoEvent(event) {
  if (!video) return;
  if (event.type === 'play') {
    // Garde « rester en pause » (AGENTS.md) : un play sans action utilisateur
    // alors que l'état demandé est pause → re-pause au plus une fois par cycle.
    if (!desiredPlaying && !repausedThisCycle) {
      repausedThisCycle = true;
      video.pause();
      setState(PlayerState.PAUSED);
      return;
    }
    setState(PlayerState.PLAYING);
  } else if (event.type === 'pause') {
    if (desiredPlaying && !video.ended) return;
    setState(PlayerState.PAUSED);
  } else if (event.type === 'timeupdate') {
    currentTime = video.currentTime || 0;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      duration = video.duration;
    }
    emit('progress', { videoId: currentVideoId, currentTime, duration, state: playerState });
  } else if (event.type === 'ended') {
    setState(PlayerState.ENDED);
    currentTime = duration;
    emit('ended', { videoId: currentVideoId });
  } else if (event.type === 'error') {
    emit('error', { code: 'playback', videoId: currentVideoId });
  }
}

function bindVideo(el) {
  if (video === el) return;
  unbindVideo();
  video = el;
  video.volume = Math.min(1, Math.max(0, volume / 100));
  ['play', 'pause', 'timeupdate', 'ended', 'error'].forEach((type) => {
    video.addEventListener(type, handleVideoEvent);
  });
}

function unbindVideo() {
  if (!video) return;
  ['play', 'pause', 'timeupdate', 'ended', 'error'].forEach((type) => {
    video.removeEventListener(type, handleVideoEvent);
  });
  video = null;
}

function stopWaiting() {
  if (waitTimer) {
    clearInterval(waitTimer);
    waitTimer = null;
  }
}

// Lecture avec repli sur la politique d'autoplay : si play() est rejeté,
// retente en muet puis réactive le son après ~1 s ; si c'est encore bloqué,
// émet une erreur "autoplay" (l'overlay affiche le toast adéquat).
function attemptPlay() {
  const el = video;
  if (!el) return;
  const result = el.play();
  if (!result || typeof result.catch !== 'function') return;
  result.catch(() => {
    if (el !== video) return;
    el.muted = true;
    el.play().then(() => {
      setTimeout(() => {
        if (el === video) el.muted = false;
      }, AUTOPLAY_UNMUTE_DELAY_MS);
    }).catch(() => {
      if (el !== video) return;
      el.muted = false;
      emit('error', { code: 'autoplay', videoId: currentVideoId });
    });
  });
}

// Attend que la vidéo demandée soit jouable : soit le pont MAIN world
// annonce le player interne (yta-ready / yta-state), soit le <video> du
// contentDocument est prêt (repli). Timeout ~15 s → erreur "unavailable".
function waitForReady(videoId, gen) {
  stopWaiting();
  const startedAt = Date.now();
  waitTimer = setInterval(() => {
    if (gen !== generation) {
      stopWaiting();
      return;
    }
    if (pendingVideoId === null) {
      stopWaiting();
      return;
    }
    if (bridgeReady) return; // le pont est là : ses événements fermeront le cycle
    const el = findReadyVideo(videoId);
    if (el) {
      stopWaiting();
      mode = 'video';
      pendingVideoId = null;
      bindVideo(el);
      duration = Number.isFinite(el.duration) ? el.duration : 0;
      currentTime = el.currentTime || 0;
      setState(el.paused ? PlayerState.PAUSED : PlayerState.PLAYING);
      emit('ready', { videoId });
      if (autoplayRequested) {
        autoplayRequested = false;
        desiredPlaying = true;
        attemptPlay();
      }
      return;
    }
    if (Date.now() - startedAt >= READY_TIMEOUT_MS) {
      stopWaiting();
      pendingVideoId = null;
      setState(PlayerState.UNSTARTED);
      emit('error', { code: 'unavailable', videoId });
    }
  }, POLL_MS);
}

function persistVolume(value) {
  volume = value;
  chrome.storage.local.set({ [VOLUME_STORAGE_KEY]: value }).catch(() => {});
}

// Initialisation : restauration du volume mémorisé dans chrome.storage.local.
export async function initPlayer() {
  const stored = await chrome.storage.local.get(VOLUME_STORAGE_KEY);
  if (typeof stored[VOLUME_STORAGE_KEY] === 'number') {
    volume = Math.min(100, Math.max(0, stored[VOLUME_STORAGE_KEY]));
  }
  return {
    videoId: currentVideoId,
    state: playerState,
    currentTime,
    duration,
    volume
  };
}

// Abonnement unique aux événements internes : "ready", "state", "ended",
// "error", "progress".
export function onPlayerEvent(callback) {
  listener = callback;
}

// Charge une vidéo. Si le pont est prêt dans l'iframe courante (player
// interne disponible, vidéo déjà chargée), la piste change SANS navigation :
// loadVideoById (lecture immédiate) ou cueVideoById (chargée en pause).
// L'iframe n'est rechargée (src) qu'au premier chargement ou en repli si le
// pont/l'API interne est absent.
export function load(videoId, { autoplay = true } = {}) {
  if (!videoId) return;
  ensureIframe();
  stopWaiting();
  unbindVideo();
  generation += 1;
  const gen = generation;
  currentVideoId = videoId;
  pendingVideoId = videoId;
  autoplayRequested = autoplay;
  desiredPlaying = autoplay;
  repausedThisCycle = false;
  currentTime = 0;
  duration = 0;
  setState(PlayerState.BUFFERING);
  emit('progress', { videoId, currentTime, duration, state: playerState });

  if (mode === 'bridge' && bridgeReady && bridgeVideoId) {
    sendCmd(autoplay ? 'loadVideoById' : 'cueVideoById', [videoId]);
    // Chien de garde : si aucune annonce d'état pour cette vidéo n'arrive
    // dans le délai, le cycle se termine en erreur (pas de blocage UI).
    const startedAt = Date.now();
    waitTimer = setInterval(() => {
      if (gen !== generation) {
        stopWaiting();
        return;
      }
      if (pendingVideoId === null) {
        stopWaiting();
        return;
      }
      if (Date.now() - startedAt >= READY_TIMEOUT_MS) {
        stopWaiting();
        pendingVideoId = null;
        setState(PlayerState.UNSTARTED);
        emit('error', { code: 'unavailable', videoId });
      }
    }, POLL_MS);
    return;
  }

  // Premier chargement ou repli : rechargement de l'iframe.
  mode = 'none';
  bridgeReady = false;
  bridgeVideoId = null;
  iframe.src = `${WATCH_ORIGIN}/watch?v=${encodeURIComponent(videoId)}`;
  waitForReady(videoId, gen);
}

export function play() {
  autoplayRequested = false;
  desiredPlaying = true;
  repausedThisCycle = false;
  if (mode === 'video' && video) {
    attemptPlay();
  } else if (mode === 'bridge') {
    sendCmd('playVideo');
  }
}

export function pause() {
  // Annule aussi tout démarrage de lecture en attente (autoplay demandé
  // pendant un chargement) : la vidéo arrivera chargée mais en pause.
  autoplayRequested = false;
  desiredPlaying = false;
  repausedThisCycle = false;
  if (mode === 'video' && video) {
    video.pause();
  } else if (mode === 'bridge') {
    sendCmd('pauseVideo');
  }
}

export function seek(seconds) {
  const target = Math.max(0, Number(seconds) || 0);
  if (mode === 'video' && video) {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = Math.min(target, video.duration);
    } else {
      video.currentTime = target;
    }
    currentTime = video.currentTime;
  } else if (mode === 'bridge') {
    sendCmd('seekTo', [target]);
    currentTime = target;
  }
  emit('progress', { videoId: currentVideoId, currentTime, duration, state: playerState });
}

export function stop() {
  stopWaiting();
  pendingVideoId = null;
  autoplayRequested = false;
  desiredPlaying = false;
  generation += 1;
  if (mode === 'video' && video) {
    video.pause();
    video.currentTime = 0;
  } else if (mode === 'bridge') {
    sendCmd('pauseVideo');
    sendCmd('seekTo', [0]);
  }
  unbindVideo();
  mode = 'none';
  currentTime = 0;
  duration = 0;
  setState(PlayerState.UNSTARTED);
}

// True tant que la vidéo demandée n'est pas encore annoncée jouable, utilisé
// par l'overlay pour verrouiller les interactions pendant le chargement.
export function isLoading() {
  return pendingVideoId !== null;
}

// Volume 0-100, appliqué au player interne (pont) ou au <video> (repli),
// mémorisé dans chrome.storage.local.
export function setVolume(value) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  persistVolume(clamped);
  if (mode === 'video' && video) {
    video.volume = clamped / 100;
  } else if (mode === 'bridge') {
    sendCmd('setVolume', [clamped]);
  }
}

export function getState() {
  return {
    videoId: currentVideoId,
    state: playerState,
    currentTime,
    duration,
    volume
  };
}

export function getCurrentVideoId() {
  return currentVideoId;
}
