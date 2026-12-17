// Overlay plein écran : position fixed, inset 0, z-index maximal, thème sombre
// type YouTube Music. Attaché à document.documentElement pour survivre à la
// navigation SPA de YouTube. Zone player + playlist, pilotage du player masqué.
// Le conteneur du player est INDÉPENDANT de l'overlay : masquer l'overlay
// n'arrête ni ne détruit la lecture.

const OVERLAY_ID = 'yta-overlay';
const NO_SCROLL_CLASS = 'yta-no-scroll';
const STORAGE_KEY = 'overlayOpen';
const REPEAT_ONE_KEY = 'repeatOne';
const SHUFFLE_KEY = 'shuffle';
const DELETE_CONFIRM_MS = 3000;

let db = null;
let player = null;
let tracks = [];
let currentIndex = -1;
let confirmDeleteVideoId = null;
let confirmDeleteTimer = null;
let repeatOneActive = false;
let shuffleActive = false;
// Vue bibliothèque (liste d'archives) : jamais mémorisée, toujours fermée à
// l'ouverture de l'overlay. tracks = liste ACTIVE jouable uniquement ;
// libraryTracks = pistes archivées.
let libraryView = false;
let libraryTracks = [];
let confirmDeleteInLibrary = false;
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
  volume: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M19 11.975q0-2.075-1.1-3.787t-2.95-2.563q-.375-.175-.55-.537t-.05-.738q.15-.4.538-.575t.787 0Q18.1 4.85 19.55 7.063T21 11.974t-1.45 4.913t-3.875 3.287q-.4.175-.788 0t-.537-.575q-.125-.375.05-.737t.55-.538q1.85-.85 2.95-2.562t1.1-3.788M7 15H4q-.425 0-.712-.288T3 14v-4q0-.425.288-.712T4 9h3l3.3-3.3q.475-.475 1.088-.213t.612.938v11.15q0 .675-.612.938T10.3 18.3zm9.5-3q0 1.05-.475 1.988t-1.25 1.537q-.25.15-.513.013T14 15.1V8.85q0-.3.263-.437t.512.012q.775.625 1.25 1.575t.475 2"/></svg>',
  repeatOne: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Icon from Material Symbols by Google - https://github.com/google/material-design-icons/blob/master/LICENSE --><path fill="currentColor" d="m6.85 19l.85.85q.3.3.288.7t-.288.7q-.3.3-.712.313t-.713-.288L3.7 18.7q-.15-.15-.213-.325T3.426 18t.063-.375t.212-.325l2.575-2.575q.3-.3.713-.287t.712.312q.275.3.288.7t-.288.7l-.85.85H17v-3q0-.425.288-.712T18 13t.713.288T19 14v3q0 .825-.587 1.413T17 19zm10.3-12H7v3q0 .425-.288.713T6 11t-.712-.288T5 10V7q0-.825.588-1.412T7 5h10.15l-.85-.85q-.3-.3-.288-.7t.288-.7q.3-.3.712-.312t.713.287L20.3 5.3q.15.15.213.325t.062.375t-.062.375t-.213.325l-2.575 2.575q-.3.3-.712.288T16.3 9.25q-.275-.3-.288-.7t.288-.7z"/></svg>',
  shuffle: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><!-- Icon from Font Awesome Solid by Dave Gandy - https://creativecommons.org/licenses/by/4.0/ --><path fill="currentColor" d="M467.8 98.4c12-5 25.7-2.2 34.9 6.9l64 64c6 6 9.4 14.1 9.4 22.6s-3.4 16.6-9.4 22.6l-64 64c-9.2 9.2-22.9 11.9-34.9 6.9S448 268.9 448 256v-32h-32c-10.1 0-19.6 4.7-25.6 12.8L358 280l-40-53.3l21.2-28.3c18.1-24.2 46.6-38.4 76.8-38.4h32v-32c0-12.9 7.8-24.6 19.8-29.6M218 360l40 53.3l-21.2 28.3C218.7 465.8 190.2 480 160 480H96c-17.7 0-32-14.3-32-32s14.3-32 32-32h64c10.1 0 19.6-4.7 25.6-12.8zm284.6 174.6c-9.2 9.2-22.9 11.9-34.9 6.9S448 524.9 448 512v-32h-32c-30.2 0-58.7-14.2-76.8-38.4L185.6 236.8c-6-8.1-15.5-12.8-25.6-12.8H96c-17.7 0-32-14.3-32-32s14.3-32 32-32h64c30.2 0 58.7 14.2 76.8 38.4l153.6 204.8c6 8.1 15.5 12.8 25.6 12.8h32v-32c0-12.9 7.8-24.6 19.8-29.6s25.7-2.2 34.9 6.9l64 64c6 6 9.4 14.1 9.4 22.6s-3.4 16.6-9.4 22.6l-64 64z"/></svg>',
  library: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Icon from Lucide by Lucide Contributors - https://github.com/lucide-icons/lucide/blob/main/LICENSE --><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m16 6l4 14M12 6v14M8 8v12M4 4v16"/></svg>',
  archive: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Icon from Lucide by Lucide Contributors - https://github.com/lucide-icons/lucide/blob/main/LICENSE --><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5v14m18-7H7m8 6l6-6l-6-6"/></svg>',
  plus: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><!-- Icon from Material Symbols by Google - https://github.com/google/material-design-icons/blob/master/LICENSE --><path fill="currentColor" d="M11 13H5v-2h6V5h2v6h6v2h-6v6h-2z"/></svg>'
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
  // Focus programmatique à l'ouverture : premier clic et raccourcis clavier
  // (Échap, Espace, flèches) agissent immédiatement, sans clic préalable.
  overlay.setAttribute('tabindex', '-1');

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

  // Bouton « bibliothèque » : mêmes conventions que le bouton fermer
  // (32×32, rond), aligné avec lui dans le header. Deux états : inactif
  // gris / actif rouge #ff0033 (classe « active »).
  const library = document.createElement('button');
  library.type = 'button';
  library.className = 'yta-overlay-lib';
  library.title = 'Bibliothèque';
  library.setAttribute('aria-label', 'Bibliothèque');
  library.append(icon('library'));

  const actions = document.createElement('div');
  actions.className = 'yta-overlay-actions';
  actions.append(library, close);

  header.append(branding, actions);
  overlay.append(header);

  const zone = document.createElement('main');
  zone.className = 'yta-player-zone';
  overlay.append(zone);
  overlay.append(buildPlaylistSection());
  overlay.append(buildLibrarySection());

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

// Vue bibliothèque : grille de pistes archivées, NON cliquables pour la
// lecture. Le player masqué est indépendant de l'UI : la lecture en cours
// continue pendant cette vue.
function buildLibrarySection() {
  const section = document.createElement('section');
  section.className = 'yta-library';
  section.setAttribute('aria-label', 'Bibliothèque');

  const title = document.createElement('h2');
  title.className = 'yta-playlist-title';
  title.textContent = 'Bibliothèque';

  const empty = document.createElement('p');
  empty.className = 'yta-library-empty';
  empty.textContent = 'La bibliothèque est vide. Archivez des pistes depuis la playlist pour les conserver ici sans les jouer.';

  const grid = document.createElement('ul');
  grid.className = 'yta-library-grid';

  section.append(title, empty, grid);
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

function getLibraryGrid() {
  return getOverlay()?.querySelector('.yta-library-grid') || null;
}

function getLibraryEmpty() {
  return getOverlay()?.querySelector('.yta-library-empty') || null;
}

// Bascule de vue player ↔ bibliothèque. La vue bibliothèque n'est jamais
// mémorisée : setLibraryView(false) est forcé à chaque ouverture.
function setLibraryView(open) {
  libraryView = open;
  confirmDeleteReset();
  const overlay = getOverlay();
  if (!overlay) return;
  overlay.classList.toggle('yta-library-view', open);
  const button = overlay.querySelector('.yta-overlay-lib');
  if (button) button.classList.toggle('active', open);
  renderLibrary();
}

function ensureOverlay() {
  let overlay = getOverlay();
  if (!overlay) {
    ensureBrandFont();
    overlay = buildOverlay();
    overlay.querySelector('.yta-overlay-close').addEventListener('click', () => {
      setOverlayOpen(false);
    });
    overlay.querySelector('.yta-overlay-lib').addEventListener('click', () => {
      setLibraryView(!libraryView);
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

// Piste au hasard pour le mode aléatoire : jamais la piste en cours, sauf
// si la liste ne contient qu'une seule piste.
function pickShuffleIndex() {
  if (tracks.length <= 1) return 0;
  let candidate = currentIndex;
  while (candidate === currentIndex) {
    candidate = Math.floor(Math.random() * tracks.length);
  }
  return candidate;
}

// Fin de piste (état ENDED) : la piste suivante démarre IMMÉDIATEMENT en
// lecture, sans passer par isPlayingNow() — au moment du « ended » l'état
// du player est ENDED (0), ni PLAYING ni BUFFERING, donc l'état ne dit rien
// de l'intention de lecture.
// Priorité : boucle morceau > aléatoire > enchaînement séquentiel avec
// boucle de la liste (la dernière piste revient à la première en lecture).
function playNextAfterEnded() {
  if (repeatOneActive && currentIndex >= 0) {
    player.seek(0);
    player.play();
    return;
  }
  if (shuffleActive && tracks.length > 0) {
    playTrackIndex(pickShuffleIndex(), { autoplay: true });
    return;
  }
  if (currentIndex + 1 < tracks.length) {
    playTrackIndex(currentIndex + 1, { autoplay: true });
  } else if (tracks.length > 0) {
    // Boucle de la liste par défaut : retour à la première piste.
    playTrackIndex(0, { autoplay: true });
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
  const resolveAutoplay = autoplay === null ? isPlayingNow() : autoplay;
  // Un « suivant » manuel passe toujours à une autre piste, même en boucle
  // morceau ; en aléatoire, la piste est tirée au hasard.
  if (shuffleActive) {
    playTrackIndex(pickShuffleIndex(), { autoplay: resolveAutoplay });
    return;
  }
  if (currentIndex + 1 < tracks.length) {
    playTrackIndex(currentIndex + 1, { autoplay: resolveAutoplay });
  } else if (tracks.length > 0) {
    // Ordre circulaire : « suivant » sur la dernière piste revient à la
    // première.
    playTrackIndex(0, { autoplay: resolveAutoplay });
  } else {
    stopPlayback();
  }
}

function playPrevious() {
  // En aléatoire, « précédent » tire aussi une piste au hasard.
  if (shuffleActive && currentIndex >= 0) {
    playTrackIndex(pickShuffleIndex(), { autoplay: isPlayingNow() });
    return;
  }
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
  prev.disabled = currentIndex <= 0 && !shuffleActive;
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
  // Ordre circulaire : « suivant » sur la dernière piste revient à la
  // première (et l'aléatoire tire au hasard) : toujours actif.
  next.disabled = currentIndex < 0;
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
  zone.append(info, controls, buildModesRow());
}

// Boutons de mode « boucle morceau » et « aléatoire », côte à côte sous le
// bouton play. Inactifs = gris (comme l'icône volume), actifs = rouge
// #ff0033 (classe « active »). Préférences persistées dans
// chrome.storage.local, inactives par défaut.
function buildModesRow() {
  const modes = document.createElement('div');
  modes.className = 'yta-modes';

  const repeat = document.createElement('button');
  repeat.type = 'button';
  repeat.className = 'yta-mode yta-mode-repeat';
  repeat.setAttribute('aria-pressed', String(repeatOneActive));
  repeat.append(icon('repeatOne'));
  const applyRepeat = () => {
    repeat.classList.toggle('active', repeatOneActive);
    repeat.title = repeatOneActive
      ? 'Désactiver la boucle du morceau'
      : 'Boucler ce morceau';
    repeat.setAttribute('aria-label', repeat.title);
    repeat.setAttribute('aria-pressed', String(repeatOneActive));
  };
  applyRepeat();
  repeat.addEventListener('click', async () => {
    repeatOneActive = !repeatOneActive;
    applyRepeat();
    await chrome.storage.local.set({ [REPEAT_ONE_KEY]: repeatOneActive });
    updatePlayerControls();
  });

  const shuffle = document.createElement('button');
  shuffle.type = 'button';
  shuffle.className = 'yta-mode yta-mode-shuffle';
  shuffle.setAttribute('aria-pressed', String(shuffleActive));
  shuffle.append(icon('shuffle'));
  const applyShuffle = () => {
    shuffle.classList.toggle('active', shuffleActive);
    shuffle.title = shuffleActive
      ? 'Désactiver la lecture aléatoire'
      : 'Lecture aléatoire';
    shuffle.setAttribute('aria-label', shuffle.title);
    shuffle.setAttribute('aria-pressed', String(shuffleActive));
  };
  applyShuffle();
  shuffle.addEventListener('click', async () => {
    shuffleActive = !shuffleActive;
    applyShuffle();
    await chrome.storage.local.set({ [SHUFFLE_KEY]: shuffleActive });
    updatePlayerControls();
  });

  modes.append(repeat, shuffle);
  return modes;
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
  if (prev) prev.disabled = currentIndex <= 0 && !shuffleActive;
  const next = zone.querySelectorAll('.yta-controls .yta-control')[2];
  if (next) next.disabled = currentIndex < 0;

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
  confirmDeleteInLibrary = false;
  if (confirmDeleteTimer) {
    clearTimeout(confirmDeleteTimer);
    confirmDeleteTimer = null;
  }
}

// Confirmation en deux clics partagée : liste active (suppression définitive)
// et bibliothèque (suppression définitive également).
function requestDelete(videoId, button, inLibrary = false) {
  if (confirmDeleteVideoId !== videoId || confirmDeleteInLibrary !== inLibrary) {
    confirmDeleteReset();
    confirmDeleteVideoId = videoId;
    confirmDeleteInLibrary = inLibrary;
    button.classList.add('yta-track-delete-confirm');
    button.textContent = '';
    button.append(icon('close'));
    button.title = 'Confirmer la suppression';
    confirmDeleteTimer = setTimeout(() => {
      confirmDeleteReset();
      if (inLibrary) renderLibrary();
      else renderPlaylist();
    }, DELETE_CONFIRM_MS);
    return;
  }
  if (inLibrary) deleteLibraryTrack(videoId);
  else deleteTrack(videoId);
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

    // Bouton « archiver » à GAUCHE de la poubelle : retire de la liste
    // active et place en bibliothèque (sans suppression).
    const archive = document.createElement('button');
    archive.type = 'button';
    archive.className = 'yta-track-action yta-track-archive';
    archive.append(icon('archive'));
    archive.title = 'Archiver dans la bibliothèque';
    archive.addEventListener('click', (event) => {
      event.stopPropagation();
      archiveTrack(track.videoId);
    });

    const play = () => playTrackIndex(index);
    item.addEventListener('click', play);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        play();
      }
    });

    item.append(thumbnail, meta, duration, archive, remove);
    list.append(item);
  });

  // Auto-scroll : l'entrée active reste visible à chaque changement de piste
  // (clic, suivant/précédent, fin de piste, aléatoire). « nearest » dans le
  // conteneur scrollable de la playlist uniquement — jamais de scroll de
  // page (l'overlay est en fixed et la page en no-scroll).
  const currentItem = currentIndex >= 0 ? list.children[currentIndex] : null;
  if (currentItem) {
    currentItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

// ------------------------------------------------------------- Bibliothèque

// Archive (liste active → bibliothèque). Si la piste archivée est EN COURS
// de lecture : arrêt net et piste suivante (même logique que la suppression
// de la piste en cours).
async function archiveTrack(videoId) {
  const removedIndex = findIndexByVideoId(videoId);
  if (removedIndex < 0) return;
  const wasCurrent = removedIndex === currentIndex;
  await db.moveTrackToList(videoId, 'bibliothèque');
  confirmDeleteReset();
  await refreshTracks();
  if (wasCurrent) {
    if (removedIndex < tracks.length) {
      playTrackIndex(removedIndex);
    } else {
      stopPlayback();
    }
  }
  document.dispatchEvent(new CustomEvent('yta-tracks-changed'));
}

// Restauration (bibliothèque → liste active) : l'élément quitte la vue
// bibliothèque, la liste active se met à jour.
async function restoreTrack(videoId) {
  await db.moveTrackToList(videoId, 'active');
  confirmDeleteReset();
  await refreshTracks();
  document.dispatchEvent(new CustomEvent('yta-tracks-changed'));
}

// Suppression DÉFINITIVE depuis la bibliothèque (par videoId, inchangé).
async function deleteLibraryTrack(videoId) {
  await db.deleteTrack(videoId);
  libraryTracks = libraryTracks.filter((track) => track.videoId !== videoId);
  confirmDeleteReset();
  renderLibrary();
  document.dispatchEvent(new CustomEvent('yta-tracks-changed'));
}

// Rendu de la grille bibliothèque : même design que la playlist (miniature
// carrée, titre, chaîne, durée), éléments NON cliquables pour la lecture.
// Boutons par élément : « + » (retour en liste active) à GAUCHE de la
// poubelle (suppression définitive, confirmation deux clics).
function renderLibrary() {
  const grid = getLibraryGrid();
  const empty = getLibraryEmpty();
  if (!grid || !empty) return;

  libraryTracks.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  grid.textContent = '';
  empty.hidden = libraryTracks.length > 0;

  libraryTracks.forEach((track) => {
    const item = document.createElement('li');
    item.className = 'yta-track yta-lib-card';

    const thumbnail = document.createElement('img');
    thumbnail.className = 'yta-lib-thumbnail';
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

    const footer = document.createElement('div');
    footer.className = 'yta-lib-footer';

    const duration = document.createElement('span');
    duration.className = 'yta-lib-duration';
    duration.textContent = formatTime(track.durationSec);

    const actions = document.createElement('div');
    actions.className = 'yta-lib-actions';

    const plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'yta-track-action yta-lib-restore';
    plus.append(icon('plus'));
    plus.title = 'Remettre dans la liste active';
    plus.addEventListener('click', () => {
      restoreTrack(track.videoId);
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'yta-track-delete';
    remove.append(icon('trash'));
    remove.title = 'Supprimer définitivement';
    remove.addEventListener('click', () => {
      requestDelete(track.videoId, remove, true);
    });

    actions.append(plus, remove);
    footer.append(duration, actions);
    item.append(thumbnail, meta, footer);
    grid.append(item);
  });
}

// Recharge les pistes depuis IndexedDB (appelé aussi après un enregistrement
// depuis le popup pour rafraîchir la liste en direct).
export async function refreshTracks() {
  if (!db) return;
  const all = await db.getAllTracks();
  tracks = all.filter((track) => track.list !== 'bibliothèque');
  libraryTracks = all.filter((track) => track.list === 'bibliothèque');
  const playingId = player.getCurrentVideoId();
  currentIndex = playingId ? findIndexByVideoId(playingId) : -1;
  if (getOverlay()) {
    renderPlayerZone();
    renderPlaylist();
    renderLibrary();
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

// Focus : à l'ouverture, focus programmatique sur le BOUTON PLAY (premier
// clic ou Espace agit immédiatement), rendu visuellement imperceptible via
// la classe « yta-focus-silent » (retirée dès que l'utilisateur interagit
// ou que le bouton perd le focus — les focus ultérieurs au clavier gardent
// leur anneau) ; à la fermeture, focus restitué à la page YouTube (bouton
// Slyhear du header s'il existe, sinon body). Aucun scroll.
function applyOverlayCloseFocus() {
  const headerButton = document.getElementById('yta-header-toggle');
  if (headerButton instanceof HTMLElement) {
    headerButton.focus({ preventScroll: true });
  } else if (document.body) {
    document.body.focus({ preventScroll: true });
  }
}

function focusPlayButton() {
  const button = getPlayerZone()?.querySelector('.yta-control-play');
  if (!(button instanceof HTMLElement)) return;
  button.classList.add('yta-focus-silent');
  const clearSilent = () => button.classList.remove('yta-focus-silent');
  button.addEventListener('focusout', clearSilent, { once: true });
  button.addEventListener('pointerdown', clearSilent, { once: true });
  button.addEventListener('keydown', clearSilent, { once: true });
  button.focus({ preventScroll: true });
}

// Pause de la vidéo de la page YouTube courante (élément <video> du document
// principal, PAS celui de notre iframe masquée qui vit dans un autre
// document) pour éviter la superposition d'audio avec le player de l'overlay.
// Jamais de reprise automatique à la fermeture.
function pausePageVideoIfNeeded() {
  if (location.pathname !== '/watch') return;
  const pageVideo = document.querySelector('video');
  if (pageVideo && !pageVideo.paused) {
    const result = pageVideo.pause();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  }
}

// Comportement à l'ouverture de l'overlay (bouton Slyhear, popup, état
// restauré) : auto-cue de la première piste si aucune n'est sélectionnée,
// pause de la vidéo de la page, focus imperceptible sur le bouton play.
function onOverlayOpened() {
  // À l'ouverture, TOUJOURS la vue player (la vue bibliothèque n'est jamais
  // mémorisée).
  setLibraryView(false);
  if (currentIndex < 0 && !player.getCurrentVideoId() && tracks.length > 0) {
    playTrackIndex(0, { autoplay: false });
  }
  pausePageVideoIfNeeded();
  focusPlayButton();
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
  if (open) {
    onOverlayOpened();
  } else {
    applyOverlayCloseFocus();
  }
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

  // Préférences de lecture restaurées (inactives par défaut) avant le
  // premier rendu, pour que les boutons de mode affichent l'état réel.
  const storedPrefs = await chrome.storage.local.get([REPEAT_ONE_KEY, SHUFFLE_KEY]);
  repeatOneActive = Boolean(storedPrefs[REPEAT_ONE_KEY]);
  shuffleActive = Boolean(storedPrefs[SHUFFLE_KEY]);

  const open = await getStoredOpen();
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  if (open) {
    onOverlayOpened();
  }
  renderPlayerZone();
  renderPlaylist();
  renderLibrary();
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
  if (open) {
    onOverlayOpened();
  }
  return open;
}

export { setOverlayOpen };
