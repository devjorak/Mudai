import {listLocalPacks} from './offlineStore';
import type {
  Chapter,
  ExtensionStoreRepo,
  SearchFilters,
  Series,
  SourceAdapter,
  SourceExtension,
  StoreCatalogPackage,
} from '../types/reader';

export const ALL_GENRES = [
  'Action',
  'Adventure',
  'Dark Fantasy',
  'Drama',
  'Fantasy',
  'Mecha',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Seinen',
  'Slice of Life',
  'Supernatural',
  'Thriller',
];

// Mudai ships completely empty like Mihon / Tachiyomi:
// zero pre-installed extension repositories, zero pre-installed sources, zero hardcoded third-party sites.
export const DEFAULT_EXTENSION_STORES: ExtensionStoreRepo[] = [];
export const DEFAULT_EXTENSIONS: SourceExtension[] = [];

/**
 * Compares two dotted version strings (e.g. "1.4.52" vs "1.4.48").
 * Returns > 0 if `a` is newer than `b`, < 0 if older, 0 if equal.
 */
export function compareSemver(a?: string, b?: string): number {
  const cleanA = (a || '0.0.0')
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number);
  const cleanB = (b || '0.0.0')
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number);
  const len = Math.max(cleanA.length, cleanB.length);
  for (let i = 0; i < len; i++) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export async function syncExtensionStoreRepo(
  store: ExtensionStoreRepo,
): Promise<{packages: StoreCatalogPackage[]; parsedFromRemote: boolean; fetchedAt: number}> {
  const res = await fetch('/api/extensions/sync-repo', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url: store.repoUrl}),
  });
  if (!res.ok) {
    throw new Error(`Could not sync ${store.name}.`);
  }
  const json = (await res.json()) as {
    fetchedAt?: number;
    parsedFromRemote?: boolean;
    packages?: Array<{
      id: string;
      name: string;
      language?: string;
      version?: string;
      endpointUrl?: string;
      description?: string;
      changelog?: string;
    }>;
  };

  const fetchedAt = json.fetchedAt || Date.now();
  const remoteList = Array.isArray(json.packages) ? json.packages : [];
  const merged = new Map<string, StoreCatalogPackage>();

  for (const item of remoteList) {
    const id = item.id;
    if (!id) continue;
    const existing = merged.get(id);
    if (existing && compareSemver(existing.version, item.version) >= 0) continue;

    const endpoint = item.endpointUrl || store.repoUrl;
    const isJsonCatalog = endpoint.toLowerCase().endsWith('.json');

    merged.set(id, {
      id,
      storeId: store.id,
      name: item.name,
      type: isJsonCatalog ? 'custom_json' : 'store_pkg',
      language: item.language || 'en',
      version: item.version || '1.0.0',
      endpointUrl: endpoint,
      description:
        item.description || `Extension package synced from ${store.name}.`,
      formats: 'Manhwa & Manga',
      category: 'multi',
      tags: ['User Repo'],
      hasScanlators: true,
      changelog: item.changelog,
      updatedAt: fetchedAt,
    });
  }

  return {
    packages: Array.from(merged.values()),
    parsedFromRemote: Boolean(json.parsedFromRemote),
    fetchedAt,
  };
}

export const CUSTOM_EXTENSION_SCHEMA_EXAMPLE = `{
  "name": "My Custom Catalog",
  "language": "en",
  "series": [
    {
      "id": "custom_01",
      "title": "Sample Title",
      "author": "Creator Name",
      "format": "manhwa",
      "status": "ongoing",
      "genres": ["Action", "Fantasy"],
      "coverUrl": "https://example.com/cover.jpg",
      "synopsis": "Short description of the title.",
      "chapters": [
        {
          "id": "custom_01_ch_1",
          "number": "1",
          "title": "Chapter One",
          "publishedAt": "2026-11-30T00:00:00Z",
          "pages": [
            "https://example.com/ch1/01.jpg",
            "https://example.com/ch1/02.jpg"
          ]
        }
      ]
    }
  ]
}`;

export function sanitizeDisplayUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('/') || raw.startsWith('data:image/') || raw.startsWith('blob:')) {
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function getDisplayTitle(
  item: {title: string; englishTitle?: string; originalTitle?: string},
  preferEnglish: boolean,
): string {
  if (preferEnglish) {
    return item.englishTitle?.trim() || item.title;
  }
  return item.originalTitle?.trim() || item.title;
}

export function getSecondaryTitle(
  item: {title: string; englishTitle?: string; originalTitle?: string},
  preferEnglish: boolean,
): string {
  const primary = getDisplayTitle(item, preferEnglish).trim();
  const secondary = preferEnglish
    ? item.originalTitle?.trim() || ''
    : item.englishTitle?.trim() || '';
  if (!secondary || secondary.toLowerCase() === primary.toLowerCase()) {
    return '';
  }
  return secondary;
}

function matchesFilters(series: Series, filters: SearchFilters): boolean {
  if (filters.format !== 'all' && series.format !== filters.format) {
    return false;
  }
  if (filters.query.trim()) {
    const q = filters.query.trim().toLowerCase();
    const hit =
      series.title.toLowerCase().includes(q) ||
      (series.englishTitle?.toLowerCase().includes(q) ?? false) ||
      (series.originalTitle?.toLowerCase().includes(q) ?? false) ||
      series.author.toLowerCase().includes(q) ||
      series.synopsis.toLowerCase().includes(q) ||
      series.genres.some((g) => g.toLowerCase().includes(q));
    if (!hit) return false;
  }
  if (filters.author.trim()) {
    const a = filters.author.trim().toLowerCase();
    const authorHit =
      series.author.toLowerCase().includes(a) ||
      (series.artist?.toLowerCase().includes(a) ?? false);
    if (!authorHit) return false;
  }
  if (filters.genres.length > 0) {
    const lowerGenres = series.genres.map((g) => g.toLowerCase());
    const hasAll = filters.genres.every((req) => lowerGenres.includes(req.toLowerCase()));
    if (!hasAll) return false;
  }
  return true;
}

export function dedupeChaptersForReader(
  chapters: Chapter[],
  preferredScanlators: string[],
  blockedScanlators: string[],
  activeScanlator: string | null = null,
): Chapter[] {
  const blocked = new Set(blockedScanlators.map((s) => s.toLowerCase()));
  const preferred = new Set(preferredScanlators.map((s) => s.toLowerCase()));

  const filtered = chapters.filter((ch) => {
    const sc = (ch.scanlator || 'No Group').toLowerCase();
    if (activeScanlator) {
      return sc === activeScanlator.toLowerCase();
    }
    return !blocked.has(sc);
  });

  const byNumber = new Map<string, Chapter>();
  for (const ch of filtered) {
    const existing = byNumber.get(ch.number);
    if (!existing) {
      byNumber.set(ch.number, ch);
      continue;
    }
    const chPreferred = preferred.has((ch.scanlator || '').toLowerCase());
    const exPreferred = preferred.has((existing.scanlator || '').toLowerCase());
    if (chPreferred && !exPreferred) {
      byNumber.set(ch.number, ch);
    }
  }

  return Array.from(byNumber.values()).sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.number.localeCompare(b.number);
  });
}

// 1. Local Device Packs Adapter (IndexedDB — 100% User-Owned Offline Files)
export const localPacksAdapter: SourceAdapter = {
  id: 'local',
  name: 'Local Device Packs',
  type: 'local',
  language: 'en',
  async search(filters) {
    const packs = await listLocalPacks();
    const seriesList: Series[] = packs.map((pack) => ({
      id: pack.seriesId,
      sourceId: 'local',
      title: pack.title,
      author: pack.author,
      format: pack.format,
      status: 'completed',
      genres: pack.genres.length ? pack.genres : ['Local'],
      coverUrl: pack.blobs[0] ? URL.createObjectURL(pack.blobs[0]) : '',
      synopsis: `Imported local chapter pack stored offline on this device (${pack.blobs.length} pages).`,
      chapterCount: 1,
      updatedAt: new Date(pack.createdAt).toISOString(),
    }));
    return seriesList.filter((s) => matchesFilters(s, filters));
  },
  async getSeriesById(seriesId) {
    const all = await this.search({
      query: '',
      author: '',
      genres: [],
      format: 'all',
      sourceId: 'local',
    });
    return all.find((s) => s.id === seriesId) ?? null;
  },
  async getChapters(seriesId) {
    const packs = await listLocalPacks();
    return packs
      .filter((p) => p.seriesId === seriesId)
      .map((p) => ({
        id: p.id,
        seriesId: p.seriesId,
        sourceId: 'local',
        number: p.chapterNumber,
        title: p.chapterTitle,
        publishedAt: new Date(p.createdAt).toISOString(),
        pageCount: p.blobs.length,
        language: 'en',
        scanlator: 'Local Import',
      }));
  },
  async getChapterPages(chapterId) {
    const packs = await listLocalPacks();
    const found = packs.find((p) => p.id === chapterId);
    if (!found) return [];
    return found.blobs.map((b) => URL.createObjectURL(b));
  },
};

// 2. User-Supplied Custom JSON Extension Adapter
interface CustomManifestSeries {
  id: string;
  title: string;
  englishTitle?: string;
  originalTitle?: string;
  author?: string;
  artist?: string;
  format?: 'manhwa' | 'manga';
  status?: 'ongoing' | 'completed' | 'hiatus';
  genres?: string[];
  coverUrl?: string;
  synopsis?: string;
  chapters?: Array<{
    id: string;
    number: string;
    title?: string;
    scanlator?: string;
    publishedAt?: string;
    pages: string[];
  }>;
}

const customManifestCache = new Map<string, {fetchedAt: number; series: CustomManifestSeries[]}>();

export async function fetchCustomExtensionManifest(url: string): Promise<{
  name?: string;
  language?: string;
  series: CustomManifestSeries[];
}> {
  const res = await fetch('/api/extensions/fetch', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url}),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json?.error || 'Could not load custom source manifest.');
  }
  return json as {name?: string; language?: string; series: CustomManifestSeries[]};
}

export async function validateExtensionStoreUrl(url: string): Promise<{
  valid: boolean;
  host: string;
  normalizedUrl: string;
  kind: 'protobuf_repo' | 'json_repo';
}> {
  const res = await fetch('/api/extensions/validate-store', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url}),
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(json?.error || 'Store URL failed validation.');
  }
  return json as {
    valid: boolean;
    host: string;
    normalizedUrl: string;
    kind: 'protobuf_repo' | 'json_repo';
  };
}

export function createCustomJsonAdapter(ext: SourceExtension): SourceAdapter {
  async function loadSeries(): Promise<CustomManifestSeries[]> {
    const cached = customManifestCache.get(ext.id);
    if (cached && Date.now() - cached.fetchedAt < 300_000) {
      return cached.series;
    }
    const manifest = await fetchCustomExtensionManifest(ext.endpointUrl);
    customManifestCache.set(ext.id, {fetchedAt: Date.now(), series: manifest.series});
    return manifest.series;
  }

  return {
    id: ext.id,
    name: ext.name,
    type: 'custom_json',
    language: ext.language,
    async search(filters) {
      const items = await loadSeries();
      const mapped: Series[] = items.map((s) => ({
        id: s.id,
        sourceId: ext.id,
        title: s.title,
        englishTitle: s.englishTitle,
        originalTitle: s.originalTitle,
        author: s.author || 'Unknown Author',
        artist: s.artist,
        format: s.format === 'manga' ? 'manga' : 'manhwa',
        status: s.status || 'ongoing',
        genres: Array.isArray(s.genres) && s.genres.length ? s.genres.slice(0, 8) : ['Custom'],
        coverUrl: sanitizeDisplayUrl(s.coverUrl || ''),
        synopsis: s.synopsis || 'Loaded via user-added catalog extension.',
        chapterCount: s.chapters?.length ?? 0,
        updatedAt: s.chapters?.[0]?.publishedAt || new Date().toISOString(),
      }));
      return mapped.filter((s) => matchesFilters(s, filters));
    },
    async getSeriesById(seriesId) {
      const all = await this.search({
        query: '',
        author: '',
        genres: [],
        format: 'all',
        sourceId: ext.id,
      });
      return all.find((s) => s.id === seriesId) ?? null;
    },
    async getChapters(seriesId) {
      const items = await loadSeries();
      const found = items.find((s) => s.id === seriesId);
      if (!found?.chapters) return [];
      return found.chapters.map((ch) => ({
        id: ch.id,
        seriesId,
        sourceId: ext.id,
        number: String(ch.number),
        title: ch.title || `Chapter ${ch.number}`,
        publishedAt: ch.publishedAt || new Date().toISOString(),
        pageCount: ch.pages?.length ?? 0,
        language: ext.language,
        scanlator: ch.scanlator || ext.name,
      }));
    },
    async getChapterPages(chapterId) {
      const items = await loadSeries();
      for (const s of items) {
        const ch = s.chapters?.find((c) => c.id === chapterId);
        if (ch) {
          return (ch.pages || []).map(sanitizeDisplayUrl).filter(Boolean);
        }
      }
      return [];
    },
  };
}

// 3. External Repo Package Adapter (runs JSON catalog feeds directly; never scrapes hardcoded third-party sites)
function createExternalRepoPackageAdapter(ext: SourceExtension): SourceAdapter {
  if (ext.endpointUrl && ext.endpointUrl.toLowerCase().endsWith('.json')) {
    return createCustomJsonAdapter(ext);
  }
  return {
    id: ext.id,
    name: ext.name,
    type: 'store_pkg',
    language: ext.language,
    async search() {
      return [];
    },
    async getSeriesById() {
      return null;
    },
    async getChapters() {
      return [];
    },
    async getChapterPages() {
      return [];
    },
  };
}

const emptyShellAdapter: SourceAdapter = {
  id: 'empty',
  name: 'No Source',
  type: 'local',
  language: 'en',
  async search() {
    return [];
  },
  async getSeriesById() {
    return null;
  },
  async getChapters() {
    return [];
  },
  async getChapterPages() {
    return [];
  },
};

export function resolveAdapter(sourceId: string, extensions: SourceExtension[]): SourceAdapter {
  if (sourceId === 'local') return localPacksAdapter;
  const matched = extensions.find((e) => e.id === sourceId);
  if (!matched) return emptyShellAdapter;
  if (matched.type === 'local') return localPacksAdapter;
  if (matched.type === 'custom_json') return createCustomJsonAdapter(matched);
  return createExternalRepoPackageAdapter(matched);
}
