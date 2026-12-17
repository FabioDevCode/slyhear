// Boutons d'action injectés dans l'interface YouTube (points d'entrée
// in-page, en plus du popup — voir AGENTS.md, section « Boutons injectés »).
//
// 1. Bouton rond dans le header, à droite du bouton profil (#avatar-btn) :
//    bascule de l'overlay via le chemin unique overlay.setOverlayOpen
//    (fermeture = pause automatique, comme le popup et Échap).
// 2. Bouton « Enregistrer » (40×40, icône seule) à gauche du groupe
//    like/dislike (#top-level-buttons-computed) : même chemin unique que le
//    popup (saveCurrentVideo de app.js), état lu dans IndexedDB et rafraîchi
//    via l'événement DOM « yta-tracks-changed ».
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

// Icônes SVG personnalisées (grille 32×32), fill/stroke="currentColor",
// sans width/height (dimensionnées par le CSS du bouton). L'id de masque
// du SVG header est préfixé « yta- » pour éviter toute collision avec
// d'autres SVG de la page.
const SAVE_ICON_IDLE = '<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M12.7598 6.74829C13.3334 6.13377 14.1916 5.87181 15.0107 6.06079L19.2109 7.03052C22.625 7.81891 25.3601 10.3682 26.3848 13.719L27.9854 18.9553C28.0199 19.0686 27.9918 19.1919 27.9111 19.2786L27.8721 19.3147C27.6721 19.4722 27.356 19.3518 27.3115 19.0881C27.216 18.5197 27.0706 17.8973 26.874 17.2542C26.1551 14.903 25.042 13.1578 24.3887 13.3567C24.3078 13.3815 24.2052 13.3712 24.1533 13.3098L24.1348 13.2805C23.6871 12.3291 23.2514 11.7797 22.9268 11.8538C22.5968 11.9304 22.0656 12.1457 21.8477 11.9172L21.8086 11.8655C21.4513 11.2665 21.1329 10.9493 20.8994 11.011C20.5552 11.1032 19.9999 11.3837 19.7227 11.1858L19.6709 11.1399C19.5014 10.9501 19.3511 10.8634 19.2285 10.8958C18.5692 11.0739 18.9516 14.6398 20.083 18.8616C20.5802 20.7166 21.1399 22.3897 21.667 23.6672C22.0523 24.6016 21.9205 25.7013 21.2314 26.4407C20.6988 27.0122 19.9179 27.2762 19.1533 27.1526L19.001 27.1233L14.792 26.1516C11.3762 25.3631 8.64026 22.8117 7.61523 19.4592L6.01465 14.2229C5.9803 14.1103 6.00861 13.9877 6.08887 13.9016C6.28497 13.6919 6.64603 13.8149 6.68945 14.0989C6.78375 14.716 6.94007 15.404 7.1582 16.1174C7.85492 18.3955 8.92122 20.1042 9.58105 20.0266L9.64355 20.0139C9.73567 19.9858 9.85551 20.003 9.89648 20.0901C10.3163 20.9822 10.7251 21.5205 11.042 21.5227L11.1045 21.5159C11.4565 21.4339 12.0375 21.195 12.2227 21.5051C12.5804 22.1044 12.8992 22.4218 13.1328 22.3596C13.5003 22.2608 14.108 21.948 14.3613 22.2317C14.5092 22.3971 14.6421 22.4841 14.7549 22.4817L14.8027 22.4749C15.4209 22.3079 15.1241 19.1632 14.1523 15.2922L13.9492 14.509C13.8102 13.9903 13.6653 13.4858 13.5186 13.0002H15.083C15.1898 13.3658 15.2955 13.7398 15.3975 14.1204C15.9769 16.2824 16.3741 18.3091 16.5391 19.8489C16.6203 20.6069 16.6534 21.3167 16.6006 21.8879C16.575 22.1643 16.5211 22.5036 16.3887 22.8254C16.271 23.1112 15.946 23.7215 15.1904 23.9241L14.9805 23.9661C14.5124 24.0306 14.1184 23.8854 13.8701 23.7473C13.8524 23.7374 13.8355 23.7244 13.8184 23.7141C13.7973 23.7213 13.7763 23.7298 13.7559 23.7366C13.6922 23.7578 13.6095 23.7842 13.5215 23.8079L13.5186 23.8088C13.3278 23.8596 13.1472 23.874 12.9795 23.8655C13.6455 24.2334 14.3671 24.5138 15.1289 24.6897L19.3389 25.6614C19.6282 25.7279 19.9313 25.6353 20.1338 25.4182C20.3694 25.1654 20.4733 24.7078 20.2803 24.2395C19.7235 22.89 19.1439 21.1536 18.6338 19.2502V19.2493C18.0546 17.0877 17.6574 15.0614 17.4922 13.5217C17.4109 12.7641 17.3781 12.0556 17.4307 11.4846C17.4561 11.2081 17.5094 10.8681 17.6416 10.5461C17.7587 10.2609 18.0824 9.65143 18.8369 9.44751L18.8418 9.44653C19.4042 9.29677 19.8809 9.46762 20.1631 9.62524C20.1795 9.63447 20.195 9.64599 20.2109 9.65552C20.2328 9.64803 20.2551 9.64016 20.2764 9.63306C20.3401 9.61178 20.4225 9.5854 20.5107 9.56177H20.5137C20.8697 9.46714 21.1886 9.49396 21.459 9.57446C20.6762 9.07712 19.8044 8.7065 18.873 8.49146L14.6738 7.52173C14.3765 7.45309 14.0647 7.54867 13.8564 7.77173C13.6131 8.0325 13.5051 8.50892 13.6992 9.00024H12.1465C12.0123 8.25999 12.1666 7.48532 12.6338 6.89478L12.7598 6.74829Z"/><path fill="currentColor" d="M5 11C5 10.5398 5.3731 10.1667 5.83333 10.1667H14.1667C14.6269 10.1667 15 10.5398 15 11C15 11.4602 14.6269 11.8333 14.1667 11.8333H5.83333C5.3731 11.8333 5 11.4602 5 11Z"/><path fill="currentColor" d="M9.16667 6.83333C9.16667 6.3731 9.53976 6 10 6C10.4602 6 10.8333 6.3731 10.8333 6.83333V15.1667C10.8333 15.6269 10.4602 16 10 16C9.53976 16 9.16667 15.6269 9.16667 15.1667V6.83333Z"/></svg>';

const SAVE_ICON_SAVED = '<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="M19.21 7.03027C22.6243 7.81847 25.359 10.3678 26.3838 13.7188L27.9854 18.9551C28.0201 19.0686 27.9911 19.1916 27.9102 19.2783C27.7152 19.4871 27.3589 19.3696 27.3115 19.0879C27.216 18.5194 27.0697 17.8972 26.873 17.2539C26.154 14.9023 25.041 13.1567 24.3877 13.3564C24.2953 13.3846 24.175 13.3676 24.1338 13.2803C23.686 12.3285 23.2504 11.7789 22.9258 11.8535C22.5737 11.9354 21.9929 12.1753 21.8076 11.8652C21.4502 11.266 21.132 10.9486 20.8984 11.0107C20.531 11.1093 19.9235 11.4226 19.6699 11.1396C19.5003 10.9498 19.3501 10.8628 19.2275 10.8955C18.5689 11.0752 18.9509 14.6406 20.082 18.8613C20.5792 20.7165 21.1398 22.3893 21.667 23.667C22.0524 24.6013 21.9204 25.701 21.2314 26.4404C20.6634 27.05 19.8129 27.3104 19.001 27.123L14.791 26.1514C11.3752 25.3628 8.63914 22.8115 7.61426 19.459L6.01367 14.2227C5.97941 14.1101 6.00768 13.9874 6.08789 13.9014C6.28389 13.6911 6.64496 13.8145 6.68848 14.0986C6.78277 14.7158 6.93907 15.4037 7.15723 16.1172C7.87613 18.4681 8.98923 20.2124 9.64258 20.0137C9.73471 19.9854 9.85443 20.0027 9.89551 20.0898C10.3432 21.0414 10.7789 21.5899 11.1035 21.5156C11.4554 21.4338 12.0364 21.1948 12.2217 21.5049C12.5793 22.1041 12.8982 22.421 13.1318 22.3594C13.4992 22.2607 14.1068 21.9479 14.3604 22.2314C14.5295 22.4209 14.6793 22.5066 14.8018 22.4746C15.4054 22.3129 15.136 19.3154 14.2197 15.5732C16.434 14.6904 18 12.5291 18 10C18 8.68802 17.5767 7.47577 16.8623 6.48828L19.21 7.03027Z"/><path fill="currentColor" d="M12 5C14.7614 5 17 7.23858 17 10C17 12.7614 14.7614 15 12 15C9.23858 15 7 12.7614 7 10C7 7.23858 9.23858 5 12 5ZM14.8223 8.14551C14.653 7.97628 14.3782 7.97628 14.209 8.14551L11.4512 10.9023L9.91992 9.37109C9.75069 9.20187 9.47587 9.20187 9.30664 9.37109C9.13754 9.54028 9.13759 9.81419 9.30664 9.9834L11.1455 11.8223L11.2129 11.8779C11.3811 11.989 11.6097 11.9703 11.7578 11.8223L14.8223 8.75781C14.9912 8.58864 14.9912 8.31469 14.8223 8.14551Z"/></svg>';

const HEADER_ICON = '<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><mask id="yta-stroke0-4012-214" fill="white"><path d="M18.2109 6.02995C21.6252 6.81816 24.3598 9.36795 25.3846 12.7189L26.9859 17.9552C27.0206 18.0687 26.9921 18.1921 26.9111 18.2789C26.7162 18.4877 26.3594 18.3699 26.3121 18.0882C26.2165 17.5196 26.0707 16.8973 25.874 16.2539C25.155 13.9023 24.042 12.1567 23.3887 12.3564C23.2962 12.3848 23.176 12.3677 23.1348 12.2803C22.687 11.3285 22.2514 10.7789 21.9268 10.8535C21.5747 10.9353 20.9939 11.1754 20.8086 10.8652C20.4511 10.266 20.133 9.94863 19.8994 10.0107C19.532 10.1092 18.9246 10.4227 18.6709 10.1396C18.5012 9.94968 18.3511 9.86283 18.2285 9.89551C17.5692 10.0737 17.9516 13.6396 19.083 17.8613C19.5802 19.7165 20.1402 21.3891 20.6674 22.6668C21.053 23.6013 20.9209 24.7011 20.2317 25.4406C19.6635 26.0502 18.8132 26.3103 18.0013 26.1229L13.7919 25.1512C10.3759 24.3627 7.6401 21.8116 6.6152 18.4589L5.01462 13.223C4.98019 13.1104 5.00844 12.988 5.08874 12.9018C5.28477 12.6915 5.64578 12.8146 5.6892 13.0988C5.78349 13.716 5.94004 14.4037 6.1582 15.1172C6.87728 17.4686 7.99026 19.2134 8.64355 19.0137C8.73572 18.9854 8.85545 19.0026 8.89648 19.0898C9.34441 20.0419 9.7798 20.5906 10.1045 20.5156C10.4564 20.4337 11.0375 20.1946 11.2227 20.5049C11.5806 21.1045 11.8992 21.4215 12.1328 21.3594C12.5003 21.2607 13.1079 20.9476 13.3613 21.2314C13.5307 21.4211 13.6802 21.507 13.8027 21.4746C14.4626 21.2978 14.0808 17.7315 12.9492 13.5088C12.4394 11.6064 11.8636 9.89583 11.3248 8.60643C10.9237 7.64668 11.0506 6.50846 11.7604 5.74807C12.3341 5.13343 13.1921 4.87136 14.0113 5.06049L18.2109 6.02995Z"/></mask><path d="M25.874 16.2539C26.0707 16.8973 26.2165 17.5196 26.3121 18.0882C26.3594 18.3699 26.7162 18.4877 26.9111 18.2789C26.9921 18.1921 27.0206 18.0687 26.9859 17.9552L25.3846 12.7189C24.3598 9.36795 21.6252 6.81816 18.2109 6.02995L14.0113 5.06049C13.1921 4.87136 12.3341 5.13343 11.7604 5.74807C11.0506 6.50846 10.9237 7.64668 11.3248 8.60643C11.8636 9.89583 12.4394 11.6064 12.9492 13.5088C14.0808 17.7315 14.4626 21.2978 13.8027 21.4746C13.6802 21.507 13.5307 21.4211 13.3613 21.2314C13.1079 20.9476 12.5003 21.2607 12.1328 21.3594C11.8992 21.4215 11.5806 21.1045 11.2227 20.5049C11.0375 20.1946 10.4564 20.4337 10.1045 20.5156C9.7798 20.5906 9.34441 20.0419 8.89648 19.0898C8.85545 19.0026 8.73572 18.9854 8.64355 20.0137C7.99026 20.2134 6.87728 17.4686 6.1582 15.1172C5.94004 14.4037 5.78349 13.716 5.6892 13.0988C5.64578 12.8146 5.28477 12.6915 5.08874 12.9018C5.00844 12.988 4.98019 13.1104 5.01462 13.223L6.6152 18.4589C7.6401 21.8116 10.3759 24.3627 13.7919 25.1512L18.0013 26.1229C18.8132 26.3103 19.6635 26.0502 20.2317 25.4406C20.9209 24.7011 21.053 23.6013 20.6674 22.6668C20.1402 21.3891 19.5802 19.7165 19.083 17.8613C17.9516 13.6396 17.5692 10.0737 18.2285 9.89551C18.3511 9.86283 18.5012 9.94968 18.6709 10.1396C18.9246 10.4227 19.532 10.1092 19.8994 10.0107C20.133 9.94863 20.4511 10.266 20.8086 10.8652C20.9939 11.1754 21.5747 10.9353 21.9268 10.8535C22.2514 10.7789 22.687 11.3285 23.1348 12.2803C23.176 12.3677 23.2962 12.3848 23.3887 12.3564C24.042 12.1567 25.155 13.9023 25.874 16.2539Z" stroke-width="3" stroke="currentColor" mask="url(#yta-stroke0-4012-214)"/></svg>';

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
  button.append(makeIcon(HEADER_ICON));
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
    iconBox.append(makeIcon(saved ? SAVE_ICON_SAVED : SAVE_ICON_IDLE));
  }
  button.classList.toggle('yta-saved', saved);
  if (saved) {
    button.title = 'Déjà dans la playlist';
    button.setAttribute('aria-label', 'Déjà dans la playlist');
    button.setAttribute('aria-pressed', 'true');
  } else {
    button.title = 'Enregistrer cette vidéo';
    button.setAttribute('aria-label', 'Enregistrer cette vidéo');
    button.setAttribute('aria-pressed', 'false');
  }
}

// État initial depuis IndexedDB pour la vidéo courante (silencieux hors page
// vidéo ou en cas d'erreur de base : l'icône reste « non enregistrée »).
// La coche reflète la présence dans la liste ACTIVE uniquement : une vidéo
// en bibliothèque affiche l'état normal.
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
    const track = await db.getTrack(videoId);
    saved = Boolean(track && track.list !== 'bibliothèque');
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
  iconBox.append(makeIcon(SAVE_ICON_IDLE));
  button.append(iconBox);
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
