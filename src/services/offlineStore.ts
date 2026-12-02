import {strFromU8, unzipSync} from 'fflate';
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

async function fetchImageAsBlob(url: string, retries = 1): Promise<Blob> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch page image (${res.status})`);
      }
      return await res.blob();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to fetch page image.');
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
  const total = params.pageUrls.length;
  const orderedBlobs: Array<Blob | null> = new Array(total).fill(null);
  let totalBytes = 0;
  let completed = 0;
  let nextIndex = 0;
  const CONCURRENCY = Math.min(3, Math.max(1, total));

  const coverPromise = fetchCoverAsDataUrl(params.coverUrl);

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= total) break;
      const blob = await fetchImageAsBlob(params.pageUrls[idx], 1);
      orderedBlobs[idx] = blob;
      totalBytes += blob.size;
      completed += 1;
      params.onProgress?.(completed, total);
    }
  };

  await Promise.all(Array.from({length: CONCURRENCY}, () => worker()));

  const blobs = orderedBlobs.filter((b): b is Blob => b !== null);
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

function guessImageMime(filename: string): string | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  return null;
}

function readXmlTag(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : '';
}

/**
 * In-memory CBZ / ZIP archive reader (Mihon zero-temp-file style).
 * Auto-parses ComicInfo.xml when present and sorts pages with natural numeric order.
 */
export async function importComicArchiveFile(file: File): Promise<LocalPackRecord> {
  const buffer = await file.arrayBuffer();
  const entries = unzipSync(new Uint8Array(buffer));

  const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});
  const imagePaths: string[] = [];
  let comicInfoXml = '';

  for (const path of Object.keys(entries)) {
    const normalized = path.replace(/\\/g, '/');
    const base = normalized.split('/').pop() || '';
    if (!base || normalized.startsWith('__MACOSX/') || base.startsWith('.')) continue;

    if (base.toLowerCase() === 'comicinfo.xml') {
      try {
        comicInfoXml = strFromU8(entries[path]);
      } catch {
        // Ignore malformed XML
      }
      continue;
    }

    if (guessImageMime(base)) {
      imagePaths.push(path);
    }
  }

  imagePaths.sort((a, b) => collator.compare(a, b));
  if (imagePaths.length === 0) {
    throw new Error('No readable comic page images (.jpg, .png, .webp) found inside archive.');
  }

  const blobs: Blob[] = [];
  let byteSize = 0;
  for (const path of imagePaths) {
    const bytes = entries[path];
    const mime = guessImageMime(path) || 'image/jpeg';
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], {type: mime});
    blobs.push(blob);
    byteSize += blob.size;
  }

  // Extract metadata from ComicInfo.xml or clean filename
  const cleanBaseName = file.name.replace(/\.(cbz|zip)$/i, '').replace(/[_]+/g, ' ').trim();
  const chMatch = cleanBaseName.match(/(?:ch(?:apter)?|ep(?:isode)?|#)\s*(\d+(?:\.\d+)?)/i);

  const xmlSeries = comicInfoXml ? readXmlTag(comicInfoXml, 'Series') : '';
  const xmlTitle = comicInfoXml ? readXmlTag(comicInfoXml, 'Title') : '';
  const xmlNumber = comicInfoXml ? readXmlTag(comicInfoXml, 'Number') : '';
  const xmlWriter = comicInfoXml ? readXmlTag(comicInfoXml, 'Writer') : '';
  const xmlGenre = comicInfoXml ? readXmlTag(comicInfoXml, 'Genre') : '';
  const xmlManga = comicInfoXml ? readXmlTag(comicInfoXml, 'Manga') : '';

  const title = xmlSeries || cleanBaseName.replace(/(?:ch(?:apter)?|ep(?:isode)?|#)\s*\d+(?:\.\d+)?.*/i, '').trim() || cleanBaseName || 'Local Comic';
  const chapterNumber = xmlNumber || chMatch?.[1] || '1';
  const chapterTitle = xmlTitle || `Chapter ${chapterNumber}`;
  const author = xmlWriter || 'Local Archive';
  const format: 'manhwa' | 'manga' =
    /yes/i.test(xmlManga) || /\bmanga\b/i.test(file.name) ? 'manga' : 'manhwa';
  const genres = xmlGenre
    ? xmlGenre
        .split(/[,;]+/)
        .map((g) => g.trim())
        .filter(Boolean)
        .slice(0, 6)
    : ['Local CBZ'];

  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  const seriesId = `local_cbz_${slug || 'archive'}`;
  const id = `${seriesId}_ch_${chapterNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}_${Date.now()}`;

  const pack: LocalPackRecord = {
    id,
    seriesId,
    title,
    author,
    format,
    genres,
    chapterNumber,
    chapterTitle,
    blobs,
    byteSize,
    createdAt: Date.now(),
  };

  await saveLocalPack(pack);
  return pack;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

