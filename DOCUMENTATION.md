# Slyhear (extension Chrome)

Extension Chrome qui transforme YouTube en lecteur audio personnel : un overlay plein écran s'affiche par-dessus les pages YouTube avec un player audio et sa propre playlist de vidéos enregistrées.

## Principe

- Un content script injecte une app plein écran (position fixed, inset 0) par-dessus `*.youtube.com/*`, sans scroll de page.
- Trois points d'entrée pour les mêmes deux actions :
  - le **popup** de l'icône de l'extension (stateless, exactement deux boutons) ;
  - le **bouton Slyhear dans le header YouTube** (à droite du profil, bascule de l'overlay) ;
  - le **bouton Enregistrer sous la vidéo** (à gauche du like, ajoute la vidéo courante à la playlist, état contour/coche selon l'enregistrement).
- La lecture utilise une **iframe masquée de la page de lecture YouTube** (same-origin), pilotée par le **player interne de la page** (`#movie_player`) à travers un pont en monde MAIN ; repli sur l'élément `<video>` si l'API interne est absente.
- Les pistes sont stockées dans **IndexedDB** (clé `videoId`, anti-doublons natif).
- L'overlay mémorise son dernier état (ouvert/fermé) via `chrome.storage.local` ; le volume est aussi mémorisé.

## Stack

| Sujet      | Choix                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| Plateforme | Chrome Extension Manifest V3                                                                                           |
| Langage    | JavaScript vanilla (ES modules), zéro build, zéro dépendance                                                           |
| UI         | HTML/CSS, thème sombre type YouTube Music (noir `#0f0f0f`, rouge `#ff0033`), UI en français                            |
| Icônes     | SVG inline (Material Symbols + SVG personnalisés), jamais d'emoji ni de police d'icônes                                |
| Typo       | Roboto partout, « Medula One » auto-hébergée (`assets/fonts/`, licence SIL OFL) pour le titre de l'overlay et du popup |
| Stockage   | IndexedDB (`yt-audio-player`, store `tracks`) + `chrome.storage.local` pour les préférences                            |
| Lecture    | Iframe masquée de la page de lecture YouTube (`/watch`), pont MAIN world vers `#movie_player`, repli `<video>`         |

## Fonctionnalités livrées

- Popup en grande pastille ronde : titre Slyhear, bouton d'affichage du player (logo SVG), bouton « Enregistrer cette vidéo », libellés et sous-textes reflétant l'état réel.
- Boutons injectés dans YouTube : Slyhear dans le header (bascule de l'overlay), Enregistrer sous la vidéo (états contour / coche selon l'enregistrement, rafraîchis en temps réel).
- Overlay plein écran : en-tête (logo, titre, fermer), zone player (titre, chaîne, miniature, contrôles), playlist scrollable (miniature, titre, chaîne, durée). Responsive : deux colonnes sur grand écran, empilé en fenêtre réduite.
- Contrôles : play/pause, piste précédente/suivante, barre de progression style YouTube, volume, temps écoulé/total.
- Règles d'interaction : « suivant »/« précédent » pendant une lecture → enchaînement immédiat ; pendant une pause → piste suivante chargée sans son ; fin de piste → la suivante démarre automatiquement ; fermeture de l'overlay (bouton, Échap, popup) → pause automatique, reprise au clic sur play ; navigation YouTube pendant la lecture → la musique continue.
- Suppression avec confirmation en deux clics ; anti-doublons à l'enregistrement + toast de confirmation (aucun `alert()` natif).
- Raccourcis clavier dans l'overlay : `Échap` ferme, `Espace` play/pause, `↑`/`↓` piste précédente/suivante.
- Icônes de l'extension (16/32/48/128 px, `icons/`), logo et icônes personnalisées en SVG inline.

## Limites connues

- Les publicités de la page masquée sont jouées comme lors d'une écoute normale.
- Une seule lecture à la fois ; la lecture simultanée dans deux onglets YouTube n'est pas gérée.
- Pas de reprise de lecture : une piste sélectionnée repart du début (`positionMs` est stocké mais pas encore exploité).
- Pas de mode aléatoire, répétition, réordonnancement, import/export.
- La durée affichée dépend du meta `itemprop="duration"` de la page au moment de l'enregistrement ; elle peut manquer (`00:00`).
- Les miniatures utilisent `i.ytimg.com` (quota d'images public de YouTube), source `mqdefault.jpg` 16:9.
- Les boutons in-page s'appuient sur des ancres internes de YouTube (`avatar-btn`, `top-level-buttons-computed`) : si YouTube change son interface, ils disparaissent silencieusement en attendant un correctif de sélecteur.
- Un seul niveau de playlist (ordre d'ajout), pas de gestion de plusieurs playlists.

## Installation (mode développeur)

1. Télécharger / cloner ce repo.
2. Ouvrir `chrome://extensions`, activer le **Mode développeur**.
3. **Charger l'extension non empaquetée** en sélectionnant le dossier du repo.
4. Ouvrir une page `youtube.com` : enregistrer une vidéo via le bouton sous la vidéo ou le popup, puis afficher le player (bouton Slyhear du header, popup ou Échap).

## Statut

MVP complet, testé en conditions réelles : squelette, player masqué + playlist, finitions, correctif de lecture (erreur 153 du player d'embed → iframe de la page réelle), règles d'interaction (pause, enchaînement, fermeture = pause), design responsive avec icônes SVG personnalisées, boutons in-page. La suite envisagée : reprise de lecture, aléatoire/répétition, drag & drop, import/export JSON, badge sur l'icône, mini-player hors YouTube. Le brief fonctionnel détaillé est dans `AGENTS.md`.
