/**
 * Standalone On-Device Android Source Engine.
 *
 * When Mudai runs as a standalone Android app (https://appassets.androidplatform.net),
 * user-added external repositories and sources execute directly on-device via
 * MainActivity.kt's async background-thread `/api/native/fetch` interceptor.
 */

export interface NativeLiveSeriesItem {
  id: string;
  sourceId: string;
  provider: string;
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

export interface NativeLiveChapterItem {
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

export interface NativeLivePageItem {
  index: number;
  url: string;
  referer: string;
}

const ASURA_API = 'https://api.asurascans.com/api';
const ASURA_REF = 'https://asurascans.com/';
const WC_ORIGIN = 'https://weebcentral.com';
const FLAME_ORIGIN = 'https://flamecomics.xyz';
const FLAME_CDN = 'https://cdn.flamecomics.xyz/uploads/images/series';
const MK_ORIGIN = 'https://mangakatana.com';
const MP_ORIGIN = 'https://mangapill.com';
const VIOLET_ORIGIN = 'https://violetmanga.com';
const RIZZ_ORIGIN = 'https://rizzfables.com';
const MPLUS_ORIGIN = 'https://manhuaplus.org';
const SAFE_ID_RE = /^[a-zA-Z0-9_.\-]{1,180}$/;

function isSafeId(raw: string): boolean {
  return Boolean(raw && SAFE_ID_RE.test(raw));
}

function decodeHtml(input: string): string {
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
  return decodeHtml(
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

function normalizeFormat(
  raw: string | undefined,
  fallback: 'manhwa' | 'manga' = 'manhwa',
): 'manhwa' | 'manga' {
  const s = (raw || '').toLowerCase();
  if (s.includes('manga') || s === 'jp' || s === 'ja') return 'manga';
  if (s.includes('manhwa') || s.includes('manhua') || s.includes('webtoon') || s === 'ko' || s === 'kr') {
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

function sortChaptersAsc(chapters: NativeLiveChapterItem[]): NativeLiveChapterItem[] {
  return [...chapters].sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.number.localeCompare(b.number, undefined, {numeric: true});
  });
}

function encodeMkToken(raw: string): string {
  return raw.replace(/\./g, '_dot_').replace(/[^a-zA-Z0-9_-]/g, '');
}

function decodeMkToken(token: string): string {
  return token.replace(/_dot_/g, '.');
}

function dedupeInterleave(lists: NativeLiveSeriesItem[][], limit: number): NativeLiveSeriesItem[] {
  const seen = new Set<string>();
  const out: NativeLiveSeriesItem[] = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen && out.length < limit; i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item) continue;
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      out.push(item);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * Non-blocking native Android HTTP fetch via MainActivity.kt's `/api/native/fetch`
 * WebViewClient interceptor (runs on Android's native IO thread pool with real
 * device IP, Chrome UA, Referer, Origin, and WebView CookieManager).
 */
async function nativeFetchText(
  url: string,
  options?: {referer?: string; accept?: string},
): Promise<{text: string; finalUrl: string}> {
  const params = new URLSearchParams();
  params.set('url', url);
  if (options?.referer) params.set('ref', options.referer);
  if (options?.accept) params.set('accept', options.accept);

  const res = await fetch(`/api/native/fetch?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`Upstream source returned HTTP ${res.status}`);
  }
  const text = await res.text();
  const finalUrl = res.headers.get('X-Final-Url') || url;
  return {text, finalUrl};
}

async function nativeFetchJson<T>(url: string, referer?: string): Promise<T> {
  const {text} = await nativeFetchText(url, {
    referer,
    accept: 'application/json, text/plain, */*',
  });
  return JSON.parse(text) as T;
}

// --- 1. ASURA SCANS (Direct JSON API) ---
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

async function searchAsuraNative(
  query: string,
  page: number,
  limit: number,
  sourceId = 'asura',
): Promise<NativeLiveSeriesItem[]> {
  const cappedLimit = Math.min(50, limit);
  const offset = (page - 1) * cappedLimit;
  const url = new URL(`${ASURA_API}/series`);
  url.searchParams.set('limit', String(cappedLimit));
  if (offset > 0) url.searchParams.set('offset', String(offset));
  if (query) {
    url.searchParams.set('search', query);
  } else {
    url.searchParams.set('order', 'popular');
  }

  const payload = await nativeFetchJson<{data?: AsuraSeriesRaw[]}>(url.toString(), ASURA_REF);
  const items = Array.isArray(payload.data) ? payload.data : [];
  const results: NativeLiveSeriesItem[] = [];
  for (const raw of items) {
    const slug = (raw.slug || '').trim();
    if (!slug || !isSafeId(slug)) continue;
    const genres = (raw.genres || [])
      .map((g) => (typeof g === 'string' ? g : g?.name || g?.title || ''))
      .filter(Boolean)
      .slice(0, 6);
    const altOriginal = (raw.alt_titles || []).find((t) =>
      /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t),
    );
    const yearNum = raw.release_year ? Number(raw.release_year) : undefined;
    results.push({
      id: `asura__${slug}`.slice(0, 128),
      sourceId,
      provider: 'asura',
      title: (raw.title || slug).trim(),
      englishTitle: (raw.title || slug).trim(),
      originalTitle: altOriginal,
      author: (raw.author || 'Mudai').trim() || 'Mudai',
      artist: raw.artist?.trim() || undefined,
      format: normalizeFormat(raw.type, 'manhwa'),
      status: normalizeStatus(raw.status),
      genres: genres.length ? genres : ['Action', 'Fantasy'],
      coverUrl: (raw.cover || raw.cover_url || '').trim(),
      coverReferer: ASURA_REF,
      synopsis: stripHtml(raw.description) || 'Read on Mudai.',
      chapterCount: Number(raw.chapter_count || 0),
      year: yearNum && Number.isFinite(yearNum) ? yearNum : undefined,
      updatedAt: raw.last_chapter_at || raw.updated_at || new Date().toISOString(),
    });
  }
  return results;
}

async function getAsuraChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const slug = seriesId.replace(/^asura__/, '').trim();
  const payload = await nativeFetchJson<{
    data?: Array<{
      number?: number | string;
      title?: string;
      page_count?: number;
      is_premium?: boolean;
      published_at?: string;
      created_at?: string;
    }>;
  }>(`${ASURA_API}/series/${encodeURIComponent(slug)}/chapters`, ASURA_REF);
  const list = Array.isArray(payload.data) ? payload.data : [];
  const seen = new Set<string>();
  const chapters: NativeLiveChapterItem[] = [];
  for (const ch of list) {
    if (ch.is_premium) continue;
    const num = normalizeChapterNumber(ch.number);
    if (seen.has(num)) continue;
    seen.add(num);
    const token = num.replace(/\./g, 'd').replace(/[^a-zA-Z0-9_-]/g, '');
    chapters.push({
      id: `asura__${slug}__${token}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: (ch.title || '').trim() || `Chapter ${num}`,
      publishedAt: ch.published_at || ch.created_at || new Date().toISOString(),
      pageCount: Number(ch.page_count || 0),
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getAsuraPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const raw = chapterId.replace(/^asura__/, '');
  const sep = raw.lastIndexOf('__');
  const slug = raw.slice(0, sep);
  const num = raw.slice(sep + 2).replace(/d/g, '.');
  const payload = await nativeFetchJson<{
    data?: {
      chapter?: {pages?: Array<{url?: string; image_url?: string}>};
      pages?: Array<{url?: string; image_url?: string}>;
    };
  }>(`${ASURA_API}/series/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(num)}`, ASURA_REF);
  const pagesRaw = payload.data?.chapter?.pages || payload.data?.pages || [];
  return pagesRaw
    .map((p) => (p.url || p.image_url || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .map((url, index) => ({index, url, referer: ASURA_REF}));
}

// --- 2. FLAME COMICS (Direct API + __NEXT_DATA__) ---
interface FlameSeriesRaw {
  series_id?: number | string;
  id?: number | string;
  label?: string;
  title?: string;
  status?: string;
  image?: string;
  chapter_count?: string | number;
}
let flameCatalogCache: {at: number; items: FlameSeriesRaw[]} | null = null;

async function searchFlameNative(
  query: string,
  page: number,
  limit: number,
  sourceId = 'flame',
): Promise<NativeLiveSeriesItem[]> {
  let catalog: FlameSeriesRaw[];
  if (flameCatalogCache && Date.now() - flameCatalogCache.at < 10 * 60_000) {
    catalog = flameCatalogCache.items;
  } else {
    const data = await nativeFetchJson<FlameSeriesRaw[]>(`${FLAME_ORIGIN}/api/series`, `${FLAME_ORIGIN}/`);
    catalog = Array.isArray(data) ? data : [];
    flameCatalogCache = {at: Date.now(), items: catalog};
  }
  const q = query.toLowerCase();
  const filtered = q
    ? catalog.filter((s) => (s.label || s.title || '').toLowerCase().includes(q))
    : [...catalog].sort((a, b) => Number(b.chapter_count || 0) - Number(a.chapter_count || 0));
  const slice = filtered.slice((page - 1) * limit, page * limit);
  const out: NativeLiveSeriesItem[] = [];
  for (const s of slice) {
    const sid = String(s.series_id || s.id || '').trim();
    if (!/^\d{1,10}$/.test(sid)) continue;
    const title = (s.label || s.title || `Series ${sid}`).trim();
    const image = (s.image || '').trim();
    out.push({
      id: `flame__${sid}`,
      sourceId,
      provider: 'flame',
      title,
      englishTitle: title,
      author: 'Mudai',
      format: 'manhwa',
      status: normalizeStatus(s.status),
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl: image ? `${FLAME_CDN}/${sid}/${encodeURIComponent(image)}` : '',
      coverReferer: `${FLAME_ORIGIN}/`,
      synopsis: 'Full-color manhwa available on Mudai.',
      chapterCount: Number(s.chapter_count || 0),
      updatedAt: new Date().toISOString(),
    });
  }
  return out;
}

async function getFlameChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const sid = seriesId.replace(/^flame__/, '').trim();
  const {text: html} = await nativeFetchText(`${FLAME_ORIGIN}/series/${sid}`, {
    referer: `${FLAME_ORIGIN}/`,
  });
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) return [];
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
  const chapters: NativeLiveChapterItem[] = [];
  for (const ch of rawList) {
    const token = (ch.token || '').trim();
    if (!token || !isSafeId(token)) continue;
    const num = normalizeChapterNumber(ch.chapter);
    if (seen.has(num)) continue;
    seen.add(num);
    chapters.push({
      id: `flame__${sid}__${token}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: (ch.title || '').trim() || `Chapter ${num}`,
      publishedAt:
        ch.release_date && Number.isFinite(ch.release_date)
          ? new Date(ch.release_date * 1000).toISOString()
          : new Date().toISOString(),
      pageCount: 0,
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getFlamePagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const parts = chapterId.replace(/^flame__/, '').split('__');
  const sid = parts[0] || '';
  const token = parts[1] || '';
  const {text: html} = await nativeFetchText(
    `${FLAME_ORIGIN}/series/${sid}/${encodeURIComponent(token)}`,
    {referer: `${FLAME_ORIGIN}/`},
  );
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) return [];
  const nextData = JSON.parse(nextMatch[1]) as {
    props?: {
      pageProps?: {
        chapter?: {images?: Record<string, {name?: string}> | Array<{name?: string}>};
      };
    };
  };
  const imgsObj = nextData.props?.pageProps?.chapter?.images;
  const entries = Array.isArray(imgsObj)
    ? imgsObj
    : imgsObj && typeof imgsObj === 'object'
      ? Object.entries(imgsObj)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, v]) => v)
      : [];
  return entries
    .map((img) => (img?.name || '').trim())
    .filter(Boolean)
    .map((name, index) => ({
      index,
      url: `${FLAME_CDN}/${sid}/${encodeURIComponent(token)}/${encodeURIComponent(name)}`,
      referer: `${FLAME_ORIGIN}/`,
    }));
}

// --- 3. WEEBCENTRAL (Complete Manga & Manhwa Ch. 1..latest, Top Popularity) ---
async function fetchWeebCentralBatchNative(
  query: string,
  format: 'all' | 'manhwa' | 'manga',
  offset: number,
  batchLimit: number,
  sourceId: string,
): Promise<NativeLiveSeriesItem[]> {
  const url = new URL(`${WC_ORIGIN}/search/data`);
  url.searchParams.set('limit', String(batchLimit));
  url.searchParams.set('offset', String(offset));
  url.searchParams.set('text', query);
  url.searchParams.set('sort', query ? 'Best Match' : 'Popularity');
  url.searchParams.set('order', 'Descending');
  url.searchParams.set('official', 'Any');
  url.searchParams.set('anime', 'Any');
  url.searchParams.set('adult', 'False');
  url.searchParams.set('display_mode', 'Full Display');
  if (format === 'manga') {
    url.searchParams.append('included_type', 'Manga');
  } else if (format === 'manhwa') {
    url.searchParams.append('included_type', 'Manhwa');
    url.searchParams.append('included_type', 'Manhua');
  }

  const {text: html} = await nativeFetchText(url.toString(), {referer: `${WC_ORIGIN}/`});
  const blocks = html.split('<article class="bg-base-300');
  const items: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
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
    const title = decodeHtml((titleMatch?.[1] || linkMatch[2].replace(/-/g, ' ')).trim());
    const coverMatch =
      block.match(/srcset="(https?:\/\/[^"]+\.webp)"/) ||
      block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/);
    const typeMatch = block.match(/<strong>Type:\s*<\/strong>\s*<span>([^<]+)<\/span>/i);
    const statusMatch = block.match(/<strong>Status:\s*<\/strong>\s*<span>([^<]+)<\/span>/i);
    const yearMatch = block.match(/<strong>Year:\s*<\/strong>\s*<span>(\d{4})<\/span>/i);
    const authorMatch = block.match(/<strong>Author\(s\):\s*<\/strong>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
    const tagsSection = block.match(/<strong>Tag\(s\):\s*<\/strong>([\s\S]*?)<\/div>/i)?.[1] || '';
    const genres = [...tagsSection.matchAll(/<span[^>]*>([^<,]+),?<\/span>/g)]
      .map((m) => decodeHtml(m[1].trim().replace(/,$/, '')))
      .filter(Boolean)
      .slice(0, 6);

    items.push({
      id: `weeb__${rawId}`,
      sourceId,
      provider: 'weebcentral',
      title,
      englishTitle: title,
      author: decodeHtml((authorMatch?.[1] || 'Mudai').trim()),
      format: normalizeFormat(typeMatch?.[1], format === 'manhwa' ? 'manhwa' : 'manga'),
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl: coverMatch?.[1] || '',
      coverReferer: `${WC_ORIGIN}/`,
      synopsis: 'High-resolution chapters on Mudai.',
      chapterCount: 0,
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

async function searchWeebCentralNative(
  query: string,
  format: 'all' | 'manhwa' | 'manga',
  page: number,
  limit: number,
  sourceId = 'weebcentral',
): Promise<NativeLiveSeriesItem[]> {
  // Fetch two top-popularity batches (64 titles) in parallel when browsing
  if (!query && limit > 32) {
    const baseOffset = (page - 1) * 64;
    const [b1, b2] = await Promise.allSettled([
      fetchWeebCentralBatchNative('', format, baseOffset, 32, sourceId),
      fetchWeebCentralBatchNative('', format, baseOffset + 32, 32, sourceId),
    ]);
    const combined: NativeLiveSeriesItem[] = [];
    const seen = new Set<string>();
    for (const res of [b1, b2]) {
      if (res.status !== 'fulfilled') continue;
      for (const item of res.value) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined.slice(0, Math.min(limit, 64));
  }
  const batchLimit = Math.min(32, Math.max(24, limit));
  const offset = (page - 1) * batchLimit;
  return fetchWeebCentralBatchNative(query, format, offset, batchLimit, sourceId);
}

async function getWeebCentralChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const rawId = seriesId.replace(/^weeb__/, '').trim();
  const {text: html} = await nativeFetchText(
    `${WC_ORIGIN}/series/${encodeURIComponent(rawId)}/full-chapter-list`,
    {referer: `${WC_ORIGIN}/series/${encodeURIComponent(rawId)}`},
  );
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  const rowRegex =
    /checkNewChapter\('([^']*)'\)[\s\S]*?href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Za-z0-9]+)"[\s\S]*?<span class="grow flex items-center gap-2">\s*<span[^>]*>([^<]+)<\/span>/g;
  for (const match of html.matchAll(rowRegex)) {
    const chId = match[2];
    const label = decodeHtml((match[3] || '').trim());
    if (!isSafeId(chId) || seen.has(chId)) continue;
    seen.add(chId);
    const num = normalizeChapterNumber(label);
    chapters.push({
      id: `weeb__${chId}`,
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt: match[1] || new Date().toISOString(),
      pageCount: 0,
      language: 'en',
      scanlator: 'Official',
      isOfficial: true,
    });
  }
  if (chapters.length === 0) {
    const fallbackRegex =
      /href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Za-z0-9]+)"[\s\S]{0,600}?<span[^>]*>\s*((?:Chapter|Episode|S\d+\s*Episode|Prologue|Special|Ch\.)[^<]*)<\/span>/gi;
    for (const match of html.matchAll(fallbackRegex)) {
      const chId = match[1];
      const label = decodeHtml((match[2] || '').trim());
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
        scanlator: 'Mudai',
      });
    }
  }
  return sortChaptersAsc(chapters);
}

async function getWeebCentralPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const chId = chapterId.replace(/^weeb__/, '').trim();
  const {text: html} = await nativeFetchText(
    `${WC_ORIGIN}/chapters/${encodeURIComponent(chId)}/images?is_prev=False&current_page=1&reading_style=long_strip`,
    {referer: `${WC_ORIGIN}/chapters/${encodeURIComponent(chId)}`},
  );
  const urls = [...html.matchAll(/<img[^>]+src="(https?:\/\/[^"]+)"/gi)]
    .map((m) => m[1])
    .filter((u) => !u.includes('/static/images/'));
  return urls.map((url, index) => ({index, url, referer: `${WC_ORIGIN}/`}));
}

// --- 4. MANGAKATANA (Complete Archive, Ranked by Top Views) ---
async function fetchMangaKatanaPageNative(
  query: string,
  format: 'all' | 'manhwa' | 'manga',
  page: number,
  limit: number,
  sourceId: string,
): Promise<NativeLiveSeriesItem[]> {
  let targetUrl: string;
  if (query) {
    targetUrl = `${MK_ORIGIN}/?search=${encodeURIComponent(query)}&search_by=book_name`;
  } else if (format === 'manhwa') {
    targetUrl =
      page > 1
        ? `${MK_ORIGIN}/genre/manhwa/page/${page}?order=views`
        : `${MK_ORIGIN}/genre/manhwa?order=views`;
  } else {
    targetUrl =
      page > 1
        ? `${MK_ORIGIN}/manga/page/${page}?order=views`
        : `${MK_ORIGIN}/manga?order=views`;
  }
  const {text: html, finalUrl} = await nativeFetchText(targetUrl, {referer: `${MK_ORIGIN}/`});

  const directMatch = finalUrl.match(/^https:\/\/mangakatana\.com\/manga\/([a-zA-Z0-9._-]+)\/?$/);
  if (directMatch) {
    const slug = directMatch[1];
    const title = decodeHtml(
      html.match(/<h1 class="heading"[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim() || slug,
    );
    const cover =
      html.match(/<div class="cover">[\s\S]*?<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1] || '';
    const genres = [
      ...(html.match(/<div class="genres">([\s\S]*?)<\/div>/i)?.[1] || '').matchAll(/>([^<]+)<\/a>/g),
    ]
      .map((m) => decodeHtml(m[1].trim()))
      .filter(Boolean)
      .slice(0, 6);
    const summary = stripHtml(html.match(/<div class="summary">[\s\S]*?<p>([\s\S]*?)<\/p>/i)?.[1]);
    const isManhwa = genres.some((g) => /manhwa|manhua|webtoon/i.test(g));
    return [
      {
        id: `mk__${encodeMkToken(slug)}`.slice(0, 128),
        sourceId,
        provider: 'mangakatana',
        title,
        englishTitle: title,
        author: 'Mudai',
        format: format === 'manhwa' ? 'manhwa' : format === 'manga' ? 'manga' : isManhwa ? 'manhwa' : 'manga',
        status: normalizeStatus(html.match(/class="value status[^"]*">([^<]+)</i)?.[1]),
        genres: genres.length ? genres : ['Action', 'Adventure'],
        coverUrl: cover,
        coverReferer: `${MK_ORIGIN}/`,
        synopsis: summary || 'Complete chapter archive on Mudai.',
        chapterCount: 0,
        updatedAt: new Date().toISOString(),
      },
    ];
  }

  const listChunk = html.split('id="book_list"')[1] || html;
  const blocks = listChunk.split('<div class="item"');
  const items: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < blocks.length && items.length < limit; i++) {
    const block = blocks[i];
    const linkMatch = block.match(/href="https:\/\/mangakatana\.com\/manga\/([a-zA-Z0-9._-]+)"/);
    if (!linkMatch) continue;
    const slug = linkMatch[1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    const titleMatch = block.match(/<h3 class="title">[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
    const title = decodeHtml(
      (titleMatch?.[1] || slug.replace(/\.\d+$/, '').replace(/-/g, ' ')).trim(),
    );
    if (query && !matchesSearchTokensNative(query, title, slug.replace(/\.\d+$/, '').replace(/-/g, ' '))) continue;
    const coverMatch =
      block.match(/srcset="(https?:\/\/[^"]+\.webp)"/i) ||
      block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i);
    const statusMatch = block.match(/<div class="status[^"]*">[\s\S]*?<\/i>\s*([^<]+)<\/div>/i);
    const genresHtml = block.match(/<div class="genres[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
    const genres = [...genresHtml.matchAll(/<a[^>]*>([^<]+)<\/a>/g)]
      .map((m) => decodeHtml(m[1].trim()))
      .filter(Boolean)
      .slice(0, 6);
    const summaryHtml = block.match(/<div class="summary[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
    const chNumMatch = block.match(/Update chapter\s*(\d+(?:\.\d+)?)/i);
    const isManhwa =
      format === 'manhwa' || genres.some((g) => /manhwa|manhua|webtoon/i.test(g));
    if (format === 'manga' && isManhwa) continue;
    items.push({
      id: `mk__${encodeMkToken(slug)}`.slice(0, 128),
      sourceId,
      provider: 'mangakatana',
      title,
      englishTitle: title,
      author: 'Mudai',
      format: isManhwa ? 'manhwa' : 'manga',
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl: coverMatch?.[1] || '',
      coverReferer: `${MK_ORIGIN}/`,
      synopsis: stripHtml(summaryHtml) || 'Complete chapter archive on Mudai.',
      chapterCount: chNumMatch ? Math.round(Number(chNumMatch[1])) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

async function searchMangaKatanaNative(
  query: string,
  format: 'all' | 'manhwa' | 'manga',
  page: number,
  limit: number,
  sourceId = 'mangakatana',
): Promise<NativeLiveSeriesItem[]> {
  if (!query && limit > 30) {
    const p1 = (page - 1) * 2 + 1;
    const p2 = p1 + 1;
    const [r1, r2] = await Promise.allSettled([
      fetchMangaKatanaPageNative('', format, p1, 30, sourceId),
      fetchMangaKatanaPageNative('', format, p2, 30, sourceId),
    ]);
    const combined: NativeLiveSeriesItem[] = [];
    const seen = new Set<string>();
    for (const res of [r1, r2]) {
      if (res.status !== 'fulfilled') continue;
      for (const item of res.value) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined.slice(0, limit);
  }
  return fetchMangaKatanaPageNative(query, format, page, limit, sourceId);
}

async function getMangaKatanaChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const safeSlug = seriesId.replace(/^mk__/, '').trim();
  const slug = decodeMkToken(safeSlug);
  const {text: html} = await nativeFetchText(`${MK_ORIGIN}/manga/${encodeURIComponent(slug)}`, {
    referer: `${MK_ORIGIN}/`,
  });
  const chSection = html.split('<div class="chapters">')[1]?.split('<div id="related"')[0] || html;
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rowRe = new RegExp(
    `href="https://mangakatana\\.com/manga/${escapedSlug}/([a-zA-Z0-9._-]+)"[^>]*>([^<]+)</a>`,
    'g',
  );
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  for (const match of chSection.matchAll(rowRe)) {
    const chSlug = match[1];
    const label = decodeHtml(match[2].trim());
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
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getMangaKatanaPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const raw = chapterId.replace(/^mk__/, '');
  const sep = raw.lastIndexOf('__');
  const slug = decodeMkToken(raw.slice(0, sep));
  const chSlug = decodeMkToken(raw.slice(sep + 2));
  const {text: html} = await nativeFetchText(
    `${MK_ORIGIN}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chSlug)}`,
    {referer: `${MK_ORIGIN}/`},
  );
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

// --- 5. MANGAPILL (Complete Archive) ---
async function searchMangaPillNative(
  query: string,
  limit: number,
  sourceId = 'mudai_all',
): Promise<NativeLiveSeriesItem[]> {
  const q = query.trim();
  const targetUrl = q
    ? `${MP_ORIGIN}/search?q=${encodeURIComponent(q)}&type=&status=`
    : `${MP_ORIGIN}/search?q=&type=manga&status=publishing`;
  const {text: html} = await nativeFetchText(targetUrl, {referer: `${MP_ORIGIN}/`});
  const items: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
  const cardRegex =
    /<a[^>]+href="\/manga\/(\d+)\/([a-zA-Z0-9_-]+)"[\s\S]{0,1200}?data-src="(https?:\/\/[^"]+)"[\s\S]{0,700}?<div[^>]+class="[^"]*leading-tight[^"]*"[^>]*>([^<]+)<\/div>/g;
  for (const match of html.matchAll(cardRegex)) {
    const id = match[1];
    const slug = match[2].replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 70);
    const coverUrl = match[3];
    const rawLabel = decodeHtml(match[4].trim());
    const title =
      rawLabel && !rawLabel.startsWith('#')
        ? rawLabel
        : slug
            .split('-')
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
            .join(' ');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    items.push({
      id: `pill__${id}__${slug}`.slice(0, 128),
      sourceId,
      provider: 'mangapill',
      title,
      englishTitle: title,
      author: 'Mudai',
      format: 'manga',
      status: 'ongoing',
      genres: ['Manga'],
      coverUrl,
      coverReferer: `${MP_ORIGIN}/`,
      synopsis: 'Complete chapter archive on Mudai.',
      chapterCount: 0,
      updatedAt: new Date().toISOString(),
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function getMangaPillChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const parts = seriesId.replace(/^(?:pill|mp)__/, '').split('__');
  const numId = parts[0] || '';
  const slug = parts[1] || 'series';
  const {text: html} = await nativeFetchText(`${MP_ORIGIN}/manga/${numId}/${slug}`, {
    referer: `${MP_ORIGIN}/`,
  });
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  const re = /href="\/chapters\/(\d+-\d+)\/([^"]+)"[^>]*>([^<]+)<\/a>/g;
  for (const m of html.matchAll(re)) {
    const chKey = m[1];
    const label = decodeHtml(m[3].trim());
    if (seen.has(chKey)) continue;
    seen.add(chKey);
    const num = normalizeChapterNumber(label);
    chapters.push({
      id: `pill__${chKey}`.slice(0, 128),
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt: new Date().toISOString(),
      pageCount: 0,
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getMangaPillPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const parts = chapterId.replace(/^(?:pill|mp)__/, '').split('__');
  const chKey = parts[0] || '';
  const chSlug = parts[1] || 'chapter';
  const {text: html} = await nativeFetchText(`${MP_ORIGIN}/chapters/${chKey}/${chSlug}`, {
    referer: `${MP_ORIGIN}/`,
  });
  const urls = [...html.matchAll(/data-src="(https?:\/\/[^"]+)"/gi)].map((m) => m[1]);
  return urls.map((url, index) => ({index, url, referer: `${MP_ORIGIN}/`}));
}

function matchesSearchTokensNative(query: string, ...fields: string[]): boolean {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return true;
  const hay = fields.join(' ').toLowerCase();
  const matched = tokens.filter((t) => hay.includes(t)).length;
  return matched >= Math.max(1, Math.ceil(tokens.length * 0.6));
}

function parseRelativeTimeAgo(label?: string): string {
  if (!label) return new Date().toISOString();
  const direct = Date.parse(label);
  if (!Number.isNaN(direct)) return new Date(direct).toISOString();
  const m = label.toLowerCase().match(/(\d+)\s*(sec|min|hour|day|week|month|year)/);
  if (!m) return new Date().toISOString();
  const amount = Number(m[1]);
  const unit = m[2];
  const msMap: Record<string, number> = {
    sec: 1000,
    min: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 7 * 86_400_000,
    month: 30 * 86_400_000,
    year: 365 * 86_400_000,
  };
  return new Date(Date.now() - amount * (msMap[unit] || 86_400_000)).toISOString();
}

function resolveSiteImageUrl(raw: string, origin: string): string {
  const cleaned = decodeHtml((raw || '').trim());
  if (!cleaned || cleaned.startsWith('data:')) return '';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  return `${origin}${cleaned.startsWith('/') ? '' : '/'}${cleaned}`;
}

function upgradeVioletHdCover(rawUrl: string): string {
  const resolved = resolveSiteImageUrl(rawUrl, VIOLET_ORIGIN);
  if (!resolved) return '';
  return resolved.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp)$)/i, '');
}

function resolveMplusUrl(raw: string): string {
  return resolveSiteImageUrl(raw, MPLUS_ORIGIN);
}

// --- 6. INTERNAL ENGINE (Fast, Always Up-to-Date Manhwa) ---
async function searchVioletNative(
  query: string,
  page: number,
  limit: number,
  sourceId = 'mudai_manhwa',
): Promise<NativeLiveSeriesItem[]> {
  const targetUrl = query
    ? `${VIOLET_ORIGIN}/?s=${encodeURIComponent(query)}`
    : `${VIOLET_ORIGIN}/comics/?page=${page}&order=update`;
  const {text: html} = await nativeFetchText(targetUrl, {referer: `${VIOLET_ORIGIN}/`});
  const mainChunk = html.split('id="sidebar"')[0] || html;
  const blocks = mainChunk.split('<div class="bsx">');
  const items: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < blocks.length && items.length < limit; i++) {
    const block = blocks[i];
    const linkMatch = block.match(/href="https?:\/\/(?:www\.)?violetmanga\.com\/comics\/([a-zA-Z0-9_-]+)\/?"/i);
    if (!linkMatch) continue;
    const slug = linkMatch[1].trim();
    if (!isSafeId(slug) || seen.has(slug)) continue;
    seen.add(slug);

    const titleMatch =
      block.match(/<div class="tt"[^>]*>([\s\S]*?)<\/div>/i) ||
      block.match(/title="([^"]+)"/i);
    const title = stripHtml(titleMatch?.[1] || slug.replace(/-/g, ' '));
    if (query && !matchesSearchTokensNative(query, title, slug.replace(/-/g, ' '))) continue;
    const imgMatch =
      block.match(/data-lazy-src="([^"]+)"/i) ||
      block.match(/data-src="([^"]+)"/i) ||
      block.match(/<img[^>]+src="([^"]+)"/i);
    const chMatch = block.match(/<div class="epxs"[^>]*>([\s\S]*?)<\/div>/i);
    const chNum = chMatch ? Number(normalizeChapterNumber(stripHtml(chMatch[1]))) : 0;
    const typeMatch = block.match(/<span class="type[^"]*"[^>]*>([^<]+)<\/span>/i);

    items.push({
      id: `violet__${slug}`.slice(0, 180),
      sourceId,
      provider: 'violet',
      title: title || slug,
      englishTitle: title || slug,
      author: 'Mudai',
      format: normalizeFormat(typeMatch?.[1], 'manhwa'),
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl: upgradeVioletHdCover(imgMatch?.[1] || ''),
      coverReferer: `${VIOLET_ORIGIN}/`,
      synopsis: 'Latest HD manhwa & webtoon releases on Mudai.',
      chapterCount: Number.isFinite(chNum) ? Math.max(0, Math.round(chNum)) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

async function getVioletChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const slug = seriesId.replace(/^violet__/, '').trim();
  const {text: html} = await nativeFetchText(`${VIOLET_ORIGIN}/comics/${encodeURIComponent(slug)}/`, {
    referer: `${VIOLET_ORIGIN}/`,
  });
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  const liRegex =
    /<li[^>]*data-num="([^"]*)"[^>]*>[\s\S]*?href="https?:\/\/(?:www\.)?violetmanga\.com\/([a-zA-Z0-9_-]+)\/?"[\s\S]*?<span class="chapternum"[^>]*>([\s\S]*?)<\/span>(?:[\s\S]*?<span class="chapterdate"[^>]*>([\s\S]*?)<\/span>)?[\s\S]*?<\/li>/gi;
  for (const match of html.matchAll(liRegex)) {
    const dataNum = (match[1] || '').trim();
    const chSlug = (match[2] || '').trim();
    const label = stripHtml(match[3]);
    const dateLabel = stripHtml(match[4]);
    if (!chSlug || !isSafeId(chSlug) || seen.has(chSlug)) continue;
    seen.add(chSlug);
    const num = normalizeChapterNumber(dataNum || label);
    chapters.push({
      id: `violet__${chSlug}`.slice(0, 180),
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt: parseRelativeTimeAgo(dateLabel),
      pageCount: 0,
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getVioletPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const chSlug = chapterId.replace(/^violet__/, '').trim();
  const {text: html} = await nativeFetchText(`${VIOLET_ORIGIN}/${encodeURIComponent(chSlug)}/`, {
    referer: `${VIOLET_ORIGIN}/`,
  });
  let urls: string[] = [];
  const tsMatch = html.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\)\s*;/);
  if (tsMatch) {
    try {
      const parsed = JSON.parse(tsMatch[1]) as {sources?: Array<{images?: string[]}>};
      const firstSource = parsed.sources?.find((s) => Array.isArray(s.images) && s.images.length > 0);
      if (firstSource?.images) {
        urls = firstSource.images
          .map((u) => resolveSiteImageUrl(String(u || ''), VIOLET_ORIGIN))
          .filter((u) => /^https?:\/\//i.test(u));
      }
    } catch {
      // Fallback to DOM image scan
    }
  }
  if (urls.length === 0) {
    const readerChunk = html.split('id="readerarea"')[1]?.split('</article>')[0] || html;
    urls = [...readerChunk.matchAll(/<img[^>]+(?:data-lazy-src|data-src|src)="([^"]+)"/gi)]
      .map((m) => resolveSiteImageUrl(m[1], VIOLET_ORIGIN))
      .filter((u) => /\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u));
  }
  return urls.map((url, index) => ({index, url, referer: `${VIOLET_ORIGIN}/`}));
}

// --- 7. INTERNAL ENGINE (Action & Fantasy Manhwa) ---
async function searchRizzNative(
  query: string,
  page: number,
  limit: number,
  sourceId = 'mudai_manhwa',
): Promise<NativeLiveSeriesItem[]> {
  const targetUrl = `${RIZZ_ORIGIN}/series/?order=update`;
  const {text: html} = await nativeFetchText(targetUrl, {referer: `${RIZZ_ORIGIN}/`});
  const mainChunk = html.split('id="sidebar"')[0] || html;
  const blocks = mainChunk.split('<div class="bsx">');
  const allItems: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const linkMatch = block.match(/href="https?:\/\/(?:www\.)?rizzfables\.com\/series\/([a-zA-Z0-9_-]+)\/?"/i);
    if (!linkMatch) continue;
    const slug = linkMatch[1].trim();
    if (!isSafeId(slug) || seen.has(slug)) continue;
    seen.add(slug);

    const titleMatch =
      block.match(/<div class="tt"[^>]*>([\s\S]*?)<\/div>/i) ||
      block.match(/title="([^"]+)"/i);
    const title = stripHtml(titleMatch?.[1] || slug.replace(/^r\d+-/, '').replace(/-/g, ' '));
    if (query && !matchesSearchTokensNative(query, title, slug.replace(/^r\d+-/, '').replace(/-/g, ' '))) continue;
    const imgMatch =
      block.match(/data-lazy-src="([^"]+)"/i) ||
      block.match(/data-src="([^"]+)"/i) ||
      block.match(/<img[^>]+src="([^"]+)"/i);
    const coverUrl = resolveSiteImageUrl(imgMatch?.[1] || '', RIZZ_ORIGIN);
    const chMatch = block.match(/<div class="epxs"[^>]*>([\s\S]*?)<\/div>/i);
    const chNum = chMatch ? Number(normalizeChapterNumber(stripHtml(chMatch[1]))) : 0;

    allItems.push({
      id: `rizz__${slug}`.slice(0, 180),
      sourceId,
      provider: 'rizz',
      title: title || slug,
      englishTitle: title || slug,
      author: 'Mudai',
      format: 'manhwa',
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl,
      coverReferer: `${RIZZ_ORIGIN}/`,
      synopsis: 'Fast-updated full-color manhwa on Mudai.',
      chapterCount: Number.isFinite(chNum) ? Math.max(0, Math.round(chNum)) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  if (query) return allItems.slice(0, limit);
  const start = (page - 1) * limit;
  return allItems.slice(start, start + limit);
}

async function getRizzChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const slug = seriesId.replace(/^rizz__/, '').trim();
  const {text: html} = await nativeFetchText(`${RIZZ_ORIGIN}/series/${encodeURIComponent(slug)}`, {
    referer: `${RIZZ_ORIGIN}/`,
  });
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  const chRegex =
    /href="https?:\/\/(?:www\.)?rizzfables\.com\/chapter\/([a-zA-Z0-9_-]+)\/?"[\s\S]{0,400}?<span class="chapternum"[^>]*>([\s\S]*?)<\/span>(?:[\s\S]{0,200}?<span class="chapterdate"[^>]*>([\s\S]*?)<\/span>)?/gi;
  for (const match of html.matchAll(chRegex)) {
    const chSlug = (match[1] || '').trim();
    const label = stripHtml(match[2]);
    const dateLabel = stripHtml(match[3]);
    if (!chSlug || !isSafeId(chSlug) || seen.has(chSlug)) continue;
    seen.add(chSlug);
    const num = normalizeChapterNumber(label || chSlug);
    chapters.push({
      id: `rizz__${chSlug}`.slice(0, 180),
      seriesId,
      sourceId,
      number: num,
      title: label || `Chapter ${num}`,
      publishedAt: parseRelativeTimeAgo(dateLabel),
      pageCount: 0,
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  if (chapters.length === 0) {
    const fallbackRe = /href="https?:\/\/(?:www\.)?rizzfables\.com\/chapter\/([a-zA-Z0-9_-]+)\/?"/gi;
    for (const match of html.matchAll(fallbackRe)) {
      const chSlug = (match[1] || '').trim();
      if (!chSlug || !isSafeId(chSlug) || seen.has(chSlug)) continue;
      seen.add(chSlug);
      const numMatch = chSlug.match(/chapter[_-]?(\d+(?:[.-]\d+)?)/i);
      const num = normalizeChapterNumber(numMatch ? numMatch[1].replace(/-/g, '.') : chSlug);
      chapters.push({
        id: `rizz__${chSlug}`.slice(0, 180),
        seriesId,
        sourceId,
        number: num,
        title: `Chapter ${num}`,
        publishedAt: new Date().toISOString(),
        pageCount: 0,
        language: 'en',
        scanlator: 'Mudai',
      });
    }
  }
  return sortChaptersAsc(chapters);
}

async function getRizzPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const chSlug = chapterId.replace(/^rizz__/, '').trim();
  const {text: html} = await nativeFetchText(`${RIZZ_ORIGIN}/chapter/${encodeURIComponent(chSlug)}`, {
    referer: `${RIZZ_ORIGIN}/`,
  });
  const readerChunk = html.split('id="readerarea"')[1]?.split('</article>')[0] || html;
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const match of readerChunk.matchAll(/<img[^>]+(?:data-lazy-src|data-src|src)="([^"]+)"/gi)) {
    const url = resolveSiteImageUrl(match[1], RIZZ_ORIGIN);
    if (!url || seen.has(url)) continue;
    if (!/\.(jpe?g|png|webp|avif)/i.test(url)) continue;
    if (/logo|avatar|icon|discord|banner|promo|ad\./i.test(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls.map((url, index) => ({index, url, referer: `${RIZZ_ORIGIN}/`}));
}

// --- 8. INTERNAL ENGINE (Daily Updated Manhua & Manhwa) ---
async function searchManhuaPlusNative(
  query: string,
  page: number,
  limit: number,
  sourceId = 'mudai_manhwa',
): Promise<NativeLiveSeriesItem[]> {
  const targetUrl = query
    ? `${MPLUS_ORIGIN}/search?keyword=${encodeURIComponent(query)}`
    : `${MPLUS_ORIGIN}/all-manga/${page}?sort=latest-updated`;
  const {text: html} = await nativeFetchText(targetUrl, {referer: `${MPLUS_ORIGIN}/`});
  const items: NativeLiveSeriesItem[] = [];
  const seen = new Set<string>();
  const cardRegex =
    /<div class="b-img[^"]*">[\s\S]*?<a[^>]+href="https?:\/\/(?:www\.)?manhuaplus\.org\/manga\/([a-zA-Z0-9_-]+)\/?"[^>]*>[\s\S]*?<img[^>]+>[\s\S]*?<\/a>/gi;
  for (const match of html.matchAll(cardRegex)) {
    const slug = (match[1] || '').trim();
    if (!isSafeId(slug) || seen.has(slug)) continue;
    seen.add(slug);
    const fullTag = match[0];
    const titleAttr =
      fullTag.match(/title="([^"]+)"/i)?.[1] ||
      fullTag.match(/alt="([^"]+)"/i)?.[1] ||
      slug.replace(/-/g, ' ');
    const title = decodeHtml(titleAttr.trim());
    const imgRaw =
      fullTag.match(/data-src="([^"]+)"/i)?.[1] ||
      fullTag.match(/data-lazy-src="([^"]+)"/i)?.[1] ||
      fullTag.match(/<img[^>]+src="([^"]+)"/i)?.[1] ||
      '';
    items.push({
      id: `mplus__${slug}`.slice(0, 180),
      sourceId,
      provider: 'manhuaplus',
      title: title || slug,
      englishTitle: title || slug,
      author: 'Mudai',
      format: 'manhwa',
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl: resolveMplusUrl(imgRaw),
      coverReferer: `${MPLUS_ORIGIN}/`,
      synopsis: 'Daily updated manhua & manhwa on Mudai.',
      chapterCount: 0,
      updatedAt: new Date().toISOString(),
    });
    if (items.length >= limit) break;
  }
  return items;
}

async function getManhuaPlusChaptersNative(
  seriesId: string,
  sourceId: string,
): Promise<NativeLiveChapterItem[]> {
  const slug = seriesId.replace(/^mplus__/, '').trim();
  const {text: html} = await nativeFetchText(`${MPLUS_ORIGIN}/manga/${encodeURIComponent(slug)}`, {
    referer: `${MPLUS_ORIGIN}/`,
  });
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const chRe = new RegExp(
    `href="https?:\\/\\/(?:www\\.)?manhuaplus\\.org\\/manga\\/${escapedSlug}\\/([a-zA-Z0-9._-]+)\\/?"[^>]*>([\\s\\S]*?)<\\/a>`,
    'gi',
  );
  const chapters: NativeLiveChapterItem[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(chRe)) {
    const chSlug = (match[1] || '').trim();
    const label = stripHtml(match[2]);
    if (!chSlug || !isSafeId(chSlug) || seen.has(chSlug)) continue;
    if (/^(?:read\s+now|read\s+first|read\s+last|start\s+reading|continue)$/i.test(label)) continue;
    seen.add(chSlug);
    const numSource = /\d/.test(label) ? label : chSlug;
    const num = normalizeChapterNumber(numSource);
    chapters.push({
      id: `mplus__${slug}__${chSlug}`.slice(0, 180),
      seriesId,
      sourceId,
      number: num,
      title: /\d/.test(label) ? label : `Chapter ${num}`,
      publishedAt: new Date().toISOString(),
      pageCount: 0,
      language: 'en',
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

async function getManhuaPlusPagesNative(chapterId: string): Promise<NativeLivePageItem[]> {
  const raw = chapterId.replace(/^mplus__/, '');
  const sep = raw.lastIndexOf('__');
  const slug = raw.slice(0, sep);
  const chSlug = raw.slice(sep + 2);
  const chapterUrl = `${MPLUS_ORIGIN}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chSlug)}`;
  const {text: html} = await nativeFetchText(chapterUrl, {referer: `${MPLUS_ORIGIN}/`});
  const idMatch = html.match(/chapter_id\s*=\s*['"]?(\d+)['"]?/i);
  const urls: string[] = [];
  const seen = new Set<string>();
  if (idMatch) {
    try {
      const payload = await nativeFetchJson<{status?: boolean; html?: string}>(
        `${MPLUS_ORIGIN}/ajax/image/list/chap/${idMatch[1]}`,
        chapterUrl,
      );
      const imgHtml = payload.html || '';
      for (const m of imgHtml.matchAll(/(?:href|src)="(https?:\/\/[^"]+)"/gi)) {
        const u = m[1].trim();
        if (seen.has(u)) continue;
        if (/\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u)) {
          seen.add(u);
          urls.push(u);
        }
      }
    } catch {
      // Fallback to inline HTML scan
    }
  }
  if (urls.length === 0) {
    for (const m of html.matchAll(/<img[^>]+(?:data-src|src)="(https?:\/\/[^"]+)"/gi)) {
      const u = m[1].trim();
      if (seen.has(u)) continue;
      if (/\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
  }
  return urls.map((url, index) => ({index, url, referer: `${MPLUS_ORIGIN}/`}));
}

// --- UNIFIED ON-DEVICE DISPATCHER FOR ANDROID STANDALONE APK ---
export async function handleAndroidNativeApi<T>(
  input: string,
  init?: RequestInit,
): Promise<T | null> {
  if (!input.startsWith('/api/')) return null;

  // MangaDex API routes are intercepted natively in MainActivity.kt -> https://api.mangadex.org/*
  if (input.startsWith('/api/mangadex/')) {
    const res = await fetch(input, init);
    if (!res.ok) throw new Error(`MangaDex returned HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  // External source repository sync & validation directly on-device
  if (input === '/api/extensions/sync-repo' || input === '/api/extensions/validate-store') {
    const bodyObj = init?.body ? (JSON.parse(String(init.body)) as {repoUrl?: string}) : {};
    const repoUrl = (bodyObj.repoUrl || '').trim();
    if (!repoUrl) return null;
    const {text} = await nativeFetchText(repoUrl, {
      accept: 'application/json, text/plain, */*',
    });
    const parsed = JSON.parse(text) as unknown;
    return {
      ok: true,
      reachable: true,
      repoUrl,
      data: parsed,
    } as T;
  }

  if (input === '/api/extensions/fetch') {
    const bodyObj = init?.body ? (JSON.parse(String(init.body)) as {url?: string}) : {};
    const targetUrl = (bodyObj.url || '').trim();
    if (!targetUrl) return null;
    const {text} = await nativeFetchText(targetUrl);
    return {ok: true, status: 200, body: text} as T;
  }

  const parsedUrl = new URL(input, 'https://appassets.androidplatform.net');
  const path = parsedUrl.pathname;

  // 1. Live Provider Search: /api/sources/live/:provider/search
  const searchMatch = path.match(/^\/api\/sources\/live\/([^/]+)\/search$/);
  if (searchMatch) {
    const provider = decodeURIComponent(searchMatch[1]).toLowerCase();
    const q = (parsedUrl.searchParams.get('q') || '').trim();
    const formatParam = (parsedUrl.searchParams.get('format') || 'all').toLowerCase();
    const format: 'all' | 'manhwa' | 'manga' =
      formatParam === 'manhwa' ? 'manhwa' : formatParam === 'manga' ? 'manga' : 'all';
    const page = Math.max(1, Number(parsedUrl.searchParams.get('page') || 1));
    const limit = Math.max(12, Math.min(140, Number(parsedUrl.searchParams.get('limit') || 120)));

    let items: NativeLiveSeriesItem[] = [];
    if (provider === 'asura') {
      items = await searchAsuraNative(q, page, limit, 'asura');
    } else if (provider === 'violet') {
      items = await searchVioletNative(q, page, Math.min(limit, 60), 'violet');
    } else if (provider === 'rizz') {
      items = await searchRizzNative(q, page, Math.min(limit, 60), 'rizz');
    } else if (provider === 'manhuaplus') {
      items = await searchManhuaPlusNative(q, page, Math.min(limit, 48), 'manhuaplus');
    } else if (provider === 'flame') {
      items = await searchFlameNative(q, page, limit, 'flame');
    } else if (provider === 'weebcentral') {
      items = await searchWeebCentralNative(q, format, page, limit, 'weebcentral');
    } else if (provider === 'mangakatana') {
      items = await searchMangaKatanaNative(q, format, page, limit, 'mangakatana');
    } else if (provider === 'mangapill') {
      items = await searchMangaPillNative(q, Math.min(limit, 32), 'mangapill');
    } else if (provider === 'mudai_manhwa') {
      const settled = await Promise.allSettled([
        searchVioletNative(q, page, 36, 'mudai_manhwa'),
        searchAsuraNative(q, page, 40, 'mudai_manhwa'),
        searchRizzNative(q, page, 36, 'mudai_manhwa'),
        searchWeebCentralNative(q, 'manhwa', page, 48, 'mudai_manhwa'),
        searchFlameNative(q, page, 36, 'mudai_manhwa'),
        searchManhuaPlusNative(q, page, 32, 'mudai_manhwa'),
        searchMangaKatanaNative(q, 'manhwa', page, 36, 'mudai_manhwa'),
      ]);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<NativeLiveSeriesItem[]> => r.status === 'fulfilled')
        .map((r) => r.value);
      items = dedupeInterleave(lists, limit);
    } else if (provider === 'mudai_manga') {
      const settled = await Promise.allSettled([
        searchWeebCentralNative(q, 'manga', page, 64, 'mudai_manga'),
        searchMangaKatanaNative(q, 'manga', page, 54, 'mudai_manga'),
        page === 1 || Boolean(q) ? searchMangaPillNative(q, 32, 'mudai_manga') : Promise.resolve([]),
      ]);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<NativeLiveSeriesItem[]> => r.status === 'fulfilled')
        .map((r) => r.value);
      items = dedupeInterleave(lists, limit);
    } else if (provider === 'comix') {
      // Unified Mudai Hub: blends ALL 8 live manhwa, manhua, webtoon & manga engines directly on-device
      const settled = await Promise.allSettled([
        searchWeebCentralNative(q, format, page, 48, 'mudai_all'),
        format === 'manga' ? Promise.resolve([]) : searchVioletNative(q, page, 32, 'mudai_all'),
        format === 'manga' ? Promise.resolve([]) : searchAsuraNative(q, page, 36, 'mudai_all'),
        format === 'manga' ? Promise.resolve([]) : searchRizzNative(q, page, 32, 'mudai_all'),
        searchMangaKatanaNative(q, format, page, 36, 'mudai_all'),
        format === 'manga' ? Promise.resolve([]) : searchFlameNative(q, page, 32, 'mudai_all'),
        format === 'manga' ? Promise.resolve([]) : searchManhuaPlusNative(q, page, 28, 'mudai_all'),
        format === 'manhwa' || (page > 1 && !q)
          ? Promise.resolve([])
          : searchMangaPillNative(q, 28, 'mudai_all'),
      ]);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<NativeLiveSeriesItem[]> => r.status === 'fulfilled')
        .map((r) => r.value);
      items = dedupeInterleave(lists, limit);
    } else {
      return null;
    }

    return {provider, items} as T;
  }

  // 2. Live Chapters: /api/sources/live/chapters/:seriesId
  const chMatch = path.match(/^\/api\/sources\/live\/chapters\/([^/]+)$/);
  if (chMatch) {
    const seriesId = decodeURIComponent(chMatch[1]);
    const sourceId = parsedUrl.searchParams.get('sourceId') || 'mudai_all';
    if (seriesId.startsWith('asura__')) {
      return {chapters: await getAsuraChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('violet__')) {
      return {chapters: await getVioletChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('rizz__')) {
      return {chapters: await getRizzChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('mplus__')) {
      return {chapters: await getManhuaPlusChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('flame__')) {
      return {chapters: await getFlameChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('weeb__')) {
      return {chapters: await getWeebCentralChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('mk__')) {
      return {chapters: await getMangaKatanaChaptersNative(seriesId, sourceId)} as T;
    }
    if (seriesId.startsWith('pill__') || seriesId.startsWith('mp__')) {
      return {chapters: await getMangaPillChaptersNative(seriesId, sourceId)} as T;
    }
    return null;
  }

  // 3. Live Pages: /api/sources/live/pages/:chapterId
  const pgMatch = path.match(/^\/api\/sources\/live\/pages\/([^/]+)$/);
  if (pgMatch) {
    const chapterId = decodeURIComponent(pgMatch[1]);
    if (chapterId.startsWith('asura__')) {
      return {pages: await getAsuraPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('violet__')) {
      return {pages: await getVioletPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('rizz__')) {
      return {pages: await getRizzPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('mplus__')) {
      return {pages: await getManhuaPlusPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('flame__')) {
      return {pages: await getFlamePagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('weeb__')) {
      return {pages: await getWeebCentralPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('mk__')) {
      return {pages: await getMangaKatanaPagesNative(chapterId)} as T;
    }
    if (chapterId.startsWith('pill__') || chapterId.startsWith('mp__')) {
      return {pages: await getMangaPillPagesNative(chapterId)} as T;
    }
    return null;
  }

  return null;
}
