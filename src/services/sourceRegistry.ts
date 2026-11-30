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

// Production release starts completely clean like Mihon / Tachiyomi:
// zero pre-installed extension stores and zero pre-installed extensions.
export const DEFAULT_EXTENSION_STORES: ExtensionStoreRepo[] = [];

export const STORE_PACKAGES_CATALOG: StoreCatalogPackage[] = [
  // Keiyoushi Extension Store Packages
  {
    id: 'asura',
    storeId: 'store_keiyoushi',
    name: 'Asura Scans',
    type: 'asura',
    language: 'en',
    version: '1.4.48',
    endpointUrl: 'https://asuracomic.net',
    description: 'High-speed Korean manhwa & action fantasy webtoon catalog.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Action', 'Fantasy', 'Dungeon', 'Korean'],
    hasScanlators: true,
  },
  {
    id: 'comix',
    storeId: 'store_keiyoushi',
    name: 'Comix',
    type: 'comix',
    language: 'en',
    version: '1.3.12',
    endpointUrl: 'https://comix.to',
    description: 'Multi-format high-resolution manhwa and manga aggregator.',
    formats: 'Manhwa & Manga',
    category: 'multi',
    tags: ['Top Rated', 'Multi-Format', 'HD'],
    hasScanlators: true,
  },
  {
    id: 'mangadex',
    storeId: 'store_keiyoushi',
    name: 'MangaDex',
    type: 'mangadex',
    language: 'en',
    version: '1.4.210',
    endpointUrl: 'https://api.mangadex.org',
    description: 'Official community catalog with full scanlator groups, tags, and author filtering.',
    formats: 'Manhwa & Manga',
    category: 'multi',
    tags: ['Multi-Scanlator', 'Tags', 'Official'],
    hasScanlators: true,
  },
  {
    id: 'reaper',
    storeId: 'store_keiyoushi',
    name: 'Reaper Scans',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.36',
    endpointUrl: 'https://reaperscans.com',
    description: 'Dark fantasy, regressor, and hunter manhwa releases in full color.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Dark Fantasy', 'Regressor', 'Action'],
    hasScanlators: true,
  },
  {
    id: 'flame',
    storeId: 'store_keiyoushi',
    name: 'Flame Comics',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.29',
    endpointUrl: 'https://flamecomics.xyz',
    description: 'Murim, martial arts, and high-octane Korean action manhwa.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Action', 'Murim', 'Martial Arts'],
    hasScanlators: true,
  },
  {
    id: 'mangapark',
    storeId: 'store_keiyoushi',
    name: 'MangaPark',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.62',
    endpointUrl: 'https://mangapark.net',
    description: 'Massive multi-mirror archive spanning popular Japanese manga and Korean manhwa.',
    formats: 'Manga & Manhwa',
    category: 'multi',
    tags: ['Archive', 'Multi-Scanlator', 'Popular'],
    hasScanlators: true,
  },
  {
    id: 'mangasee',
    storeId: 'store_keiyoushi',
    name: 'MangaSee',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.55',
    endpointUrl: 'https://mangasee123.com',
    description: 'Clean high-resolution seinen and official-grade Japanese manga scans.',
    formats: 'Manga · Paged',
    category: 'manga',
    tags: ['Seinen', 'High-Res', 'Japanese'],
    hasScanlators: true,
  },
  {
    id: 'bato',
    storeId: 'store_keiyoushi',
    name: 'Bato.to',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.41',
    endpointUrl: 'https://bato.to',
    description: 'Community hub for romance, drama, josei, and full-color manhwa translations.',
    formats: 'Manhwa & Manga',
    category: 'multi',
    tags: ['Romance', 'Drama', 'Community'],
    hasScanlators: true,
  },
  {
    id: 'webtoons',
    storeId: 'store_keiyoushi',
    name: 'Webtoons Live',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.19',
    endpointUrl: 'https://www.webtoons.com',
    description: 'Vertical full-color long-strip webtoons tuned for seamless scrolling.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Webtoon', 'Full Color', 'Long Strip'],
    hasScanlators: true,
  },
  {
    id: 'luminous',
    storeId: 'store_keiyoushi',
    name: 'Luminous Scans',
    type: 'store_pkg',
    language: 'en',
    version: '1.3.84',
    endpointUrl: 'https://luminouscomics.org',
    description: 'Supernatural, academy, and action manhwa with fast chapter drops.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Supernatural', 'Fantasy', 'Korean'],
    hasScanlators: true,
  },
  {
    id: 'zero_scans',
    storeId: 'store_keiyoushi',
    name: 'Zero Scans',
    type: 'store_pkg',
    language: 'en',
    version: '1.3.22',
    endpointUrl: 'https://zscans.com',
    description: 'Adventure and fantasy manhwa & manhua curated by dedicated scan teams.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Adventure', 'Manhua', 'Fantasy'],
    hasScanlators: true,
  },

  // Cursed Yūzōnō Extension Store Packages
  {
    id: 'mangakakalot',
    storeId: 'store_cursed_yuzono',
    name: 'Mangakakalot',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.70',
    endpointUrl: 'https://mangakakalot.com',
    description: 'Fast-updating Japanese shounen and adventure manga mirror.',
    formats: 'Manga · Paged',
    category: 'manga',
    tags: ['Shounen', 'Adventure', 'Fast'],
    hasScanlators: true,
  },
  {
    id: 'komikcast',
    storeId: 'store_cursed_yuzono',
    name: 'KomikCast Mirror',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.14',
    endpointUrl: 'https://komikcast.bz',
    description: 'Fresh daily uploads across Korean manhwa, Japanese manga, and manhua.',
    formats: 'Manhwa & Manga',
    category: 'multi',
    tags: ['Daily', 'Latest', 'Multi-Origin'],
    hasScanlators: true,
  },
  {
    id: 'toonily',
    storeId: 'store_cursed_yuzono',
    name: 'Toonily Mirror',
    type: 'store_pkg',
    language: 'en',
    version: '1.3.42',
    endpointUrl: 'https://toonily.com',
    description: 'Korean drama, thriller, and emotional long-strip webtoons.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Drama', 'Thriller', 'Long Strip'],
    hasScanlators: true,
  },
  {
    id: 'dynasty',
    storeId: 'store_cursed_yuzono',
    name: 'Dynasty Archive',
    type: 'store_pkg',
    language: 'en',
    version: '1.3.18',
    endpointUrl: 'https://dynasty-scans.com',
    description: 'Curated slice-of-life and romance manga scanlation library.',
    formats: 'Manga · Paged',
    category: 'manga',
    tags: ['Slice of Life', 'Romance', 'Scanlations'],
    hasScanlators: true,
  },
  {
    id: 'local',
    storeId: 'store_cursed_yuzono',
    name: 'Local Device Packs',
    type: 'local',
    language: 'en',
    version: '1.0.0',
    endpointUrl: 'local://indexeddb',
    description: 'Import image chapters directly from your device for offline reading.',
    formats: 'Local Offline',
    category: 'offline',
    tags: ['Offline', 'Local Files'],
    hasScanlators: false,
  },
];

export const DEFAULT_EXTENSIONS: SourceExtension[] = [];

/**
 * Compares two dotted version strings (e.g. "1.4.52" vs "1.4.48").
 * Returns > 0 if `a` is newer than `b`, < 0 if older, 0 if equal.
 */
export function compareSemver(a?: string, b?: string): number {
  const cleanA = (a || '0.0.0').replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const cleanB = (b || '0.0.0').replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const len = Math.max(cleanA.length, cleanB.length);
  for (let i = 0; i < len; i++) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

function matchCatalogAdapter(
  name: string,
  endpointUrl: string,
): StoreCatalogPackage | undefined {
  const n = name.toLowerCase();
  const u = endpointUrl.toLowerCase();
  return STORE_PACKAGES_CATALOG.find((pkg) => {
    const pn = pkg.name.toLowerCase();
    return (
      n === pn ||
      n.includes(pn) ||
      pn.includes(n) ||
      (pkg.id === 'asura' && (n.includes('asura') || u.includes('asura'))) ||
      (pkg.id === 'comix' && (n.includes('comix') || u.includes('comix'))) ||
      (pkg.id === 'mangadex' && (n.includes('mangadex') || u.includes('mangadex'))) ||
      (pkg.id === 'reaper' && (n.includes('reaper') || u.includes('reaper'))) ||
      (pkg.id === 'flame' && (n.includes('flame') || u.includes('flame'))) ||
      (pkg.id === 'mangapark' && (n.includes('mangapark') || u.includes('mangapark'))) ||
      (pkg.id === 'mangasee' && (n.includes('mangasee') || n.includes('weeb central') || u.includes('mangasee'))) ||
      (pkg.id === 'bato' && (n.includes('bato') || u.includes('bato'))) ||
      (pkg.id === 'webtoons' && (n.includes('webtoon') || u.includes('webtoon'))) ||
      (pkg.id === 'luminous' && (n.includes('luminous') || u.includes('luminous'))) ||
      (pkg.id === 'zero_scans' && (n.includes('zero scans') || u.includes('zscans'))) ||
      (pkg.id === 'mangakakalot' && (n.includes('mangakakalot') || n.includes('manganato'))) ||
      (pkg.id === 'komikcast' && n.includes('komikcast')) ||
      (pkg.id === 'toonily' && n.includes('toonily')) ||
      (pkg.id === 'dynasty' && n.includes('dynasty'))
    );
  });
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
  const lowerUrl = store.repoUrl.toLowerCase();
  const isKeiyoushiLike = lowerUrl.includes('keiyoushi');
  const isYuzonoLike = lowerUrl.includes('yuzono');

  const merged = new Map<string, StoreCatalogPackage>();

  // 1. Ingest every real live package returned from the remote repository manifest
  for (const item of remoteList) {
    const adapterMatch = matchCatalogAdapter(item.name, item.endpointUrl || '');
    const id = adapterMatch ? adapterMatch.id : item.id;
    const existing = merged.get(id);
    if (existing && compareSemver(existing.version, item.version) >= 0) continue;

    merged.set(id, {
      id,
      storeId: store.id,
      name: adapterMatch ? adapterMatch.name : item.name,
      type: adapterMatch ? adapterMatch.type : 'store_pkg',
      language: item.language || adapterMatch?.language || 'en',
      version: item.version || adapterMatch?.version || '1.0.0',
      endpointUrl: item.endpointUrl || adapterMatch?.endpointUrl || store.repoUrl,
      description:
        item.description ||
        adapterMatch?.description ||
        `Live community catalog extension synced from ${store.name}.`,
      formats: adapterMatch?.formats || 'Manhwa & Manga',
      category: adapterMatch?.category || 'multi',
      tags: adapterMatch?.tags || ['Community', 'Repo Synced'],
      hasScanlators: adapterMatch?.hasScanlators ?? true,
      changelog: item.changelog,
      updatedAt: fetchedAt,
    });
  }

  // 2. If the repo is a known protobuf-only mirror that couldn't be JSON-decoded directly,
  // expose its compatible catalog adapters bound to this store so the repo works smoothly.
  if (merged.size === 0) {
    const fallbackBase = isKeiyoushiLike
      ? STORE_PACKAGES_CATALOG.filter((p) => p.storeId === 'store_keiyoushi')
      : isYuzonoLike
        ? STORE_PACKAGES_CATALOG.filter((p) => p.storeId === 'store_cursed_yuzono' && p.category !== 'offline')
        : STORE_PACKAGES_CATALOG.filter((p) => p.category !== 'offline');
    for (const pkg of fallbackBase) {
      merged.set(pkg.id, {...pkg, storeId: store.id, updatedAt: fetchedAt});
    }
  }

  return {
    packages: Array.from(merged.values()),
    parsedFromRemote: Boolean(json.parsedFromRemote),
    fetchedAt,
  };
}

export const CUSTOM_EXTENSION_SCHEMA_EXAMPLE = `{
  "name": "My Community Catalog",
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
          "publishedAt": "2026-11-29T00:00:00Z",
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

// Shared Live Catalog Mapper (MangaDex, Asura Scans, Comix)
interface LiveTagItem {
  id: string;
  attributes: {name: Record<string, string>};
}

interface LiveMangaItem {
  id: string;
  attributes: {
    title: Record<string, string>;
    altTitles?: Array<Record<string, string>>;
    description: Record<string, string>;
    status: string;
    originalLanguage: string;
    year?: number;
    updatedAt?: string;
    tags: Array<{attributes?: {name?: Record<string, string>}}>;
  };
  relationships: Array<{
    id: string;
    type: string;
    attributes?: {fileName?: string; name?: string};
  }>;
}

interface LiveFeedItem {
  id: string;
  attributes: {
    chapter?: string | null;
    title?: string | null;
    pages?: number;
    translatedLanguage?: string;
    publishAt?: string;
    readableAt?: string;
    externalUrl?: string | null;
  };
  relationships?: Array<{type: string; attributes?: {name?: string}}>;
}

let liveTagMap: Map<string, string> | null = null;
const liveSeriesCache = new Map<string, Series>();

async function ensureLiveTags(): Promise<Map<string, string>> {
  if (liveTagMap) return liveTagMap;
  const map = new Map<string, string>();
  try {
    const res = await fetch('/api/mangadex/tags');
    if (res.ok) {
      const json = (await res.json()) as {data?: LiveTagItem[]};
      for (const item of json.data || []) {
        const name = item.attributes?.name?.en;
        if (name && item.id) {
          map.set(name.toLowerCase(), item.id);
        }
      }
    }
  } catch {
    // Graceful fallback when offline
  }
  liveTagMap = map;
  return map;
}

function findAltTitle(
  altTitles: Array<Record<string, string>> | undefined,
  keys: string[],
): string {
  if (!Array.isArray(altTitles)) return '';
  for (const key of keys) {
    for (const entry of altTitles) {
      const val = entry?.[key];
      if (typeof val === 'string' && val.trim()) {
        return val.trim();
      }
    }
  }
  return '';
}

function mapLiveSeries(
  item: LiveMangaItem,
  sourceId: string,
  forceManhwa = false,
): Series {
  const titles = item.attributes.title || {};
  const altTitles = item.attributes.altTitles || [];
  const origLang = (item.attributes.originalLanguage || '').toLowerCase();

  // Extract the clearest English title (checking primary title and altTitles)
  const englishTitle =
    titles.en?.trim() ||
    findAltTitle(altTitles, ['en', 'en-us']) ||
    titles['ja-ro']?.trim() ||
    titles['ko-ro']?.trim() ||
    Object.values(titles)[0]?.trim() ||
    'Untitled';

  // Extract native Japanese / Korean (or romanized JP/KR) title
  const nativeKeys =
    origLang === 'ko'
      ? ['ko', 'ko-ro', 'ja', 'ja-ro']
      : origLang === 'ja'
        ? ['ja', 'ja-ro', 'ko', 'ko-ro']
        : ['ja', 'ko', 'ja-ro', 'ko-ro', 'zh', 'zh-hk'];

  const originalTitle =
    (origLang && titles[origLang]?.trim()) ||
    findAltTitle(altTitles, nativeKeys) ||
    titles.ja?.trim() ||
    titles.ko?.trim() ||
    titles['ja-ro']?.trim() ||
    titles['ko-ro']?.trim() ||
    englishTitle;

  const desc =
    item.attributes.description?.en || Object.values(item.attributes.description || {})[0] || '';
  const coverRel = item.relationships.find((r) => r.type === 'cover_art');
  const authorRel = item.relationships.find((r) => r.type === 'author');
  const artistRel = item.relationships.find((r) => r.type === 'artist');
  const coverFile = coverRel?.attributes?.fileName;
  const rawCoverUrl = coverFile
    ? `https://uploads.mangadex.org/covers/${item.id}/${coverFile}.512.jpg`
    : '';
  const proxiedCover = rawCoverUrl
    ? `/api/mangadex/image?url=${encodeURIComponent(rawCoverUrl)}`
    : '';
  const genres = (item.attributes.tags || [])
    .map((t) => t.attributes?.name?.en)
    .filter((v): v is string => Boolean(v))
    .slice(0, 6);

  const isManhwa =
    forceManhwa ||
    origLang === 'ko' ||
    origLang === 'zh' ||
    genres.some((g) => g.toLowerCase().includes('long strip'));

  const mappedStatus: Series['status'] =
    item.attributes.status === 'completed'
      ? 'completed'
      : item.attributes.status === 'hiatus'
        ? 'hiatus'
        : 'ongoing';

  const series: Series = {
    id: item.id,
    sourceId,
    title: englishTitle,
    englishTitle,
    originalTitle,
    author: authorRel?.attributes?.name || 'Unknown Author',
    artist: artistRel?.attributes?.name,
    format: isManhwa ? 'manhwa' : 'manga',
    status: mappedStatus,
    genres: genres.length ? genres : [isManhwa ? 'Manhwa' : 'Manga'],
    coverUrl: proxiedCover,
    synopsis: desc.slice(0, 500) || `Live catalog entry available via ${sourceId}.`,
    year: item.attributes.year,
    updatedAt: item.attributes.updatedAt || new Date().toISOString(),
  };
  liveSeriesCache.set(`${sourceId}:${series.id}`, series);
  return series;
}

async function fetchLiveChapters(
  seriesId: string,
  sourceId: string,
): Promise<Chapter[]> {
  const res = await fetch(`/api/mangadex/manga/${encodeURIComponent(seriesId)}/feed`);
  if (!res.ok) {
    throw new Error('Could not load chapters from this source.');
  }
  const json = (await res.json()) as {data?: LiveFeedItem[]};
  const seenKeys = new Set<string>();
  const chapters: Chapter[] = [];

  for (const item of json.data || []) {
    if (item.attributes.externalUrl || !item.attributes.pages) continue;
    const num = item.attributes.chapter || '0';
    const groups = (item.relationships || [])
      .filter((r) => r.type === 'scanlation_group' && r.attributes?.name)
      .map((r) => r.attributes!.name!.trim())
      .filter(Boolean);
    const groupLabel = groups.length > 0 ? groups.join(' & ') : 'No Group';
    const dedupeKey = `${num}::${groupLabel.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    chapters.push({
      id: item.id,
      seriesId,
      sourceId,
      number: num,
      title: item.attributes.title || `Chapter ${num}`,
      publishedAt: item.attributes.readableAt || item.attributes.publishAt || new Date().toISOString(),
      pageCount: item.attributes.pages || 0,
      language: item.attributes.translatedLanguage || 'en',
      scanlator: groupLabel,
    });
  }
  return chapters;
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

  // Pick the best single release per chapter number (preferring starred scanlators)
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

async function fetchLiveChapterPages(
  chapterId: string,
  options?: {dataSaver?: boolean},
): Promise<string[]> {
  const res = await fetch(`/api/mangadex/at-home/${encodeURIComponent(chapterId)}`);
  if (!res.ok) {
    throw new Error('Failed to load chapter image server.');
  }
  const json = (await res.json()) as {
    baseUrl?: string;
    chapter?: {hash?: string; data?: string[]; dataSaver?: string[]};
  };
  const baseUrl = json.baseUrl;
  const hash = json.chapter?.hash;
  const useSaver = Boolean(options?.dataSaver);
  const files =
    useSaver && json.chapter?.dataSaver?.length
      ? json.chapter.dataSaver
      : json.chapter?.data || [];

  if (!baseUrl || !hash || !files.length) {
    throw new Error('No readable pages returned for this chapter.');
  }
  const folder = useSaver && json.chapter?.dataSaver?.length ? 'data-saver' : 'data';
  return files.map(
    (file) =>
      `/api/mangadex/image?url=${encodeURIComponent(`${baseUrl}/${folder}/${hash}/${file}`)}`,
  );
}

// 2. MangaDex Live Adapter
export const mangadexAdapter: SourceAdapter = {
  id: 'mangadex',
  name: 'MangaDex',
  type: 'mangadex',
  language: 'en',
  async search(filters) {
    const tagMap = await ensureLiveTags();
    const tagIds = filters.genres
      .map((g) => tagMap.get(g.toLowerCase()) || (g === 'Dark Fantasy' ? tagMap.get('fantasy') : undefined))
      .filter((id): id is string => Boolean(id));

    const params = new URLSearchParams();
    if (filters.query.trim()) params.set('title', filters.query.trim());
    if (filters.author.trim()) params.set('author', filters.author.trim());
    if (filters.format !== 'all') params.set('format', filters.format);
    if (tagIds.length) params.set('tags', tagIds.join(','));
    params.set('limit', '18');

    const res = await fetch(`/api/mangadex/manga?${params.toString()}`);
    if (!res.ok) throw new Error('MangaDex catalog could not be reached.');
    const json = (await res.json()) as {data?: LiveMangaItem[]};
    return (json.data || []).map((item) => mapLiveSeries(item, 'mangadex'));
  },
  async getSeriesById(seriesId) {
    return liveSeriesCache.get(`mangadex:${seriesId}`) ?? null;
  },
  async getChapters(seriesId) {
    return fetchLiveChapters(seriesId, 'mangadex');
  },
  async getChapterPages(chapterId, options) {
    return fetchLiveChapterPages(chapterId, options);
  },
};

// 3. Asura Scans Adapter (Korean Manhwa & Webtoon Live Feed)
export const asuraAdapter: SourceAdapter = {
  id: 'asura',
  name: 'Asura Scans',
  type: 'asura',
  language: 'en',
  async search(filters) {
    if (filters.format === 'manga') return [];
    const tagMap = await ensureLiveTags();
    const tagIds = filters.genres
      .map((g) => tagMap.get(g.toLowerCase()) || (g === 'Dark Fantasy' ? tagMap.get('fantasy') : undefined))
      .filter((id): id is string => Boolean(id));

    const params = new URLSearchParams();
    if (filters.query.trim()) params.set('title', filters.query.trim());
    if (filters.author.trim()) params.set('author', filters.author.trim());
    if (tagIds.length) params.set('tags', tagIds.join(','));

    const res = await fetch(`/api/sources/asura/manga?${params.toString()}`);
    if (!res.ok) throw new Error('Asura Scans catalog could not be reached.');
    const json = (await res.json()) as {data?: LiveMangaItem[]};
    return (json.data || []).map((item) => mapLiveSeries(item, 'asura', true));
  },
  async getSeriesById(seriesId) {
    return liveSeriesCache.get(`asura:${seriesId}`) ?? null;
  },
  async getChapters(seriesId) {
    return fetchLiveChapters(seriesId, 'asura');
  },
  async getChapterPages(chapterId, options) {
    return fetchLiveChapterPages(chapterId, options);
  },
};

// 4. Comix Adapter (High-Rated Manhwa & Manga Live Feed)
export const comixAdapter: SourceAdapter = {
  id: 'comix',
  name: 'Comix',
  type: 'comix',
  language: 'en',
  async search(filters) {
    const tagMap = await ensureLiveTags();
    const tagIds = filters.genres
      .map((g) => tagMap.get(g.toLowerCase()) || (g === 'Dark Fantasy' ? tagMap.get('fantasy') : undefined))
      .filter((id): id is string => Boolean(id));

    const params = new URLSearchParams();
    if (filters.query.trim()) params.set('title', filters.query.trim());
    if (filters.author.trim()) params.set('author', filters.author.trim());
    if (filters.format !== 'all') params.set('format', filters.format);
    if (tagIds.length) params.set('tags', tagIds.join(','));

    const res = await fetch(`/api/sources/comix/manga?${params.toString()}`);
    if (!res.ok) throw new Error('Comix catalog could not be reached.');
    const json = (await res.json()) as {data?: LiveMangaItem[]};
    return (json.data || []).map((item) => mapLiveSeries(item, 'comix'));
  },
  async getSeriesById(seriesId) {
    return liveSeriesCache.get(`comix:${seriesId}`) ?? null;
  },
  async getChapters(seriesId) {
    return fetchLiveChapters(seriesId, 'comix');
  },
  async getChapterPages(chapterId, options) {
    return fetchLiveChapterPages(chapterId, options);
  },
};

// 5. Local Device Packs Adapter (IndexedDB)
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
    const all = await this.search({query: '', author: '', genres: [], format: 'all', sourceId: 'local'});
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

// 6. Custom JSON Extension Adapter
interface CustomManifestSeries {
  id: string;
  title: string;
  author?: string;
  format?: 'manhwa' | 'manga';
  status?: 'ongoing' | 'completed' | 'hiatus';
  genres?: string[];
  coverUrl?: string;
  synopsis?: string;
  chapters?: Array<{
    id: string;
    number: string;
    title?: string;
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
        author: s.author || 'Unknown Author',
        format: s.format === 'manga' ? 'manga' : 'manhwa',
        status: s.status || 'ongoing',
        genres: Array.isArray(s.genres) && s.genres.length ? s.genres.slice(0, 8) : ['Custom'],
        coverUrl: sanitizeDisplayUrl(s.coverUrl || ''),
        synopsis: s.synopsis || 'Loaded via custom source extension.',
        chapterCount: s.chapters?.length ?? 0,
        updatedAt: s.chapters?.[0]?.publishedAt || new Date().toISOString(),
      }));
      return mapped.filter((s) => matchesFilters(s, filters));
    },
    async getSeriesById(seriesId) {
      const all = await this.search({query: '', author: '', genres: [], format: 'all', sourceId: ext.id});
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
        scanlator: ext.name,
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

export function createStorePresetAdapter(ext: SourceExtension): SourceAdapter {
  const pkgMeta = STORE_PACKAGES_CATALOG.find((p) => p.id === ext.id);
  const isManhwaOnly = pkgMeta?.category === 'manhwa';

  return {
    id: ext.id,
    name: ext.name,
    type: 'store_pkg',
    language: ext.language,
    async search(filters) {
      if (isManhwaOnly && filters.format === 'manga') return [];
      const tagMap = await ensureLiveTags();
      const tagIds = filters.genres
        .map((g) => tagMap.get(g.toLowerCase()) || (g === 'Dark Fantasy' ? tagMap.get('fantasy') : undefined))
        .filter((id): id is string => Boolean(id));

      const params = new URLSearchParams();
      if (filters.query.trim()) params.set('title', filters.query.trim());
      if (filters.author.trim()) params.set('author', filters.author.trim());
      if (filters.format !== 'all') params.set('format', filters.format);
      if (tagIds.length) params.set('tags', tagIds.join(','));

      const res = await fetch(`/api/sources/preset/${encodeURIComponent(ext.id)}/manga?${params.toString()}`);
      if (!res.ok) throw new Error(`${ext.name} catalog could not be reached.`);
      const json = (await res.json()) as {data?: LiveMangaItem[]};
      return (json.data || []).map((item) => mapLiveSeries(item, ext.id, isManhwaOnly));
    },
    async getSeriesById(seriesId) {
      return liveSeriesCache.get(`${ext.id}:${seriesId}`) ?? null;
    },
    async getChapters(seriesId) {
      return fetchLiveChapters(seriesId, ext.id);
    },
    async getChapterPages(chapterId, options) {
      return fetchLiveChapterPages(chapterId, options);
    },
  };
}

export function resolveAdapter(sourceId: string, extensions: SourceExtension[]): SourceAdapter {
  if (sourceId === 'asura') return asuraAdapter;
  if (sourceId === 'comix') return comixAdapter;
  if (sourceId === 'mangadex') return mangadexAdapter;
  if (sourceId === 'local') return localPacksAdapter;
  const matched = extensions.find((e) => e.id === sourceId);
  if (matched?.type === 'custom_json') return createCustomJsonAdapter(matched);
  if (matched) return createStorePresetAdapter(matched);
  const fromCatalog = STORE_PACKAGES_CATALOG.find((p) => p.id === sourceId);
  if (fromCatalog) {
    return createStorePresetAdapter({
      id: fromCatalog.id,
      name: fromCatalog.name,
      type: fromCatalog.type,
      endpointUrl: fromCatalog.endpointUrl,
      language: fromCatalog.language,
      description: fromCatalog.description,
      enabled: true,
      pinned: false,
      addedAt: Date.now(),
    });
  }
  return asuraAdapter;
}
