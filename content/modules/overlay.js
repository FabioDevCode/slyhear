// Overlay plein écran : position fixed, inset 0, z-index maximal, thème sombre
// type YouTube Music. Attaché à document.documentElement pour survivre à la
// navigation SPA de YouTube. État ouvert/fermé mémorisé dans chrome.storage.local
// (clé "overlayOpen", fermé par défaut au premier chargement).

const OVERLAY_ID = 'yta-overlay';
const NO_SCROLL_CLASS = 'yta-no-scroll';
const STORAGE_KEY = 'overlayOpen';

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
  const placeholder = document.createElement('p');
  placeholder.className = 'yta-placeholder';
  placeholder.textContent = 'Le lecteur audio et la playlist arriveront à l\'itération 2.';
  zone.append(placeholder);
  overlay.append(zone);

  return overlay;
}

function getOverlay() {
  return document.getElementById(OVERLAY_ID);
}

function ensureOverlay() {
  let overlay = getOverlay();
  if (!overlay) {
    overlay = buildOverlay();
    overlay.querySelector('.yta-overlay-close').addEventListener('click', () => {
      setOverlayOpen(false);
    });
    document.documentElement.append(overlay);
  }
  return overlay;
}

async function getStoredOpen() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return Boolean(stored[STORAGE_KEY]);
}

async function setOverlayOpen(open) {
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  await chrome.storage.local.set({ [STORAGE_KEY]: open });
  return open;
}

// Initialisation : lit l'état mémorisé (fermé par défaut), branche la touche Échap.
export async function initOverlay() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && getOverlay()?.classList.contains('yta-open')) {
      setOverlayOpen(false);
    }
  });
  const open = await getStoredOpen();
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  return open;
}

export function isOverlayOpen() {
  return getOverlay()?.classList.contains('yta-open') === true;
}

// À appeler sur "yt-navigate-finish" : réapplique l'état mémorisé après une
// navigation interne (l'overlay reste attaché à la racine du document).
export async function onNavigate() {
  const open = await getStoredOpen();
  const overlay = ensureOverlay();
  overlay.classList.toggle('yta-open', open);
  document.documentElement.classList.toggle(NO_SCROLL_CLASS, open);
  return open;
}

export { setOverlayOpen };
