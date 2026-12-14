# AGENTS.md

Règles de travail pour l'agent de codage (Vibe Code). Ce fichier fait autorité sur les choix techniques du projet.

## Contexte

Extension Chrome Manifest V3, usage personnel d'abord (publication Chrome Web Store envisagée plus tard). Elle transforme YouTube en player audio : overlay plein écran par-dessus `*.youtube.com/*`, playlist d'URLs de vidéos enregistrées (IndexedDB), lecture via une iframe masquée de la page de lecture YouTube, contrôlée par notre propre UI. L'utilisateur final ne veut pas toucher au code : chaque itération doit être testable en chargeant le dossier dans `chrome://extensions` en mode développeur.

## Choix techniques non négociables

- **JavaScript vanilla en modules ES. Pas de framework, pas de bundler, pas de npm, pas de node_modules, zéro dépendance.** Le dossier du repo doit être chargé tel quel dans `chrome://extensions` sans aucune étape de build.
- **Manifest V3** uniquement. Pas de code inline (CSP MV3) : tout le JS dans des fichiers externes.
- **Permissions minimales** : `storage`, `host_permissions` limités à `https://www.youtube.com/*` et `https://m.youtube.com/*`. Ne jamais demander plus.
- **UI en français.** Commentaires de code en français acceptés.
- **Lecture audio via une iframe masquée de la page de lecture YouTube (same-origin), pilotée par le player interne de la page** (`#movie_player`) via un pont en monde MAIN. PAS le player d'embed (`youtube.com/embed`) : depuis fin 2025, YouTube exige une identité de client (header Referer) que le player d'embed ne valide pas dans ce contexte (erreur 153 « embedder.identity.missing.referrer »), et de nombreuses vidéos interdisent la lecture intégrée (erreurs 101/150). La page de lecture réelle, chargée en iframe same-origin depuis une page youtube.com (autorisée par `X-Frame-Options: SAMEORIGIN`), contourne ces deux familles de blocage.

## Architecture imposée

- `manifest.json` : MV3, content script sur `*.youtube.com/*`, popup (`popup.html` + `popup.js`), service worker (`background.js`).
- **L'iframe de lecture vit dans le content script, attachée à `document.documentElement`** (racine du document), jamais dans un conteneur que YouTube remplace lors de sa navigation SPA. Objectif : le player survit quand on navigue d'une vidéo à l'autre.
- L'iframe masquée charge `https://www.youtube.com/watch?v=<videoId>` et reste **rendue mais hors champ** (1x1 px, position fixe, opacité 0, jamais `display:none`).
- **Pont MAIN world (`content/bridge-main.js`)** : entrée `content_scripts` du manifest avec `world: "MAIN"` et `all_frames: true`, matchant `*.youtube.com/*`. Il ne s'active QUE dans notre iframe de lecture (`window.top !== window.self` et `window.frameElement?.id === 'yta-player-iframe'`) ; inactif sur les pages YouTube normales. Il contrôle le player interne de la page (`#movie_player` : `playVideo`, `pauseVideo`, `seekTo`, `getCurrentTime`, `getDuration`, `getPlayerState`, `setVolume`, `loadVideoById`, `cueVideoById`) et communique avec `player.js` (monde isolé) par postMessage same-origin (préfixe de type de message `yta-`, vérification de l'origine).
- **Changement de piste sans navigation quand l'API interne est disponible** (`loadVideoById` = lecture immédiate, `cueVideoById` = chargé en pause) : conserver le document courant préserve l'activation utilisateur et l'enchaînement automatique. Le changement de `src` de l'iframe reste le repli (l'activation est alors perdue, d'où l'ordre de préférence).
- **Repli si `#movie_player` est absent ou sans API** : pilotage direct de l'élément `<video>` du `contentDocument` (same-origin), avec garde « rester en pause » (si un `play` survient sans action utilisateur alors que l'état demandé est pause, re-pause au plus une fois par cycle) et rechargement de l'iframe au changement de vidéo.
- Injection sur le chargement initial **et** sur l'événement `yt-navigate-finish` (navigation interne YouTube).
- **Le popup est stateless** : il interroge le content script à l'ouverture (état overlay, piste en cours, vidéo courante) et ne fait qu'envoyer des messages (`chrome.tabs.sendMessage`). **Aucun player, aucune lecture dans le popup** (tout est détruit à sa fermeture).
- Overlay plein écran : `position: fixed; inset: 0; z-index` maximal, **aucun scroll de page**. Les listes scrollent uniquement à l'intérieur de leurs propres zones (`overflow-y: auto` internes). Masquable via l'icône, un bouton fermer, et la touche Échap.

## Règles de conformité

- **Jamais d'extraction de flux audio** (type yt-dlp) : interdit par les CGU YouTube, motif de rejet du Web Store. Uniquement la lecture via la page YouTube officielle chargée dans l'iframe masquée.
- **Autoplay** : le premier `play()` doit toujours venir d'un clic utilisateur. L'enchaînement piste suivante pendant une lecture initiée par l'utilisateur est acceptable (le pont `loadVideoById` reste dans le même document activé).
- L'utilisateur doit toujours avoir des contrôles visibles pour arrêter le son (politique développeur YouTube sur la lecture en arrière-plan).

## Modèle de données

IndexedDB `yt-audio-player`, store `tracks`, clé `videoId` :

```text
{ videoId, url, title, channel, thumbnail, durationSec, addedAt, positionMs }
```

`chrome.storage.local` : préférences UI uniquement (overlay ouvert/fermé, volume). `positionMs` : prévu pour la V2 (reprise de lecture), garder le champ dès maintenant.

## Fonctionnalités attendues (MVP)

1. Popup de l'icône avec exactement deux boutons :
   - « Afficher / Masquer le player » : bascule l'overlay, libellé reflétant l'état réel, sous-texte avec la piste en cours, n'interrompt jamais la lecture. Désactivé hors YouTube.
   - « Enregistrer cette vidéo » : ajoute la vidéo courante à IndexedDB, affiche le titre détecté, feedback « Ajouté » ou « Déjà dans la liste », désactivé hors page vidéo avec sous-texte explicatif.
2. Overlay plein écran : en-tête, zone player (titre, chaîne, miniature, contrôles), playlist (miniature, titre, chaîne, durée ; clic pour jouer ; suppression ; piste en cours surlignée).
3. Contrôles : play/pause, précédent/suivant, barre de progression cliquable, volume, temps écoulé/total. L'état affiché (icône play/pause, progression) doit toujours correspondre à l'état réel du player.
4. **Règles d'interaction de lecture (comportement attendu, à la lettre)** :
   - play/pause fiable à tout moment, y compris après plusieurs changements de piste ;
   - « suivant » / « précédent » pendant une lecture en cours : la piste suivante démarre automatiquement (enchaînement immédiat) ;
   - « suivant » / « précédent » pendant une pause : la piste suivante est chargée mais reste en pause, aucun son ne démarre ; l'utilisateur lance la lecture via play ;
   - clic direct sur une piste de la playlist : lecture immédiate (intention explicite) ;
   - fermeture de l'overlay (bouton fermer, Échap, bouton du popup) : mise en pause automatique de la lecture en cours, et annulation de tout démarrage de lecture en attente ; à la réouverture, la reprise se fait uniquement au clic sur play ;
   - fin de piste (`ended`) : piste suivante automatique si elle a été lancée depuis l'overlay (session initiée par l'utilisateur).
5. Anti-doublons à l'enregistrement (clé `videoId`) + toast de confirmation.
6. Mémorisation de l'état ouvert/fermé de l'overlay ; au premier chargement : fermé, jamais imposé.
7. Gestion d'erreur : vidéo indisponible (page de lecture sans player jouable, ou erreur de lecture) → toast explicite, passage à la piste suivante. Lecture bloquée par l'autoplay → toast « Clique sur play pour démarrer », sans enchaînement.

## Style visuel

Thème sombre type YouTube Music : fond noir `#0f0f0f`, accents rouge `#ff0033`, texte blanc, cartes/mosaïques pour la playlist. Épuré, contrasté, sans fioritures.

## Vérifications avant de terminer une itération

- L'extension se charge sans erreur ni warning dans `chrome://extensions`.
- Aucun `console.error` au chargement d'une page YouTube, à l'ouverture du popup, à l'ouverture de l'overlay.
- Parcours complet testé : enregistrer une vidéo → ouvrir l'overlay → jouer → pause → reprise → suivant pendant lecture (lecture immédiate de la suivante) → suivant pendant pause (aucun son) → fermeture de l'overlay (pause automatique) → réouverture → play → navigation vers une autre page YouTube → l'iframe de lecture et son état survivent.
- Le repo reste chargable tel quel : aucun fichier de build, aucun `package.json`, aucun `node_modules`.

## Conventions Git

- Une itération = une branche `feature/<nom>` + une pull request.
- Messages de commit impératifs et concis, en français (ex. « Ajoute le popup avec les deux boutons »).
- Ne jamais commit de fichiers générés ou de secrets.
