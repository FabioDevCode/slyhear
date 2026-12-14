# Slyhear (extension Chrome)

Extension Chrome qui transforme YouTube en lecteur audio personnel : un overlay plein écran s'affiche par-dessus les pages YouTube avec un player audio et sa propre playlist de vidéos enregistrées.

## Principe

- Un content script injecte une app plein écran (position fixed, inset 0) par-dessus `*.youtube.com/*`, sans scroll de page.
- Le clic sur l'icône de l'extension ouvre un popup avec exactement deux fonctions :
  - **Afficher / Masquer le player** (bascule de l'overlay, n'interrompt jamais la lecture)
  - **Enregistrer cette vidéo** (ajoute la vidéo courante à la playlist, anti-doublons)
- La lecture utilise une **iframe masquée de la page de lecture YouTube** (same-origin), pilotée par son élément `<video>` : la vidéo se charge en arrière-plan, on n'affiche que nos contrôles.
- Les pistes sont stockées dans **IndexedDB** (clé `videoId`, anti-doublons natif).
- L'overlay mémorise son dernier état (ouvert/fermé) via `chrome.storage.local` ; le volume est aussi mémorisé.

## Stack

| Sujet      | Choix                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------- |
| Plateforme | Chrome Extension Manifest V3                                                                |
| Langage    | JavaScript vanilla (ES modules), zéro build, zéro dépendance                                |
| UI         | HTML/CSS, thème sombre type YouTube Music (noir `#0f0f0f`, rouge `#ff0033`), UI en français |
| Stockage   | IndexedDB (`yt-audio-player`, store `tracks`) + `chrome.storage.local` pour les préférences |
| Lecture    | Iframe masquée de la page de lecture YouTube (`/watch`), pilotage du `<video>` same-origin  |

## Fonctionnalités livrées (v0.2.0)

- Popup à deux boutons, stateless, avec libellés reflétant l'état réel et sous-textes explicatifs hors YouTube.
- Overlay plein écran : en-tête, zone player (titre, chaîne, miniature, contrôles), playlist scrollable avec miniature, titre, chaîne, durée.
- Contrôles : play/pause, piste précédente/suivante, barre de progression, volume, temps écoulé/total.
- Fin de piste → passage automatique à la piste suivante ; erreur de lecture → message + piste suivante.
- Anti-doublons à l'enregistrement + toast de confirmation (aucun `alert()` natif).
- Suppression avec confirmation en deux clics.
- Lecture persistante : masquer l'overlay ou naviguer sur YouTube n'interrompt pas la musique (player attaché à `document.documentElement`).
- Raccourcis clavier dans l'overlay : `Échap` ferme, `Espace` play/pause, `↑`/`↓` piste précédente/suivante (sans interférer avec les champs de saisie).
- Icônes de l'extension (16/32/48/128 px, `icons/`).

## Limites connues

- Les publicités de la page masquée sont jouées comme lors d'une écoute normale.
- Une seule lecture à la fois.
- La lecture simultanée dans deux onglets YouTube n'est pas gérée : chaque onglet a son propre player, ils peuvent jouer en même temps.
- Pas de reprise de lecture : à la sélection d'une piste, la lecture repart du début (`positionMs` est stocké mais pas encore exploité).
- Pas de mode aléatoire, répétition, réordonnancement, import/export.
- La durée affichée dans la playlist dépend du meta `itemprop="duration"` de la page au moment de l'enregistrement ; elle peut manquer (affiche alors `00:00`).
- Les miniatures utilisent `i.ytimg.com` (quota d'images public de YouTube).
- Un seul niveau de playlist (ordre d'ajout), pas de gestion de plusieurs playlists.

## Installation (mode développeur)

1. Télécharger / cloner ce repo.
2. Ouvrir `chrome://extensions`, activer le **Mode développeur**.
3. **Charger l'extension non empaquetée** en sélectionnant le dossier du repo.
4. Ouvrir une page `youtube.com`, utiliser le popup pour enregistrer une vidéo, puis afficher le player.

## Statut

Itérations 1 à 3 livrées (squelette, player masqué + playlist, finitions avant premier test réel). La suite envisagée : reprise de lecture, aléatoire/répétition, drag & drop, import/export JSON, badge sur l'icône, mini-player hors YouTube. Le brief fonctionnel détaillé est dans `AGENTS.md`.
