import { AppSettings, CallRecording, DEFAULT_SETTINGS, DEFAULT_TAGS, TagDefinition } from '../types';

const DB_NAME = 'linevault_db';
const DB_VERSION = 1;

const STORE_RECORDINGS = 'recordings';
const STORE_AUDIO_BLOBS = 'audioBlobs';
const STORE_TAGS = 'tags';
const STORE_SETTINGS = 'settings';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_RECORDINGS)) {
        const recStore = db.createObjectStore(STORE_RECORDINGS, { keyPath: 'id' });
        recStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO_BLOBS)) {
        db.createObjectStore(STORE_AUDIO_BLOBS);
      }
      if (!db.objectStoreNames.contains(STORE_TAGS)) {
        db.createObjectStore(STORE_TAGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllRecordings(): Promise<CallRecording[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_RECORDINGS, 'readonly');
  const store = tx.objectStore(STORE_RECORDINGS);
  const all = await requestToPromise<CallRecording[]>(store.getAll());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveRecording(recording: CallRecording, audioBlob?: Blob): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      audioBlob ? [STORE_RECORDINGS, STORE_AUDIO_BLOBS] : [STORE_RECORDINGS],
      'readwrite'
    );
    tx.objectStore(STORE_RECORDINGS).put(recording);
    if (audioBlob) {
      tx.objectStore(STORE_AUDIO_BLOBS).put(audioBlob, recording.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAudioBlob(recordingId: string): Promise<Blob | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_AUDIO_BLOBS, 'readonly');
  const res = await requestToPromise<Blob | undefined>(tx.objectStore(STORE_AUDIO_BLOBS).get(recordingId));
  return res ?? null;
}

export async function deleteRecording(recordingId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDINGS, STORE_AUDIO_BLOBS], 'readwrite');
    tx.objectStore(STORE_RECORDINGS).delete(recordingId);
    tx.objectStore(STORE_AUDIO_BLOBS).delete(recordingId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteRecordingsBulk(recordingIds: string[]): Promise<void> {
  if (recordingIds.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDINGS, STORE_AUDIO_BLOBS], 'readwrite');
    const recStore = tx.objectStore(STORE_RECORDINGS);
    const blobStore = tx.objectStore(STORE_AUDIO_BLOBS);
    for (const id of recordingIds) {
      recStore.delete(id);
      blobStore.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllTags(): Promise<TagDefinition[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_TAGS, 'readonly');
  const existing = await requestToPromise<TagDefinition[]>(tx.objectStore(STORE_TAGS).getAll());
  if (existing.length === 0) {
    // Initialize starter tag taxonomy once
    const writeTx = db.transaction(STORE_TAGS, 'readwrite');
    const store = writeTx.objectStore(STORE_TAGS);
    for (const tag of DEFAULT_TAGS) {
      store.put(tag);
    }
    await new Promise<void>((res, rej) => {
      writeTx.oncomplete = () => res();
      writeTx.onerror = () => rej(writeTx.error);
    });
    return [...DEFAULT_TAGS];
  }
  return existing;
}

export async function saveTag(tag: TagDefinition): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_TAGS, 'readwrite');
  tx.objectStore(STORE_TAGS).put(tag);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteTag(tagId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_TAGS, 'readwrite');
  tx.objectStore(STORE_TAGS).delete(tagId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getSettings(): Promise<AppSettings> {
  const db = await openDB();
  const tx = db.transaction(STORE_SETTINGS, 'readonly');
  const saved = await requestToPromise<Partial<AppSettings> | undefined>(
    tx.objectStore(STORE_SETTINGS).get('app_settings')
  );
  return { ...DEFAULT_SETTINGS, ...(saved ?? {}) };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put(settings, 'app_settings');
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
