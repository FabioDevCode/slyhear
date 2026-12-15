// Point d'entrée du content script. Les scripts de contenu ne peuvent pas être
// déclarés "module" dans le manifest : on charge les modules ES via import()
// dynamique (fichiers exposés via web_accessible_resources).
// Garde anti double-injection : le marqueur vit sur le DOM (et non sur window)
// pour survivre aux rechargements de l'extension sur un onglet déjà ouvert,
// et empêche l'accumulation d'écouteurs (yt-navigate-finish, onMessage).

(() => {
  const root = document.documentElement;
  if (root.hasAttribute('data-yta-initialized')) return;
  root.setAttribute('data-yta-initialized', 'true');

  (async () => {
    const base = chrome.runtime.getURL('content/modules/');
    const [db, overlay, pageInfo, player, inpageButtons, app] = await Promise.all([
      import(base + 'db.js'),
      import(base + 'overlay.js'),
      import(base + 'page-info.js'),
      import(base + 'player.js'),
      import(base + 'inpage-buttons.js'),
      import(base + 'app.js')
    ]);
    await app.start({ db, overlay, pageInfo, player, inpageButtons });
  })();
})();
