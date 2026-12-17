// Popup stateless : à l'ouverture, il interroge le content script (état overlay,
// vidéo courante), puis ne fait qu'envoyer des messages. Aucun player ici.

const toggleButton = document.getElementById('toggle-overlay');
const toggleSubtext = document.getElementById('toggle-subtext');
const saveButton = document.getElementById('save-video');
const saveSubtext = document.getElementById('save-subtext');
const saveFeedback = document.getElementById('save-feedback');

const YOUTUBE_URL_PATTERN = /^https:\/\/(www|m|music)\.youtube\.com\//;

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
        return;
      }
      resolve(response);
    });
  });
}

function toggleSubtextFor(state) {
  if (state.currentTrackTitle) {
    return `En lecture : ${state.currentTrackTitle}`;
  }
  return state.overlayOpen
    ? 'L\'overlay est actuellement affiché'
    : 'L\'overlay est actuellement masqué';
}

// JAMAIS textContent sur le bouton toggle : cela écraserait le SVG Slyhear.
// L'état s'applique via la classe « active » + aria-label/title de l'action.
// La section « Enregistrer cette vidéo » (bouton, sous-texte, feedback) suit
// l'état RÉEL de l'overlay : masquée (attribut hidden natif) tant qu'il est
// ouvert, visible sinon.
const saveSection = saveButton.closest('.action');

function setToggleState({ enabled, open, subtext }) {
  toggleButton.disabled = !enabled;
  toggleButton.classList.toggle('active', Boolean(open));
  const label = open ? 'Masquer le player' : 'Afficher le player';
  toggleButton.setAttribute('aria-label', label);
  toggleButton.title = label;
  toggleSubtext.textContent = subtext;
  saveSection.hidden = Boolean(open);
  saveFeedback.hidden = Boolean(open) || saveFeedback.textContent === '';
}

function setSaveState({ enabled, subtext }) {
  saveButton.disabled = !enabled;
  saveSubtext.textContent = subtext;
}

function showFeedback(text, accent) {
  saveFeedback.textContent = text;
  saveFeedback.classList.toggle('feedback-accent', Boolean(accent));
  saveFeedback.hidden = false;
}

async function queryState(tab) {
  try {
    const state = await sendToTab(tab.id, { type: 'POPUP_QUERY' });
    if (!state) {
      throw new Error('Réponse invalide du content script');
    }
    setToggleState({
      enabled: true,
      open: state.overlayOpen,
      subtext: toggleSubtextFor(state)
    });
    if (state.isWatchPage) {
      setSaveState({
        enabled: true,
        subtext: state.videoTitle
          ? `Vidéo détectée : ${state.videoTitle}`
          : 'Vidéo détectée sur cette page.'
      });
    } else {
      setSaveState({
        enabled: false,
        subtext: 'Ouvrez une page vidéo YouTube (youtube.com/watch) pour enregistrer une vidéo'
      });
    }
  } catch {
    setToggleState({
      enabled: false,
      open: false,
      subtext: 'Rechargez la page YouTube pour activer l\'extension'
    });
    setSaveState({
      enabled: false,
      subtext: 'Rechargez la page YouTube pour activer l\'extension'
    });
  }
}

toggleButton.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  try {
    const response = await sendToTab(tab.id, { type: 'TOGGLE_OVERLAY' });
    if (response) {
      setToggleState({
        enabled: true,
        open: response.overlayOpen,
        subtext: toggleSubtextFor(response)
      });
    }
  } catch {
    setToggleState({
      enabled: false,
      open: false,
      subtext: 'Le content script ne répond plus, rechargez la page'
    });
  }
});

saveButton.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  try {
    const response = await sendToTab(tab.id, { type: 'SAVE_VIDEO' });
    if (!response) return;
    if (response.status === 'added') {
      showFeedback(`Ajouté : ${response.title || 'vidéo'}`);
    } else if (response.status === 'duplicate') {
      showFeedback('Déjà dans la liste', true);
    } else {
      showFeedback('Aucune vidéo détectée sur cette page.', true);
    }
  } catch {
    showFeedback('Erreur : le content script ne répond plus.', true);
  }
});

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !YOUTUBE_URL_PATTERN.test(tab.url || '')) {
    setToggleState({
      enabled: false,
      open: false,
      subtext: 'Cette fonction est disponible uniquement sur youtube.com'
    });
    setSaveState({
      enabled: false,
      subtext: 'Ouvrez une page youtube.com pour utiliser l\'extension'
    });
    return;
  }
  await queryState(tab);
})();
