# YouTube Audio Player (extension Chrome)

Extension Chrome qui transforme YouTube en lecteur audio personnel : un overlay plein écran s'ouvre par-dessus les pages YouTube et affiche un player audio avec sa propre playlist d'URLs de vidéos enregistrées.

## Principe

- Un content script injecte une app plein écran (position fixed, inset 0) par-dessus `*.youtube.com/*`, sans scroll de page.
- Le clic sur l'icône de l'extension ouvre un popup avec exactement deux fonctions :
  - **Afficher / Masquer le player** (bascule de l'overlay)
  - **Enregistrer cette vidéo** (ajoute l'URL de la vidéo courante à la playlist)
- La lecture utilise le **player officiel YouTube (IFrame Player API)**, masqué derrière notre UI : la vidéo se charge, on n'affiche que nos contrôles.
- Les pistes sont stockées dans **IndexedDB** (clé `videoId`, anti-doublons natif).
- L'overlay mémorise son dernier état (ouvert/fermé) via `chrome.storage.local`.

## Stack

| Sujet | Choix |
| --- | --- |
| Plateforme | Chrome Extension Manifest V3 |
| Langage | JavaScript vanilla (ES modules), zéro build, zéro dépendance |
| UI | HTML/CSS, thème sombre type YouTube Music (noir `#0f0f0f`, rouge `#ff0033`) |
| Stockage | IndexedDB (`yt-audio-player`, store `tracks`) + `chrome.storage.local` pour les préférences |
| Lecture | YouTube IFrame Player API (player masqué) |

## Périmètre

- **MVP** : overlay plein écran, popup 2 boutons, playlist, player complet (play/pause, précédent/suivant, progression, volume), passage automatique à la piste suivante, anti-doublons, lecture persistante pendant la navigation interne de YouTube.
- **V2** : reprise de lecture, aléatoire/répétition, réordonnancement drag & drop, import/export JSON, badge sur l'icône, mini-player hors YouTube (`chrome.offscreen`).

## Installation (mode développeur)

1. Télécharger / cloner ce repo.
2. Ouvrir `chrome://extensions`, activer le **Mode développeur**.
3. **Charger l'extension non empaquetée** en sélectionnant le dossier du repo.

## Statut

En cours de cadrage. Le brief fonctionnel détaillé est dans `AGENTS.md` et la spécification complète (architecture, modèle de données, garde-fous) accompagne les prompts de développement.
