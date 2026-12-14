// Accès IndexedDB : base "yt-audio-player", store "tracks", clé "videoId".
// Les enregistrements suivent le modèle de données défini dans AGENTS.md.

const DB_NAME = 'yt-audio-player';
const DB_VERSION = 1;
const STORE = 'tracks';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'videoId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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

export async function deleteTrack(videoId) {
  const db = await openDb();
  try {
    await withStore(db, 'readwrite', (store) => store.delete(videoId));
  } finally {
    db.close();
  }
}

// Enregistrement avec anti-doublons : renvoie "added" ou "duplicate".
export async function saveTrack(track) {
  const existing = await getTrack(track.videoId);
  if (existing) {
    return { status: 'duplicate', track: existing };
  }
  await putTrack(track);
  return { status: 'added', track };
}
