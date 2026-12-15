// Overlay plein écran : position fixed, inset 0, z-index maximal, thème sombre
// type YouTube Music. Attaché à document.documentElement pour survivre à la
// navigation SPA de YouTube. Zone player + playlist, pilotage du player masqué.
// Le conteneur du player est INDÉPENDANT de l'overlay : masquer l'overlay
// n'arrête ni ne détruit la lecture.

const OVERLAY_ID = 'yta-overlay';
const NO_SCROLL_CLASS = 'yta-no-scroll';
const STORAGE_KEY = 'overlayOpen';
const DELETE_CONFIRM_MS = 3000;

let db = null;
let player = null;
let tracks = [];
let currentIndex = -1;
let confirmDeleteVideoId = null;
let confirmDeleteTimer = null;
// True si la piste courante a atteint l'état PLAYING (1) : sert à décider,
// en cas d'erreur du lecteur, si la piste suivante démarre en lecture ou
// chargée en pause. Remis à false à chaque changement de piste.
let pisteEnCoursAyantJoue = false;

// Icônes SVG inline Material Symbols (fill="currentColor"), dimensionnées
// en CSS. Jamais d'emoji, jamais de police d'icônes, rien de distant.
const ICONS = {
  play: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"/></svg>',
  pause: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M16 19q-.825 0-1.412-.587T14 17V7q0-.825.588-1.412T16 5t1.413.588T18 7v10q0 .825-.587 1.413T16 19m-8 0q-.825 0-1.412-.587T6 17V7q0-.825.588-1.412T8 5t1.413.588T10 7v10q0 .825-.587 1.413T8 19"/></svg>',
  next: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M16.5 17V7q0-.425.288-.712T17.5 6t.713.288T18.5 7v10q0 .425-.288.713T17.5 18t-.712-.288T16.5 17m-11-.875v-8.25q0-.45.3-.725t.7-.275q.125 0 .275.025t.275.125l6.2 4.15q.225.15.338.363T13.7 12t-.112.463t-.338.362l-6.2 4.15q-.125.1-.275.125t-.275.025q-.4 0-.7-.275t-.3-.725"/></svg>',
  prev: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M5.5 17V7q0-.425.288-.712T6.5 6t.713.288T7.5 7v10q0 .425-.288.713T6.5 18t-.712-.288T5.5 17m11.45-.025l-6.2-4.15q-.225-.15-.337-.362T10.3 12t.113-.462t.337-.363l6.2-4.15q.125-.1.275-.125t.275-.025q.4 0 .7.275t.3.725v8.25q0 .45-.3.725t-.7.275q-.125 0-.275-.025t-.275-.125"/></svg>',
  close: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="m12 13.4l-4.9 4.9q-.275.275-.7.275t-.7-.275t-.275-.7t.275-.7l4.9-4.9l-4.9-4.9q-.275-.275-.275-.7t.275-.7t.7-.275t.7.275l4.9 4.9l4.9-4.9q.275-.275.7-.275t.7.275t.275.7t-.275.7L13.4 12l4.9 4.9q.275.275.275.7t-.275.7t-.7.275t-.7-.275z"/></svg>',
  trash: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M7.616 20q-.672 0-1.144-.472T6 18.385V6H5V5h4v-.77h6V5h4v1h-1v12.385q0 .69-.462 1.153T16.384 20zM17 6H7v12.385q0 .269.173.442t.443.173h8.769q.23 0 .423-.192t.192-.424zM9.808 17h1V8h-1zm3.384 0h1V8h-1zM7 6v13z"/></svg>',
  volume: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M19 11.975q0-2.075-1.1-3.787t-2.95-2.563q-.375-.175-.55-.537t-.05-.738q.15-.4.538-.575t.787 0Q18.1 4.85 19.55 7.063T21 11.974t-1.45 4.913t-3.875 3.287q-.4.175-.788 0t-.537-.575q-.125-.375.05-.737t.55-.538q1.85-.85 2.95-2.562t1.1-3.788M7 15H4q-.425 0-.712-.288T3 14v-4q0-.425.288-.712T4 9h3l3.3-3.3q.475-.475 1.088-.213t.612.938v11.15q0 .675-.612.938T10.3 18.3zm9.5-3q0 1.05-.475 1.988t-1.25 1.537q-.25.15-.513.013T14 15.1V8.85q0-.3.263-.437t.512.012q.775.625 1.25 1.575t.475 2"/></svg>'
};

function icon(name) {
  const template = document.createElement('template');
  template.innerHTML = ICONS[name];
  return template.content.firstElementChild;
}

// Portion rouge des barres (progression = temps/durée, volume = volume/100).
function setBarFill(bar) {
  if (!bar) return;
  const min = Number(bar.min) || 0;
  const max = Number(bar.max) || 100;
  const value = Number(bar.value) || 0;
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;
  bar.style.setProperty('--fill', `${Math.min(100, Math.max(0, percent))}%`);
}

function setPlayPauseIcon(button, playing) {
  button.textContent = '';
  button.append(icon(playing ? 'pause' : 'play'));
}

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function findIndexByVideoId(videoId) {
  return tracks.findIndex((track) => track.videoId === videoId);
}

// Police « Medula One » pour le titre du header : injection de <link> dans
// le <head> de la page (preconnect + stylesheet). Un @import distant dans
// content.css est bloqué en MV3 pour les CSS de content scripts ; les <link>
// sont la voie supportée. Idempotent : ne s'injecte qu'une seule fois.
function ensureBrandFont() {
  if (document.getElementById('yta-font-medula-one')) return;
  const preconnectApi = document.createElement('link');
  preconnectApi.rel = 'preconnect';
  preconnectApi.href = 'https://fonts.googleapis.com';
  const preconnectStatic = document.createElement('link');
  preconnectStatic.rel = 'preconnect';
  preconnectStatic.href = 'https://fonts.gstatic.com';
  preconnectStatic.crossOrigin = 'anonymous';
  const stylesheet = document.createElement('link');
  stylesheet.id = 'yta-font-medula-one';
  stylesheet.rel = 'stylesheet';
  stylesheet.href = 'https://fonts.googleapis.com/css2?family=Medula+One&display=swap';
  document.head.append(preconnectApi, preconnectStatic, stylesheet);
}

function buildOverlay() {
  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.className = 'yta-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Lecteur audio YouTube');

  const header = document.createElement('header');
  header.className = 'yta-overlay-header';

  const branding = document.createElement('div');
  branding.className = 'yta-overlay-branding';
  const logo = document.createElement('img');
  logo.className = 'yta-overlay-logo';
  logo.alt = 'Slyhear';
  logo.src = chrome.runtime.getURL('icons/icon128.png');
  const heading = document.createElement('h1');
  heading.textContent = 'Slyhear';
  branding.append(logo, heading);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'yta-overlay-close';
  close.title = 'Fermer le lecteur';
  close.append(icon('close'));

  header.append(branding, close);
  overlay.append(header);

  const zone = document.createElement('main');
  zone.className = 'yta-player-zone';
  overlay.append(zone);
  overlay.append(buildPlaylistSection());

  return overlay;
}

function buildPlaylistSection() {
  const section = document.createElement('section');
  section.className = 'yta-playlist';
  section.setAttribute('aria-label', 'Playlist');

  const title = document.createElement('h2');
  title.className = 'yta-playlist-title';
  title.textContent = 'Playlist';

  const empty = document.createElement('p');
  empty.className = 'yta-playlist-empty';
  empty.textContent = 'Aucune piste enregistrée. Utilisez le bouton « Enregistrer cette vidéo » du popup pour ajouter une piste.';

  const list = document.createElement('ul');
  list.className = 'yta-playlist-list';

  section.append(title, empty, list);
  return section;
}

function getOverlay() {
  return document.getElementById(OVERLAY_ID);
}

function getPlayerZone() {
  return getOverlay()?.querySelector('.yta-player-zone') || null;
}

function getPlaylistList() {
  return getOverlay()?.querySelector('.yta-playlist-list') || null;
}

function getPlaylistEmpty() {
  return getOverlay()?.querySelector('.yta-playlist-empty') || null;
}

function ensureOverlay() {
  let overlay = getOverlay();
  if (!overlay) {
    ensureBrandFont();
    overlay = buildOverlay();
    overlay.querySelector('.yta-overlay-close').addEventListener('click', () => {
      setOverlayOpen(false);
    });
    document.documentElement.append(overlay);
    bindPlayerEvents();
  }
  return overlay;
}

// ---------------------------------------------------------------- Lecture ---

function playTrackIndex(index, { autoplay = true } = {}) {
  if (index < 0 || index >= tracks.length) {
    stopPlayback();
    return;
  }
  // Double-clic (piste ou play) pendant un chargement : sans effet.
  if (player.isLoading() && index === currentIndex) return;
  confirmDeleteReset();
  pisteEnCoursAyantJoue = false;
  currentIndex = index;
  player.load(tracks[index].videoId, { autoplay });
  renderPlayerZone();
  renderPlaylist();
}

function stopPlayback() {
  player.stop();
  pisteEnCoursAyantJoue = false;
  currentIndex = -1;
  renderPlayerZone();
  renderPlaylist();
}

// État de lecture réel au moment d'un changement de piste : en lecture
// (1 ou 3) → enchaînement immédiat ; en pause (2 ou 5) → piste suivante
// chargée mais en pause (cued), aucun son.
function isPlayingNow() {
  const state = player.getState().state;
  return state === 1 || state === 3;
}

// Fin de piste (état ENDED) : la piste suivante démarre IMMÉDIATEMENT en
// lecture, sans passer par isPlayingNow() — au moment du « ended » l'état
// du player est ENDED (0), ni PLAYING ni BUFFERING, donc l'état ne dit rien
// de l'intention de lecture. En fin de playlist : arrêt propre.
function playNextAfterEnded() {
  if (currentIndex + 1 < tracks.length) {
    playTrackIndex(currentIndex + 1, { autoplay: true });
  } else {
    stopPlayback();
  }
}

function playNext({ autoplay = null } = {}) {
  // Aucune piste sélectionnée : charge la première piste, chargée en pause.
  if (currentIndex < 0) {
    if (tracks.length > 0) playTrackIndex(0, { autoplay: false });
    return;
  }
  if (currentIndex + 1 < tracks.length) {
    playTrackIndex(currentIndex + 1, {
      autoplay: autoplay === null ? isPlayingNow() : autoplay
    });
  } else {
    // Fin de playlist : arrêt propre.
    stopPlayback();
  }
}

function playPrevious() {
  if (currentIndex <= 0) return;
  playTrackIndex(currentIndex - 1, { autoplay: isPlayingNow() });
}

function togglePlayPause() {
  if (player.isLoading()) return;
  const state = player.getState();
  if (!state.videoId) {
    if (tracks.length > 0) playTrackIndex(0);
    return;
  }
  if (state.state === 1) {
    player.pause();
  } else {
    player.play();
  }
}

function handlePlayerError(code) {
  // Lecture bloquée par la politique d'autoplay : pas d'enchaînement,
  // l'utilisateur relance via le bouton play (toast simple).
  if (code === 'autoplay') {
    document.dispatchEvent(new CustomEvent('yta-toast', {
      detail: { message: 'Clique sur play pour démarrer' }
    }));
    return;
  }
  const messages = {
    unavailable: 'Vidéo indisponible ou supprimée.',
    playback: 'Vidéo indisponible : erreur du lecteur.'
  };
  document.dispatchEvent(new CustomEvent('yta-toast', {
    detail: { message: messages[code] || 'Vidéo indisponible.', highlight: true }
  }));
  // La piste en échec avait déjà joué → la suivante démarre en lecture ;
  // sinon elle est chargée cued (en pause, aucun son), comme aujourd'hui.
  playNext({ autoplay: pisteEnCoursAyantJoue });
}

function bindPlayerEvents() {
  player.onPlayerEvent(({ event, payload }) => {
    if (event === 'state' || event === 'progress') {
      if (event === 'state' && payload.state === 1) {
        pisteEnCoursAyantJoue = true;
      }
      updatePlayerControls();
    } else if (event === 'ended') {
      playNextAfterEnded();
    } else if (event === 'error') {
      handlePlayerError(payload.code);
    }
  });
}

// ------------------------------------------------------------------- Rendu ---

function renderPlayerZone() {
  const zone = getPlayerZone();
  if (!zone) return;
  zone.textContent = '';

  const track = currentIndex >= 0 ? tracks[currentIndex] : null;
  const state = player.getState();

  if (!track && !state.videoId) {
    const placeholder = document.createElement('p');
    placeholder.className = 'yta-placeholder';
    placeholder.textContent = 'Sélectionnez une piste dans la playlist pour lancer la lecture.';
    zone.append(placeholder);
    return;
  }

  const info = document.createElement('div');
  info.className = 'yta-player-info';

  const thumbnail = document.createElement('img');
  thumbnail.className = 'yta-player-thumbnail';
  thumbnail.alt = '';
  // Miniature toujours dérivée du videoId (mqdefault.jpg : 16:9 natif, sans
  // bandes noires), jamais du champ thumbnail stocké.
  const thumbnailVideoId = (track && track.videoId) || state.videoId;
  thumbnail.src = `https://i.ytimg.com/vi/${thumbnailVideoId}/mqdefault.jpg`;

  const meta = document.createElement('div');
  meta.className = 'yta-player-meta';
  const title = document.createElement('p');
  title.className = 'yta-player-title';
  title.textContent = (track && track.title) || 'Piste en cours';
  const channel = document.createElement('p');
  channel.className = 'yta-player-channel';
  channel.textContent = (track && track.channel) || '';
  meta.append(title, channel);
  info.append(thumbnail, meta);

  const controls = document.createElement('div');
  controls.className = 'yta-controls';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'yta-control';
  prev.append(icon('prev'));
  prev.title = 'Piste précédente';
  prev.disabled = currentIndex <= 0;
  prev.addEventListener('click', playPrevious);

  const playPause = document.createElement('button');
  playPause.type = 'button';
  playPause.className = 'yta-control yta-control-play';
  setPlayPauseIcon(playPause, state.state === 1);
  playPause.title = state.state === 1 ? 'Pause' : 'Lecture';
  playPause.addEventListener('click', togglePlayPause);

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'yta-control';
  next.append(icon('next'));
  next.title = 'Piste suivante';
  next.disabled = currentIndex < 0 || currentIndex + 1 >= tracks.length;
  next.addEventListener('click', playNext);

  const progress = document.createElement('div');
  progress.className = 'yta-progress';

  const elapsed = document.createElement('span');
  elapsed.className = 'yta-progress-time';
  elapsed.textContent = formatTime(state.currentTime);

  const bar = document.createElement('input');
  bar.type = 'range';
  bar.className = 'yta-progress-bar';
  bar.min = 0;
  bar.max = Math.max(1, Math.floor(state.duration || 0));
  bar.value = Math.min(state.currentTime || 0, state.duration || 0);
  bar.setAttribute('aria-label', 'Progression de la lecture');
  setBarFill(bar);
  bar.addEventListener('change', () => {
    // Seek ignoré pendant le chargement d'une piste (état buffering initial).
    if (player.isLoading()) return;
    player.seek(Number(bar.value));
    setBarFill(bar);
  });

  const total = document.createElement('span');
  total.className = 'yta-progress-time';
  total.textContent = formatTime(state.duration || (track && track.durationSec) || 0);

  progress.append(elapsed, bar, total);

  const volumeBox = document.createElement('div');
  volumeBox.className = 'yta-volume';
  const volumeIcon = document.createElement('span');
  volumeIcon.className = 'yta-volume-icon';
  volumeIcon.append(icon('volume'));
  const volumeBar = document.createElement('input');
  volumeBar.type = 'range';
  volumeBar.className = 'yta-volume-bar';
  volumeBar.min = 0;
  volumeBar.max = 100;
  volumeBar.value = state.volume;
  setBarFill(volumeBar);
  volumeBar.setAttribute('aria-label', 'Volume');
  volumeBar.addEventListener('input', () => {
    player.setVolume(Number(volumeBar.value));
    setBarFill(volumeBar);
  });
  volumeBox.append(volumeIcon, volumeBar);

  controls.append(prev, playPause, next, progress, volumeBox);
  zone.append(info, controls);
}

// Mise à jour légère (appelée à chaque événement état/progression, au moins
// une fois par seconde) : met à jour les contrôles sans reconstruire le DOM,
// pour ne pas interrompre une interaction en cours sur la barre.
function updatePlayerControls() {
  const zone = getPlayerZone();
  if (!zone) return;
  const state = player.getState();
  const track = currentIndex >= 0 ? tracks[currentIndex] : null;

  const playPause = zone.querySelector('.yta-control-play');
  if (playPause) {
    setPlayPauseIcon(playPause, state.state === 1);
    playPause.title = state.state === 1 ? 'Pause' : 'Lecture';
  }
  const prev = zone.querySelector('.yta-controls .yta-control:not(.yta-control-play)');
  if (prev) prev.disabled = currentIndex <= 0;
  const next = zone.querySelectorAll('.yta-controls .yta-control')[2];
  if (next) next.disabled = currentIndex < 0 || currentIndex + 1 >= tracks.length;

  const times = zone.querySelectorAll('.yta-progress-time');
  if (times.length === 2) {
    times[0].textContent = formatTime(state.currentTime);
    times[1].textContent = formatTime(state.duration || (track && track.durationSec) || 0);
  }
  const bar = zone.querySelector('.yta-progress-bar');
  if (bar && !bar.matches(':active')) {
    bar.max = Math.max(1, Math.floor(state.duration || 0));
    bar.value = Math.min(state.currentTime || 0, state.duration || 0);
    setBarFill(bar);
  }
  const volumeBar = zone.querySelector('.yta-volume-bar');
  if (volumeBar && document.activeElement !== volumeBar) {
    volumeBar.value = state.volume;
    setBarFill(volumeBar);
  }
}

function confirmDeleteReset() {
  confirmDeleteVideoId = null;
  if (confirmDeleteTimer) {
    clearTimeout(confirmDeleteTimer);
    confirmDeleteTimer = null;
  }
}

async function deleteTrack(videoId) {
  await db.deleteTrack(videoId);
  const removedIndex = findIndexByVideoId(videoId);
  const wasCurrent = removedIndex === currentIndex;
  tracks = tracks.filter((track) => track.videoId !== videoId);
  if (wasCurrent) {
    const nextIndex = removedIndex;
    if (nextIndex < tracks.length) {
      playTrackIndex(nextIndex);
    } else {
      stopPlayback();
    }
  } else if (removedIndex < currentIndex) {
    currentIndex -= 1;
  }
  confirmDeleteReset();
  renderPlayerZone();
  renderPlaylist();
  // Mécanisme partagé de rafraîchissement d'état : le bouton « Enregistrer »
  // in-page repasse à l'icône contour pour cette vidéo.
  document.dispatchEvent(new CustomEvent('yta-tracks-changed'));
}

function requestDelete(videoId, button) {
  if (confirmDeleteVideoId !== videoId) {
    confirmDeleteReset();
    confirmDeleteVideoId = videoId;
    button.classList.add('yta-track-delete-confirm');
    button.textContent = '';
    button.append(icon('close'));
    button.title = 'Confirmer la suppression';
    confirmDeleteTimer = setTimeout(() => {
      confirmDeleteReset();
      renderPlaylist();
    }, DELETE_CONFIRM_MS);
    return;
  }
  deleteTrack(videoId);
}

function renderPlaylist() {
  const list = getPlaylistList();
  const empty = getPlaylistEmpty();
  if (!list || !empty) return;

  tracks.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  if (currentIndex >= 0 && tracks[currentIndex] && player.getCurrentVideoId() !== tracks[currentIndex].videoId) {
    currentIndex = findIndexByVideoId(player.getCurrentVideoId());
  }
  list.textContent = '';
  empty.hidden = tracks.length > 0;

  tracks.forEach((track, index) => {
    const item = document.createElement('li');
    item.className = 'yta-track';
    if (index === currentIndex) {
      item.classList.add('yta-track-current');
    }
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.title = 'Lire cette piste';

    const thumbnail = document.createElement('img');
    thumbnail.className = 'yta-track-thumbnail';
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    thumbnail.src = `https://i.ytimg.com/vi/${track.videoId}/mqdefault.jpg`;

    const meta = document.createElement('div');
    meta.className = 'yta-track-meta';
    const title = document.createElement('p');
    title.className = 'yta-track-title';
    title.textContent = track.title || track.videoId;
    const channel = document.createElement('p');
    channel.className = 'yta-track-channel';
    channel.textContent = track.channel || '';
    meta.append(title, channel);

    const duration = document.createElement('span');
    duration.className = 'yta-track-duration';
    duration.textContent = formatTime(track.durationSec);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'yta-track-delete';
    remove.append(icon('trash'));
    remove.title = 'Supprimer cette piste';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      requestDelete(track.videoId, remove);
    });

    const play = () => playTrackIndex(index);
    item.addEventListener('click', play);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        play();
      }
    });

    item.append(thumbnail, meta, duration, remove);
    list.append(item);
  });
}

// Recharge les pistes depuis IndexedDB (appelé aussi après un enregistrement
// depuis le popup pour rafraîchir la liste en direct).
export async function refreshTracks() {
  if (!db) return;
  tracks = await db.getAllTracks();
  const playingId = player.getCurrentVideoId();
  currentIndex = playingId ? findIndexByVideoId(playingId) : -1;
  if (getOverlay()) {
    renderPlayerZone();
    renderPlaylist();
  }
}

export function getCurrentTrackTitle() {
  const track = currentIndex >= 0 ? tracks[currentIndex] : null;
  return track ? track.title || track.videoId : '';
}

// -------------------------------------------------------- Ouverture/fermeture

async function getStoredOpen() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return Boolean(stored[STORAGE_KEY]);
}

async function setOverlayOpen(open) {
  const overlay = ensureOverlay();
  if (!open) {
    // Fermeture (bouton fermer, Échap, bouton du popup — tous passent ici) :
    // pause de la lecture en cours ET annulation de tout démarrage de
    // lecture en attente. pause() couvre les deux : il coupe le player
    // réel et invalide tout autoplay demandé pendant un chargement. À la
    // réouverture, la reprise ne se fait qu'au clic sur play.
    player.pause();
  }
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  await chrome.storage.local.set({ [STORAGE_KEY]: open });
  return open;
}

// Initialisation : lit l'état mémorisé (fermé par défaut), branche Échap,
// charge la playlist et branche les événements du player masqué.
export async function initOverlay(deps) {
  db = deps.db;
  player = deps.player;

  document.addEventListener('keydown', (event) => {
    const openOverlay = getOverlay();
    if (!openOverlay || !openOverlay.classList.contains('yta-open')) return;
    const target = event.target instanceof Element ? event.target : null;
    if (event.key === 'Escape') {
      setOverlayOpen(false);
      return;
    }
    // Aucun raccourci quand le focus est dans un champ de saisie ou sur un
    // élément activable (bouton, piste) : son action clavier native suffit.
    if (target?.closest('input, textarea, select, button, [role="button"], [contenteditable="true"]')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayPause();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      playPrevious();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      playNext();
    }
  });

  await refreshTracks();

  const open = await getStoredOpen();
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  renderPlayerZone();
  renderPlaylist();
  return open;
}

export function isOverlayOpen() {
  return getOverlay()?.classList.contains('yta-open') === true;
}

// À appeler sur "yt-navigate-finish" : réapplique l'état mémorisé après une
// navigation interne (l'overlay et le player restent attachés à la racine).
export async function onNavigate() {
  const open = await getStoredOpen();
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  return open;
}

export { setOverlayOpen };
