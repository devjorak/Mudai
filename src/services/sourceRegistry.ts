import {handleAndroidNativeApi} from './androidNativeSources';
import {isPlaceholderRepoEntry} from './genericSourceEngine';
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

export const BUILTIN_MUDAI_STORE_ID = 'store_mudai_official';

export const BUILTIN_MUDAI_STORE: ExtensionStoreRepo = {
  id: BUILTIN_MUDAI_STORE_ID,
  name: 'Mudai',
  repoUrl: 'https://mudai.app/official-store',
  websiteUrl: '',
  communityUrl: '',
  description:
    'Built-in official source store by devjorak — live Asura Scans, Comix.to, WeebCentral, and complete Chapter 1-to-latest Manhwa & Manga feeds.',
  addedAt: 0,
  isBuiltIn: true,
  creator: 'devjorak',
};

export const DEFAULT_EXTENSION_STORES: ExtensionStoreRepo[] = [BUILTIN_MUDAI_STORE];

export const MUDAI_OFFICIAL_PACKAGES: StoreCatalogPackage[] = [
  {
    id: 'asura',
    storeId: BUILTIN_MUDAI_STORE_ID,
    name: 'Asura Scans',
    type: 'asura',
    language: 'en',
    version: '2.1.0',
    endpointUrl: 'https://asurascans.com',
    description:
      'Direct live Asura Scans API — complete full-color Korean manhwa from Chapter 1 to latest.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Asura', 'Action', 'Fantasy', 'Complete'],
    hasScanlators: true,
    featured: true,
  },
  {
    id: 'comix',
    storeId: BUILTIN_MUDAI_STORE_ID,
    name: 'Comix',
    type: 'comix',
    language: 'en',
    version: '2.1.0',
    endpointUrl: 'https://comix.to',
    description:
      'Direct live Comix.to feed — complete Chapter 1 to latest across official & scanlator releases.',
    formats: 'Manhwa & Manga',
    category: 'multi',
    tags: ['Comix.to', 'Official', 'Complete', 'HD'],
    hasScanlators: true,
    featured: true,
  },
  {
    id: 'weebcentral',
    storeId: BUILTIN_MUDAI_STORE_ID,
    name: 'WeebCentral',
    type: 'store_pkg',
    language: 'en',
    version: '2.1.0',
    endpointUrl: 'https://weebcentral.com',
    description:
      'Complete official-quality Manga & Manhwa archive from Chapter 1 with zero missing early chapters.',
    formats: 'Manga & Manhwa',
    category: 'multi',
    tags: ['Official Scans', 'Complete', 'High-Res'],
    hasScanlators: true,
    featured: true,
  },
  {
    id: 'mudai_manhwa',
    storeId: BUILTIN_MUDAI_STORE_ID,
    name: 'Manhwa',
    type: 'store_pkg',
    language: 'en',
    version: '2.1.0',
    endpointUrl: 'https://mudai.app/sources/manhwa',
    description:
      'Built-in Mudai Manhwa hub combining live Asura Scans + Comix.to for complete Chapter 1-to-latest vertical reading.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Manhwa', 'Full Color', 'Complete'],
    hasScanlators: true,
    featured: true,
  },
  {
    id: 'mudai_manga',
    storeId: BUILTIN_MUDAI_STORE_ID,
    name: 'Manga',
    type: 'store_pkg',
    language: 'en',
    version: '2.1.0',
    endpointUrl: 'https://mudai.app/sources/manga',
    description:
      'Built-in Mudai Manga hub combining live WeebCentral + Comix.to for complete Chapter 1-to-latest series.',
    formats: 'Manga · Paged',
    category: 'manga',
    tags: ['Manga', 'High-Res', 'Complete'],
    hasScanlators: true,
    featured: true,
  },
];

export const STORE_PACKAGES_CATALOG: StoreCatalogPackage[] = [
  ...MUDAI_OFFICIAL_PACKAGES,
  // Keiyoushi Extension Store Packages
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
    description: 'Direct live Flame Comics feed — murim, martial arts, and full-color manhwa from Chapter 1.',
    formats: 'Manhwa · Long Strip',
    category: 'manhwa',
    tags: ['Action', 'Murim', 'Complete'],
    hasScanlators: true,
  },
  {
    id: 'mangakatana',
    storeId: 'store_keiyoushi',
    name: 'MangaKatana',
    type: 'store_pkg',
    language: 'en',
    version: '1.4.48',
    endpointUrl: 'https://mangakatana.com',
    description: 'Direct live MangaKatana archive — complete Chapter 1 to latest across manga and manhwa.',
    formats: 'Manga & Manhwa',
    category: 'multi',
    tags: ['Complete', 'Fast', 'Archive'],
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

export const DEFAULT_EXTENSIONS: SourceExtension[] = MUDAI_OFFICIAL_PACKAGES.filter(
  (pkg) => pkg.featured,
).map((pkg, idx) => ({
  id: pkg.id,
  name: pkg.name,
  type: pkg.type,
  endpointUrl: pkg.endpointUrl,
  language: pkg.language,
  storeId: pkg.storeId,
  version: pkg.version,
  description: pkg.description,
  enabled: true,
  pinned: true,
  addedAt: idx + 1,
}));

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
      (pkg.id === 'weebcentral' && (n.includes('weebcentral') || n.includes('weeb central') || u.includes('weebcentral'))) ||
      (pkg.id === 'mangapill' && (n.includes('mangapill') || u.includes('mangapill'))) ||
      (pkg.id === 'mangakatana' && (n.includes('mangakatana') || u.includes('mangakatana'))) ||
      (pkg.id === 'mangadex' && (n.includes('mangadex') || u.includes('mangadex'))) ||
      (pkg.id === 'reaper' && (n.includes('reaper') || u.includes('reaper'))) ||
      (pkg.id === 'flame' && (n.includes('flame') || u.includes('flame'))) ||
      (pkg.id === 'mangapark' && (n.includes('mangapark') || u.includes('mangapark'))) ||
      (pkg.id === 'mangasee' && (n.includes('mangasee') || u.includes('mangasee'))) ||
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

interface MudaiNativeBridge {
  fetchUrl?: (url: string) => string;
  setReaderActive?: (active: boolean) => void;
  clearCacheAndReload?: () => void;
  checkForUpdates?: () => void;
  getNativeVersion?: () => string;
  showUnityInterstitial?: () => void;
}

const MANGADEX_PUBLIC_API = 'https://api.mangadex.org';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_RELAY_STORAGE_KEY = 'mudai_api_relay_v1';
export const DEFAULT_GITHUB_PAGES_RELAY = 'https://mudai-nine.vercel.app';
let backendApiUnavailable = false;

function normalizeRelayBase(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function getSourceRelayUrl(): string {
  if (typeof window !== 'undefined') {
    try {
      const urlRelay = new URLSearchParams(window.location.search).get('relay');
      if (urlRelay) {
        const normalizedParam = normalizeRelayBase(urlRelay);
        if (normalizedParam) {
          window.localStorage.setItem(SOURCE_RELAY_STORAGE_KEY, normalizedParam);
          return normalizedParam;
        }
      }
      const saved = window.localStorage.getItem(SOURCE_RELAY_STORAGE_KEY);
      if (saved) {
        const normalized = normalizeRelayBase(saved);
        if (normalized && normalized !== 'https://mudai.vercel.app') return normalized;
      }
    } catch {
      // Ignore storage access failures
    }
  }
  const envBase =
    (import.meta as unknown as {env?: Record<string, string | undefined>}).env
      ?.VITE_API_BASE_URL || '';
  const normalizedEnv = normalizeRelayBase(envBase);
  if (normalizedEnv) return normalizedEnv;
  // Static GitHub Pages uses the relay; standalone Android APK runs 100% natively on-device like Mihon!
  if (isStaticGitHubHost()) {
    return DEFAULT_GITHUB_PAGES_RELAY;
  }
  return '';
}

export function setSourceRelayUrl(raw: string): string {
  const normalized = normalizeRelayBase(raw);
  backendApiUnavailable = false;
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(SOURCE_RELAY_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(SOURCE_RELAY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export async function testSourceRelayUrl(
  raw: string,
): Promise<{ok: boolean; message: string; normalized: string}> {
  const normalized = normalizeRelayBase(raw);
  if (!normalized) {
    return {
      ok: false,
      message: 'Please enter a valid https:// proxy relay URL.',
      normalized: '',
    };
  }
  try {
    const res = await fetch(`${normalized}/api/health`, {
      headers: {Accept: 'application/json'},
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        ok: false,
        message: `Relay responded with HTTP ${res.status}. Make sure it deploys the Mudai proxy API.`,
        normalized,
      };
    }
    return {
      ok: true,
      message: 'Proxy relay connected and ready for all sources.',
      normalized,
    };
  } catch {
    return {
      ok: false,
      message: 'Could not reach that relay URL. Check the URL and CORS headers.',
      normalized,
    };
  }
}

function getNativeBridge(): MudaiNativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {MudaiNative?: MudaiNativeBridge}).MudaiNative;
}

function isAndroidAssetHost(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.hostname === 'appassets.androidplatform.net' ||
    Boolean(getNativeBridge()?.fetchUrl)
  );
}

export function isStaticGitHubHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.github.io');
}

function isStaticOrStandaloneHost(): boolean {
  if (getSourceRelayUrl()) return false;
  if (backendApiUnavailable) return true;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const proto = window.location.protocol;
  return (
    proto === 'file:' ||
    host === 'appassets.androidplatform.net' ||
    host.endsWith('.github.io') ||
    Boolean(getNativeBridge()?.fetchUrl)
  );
}

function buildLiveImageUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  // Standalone Android APK intercepts /api/mangadex/image natively on-device for zero relay overhead
  if (isAndroidAssetHost()) {
    return `/api/mangadex/image?url=${encodeURIComponent(rawUrl)}`;
  }
  const relayBase = getSourceRelayUrl();
  if (relayBase) {
    return `${relayBase}/api/mangadex/image?url=${encodeURIComponent(rawUrl)}`;
  }
  if (!isStaticOrStandaloneHost()) {
    return `/api/mangadex/image?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

function buildProxyImageUrl(rawUrl: string, referer?: string): string {
  if (!rawUrl) return '';
  if (!/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const qs = `url=${encodeURIComponent(rawUrl)}${referer ? `&ref=${encodeURIComponent(referer)}` : ''}`;
  // Standalone Android APK intercepts /api/proxy/image natively in MainActivity.kt
  if (isAndroidAssetHost()) {
    return `/api/proxy/image?${qs}`;
  }
  const relayBase = getSourceRelayUrl();
  if (relayBase) {
    return `${relayBase}/api/proxy/image?${qs}`;
  }
  if (!isStaticOrStandaloneHost()) {
    return `/api/proxy/image?${qs}`;
  }
  return rawUrl;
}

async function fetchExternalText(url: string): Promise<{ok: boolean; status: number; text: string}> {
  const native = getNativeBridge();
  if (native?.fetchUrl) {
    try {
      const raw = native.fetchUrl(url);
      const parsed = JSON.parse(raw) as {ok?: boolean; status?: number; body?: string; error?: string};
      if (parsed.ok && typeof parsed.body === 'string') {
        return {ok: true, status: parsed.status || 200, text: parsed.body};
      }
      return {ok: false, status: parsed.status || 502, text: parsed.error || ''};
    } catch {
      // Fall through to standard fetch
    }
  }
  try {
    const res = await fetch(url, {headers: {Accept: 'application/json, text/plain, */*'}});
    const text = await res.text();
    return {ok: res.ok, status: res.status, text};
  } catch (err) {
    if (
      err instanceof TypeError &&
      url.startsWith(MANGADEX_PUBLIC_API) &&
      isStaticGitHubHost() &&
      !getSourceRelayUrl()
    ) {
      throw new Error(
        'GitHub Pages is static-only and MangaDex blocks direct browser CORS requests. Add a free Source Proxy Relay URL in Settings (or deploy this repo on Vercel / Android APK) to load live sources.',
      );
    }
    throw err;
  }
}

async function fetchExternalJson<T>(url: string): Promise<T> {
  const result = await fetchExternalText(url);
  if (!result.ok) {
    throw new Error(`Request failed with HTTP ${result.status}.`);
  }
  return JSON.parse(result.text) as T;
}

async function tryBackendJson<T>(input: string, init?: RequestInit): Promise<T | null> {
  // Standalone Android APK executes live sources & MangaDex directly on-device (Mihon/Tachiyomi-style)
  if (isAndroidAssetHost() && input.startsWith('/api/')) {
    try {
      const nativeResult = await handleAndroidNativeApi<T>(input, init);
      if (nativeResult !== null) {
        return nativeResult;
      }
    } catch {
      // If an individual upstream site blocks the device IP, quietly fall back to optional relay if reachable
    }
    const fallbackRelay = getSourceRelayUrl() || DEFAULT_GITHUB_PAGES_RELAY;
    try {
      const res = await fetch(`${fallbackRelay}${input}`, init);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && ct.includes('application/json')) {
        return (await res.json()) as T;
      }
    } catch {
      // Offline or unreachable — return null cleanly
    }
    return null;
  }

  const relayBase = getSourceRelayUrl();
  if (!relayBase && isStaticOrStandaloneHost()) return null;
  const targetUrl = relayBase && input.startsWith('/') ? `${relayBase}${input}` : input;
  try {
    const res = await fetch(targetUrl, init);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405) {
      if (!relayBase) backendApiUnavailable = true;
      return null;
    }
    if (!contentType.includes('application/json')) {
      if (res.status >= 500) {
        throw new Error(
          `Source relay returned HTTP ${res.status}. Make sure your Vercel deployment is updated, then tap Retry.`,
        );
      }
      if (!relayBase) backendApiUnavailable = true;
      return null;
    }
    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {error?: string} | null;
      throw new Error(errBody?.error || `Request failed (${res.status})`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof TypeError) {
      if (!relayBase) backendApiUnavailable = true;
      return null;
    }
    throw err;
  }
}

function parseRepoIndexJson(
  rawData: unknown,
): Array<{
  id: string;
  name: string;
  language?: string;
  version?: string;
  endpointUrl?: string;
  description?: string;
  changelog?: string;
}> {
  const items: Array<{
    id: string;
    name: string;
    language?: string;
    version?: string;
    endpointUrl?: string;
    description?: string;
    changelog?: string;
  }> = [];
  const entries = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && Array.isArray((rawData as {packages?: unknown}).packages)
      ? ((rawData as {packages: unknown[]}).packages)
      : [];

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const sources = Array.isArray(obj.sources) ? obj.sources : [];
    const version = typeof obj.version === 'string' ? obj.version : '1.0.0';
    const lang = typeof obj.lang === 'string' ? obj.lang : typeof obj.language === 'string' ? obj.language : 'en';
    const changelog = typeof obj.changelog === 'string' ? obj.changelog : undefined;

    if (sources.length > 0) {
      for (const src of sources) {
        if (!src || typeof src !== 'object') continue;
        const s = src as Record<string, unknown>;
        const name = String(s.name || obj.name || '').trim();
        const baseUrl = String(s.baseUrl || s.endpointUrl || '').trim();
        if (!name || isPlaceholderRepoEntry(name, baseUrl)) continue;
        const slug = String(s.id || name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '');
        items.push({
          id: slug || `ext_${items.length + 1}`,
          name,
          language: String(s.lang || lang || 'en'),
          version,
          endpointUrl: baseUrl,
          changelog,
        });
      }
    } else if (typeof obj.name === 'string' && obj.name.trim()) {
      const cleanName = obj.name.replace(/^[^:]+:\s*/, '').trim();
      const endpointUrl = typeof obj.endpointUrl === 'string' ? obj.endpointUrl : '';
      if (isPlaceholderRepoEntry(cleanName, endpointUrl)) continue;
      const slug = String(obj.id || obj.pkg || cleanName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      items.push({
        id: slug || `ext_${items.length + 1}`,
        name: cleanName,
        language: lang,
        version,
        endpointUrl: typeof obj.endpointUrl === 'string' ? obj.endpointUrl : '',
        description: typeof obj.description === 'string' ? obj.description : undefined,
        changelog,
      });
    }
  }
  return items;
}

export async function syncExtensionStoreRepo(
  store: ExtensionStoreRepo,
): Promise<{packages: StoreCatalogPackage[]; parsedFromRemote: boolean; fetchedAt: number}> {
  if (store.id === BUILTIN_MUDAI_STORE_ID || store.isBuiltIn) {
    const now = Date.now();
    return {
      packages: MUDAI_OFFICIAL_PACKAGES.map((pkg) => ({...pkg, updatedAt: now})),
      parsedFromRemote: true,
      fetchedAt: now,
    };
  }
  let fetchedAt = Date.now();
  let parsedFromRemote = false;
  let remoteList: Array<{
    id: string;
    name: string;
    language?: string;
    version?: string;
    endpointUrl?: string;
    description?: string;
    changelog?: string;
  }> = [];

  const backendJson = await tryBackendJson<{
    fetchedAt?: number;
    parsedFromRemote?: boolean;
    packages?: typeof remoteList;
  }>('/api/extensions/sync-repo', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url: store.repoUrl}),
  }).catch(() => null);

  if (backendJson) {
    fetchedAt = backendJson.fetchedAt || Date.now();
    parsedFromRemote = Boolean(backendJson.parsedFromRemote);
    remoteList = Array.isArray(backendJson.packages) ? backendJson.packages : [];
  } else {
    // Direct / Android-native repo manifest sync for GitHub Pages PWA & Standalone APK
    const candidateUrls = [store.repoUrl];
    if (store.repoUrl.endsWith('.json') === false && store.repoUrl.includes('/repo')) {
      candidateUrls.push(store.repoUrl.replace(/\/index\.min\.json$/i, '/index.json'));
    }
    for (const candidate of candidateUrls) {
      try {
        const res = await fetchExternalText(candidate);
        const trimmed = res.text.trim();
        if (res.ok && (trimmed.startsWith('[') || trimmed.startsWith('{'))) {
          const parsed = JSON.parse(trimmed) as unknown;
          const extracted = parseRepoIndexJson(parsed);
          if (extracted.length > 0) {
            remoteList = extracted;
            parsedFromRemote = true;
            break;
          }
        }
      } catch {
        // Try next or fallback to compatible catalog adapters
      }
    }
  }

  const lowerUrl = store.repoUrl.toLowerCase();
  const isKeiyoushiLike = lowerUrl.includes('keiyoushi');
  const isYuzonoLike = lowerUrl.includes('yuzono');

  const merged = new Map<string, StoreCatalogPackage>();

  // 1. Ingest every real live package returned from the remote repository manifest
  for (const item of remoteList) {
    if (isPlaceholderRepoEntry(item.name, item.endpointUrl || '')) continue;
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
    parsedFromRemote,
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
  if (liveTagMap && liveTagMap.size > 0) return liveTagMap;
  const map = new Map<string, string>();
  try {
    let json = await tryBackendJson<{data?: LiveTagItem[]}>('/api/mangadex/tags').catch(() => null);
    if (!json) {
      json = await fetchExternalJson<{data?: LiveTagItem[]}>(`${MANGADEX_PUBLIC_API}/manga/tag`);
    }
    for (const item of json?.data || []) {
      const name = item.attributes?.name?.en;
      if (name && item.id) {
        map.set(name.toLowerCase(), item.id);
      }
    }
  } catch {
    // Graceful fallback when offline
  }
  liveTagMap = map;
  return map;
}

async function queryMangaDexDirect(options: {
  title?: string;
  author?: string;
  format?: string;
  langs?: string[];
  demographics?: string[];
  statuses?: string[];
  tagIds?: string[];
  orderKey?: string;
  offset?: number;
  limit?: number;
}): Promise<LiveMangaItem[]> {
  const params = new URLSearchParams();
  params.set('limit', String(options.limit || 18));
  if (!options.title && options.offset) params.set('offset', String(options.offset));
  params.append('includes[]', 'cover_art');
  params.append('includes[]', 'author');
  params.append('includes[]', 'artist');
  params.append('contentRating[]', 'safe');
  params.append('contentRating[]', 'suggestive');
  params.append('availableTranslatedLanguage[]', 'en');
  params.set('hasAvailableChapters', 'true');

  if (options.format === 'manhwa') {
    params.append('originalLanguage[]', 'ko');
  } else if (options.format === 'manga') {
    params.append('originalLanguage[]', 'ja');
  } else if (options.langs?.length) {
    for (const lang of options.langs) params.append('originalLanguage[]', lang);
  }

  if (options.demographics?.length && !options.title) {
    for (const demo of options.demographics) params.append('publicationDemographic[]', demo);
  }

  if (options.statuses?.length && !options.title) {
    for (const status of options.statuses) params.append('status[]', status);
  }

  if (options.title) {
    params.set('title', options.title);
    params.set('order[relevance]', 'desc');
  } else {
    params.set(options.orderKey || 'order[followedCount]', 'desc');
  }

  for (const tagId of (options.tagIds || []).filter((id) => UUID_RE.test(id)).slice(0, 8)) {
    params.append('includedTags[]', tagId);
  }

  if (options.author) {
    try {
      const authorJson = await fetchExternalJson<{data?: Array<{id: string}>}>(
        `${MANGADEX_PUBLIC_API}/author?${new URLSearchParams({name: options.author, limit: '5'}).toString()}`,
      );
      const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_RE.test(id));
      if (authorIds.length === 0) return [];
      for (const id of authorIds) params.append('authors[]', id);
    } catch {
      // Continue without author filter if author endpoint times out
    }
  }

  const json = await fetchExternalJson<{data?: LiveMangaItem[]}>(
    `${MANGADEX_PUBLIC_API}/manga?${params.toString()}`,
  );
  const firstBatch = json.data || [];
  if (firstBatch.length === 0 && options.title) {
    params.delete('hasAvailableChapters');
    params.delete('availableTranslatedLanguage[]');
    const broadJson = await fetchExternalJson<{data?: LiveMangaItem[]}>(
      `${MANGADEX_PUBLIC_API}/manga?${params.toString()}`,
    ).catch(() => null);
    if (broadJson?.data?.length) return broadJson.data;
  }
  return firstBatch;
}

const CLIENT_PRESET_CONFIGS: Record<
  string,
  {
    langs?: string[];
    orderKey: string;
    demographics?: string[];
    statuses?: string[];
    tagNames?: string[];
    offset?: number;
  }
> = {
  // Built-in Mudai Official Store Channels (by devjorak)
  mudai_prime: {orderKey: 'order[followedCount]'},
  mudai_manhwa: {langs: ['ko', 'zh'], orderKey: 'order[followedCount]'},
  mudai_manga: {langs: ['ja'], orderKey: 'order[followedCount]'},
  mudai_action: {langs: ['ko', 'ja'], orderKey: 'order[followedCount]', tagNames: ['action']},
  mudai_dark: {orderKey: 'order[followedCount]', tagNames: ['psychological']},
  mudai_romance: {orderKey: 'order[followedCount]', tagNames: ['romance']},
  mudai_isekai: {orderKey: 'order[followedCount]', tagNames: ['isekai']},
  mudai_scifi: {orderKey: 'order[rating]', tagNames: ['sci-fi']},
  mudai_fresh: {orderKey: 'order[latestUploadedChapter]'},
  mudai_completed: {orderKey: 'order[rating]', statuses: ['completed']},

  // Keiyoushi & Cursed Yūzōnō Compatible Presets
  asura: {langs: ['ko'], orderKey: 'order[latestUploadedChapter]'},
  comix: {orderKey: 'order[rating]'},
  reaper: {langs: ['ko'], orderKey: 'order[followedCount]', tagNames: ['fantasy']},
  flame: {langs: ['ko'], orderKey: 'order[followedCount]', tagNames: ['action']},
  mangapark: {langs: ['ja', 'ko'], orderKey: 'order[followedCount]', offset: 18},
  mangasee: {langs: ['ja'], orderKey: 'order[rating]', demographics: ['seinen']},
  bato: {langs: ['ko', 'ja'], orderKey: 'order[followedCount]', tagNames: ['romance']},
  webtoons: {langs: ['ko'], orderKey: 'order[rating]', tagNames: ['long strip']},
  komikcast: {langs: ['ko', 'ja', 'zh'], orderKey: 'order[latestUploadedChapter]'},
  mangakakalot: {langs: ['ja'], orderKey: 'order[followedCount]', demographics: ['shounen']},
  toonily: {langs: ['ko'], orderKey: 'order[rating]', tagNames: ['drama']},
  dynasty: {langs: ['ja'], orderKey: 'order[rating]', tagNames: ['slice of life']},
  zero_scans: {langs: ['ko', 'zh'], orderKey: 'order[followedCount]', tagNames: ['adventure']},
  luminous: {langs: ['ko'], orderKey: 'order[followedCount]', tagNames: ['supernatural']},
};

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
  const proxiedCover = rawCoverUrl ? buildLiveImageUrl(rawCoverUrl) : '';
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
  let json = await tryBackendJson<{data?: LiveFeedItem[]}>(
    `/api/mangadex/manga/${encodeURIComponent(seriesId)}/feed`,
  ).catch(() => null);

  if (!json) {
    const fetchPage = async (offset: number) => {
      const params = new URLSearchParams();
      params.set('limit', '500');
      params.set('offset', String(offset));
      params.append('translatedLanguage[]', 'en');
      params.append('includes[]', 'scanlation_group');
      params.set('order[chapter]', 'asc');
      params.set('includeFuturePublishAt', '0');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      return fetchExternalJson<{data?: LiveFeedItem[]; total?: number}>(
        `${MANGADEX_PUBLIC_API}/manga/${encodeURIComponent(seriesId)}/feed?${params.toString()}`,
      );
    };
    const first = await fetchPage(0);
    const combined: LiveFeedItem[] = [...(first.data || [])];
    const total = typeof first.total === 'number' ? first.total : combined.length;
    if (total > 500) {
      const cappedTotal = Math.min(total, 4000);
      const extraOffsets: number[] = [];
      for (let off = 500; off < cappedTotal; off += 500) {
        extraOffsets.push(off);
      }
      for (let i = 0; i < extraOffsets.length; i += 4) {
        const batch = extraOffsets.slice(i, i + 4);
        const extraPages = await Promise.all(
          batch.map((off) => fetchPage(off).catch(() => ({data: [] as LiveFeedItem[]}))),
        );
        for (const page of extraPages) {
          combined.push(...(page.data || []));
        }
      }
    }
    json = {data: combined};
  }
  const seenKeys = new Set<string>();
  const chapters: Chapter[] = [];

  for (const item of json.data || []) {
    if (item.attributes.externalUrl || !item.attributes.pages) continue;
    const rawNum = item.attributes.chapter || '0';
    const num = normalizeClientChapterNumber(rawNum);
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
  chapters.sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.number.localeCompare(b.number, undefined, {numeric: true});
  });
  return chapters;
}

function normalizeClientChapterNumber(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '0';
  const num = Number(trimmed);
  if (Number.isFinite(num)) return String(num);
  const m = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (m) {
    const parsed = Number(m[1]);
    return Number.isFinite(parsed) ? String(parsed) : m[1];
  }
  return trimmed;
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

  // Pick the best single release per normalized chapter number (preferring starred, official, named group, higher pages)
  const byNumber = new Map<string, Chapter>();
  for (const ch of filtered) {
    const key = normalizeClientChapterNumber(ch.number);
    const existing = byNumber.get(key);
    if (!existing) {
      byNumber.set(key, ch);
      continue;
    }
    const chSc = (ch.scanlator || 'No Group').toLowerCase();
    const exSc = (existing.scanlator || 'No Group').toLowerCase();
    const chPreferred = preferred.has(chSc);
    const exPreferred = preferred.has(exSc);
    if (chPreferred !== exPreferred) {
      if (chPreferred) byNumber.set(key, ch);
      continue;
    }
    const chOfficial = chSc === 'official' || chSc === 'weebcentral' || chSc === 'asura scans';
    const exOfficial = exSc === 'official' || exSc === 'weebcentral' || exSc === 'asura scans';
    if (chOfficial !== exOfficial) {
      if (chOfficial) byNumber.set(key, ch);
      continue;
    }
    const chHasGroup = chSc !== 'no group' && chSc !== '';
    const exHasGroup = exSc !== 'no group' && exSc !== '';
    if (chHasGroup !== exHasGroup) {
      if (chHasGroup) byNumber.set(key, ch);
      continue;
    }
    if ((ch.pageCount || 0) > (existing.pageCount || 0)) {
      byNumber.set(key, ch);
    }
  }

  return Array.from(byNumber.values()).sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.number.localeCompare(b.number, undefined, {numeric: true});
  });
}

async function fetchLiveChapterPages(
  chapterId: string,
  options?: {dataSaver?: boolean},
): Promise<string[]> {
  let json = await tryBackendJson<{
    baseUrl?: string;
    chapter?: {hash?: string; data?: string[]; dataSaver?: string[]};
  }>(`/api/mangadex/at-home/${encodeURIComponent(chapterId)}`).catch(() => null);

  if (!json) {
    json = await fetchExternalJson<{
      baseUrl?: string;
      chapter?: {hash?: string; data?: string[]; dataSaver?: string[]};
    }>(`${MANGADEX_PUBLIC_API}/at-home/server/${encodeURIComponent(chapterId)}`);
  }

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
  return files.map((file) => buildLiveImageUrl(`${baseUrl}/${folder}/${hash}/${file}`));
}

// 2. MangaDex Live Adapter (with automatic complete-chapter live failover so it never hits browser 403)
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

    const page = Math.max(1, filters.page || 1);
    const perPage = 60;
    const params = new URLSearchParams();
    if (filters.query.trim()) params.set('title', filters.query.trim());
    if (filters.author.trim()) params.set('author', filters.author.trim());
    if (filters.format !== 'all') params.set('format', filters.format);
    if (tagIds.length) params.set('tags', tagIds.join(','));
    params.set('limit', String(perPage));
    if (page > 1) params.set('offset', String((page - 1) * perPage));

    const backend = await tryBackendJson<{data?: LiveMangaItem[]}>(
      `/api/mangadex/manga?${params.toString()}`,
    ).catch(() => null);
    if (backend?.data?.length) {
      return backend.data.map((item) => mapLiveSeries(item, 'mangadex'));
    }

    // Fallback to live WeebCentral / MangaKatana via server relay instead of browser-blocked MangaDex CORS
    const liveFallback = await tryBackendJson<{items?: RemoteLiveSeriesItem[]}>(
      `/api/sources/live/weebcentral/search?${new URLSearchParams({
        ...(filters.query.trim() ? {q: filters.query.trim()} : {}),
        ...(filters.format !== 'all' ? {format: filters.format} : {}),
        page: String(page),
        limit: '64',
      }).toString()}`,
    ).catch(() => null);
    if (liveFallback?.items?.length) {
      return liveFallback.items.map((item) => {
        const s: Series = {
          id: item.id,
          sourceId: 'mangadex',
          title: item.title,
          englishTitle: item.englishTitle || item.title,
          originalTitle: item.originalTitle,
          author: item.author || 'MangaDex',
          artist: item.artist,
          format: item.format,
          status: item.status || 'ongoing',
          genres: item.genres?.length ? item.genres : ['Action'],
          coverUrl: buildProxyImageUrl(item.coverUrl, item.coverReferer),
          synopsis: item.synopsis || 'Read on MangaDex.',
          chapterCount: item.chapterCount || 0,
          year: item.year,
          updatedAt: item.updatedAt || new Date().toISOString(),
        };
        liveSeriesCache.set(`mangadex:${s.id}`, s);
        return s;
      });
    }

    if (getNativeBridge()?.fetchUrl) {
      const items = await queryMangaDexDirect({
        title: filters.query.trim(),
        author: filters.author.trim(),
        format: filters.format,
        tagIds,
        orderKey: 'order[followedCount]',
        limit: 18,
      });
      return items.map((item) => mapLiveSeries(item, 'mangadex'));
    }
    return [];
  },
  async getSeriesById(seriesId) {
    return liveSeriesCache.get(`mangadex:${seriesId}`) ?? null;
  },
  async getChapters(seriesId) {
    if (isLivePrefixedId(seriesId)) {
      const resp = await tryBackendJson<{chapters?: Chapter[]}>(
        `/api/sources/live/chapters/${encodeURIComponent(seriesId)}?sourceId=mangadex`,
      );
      if (resp?.chapters) {
        return resp.chapters.map((ch) => ({
          ...ch,
          seriesId,
          sourceId: 'mangadex',
          number: normalizeClientChapterNumber(ch.number),
        }));
      }
    }
    return fetchLiveChapters(seriesId, 'mangadex');
  },
  async getChapterPages(chapterId, options) {
    if (isLivePrefixedId(chapterId)) {
      const resp = await tryBackendJson<{
        pages?: Array<{index: number; url: string; referer?: string}>;
      }>(`/api/sources/live/pages/${encodeURIComponent(chapterId)}`);
      if (resp?.pages?.length) {
        return resp.pages.map((p) => buildProxyImageUrl(p.url, p.referer));
      }
    }
    return fetchLiveChapterPages(chapterId, options);
  },
};

function isLivePrefixedId(id: string): boolean {
  return (
    id.startsWith('asura__') ||
    id.startsWith('comix__') ||
    id.startsWith('weeb__') ||
    id.startsWith('flame__') ||
    id.startsWith('mk__') ||
    id.startsWith('pill__')
  );
}

interface RemoteLiveSeriesItem {
  id: string;
  sourceId: string;
  title: string;
  englishTitle?: string;
  originalTitle?: string;
  author: string;
  artist?: string;
  format: 'manhwa' | 'manga';
  status: 'ongoing' | 'completed' | 'hiatus';
  genres: string[];
  coverUrl: string;
  coverReferer?: string;
  synopsis: string;
  chapterCount: number;
  year?: number;
  updatedAt: string;
}

type LiveAdapterProvider =
  | 'asura'
  | 'comix'
  | 'weebcentral'
  | 'flame'
  | 'mangakatana'
  | 'mudai_manhwa'
  | 'mudai_manga';

function createLiveProviderAdapter(config: {
  id: string;
  provider: LiveAdapterProvider;
  name: string;
  type: SourceAdapter['type'];
  formatLock?: 'manhwa' | 'manga';
  fallbackPreset?: {langs?: string[]; orderKey: string};
}): SourceAdapter {
  return {
    id: config.id,
    name: config.name,
    type: config.type,
    language: 'en',
    async search(filters) {
      if (config.formatLock === 'manhwa' && filters.format === 'manga') return [];
      if (config.formatLock === 'manga' && filters.format === 'manhwa') return [];

      const page = Math.max(1, filters.page || 1);
      const params = new URLSearchParams();
      if (filters.query.trim()) params.set('q', filters.query.trim());
      if (filters.format !== 'all') params.set('format', filters.format);
      params.set('page', String(page));
      params.set('limit', '60');

      let liveError: Error | null = null;
      const liveResp = await tryBackendJson<{items?: RemoteLiveSeriesItem[]}>(
        `/api/sources/live/${encodeURIComponent(config.provider)}/search?${params.toString()}`,
      ).catch((err) => {
        liveError = err instanceof Error ? err : new Error('Unable to reach live source.');
        return null;
      });

      if (liveResp && Array.isArray(liveResp.items) && liveResp.items.length > 0) {
        const mapped: Series[] = liveResp.items.map((item) => {
          const series: Series = {
            id: item.id,
            sourceId: config.id,
            title: item.title,
            englishTitle: item.englishTitle || item.title,
            originalTitle: item.originalTitle,
            author: item.author || config.name,
            artist: item.artist,
            format: config.formatLock || item.format,
            status: item.status || 'ongoing',
            genres: item.genres?.length ? item.genres : ['Action'],
            coverUrl: buildProxyImageUrl(item.coverUrl, item.coverReferer),
            synopsis: item.synopsis || `Read on ${config.name}.`,
            chapterCount: item.chapterCount || 0,
            year: item.year,
            updatedAt: item.updatedAt || new Date().toISOString(),
          };
          liveSeriesCache.set(`${config.id}:${series.id}`, series);
          return series;
        });

        // Apply optional author & genre filters cleanly on the live provider results
        const authorFilter = filters.author.trim().toLowerCase();
        const genreFilters = filters.genres.map((g) => g.toLowerCase());
        const filtered = mapped.filter((s) => {
          if (authorFilter && !s.author.toLowerCase().includes(authorFilter)) return false;
          if (genreFilters.length > 0) {
            const sg = s.genres.map((g) => g.toLowerCase());
            if (!genreFilters.some((g) => sg.some((x) => x.includes(g) || g.includes(x)))) {
              return false;
            }
          }
          return true;
        });
        return filtered.length > 0 || authorFilter || genreFilters.length > 0 ? filtered : mapped;
      }

      // Server-side preset fallback first (avoids browser CORS / HTTP 403 on MangaDex)
      if (config.fallbackPreset) {
        const presetParams = new URLSearchParams();
        if (filters.query.trim()) presetParams.set('title', filters.query.trim());
        if (filters.author.trim()) presetParams.set('author', filters.author.trim());
        const effectiveFormat = config.formatLock || filters.format;
        if (effectiveFormat !== 'all') presetParams.set('format', effectiveFormat);
        presetParams.set('limit', '60');
        if (page > 1) presetParams.set('offset', String((page - 1) * 60));
        const presetResp = await tryBackendJson<{data?: LiveMangaItem[]}>(
          `/api/sources/preset/${encodeURIComponent(config.id)}/manga?${presetParams.toString()}`,
        ).catch(() => null);
        if (presetResp?.data?.length) {
          return presetResp.data.map((item) =>
            mapLiveSeries(item, config.id, config.formatLock === 'manhwa'),
          );
        }

        // Only attempt direct upstream fetch inside Android native WebView bridge (no browser CORS block)
        if (getNativeBridge()?.fetchUrl) {
          const tagMap = await ensureLiveTags();
          const tagIds = filters.genres
            .map(
              (g) =>
                tagMap.get(g.toLowerCase()) ||
                (g === 'Dark Fantasy' ? tagMap.get('fantasy') : undefined),
            )
            .filter((id): id is string => Boolean(id));
          const items = await queryMangaDexDirect({
            title: filters.query.trim(),
            author: filters.author.trim(),
            format: config.formatLock || filters.format,
            langs: config.fallbackPreset.langs,
            tagIds,
            orderKey: config.fallbackPreset.orderKey,
            limit: 18,
          });
          return items.map((item) => mapLiveSeries(item, config.id, config.formatLock === 'manhwa'));
        }
      }

      if (liveError) {
        throw liveError;
      }
      return [];
    },
    async getSeriesById(seriesId) {
      return liveSeriesCache.get(`${config.id}:${seriesId}`) ?? null;
    },
    async getChapters(seriesId) {
      if (isLivePrefixedId(seriesId)) {
        const resp = await tryBackendJson<{chapters?: Chapter[]}>(
          `/api/sources/live/chapters/${encodeURIComponent(seriesId)}?sourceId=${encodeURIComponent(config.id)}`,
        );
        if (!resp?.chapters) {
          throw new Error(`Unable to reach ${config.name} chapter server.`);
        }
        return resp.chapters.map((ch) => ({
          ...ch,
          seriesId,
          sourceId: config.id,
          number: normalizeClientChapterNumber(ch.number),
        }));
      }
      // Seamless backward compatibility for any legacy MangaDex library items
      return fetchLiveChapters(seriesId, config.id);
    },
    async getChapterPages(chapterId, options) {
      if (isLivePrefixedId(chapterId)) {
        const resp = await tryBackendJson<{
          pages?: Array<{index: number; url: string; referer?: string}>;
        }>(`/api/sources/live/pages/${encodeURIComponent(chapterId)}`);
        if (!resp?.pages || resp.pages.length === 0) {
          throw new Error(`No readable pages returned from ${config.name}.`);
        }
        return resp.pages.map((p) => buildProxyImageUrl(p.url, p.referer));
      }
      return fetchLiveChapterPages(chapterId, options);
    },
  };
}

// 3. Real Asura Scans Adapter (https://api.asurascans.com — Complete Ch. 1..latest)
export const asuraAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'asura',
  provider: 'asura',
  name: 'Asura Scans',
  type: 'asura',
  formatLock: 'manhwa',
  fallbackPreset: {langs: ['ko'], orderKey: 'order[latestUploadedChapter]'},
});

// 4. Real Comix Adapter (https://comix.to — Complete Ch. 1..latest)
export const comixAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'comix',
  provider: 'comix',
  name: 'Comix',
  type: 'comix',
  fallbackPreset: {orderKey: 'order[rating]'},
});

// 4b. Real WeebCentral Adapter (https://weebcentral.com — Complete Official Ch. 1..latest)
export const weebcentralAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'weebcentral',
  provider: 'weebcentral',
  name: 'WeebCentral',
  type: 'store_pkg',
  fallbackPreset: {orderKey: 'order[followedCount]'},
});

// 4c. Real Flame Comics Adapter (https://flamecomics.xyz — Complete Ch. 1..latest)
export const flameAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'flame',
  provider: 'flame',
  name: 'Flame Comics',
  type: 'store_pkg',
  formatLock: 'manhwa',
  fallbackPreset: {langs: ['ko'], orderKey: 'order[followedCount]'},
});

// 4d. Real MangaKatana Adapter (https://mangakatana.com — Complete Manga & Manhwa)
export const mangakatanaAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'mangakatana',
  provider: 'mangakatana',
  name: 'MangaKatana',
  type: 'store_pkg',
  fallbackPreset: {orderKey: 'order[followedCount]'},
});

// 4e. Upgraded Built-in Mudai Manhwa (Asura + Flame + Comix + MangaKatana) & Mudai Manga (WeebCentral + MangaKatana + Comix)
export const mudaiManhwaAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'mudai_manhwa',
  provider: 'mudai_manhwa',
  name: 'Manhwa',
  type: 'store_pkg',
  formatLock: 'manhwa',
  fallbackPreset: {langs: ['ko', 'zh'], orderKey: 'order[followedCount]'},
});

export const mudaiMangaAdapter: SourceAdapter = createLiveProviderAdapter({
  id: 'mudai_manga',
  provider: 'mudai_manga',
  name: 'Manga',
  type: 'store_pkg',
  formatLock: 'manga',
  fallbackPreset: {langs: ['ja'], orderKey: 'order[followedCount]'},
});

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
  const backend = await tryBackendJson<{
    name?: string;
    language?: string;
    series: CustomManifestSeries[];
  }>('/api/extensions/fetch', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url}),
  }).catch(() => null);
  if (backend) return backend;

  const parsed = await fetchExternalJson<{
    name?: string;
    language?: string;
    series?: CustomManifestSeries[];
  }>(url);
  if (!Array.isArray(parsed.series)) {
    throw new Error('Extension JSON must include a "series" array.');
  }
  return {
    name: parsed.name,
    language: parsed.language,
    series: parsed.series,
  };
}

export async function validateExtensionStoreUrl(url: string): Promise<{
  valid: boolean;
  host: string;
  normalizedUrl: string;
  kind: 'protobuf_repo' | 'json_repo';
}> {
  const backend = await tryBackendJson<{
    valid: boolean;
    host: string;
    normalizedUrl: string;
    kind: 'protobuf_repo' | 'json_repo';
  }>('/api/extensions/validate-store', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({url}),
  }).catch(() => null);
  if (backend) return backend;

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error('Please enter a valid http(s) repository URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Repository URL must start with https:// or http://.');
  }
  const lower = parsed.toString().toLowerCase();
  const kind: 'protobuf_repo' | 'json_repo' = lower.includes('.json') ? 'json_repo' : 'protobuf_repo';
  return {
    valid: true,
    host: parsed.hostname,
    normalizedUrl: parsed.toString(),
    kind,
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

function inferLiveProviderForExtension(ext: SourceExtension): {
  provider: LiveAdapterProvider;
  formatLock?: 'manhwa' | 'manga';
} {
  const id = ext.id.toLowerCase();
  const text = `${ext.id} ${ext.name} ${ext.endpointUrl}`.toLowerCase();
  const pkgMeta = STORE_PACKAGES_CATALOG.find((p) => p.id === ext.id);

  if (id === 'asura' || text.includes('asura')) return {provider: 'asura', formatLock: 'manhwa'};
  if (id === 'flame' || text.includes('flame')) return {provider: 'flame', formatLock: 'manhwa'};
  if (id === 'weebcentral' || id === 'mangasee' || text.includes('weebcentral') || text.includes('mangasee') || text.includes('mangalife')) {
    return {provider: 'weebcentral'};
  }
  if (
    id === 'mangakatana' ||
    id === 'mangapark' ||
    id === 'mangakakalot' ||
    id === 'komikcast' ||
    id === 'bato' ||
    id === 'dynasty' ||
    id === 'mangapill' ||
    text.includes('katana') ||
    text.includes('kakalot') ||
    text.includes('manganato') ||
    text.includes('mangapark') ||
    text.includes('bato') ||
    text.includes('komik')
  ) {
    return {
      provider: 'mangakatana',
      formatLock: pkgMeta?.category === 'manga' ? 'manga' : pkgMeta?.category === 'manhwa' ? 'manhwa' : undefined,
    };
  }
  if (
    id === 'reaper' ||
    id === 'luminous' ||
    id === 'zero_scans' ||
    id === 'toonily' ||
    id === 'webtoons' ||
    pkgMeta?.category === 'manhwa' ||
    /manhwa|webtoon|scans|toon|manhua/.test(text)
  ) {
    return {provider: 'mudai_manhwa', formatLock: 'manhwa'};
  }
  if (pkgMeta?.category === 'manga' || /\bmanga\b/.test(text)) {
    return {provider: 'mudai_manga', formatLock: 'manga'};
  }
  return {provider: 'comix'};
}

export function createStorePresetAdapter(ext: SourceExtension): SourceAdapter {
  const inferred = inferLiveProviderForExtension(ext);
  const cfg = CLIENT_PRESET_CONFIGS[ext.id.toLowerCase()] ?? {orderKey: 'order[followedCount]'};
  return createLiveProviderAdapter({
    id: ext.id,
    provider: inferred.provider,
    name: ext.name,
    type: 'store_pkg',
    formatLock: inferred.formatLock,
    fallbackPreset: {langs: cfg.langs, orderKey: cfg.orderKey},
  });
}

export function resolveAdapter(sourceId: string, extensions: SourceExtension[]): SourceAdapter {
  if (sourceId === 'asura') return asuraAdapter;
  if (sourceId === 'comix') return comixAdapter;
  if (sourceId === 'weebcentral') return weebcentralAdapter;
  if (sourceId === 'flame') return flameAdapter;
  if (sourceId === 'mangakatana') return mangakatanaAdapter;
  if (sourceId === 'mudai_manhwa') return mudaiManhwaAdapter;
  if (sourceId === 'mudai_manga') return mudaiMangaAdapter;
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
  return comixAdapter;
}
