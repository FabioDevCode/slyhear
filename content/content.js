// Point d'entrée du content script. Les scripts de contenu ne peuvent pas être
// déclarés "module" dans le manifest : on charge les modules ES via import()
// dynamique (fichiers exposés via web_accessible_resources).

(async () => {
  const base = chrome.runtime.getURL('content/modules/');
  const [db, overlay, pageInfo, player, app] = await Promise.all([
    import(base + 'db.js'),
    import(base + 'overlay.js'),
    import(base + 'page-info.js'),
    import(base + 'player.js'),
    import(base + 'app.js')
  ]);
  await app.start({ db, overlay, pageInfo, player });
})();
