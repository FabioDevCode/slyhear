# AGENTS.md

Règles de travail pour l'agent de codage (Vibe Code). Ce fichier fait autorité sur les choix techniques du projet.

## Contexte

Extension Chrome Manifest V3, usage personnel d'abord (publication Chrome Web Store envisagée plus tard). Elle transforme YouTube en player audio : overlay plein écran par-dessus `.youtube.com/*`, playlist d'URLs de vidéos enregistrées (IndexedDB), lecture via une iframe masquée de la page de lecture YouTube, contrôlée par notre propre UI. L'utilisateur final ne veut pas toucher au code : chaque itération doit être testable en chargeant le dossier dans `chrome://extensions` en mode développeur.

## Choix techniques non négociables

- **JavaScript vanilla en modules ES. Pas de framework, pas de bundler, pas de npm, pas de node_modules, zéro dépendance.** Le dossier du repo doit être chargé tel quel dans `chrome://extensions` sans aucune étape de build.
- **Manifest V3** uniquement. Pas de code inline (CSP MV3) : tout le JS dans des fichiers externes.
- **Permissions minimales** : `storage`, `host_permissions` limités à `https://www.youtube.com/*` et `https://m.youtube.com/*`. Ne jamais demander plus.
- **UI en français.** Commentaires de code en français acceptés.
- **Lecture audio via une iframe masquée de la page de lecture YouTube (same-origin), pilotée par le player interne de la page** (`#movie_player`) via un pont en monde MAIN. PAS le player d'embed (`youtube.com/embed`) : depuis fin 2025, YouTube exige une identité de client (header Referer) que le player d'embed ne valide pas dans ce contexte (erreur 153 « embedder.identity.missing.referrer »), et de nombreuses vidéos interdisent la lecture intégrée (erreurs 101/150).

## Architecture imposée

- `manifest.json` : MV3, content script sur `*.youtube.com/*`, popup (`popup.html` + `popup.js`), service worker (`background.js`).
- **L'iframe de lecture vit dans le content script, attachée à `document.documentElement`** (racine du document), jamais dans un conteneur que YouTube remplace lors de sa navigation SPA.
- L'iframe masquée charge `https://www.youtube.com/watch?v=<videoId>` et reste **rendue mais hors champ** (1x1 px, position fixe, opacité 0, jamais `display:none`).
- **Pont MAIN world (`content/bridge-main.js`)** : entrée `content_scripts` du manifest avec `world: "MAIN"` et `all_frames: true`, actif uniquement dans notre iframe de lecture. Contrôle le player interne (`#movie_player` : `playVideo`, `pauseVideo`, `seekTo`, `getCurrentTime`, `getDuration`, `getPlayerState`, `setVolume`, `loadVideoById`, `cueVideoById`) et communique avec `player.js` par postMessage same-origin (préfixe `yta-`, vérification de l'origine).
- **Changement de piste sans navigation quand l'API interne est disponible** (`loadVideoById` = lecture immédiate, `cueVideoById` = chargé en pause) : conserver le document courant préserve l'activation utilisateur. Changement de `src` = repli uniquement.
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
{ videoId, url, title, channel, thumbnail, durationSec, addedAt, positionMs }
```

`chrome.storage.local` : préférences UI uniquement (overlay ouvert/fermé, volume).

## Fonctionnalités attendues (MVP)

1. Popup de l'icône avec exactement deux boutons : « Afficher / Masquer le player » (libellé reflétant l'état réel, sous-texte avec la piste en cours) et « Enregistrer cette vidéo » (titre détecté, feedback « Ajouté » ou « Déjà dans la liste », désactivé hors page vidéo).
2. Overlay plein écran : en-tête, zone player (titre, chaîne, miniature, contrôles), playlist (miniature, titre, chaîne, durée ; clic pour jouer ; suppression ; piste en cours surlignée).
3. Contrôles : play/pause, précédent/suivant, barre de progression cliquable, volume, temps écoulé/total. L'état affiché doit toujours correspondre à l'état réel du player.
4. **Règles d'interaction de lecture (à la lettre)** :
   - play/pause fiable à tout moment, y compris après plusieurs changements de piste ;
   - « suivant » / « précédent » pendant une lecture en cours : la piste suivante démarre automatiquement ;
   - « suivant » / « précédent » pendant une pause : la piste suivante est chargée mais reste en pause, aucun son ;
   - clic direct sur une piste de la playlist : lecture immédiate ;
   - fermeture de l'overlay (bouton fermer, Échap, bouton du popup) : pause automatique et annulation de tout démarrage en attente ; à la réouverture, reprise uniquement au clic sur play ;
   - fin de piste : piste suivante automatique (session initiée par l'utilisateur).
5. Anti-doublons à l'enregistrement (clé `videoId`) + toast de confirmation.
6. Mémorisation de l'état ouvert/fermé de l'overlay ; au premier chargement : fermé.
7. Gestion d'erreur : vidéo indisponible → toast explicite, piste suivante. Autoplay bloqué → toast « Clique sur play pour démarrer ».

## Style visuel (règles de design, à respecter à la lettre)

Thème sombre type YouTube Music : fond noir `#0f0f0f`, accents rouge `#ff0033`, texte blanc, épuré, contrasté.

- **Iconographie : uniquement des SVG inline** (Material Symbols, préférence pour la famille « rounded », catalogue https://icones.js.org/). **Jamais d'emoji, jamais de police d'icônes, jamais d'icône chargée à distance** : chaque icône est un `<svg>` inline avec `fill="currentColor"`, dimensionnée par CSS (`width`/`height` en px ou em). Les références approuvées : play-arrow-rounded, pause-rounded, skip-next-rounded, skip-previous-rounded, close-rounded (fermeture de l'overlay), delete-outline (suppression), volume-up-rounded (volume).
- **Boutons d'icônes parfaitement ronds en toute circonstance** : dimensions fixes avec `aspect-ratio: 1` (largeur = hauteur), `display: inline-flex`, centrage de l'icône ; jamais de forme ovale, y compris au survol et pendant le changement d'icône play ↔ pause.
- **Barres de progression et de volume style YouTube** : piste grise de fond ; portion parcourue en rouge `#ff0033` par-dessus, mise à jour en continu (progression = temps écoulé / durée ; volume = volume / 100) ; curseur rond rouge qui se déplace sur la portion. Aucune régression du clic (seek / setVolume).
- **Miniatures carrées** : conteneur `aspect-ratio: 1`, image centrée `object-fit: cover`, partout où une miniature s'affiche (playlist, zone player).
- **Cartes de la playlist : angles droits** (`border-radius: 0`), aucun arrondi sur les entrées de la liste.
- **Bouton de suppression** : confirmation en deux temps conservée ; le texte du bouton de confirmation reste lisible sur le fond rouge en survol (pas de texte rouge sur rouge) ; icône poubelle (delete-outline) pour l'état initial.

## Vérifications avant de terminer une itération

- L'extension se charge sans erreur ni warning dans `chrome://extensions`.
- Aucun `console.error` au chargement, à l'ouverture du popup, à l'ouverture de l'overlay.
- Parcours complet testé : enregistrer → ouvrir → jouer → pause → reprise → suivant en lecture (lecture immédiate) → suivant en pause (aucun son) → fermeture (pause auto) → réouverture → play → navigation YouTube : le player survit.
- Aucune régression visuelle : boutons ronds au survol et au changement d'icône, barres fluides pendant la lecture, aucune icône emoji restante (vérifier le HTML/JS générés).
- Le repo reste chargable tel quel : aucun fichier de build, aucun `package.json`, aucun `node_modules`.

## Conventions Git

- Une itération = une branche `feature/<nom>` + une pull request.
- Messages de commit impératifs et concis, en français.
- Ne jamais commit de fichiers générés ou de secrets.
