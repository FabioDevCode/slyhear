// Player YouTube masqué : iframe de la page de lecture réelle
// (youtube.com/watch?v=<id>) attachée à document.documentElement, pilotée par
// l'élément <video> de son contentDocument (same-origin, donc accessible).
// Le player d'embed (postMessage/IFrame Player API) est abandonné : depuis fin
// 2025 YouTube exige une identité de client (Referer) que l'embed ne valide
// pas dans ce contexte (erreur 153 « embedder.identity.missing.referrer »).
// L'iframe reste rendue (1x1 px, opacité 0, jamais display:none) pour que
// l'audio continue même quand l'overlay est masqué.

const PLAYER_IFRAME_ID = 'yta-player-iframe';
const WATCH_ORIGIN = 'https://www.youtube.com';
const VOLUME_STORAGE_KEY = 'volume';
const VIDEO_WAIT_TIMEOUT_MS = 15000;
const VIDEO_POLL_INTERVAL_MS = 250;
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
let currentVideoId = null;
let pendingVideoId = null;
let autoplayRequested = false;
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

// Retourne le <video> jouable de l'iframe s'il appartient bien à la page de
// lecture de la vidéo demandée et a assez de données (readyState >= 2).
function findReadyVideo(videoId) {
  const doc = iframe?.contentDocument;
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
    setState(PlayerState.PLAYING);
  } else if (event.type === 'pause') {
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

function setState(state) {
  if (state === playerState) return;
  playerState = state;
  emit('state', { state, videoId: currentVideoId });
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

// Attend l'apparition d'un <video> jouable dans la page de lecture chargée
// dans l'iframe (polling, timeout ~15 s). Sans <video> dans le délai : erreur
// "unavailable".
function waitForVideo(videoId, gen) {
  stopWaiting();
  const startedAt = Date.now();
  waitTimer = setInterval(() => {
    if (gen !== generation) {
      stopWaiting();
      return;
    }
    const el = findReadyVideo(videoId);
    if (el) {
      stopWaiting();
      pendingVideoId = null;
      bindVideo(el);
      duration = Number.isFinite(el.duration) ? el.duration : 0;
      currentTime = el.currentTime || 0;
      setState(PlayerState.PAUSED);
      emit('ready', { videoId });
      if (autoplayRequested) {
        autoplayRequested = false;
        attemptPlay();
      }
      return;
    }
    if (Date.now() - startedAt >= VIDEO_WAIT_TIMEOUT_MS) {
      stopWaiting();
      pendingVideoId = null;
      setState(PlayerState.UNSTARTED);
      emit('error', { code: 'unavailable', videoId });
    }
  }, VIDEO_POLL_INTERVAL_MS);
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

// Charge une vidéo dans l'iframe : page de lecture réelle (watch), pas
// l'embed. L'iframe n'est recréée que si nécessaire : un changement de vidéo
// est un simple changement de src, suivi de l'attente du nouveau <video>.
export function load(videoId, { autoplay = true } = {}) {
  if (!videoId) return;
  ensureIframe();
  stopWaiting();
  unbindVideo();
  generation += 1;
  currentVideoId = videoId;
  pendingVideoId = videoId;
  autoplayRequested = autoplay;
  playerState = PlayerState.BUFFERING;
  currentTime = 0;
  duration = 0;
  emit('state', { state: playerState, videoId });
  iframe.src = `${WATCH_ORIGIN}/watch?v=${encodeURIComponent(videoId)}`;
  waitForVideo(videoId, generation);
}

export function play() {
  if (!video) return;
  attemptPlay();
}

export function pause() {
  if (!video) return;
  video.pause();
}

export function seek(seconds) {
  if (!video) return;
  const target = Math.max(0, Number(seconds) || 0);
  if (Number.isFinite(video.duration) && video.duration > 0) {
    video.currentTime = Math.min(target, video.duration);
  } else {
    video.currentTime = target;
  }
  currentTime = video.currentTime;
}

export function stop() {
  stopWaiting();
  pendingVideoId = null;
  autoplayRequested = false;
  generation += 1;
  if (video) {
    video.pause();
    video.currentTime = 0;
  }
  unbindVideo();
  currentTime = 0;
  duration = 0;
  playerState = PlayerState.UNSTARTED;
  emit('state', { state: playerState, videoId: currentVideoId });
}

// True tant que la vidéo demandée n'a pas de <video> jouable, utilisé par
// l'overlay pour verrouiller les interactions pendant le chargement.
export function isLoading() {
  return pendingVideoId !== null;
}

// Volume 0-100, appliqué au <video> (0-1), mémorisé dans chrome.storage.local.
export function setVolume(value) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  persistVolume(clamped);
  if (video) {
    video.volume = clamped / 100;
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
