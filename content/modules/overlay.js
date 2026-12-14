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

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function findIndexByVideoId(videoId) {
  return tracks.findIndex((track) => track.videoId === videoId);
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
  const logo = document.createElement('span');
  logo.className = 'yta-overlay-logo';
  logo.textContent = '▶';
  const heading = document.createElement('h1');
  heading.textContent = 'YouTube Audio Player';
  branding.append(logo, heading);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'yta-overlay-close';
  close.textContent = 'Fermer ✕';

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
  currentIndex = index;
  player.load(tracks[index].videoId, { autoplay });
  renderPlayerZone();
  renderPlaylist();
}

function stopPlayback() {
  player.stop();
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

function playNext() {
  // Aucune piste sélectionnée : charge la première piste, chargée en pause.
  if (currentIndex < 0) {
    if (tracks.length > 0) playTrackIndex(0, { autoplay: false });
    return;
  }
  if (currentIndex + 1 < tracks.length) {
    playTrackIndex(currentIndex + 1, { autoplay: isPlayingNow() });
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
  playNext();
}

function bindPlayerEvents() {
  player.onPlayerEvent(({ event, payload }) => {
    if (event === 'state' || event === 'progress') {
      updatePlayerControls();
    } else if (event === 'ended') {
      playNext();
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
  thumbnail.src = (track || {}).thumbnail || `https://i.ytimg.com/vi/${state.videoId}/hqdefault.jpg`;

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
  prev.textContent = '⏮';
  prev.title = 'Piste précédente';
  prev.disabled = currentIndex <= 0;
  prev.addEventListener('click', playPrevious);

  const playPause = document.createElement('button');
  playPause.type = 'button';
  playPause.className = 'yta-control yta-control-play';
  playPause.textContent = state.state === 1 ? '⏸' : '▶';
  playPause.title = state.state === 1 ? 'Pause' : 'Lecture';
  playPause.addEventListener('click', togglePlayPause);

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'yta-control';
  next.textContent = '⏭';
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
  bar.addEventListener('change', () => {
    // Seek ignoré pendant le chargement d'une piste (état buffering initial).
    if (player.isLoading()) return;
    player.seek(Number(bar.value));
  });

  const total = document.createElement('span');
  total.className = 'yta-progress-time';
  total.textContent = formatTime(state.duration || (track && track.durationSec) || 0);

  progress.append(elapsed, bar, total);

  const volumeBox = document.createElement('div');
  volumeBox.className = 'yta-volume';
  const volumeIcon = document.createElement('span');
  volumeIcon.className = 'yta-volume-icon';
  volumeIcon.textContent = '🔊';
  const volumeBar = document.createElement('input');
  volumeBar.type = 'range';
  volumeBar.className = 'yta-volume-bar';
  volumeBar.min = 0;
  volumeBar.max = 100;
  volumeBar.value = state.volume;
  volumeBar.setAttribute('aria-label', 'Volume');
  volumeBar.addEventListener('input', () => {
    player.setVolume(Number(volumeBar.value));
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
    playPause.textContent = state.state === 1 ? '⏸' : '▶';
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
  }
  const volumeBar = zone.querySelector('.yta-volume-bar');
  if (volumeBar && document.activeElement !== volumeBar) {
    volumeBar.value = state.volume;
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
}

function requestDelete(videoId, button) {
  if (confirmDeleteVideoId !== videoId) {
    confirmDeleteReset();
    confirmDeleteVideoId = videoId;
    button.classList.add('yta-track-delete-confirm');
    button.textContent = 'Confirmer ✕';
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
    thumbnail.src = track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;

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
    remove.textContent = '✕';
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
