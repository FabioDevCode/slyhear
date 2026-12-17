// Accès IndexedDB : base "yt-audio-player", store "tracks", clé "videoId".
// Les enregistrements suivent le modèle de données défini dans AGENTS.md :
// champ « list » ('active' ou 'bibliothèque', défaut 'active') ; une vidéo
// n'existe que dans UNE liste à la fois, le déplacement est un changement
// de champ via moveTrackToList.

const DB_NAME = 'yt-audio-player';
const DB_VERSION = 1;
const STORE = 'tracks';
export const LIST_ACTIVE = 'active';
export const LIST_LIBRARY = 'bibliothèque';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'videoId' });
      }
    };
    request.onsuccess = () => {
      // Migration : les pistes existantes sans champ « list » passent en
      // 'active' à l'ouverture de la base (une seule fois par piste).
      migrateLists(request.result)
        .then(() => resolve(request.result))
        .catch(reject);
    };
    request.onerror = () => reject(request.error);
  });
}

async function migrateLists(db) {
  const all = await withStore(db, 'readwrite', (store) => store.getAll());
  for (const track of all) {
    if (track.list !== LIST_ACTIVE && track.list !== LIST_LIBRARY) {
      track.list = LIST_ACTIVE;
      await withStore(db, 'readwrite', (store) => store.put(track));
    }
  }
}

function withStore(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const request = fn(store);
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getTrack(videoId) {
  const db = await openDb();
  try {
    return await withStore(db, 'readonly', (store) => store.get(videoId));
  } finally {
    db.close();
  }
}

export async function putTrack(track) {
  const db = await openDb();
  try {
    await withStore(db, 'readwrite', (store) => store.put(track));
  } finally {
    db.close();
  }
}

export async function getAllTracks() {
  const db = await openDb();
  try {
    return await withStore(db, 'readonly', (store) => store.getAll());
  } finally {
    db.close();
  }
}

// Requête par liste ('active' ou 'bibliothèque').
export async function getTracksByList(list) {
  const all = await getAllTracks();
  return all.filter((track) => (track.list || LIST_ACTIVE) === list);
}

// Déplacement de liste : changement du champ « list » d'une piste existante
// (une vidéo n'existe que dans une seule liste à la fois).
export async function moveTrackToList(videoId, list) {
  if (list !== LIST_ACTIVE && list !== LIST_LIBRARY) return false;
  const db = await openDb();
  try {
    const track = await withStore(db, 'readwrite', (store) => store.get(videoId));
    if (!track) return false;
    track.list = list;
    await withStore(db, 'readwrite', (store) => store.put(track));
    return true;
  } finally {
    db.close();
  }
}

export async function deleteTrack(videoId) {
  const db = await openDb();
  try {
    await withStore(db, 'readwrite', (store) => store.delete(videoId));
  } finally {
    db.close();
  }
}

// Enregistrement avec anti-doublons : renvoie "added" ou "duplicate".
// Une vidéo déjà présente en bibliothèque bascule dans la liste active
// (résultat "added" → feedback « Ajouté ») ; une vidéo déjà active reste
// un doublon.
export async function saveTrack(track) {
  const existing = await getTrack(track.videoId);
  if (existing) {
    if (existing.list === LIST_LIBRARY) {
      await moveTrackToList(track.videoId, LIST_ACTIVE);
      return { status: 'added', track: { ...existing, list: LIST_ACTIVE } };
    }
    return { status: 'duplicate', track: existing };
  }
  const saved = { ...track, list: LIST_ACTIVE };
  await putTrack(saved);
  return { status: 'added', track: saved };
}
