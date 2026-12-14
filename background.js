// Service worker minimal : aucune tâche de fond n'est nécessaire à l'itération 1.
// L'état de l'overlay vit dans chrome.storage.local, géré par le content script.

chrome.runtime.onInstalled.addListener(() => {});
