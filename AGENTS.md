# AGENTS.md

Règles de travail pour l'agent de codage (Vibe Code). Ce fichier fait autorité sur les choix techniques du projet.

## Contexte

Extension Chrome Manifest V3, usage personnel d'abord (publication Chrome Web Store envisagée plus tard). Elle transforme YouTube en player audio : overlay plein écran par-dessus `*.youtube.com/*`, playlist d'URLs de vidéos enregistrées (IndexedDB), lecture via le player YouTube masqué (IFrame Player API) contrôlé par notre propre UI. L'utilisateur final ne veut pas toucher au code : chaque itération doit être testable en chargeant le dossier dans `chrome://extensions` en mode développeur.

## Choix techniques non négociables

- **JavaScript vanilla en modules ES. Pas de framework, pas de bundler, pas de npm, pas de node_modules, zéro dépendance.** Le dossier du repo doit être chargé tel quel dans `chrome://extensions` sans aucune étape de build.
- **Manifest V3** uniquement. Pas de code inline (CSP MV3) : tout le JS dans des fichiers externes.
- **Permissions minimales** : `storage`, `tabs` si nécessaire pour la messagerie, `host_permissions` limités à `https://www.youtube.com/*` (et `https://m.youtube.com/*` si pertinent). Ne jamais demander plus.
- **UI en français.** Commentaires de code en français acceptés.

## Architecture imposée

- `manifest.json` : MV3, content script sur `*.youtube.com/*`, popup (`popup.html` + `popup.js`), service worker (`background.js`).
- **Le player YouTube masqué vit dans le content script, attaché à `document.documentElement`** (racine du document), jamais dans un conteneur que YouTube remplace lors de sa navigation SPA. Objectif : la musique continue quand on navigue d'une vidéo à l'autre.
- Le player masqué reste **rendu mais hors champ** (1x1 px, position fixe, opacité 0). **Jamais `display:none`** : l'audio doit continuer et rester contrôlable.
- Injection sur le chargement initial **et** sur l'événement `yt-navigate-finish` (navigation interne YouTube).
- **Le popup est stateless** : il interroge le content script à l'ouverture (état overlay, piste en cours, vidéo courante) et ne fait qu'envoyer des messages (`chrome.tabs.sendMessage`). **Aucun player, aucune lecture dans le popup** (tout est détruit à sa fermeture).
- Overlay plein écran : `position: fixed; inset: 0; z-index` maximal, **aucun scroll de page**. Les listes scrollent uniquement à l'intérieur de leurs propres zones (`overflow-y: auto` internes). Masquable via l'icône, un bouton fermer, et la touche Échap.

## Règles de conformité

- **Jamais d'extraction de flux audio** (type yt-dlp) : interdit par les CGU YouTube, motif de rejet du Web Store. Uniquement le player IFrame officiel.
- **Autoplay** : le premier `play()` doit toujours venir d'un clic utilisateur. Le chainage automatique piste suivante en fin de lecture est acceptable (session initiée par l'utilisateur).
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
3. Contrôles : play/pause, précédent/suivant, barre de progression cliquable, volume, temps écoulé/total.
4. Fin de piste (`onStateChange` → `ENDED`) : piste suivante automatique.
5. Anti-doublons à l'enregistrement (clé `videoId`) + toast de confirmation.
6. Mémorisation de l'état ouvert/fermé de l'overlay ; au premier chargement : fermé, jamais imposé.
7. Gestion d'erreur : vidéo indisponible (`onError`) → piste suivante + message.

## Style visuel

Thème sombre type YouTube Music : fond noir `#0f0f0f`, accents rouge `#ff0033`, texte blanc, cartes/mosaïques pour la playlist. Épuré, contrasté, sans fioritures.

## Vérifications avant de terminer une itération

- L'extension se charge sans erreur ni warning dans `chrome://extensions`.
- Aucun `console.error` au chargement d'une page YouTube, à l'ouverture du popup, à l'ouverture de l'overlay.
- Parcours complet testé : enregistrer une vidéo → ouvrir l'overlay → jouer → masquer l'overlay → la musique continue → navigation vers une autre vidéo YouTube → toujours en cours.
- Le repo reste chargable tel quel : aucun fichier de build, aucun `package.json`, aucun `node_modules`.

## Conventions Git

- Une itération = une branche `feature/<nom>` + une pull request.
- Messages de commit impératifs et concis, en français (ex. « Ajoute le popup avec les deux boutons »).
- Ne jamais commit de fichiers générés ou de secrets.
