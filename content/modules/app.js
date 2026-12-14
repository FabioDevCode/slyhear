// Orchestration du content script : messages du popup, enregistrement,
// navigation interne YouTube, toast de confirmation.

const TOAST_ID = 'yta-toast';
const TOAST_DURATION_MS = 2500;

function showToast(message, highlight) {
  let toast = document.getElementById(TOAST_ID);
  if (!toast) {
    toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.className = 'yta-toast';
    document.documentElement.append(toast);
  }
  toast.textContent = message;
  toast.classList.toggle('yta-toast-highlight', Boolean(highlight));
  toast.classList.remove('yta-toast-hidden');
  clearTimeout(toast._ytaTimer);
  toast._ytaTimer = setTimeout(() => {
    toast.classList.add('yta-toast-hidden');
  }, TOAST_DURATION_MS);
}

async function handleSaveVideo(db, pageInfo) {
  const track = pageInfo.readPageInfo();
  if (!track) {
    return { status: 'unavailable', title: '' };
  }
  const result = await db.saveTrack(track);
  if (result.status === 'added') {
    showToast(`Ajouté : ${track.title || track.videoId}`);
  } else {
    showToast('Déjà dans la liste', true);
  }
  return { status: result.status, title: track.title };
}

export async function start({ db, overlay, pageInfo, player }) {
  await player.initPlayer();
  await overlay.initOverlay({ db, player });

  // Toasts déclenchés depuis l'overlay (erreurs du player, par exemple).
  document.addEventListener('yta-toast', (event) => {
    showToast(event.detail?.message || '', Boolean(event.detail?.highlight));
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      switch (message?.type) {
        case 'POPUP_QUERY': {
          const track = pageInfo.readPageInfo();
          sendResponse({
            isWatchPage: Boolean(track),
            videoTitle: track ? track.title : '',
            overlayOpen: overlay.isOverlayOpen(),
            currentTrackTitle: overlay.getCurrentTrackTitle()
          });
          break;
        }
        case 'TOGGLE_OVERLAY': {
          const open = await overlay.setOverlayOpen(!overlay.isOverlayOpen());
          sendResponse({ overlayOpen: open });
          break;
        }
        case 'SAVE_VIDEO': {
          const result = await handleSaveVideo(db, pageInfo);
          if (result.status === 'added') {
            await overlay.refreshTracks();
          }
          sendResponse(result);
          break;
        }
        default:
          sendResponse(null);
      }
    })();
    return true;
  });

  document.addEventListener('yt-navigate-finish', () => {
    overlay.onNavigate();
  });
}
