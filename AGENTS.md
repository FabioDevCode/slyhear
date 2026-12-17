# AGENTS.md

Règles de travail pour l'agent de codage (Vibe Code). Ce fichier fait autorité sur les choix techniques du projet.

## Contexte

Extension Chrome **Slyhear** (le nom du produit, utilisé dans manifest.json, le popup et le README ; ne jamais le renommer sans demande explicite), Manifest V3, usage personnel d'abord (publication Chrome Web Store envisagée plus tard). Elle transforme YouTube en player audio : overlay plein écran par-dessus `*.youtube.com/*`, playlist d'URLs de vidéos enregistrées (IndexedDB), lecture via une iframe masquée de la page de lecture YouTube, contrôlée par notre propre UI. L'utilisateur final ne veut pas toucher au code : chaque itération doit être testable en chargeant le dossier dans `chrome://extensions` en mode développeur.

## Choix techniques non négociables

- **JavaScript vanilla en modules ES. Pas de framework, pas de bundler, pas de npm, pas de node_modules, zéro dépendance.** Le dossier du repo doit être chargé tel quel dans `chrome://extensions` sans aucune étape de build.
- **Manifest V3** uniquement. Pas de code inline (CSP MV3) : tout le JS dans des fichiers externes.
- **Permissions minimales** : `storage`, `host_permissions` limités à `https://www.youtube.com/*` et `https://m.youtube.com/*`. Ne jamais demander plus.
- **UI en français.** Commentaires de code en français acceptés.
- **Lecture audio via une iframe masquée de la page de lecture YouTube (same-origin), pilotée par le player interne de la page** (`#movie_player`) via un pont en monde MAIN. PAS le player d'embed (`youtube.com/embed`) : erreur 153 « embedder.identity.missing.referrer » et erreurs 101/150.

## Architecture imposée

- `manifest.json` : MV3, content script sur `*.youtube.com/*`, popup (`popup.html` + `popup.js`), service worker (`background.js`).
- **L'iframe de lecture vit dans le content script, attachée à `document.documentElement`** (racine du document), jamais dans un conteneur que YouTube remplace lors de sa navigation SPA.
- L'iframe masquée charge `https://www.youtube.com/watch?v=<videoId>` et reste **rendue mais hors champ** (1x1 px, position fixe, opacité 0, jamais `display:none`).
- **Pont MAIN world (`content/bridge-main.js`)** : entrée `content_scripts` du manifest avec `world: "MAIN"` et `all_frames: true`, actif uniquement dans notre iframe de lecture. Contrôle le player interne (`#movie_player` : `playVideo`, `pauseVideo`, `seekTo`, `getCurrentTime`, `getDuration`, `getPlayerState`, `setVolume`, `loadVideoById`, `cueVideoById`) et communique avec `player.js` par postMessage same-origin (préfixe `yta-`, vérification de l'origine).
- **Qualité vidéo minimale systématique dans l'iframe masquée** : l'image n'est jamais affichée, le pont force donc la plus petite qualité disponible après chaque chargement de piste (`setPlaybackQuality` vers le niveau le plus bas de `getAvailableQualityLevels`, ex. « tiny »/144p). L'audio est un flux DASH **indépendant** de la vidéo : son débit (~128 kbps AAC) est inchangé par la qualité vidéo. Objectif : économie réelle de bande passante et de batterie, revendiquable dans la fiche store. Ne JAMAIS toucher à la qualité de la page YouTube visible de l'utilisateur.
- **Changement de piste sans navigation quand l'API interne est disponible** (`loadVideoById` = lecture immédiate, `cueVideoById` = chargé en pause). Changement de `src` = repli uniquement.
- **Repli si `#movie_player` est absent** : pilotage direct de l'élément `<video>` du `contentDocument`, avec garde « rester en pause » et rechargement de l'iframe au changement de vidéo.
- Injection sur le chargement initial **et** sur l'événement `yt-navigate-finish`.
- **Le popup est stateless** : il interroge le content script à l'ouverture et ne fait qu'envoyer des messages. **Aucun player, aucune lecture dans le popup.**
- Overlay plein écran : `position: fixed; inset: 0; z-index` maximal, **aucun scroll de page**. Masquable via l'icône, un bouton fermer, et la touche Échap.

## Règles de conformité

- **Jamais d'extraction de flux audio** (type yt-dlp) : interdit par les CGU YouTube, motif de rejet du Web Store. Uniquement la lecture via la page YouTube officielle chargée dans l'iframe masquée.
- **Autoplay** : le premier `play()` doit toujours venir d'un clic utilisateur. L'enchaînement piste suivante pendant une lecture initiée par l'utilisateur est acceptable.
- L'utilisateur doit toujours avoir des contrôles visibles pour arrêter le son.

## Modèle de données

IndexedDB `yt-audio-player`, store `tracks`, clé `videoId` :

```text
{ videoId, url, title, channel, thumbnail, durationSec, addedAt, positionMs, list }
```
Champ `list` : `'active'` (liste jouable) ou `'bibliothèque'` (archives). Défaut : `'active'`. Une vidéo (clé `videoId`) n'existe que dans UNE seule liste à la fois ; les pistes existantes sans champ sont migrées en `'active'` à l'ouverture de la base. Un déplacement de liste = changement de ce champ (via une fonction dédiée du genre `moveTrackToList`).

`chrome.storage.local` : préférences UI uniquement (overlay ouvert/fermé, volume, boucle morceau, aléatoire).

## Fonctionnalités attendues (MVP)

1. Popup de l'icône avec exactement deux boutons : « Afficher / Masquer le player » (libellé reflétant l'état réel, sous-texte avec la piste en cours) et « Enregistrer cette vidéo » (titre détecté, feedback « Ajouté » ou « Déjà dans la liste », désactivé hors page vidéo).
2. Overlay plein écran : en-tête, zone player (titre, chaîne, miniature, contrôles), playlist (miniature, titre, chaîne, durée ; clic pour jouer ; suppression ; piste en cours surlignée).
3. Contrôles : play/pause, précédent/suivant, barre de progression cliquable, volume, temps écoulé/total, et deux boutons de mode côte à côte sous le bouton play : « boucle morceau » (repeat one) et « aléatoire » (shuffle). Chacun a deux états : inactif (gris) / actif (rouge `#ff0033`, classe `active`), tooltips français reflétant l'état. L'état affiché doit toujours correspondre à l'état réel du player.
4. **Règles d'interaction de lecture (à la lettre)** :
   - play/pause fiable à tout moment, y compris après plusieurs changements de piste ;
   - « suivant » / « précédent » pendant une lecture en cours : la piste suivante démarre automatiquement ;
   - « suivant » / « précédent » pendant une pause : la piste suivante est chargée mais reste en pause, aucun son ;
   - clic direct sur une piste de la playlist : lecture immédiate ;
   - fermeture de l'overlay (bouton fermer, Échap, bouton du popup) : pause automatique et annulation de tout démarrage en attente ; à la réouverture, reprise uniquement au clic sur play ;
   - focus : à l'ouverture de l'overlay, focus programmatique sur le BOUTON PLAY (`focus({ preventScroll: true })`) pour que le premier clic ou la touche Espace agisse immédiatement ; à la fermeture, focus restitué à la page YouTube (le bouton Slyhear du header s'il existe, sinon `document.body`) ; **le focus donné au bouton play à l'ouverture doit être visuellement imperceptible** (aucun anneau/outline sur ce bouton) — cette neutralisation ne concerne QUE ce focus programmatique d'ouverture ; tous les autres états visuels sont conservés, notamment le surlignage rouge de la piste en cours dans la playlist (état « active », pas un style de focus) ;
   - à l'ouverture de l'overlay : si aucune piste n'est sélectionnée et que la liste n'est pas vide, la PREMIÈRE piste est chargée automatiquement en pause (cued, prête à jouer au premier clic sur play) ; si une piste est déjà sélectionnée, comportement inchangé ;
   - à l'ouverture de l'overlay, si la page YouTube courante est une page vidéo (`/watch`) dont la lecture est en cours, mettre LA vidéo de la page en pause (son élément `<video>`, via le content script) pour éviter la superposition d'audio avec le player de l'overlay ; jamais de reprise automatique à la fermeture ;
   - la playlist scrolle automatiquement (fluide, `scrollIntoView` « nearest ») pour garder la piste en cours visible à chaque changement de piste ;
   - « boucle morceau » et « aléatoire » : boutons ronds (`border-radius: 50 %`) togglables, persistés dans `chrome.storage.local` (inactifs par défaut) ; si les deux sont actifs, « boucle morceau » gagne ; un « suivant » manuel passe toujours à la piste suivante, même en boucle morceau ; en mode aléatoire, « précédent » tire aussi une piste au hasard ;
   - fin de piste (état ENDED) : si « boucle morceau » est actif, la piste en cours se rejoue ; sinon si « aléatoire » est actif, piste suivante tirée au hasard (jamais la piste en cours, sauf liste d'une piste) ; sinon enchaînement séquentiel, et en fin de playlist **retour automatique à la première piste en lecture (boucle de la liste par défaut, plus d'arrêt en fin de liste)** ;
5. Anti-doublons à l'enregistrement (clé `videoId`) + toast de confirmation.
6. Mémorisation de l'état ouvert/fermé de l'overlay ; au premier chargement : fermé.
7. Gestion d'erreur : vidéo indisponible → toast explicite, piste suivante ; si la piste en échec avait déjà commencé à jouer, la suivante démarre en lecture, sinon elle est chargée cued. Autoplay bloqué → toast « Clique sur play pour démarrer ».
8. **Bibliothèque (liste d'archives)** :
   - une seule liste jouable : `'active'`. La bibliothèque sert à conserver des sons sans les jouer ;
   - bouton dans le header de l'overlay (icône Lucide « bibliothèque », deux états inactif gris / actif rouge, classe `active`) qui bascule l'affichage : vue player (zone player + playlist à droite) ↔ vue bibliothèque ; à l'ouverture de l'overlay, TOUJOURS la vue player ;
   - vue bibliothèque : zone player masquée (`display: none`, la lecture en cours CONTINUE, le player masqué est indépendant de la zone UI), liste en grille FLUIDE : **au maximum 3 colonnes**, passage automatique à 2 puis 1 colonne selon la place disponible (`repeat(auto-fill, minmax(<min>px, 1fr))`), **aucune largeur maximale fixe** sur le conteneur `.yta-library`, les cartes occupent toute la largeur de leur colonne, **aucun scroll horizontal** (scroll vertical interne uniquement) ; règles techniques : **jamais `min-height: max-content` sur un conteneur scrollable** (cela l'empêche de déborder et désactive son propre scroll) — un conteneur scrollable doit être contraint par son parent (`flex: 1; min-height: 0`) ; **jamais de `min-height` intrinsèque (`max-content`) sur des éléments de grille** : Chrome dimensionne alors les pistes sur la hauteur du contenu sans le padding, ce qui fait déborder et chevaucher les éléments (lignes de grille dimensionnées explicitement via `grid-auto-rows: max-content`), scroll interne uniquement, état vide dédié en français ; les éléments ne sont PAS cliquables pour la lecture ;
   - élément de bibliothèque : même design VISUEL que la playlist (miniature carrée, titre, chaîne, durée, actions) + bouton poubelle (suppression DÉFINITIVE, confirmation deux clics) + bouton « + » (SVG fourni) à GAUCHE de la poubelle = bascule vers la liste active (l'élément quitte la vue) ; **les deux designs vivent dans des classes CSS séparées** : les cartes bibliothèque utilisent uniquement leur propre jeu de classes préfixées `yta-lib-` (jamais les classes `yta-track*` de la playlist), les règles CSS sont dupliquées pour donner un rendu identique aujourd'hui tout en laissant les deux designs évoluer indépendamment ;
   - élément de liste active : bouton « archiver » (SVG Lucide fourni) à gauche de la poubelle = retire de la liste active et place en bibliothèque ; si la piste archivée est EN COURS de lecture → arrêt net et piste suivante (même logique que la suppression de la piste en cours) ;
   - enregistrer une vidéo déjà en bibliothèque (popup ou bouton in-page) → bascule dans la liste active, feedback « Ajouté » ; l'état « coche » du bouton in-page reflète la présence dans la liste ACTIVE uniquement ; l'événement `yta-tracks-changed` rafraîchit playlist, bibliothèque et bouton in-page.

## Boutons injectés dans la page YouTube (points d'entrée in-page)

En plus du popup, deux boutons vivent directement dans l'interface YouTube (module dédié, câblé comme les autres dans content.js) :

1. **Bouton overlay dans le header** (`yta-header-toggle`) : bouton carré 32×32 px à droite du bouton profil (`avatar-btn`), bordure rouge `#ff0033`, icône = SVG personnalisé fourni (contour de note de musique, `stroke="currentColor"` en rouge, id de masque SVG unique préfixé `yta-`). Action : bascule de l'overlay par le chemin unique `setOverlayOpen` (donc fermeture = pause automatique). Le header survit aux navigations SPA : injection une fois avec garde idempotente, revérifiée sur `yt-navigate-finish`.
2. **Bouton « Enregistrer » sous la vidéo** (`yta-save-button`) : bouton pastille ronde 40×40 px (`border-radius: 50 %`) SANS libellé, fond translucide visible, inséré à GAUCHE du groupe like/dislike (`top-level-buttons-computed`). Icônes = SVG personnalisés fournis (grille 32×32, `fill="currentColor"`) : version simple si la vidéo n'est pas enregistrée, version avec coche si elle l'est, + tooltip/aria « Déjà dans la playlist ». Action : même chemin unique que le bouton du popup (anti-doublons, toast). État lu dans IndexedDB, rafraîchi après enregistrement ET après suppression dans l'overlay. Ré-injection sur `yt-navigate-finish` et sur re-rendu de la rangée (observation de la zone).

Règles : style des boutons aligné sur YouTube (pas de marque rouge), CSS scopé préfixe `yta-` avec resets explicites pour ne pas hériter des styles de page ni en perturber d'autres ; ancres introuvables (non connecté, redesign, A/B test) → bouton absent, AUCUNE erreur ; injection toujours idempotente ; les IDs d'ancrage sont des internes de YouTube et peuvent changer, l'extension doit fonctionner sans ces boutons.

## Style visuel (règles de design, à respecter à la lettre)

Thème sombre type YouTube Music : fond noir `#0f0f0f`, accents rouge `#ff0033`, texte blanc, épuré, contrasté.

- **Popup** : grande pastille ronde (~300 px), titre « Slyhear » en Medula One. Le bouton d'affichage du player est une pastille ronde contenant le logo Slyhear en SVG inline (grille 128) : l'état ouvert/fermé se reflète par la classe `active` (styles CSS dédiés) appliquée/retirée par le JS, plus l'aria-label/title et le sous-texte, **JAMAIS via `textContent` sur ce bouton** (cela écraserait le SVG). Le bouton « Enregistrer cette vidéo » garde son libellé texte. Le popup reste stateless avec exactement deux actions : afficher/masquer le player et enregistrer la vidéo. **Le bouton « Enregistrer cette vidéo » (et sa section complète : bouton, sous-texte, feedback) est masqué tant que l'overlay est ouvert** : la visibilité suit l'état réel de l'overlay (déjà masqué à l'ouverture du popup si l'overlay est ouvert, masqué au clic qui ouvre l'overlay, réaffiché si l'overlay est refermé depuis le popup). Techniquement : une règle CSS `display` sur un élément neutralise l'attribut `hidden` (cas `.action { display: flex }`) ; `popup.css` embarque donc un garde-fou `[hidden] { display: none !important; }`, à conserver.
- **Logo du header de l'overlay** (`yta-overlay-logo`) : une balise `<img>` de 32×32 px pointant sur `icons/icon128.png`, servie via `chrome.runtime.getURL()` ; le dossier `icons/*.png` est exposé dans `web_accessible_resources` (matches `*.youtube.com/*`) à cet effet.
- **Typographie** : la police « Medula One » (Google Fonts, licence SIL OFL) est **AUTO-HÉBERGÉE** dans l'extension : fichier `assets/fonts/medula-one-regular.woff2` (subset latin) + licence `assets/fonts/OFL.txt`. Déclarée par `@font-face` avec `font-display: swap` — dans `content.css` pour l'overlay (URL absolue `chrome-extension://__MSG_@@extension_id__/assets/fonts/medula-one-regular.woff2` : **une URL relative ne fonctionne pas** dans le CSS d'un content script, elle se résout depuis la page YouTube et non depuis l'extension ; ressource exposée dans `web_accessible_resources`) et dans `popup.css` pour le popup (chemin relatif). **Aucune requête vers fonts.googleapis.com** : jamais de `<link>` Google Fonts dans `popup.html`, jamais d'injection de `<link>` distant depuis le JS (l'ancienne injection idempotente a été retirée). Pile de repli Roboto/Arial/sans-serif. Usage : titre du header de l'overlay et titre du popup uniquement ; aucun autre élément en Medula One sans demande explicite. Zéro chargement distant de police.
- **Iconographie : uniquement des SVG inline** (Material Symbols, famille « rounded », catalogue https://icones.js.org/). **Jamais d'emoji, jamais de police d'icônes, jamais d'icône chargée à distance** : `<svg>` inline avec `fill="currentColor"`, dimensionnés par CSS. Références approuvées : play-arrow-rounded, pause-rounded, skip-next-rounded, skip-previous-rounded, close-rounded (fermeture), delete-outline (suppression), volume-up-rounded (volume). Exception validée (demande utilisateur) : l'icône « aléatoire » est un SVG Font Awesome Solid (licence CC BY 4.0, `viewBox` 640, attribution conservée en commentaire) ; icônes Lucide validées (stroke, licence ISC, attribution conservée) : « archiver » (flèche vers la ligne) et « bibliothèque » (série de livres, bouton du header).
- **Boutons d'icônes parfaitement ronds en toute circonstance** : dimensions fixes, `aspect-ratio: 1`, `display: inline-flex`, centrage de l'icône ; jamais ovale, y compris au survol et au changement play ↔ pause.
- **Barres de progression et de volume style YouTube** : piste grise de fond ; portion rouge `#ff0033` par-dessus qui suit la valeur ; curseur rond rouge ; aucune régression du clic (seek / setVolume).
- **Bouton « Fermer » de l'overlay** (`yta-overlay-close`) : dimensions fixes 32×32 px ; texte ET bordure en gris `#808080` par défaut ; au survol, texte et bordure passent au rouge `#ff0033`.
- **Icône volume** : gris `#808080` (via `color` sur le contrôle, `fill="currentColor"`).
- **Layout responsive de l'overlay** : sur grand écran (point de rupture à choisir autour de 900-1000 px, justifié dans la PR), deux colonnes — zone player à gauche, playlist à droite ; sous le point de rupture, empilement vertical (player en haut, playlist en dessous). **Aucun scroll de page dans les deux cas** : seule la liste de la playlist scrolle (`overflow-y: auto` interne).
- **Miniatures carrées, source 16:9** : conteneur `aspect-ratio: 1`, image `object-fit: cover`, image toujours `https://i.ytimg.com/vi/<videoId>/mqdefault.jpg` (16:9 natif, sans bandes noires) — jamais `hqdefault.jpg` (4:3 avec bandes noires haut/bas). L'URL est dérivée du `videoId` au rendu, même pour les pistes déjà enregistrées.
- **Cartes et conteneurs arrondis** : la playlist et les blocs de l'overlay utilisent des rayons doux (~8-18 px selon l'élément) ; les boutons d'icônes restent parfaitement ronds (50 %). Ne JAMAIS remettre d'angles droits sur les cartes.
- **Scrollbar de la playlist masquée** (`scrollbar-width: none` + `::-webkit-scrollbar` masqué) : le défilement reste pleinement fonctionnel, seule la barre est invisible.
- **Bouton de suppression** : confirmation en deux temps conservée ; texte du bouton de confirmation toujours lisible sur le rouge en survol ; icône poubelle (delete-outline) à l'état initial, close-rounded pendant la confirmation.

## Vérifications avant de terminer une itération

- L'extension se charge sans erreur ni warning dans `chrome://extensions`.
- Aucun `console.error` au chargement, à l'ouverture du popup, à l'ouverture de l'overlay.
- Parcours complet testé : enregistrer → ouvrir → jouer → pause → reprise → suivant en lecture → suivant en pause → fermeture (pause auto) → réouverture → play → navigation YouTube : le player survit.
- Design vérifié : boutons ronds au survol et au changement d'icône, barres fluides, aucune icône emoji, miniatures sans bandes noires, layout deux colonnes en grand écran et empilé en fenêtre réduite, aucun scroll de page dans les deux cas.
- Le repo reste chargable tel quel : aucun fichier de build, aucun `package.json`, aucun `node_modules`.

## Conventions Git

- Une itération = une branche `feature/<nom>` + une pull request.
- Messages de commit impératifs et concis, en français.
- Ne jamais commit de fichiers générés ou de secrets.
