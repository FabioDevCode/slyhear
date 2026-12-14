// Player YouTube masqué : iframe d'embed officielle (enablejsapi=1) attachée à
// document.documentElement, pilotée uniquement via le protocole postMessage de
// l'IFrame Player API (aucun script externe injecté, aucune extraction de flux).
// L'iframe reste rendue (1x1 px, opacité 0, jamais display:none) pour que
// l'audio continue même quand l'overlay est masqué.

const PLAYER_IFRAME_ID = 'yta-player-iframe';
const EMBED_ORIGIN = 'https://www.youtube.com';
const VOLUME_STORAGE_KEY = 'volume';
const PROGRESS_INTERVAL_MS = 1000;

export const PlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5
};

let iframe = null;
let currentVideoId = null;
let pendingVideoId = null;
let playerState = PlayerState.UNSTARTED;
let currentTime = 0;
let duration = 0;
let volume = 100;
let progressTimer = null;
let listener = null;

function emit(event, payload) {
  if (listener) listener({ event, payload });
}

function post(message) {
  if (iframe?.contentWindow) {
    iframe.contentWindow.postMessage(JSON.stringify(message), EMBED_ORIGIN);
  }
}

function command(func, args = []) {
  post({ event: 'command', func, args });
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
  iframe.addEventListener('load', handshake);
  document.documentElement.append(iframe);
  return iframe;
}

// Poignée de main avec l'API de l'iframe : souscription aux événements et
// livraison de l'état initial, puis application du volume mémorisé.
function handshake() {
  pendingVideoId = null;
  post({ event: 'listening', id: 1, channel: 'widget' });
  post({ event: 'initialDelivery', id: 1, channel: 'widget' });
  command('setVolume', [volume]);
  emit('ready', {});
}

function setState(state) {
  if (state === playerState) return;
  playerState = state;
  emit('state', { state, videoId: currentVideoId });
  if (state === PlayerState.PLAYING || state === PlayerState.BUFFERING) {
    startProgressTimer();
  } else {
    stopProgressTimer();
  }
  if (state === PlayerState.ENDED) {
    emit('ended', { videoId: currentVideoId });
  }
}

function startProgressTimer() {
  if (progressTimer) return;
  progressTimer = setInterval(() => {
    command('getCurrentTime');
    command('getDuration');
  }, PROGRESS_INTERVAL_MS);
}

function stopProgressTimer() {
  if (progressTimer) {
    clearInterval(progressTimer);
    progressTimer = null;
  }
}

function handleMessage(event) {
  if (event.origin !== EMBED_ORIGIN) return;
  let data = event.data;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return;
    }
  }
  if (!data || typeof data !== 'object') return;

  if (data.event === 'infoDelivery') {
    const info = data.info || {};
    if (typeof info.currentTime === 'number') {
      currentTime = info.currentTime;
    }
    if (typeof info.duration === 'number' && info.duration > 0) {
      duration = info.duration;
    }
    if (typeof info.volume === 'number') {
      volume = info.volume;
    }
    if (typeof info.playerState === 'number') {
      setState(info.playerState);
    }
    emit('progress', {
      videoId: currentVideoId,
      currentTime,
      duration,
      state: playerState
    });
    return;
  }

  if (data.event === 'onStateChange') {
    const state = typeof data.info === 'object' ? data.info.playerState : data.info;
    if (typeof state === 'number') {
      setState(state);
    }
    return;
  }

  if (data.event === 'onError') {
    const info = typeof data.info === 'object' ? data.info : {};
    const code = typeof info.errorCode === 'number' ? info.errorCode : data.errorCode;
    emit('error', { code, videoId: currentVideoId });
  }
}

function persistVolume(value) {
  volume = value;
  chrome.storage.local.set({ [VOLUME_STORAGE_KEY]: value }).catch(() => {});
}

// Initialisation : écoute des messages de l'iframe et restauration du volume
// mémorisé dans chrome.storage.local.
export async function initPlayer() {
  window.addEventListener('message', handleMessage);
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

// Charge une vidéo dans l'iframe (watch?v= -> embed). L'iframe n'est recréée
// que si nécessaire : un simple changement de src recharge le player.
export function load(videoId, { autoplay = true } = {}) {
  if (!videoId) return;
  ensureIframe();
  currentVideoId = videoId;
  pendingVideoId = videoId;
  playerState = PlayerState.UNSTARTED;
  currentTime = 0;
  duration = 0;
  stopProgressTimer();
  const params = new URLSearchParams({
    enablejsapi: '1',
    origin: location.origin,
    playsinline: '1',
    autoplay: autoplay ? '1' : '0'
  });
  iframe.src = `${EMBED_ORIGIN}/embed/${videoId}?${params.toString()}`;
}

export function play() {
  command('playVideo');
}

export function pause() {
  command('pauseVideo');
}

export function seek(seconds) {
  command('seekTo', [seconds, true]);
}

export function stop() {
  stopProgressTimer();
  command('stopVideo');
  pendingVideoId = null;
}

// True tant que la vid\u00e9o demand\u00e9e n'est pas initialis\u00e9e (poign\u00e9e de main),
// utilis\u00e9 par l'overlay pour verrouiller les interactions pendant le chargement.
export function isLoading() {
  return pendingVideoId !== null;
}

// Volume 0-100, mémorisé dans chrome.storage.local.
export function setVolume(value) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  persistVolume(clamped);
  command('setVolume', [clamped]);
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
