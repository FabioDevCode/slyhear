// Boutons d'action injectés dans l'interface YouTube (points d'entrée
// in-page, en plus du popup — voir AGENTS.md, section « Boutons injectés »).
//
// 1. Bouton rond dans le header, à droite du bouton profil (#avatar-btn) :
//    bascule de l'overlay via le chemin unique overlay.setOverlayOpen
//    (fermeture = pause automatique, comme le popup et Échap).
// 2. Pill « Enregistrer » à gauche du groupe like/dislike
//    (#top-level-buttons-computed) : même chemin unique que le popup
//    (saveCurrentVideo de app.js), état lu dans IndexedDB et rafraîchi via
//    l'événement DOM « yta-tracks-changed ».
//
// Règle absolue : ancre introuvable (non connecté, redesign, A/B test) →
// bouton absent, aucune erreur. Toute injection est idempotente (IDs fixes).

const HEADER_BUTTON_ID = 'yta-header-toggle';
const SAVE_BUTTON_ID = 'yta-save-button';
const TRACKS_CHANGED_EVENT = 'yta-tracks-changed';

let db = null;
let overlay = null;
let pageInfo = null;
let saveAction = null;
let rowObserver = null;
let rowObserverTarget = null;
let pendingStateRefresh = null;

// Icônes SVG inline Material Symbols (famille « rounded », catalogue
// icones.js.org), fill="currentColor", dimensionnées en CSS.
const BOOKMARK_OUTLINE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8.5 19.725L12 17.075l3.5 2.65V5.4q0-.35-.225-.575T14.7 4.6h-5.4q-.35 0-.575.225T8.5 5.4zM6.4 21.5V5.4q0-.875.613-1.488T8.5 3.3h7q.875 0 1.488.612T17.6 5.4v16.1L12 18.3z"/></svg>';
const BOOKMARK_FILLED = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.4 21.5V5.4q0-.875.613-1.488T8.5 3.3h7q.875 0 1.488.612T17.6 5.4v16.1L12 18.3z"/></svg>';

function makeIcon(markup) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  return template.content.firstElementChild;
}

// ------------------------------------------------- Bouton header (overlay) ---

function buildHeaderButton() {
  const button = document.createElement('button');
  button.id = HEADER_BUTTON_ID;
  button.type = 'button';
  button.className = 'yta-header-btn';
  button.title = 'Afficher le player Slyhear';
  button.setAttribute('aria-label', 'Afficher le player Slyhear');
  const img = document.createElement('img');
  img.className = 'yta-header-btn-icon';
  img.alt = '';
  img.src = chrome.runtime.getURL('icons/icon32.png');
  button.append(img);
  button.addEventListener('click', () => {
    overlay.setOverlayOpen(!overlay.isOverlayOpen());
  });
  return button;
}

// Idempotent : ne fait rien si le bouton existe encore dans le DOM.
function ensureHeaderButton() {
  const anchor = document.getElementById('avatar-btn');
  if (!anchor || !anchor.parentNode) return;
  if (document.getElementById(HEADER_BUTTON_ID)) return;
  anchor.parentNode.insertBefore(buildHeaderButton(), anchor.nextSibling);
}

// ---------------------------------------- Bouton « Enregistrer » sous vidéo ---

function getSaveButton() {
  return document.getElementById(SAVE_BUTTON_ID);
}

function setSaveButtonState(button, saved) {
  const iconBox = button.querySelector('.yta-save-icon');
  if (iconBox) {
    iconBox.textContent = '';
    iconBox.append(makeIcon(saved ? BOOKMARK_FILLED : BOOKMARK_OUTLINE));
  }
  button.classList.toggle('yta-saved', saved);
  if (saved) {
    button.title = 'Déjà dans la playlist';
    button.setAttribute('aria-label', 'Déjà dans la playlist');
    button.setAttribute('aria-pressed', 'true');
  } else {
    button.title = 'Enregistrer';
    button.setAttribute('aria-label', 'Enregistrer');
    button.setAttribute('aria-pressed', 'false');
  }
}

// État initial depuis IndexedDB pour la vidéo courante (silencieux hors page
// vidéo ou en cas d'erreur de base : l'icône reste « non enregistrée »).
async function refreshSaveButtonState() {
  const button = getSaveButton();
  if (!button) return;
  const videoId = pageInfo.getVideoId();
  if (!videoId) {
    setSaveButtonState(button, false);
    return;
  }
  let saved = false;
  try {
    saved = Boolean(await db.getTrack(videoId));
  } catch {
    saved = false;
  }
  // La vidéo a pu changer pendant la lecture IndexedDB.
  if (pageInfo.getVideoId() !== videoId) return;
  setSaveButtonState(button, saved);
}

function buildSaveButton() {
  const button = document.createElement('button');
  button.id = SAVE_BUTTON_ID;
  button.type = 'button';
  button.className = 'yta-save-btn';
  const iconBox = document.createElement('span');
  iconBox.className = 'yta-save-icon';
  iconBox.append(makeIcon(BOOKMARK_OUTLINE));
  const label = document.createElement('span');
  label.className = 'yta-save-label';
  label.textContent = 'Enregistrer';
  button.append(iconBox, label);
  setSaveButtonState(button, false);
  button.addEventListener('click', async () => {
    if (button._ytaSaving) return;
    button._ytaSaving = true;
    try {
      // Même chemin unique que le bouton « Enregistrer » du popup :
      // anti-doublons, toast « Ajouté » / « Déjà dans la liste », et
      // émission de yta-tracks-changed (rafraîchissement d'état inclus).
      await saveAction();
    } catch {
      // Échec silencieux : aucun impact sur le reste de l'extension.
    } finally {
      button._ytaSaving = false;
    }
  });
  return button;
}

// Observation légère du conteneur de la rangée : si YouTube re-rend la zone
// (changement de vidéo, resize, A/B), le bouton détaché est réinjecté.
function observeRow() {
  const anchor = document.getElementById('top-level-buttons-computed');
  if (!anchor || !anchor.parentNode) return;
  const target = anchor.parentNode;
  if (rowObserver && rowObserverTarget === target) return;
  if (rowObserver) rowObserver.disconnect();
  rowObserverTarget = target;
  rowObserver = new MutationObserver(() => {
    if (pendingStateRefresh) cancelAnimationFrame(pendingStateRefresh);
    pendingStateRefresh = requestAnimationFrame(() => {
      pendingStateRefresh = null;
      ensureSaveButton();
    });
  });
  rowObserver.observe(target, { childList: true, subtree: true });
}

// Idempotent : pill insérée en PREMIER dans la rangée, à gauche du like.
function ensureSaveButton() {
  const anchor = document.getElementById('top-level-buttons-computed');
  const existing = getSaveButton();
  if (!anchor) {
    // Page sans rangée (accueil, résultats) : bouton absent, pas d'erreur.
    if (existing) existing.remove();
    return;
  }
  if (existing) {
    if (existing.parentNode !== anchor || anchor.firstElementChild !== existing) {
      anchor.insertBefore(existing, anchor.firstElementChild);
    }
  } else if (pageInfo.getVideoId()) {
    anchor.insertBefore(buildSaveButton(), anchor.firstElementChild);
  }
  observeRow();
  refreshSaveButtonState();
}

// ------------------------------------------------------------- Initialisation

export function initInpageButtons(deps) {
  db = deps.db;
  overlay = deps.overlay;
  pageInfo = deps.pageInfo;
  saveAction = deps.saveCurrentVideo;

  // Rafraîchissement partagé : émis par le chemin unique d'enregistrement
  // (popup et bouton in-page) et par la suppression dans l'overlay.
  document.addEventListener(TRACKS_CHANGED_EVENT, () => {
    refreshSaveButtonState();
  });

  const recheck = () => {
    ensureHeaderButton();
    ensureSaveButton();
  };

  // Injection initiale + revérification à chaque navigation SPA (garde
  // idempotente : le header et la rangée survivent aux re-rendus de YouTube).
  document.addEventListener('yt-navigate-finish', recheck);
  recheck();
}
