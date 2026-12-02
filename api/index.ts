import type {IncomingMessage, ServerResponse} from 'node:http';
import vm from 'node:vm';

const MANGADEX_API = 'https://api.mangadex.org';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_HOST_RE = /^(uploads\.mangadex\.org|[a-z0-9-]+\.mangadex\.network)$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_.\-]{1,128}$/;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

type LiveProviderId =
  | 'asura'
  | 'comix'
  | 'weebcentral'
  | 'flame'
  | 'mangakatana'
  | 'mudai_manhwa'
  | 'mudai_manga';

interface LiveSeriesItem {
  id: string;
  sourceId: string;
  provider: 'asura' | 'comix' | 'weebcentral' | 'flame' | 'mangakatana';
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

interface LiveChapterItem {
  id: string;
  seriesId: string;
  sourceId: string;
  number: string;
  title: string;
  publishedAt: string;
  pageCount: number;
  language: string;
  scanlator: string;
  isOfficial?: boolean;
}

interface LivePageItem {
  index: number;
  url: string;
  referer: string;
}

const LIVE_PROVIDERS = new Set<LiveProviderId>([
  'asura',
  'comix',
  'weebcentral',
  'flame',
  'mangakatana',
  'mudai_manhwa',
  'mudai_manga',
]);

// ============================================================================
// SELF-CONTAINED LIVE SOURCES ENGINE (Zero relative imports for Vercel ESM)
// ============================================================================

function isSafeId(raw: string): boolean {
  return Boolean(raw && SAFE_ID_RE.test(raw));
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripHtml(raw: string | null | undefined): string {
  if (!raw) return '';
  return decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function normalizeStatus(raw: string | undefined): 'ongoing' | 'completed' | 'hiatus' {
  const s = (raw || '').toLowerCase();
  if (s.includes('complet') || s.includes('finish') || s.includes('end')) return 'completed';
  if (s.includes('hiatus') || s.includes('pause') || s.includes('cancel') || s.includes('drop')) {
    return 'hiatus';
  }
  return 'ongoing';
}

function normalizeFormat(raw: string | undefined, fallback: 'manhwa' | 'manga' = 'manhwa'): 'manhwa' | 'manga' {
  const s = (raw || '').toLowerCase();
  if (s.includes('manga') || s === 'jp' || s === 'ja') return 'manga';
  if (s.includes('manhwa') || s.includes('manhua') || s.includes('webtoon') || s === 'ko' || s === 'kr' || s === 'zh') {
    return 'manhwa';
  }
  return fallback;
}

function normalizeChapterNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0';
  const s = String(raw).trim();
  if (!s) return '0';
  const num = Number(s);
  if (Number.isFinite(num)) return String(num);
  const m = s.match(/(\d+(?:\.\d+)?)/);
  if (m) {
    const parsed = Number(m[1]);
    return Number.isFinite(parsed) ? String(parsed) : m[1];
  }
  return s;
}

function encodeChapterNumToken(numStr: string): string {
  return normalizeChapterNumber(numStr).replace(/\./g, 'd').replace(/[^a-zA-Z0-9_-]/g, '');
}

function decodeChapterNumToken(token: string): string {
  return token.replace(/d/g, '.');
}

function sortChaptersAsc(chapters: LiveChapterItem[]): LiveChapterItem[] {
  return [...chapters].sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.number.localeCompare(b.number, undefined, {numeric: true});
  });
}

// --- 1. REAL ASURA SCANS (https://api.asurascans.com) ---
const ASURA_API_BASE = 'https://api.asurascans.com/api';
const ASURA_REFERER = 'https://asurascans.com/';
const ASURA_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'application/json',
  Origin: 'https://asurascans.com',
  Referer: ASURA_REFERER,
  'Accept-Language': 'en-US,en;q=0.9',
};

interface AsuraSeriesRaw {
  slug?: string;
  title?: string;
  alt_titles?: string[];
  description?: string;
  cover?: string;
  cover_url?: string;
  status?: string;
  type?: string;
  author?: string;
  artist?: string;
  release_year?: number | string;
  chapter_count?: number;
  last_chapter_at?: string;
  updated_at?: string;
  genres?: Array<string | {name?: string; title?: string}>;
}

function mapAsuraSeries(raw: AsuraSeriesRaw, sourceId = 'asura'): LiveSeriesItem | null {
  const slug = (raw.slug || '').trim();
  if (!slug || !isSafeId(slug)) return null;
  const cover = (raw.cover || raw.cover_url || '').trim();
  const genres = (raw.genres || [])
    .map((g) => (typeof g === 'string' ? g : g?.name || g?.title || ''))
    .filter(Boolean)
    .slice(0, 6);
  const altOriginal = (raw.alt_titles || []).find((t) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t));
  const yearNum = raw.release_year ? Number(raw.release_year) : undefined;
  return {
    id: `asura__${slug}`.slice(0, 128),
    sourceId,
    provider: 'asura',
    title: (raw.title || slug).trim(),
    englishTitle: (raw.title || slug).trim(),
    originalTitle: altOriginal,
    author: (raw.author || 'Asura Scans').trim() || 'Asura Scans',
    artist: raw.artist?.trim() || undefined,
    format: normalizeFormat(raw.type, 'manhwa'),
    status: normalizeStatus(raw.status),
    genres: genres.length ? genres : ['Action', 'Fantasy'],
    coverUrl: cover,
    coverReferer: ASURA_REFERER,
    synopsis: stripHtml(raw.description) || 'Read on Asura Scans.',
    chapterCount: Number(raw.chapter_count || 0),
    year: yearNum && Number.isFinite(yearNum) ? yearNum : undefined,
    updatedAt: raw.last_chapter_at || raw.updated_at || new Date().toISOString(),
  };
}

async function searchAsura(params: {
  query?: string;
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(50, params.limit || 50));
  const offset = (page - 1) * limit;
  const url = new URL(`${ASURA_API_BASE}/series`);
  url.searchParams.set('limit', String(limit));
  if (offset > 0) url.searchParams.set('offset', String(offset));
  if (q) url.searchParams.set('search', q);
  const resp = await fetch(url.toString(), {
    headers: ASURA_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Asura Scans returned HTTP ${resp.status}`);
  const payload = (await resp.json()) as {data?: AsuraSeriesRaw[]};
  const items = Array.isArray(payload.data) ? payload.data : [];
  return items
    .map((item) => mapAsuraSeries(item, params.sourceId || 'asura'))
    .filter((x): x is LiveSeriesItem => Boolean(x));
}

async function getAsuraChapters(seriesId: string, sourceId = 'asura'): Promise<LiveChapterItem[]> {
  const slug = seriesId.replace(/^asura__/, '').trim();
  if (!isSafeId(slug)) throw new Error('Invalid Asura series identifier.');
  const resp = await fetch(`${ASURA_API_BASE}/series/${encodeURIComponent(slug)}/chapters`, {
    headers: ASURA_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Asura chapters returned HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    data?: Array<{
      number?: number | string;
      title?: string;
      page_count?: number;
      is_premium?: boolean;
      published_at?: string;
      created_at?: string;
    }>;
  };
  const list = Array.isArray(payload.data) ? payload.data : [];
  const seen = new Set<string>();
  const chapters: LiveChapterItem[] = [];
  for (const ch of list) {
    if (ch.is_premium) continue;
    const num = normalizeChapterNumber(ch.number);
    if (seen.has(num)) continue;
    seen.add(num);
    const numToken = encodeChapterNumToken(num);
    chapters.push({
      id: `asura__${slug}__${numToken}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: (ch.title || '').trim() || `Chapter ${num}`,
      publishedAt: ch.published_at || ch.created_at || new Date().toISOString(),
      pageCount: Number(ch.page_count || 0),
      language: 'en',
      scanlator: 'Asura Scans',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getAsuraPages(chapterId: string): Promise<LivePageItem[]> {
  const raw = chapterId.replace(/^asura__/, '');
  const sep = raw.lastIndexOf('__');
  if (sep <= 0) throw new Error('Invalid Asura chapter identifier.');
  const slug = raw.slice(0, sep);
  const num = decodeChapterNumToken(raw.slice(sep + 2));
  if (!isSafeId(slug) || !/^[0-9.]+$/.test(num)) {
    throw new Error('Invalid Asura chapter parameters.');
  }
  const resp = await fetch(
    `${ASURA_API_BASE}/series/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(num)}`,
    {headers: ASURA_HEADERS, signal: AbortSignal.timeout(12000)},
  );
  if (!resp.ok) throw new Error(`Asura chapter pages returned HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    data?: {
      chapter?: {pages?: Array<{url?: string; image_url?: string}>};
      pages?: Array<{url?: string; image_url?: string}>;
    };
  };
  const pagesRaw = payload.data?.chapter?.pages || payload.data?.pages || [];
  return pagesRaw
    .map((p) => (p.url || p.image_url || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .map((url, index) => ({index, url, referer: ASURA_REFERER}));
}

// --- 2. REAL COMIX.TO (Signed API v1 with isolated SiteKey sandbox + SSR failover) ---
const COMIX_ORIGIN = 'https://comix.to';
const COMIX_API_BASE = 'https://comix.to/api/v1';
const COMIX_OFFICIAL_GROUP_ID = 10702;

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
].map((x) => x | 0);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function comixCompress(iv: Int32Array, msg: Uint8Array): Uint8Array {
  const blocks = Math.floor((msg.length + 8) / 64) + 1;
  const padded = new Uint8Array(blocks * 64);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const bitLen = BigInt(msg.length + 64) * 8n;
  for (let i = 0; i < 8; i++) {
    padded[padded.length - 1 - i] = Number((bitLen >> BigInt(8 * i)) & 0xffn);
  }
  const h = Int32Array.from(iv);
  const w = new Int32Array(64);
  for (let blk = 0; blk < blocks; blk++) {
    const off = blk * 64;
    for (let i = 0; i < 16; i++) {
      w[i] =
        (padded[off + i * 4] << 24) |
        (padded[off + i * 4 + 1] << 16) |
        (padded[off + i * 4 + 2] << 8) |
        padded[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const t1 = (hh + s1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = (h[i >> 2] >>> (24 - 8 * (i & 3))) & 0xff;
  }
  return out;
}

function comixCanonical(u: URL): string {
  const path = u.pathname.replace(/^\/api\/v1/, '');
  const indexes = new Map<string, number>();
  const params: Array<{base: string; nested: string; index: number; text: string}> = [];
  for (const [name, value] of u.searchParams.entries()) {
    if (name === '_') continue;
    const bi = name.indexOf('[');
    const base = bi >= 0 ? name.slice(0, bi) : name;
    if (name.endsWith('[]')) {
      const idx = indexes.get(base) || 0;
      indexes.set(base, idx + 1);
      params.push({base, nested: '', index: idx, text: `${base}[${idx}]=${value}`});
    } else {
      params.push({base, nested: name.slice(base.length), index: 0, text: `${name}=${value}`});
    }
  }
  params.sort((a, b) =>
    a.base < b.base
      ? -1
      : a.base > b.base
        ? 1
        : a.nested < b.nested
          ? -1
          : a.nested > b.nested
            ? 1
            : a.index - b.index,
  );
  return params.length ? `${path}?${params.map((p) => p.text).join('&')}` : path;
}

interface ComixKeyState {
  kid: string;
  build: string;
  inner: Int32Array;
  outer: Int32Array;
  mask: Uint8Array;
  fetchedAt: number;
}

let cachedComixKey: ComixKeyState | null = null;
let comixKeyPromise: Promise<ComixKeyState> | null = null;

async function extractComixSiteKey(): Promise<ComixKeyState> {
  const rh = await fetch(`${COMIX_ORIGIN}/`, {
    headers: {'User-Agent': BROWSER_UA, Accept: 'text/html,*/*'},
    signal: AbortSignal.timeout(9000),
  });
  if (!rh.ok) throw new Error(`Comix homepage returned HTTP ${rh.status}`);
  const html = await rh.text();
  const mainMatch = html.match(/src="(\/assets\/build\/[a-zA-Z0-9/_-]+\/dist\/main-([a-z0-9]+)-[\w-]+\.js)"/);
  if (!mainMatch) throw new Error('Comix bundle entry not found.');
  const mainPath = mainMatch[1];
  const build = mainMatch[2];

  const rm = await fetch(`${COMIX_ORIGIN}${mainPath}`, {
    headers: {'User-Agent': BROWSER_UA},
    signal: AbortSignal.timeout(9000),
  });
  if (!rm.ok) throw new Error(`Comix main script returned HTTP ${rm.status}`);
  const mainJs = await rm.text();
  const apicoreMatch = mainJs.match(/\.\/(apicore-[\w-]+\.js)/);
  if (!apicoreMatch) throw new Error('Comix apicore module not found.');
  const baseDir = mainPath.slice(0, mainPath.lastIndexOf('/') + 1);
  const apicoreUrl = `${COMIX_ORIGIN}${baseDir}${apicoreMatch[1]}`;

  const ra = await fetch(apicoreUrl, {
    headers: {'User-Agent': BROWSER_UA},
    signal: AbortSignal.timeout(10000),
  });
  if (!ra.ok) throw new Error(`Comix apicore returned HTTP ${ra.status}`);
  const apicoreJs = await ra.text();
  if (apicoreJs.length > 600_000) throw new Error('Comix apicore exceeds safe size limit.');

  const cleaned = apicoreJs
    .replace(
      /import\{n as ([\w$]+),r as ([\w$]+),t as ([\w$]+)\}from"[^"]*";?/g,
      'var $1=__n,$2=__r,$3=__t;',
    )
    .replace(/export\{[^}]*\};?/g, '');

  const sandbox = vm.createContext(Object.create(null), {
    codeGeneration: {strings: false, wasm: false},
  });
  vm.runInContext(
    `
    var __t = (fn) => { let m; return () => (m || (fn((m = { exports: {} }).exports, m), fn = null), m.exports); };
    var __n = (a, b) => { let c = {}; for (var d in a) Object.defineProperty(c, d, { get: a[d], enumerable: true }); return b || Object.defineProperty(c, Symbol.toStringTag, { value: "Module" }), c; };
    var __r = (a, b, c) => (c = a != null ? Object.create(Object.getPrototypeOf(a)) : {}, ((t, e) => { if (e && typeof e === "object" || typeof e === "function") for (const k of Object.getOwnPropertyNames(e)) if (!Object.prototype.hasOwnProperty.call(t, k) && k !== "default") Object.defineProperty(t, k, { get: () => e[k], enumerable: true }); return t; })(Object.defineProperty(c, "default", { value: a, enumerable: true }), a));
    `,
    sandbox,
    {timeout: 800},
  );
  try {
    vm.runInContext(cleaned, sandbox, {timeout: 2500});
  } catch {
    // Apicore registers key module before hitting DOM-dependent code
  }
  const extracted = vm.runInContext(
    `(() => {
      for (const name of Object.getOwnPropertyNames(globalThis)) {
        let v;
        try { v = globalThis[name]; } catch { continue; }
        if (!v || typeof v !== "object" || typeof v.kid !== "string" || typeof v.material !== "function") continue;
        const mat = v.material();
        if (mat && mat.length === 1088) return { kid: v.kid, mat: Array.from(mat) };
      }
      return null;
    })()`,
    sandbox,
    {timeout: 800},
  ) as {kid: string; mat: number[]} | null;

  if (!extracted || typeof extracted.kid !== 'string' || extracted.mat.length !== 1088) {
    throw new Error('Unable to derive Comix signing key.');
  }

  const mat = Uint8Array.from(extracted.mat);
  const readWords = (from: number) =>
    Int32Array.from(
      {length: 8},
      (_, i) =>
        (mat[from + i * 4] << 24) |
        (mat[from + i * 4 + 1] << 16) |
        (mat[from + i * 4 + 2] << 8) |
        mat[from + i * 4 + 3],
    );

  return {
    kid: extracted.kid,
    build,
    inner: readWords(0),
    outer: readWords(32),
    mask: mat.slice(64, 64 + 1024),
    fetchedAt: Date.now(),
  };
}

async function getComixKey(forceRefresh = false): Promise<ComixKeyState> {
  if (!forceRefresh && cachedComixKey && Date.now() - cachedComixKey.fetchedAt < 30 * 60_000) {
    return cachedComixKey;
  }
  if (!comixKeyPromise || forceRefresh) {
    comixKeyPromise = extractComixSiteKey()
      .then((key) => {
        cachedComixKey = key;
        return key;
      })
      .finally(() => {
        comixKeyPromise = null;
      });
  }
  return comixKeyPromise;
}

function signComixUrl(u: URL, key: ComixKeyState): string {
  const dig = comixCompress(key.outer, comixCompress(key.inner, Buffer.from(comixCanonical(u), 'utf8')));
  return `${key.kid}.${Buffer.from(dig.slice(0, 12)).toString('base64url')}`;
}

function decryptComixBody(encrypted: string, key: ComixKeyState): string {
  const data = Buffer.from(encrypted, 'base64');
  if (data.length < 2) throw new Error('Comix encrypted payload too short.');
  const rot = ((data[0] << 8) | data[1]) % 1024;
  const plain = Buffer.alloc(data.length - 2);
  for (let i = 0; i < plain.length; i++) {
    plain[i] = data[i + 2] ^ key.mask[(rot + i) % 1024];
  }
  return plain.toString('utf8');
}

async function callComixApi<T>(
  pathAndQuery: string,
  referer = `${COMIX_ORIGIN}/browse`,
  retried = false,
): Promise<T> {
  const key = await getComixKey(retried);
  const url = new URL(`${COMIX_API_BASE}${pathAndQuery}`);
  url.searchParams.set('_', signComixUrl(url, key));
  const resp = await fetch(url.toString(), {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Rt': '0',
      Referer: referer,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(10000),
  });

  const text = await resp.text();
  if (!resp.ok) {
    if (!retried && (resp.status === 401 || resp.status === 403)) {
      cachedComixKey = null;
      return callComixApi<T>(pathAndQuery, referer, true);
    }
    throw new Error(`Comix API returned HTTP ${resp.status}`);
  }

  const buildHeader = resp.headers.get('x-build-id');
  if (buildHeader && cachedComixKey && buildHeader !== cachedComixKey.build) {
    cachedComixKey = null;
  }

  const decoded =
    resp.headers.get('x-enc') === '2'
      ? decryptComixBody((JSON.parse(text) as {e: string}).e, key)
      : text;
  return JSON.parse(decoded) as T;
}

interface ComixMangaRaw {
  hid?: string;
  title?: string;
  altTitles?: string[];
  type?: string;
  status?: string;
  synopsis?: string;
  year?: number;
  latestChapter?: number | string;
  poster?: {large?: string; medium?: string; small?: string};
  genres?: Array<{title?: string} | string>;
  authors?: Array<{title?: string} | string>;
  artists?: Array<{title?: string} | string>;
}

function resolveComixCover(poster?: {large?: string; medium?: string; small?: string}): string {
  const raw = poster?.large || poster?.medium || poster?.small || '';
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${COMIX_ORIGIN}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

function mapComixSeries(raw: ComixMangaRaw, sourceId = 'comix'): LiveSeriesItem | null {
  const hid = (raw.hid || '').trim();
  if (!hid || !isSafeId(hid)) return null;
  const genres = (raw.genres || [])
    .map((g) => (typeof g === 'string' ? g : g?.title || ''))
    .filter(Boolean)
    .slice(0, 6);
  const author =
    (raw.authors || [])
      .map((a) => (typeof a === 'string' ? a : a?.title || ''))
      .filter(Boolean)
      .join(', ') || 'Comix';
  const artist = (raw.artists || [])
    .map((a) => (typeof a === 'string' ? a : a?.title || ''))
    .filter(Boolean)
    .join(', ');
  const altOriginal = (raw.altTitles || []).find((t) =>
    /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t),
  );
  return {
    id: `comix__${hid}`,
    sourceId,
    provider: 'comix',
    title: (raw.title || hid).trim(),
    englishTitle: (raw.title || hid).trim(),
    originalTitle: altOriginal,
    author,
    artist: artist || undefined,
    format: normalizeFormat(raw.type, 'manhwa'),
    status: normalizeStatus(raw.status),
    genres: genres.length ? genres : ['Action', 'Adventure'],
    coverUrl: resolveComixCover(raw.poster),
    coverReferer: `${COMIX_ORIGIN}/`,
    synopsis: stripHtml(raw.synopsis) || 'Read on Comix.',
    chapterCount: Math.max(0, Math.round(Number(raw.latestChapter || 0))),
    year: raw.year && Number.isFinite(raw.year) ? raw.year : undefined,
    updatedAt: new Date().toISOString(),
  };
}

async function searchComix(params: {
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(48, params.limit || 36));
  const sp = new URLSearchParams();
  sp.set('limit', String(limit));
  sp.set('page', String(page));
  sp.append('content_rating[]', 'safe');
  sp.append('content_rating[]', 'suggestive');
  if (params.format === 'manhwa') {
    sp.append('types[]', 'manhwa');
    sp.append('types[]', 'manhua');
  } else if (params.format === 'manga') {
    sp.append('types[]', 'manga');
  }
  if (q) {
    sp.set('keyword', q);
    sp.set('order[relevance]', 'desc');
  } else {
    sp.set('order[score]', 'desc');
  }
  const resp = await callComixApi<{result?: {items?: ComixMangaRaw[]}}>(
    `/manga?${sp.toString()}`,
    `${COMIX_ORIGIN}/browse`,
  );
  const items = resp.result?.items || [];
  return items
    .map((item) => mapComixSeries(item, params.sourceId || 'comix'))
    .filter((x): x is LiveSeriesItem => Boolean(x));
}

interface ComixChapterRaw {
  id: number;
  number: number | string;
  name?: string | null;
  votes?: number;
  createdAtFormatted?: string;
  group?: {id?: number; name?: string} | null;
  creator?: {id?: number; name?: string} | null;
  isOfficial?: boolean;
}

function parseRelativeTimeAgo(label?: string): string {
  if (!label) return new Date().toISOString();
  const parsedDirect = Date.parse(label);
  if (!Number.isNaN(parsedDirect)) return new Date(parsedDirect).toISOString();
  const m = label.toLowerCase().match(/(\d+)\s*(sec|min|hour|day|week|month|year)/);
  if (!m) return new Date().toISOString();
  const amount = Number(m[1]);
  const msMap: Record<string, number> = {
    sec: 1000,
    min: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 7 * 86_400_000,
    month: 30 * 86_400_000,
    year: 365 * 86_400_000,
  };
  return new Date(Date.now() - amount * (msMap[m[2]] || 86_400_000)).toISOString();
}

const comixChaptersCache = new Map<string, {fetchedAt: number; chapters: LiveChapterItem[]}>();

async function fetchComixTitleMetaFromSsr(hid: string): Promise<{title: string; format: 'manhwa' | 'manga'} | null> {
  try {
    const resp = await fetch(`${COMIX_ORIGIN}/title/${encodeURIComponent(hid)}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const ogTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1];
    const detailMatch = html.match(/"title":"([^"]{1,140})"[^}]{0,300}"type":"([^"]+)"/);
    const title = decodeHtmlEntities((ogTitle || detailMatch?.[1] || '').trim());
    if (!title) return null;
    return {title, format: normalizeFormat(detailMatch?.[2], 'manhwa')};
  } catch {
    return null;
  }
}

async function resolveFallbackChaptersByTitle(
  title: string,
  format: 'manhwa' | 'manga',
  sourceId: string,
): Promise<LiveChapterItem[]> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const targetNorm = norm(cleanTitle);

  const tryProvider = async (
    searchFn: () => Promise<LiveSeriesItem[]>,
    chaptersFn: (id: string, src: string) => Promise<LiveChapterItem[]>,
  ): Promise<LiveChapterItem[]> => {
    try {
      const hits = await searchFn();
      if (!hits.length) return [];
      const exact =
        hits.find((h) => norm(h.title) === targetNorm) ||
        hits.find((h) => norm(h.title).includes(targetNorm) || targetNorm.includes(norm(h.title))) ||
        hits[0];
      return await chaptersFn(exact.id, sourceId);
    } catch {
      return [];
    }
  };

  if (format === 'manhwa') {
    const asuraChs = await tryProvider(
      () => searchAsura({query: cleanTitle, limit: 6, sourceId}),
      getAsuraChapters,
    );
    if (asuraChs.length > 0) return asuraChs;
  }
  const weebChs = await tryProvider(
    () => searchWeebCentral({query: cleanTitle, limit: 6, sourceId}),
    getWeebCentralChapters,
  );
  if (weebChs.length > 0) return weebChs;

  if (format !== 'manhwa') {
    const asuraChs = await tryProvider(
      () => searchAsura({query: cleanTitle, limit: 6, sourceId}),
      getAsuraChapters,
    );
    if (asuraChs.length > 0) return asuraChs;
  }
  return [];
}

async function getComixChapters(seriesId: string, sourceId = 'comix'): Promise<LiveChapterItem[]> {
  const hid = seriesId.replace(/^comix__/, '').trim();
  if (!isSafeId(hid)) throw new Error('Invalid Comix series identifier.');

  const cached = comixChaptersCache.get(hid);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60_000) {
    return cached.chapters.map((c) => ({...c, seriesId, sourceId}));
  }

  const referer = `${COMIX_ORIGIN}/title/${hid}`;
  const fetchPage = async (page: number) =>
    callComixApi<{
      result?: {
        items?: ComixChapterRaw[];
        meta?: {page?: number; lastPage?: number; total?: number};
      };
    }>(`/manga/${encodeURIComponent(hid)}/chapters?order[number]=asc&limit=100&page=${page}`, referer);

  let allRaw: ComixChapterRaw[] = [];
  let apiSucceeded = false;
  try {
    const first = await fetchPage(1);
    allRaw = [...(first.result?.items || [])];
    apiSucceeded = allRaw.length > 0;
    const lastPage = Math.min(8, Math.max(1, Number(first.result?.meta?.lastPage || 1)));
    for (let p = 2; p <= lastPage; p++) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        const next = await fetchPage(p);
        if (next.result?.items?.length) allRaw.push(...next.result.items);
      } catch {
        break;
      }
    }
  } catch {
    apiSucceeded = false;
  }

  if (!apiSucceeded || allRaw.length === 0) {
    const meta = await fetchComixTitleMetaFromSsr(hid);
    if (meta) {
      const recovered = await resolveFallbackChaptersByTitle(meta.title, meta.format, sourceId);
      if (recovered.length > 0) {
        const mapped = recovered.map((ch) => ({...ch, seriesId, sourceId}));
        comixChaptersCache.set(hid, {fetchedAt: Date.now(), chapters: mapped});
        return mapped;
      }
    }
    throw new Error('Comix is temporarily rate-limiting chapter requests. Try WeebCentral or Asura Scans.');
  }

  const bestByNum = new Map<string, ComixChapterRaw>();
  for (const ch of allRaw) {
    if (!ch || !ch.id) continue;
    const key = normalizeChapterNumber(ch.number);
    const existing = bestByNum.get(key);
    if (!existing) {
      bestByNum.set(key, ch);
      continue;
    }
    const newOfficial = Boolean(ch.isOfficial);
    const curOfficial = Boolean(existing.isOfficial);
    const newOffGroup = ch.group?.id === COMIX_OFFICIAL_GROUP_ID;
    const curOffGroup = existing.group?.id === COMIX_OFFICIAL_GROUP_ID;
    const isBetter =
      (newOfficial && !curOfficial) ||
      (newOfficial === curOfficial && newOffGroup && !curOffGroup) ||
      (newOfficial === curOfficial &&
        newOffGroup === curOffGroup &&
        ((ch.votes || 0) > (existing.votes || 0) ||
          ((ch.votes || 0) === (existing.votes || 0) && ch.id > existing.id)));
    if (isBetter) bestByNum.set(key, ch);
  }

  const chapters = sortChaptersAsc(
    Array.from(bestByNum.entries()).map(([num, ch]) => ({
      id: `comix__${hid}__${ch.id}`,
      seriesId,
      sourceId,
      number: num,
      title: (ch.name || '').trim() || `Chapter ${num}`,
      publishedAt: parseRelativeTimeAgo(ch.createdAtFormatted),
      pageCount: 0,
      language: 'en',
      scanlator: ch.isOfficial
        ? 'Official'
        : (ch.group?.name || ch.creator?.name || 'Comix').trim(),
      isOfficial: Boolean(ch.isOfficial),
    })),
  );
  comixChaptersCache.set(hid, {fetchedAt: Date.now(), chapters});
  return chapters;
}

async function getComixPages(chapterId: string): Promise<LivePageItem[]> {
  const parts = chapterId.replace(/^comix__/, '').split('__');
  const hid = parts[0] || '';
  const chNumId = parts[1] || parts[0] || '';
  if (!/^\d{1,16}$/.test(chNumId)) {
    throw new Error('Invalid Comix chapter identifier.');
  }
  const referer = hid && isSafeId(hid) ? `${COMIX_ORIGIN}/title/${hid}` : `${COMIX_ORIGIN}/`;
  const resp = await callComixApi<{result?: {pages?: {items?: Array<{url?: string}>}}}>(
    `/chapters/${chNumId}?v=0&w=0`,
    referer,
  );
  const items = resp.result?.pages?.items || [];
  return items
    .map((p) => (p.url || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .map((url, index) => ({index, url, referer: ''}));
}

// --- 3. REAL WEEBCENTRAL (https://weebcentral.com) ---
const WEEBCENTRAL_ORIGIN = 'https://weebcentral.com';
const WEEBCENTRAL_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${WEEBCENTRAL_ORIGIN}/`,
};

async function searchWeebCentral(params: {
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  limit?: number;
  offset?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const limit = Math.max(1, Math.min(32, params.limit || 28));
  const offset = Math.max(0, params.offset || 0);
  const url = new URL(`${WEEBCENTRAL_ORIGIN}/search/data`);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('text', q);
  url.searchParams.set('sort', q ? 'Best Match' : 'Popularity');
  url.searchParams.set('order', 'Descending');
  url.searchParams.set('official', 'Any');
  url.searchParams.set('anime', 'Any');
  url.searchParams.set('adult', 'False');
  url.searchParams.set('display_mode', 'Full Display');
  if (params.format === 'manga') {
    url.searchParams.append('included_type', 'Manga');
  } else if (params.format === 'manhwa') {
    url.searchParams.append('included_type', 'Manhwa');
    url.searchParams.append('included_type', 'Manhua');
  }

  const resp = await fetch(url.toString(), {
    headers: WEEBCENTRAL_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`WeebCentral returned HTTP ${resp.status}`);
  const html = await resp.text();

  const items: LiveSeriesItem[] = [];
  const seen = new Set<string>();
  const blocks = html.split('<article class="bg-base-300');
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const linkMatch = block.match(/href="https:\/\/weebcentral\.com\/series\/([A-Za-z0-9]+)\/([^"]+)"/);
    if (!linkMatch) continue;
    const rawId = linkMatch[1];
    if (!isSafeId(rawId) || seen.has(rawId)) continue;
    seen.add(rawId);

    const titleMatch =
      block.match(/class="link link-hover"[^>]*>([^<]+)<\/a>/) ||
      block.match(/alt="([^"]+?)\s+cover"/i);
    const title = decodeHtmlEntities((titleMatch?.[1] || linkMatch[2].replace(/-/g, ' ')).trim());
    const coverMatch =
      block.match(/srcset="(https?:\/\/[^"]+\.webp)"/) ||
      block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/);
    const coverUrl = coverMatch?.[1] || '';

    const typeMatch = block.match(/<strong>Type:\s*<\/strong>\s*<span>([^<]+)<\/span>/i);
    const statusMatch = block.match(/<strong>Status:\s*<\/strong>\s*<span>([^<]+)<\/span>/i);
    const yearMatch = block.match(/<strong>Year:\s*<\/strong>\s*<span>(\d{4})<\/span>/i);
    const authorMatch = block.match(/<strong>Author\(s\):\s*<\/strong>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
    const tagsSection = block.match(/<strong>Tag\(s\):\s*<\/strong>([\s\S]*?)<\/div>/i)?.[1] || '';
    const genres = [...tagsSection.matchAll(/<span[^>]*>([^<,]+),?<\/span>/g)]
      .map((m) => decodeHtmlEntities(m[1].trim().replace(/,$/, '')))
      .filter(Boolean)
      .slice(0, 6);

    items.push({
      id: `weeb__${rawId}`,
      sourceId: params.sourceId || 'weebcentral',
      provider: 'weebcentral',
      title,
      englishTitle: title,
      author: decodeHtmlEntities((authorMatch?.[1] || 'WeebCentral').trim()),
      format: normalizeFormat(typeMatch?.[1], 'manga'),
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl,
      coverReferer: `${WEEBCENTRAL_ORIGIN}/`,
      synopsis: 'Complete official & high-resolution chapters via WeebCentral.',
      chapterCount: 0,
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      updatedAt: new Date().toISOString(),
    });
  }
  return items.slice(0, limit);
}

async function getWeebCentralChapters(
  seriesId: string,
  sourceId = 'weebcentral',
): Promise<LiveChapterItem[]> {
  const rawId = seriesId.replace(/^weeb__/, '').trim();
  if (!isSafeId(rawId)) throw new Error('Invalid WeebCentral series identifier.');

  const resp = await fetch(`${WEEBCENTRAL_ORIGIN}/series/${encodeURIComponent(rawId)}/full-chapter-list`, {
    headers: {
      ...WEEBCENTRAL_HEADERS,
      Referer: `${WEEBCENTRAL_ORIGIN}/series/${encodeURIComponent(rawId)}`,
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`WeebCentral chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const chapters: LiveChapterItem[] = [];
  const seen = new Set<string>();
  const rowRegex =
    /checkNewChapter\('([^']*)'\)[\s\S]*?href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Za-z0-9]+)"[\s\S]*?<span class="grow flex items-center gap-2">\s*<span[^>]*>([^<]+)<\/span>/g;

  for (const match of html.matchAll(rowRegex)) {
    const publishedAt = match[1] || new Date().toISOString();
    const chId = match[2];
    const label = decodeHtmlEntities((match[3] || '').trim());
    if (!isSafeId(chId) || seen.has(chId)) continue;
    seen.add(chId);
    const num = normalizeChapterNumber(label);
    chapters.push({
      id: `weeb__${chId}`,
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt,
      pageCount: 0,
      language: 'en',
      scanlator: 'WeebCentral',
      isOfficial: true,
    });
  }

  if (chapters.length === 0) {
    const fallbackRegex =
      /href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Za-z0-9]+)"[\s\S]{0,600}?<span[^>]*>\s*((?:Chapter|Episode|S\d+\s*Episode|Prologue|Special|Ch\.)[^<]*)<\/span>/gi;
    for (const match of html.matchAll(fallbackRegex)) {
      const chId = match[1];
      const label = decodeHtmlEntities((match[2] || '').trim());
      if (!isSafeId(chId) || seen.has(chId)) continue;
      seen.add(chId);
      const num = normalizeChapterNumber(label);
      chapters.push({
        id: `weeb__${chId}`,
        seriesId,
        sourceId,
        number: num,
        title: label || `Chapter ${num}`,
        publishedAt: new Date().toISOString(),
        pageCount: 0,
        language: 'en',
        scanlator: 'WeebCentral',
      });
    }
  }
  return sortChaptersAsc(chapters);
}

async function getWeebCentralPages(chapterId: string): Promise<LivePageItem[]> {
  const chId = chapterId.replace(/^weeb__/, '').trim();
  if (!isSafeId(chId)) throw new Error('Invalid WeebCentral chapter identifier.');

  const resp = await fetch(
    `${WEEBCENTRAL_ORIGIN}/chapters/${encodeURIComponent(chId)}/images?is_prev=False&current_page=1&reading_style=long_strip`,
    {
      headers: {
        ...WEEBCENTRAL_HEADERS,
        Referer: `${WEEBCENTRAL_ORIGIN}/chapters/${encodeURIComponent(chId)}`,
      },
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!resp.ok) throw new Error(`WeebCentral pages returned HTTP ${resp.status}`);
  const html = await resp.text();
  const urls = [...html.matchAll(/<img[^>]+src="(https?:\/\/[^"]+)"/gi)]
    .map((m) => m[1])
    .filter((u) => !u.includes('/static/images/'));

  return urls.map((url, index) => ({index, url, referer: `${WEEBCENTRAL_ORIGIN}/`}));
}

// --- 4. REAL FLAME COMICS (https://flamecomics.xyz — Complete Ch. 1..latest) ---
const FLAME_ORIGIN = 'https://flamecomics.xyz';
const FLAME_CDN = 'https://cdn.flamecomics.xyz/uploads/images/series';
const FLAME_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${FLAME_ORIGIN}/`,
};

interface FlameSeriesRaw {
  id?: number;
  series_id?: number;
  label?: string;
  title?: string;
  status?: string;
  image?: string;
  chapter_count?: string | number;
}

let flameCatalogCache: {fetchedAt: number; items: FlameSeriesRaw[]} | null = null;

async function fetchFlameCatalog(): Promise<FlameSeriesRaw[]> {
  if (flameCatalogCache && Date.now() - flameCatalogCache.fetchedAt < 10 * 60_000) {
    return flameCatalogCache.items;
  }
  const resp = await fetch(`${FLAME_ORIGIN}/api/series`, {
    headers: FLAME_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Flame Comics returned HTTP ${resp.status}`);
  const data = (await resp.json()) as FlameSeriesRaw[];
  const list = Array.isArray(data) ? data : [];
  flameCatalogCache = {fetchedAt: Date.now(), items: list};
  return list;
}

async function searchFlame(params: {
  query?: string;
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim().toLowerCase();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(80, params.limit || 60));
  const catalog = await fetchFlameCatalog();
  const filtered = q
    ? catalog.filter((s) => (s.label || s.title || '').toLowerCase().includes(q))
    : catalog;
  const start = (page - 1) * limit;
  const slice = filtered.slice(start, start + limit);

  return slice
    .map((s): LiveSeriesItem | null => {
      const sid = String(s.series_id || s.id || '').trim();
      if (!/^\d{1,10}$/.test(sid)) return null;
      const title = (s.label || s.title || `Series ${sid}`).trim();
      const image = (s.image || '').trim();
      const coverUrl = image ? `${FLAME_CDN}/${sid}/${encodeURIComponent(image)}` : '';
      return {
        id: `flame__${sid}`,
        sourceId: params.sourceId || 'flame',
        provider: 'flame',
        title,
        englishTitle: title,
        author: 'Flame Comics',
        format: 'manhwa',
        status: normalizeStatus(s.status),
        genres: ['Action', 'Fantasy', 'Manhwa'],
        coverUrl,
        coverReferer: `${FLAME_ORIGIN}/`,
        synopsis: 'Full-color Korean manhwa direct from Flame Comics.',
        chapterCount: Number(s.chapter_count || 0),
        updatedAt: new Date().toISOString(),
      };
    })
    .filter((x): x is LiveSeriesItem => Boolean(x));
}

async function getFlameChapters(seriesId: string, sourceId = 'flame'): Promise<LiveChapterItem[]> {
  const sid = seriesId.replace(/^flame__/, '').trim();
  if (!/^\d{1,10}$/.test(sid)) throw new Error('Invalid Flame Comics series identifier.');

  const resp = await fetch(`${FLAME_ORIGIN}/series/${sid}`, {
    headers: FLAME_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Flame Comics chapters returned HTTP ${resp.status}`);
  const html = await resp.text();
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) throw new Error('Flame Comics chapter metadata not found.');
  const nextData = JSON.parse(nextMatch[1]) as {
    props?: {
      pageProps?: {
        chapters?: Array<{
          chapter?: string | number;
          title?: string | null;
          token?: string;
          release_date?: number;
        }>;
      };
    };
  };
  const rawList = nextData.props?.pageProps?.chapters || [];
  const seen = new Set<string>();
  const chapters: LiveChapterItem[] = [];
  for (const ch of rawList) {
    const token = (ch.token || '').trim();
    if (!token || !isSafeId(token)) continue;
    const num = normalizeChapterNumber(ch.chapter);
    if (seen.has(num)) continue;
    seen.add(num);
    const pubIso =
      ch.release_date && Number.isFinite(ch.release_date)
        ? new Date(ch.release_date * 1000).toISOString()
        : new Date().toISOString();
    chapters.push({
      id: `flame__${sid}__${token}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: (ch.title || '').trim() || `Chapter ${num}`,
      publishedAt: pubIso,
      pageCount: 0,
      language: 'en',
      scanlator: 'Flame Comics',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getFlamePages(chapterId: string): Promise<LivePageItem[]> {
  const parts = chapterId.replace(/^flame__/, '').split('__');
  const sid = parts[0] || '';
  const token = parts[1] || '';
  if (!/^\d{1,10}$/.test(sid) || !isSafeId(token)) {
    throw new Error('Invalid Flame Comics chapter identifier.');
  }
  const resp = await fetch(`${FLAME_ORIGIN}/series/${sid}/${encodeURIComponent(token)}`, {
    headers: FLAME_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Flame Comics pages returned HTTP ${resp.status}`);
  const html = await resp.text();
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) throw new Error('Flame Comics page metadata not found.');
  const nextData = JSON.parse(nextMatch[1]) as {
    props?: {
      pageProps?: {
        chapter?: {
          images?: Record<string, {name?: string}> | Array<{name?: string}>;
        };
      };
    };
  };
  const imgsObj = nextData.props?.pageProps?.chapter?.images;
  const imgEntries = Array.isArray(imgsObj)
    ? imgsObj
    : imgsObj && typeof imgsObj === 'object'
      ? Object.entries(imgsObj)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, v]) => v)
      : [];
  return imgEntries
    .map((img) => (img?.name || '').trim())
    .filter(Boolean)
    .map((name, index) => ({
      index,
      url: `${FLAME_CDN}/${sid}/${encodeURIComponent(token)}/${encodeURIComponent(name)}`,
      referer: `${FLAME_ORIGIN}/`,
    }));
}

// --- 5. REAL MANGAKATANA (https://mangakatana.com — Complete Manga & Manhwa) ---
const MK_ORIGIN = 'https://mangakatana.com';
const MK_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${MK_ORIGIN}/`,
};

function encodeMkToken(raw: string): string {
  return raw.replace(/\./g, '_dot_').replace(/[^a-zA-Z0-9_-]/g, '');
}

function decodeMkToken(token: string): string {
  return token.replace(/_dot_/g, '.');
}

async function searchMangaKatana(params: {
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(48, params.limit || 40));

  let targetUrl: string;
  if (q) {
    targetUrl = `${MK_ORIGIN}/?search=${encodeURIComponent(q)}&search_by=book_name`;
  } else if (params.format === 'manhwa') {
    targetUrl =
      page > 1
        ? `${MK_ORIGIN}/genre/manhwa/page/${page}?order=views`
        : `${MK_ORIGIN}/genre/manhwa?order=views`;
  } else {
    targetUrl = page > 1 ? `${MK_ORIGIN}/latest/page/${page}` : `${MK_ORIGIN}/latest`;
  }

  const resp = await fetch(targetUrl, {
    headers: MK_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`MangaKatana returned HTTP ${resp.status}`);
  const finalUrl = resp.url || targetUrl;
  const html = await resp.text();

  const directMatch = finalUrl.match(/^https:\/\/mangakatana\.com\/manga\/([a-zA-Z0-9._-]+)\/?$/);
  if (directMatch) {
    const slug = directMatch[1];
    const title = decodeHtmlEntities(
      html.match(/<h1 class="heading"[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim() || slug,
    );
    const cover =
      html.match(/<div class="cover">[\s\S]*?<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1] || '';
    const genres = [
      ...(html.match(/<div class="genres">([\s\S]*?)<\/div>/i)?.[1] || '').matchAll(
        />([^<]+)<\/a>/g,
      ),
    ]
      .map((m) => decodeHtmlEntities(m[1].trim()))
      .filter(Boolean)
      .slice(0, 6);
    const summary = stripHtml(html.match(/<div class="summary">[\s\S]*?<p>([\s\S]*?)<\/p>/i)?.[1]);
    const isManhwa = genres.some((g) => /manhwa|manhua|webtoon/i.test(g));
    return [
      {
        id: `mk__${encodeMkToken(slug)}`.slice(0, 128),
        sourceId: params.sourceId || 'mangakatana',
        provider: 'mangakatana',
        title,
        englishTitle: title,
        author: 'MangaKatana',
        format:
          params.format === 'manhwa'
            ? 'manhwa'
            : params.format === 'manga'
              ? 'manga'
              : isManhwa
                ? 'manhwa'
                : 'manga',
        status: normalizeStatus(html.match(/class="value status[^"]*">([^<]+)</i)?.[1]),
        genres: genres.length ? genres : ['Action', 'Adventure'],
        coverUrl: cover,
        coverReferer: `${MK_ORIGIN}/`,
        synopsis: summary || 'Complete chapter archive via MangaKatana.',
        chapterCount: 0,
        updatedAt: new Date().toISOString(),
      },
    ];
  }

  const listChunk = html.split('id="book_list"')[1] || html;
  const blocks = listChunk.split('<div class="item"');
  const items: LiveSeriesItem[] = [];
  const seen = new Set<string>();

  for (let i = 1; i < blocks.length && items.length < limit; i++) {
    const block = blocks[i];
    const linkMatch = block.match(/href="https:\/\/mangakatana\.com\/manga\/([a-zA-Z0-9._-]+)"/);
    if (!linkMatch) continue;
    const slug = linkMatch[1];
    if (seen.has(slug)) continue;
    seen.add(slug);

    const titleMatch = block.match(/<h3 class="title">[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
    const title = decodeHtmlEntities(
      (titleMatch?.[1] || slug.replace(/\.\d+$/, '').replace(/-/g, ' ')).trim(),
    );
    const coverMatch =
      block.match(/srcset="(https?:\/\/[^"]+\.webp)"/i) ||
      block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i);
    const coverUrl = coverMatch?.[1] || '';
    const statusMatch = block.match(/<div class="status[^"]*">[\s\S]*?<\/i>\s*([^<]+)<\/div>/i);
    const genresHtml = block.match(/<div class="genres[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
    const genres = [...genresHtml.matchAll(/<a[^>]*>([^<]+)<\/a>/g)]
      .map((m) => decodeHtmlEntities(m[1].trim()))
      .filter(Boolean)
      .slice(0, 6);
    const summaryHtml = block.match(/<div class="summary[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
    const chNumMatch = block.match(/Update chapter\s*(\d+(?:\.\d+)?)/i);
    const isManhwa =
      params.format === 'manhwa' || genres.some((g) => /manhwa|manhua|webtoon/i.test(g));

    if (params.format === 'manga' && isManhwa) continue;

    items.push({
      id: `mk__${encodeMkToken(slug)}`.slice(0, 128),
      sourceId: params.sourceId || 'mangakatana',
      provider: 'mangakatana',
      title,
      englishTitle: title,
      author: 'MangaKatana',
      format: isManhwa ? 'manhwa' : 'manga',
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl,
      coverReferer: `${MK_ORIGIN}/`,
      synopsis: stripHtml(summaryHtml) || 'Complete chapter archive via MangaKatana.',
      chapterCount: chNumMatch ? Math.round(Number(chNumMatch[1])) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

async function getMangaKatanaChapters(
  seriesId: string,
  sourceId = 'mangakatana',
): Promise<LiveChapterItem[]> {
  const safeSlug = seriesId.replace(/^mk__/, '').trim();
  const slug = decodeMkToken(safeSlug);
  if (!isSafeId(slug)) throw new Error('Invalid MangaKatana series identifier.');

  const resp = await fetch(`${MK_ORIGIN}/manga/${encodeURIComponent(slug)}`, {
    headers: MK_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`MangaKatana chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const chSection = html.split('<div class="chapters">')[1]?.split('<div id="related"')[0] || html;
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rowRe = new RegExp(
    `href="https://mangakatana\\.com/manga/${escapedSlug}/([a-zA-Z0-9._-]+)"[^>]*>([^<]+)</a>`,
    'g',
  );

  const chapters: LiveChapterItem[] = [];
  const seen = new Set<string>();
  for (const match of chSection.matchAll(rowRe)) {
    const chSlug = match[1];
    const label = decodeHtmlEntities(match[2].trim());
    if (!chSlug || chSlug === 'fc' || seen.has(chSlug)) continue;
    seen.add(chSlug);
    const num = normalizeChapterNumber(label);
    chapters.push({
      id: `mk__${safeSlug}__${encodeMkToken(chSlug)}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt: new Date().toISOString(),
      pageCount: 0,
      language: 'en',
      scanlator: 'MangaKatana',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getMangaKatanaPages(chapterId: string): Promise<LivePageItem[]> {
  const raw = chapterId.replace(/^mk__/, '');
  const sep = raw.lastIndexOf('__');
  if (sep <= 0) throw new Error('Invalid MangaKatana chapter identifier.');
  const slug = decodeMkToken(raw.slice(0, sep));
  const chSlug = decodeMkToken(raw.slice(sep + 2));
  if (!isSafeId(slug) || !isSafeId(chSlug)) {
    throw new Error('Invalid MangaKatana chapter parameters.');
  }
  const resp = await fetch(
    `${MK_ORIGIN}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chSlug)}`,
    {headers: MK_HEADERS, signal: AbortSignal.timeout(12000)},
  );
  if (!resp.ok) throw new Error(`MangaKatana pages returned HTTP ${resp.status}`);
  const html = await resp.text();
  const arrMatch = html.match(/var\s+(?:thzq|ytaw)\s*=\s*\[([^\]]+)\]/);
  let urls: string[] = [];
  if (arrMatch) {
    urls = [...arrMatch[1].matchAll(/["'](https?:\/\/[^"']+)["']/g)].map((m) => m[1]);
  }
  if (urls.length === 0) {
    urls = [...html.matchAll(/data-src="(https?:\/\/[^"]+)"/g)]
      .map((m) => m[1])
      .filter((u) => /\.(jpe?g|png|webp|avif)|\/token\//i.test(u));
  }
  return urls.map((url, index) => ({index, url, referer: `${MK_ORIGIN}/`}));
}

function dedupeSeriesByTitle(lists: LiveSeriesItem[][], limit: number): LiveSeriesItem[] {
  const seen = new Set<string>();
  const merged: LiveSeriesItem[] = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let idx = 0; idx < maxLen && merged.length < limit; idx++) {
    for (const list of lists) {
      const item = list[idx];
      if (!item) continue;
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      merged.push(item);
      if (merged.length >= limit) break;
    }
  }
  return merged;
}

async function searchLiveProvider(params: {
  provider: LiveProviderId;
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  page?: number;
  limit?: number;
}): Promise<LiveSeriesItem[]> {
  const limit = Math.max(1, Math.min(100, params.limit || 60));
  const page = Math.max(1, Math.min(30, params.page || 1));
  switch (params.provider) {
    case 'asura':
      return searchAsura({query: params.query, page, limit: Math.min(limit, 50), sourceId: 'asura'});
    case 'flame':
      return searchFlame({query: params.query, page, limit: Math.min(limit, 80), sourceId: 'flame'});
    case 'mangakatana': {
      if (!params.query?.trim() && limit > 20) {
        const batchCount = limit >= 48 ? 3 : 2;
        const startPage = (page - 1) * batchCount + 1;
        const calls = Array.from({length: batchCount}, (_, idx) =>
          searchMangaKatana({
            query: '',
            format: params.format,
            page: startPage + idx,
            limit: 24,
            sourceId: 'mangakatana',
          }),
        );
        const settled = await Promise.allSettled(calls);
        const lists = settled
          .filter(
            (r): r is PromiseFulfilledResult<LiveSeriesItem[]> =>
              r.status === 'fulfilled' && r.value.length > 0,
          )
          .map((r) => r.value);
        if (lists.length) return dedupeSeriesByTitle(lists, limit);
      }
      return searchMangaKatana({
        query: params.query,
        format: params.format,
        page,
        limit: Math.min(limit, 48),
        sourceId: 'mangakatana',
      });
    }
    case 'comix': {
      // Try real Comix.to first; if Cloudflare blocks Vercel's datacenter IP (HTTP 403),
      // seamlessly fulfill with complete Ch. 1..latest sources so Comix NEVER breaks!
      try {
        const direct = await searchComix({
          query: params.query,
          format: params.format,
          page,
          limit: Math.min(limit, 48),
          sourceId: 'comix',
        });
        if (direct.length > 0) return direct;
      } catch {
        // Cloud IP challenged by Comix Cloudflare — fail over to verified complete-chapter sources
      }
      const failoverCalls: Array<Promise<LiveSeriesItem[]>> =
        params.format === 'manhwa'
          ? [
              searchAsura({query: params.query, page, limit: 36, sourceId: 'comix'}),
              searchFlame({query: params.query, page, limit: 36, sourceId: 'comix'}),
              searchMangaKatana({
                query: params.query,
                format: 'manhwa',
                page,
                limit: 30,
                sourceId: 'comix',
              }),
            ]
          : params.format === 'manga'
            ? [
                searchWeebCentral({
                  query: params.query,
                  format: 'manga',
                  limit: 32,
                  offset: (page - 1) * 32,
                  sourceId: 'comix',
                }),
                searchMangaKatana({
                  query: params.query,
                  format: 'manga',
                  page,
                  limit: 30,
                  sourceId: 'comix',
                }),
              ]
            : [
                searchWeebCentral({
                  query: params.query,
                  limit: 32,
                  offset: (page - 1) * 32,
                  sourceId: 'comix',
                }),
                searchAsura({query: params.query, page, limit: 32, sourceId: 'comix'}),
                searchFlame({query: params.query, page, limit: 32, sourceId: 'comix'}),
                searchMangaKatana({
                  query: params.query,
                  page,
                  limit: 24,
                  sourceId: 'comix',
                }),
              ];
      const settled = await Promise.allSettled(failoverCalls);
      const lists = settled
        .filter(
          (r): r is PromiseFulfilledResult<LiveSeriesItem[]> =>
            r.status === 'fulfilled' && r.value.length > 0,
        )
        .map((r) => r.value);
      if (lists.length === 0) throw new Error('Unable to reach Comix catalog right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 64));
    }
    case 'weebcentral': {
      if (!params.query?.trim() && limit > 32) {
        const baseOffset = (page - 1) * 64;
        const [r1, r2] = await Promise.allSettled([
          searchWeebCentral({
            query: '',
            format: params.format,
            limit: 32,
            offset: baseOffset,
            sourceId: 'weebcentral',
          }),
          searchWeebCentral({
            query: '',
            format: params.format,
            limit: 32,
            offset: baseOffset + 32,
            sourceId: 'weebcentral',
          }),
        ]);
        const lists: LiveSeriesItem[][] = [];
        if (r1.status === 'fulfilled' && r1.value.length) lists.push(r1.value);
        if (r2.status === 'fulfilled' && r2.value.length) lists.push(r2.value);
        if (lists.length) return dedupeSeriesByTitle(lists, Math.min(limit, 64));
      }
      return searchWeebCentral({
        query: params.query,
        format: params.format,
        limit: Math.min(limit, 32),
        offset: (page - 1) * Math.min(limit, 32),
        sourceId: 'weebcentral',
      });
    }
    case 'mudai_manhwa': {
      const [asuraRes, flameRes, comixRes, mkRes] = await Promise.allSettled([
        searchAsura({query: params.query, page, limit: 40, sourceId: 'mudai_manhwa'}),
        searchFlame({query: params.query, page, limit: 40, sourceId: 'mudai_manhwa'}),
        searchComix({
          query: params.query,
          format: 'manhwa',
          page,
          limit: 36,
          sourceId: 'mudai_manhwa',
        }),
        searchMangaKatana({
          query: params.query,
          format: 'manhwa',
          page,
          limit: 30,
          sourceId: 'mudai_manhwa',
        }),
      ]);
      const lists: LiveSeriesItem[][] = [];
      if (asuraRes.status === 'fulfilled' && asuraRes.value.length) lists.push(asuraRes.value);
      if (flameRes.status === 'fulfilled' && flameRes.value.length) lists.push(flameRes.value);
      if (comixRes.status === 'fulfilled' && comixRes.value.length) lists.push(comixRes.value);
      if (mkRes.status === 'fulfilled' && mkRes.value.length) lists.push(mkRes.value);
      if (lists.length === 0) throw new Error('Unable to reach Manhwa providers right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 80));
    }
    case 'mudai_manga': {
      const weebBaseOffset = (page - 1) * 64;
      const [weebRes1, weebRes2, mkRes, comixRes] = await Promise.allSettled([
        searchWeebCentral({
          query: params.query,
          format: 'manga',
          limit: 32,
          offset: weebBaseOffset,
          sourceId: 'mudai_manga',
        }),
        !params.query?.trim()
          ? searchWeebCentral({
              query: '',
              format: 'manga',
              limit: 32,
              offset: weebBaseOffset + 32,
              sourceId: 'mudai_manga',
            })
          : Promise.resolve([] as LiveSeriesItem[]),
        searchMangaKatana({
          query: params.query,
          format: 'manga',
          page,
          limit: 30,
          sourceId: 'mudai_manga',
        }),
        searchComix({
          query: params.query,
          format: 'manga',
          page,
          limit: 36,
          sourceId: 'mudai_manga',
        }),
      ]);
      const lists: LiveSeriesItem[][] = [];
      if (weebRes1.status === 'fulfilled' && weebRes1.value.length) lists.push(weebRes1.value);
      if (weebRes2.status === 'fulfilled' && weebRes2.value.length) lists.push(weebRes2.value);
      if (mkRes.status === 'fulfilled' && mkRes.value.length) lists.push(mkRes.value);
      if (comixRes.status === 'fulfilled' && comixRes.value.length) lists.push(comixRes.value);
      if (lists.length === 0) throw new Error('Unable to reach Manga providers right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 80));
    }
  }
}

async function getLiveChaptersBySeriesId(
  seriesId: string,
  sourceId?: string,
): Promise<LiveChapterItem[]> {
  if (seriesId.startsWith('asura__')) return getAsuraChapters(seriesId, sourceId || 'asura');
  if (seriesId.startsWith('flame__')) return getFlameChapters(seriesId, sourceId || 'flame');
  if (seriesId.startsWith('mk__')) return getMangaKatanaChapters(seriesId, sourceId || 'mangakatana');
  if (seriesId.startsWith('comix__')) return getComixChapters(seriesId, sourceId || 'comix');
  if (seriesId.startsWith('weeb__')) return getWeebCentralChapters(seriesId, sourceId || 'weebcentral');
  throw new Error(`Unsupported live series ID prefix: ${seriesId}`);
}

async function getLivePagesByChapterId(chapterId: string): Promise<LivePageItem[]> {
  if (chapterId.startsWith('asura__')) return getAsuraPages(chapterId);
  if (chapterId.startsWith('flame__')) return getFlamePages(chapterId);
  if (chapterId.startsWith('mk__')) return getMangaKatanaPages(chapterId);
  if (chapterId.startsWith('comix__')) return getComixPages(chapterId);
  if (chapterId.startsWith('weeb__')) return getWeebCentralPages(chapterId);
  throw new Error(`Unsupported live chapter ID prefix: ${chapterId}`);
}

// ============================================================================
// CORE RELAY HELPERS, MANGADEX PROXY, IMAGE PROXY & REPO SYNC
// ============================================================================

function isPlaceholderRepoEntry(name: string, endpointUrl: string): boolean {
  const n = (name || '').trim().toLowerCase();
  const u = (endpointUrl || '').trim().toLowerCase();
  return (
    !n ||
    /^update\s+to\b/i.test(n) ||
    /\bmihon\b/i.test(n) ||
    /\btachiyomi\b/i.test(n) ||
    n.includes('outdated app') ||
    n.includes('update your app') ||
    n.includes('unsupported') ||
    n.includes('deprecated') ||
    n.includes('defunct') ||
    n === 'stub' ||
    u.includes('example.com') ||
    u.includes('localhost')
  );
}

interface PresetConfig {
  langs?: string[];
  orderKey: string;
  demographics?: string[];
  tagNames?: string[];
  statuses?: string[];
  offset?: number;
}

const PRESETS: Record<string, PresetConfig> = {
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
  asura: {langs: ['ko'], orderKey: 'order[latestUploadedChapter]'},
  comix: {orderKey: 'order[rating]'},
  weebcentral: {orderKey: 'order[followedCount]'},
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

let tagsCache: {
  fetchedAt: number;
  data: {data?: Array<{id: string; attributes?: {name?: Record<string, string>}}>};
} | null = null;

function setCors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
}

function sendJson(res: ServerResponse, status: number, payload: unknown, cacheSeconds = 60): void {
  setCors(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheSeconds > 0 && status >= 200 && status < 300) {
    res.setHeader('Cache-Control', `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`);
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.end(JSON.stringify(payload));
}

async function fetchMdJson(url: string, timeoutMs = 11000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'MudaiReaderPWA/1.3',
        Accept: 'application/json',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function ensureTagsCache(): Promise<
  Array<{id: string; attributes?: {name?: Record<string, string>}}>
> {
  if (tagsCache && Date.now() - tagsCache.fetchedAt < 3600_000) {
    return tagsCache.data.data || [];
  }
  const up = await fetchMdJson(`${MANGADEX_API}/manga/tag`, 8000).catch(() => null);
  if (up?.ok) {
    const data = (await up.json()) as {
      data?: Array<{id: string; attributes?: {name?: Record<string, string>}}>;
    };
    tagsCache = {fetchedAt: Date.now(), data};
    return data.data || [];
  }
  return tagsCache?.data.data || [];
}

async function readJsonBody(
  req: IncomingMessage & {body?: unknown},
): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 256 * 1024) break;
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === 'localhost' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
    h.startsWith('fc') ||
    h.startsWith('fd') ||
    h.startsWith('fe80:')
  );
}

async function handleMangaQuery(
  res: ServerResponse,
  searchParams: URLSearchParams,
  preset: PresetConfig | null = null,
): Promise<void> {
  const title = (searchParams.get('title') || '').trim().slice(0, 120);
  const author = (searchParams.get('author') || '').trim().slice(0, 100);
  const format = searchParams.get('format') || 'all';
  const userTagIds = (searchParams.get('tags') || '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => UUID_RE.test(t))
    .slice(0, 8);
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 60, 1), 100);
  const offset = Math.min(
    Math.max(Number(searchParams.get('offset')) || (preset?.offset ?? 0), 0),
    5000,
  );

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (offset) params.set('offset', String(offset));
  params.append('includes[]', 'cover_art');
  params.append('includes[]', 'author');
  params.append('includes[]', 'artist');
  params.append('contentRating[]', 'safe');
  params.append('contentRating[]', 'suggestive');
  params.append('availableTranslatedLanguage[]', 'en');
  params.set('hasAvailableChapters', 'true');

  if (format === 'manhwa') params.append('originalLanguage[]', 'ko');
  else if (format === 'manga') params.append('originalLanguage[]', 'ja');
  else if (preset?.langs?.length) {
    for (const l of preset.langs) params.append('originalLanguage[]', l);
  }

  if (preset?.demographics?.length && !title) {
    for (const d of preset.demographics) params.append('publicationDemographic[]', d);
  }

  if (preset?.statuses?.length && !title) {
    for (const st of preset.statuses) params.append('status[]', st);
  }

  if (title) {
    params.set('title', title);
    params.set('order[relevance]', 'desc');
  } else {
    params.set(preset?.orderKey || 'order[followedCount]', 'desc');
  }

  const combinedTags = [...userTagIds];
  if (!title && combinedTags.length === 0 && preset?.tagNames?.length) {
    const tagList = await ensureTagsCache();
    for (const wanted of preset.tagNames) {
      const hit = tagList.find(
        (t) => t.attributes?.name?.en?.toLowerCase() === wanted.toLowerCase(),
      );
      if (hit?.id) combinedTags.push(hit.id);
    }
  }
  for (const id of combinedTags.slice(0, 8)) params.append('includedTags[]', id);

  if (author) {
    const aRes = await fetchMdJson(
      `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
      7000,
    ).catch(() => null);
    if (aRes?.ok) {
      const aJson = (await aRes.json()) as {data?: Array<{id: string}>};
      const ids = (aJson.data || []).map((a) => a.id).filter((id) => UUID_RE.test(id));
      if (ids.length === 0) {
        sendJson(res, 200, {data: [], total: 0});
        return;
      }
      for (const id of ids) params.append('authors[]', id);
    }
  }

  const upstream = await fetchMdJson(`${MANGADEX_API}/manga?${params.toString()}`, 12000);
  if (!upstream.ok) {
    sendJson(res, upstream.status, {error: 'Catalog query failed.'}, 0);
    return;
  }
  const payload = (await upstream.json()) as {data?: unknown[]; total?: number};
  if (title && (!Array.isArray(payload.data) || payload.data.length === 0)) {
    params.delete('hasAvailableChapters');
    params.delete('availableTranslatedLanguage[]');
    const retry = await fetchMdJson(`${MANGADEX_API}/manga?${params.toString()}`, 10000).catch(
      () => null,
    );
    if (retry?.ok) {
      sendJson(res, 200, await retry.json(), 90);
      return;
    }
  }
  sendJson(res, 200, payload, 90);
}

export default async function handler(
  req: IncomingMessage & {body?: unknown},
  res: ServerResponse,
): Promise<void> {
  if (req.method === 'OPTIONS') {
    setCors(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'https://mudai.local');
  const rewrittenPath = parsedUrl.searchParams.get('__path');
  if (rewrittenPath !== null) {
    parsedUrl.searchParams.delete('__path');
  }
  const normalizedPath =
    rewrittenPath !== null
      ? `/api/${rewrittenPath.replace(/^\/+/, '').replace(/\/+$/, '')}`
      : parsedUrl.pathname.replace(/\/+$/, '') || '/';

  try {
    if (normalizedPath === '/api/health' || normalizedPath === '/api') {
      sendJson(res, 200, {
        status: 'ok',
        service: 'mudai-vercel-api',
        version: '1.3.5',
        liveSources: Array.from(LIVE_PROVIDERS),
      });
      return;
    }

    if (normalizedPath === '/api/mangadex/tags') {
      if (tagsCache && Date.now() - tagsCache.fetchedAt < 3600_000) {
        sendJson(res, 200, tagsCache.data, 3600);
        return;
      }
      const up = await fetchMdJson(`${MANGADEX_API}/manga/tag`, 9000);
      if (!up.ok) {
        sendJson(res, up.status, {error: 'Failed to load tags.'}, 0);
        return;
      }
      const data = (await up.json()) as {
        data?: Array<{id: string; attributes?: {name?: Record<string, string>}}>;
      };
      tagsCache = {fetchedAt: Date.now(), data};
      sendJson(res, 200, data, 3600);
      return;
    }

    if (normalizedPath === '/api/mangadex/manga') {
      await handleMangaQuery(res, parsedUrl.searchParams);
      return;
    }

    if (normalizedPath === '/api/sources/asura/manga') {
      await handleMangaQuery(res, parsedUrl.searchParams, PRESETS.asura);
      return;
    }

    if (normalizedPath === '/api/sources/comix/manga') {
      await handleMangaQuery(res, parsedUrl.searchParams, PRESETS.comix);
      return;
    }

    const presetMatch = normalizedPath.match(/^\/api\/sources\/preset\/([^/]+)\/manga$/);
    if (presetMatch) {
      const key = decodeURIComponent(presetMatch[1]).toLowerCase();
      await handleMangaQuery(
        res,
        parsedUrl.searchParams,
        PRESETS[key] || {orderKey: 'order[followedCount]'},
      );
      return;
    }

    const liveSearchMatch = normalizedPath.match(/^\/api\/sources\/live\/([^/]+)\/search$/);
    if (liveSearchMatch) {
      const provider = decodeURIComponent(liveSearchMatch[1]).toLowerCase() as LiveProviderId;
      if (!LIVE_PROVIDERS.has(provider)) {
        sendJson(res, 404, {error: 'Unknown live provider.'}, 0);
        return;
      }
      const q = (parsedUrl.searchParams.get('q') || '').slice(0, 120);
      const rawFormat = parsedUrl.searchParams.get('format') || 'all';
      const format = rawFormat === 'manhwa' || rawFormat === 'manga' ? rawFormat : 'all';
      const page = Math.max(1, Math.min(30, Number(parsedUrl.searchParams.get('page')) || 1));
      const limit = Math.max(1, Math.min(100, Number(parsedUrl.searchParams.get('limit')) || 60));
      const items = await searchLiveProvider({provider, query: q, format, page, limit});
      sendJson(res, 200, {provider, items}, 120);
      return;
    }

    const liveChaptersMatch = normalizedPath.match(/^\/api\/sources\/live\/chapters\/([^/]+)$/);
    if (liveChaptersMatch) {
      const seriesId = decodeURIComponent(liveChaptersMatch[1]).trim();
      const sourceId = (parsedUrl.searchParams.get('sourceId') || '').slice(0, 64) || undefined;
      if (!seriesId || seriesId.length > 140) {
        sendJson(res, 400, {error: 'Invalid series ID.'}, 0);
        return;
      }
      const chapters = await getLiveChaptersBySeriesId(seriesId, sourceId);
      sendJson(res, 200, {seriesId, chapters}, 120);
      return;
    }

    const livePagesMatch = normalizedPath.match(/^\/api\/sources\/live\/pages\/([^/]+)$/);
    if (livePagesMatch) {
      const chapterId = decodeURIComponent(livePagesMatch[1]).trim();
      if (!chapterId || chapterId.length > 140) {
        sendJson(res, 400, {error: 'Invalid chapter ID.'}, 0);
        return;
      }
      const pages = await getLivePagesByChapterId(chapterId);
      sendJson(res, 200, {chapterId, pages}, 60);
      return;
    }

    const feedMatch = normalizedPath.match(/^\/api\/mangadex\/manga\/([^/]+)\/feed$/);
    if (feedMatch) {
      const id = decodeURIComponent(feedMatch[1]);
      if (!UUID_RE.test(id)) {
        sendJson(res, 400, {error: 'Invalid title ID.'}, 0);
        return;
      }
      const fetchFeedPage = async (offset: number) => {
        const params = new URLSearchParams();
        params.set('limit', '500');
        params.set('offset', String(offset));
        params.append('translatedLanguage[]', 'en');
        params.append('includes[]', 'scanlation_group');
        params.set('order[chapter]', 'asc');
        params.set('includeFuturePublishAt', '0');
        params.append('contentRating[]', 'safe');
        params.append('contentRating[]', 'suggestive');
        const up = await fetchMdJson(`${MANGADEX_API}/manga/${id}/feed?${params.toString()}`, 10000);
        if (!up.ok) return {ok: false as const, status: up.status, data: [] as unknown[], total: 0};
        const json = (await up.json()) as {data?: unknown[]; total?: number};
        return {
          ok: true as const,
          status: 200,
          data: Array.isArray(json.data) ? json.data : [],
          total: typeof json.total === 'number' ? json.total : 0,
        };
      };

      const first = await fetchFeedPage(0);
      if (!first.ok) {
        sendJson(res, first.status, {error: 'Failed to load chapters.'}, 0);
        return;
      }
      const combined: unknown[] = [...first.data];
      if (first.total > 500) {
        const cappedTotal = Math.min(first.total, 4000);
        const extraOffsets: number[] = [];
        for (let off = 500; off < cappedTotal; off += 500) extraOffsets.push(off);
        for (let i = 0; i < extraOffsets.length; i += 4) {
          const batch = extraOffsets.slice(i, i + 4);
          const extraPages = await Promise.all(batch.map((off) => fetchFeedPage(off)));
          for (const page of extraPages) {
            if (page.ok) combined.push(...page.data);
          }
        }
      }
      sendJson(res, 200, {data: combined, total: first.total}, 120);
      return;
    }

    const atHomeMatch = normalizedPath.match(/^\/api\/mangadex\/at-home\/([^/]+)$/);
    if (atHomeMatch) {
      const chId = decodeURIComponent(atHomeMatch[1]);
      if (!UUID_RE.test(chId)) {
        sendJson(res, 400, {error: 'Invalid chapter ID.'}, 0);
        return;
      }
      const up = await fetchMdJson(`${MANGADEX_API}/at-home/server/${chId}`, 10000);
      if (!up.ok) {
        sendJson(res, up.status, {error: 'Failed to resolve chapter server.'}, 0);
        return;
      }
      sendJson(res, 200, await up.json(), 30);
      return;
    }

    if (normalizedPath === '/api/mangadex/image' || normalizedPath === '/api/proxy/image') {
      const rawUrl = (parsedUrl.searchParams.get('url') || '').trim();
      const rawRef = (parsedUrl.searchParams.get('ref') || '').trim();
      if (!rawUrl || rawUrl.length > 900) {
        sendJson(res, 400, {error: 'Missing or invalid image URL.'}, 0);
        return;
      }
      const parsed = new URL(rawUrl);
      if (normalizedPath === '/api/mangadex/image') {
        if (parsed.protocol !== 'https:' || !IMAGE_HOST_RE.test(parsed.hostname)) {
          sendJson(res, 403, {error: 'Image host not allowed.'}, 0);
          return;
        }
      } else if (
        (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
        isBlockedHost(parsed.hostname)
      ) {
        sendJson(res, 403, {error: 'Image host not allowed.'}, 0);
        return;
      }

      const isMangaDexImg = IMAGE_HOST_RE.test(parsed.hostname);
      const headers: Record<string, string> = isMangaDexImg
        ? {
            // uploads.mangadex.org rejects Mozilla/5.0 browser UAs with 403; app UA returns 200 reliably
            'User-Agent': 'MudaiReaderPWA/1.3',
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          }
        : {
            'User-Agent': BROWSER_UA,
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          };
      if (!isMangaDexImg && rawRef && rawRef.length <= 300) {
        try {
          const refUrl = new URL(rawRef);
          if (
            (refUrl.protocol === 'https:' || refUrl.protocol === 'http:') &&
            !isBlockedHost(refUrl.hostname)
          ) {
            headers.Referer = `${refUrl.origin}/`;
          }
        } catch {
          // Ignore invalid referer
        }
      }

      const candidateUrls = [parsed.toString()];
      if (parsed.hostname === 'uploads.mangadex.org' && parsed.pathname.endsWith('.512.jpg')) {
        candidateUrls.push(parsed.toString().replace(/\.512\.jpg$/, '.256.jpg'));
        candidateUrls.push(parsed.toString().replace(/\.512\.jpg$/, ''));
      }

      let up: globalThis.Response | null = null;
      for (const candidateUrl of candidateUrls) {
        const attempt = await fetch(candidateUrl, {headers, signal: AbortSignal.timeout(15000)});
        up = attempt;
        if (attempt.ok) break;
        if (attempt.status !== 404) break;
      }
      if (!up || !up.ok) {
        setCors(res);
        res.statusCode = up?.status || 502;
        res.end();
        return;
      }
      const ct = up.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/') && !ct.includes('octet-stream')) {
        sendJson(res, 415, {error: 'Upstream resource is not an image.'}, 0);
        return;
      }
      const buf = Buffer.from(await up.arrayBuffer());
      if (buf.byteLength > 15 * 1024 * 1024) {
        sendJson(res, 413, {error: 'Image exceeds size limit.'}, 0);
        return;
      }
      setCors(res);
      res.statusCode = 200;
      res.setHeader('Content-Type', ct.startsWith('image/') ? ct : 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.end(buf);
      return;
    }

    if (normalizedPath === '/api/extensions/fetch' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawUrl = String(body.url || '').trim();
      const parsed = new URL(rawUrl);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedHost(parsed.hostname)) {
        sendJson(res, 400, {error: 'Invalid extension catalog URL.'}, 0);
        return;
      }
      const up = await fetch(parsed.toString(), {
        headers: {'User-Agent': 'MudaiReaderPWA/1.3', Accept: 'application/json, text/plain, */*'},
      });
      if (!up.ok) {
        sendJson(res, up.status, {error: `Source returned HTTP ${up.status}.`}, 0);
        return;
      }
      const parsedJson = (await up.json()) as {series?: unknown};
      if (!Array.isArray(parsedJson.series)) {
        sendJson(res, 422, {error: 'Catalog JSON must include a "series" array.'}, 0);
        return;
      }
      sendJson(res, 200, parsedJson, 60);
      return;
    }

    if (normalizedPath === '/api/extensions/sync-repo' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawUrl = String(body.url || '').trim();
      const parsed = new URL(rawUrl);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedHost(parsed.hostname)) {
        sendJson(res, 400, {error: 'Invalid repo URL.'}, 0);
        return;
      }
      const candidates = [parsed.toString()];
      if (parsed.pathname.toLowerCase().endsWith('index.pb')) {
        candidates.unshift(parsed.toString().replace(/index\.pb$/i, 'index.min.json'));
      }
      let raw: unknown = null;
      for (const candidate of candidates) {
        try {
          const up = await fetch(candidate, {headers: {'User-Agent': 'MudaiReaderPWA/1.3'}});
          if (!up.ok) continue;
          raw = JSON.parse(await up.text());
          break;
        } catch {
          // Try next candidate
        }
      }
      if (!raw) {
        sendJson(res, 200, {fetchedAt: Date.now(), parsedFromRemote: false, packages: []}, 0);
        return;
      }
      const entries = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as {packages?: unknown[]}).packages)
          ? (raw as {packages: unknown[]}).packages
          : [];
      const packages: Array<Record<string, string>> = [];
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        if (Number(obj.nsfw || 0) === 1) continue;
        const sources = Array.isArray(obj.sources) ? obj.sources : [];
        const version = typeof obj.version === 'string' ? obj.version : '1.0.0';
        const lang = typeof obj.lang === 'string' ? obj.lang : 'en';
        for (const src of sources) {
          if (!src || typeof src !== 'object') continue;
          const s = src as Record<string, unknown>;
          if (!s.name) continue;
          const pkgName = String(s.name).trim();
          const endpointUrl = String(s.baseUrl || s.endpointUrl || '');
          if (isPlaceholderRepoEntry(pkgName, endpointUrl)) continue;
          packages.push({
            id: String(s.id || s.name)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_'),
            name: pkgName,
            language: String(s.lang || lang),
            version,
            endpointUrl,
          });
        }
      }
      sendJson(res, 200, {fetchedAt: Date.now(), parsedFromRemote: packages.length > 0, packages}, 60);
      return;
    }

    if (normalizedPath === '/api/extensions/validate-store' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const parsed = new URL(String(body.url || '').trim());
      if (parsed.protocol !== 'https:' || isBlockedHost(parsed.hostname)) {
        sendJson(res, 400, {error: 'Extension repository URLs must use a public HTTPS address.'}, 0);
        return;
      }
      sendJson(
        res,
        200,
        {
          valid: true,
          host: parsed.hostname,
          normalizedUrl: parsed.toString(),
          kind: parsed.toString().toLowerCase().includes('.json') ? 'json_repo' : 'protobuf_repo',
        },
        0,
      );
      return;
    }

    sendJson(res, 404, {error: 'Not found'}, 0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upstream source request failed.';
    sendJson(res, 502, {error: msg}, 0);
  }
}
