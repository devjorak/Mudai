import type {OfflineChapterMeta} from '../types/reader';

const DB_NAME = 'modular_reader_offline_v1';
const DB_VERSION = 1;
const STORE_CHAPTERS = 'offline_chapters';
const STORE_LOCAL_PACKS = 'local_packs';

interface StoredChapterRecord extends OfflineChapterMeta {
  blobs: Blob[];
}

export interface LocalPackRecord {
  id: string;
  seriesId: string;
  title: string;
  author: string;
  format: 'manhwa' | 'manga';
  genres: string[];
  chapterNumber: string;
  chapterTitle: string;
  blobs: Blob[];
  byteSize: number;
  createdAt: number;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_CHAPTERS)) {
        const store = database.createObjectStore(STORE_CHAPTERS, {keyPath: 'chapterId'});
        store.createIndex('seriesId', 'seriesId', {unique: false});
      }
      if (!database.objectStoreNames.contains(STORE_LOCAL_PACKS)) {
        database.createObjectStore(STORE_LOCAL_PACKS, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open offline database.'));
  });
}

async function fetchImageAsBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch page image (${res.status})`);
  }
  return res.blob();
}

async function fetchCoverAsDataUrl(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (blob.size > 1024 * 1024) return undefined;
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export async function downloadChapterOffline(params: {
  chapterId: string;
  seriesId: string;
  sourceId: string;
  seriesTitle: string;
  seriesEnglishTitle?: string;
  seriesOriginalTitle?: string;
  coverUrl?: string;
  author?: string;
  format?: 'manhwa' | 'manga';
  chapterNumber: string;
  chapterTitle: string;
  pageUrls: string[];
  onProgress?: (current: number, total: number) => void;
}): Promise<OfflineChapterMeta> {
  const blobs: Blob[] = [];
  let totalBytes = 0;
  const total = params.pageUrls.length;

  const coverPromise = fetchCoverAsDataUrl(params.coverUrl);

  for (let i = 0; i < total; i++) {
    const blob = await fetchImageAsBlob(params.pageUrls[i]);
    blobs.push(blob);
    totalBytes += blob.size;
    params.onProgress?.(i + 1, total);
  }

  const coverDataUrl = await coverPromise;

  const record: StoredChapterRecord = {
    chapterId: params.chapterId,
    seriesId: params.seriesId,
    sourceId: params.sourceId,
    seriesTitle: params.seriesTitle,
    seriesEnglishTitle: params.seriesEnglishTitle,
    seriesOriginalTitle: params.seriesOriginalTitle,
    coverUrl: params.coverUrl,
    coverDataUrl,
    author: params.author,
    format: params.format,
    chapterNumber: params.chapterNumber,
    chapterTitle: params.chapterTitle,
    pageCount: blobs.length,
    byteSize: totalBytes,
    downloadedAt: Date.now(),
    blobs,
  };

  const database = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();

  const {blobs: _ignored, ...meta} = record;
  return meta;
}

export async function getOfflineChapterPages(chapterId: string): Promise<string[] | null> {
  const database = await openOfflineDb();
  const record = await new Promise<StoredChapterRecord | undefined>((resolve, reject) => {
    const tx = database.transaction(STORE_CHAPTERS, 'readonly');
    const req = tx.objectStore(STORE_CHAPTERS).get(chapterId);
    req.onsuccess = () => resolve(req.result as StoredChapterRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  database.close();
  if (!record || !record.blobs?.length) return null;
  return record.blobs.map((blob) => URL.createObjectURL(blob));
}

export async function listOfflineChapters(): Promise<OfflineChapterMeta[]> {
  try {
    const database = await openOfflineDb();
    const records = await new Promise<StoredChapterRecord[]>((resolve, reject) => {
      const tx = database.transaction(STORE_CHAPTERS, 'readonly');
      const req = tx.objectStore(STORE_CHAPTERS).getAll();
      req.onsuccess = () => resolve((req.result as StoredChapterRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    database.close();
    return records.map(({blobs: _blobs, ...meta}) => meta);
  } catch {
    return [];
  }
}

export async function deleteOfflineChapter(chapterId: string): Promise<void> {
  const database = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).delete(chapterId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();
}

export async function clearAllOfflineData(): Promise<void> {
  const database = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_CHAPTERS, 'readwrite');
    tx.objectStore(STORE_CHAPTERS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();
}

export async function saveLocalPack(pack: LocalPackRecord): Promise<void> {
  const database = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_LOCAL_PACKS, 'readwrite');
    tx.objectStore(STORE_LOCAL_PACKS).put(pack);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();
}

export async function listLocalPacks(): Promise<LocalPackRecord[]> {
  try {
    const database = await openOfflineDb();
    const records = await new Promise<LocalPackRecord[]>((resolve, reject) => {
      const tx = database.transaction(STORE_LOCAL_PACKS, 'readonly');
      const req = tx.objectStore(STORE_LOCAL_PACKS).getAll();
      req.onsuccess = () => resolve((req.result as LocalPackRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    database.close();
    return records;
  } catch {
    return [];
  }
}

export async function deleteLocalPack(id: string): Promise<void> {
  const database = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_LOCAL_PACKS, 'readwrite');
    tx.objectStore(STORE_LOCAL_PACKS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  database.close();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
