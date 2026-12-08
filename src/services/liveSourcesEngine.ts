const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export type LiveProviderId =
  | 'asura'
  | 'violet'
  | 'rizz'
  | 'manhuaplus'
  | 'comix'
  | 'weebcentral'
  | 'flame'
  | 'mangakatana'
  | 'mangapill'
  | 'mudai_manhwa'
  | 'mudai_manga';

export interface LiveSeriesItem {
  id: string;
  sourceId: string;
  provider: Exclude<LiveProviderId, 'mudai_manhwa' | 'mudai_manga'>;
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

export interface LiveChapterItem {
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

export interface LivePageItem {
  index: number;
  url: string;
  referer: string;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_.\-]{1,180}$/;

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

export function normalizeChapterNumber(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0';
  const s = String(raw).trim();
  if (!s) return '0';
  const num = Number(s);
  if (Number.isFinite(num)) {
    return String(num);
  }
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

function sanitizeSlugToken(raw: string, maxLen = 96): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
}

// ============================================================================
// 1. REAL ASURA SCANS (https://api.asurascans.com)
// ============================================================================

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
  id?: number;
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
    author: (raw.author || 'Mudai').trim() || 'Mudai',
    artist: raw.artist?.trim() || undefined,
    format: normalizeFormat(raw.type, 'manhwa'),
    status: normalizeStatus(raw.status),
    genres: genres.length ? genres : ['Action', 'Fantasy'],
    coverUrl: cover,
    coverReferer: ASURA_REFERER,
    synopsis: stripHtml(raw.description) || 'Read on Mudai.',
    chapterCount: Number(raw.chapter_count || 0),
    year: yearNum && Number.isFinite(yearNum) ? yearNum : undefined,
    updatedAt: raw.last_chapter_at || raw.updated_at || new Date().toISOString(),
  };
}

export async function searchAsura(params: {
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
  if (q) {
    url.searchParams.set('search', q);
  } else {
    url.searchParams.set('order', 'popular');
  }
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

export async function getAsuraChapters(
  seriesId: string,
  sourceId = 'asura',
): Promise<LiveChapterItem[]> {
  const slug = seriesId.replace(/^asura__/, '').trim();
  if (!isSafeId(slug)) throw new Error('Invalid Asura series identifier.');
  const resp = await fetch(`${ASURA_API_BASE}/series/${encodeURIComponent(slug)}/chapters`, {
    headers: ASURA_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Asura chapters returned HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    data?: Array<{
      id?: number;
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
    const chapterId = `asura__${slug}__${numToken}`.slice(0, 128);
    chapters.push({
      id: chapterId,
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

export async function getAsuraPages(chapterId: string): Promise<LivePageItem[]> {
  const raw = chapterId.replace(/^asura__/, '');
  const sep = raw.lastIndexOf('__');
  if (sep <= 0) throw new Error('Invalid Asura chapter identifier.');
  const slug = raw.slice(0, sep);
  const numToken = raw.slice(sep + 2);
  const num = decodeChapterNumToken(numToken);
  if (!isSafeId(slug) || !/^[0-9.]+$/.test(num)) {
    throw new Error('Invalid Asura chapter parameters.');
  }
  const resp = await fetch(
    `${ASURA_API_BASE}/series/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(num)}`,
    {
      headers: ASURA_HEADERS,
      signal: AbortSignal.timeout(12000),
    },
  );
  if (!resp.ok) throw new Error(`Asura chapter pages returned HTTP ${resp.status}`);
  const payload = (await resp.json()) as {
    data?: {
      chapter?: {
        pages?: Array<{url?: string; image_url?: string}>;
      };
      pages?: Array<{url?: string; image_url?: string}>;
    };
  };
  const pagesRaw = payload.data?.chapter?.pages || payload.data?.pages || [];
  return pagesRaw
    .map((p) => (p.url || p.image_url || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .map((url, index) => ({
      index,
      url,
      referer: ASURA_REFERER,
    }));
}

// ============================================================================
// 2. LEGACY COMIX BOOKMARK FALLBACK RECOVERY & RELATIVE TIME HELPER
// ============================================================================

const COMIX_ORIGIN = 'https://comix.to';

function matchesSearchTokens(query: string, ...fields: string[]): boolean {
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
  const parsedDirect = Date.parse(label);
  if (!Number.isNaN(parsedDirect)) return new Date(parsedDirect).toISOString();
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
    return {
      title,
      format: normalizeFormat(detailMatch?.[2], 'manhwa'),
    };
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
    const violetChs = await tryProvider(
      () => searchVioletScans({query: cleanTitle, limit: 6, sourceId}),
      getVioletScansChapters,
    );
    if (violetChs.length > 0) return violetChs;

    const asuraChs = await tryProvider(
      () => searchAsura({query: cleanTitle, limit: 6, sourceId}),
      getAsuraChapters,
    );
    if (asuraChs.length > 0) return asuraChs;

    const rizzChs = await tryProvider(
      () => searchRizzFables({query: cleanTitle, limit: 6, sourceId}),
      getRizzFablesChapters,
    );
    if (rizzChs.length > 0) return rizzChs;
  }
  const weebChs = await tryProvider(
    () => searchWeebCentral({query: cleanTitle, limit: 6, sourceId}),
    getWeebCentralChapters,
  );
  if (weebChs.length > 0) return weebChs;

  const pillChs = await tryProvider(
    () => searchMangaPill({query: cleanTitle, limit: 6, sourceId}),
    getMangaPillChapters,
  );
  if (pillChs.length > 0) return pillChs;

  if (format !== 'manhwa') {
    const asuraChs = await tryProvider(
      () => searchAsura({query: cleanTitle, limit: 6, sourceId}),
      getAsuraChapters,
    );
    if (asuraChs.length > 0) return asuraChs;
  }
  return [];
}

export async function getComixChapters(
  seriesId: string,
  sourceId = 'mudai_all',
): Promise<LiveChapterItem[]> {
  const hid = seriesId.replace(/^comix__/, '').trim();
  if (!isSafeId(hid)) throw new Error('Invalid series identifier.');

  const cached = comixChaptersCache.get(hid);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60_000) {
    return cached.chapters.map((c) => ({...c, seriesId, sourceId}));
  }

  const meta = await fetchComixTitleMetaFromSsr(hid);
  if (meta) {
    const recovered = await resolveFallbackChaptersByTitle(meta.title, meta.format, sourceId);
    if (recovered.length > 0) {
      const mapped = recovered.map((ch) => ({...ch, seriesId, sourceId}));
      comixChaptersCache.set(hid, {fetchedAt: Date.now(), chapters: mapped});
      return mapped;
    }
  }
  throw new Error('This legacy bookmark could not be resolved. Search for the title in Mudai Discover.');
}

export async function getComixPages(_chapterId: string): Promise<LivePageItem[]> {
  throw new Error('Please reload the chapter list for this title from Mudai.');
}

// ============================================================================
// 3. REAL WEEBCENTRAL (https://weebcentral.com — Complete Ch. 1..latest!)
// ============================================================================

const WEEBCENTRAL_ORIGIN = 'https://weebcentral.com';
const WEEBCENTRAL_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${WEEBCENTRAL_ORIGIN}/`,
};

export async function searchWeebCentral(params: {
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
  const articleRegex = /<article class="bg-base-300[\s\S]*?<\/article>\s*<\/section>[\s\S]*?<\/article>/g;
  // Split cleanly on top-level search cards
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
      author: decodeHtmlEntities((authorMatch?.[1] || 'Mudai').trim()),
      format: normalizeFormat(typeMatch?.[1], params.format === 'manhwa' ? 'manhwa' : 'manga'),
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl,
      coverReferer: `${WEEBCENTRAL_ORIGIN}/`,
      synopsis: 'High-resolution chapters on Mudai.',
      chapterCount: 0,
      year: yearMatch ? Number(yearMatch[1]) : undefined,
      updatedAt: new Date().toISOString(),
    });
  }
  void articleRegex;
  return items.slice(0, limit);
}

export async function getWeebCentralChapters(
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
      scanlator: 'Official',
      isOfficial: true,
    });
  }

  // Fallback parser if markup varies slightly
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
        scanlator: 'Mudai',
      });
    }
  }

  return sortChaptersAsc(chapters);
}

export async function getWeebCentralPages(chapterId: string): Promise<LivePageItem[]> {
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

  return urls.map((url, index) => ({
    index,
    url,
    referer: `${WEEBCENTRAL_ORIGIN}/`,
  }));
}

// ============================================================================
// 4. REAL MANGAPILL (https://mangapill.com — Complete Ch. 1..latest backup!)
// ============================================================================

const MANGAPILL_ORIGIN = 'https://mangapill.com';
const MANGAPILL_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${MANGAPILL_ORIGIN}/`,
};

export async function searchMangaPill(params: {
  query?: string;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const limit = Math.max(1, Math.min(32, params.limit || 24));
  const targetUrl = q
    ? `${MANGAPILL_ORIGIN}/search?q=${encodeURIComponent(q)}&type=&status=`
    : `${MANGAPILL_ORIGIN}/search?q=&type=manga&status=publishing`;
  const resp = await fetch(targetUrl, {
    headers: MANGAPILL_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`MangaPill returned HTTP ${resp.status}`);
  const html = await resp.text();

  const items: LiveSeriesItem[] = [];
  const seen = new Set<string>();
  const cardRegex =
    /<a[^>]+href="\/manga\/(\d+)\/([a-zA-Z0-9_-]+)"[\s\S]{0,1200}?data-src="(https?:\/\/[^"]+)"[\s\S]{0,700}?<div[^>]+class="[^"]*leading-tight[^"]*"[^>]*>([^<]+)<\/div>/g;

  for (const match of html.matchAll(cardRegex)) {
    const id = match[1];
    const slug = sanitizeSlugToken(match[2], 70);
    const coverUrl = match[3];
    const rawLabel = decodeHtmlEntities(match[4].trim());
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
      sourceId: params.sourceId || 'mangapill',
      provider: 'mangapill',
      title,
      englishTitle: title,
      author: 'Mudai',
      format: 'manga',
      status: 'ongoing',
      genres: ['Manga'],
      coverUrl,
      coverReferer: `${MANGAPILL_ORIGIN}/`,
      synopsis: 'Complete chapter archive on Mudai.',
      chapterCount: 0,
      updatedAt: new Date().toISOString(),
    });
    if (items.length >= limit) break;
  }

  // Fallback link parser for homepage trending/recent cards
  if (items.length === 0) {
    const simpleRegex = /href="\/manga\/(\d+)\/([a-zA-Z0-9_-]+)"/g;
    for (const match of html.matchAll(simpleRegex)) {
      const id = match[1];
      const slug = sanitizeSlugToken(match[2], 70);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const title = slug
        .split('-')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
      items.push({
        id: `pill__${id}__${slug}`.slice(0, 128),
        sourceId: params.sourceId || 'mangapill',
        provider: 'mangapill',
        title,
        englishTitle: title,
        author: 'Mudai',
        format: 'manga',
        status: 'ongoing',
        genres: ['Manga'],
        coverUrl: '',
        coverReferer: `${MANGAPILL_ORIGIN}/`,
        synopsis: 'Complete chapter archive on Mudai.',
        chapterCount: 0,
        updatedAt: new Date().toISOString(),
      });
      if (items.length >= limit) break;
    }
  }

  return items;
}

export async function getMangaPillChapters(
  seriesId: string,
  sourceId = 'mangapill',
): Promise<LiveChapterItem[]> {
  const parts = seriesId.replace(/^pill__/, '').split('__');
  const numId = parts[0] || '';
  const slug = parts[1] || 'series';
  if (!/^\d{1,12}$/.test(numId) || !isSafeId(slug)) {
    throw new Error('Invalid series identifier.');
  }
  const resp = await fetch(`${MANGAPILL_ORIGIN}/manga/${numId}/${encodeURIComponent(slug)}`, {
    headers: MANGAPILL_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Catalog chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const chapters: LiveChapterItem[] = [];
  const seen = new Set<string>();
  const chRegex =
    /href="\/chapters\/(\d+-\d+)\/([^"]+)"[^>]*>([^<]+)<\/a>/g;
  for (const match of html.matchAll(chRegex)) {
    const chCode = match[1];
    const label = decodeHtmlEntities(match[3].trim());
    if (seen.has(chCode)) continue;
    seen.add(chCode);
    const num = normalizeChapterNumber(label);
    chapters.push({
      id: `pill__${chCode}`,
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

export async function getMangaPillPages(chapterId: string): Promise<LivePageItem[]> {
  const chCode = chapterId.replace(/^pill__/, '').trim();
  if (!/^\d+-\d+$/.test(chCode)) {
    throw new Error('Invalid MangaPill chapter identifier.');
  }
  const resp = await fetch(`${MANGAPILL_ORIGIN}/chapters/${chCode}/chapter`, {
    headers: MANGAPILL_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`MangaPill pages returned HTTP ${resp.status}`);
  const html = await resp.text();
  const urls = [...html.matchAll(/data-src="(https?:\/\/[^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => /\.(jpe?g|png|webp|avif)/i.test(u));

  return urls.map((url, index) => ({
    index,
    url,
    referer: `${MANGAPILL_ORIGIN}/`,
  }));
}

// ============================================================================
// 5. REAL FLAME COMICS (https://flamecomics.xyz — Complete Ch. 1..latest!)
// ============================================================================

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

export async function searchFlame(params: {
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
    : [...catalog].sort((a, b) => Number(b.chapter_count || 0) - Number(a.chapter_count || 0));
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
        author: 'Mudai',
        format: 'manhwa',
        status: normalizeStatus(s.status),
        genres: ['Action', 'Fantasy', 'Manhwa'],
        coverUrl,
        coverReferer: `${FLAME_ORIGIN}/`,
        synopsis: 'Full-color manhwa available on Mudai.',
        chapterCount: Number(s.chapter_count || 0),
        updatedAt: new Date().toISOString(),
      };
    })
    .filter((x): x is LiveSeriesItem => Boolean(x));
}

export async function getFlameChapters(
  seriesId: string,
  sourceId = 'flame',
): Promise<LiveChapterItem[]> {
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
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

export async function getFlamePages(chapterId: string): Promise<LivePageItem[]> {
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

// ============================================================================
// 6. REAL MANGAKATANA (https://mangakatana.com — Complete Manga & Manhwa!)
// ============================================================================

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

async function fetchMangaKatanaSinglePage(params: {
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  page: number;
  limit: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(48, params.limit || 30));

  let targetUrl: string;
  if (q) {
    targetUrl = `${MK_ORIGIN}/?search=${encodeURIComponent(q)}&search_by=book_name`;
  } else if (params.format === 'manhwa') {
    targetUrl = page > 1 ? `${MK_ORIGIN}/genre/manhwa/page/${page}?order=views` : `${MK_ORIGIN}/genre/manhwa?order=views`;
  } else {
    targetUrl = page > 1 ? `${MK_ORIGIN}/manga/page/${page}?order=views` : `${MK_ORIGIN}/manga?order=views`;
  }

  const resp = await fetch(targetUrl, {
    headers: MK_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`MangaKatana returned HTTP ${resp.status}`);
  const finalUrl = resp.url || targetUrl;
  const html = await resp.text();

  // Exact single-hit search redirects directly to /manga/<slug>
  const directMatch = finalUrl.match(/^https:\/\/mangakatana\.com\/manga\/([a-zA-Z0-9._-]+)\/?$/);
  if (directMatch) {
    const slug = directMatch[1];
    const title = decodeHtmlEntities(
      html.match(/<h1 class="heading"[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim() || slug,
    );
    const cover =
      html.match(/<div class="cover">[\s\S]*?<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1] || '';
    const genres = [...(html.match(/<div class="genres">([\s\S]*?)<\/div>/i)?.[1] || '').matchAll(/>([^<]+)<\/a>/g)]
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
        author: 'Mudai',
        format: params.format === 'manhwa' ? 'manhwa' : params.format === 'manga' ? 'manga' : isManhwa ? 'manhwa' : 'manga',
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
    const title = decodeHtmlEntities((titleMatch?.[1] || slug.replace(/\.\d+$/, '').replace(/-/g, ' ')).trim());
    if (q && !matchesSearchTokens(q, title, slug.replace(/\.\d+$/, '').replace(/-/g, ' '))) continue;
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
      author: 'Mudai',
      format: isManhwa ? 'manhwa' : 'manga',
      status: normalizeStatus(statusMatch?.[1]),
      genres: genres.length ? genres : ['Action', 'Adventure'],
      coverUrl,
      coverReferer: `${MK_ORIGIN}/`,
      synopsis: stripHtml(summaryHtml) || 'Complete chapter archive on Mudai.',
      chapterCount: chNumMatch ? Math.round(Number(chNumMatch[1])) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

export async function searchMangaKatana(params: {
  query?: string;
  format?: 'all' | 'manhwa' | 'manga';
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(30, params.page || 1));
  const limit = Math.max(1, Math.min(60, params.limit || 48));
  if (!q && limit > 30) {
    const p1 = (page - 1) * 2 + 1;
    const p2 = p1 + 1;
    const [r1, r2] = await Promise.allSettled([
      fetchMangaKatanaSinglePage({...params, query: '', page: p1, limit: 30}),
      fetchMangaKatanaSinglePage({...params, query: '', page: p2, limit: 30}),
    ]);
    const lists: LiveSeriesItem[][] = [];
    if (r1.status === 'fulfilled' && r1.value.length) lists.push(r1.value);
    if (r2.status === 'fulfilled' && r2.value.length) lists.push(r2.value);
    if (lists.length) return dedupeSeriesByTitle(lists, limit);
  }
  return fetchMangaKatanaSinglePage({
    query: q,
    format: params.format,
    page,
    limit,
    sourceId: params.sourceId,
  });
}

export async function getMangaKatanaChapters(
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
      scanlator: 'Mudai',
    });
  }
  return sortChaptersAsc(chapters);
}

export async function getMangaKatanaPages(chapterId: string): Promise<LivePageItem[]> {
  const raw = chapterId.replace(/^mk__/, '');
  const sep = raw.lastIndexOf('__');
  if (sep <= 0) throw new Error('Invalid MangaKatana chapter identifier.');
  const slug = decodeMkToken(raw.slice(0, sep));
  const chSlug = decodeMkToken(raw.slice(sep + 2));
  if (!isSafeId(slug) || !isSafeId(chSlug)) {
    throw new Error('Invalid MangaKatana chapter parameters.');
  }
  const resp = await fetch(`${MK_ORIGIN}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chSlug)}`, {
    headers: MK_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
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
  return urls.map((url, index) => ({
    index,
    url,
    referer: `${MK_ORIGIN}/`,
  }));
}

// ============================================================================
// 7. REAL VIOLET SCANS (https://violetmanga.com — Fast, Always Up-to-Date Manhwa)
// ============================================================================

const VIOLET_ORIGIN = 'https://violetmanga.com';
const VIOLET_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${VIOLET_ORIGIN}/`,
};

function resolveSiteImageUrl(raw: string, origin: string): string {
  const cleaned = decodeHtmlEntities((raw || '').trim());
  if (!cleaned || cleaned.startsWith('data:')) return '';
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  return `${origin}${cleaned.startsWith('/') ? '' : '/'}${cleaned}`;
}

function upgradeVioletHdCover(rawUrl: string): string {
  const resolved = resolveSiteImageUrl(rawUrl, VIOLET_ORIGIN);
  if (!resolved) return '';
  // Upgrade WordPress thumbnail (e.g. -210x300.jpg) to original full-HD artwork
  return resolved.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp)$)/i, '');
}

export async function searchVioletScans(params: {
  query?: string;
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(25, params.page || 1));
  const limit = Math.max(1, Math.min(60, params.limit || 36));
  const targetUrl = q
    ? `${VIOLET_ORIGIN}/?s=${encodeURIComponent(q)}`
    : `${VIOLET_ORIGIN}/comics/?page=${page}&order=update`;

  const resp = await fetch(targetUrl, {
    headers: VIOLET_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Catalog returned HTTP ${resp.status}`);
  const html = await resp.text();

  const mainChunk = html.split('id="sidebar"')[0] || html;
  const blocks = mainChunk.split('<div class="bsx">');
  const items: LiveSeriesItem[] = [];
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
    if (q && !matchesSearchTokens(q, title, slug.replace(/-/g, ' '))) continue;
    const imgMatch =
      block.match(/data-lazy-src="([^"]+)"/i) ||
      block.match(/data-src="([^"]+)"/i) ||
      block.match(/<img[^>]+src="([^"]+)"/i);
    const coverUrl = upgradeVioletHdCover(imgMatch?.[1] || '');
    const chMatch = block.match(/<div class="epxs"[^>]*>([\s\S]*?)<\/div>/i);
    const chNum = chMatch ? Number(normalizeChapterNumber(stripHtml(chMatch[1]))) : 0;
    const typeMatch = block.match(/<span class="type[^"]*"[^>]*>([^<]+)<\/span>/i);

    items.push({
      id: `violet__${slug}`.slice(0, 180),
      sourceId: params.sourceId || 'mudai_all',
      provider: 'violet',
      title: title || slug,
      englishTitle: title || slug,
      author: 'Mudai',
      format: normalizeFormat(typeMatch?.[1], 'manhwa'),
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl,
      coverReferer: `${VIOLET_ORIGIN}/`,
      synopsis: 'Latest HD manhwa & webtoon releases on Mudai.',
      chapterCount: Number.isFinite(chNum) ? Math.max(0, Math.round(chNum)) : 0,
      updatedAt: new Date().toISOString(),
    });
  }
  return items;
}

export async function getVioletScansChapters(
  seriesId: string,
  sourceId = 'mudai_manhwa',
): Promise<LiveChapterItem[]> {
  const slug = seriesId.replace(/^violet__/, '').trim();
  if (!isSafeId(slug)) throw new Error('Invalid series identifier.');

  const resp = await fetch(`${VIOLET_ORIGIN}/comics/${encodeURIComponent(slug)}/`, {
    headers: VIOLET_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const chapters: LiveChapterItem[] = [];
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

export async function getVioletScansPages(chapterId: string): Promise<LivePageItem[]> {
  const chSlug = chapterId.replace(/^violet__/, '').trim();
  if (!isSafeId(chSlug)) throw new Error('Invalid chapter identifier.');

  const resp = await fetch(`${VIOLET_ORIGIN}/${encodeURIComponent(chSlug)}/`, {
    headers: VIOLET_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Chapter pages returned HTTP ${resp.status}`);
  const html = await resp.text();

  let urls: string[] = [];
  const tsMatch = html.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\)\s*;/);
  if (tsMatch) {
    try {
      const parsed = JSON.parse(tsMatch[1]) as {
        sources?: Array<{images?: string[]}>;
      };
      const firstSource = parsed.sources?.find((s) => Array.isArray(s.images) && s.images.length > 0);
      if (firstSource?.images) {
        urls = firstSource.images
          .map((u) => resolveSiteImageUrl(String(u || ''), VIOLET_ORIGIN))
          .filter((u) => /^https?:\/\//i.test(u));
      }
    } catch {
      // Fall through to DOM fallback
    }
  }

  if (urls.length === 0) {
    const readerChunk = html.split('id="readerarea"')[1]?.split('</article>')[0] || html;
    urls = [...readerChunk.matchAll(/<img[^>]+(?:data-lazy-src|data-src|src)="([^"]+)"/gi)]
      .map((m) => resolveSiteImageUrl(m[1], VIOLET_ORIGIN))
      .filter((u) => /\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u));
  }

  return urls.map((url, index) => ({
    index,
    url,
    referer: `${VIOLET_ORIGIN}/`,
  }));
}

// ============================================================================
// 8. INTERNAL LIVE ENGINE (Action & Fantasy Manhwa)
// ============================================================================

const RIZZ_ORIGIN = 'https://rizzfables.com';
const RIZZ_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${RIZZ_ORIGIN}/`,
};

export async function searchRizzFables(params: {
  query?: string;
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(20, params.page || 1));
  const limit = Math.max(1, Math.min(60, params.limit || 36));
  // Fetch full series catalog and filter cleanly on-server when searching (/?s= returns sidebar widgets)
  const targetUrl = `${RIZZ_ORIGIN}/series/?order=update`;

  const resp = await fetch(targetUrl, {
    headers: RIZZ_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Catalog returned HTTP ${resp.status}`);
  const html = await resp.text();

  const mainChunk = html.split('id="sidebar"')[0] || html;
  const blocks = mainChunk.split('<div class="bsx">');
  const allItems: LiveSeriesItem[] = [];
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
    if (q && !matchesSearchTokens(q, title, slug.replace(/^r\d+-/, '').replace(/-/g, ' '))) continue;
    const imgMatch =
      block.match(/data-lazy-src="([^"]+)"/i) ||
      block.match(/data-src="([^"]+)"/i) ||
      block.match(/<img[^>]+src="([^"]+)"/i);
    const coverUrl = resolveSiteImageUrl(imgMatch?.[1] || '', RIZZ_ORIGIN);
    const chMatch = block.match(/<div class="epxs"[^>]*>([\s\S]*?)<\/div>/i);
    const chNum = chMatch ? Number(normalizeChapterNumber(stripHtml(chMatch[1]))) : 0;

    allItems.push({
      id: `rizz__${slug}`.slice(0, 180),
      sourceId: params.sourceId || 'mudai_all',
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

  if (q) return allItems.slice(0, limit);
  const start = (page - 1) * limit;
  return allItems.slice(start, start + limit);
}

export async function getRizzFablesChapters(
  seriesId: string,
  sourceId = 'mudai_manhwa',
): Promise<LiveChapterItem[]> {
  const slug = seriesId.replace(/^rizz__/, '').trim();
  if (!isSafeId(slug)) throw new Error('Invalid series identifier.');

  const resp = await fetch(`${RIZZ_ORIGIN}/series/${encodeURIComponent(slug)}`, {
    headers: RIZZ_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const chapters: LiveChapterItem[] = [];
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

export async function getRizzFablesPages(chapterId: string): Promise<LivePageItem[]> {
  const chSlug = chapterId.replace(/^rizz__/, '').trim();
  if (!isSafeId(chSlug)) throw new Error('Invalid chapter identifier.');

  const resp = await fetch(`${RIZZ_ORIGIN}/chapter/${encodeURIComponent(chSlug)}`, {
    headers: RIZZ_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Chapter pages returned HTTP ${resp.status}`);
  const html = await resp.text();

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

  return urls.map((url, index) => ({
    index,
    url,
    referer: `${RIZZ_ORIGIN}/`,
  }));
}

// ============================================================================
// 9. INTERNAL LIVE ENGINE (Cultivation, Manhua & Manhwa)
// ============================================================================

const MPLUS_ORIGIN = 'https://manhuaplus.org';
const MPLUS_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: `${MPLUS_ORIGIN}/`,
};

function resolveMplusUrl(raw: string): string {
  return resolveSiteImageUrl(raw, MPLUS_ORIGIN);
}

export async function searchManhuaPlus(params: {
  query?: string;
  page?: number;
  limit?: number;
  sourceId?: string;
}): Promise<LiveSeriesItem[]> {
  const q = (params.query || '').trim();
  const page = Math.max(1, Math.min(25, params.page || 1));
  const limit = Math.max(1, Math.min(48, params.limit || 32));
  const targetUrl = q
    ? `${MPLUS_ORIGIN}/search?keyword=${encodeURIComponent(q)}`
    : `${MPLUS_ORIGIN}/all-manga/${page}?sort=latest-updated`;

  const resp = await fetch(targetUrl, {
    headers: MPLUS_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Catalog returned HTTP ${resp.status}`);
  const html = await resp.text();

  const items: LiveSeriesItem[] = [];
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
    const title = decodeHtmlEntities(titleAttr.trim());
    const imgRaw =
      fullTag.match(/data-src="([^"]+)"/i)?.[1] ||
      fullTag.match(/data-lazy-src="([^"]+)"/i)?.[1] ||
      fullTag.match(/<img[^>]+src="([^"]+)"/i)?.[1] ||
      '';
    const coverUrl = resolveMplusUrl(imgRaw);

    items.push({
      id: `mplus__${slug}`.slice(0, 180),
      sourceId: params.sourceId || 'mudai_manhwa',
      provider: 'manhuaplus',
      title: title || slug,
      englishTitle: title || slug,
      author: 'Mudai',
      format: 'manhwa',
      status: 'ongoing',
      genres: ['Action', 'Fantasy', 'Manhwa'],
      coverUrl,
      coverReferer: `${MPLUS_ORIGIN}/`,
      synopsis: 'Daily updated manhua & manhwa on Mudai.',
      chapterCount: 0,
      updatedAt: new Date().toISOString(),
    });
    if (items.length >= limit) break;
  }

  return items;
}

export async function getManhuaPlusChapters(
  seriesId: string,
  sourceId = 'mudai_manhwa',
): Promise<LiveChapterItem[]> {
  const slug = seriesId.replace(/^mplus__/, '').trim();
  if (!isSafeId(slug)) throw new Error('Invalid series identifier.');

  const resp = await fetch(`${MPLUS_ORIGIN}/manga/${encodeURIComponent(slug)}`, {
    headers: MPLUS_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`Chapters returned HTTP ${resp.status}`);
  const html = await resp.text();

  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const chRe = new RegExp(
    `href="https?:\\/\\/(?:www\\.)?manhuaplus\\.org\\/manga\\/${escapedSlug}\\/([a-zA-Z0-9._-]+)\\/?"[^>]*>([\\s\\S]*?)<\\/a>`,
    'gi',
  );
  const chapters: LiveChapterItem[] = [];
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

export async function getManhuaPlusPages(chapterId: string): Promise<LivePageItem[]> {
  const raw = chapterId.replace(/^mplus__/, '');
  const sep = raw.lastIndexOf('__');
  if (sep <= 0) throw new Error('Invalid ManhuaPlus chapter identifier.');
  const slug = raw.slice(0, sep);
  const chSlug = raw.slice(sep + 2);
  if (!isSafeId(slug) || !isSafeId(chSlug)) {
    throw new Error('Invalid ManhuaPlus chapter parameters.');
  }

  const chapterUrl = `${MPLUS_ORIGIN}/manga/${encodeURIComponent(slug)}/${encodeURIComponent(chSlug)}`;
  const resp = await fetch(chapterUrl, {
    headers: MPLUS_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) throw new Error(`ManhuaPlus chapter returned HTTP ${resp.status}`);
  const html = await resp.text();

  const idMatch = html.match(/chapter_id\s*=\s*['"]?(\d+)['"]?/i);
  let urls: string[] = [];
  if (idMatch) {
    const ajaxResp = await fetch(`${MPLUS_ORIGIN}/ajax/image/list/chap/${idMatch[1]}`, {
      headers: {
        ...MPLUS_HEADERS,
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: chapterUrl,
      },
      signal: AbortSignal.timeout(12000),
    });
    if (ajaxResp.ok) {
      const payload = (await ajaxResp.json()) as {status?: boolean; html?: string};
      const imgHtml = payload.html || '';
      const seen = new Set<string>();
      for (const m of imgHtml.matchAll(/(?:href|src)="(https?:\/\/[^"]+)"/gi)) {
        const u = m[1].trim();
        if (seen.has(u)) continue;
        if (/\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u)) {
          seen.add(u);
          urls.push(u);
        }
      }
    }
  }

  if (urls.length === 0) {
    const seen = new Set<string>();
    for (const m of html.matchAll(/<img[^>]+(?:data-src|src)="(https?:\/\/[^"]+)"/gi)) {
      const u = m[1].trim();
      if (seen.has(u)) continue;
      if (/\.(jpe?g|png|webp|avif)/i.test(u) && !/logo|avatar|banner|icon/i.test(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
  }

  return urls.map((url, index) => ({
    index,
    url,
    referer: `${MPLUS_ORIGIN}/`,
  }));
}

// ============================================================================
// 10. UNIFIED DISPATCHER (including resilient Comix, Manhwa & Manga hubs!)
// ============================================================================

function dedupeSeriesByTitle(lists: LiveSeriesItem[][], limit: number): LiveSeriesItem[] {
  const seen = new Set<string>();
  const merged: LiveSeriesItem[] = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  // Interleave results so every active source shines cleanly at the top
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

export async function searchLiveProvider(params: {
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
    case 'violet':
      return searchVioletScans({query: params.query, page, limit: Math.min(limit, 60), sourceId: 'violet'});
    case 'rizz':
      return searchRizzFables({query: params.query, page, limit: Math.min(limit, 60), sourceId: 'rizz'});
    case 'manhuaplus':
      return searchManhuaPlus({query: params.query, page, limit: Math.min(limit, 48), sourceId: 'manhuaplus'});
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
          .filter((r): r is PromiseFulfilledResult<LiveSeriesItem[]> => r.status === 'fulfilled' && r.value.length > 0)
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
      // Unified Mudai Hub: blends ALL 8 live manhwa, manhua, webtoon & manga engines in parallel
      const weebBaseOffset = (page - 1) * 64;
      const failoverCalls: Array<Promise<LiveSeriesItem[]>> =
        params.format === 'manhwa'
          ? [
              searchVioletScans({query: params.query, page, limit: 36, sourceId: 'mudai_all'}),
              searchAsura({query: params.query, page, limit: 40, sourceId: 'mudai_all'}),
              searchRizzFables({query: params.query, page, limit: 36, sourceId: 'mudai_all'}),
              searchWeebCentral({
                query: params.query,
                format: 'manhwa',
                limit: 32,
                offset: weebBaseOffset,
                sourceId: 'mudai_all',
              }),
              searchFlame({query: params.query, page, limit: 36, sourceId: 'mudai_all'}),
              searchManhuaPlus({query: params.query, page, limit: 32, sourceId: 'mudai_all'}),
              searchMangaKatana({
                query: params.query,
                format: 'manhwa',
                page,
                limit: 36,
                sourceId: 'mudai_all',
              }),
            ]
          : params.format === 'manga'
            ? [
                searchWeebCentral({
                  query: params.query,
                  format: 'manga',
                  limit: 32,
                  offset: weebBaseOffset,
                  sourceId: 'mudai_all',
                }),
                !params.query?.trim()
                  ? searchWeebCentral({
                      query: '',
                      format: 'manga',
                      limit: 32,
                      offset: weebBaseOffset + 32,
                      sourceId: 'mudai_all',
                    })
                  : Promise.resolve([] as LiveSeriesItem[]),
                searchMangaKatana({
                  query: params.query,
                  format: 'manga',
                  page,
                  limit: 54,
                  sourceId: 'mudai_all',
                }),
                page === 1 || Boolean(params.query?.trim())
                  ? searchMangaPill({query: params.query, limit: 32, sourceId: 'mudai_all'})
                  : Promise.resolve([] as LiveSeriesItem[]),
              ]
            : [
                searchWeebCentral({
                  query: params.query,
                  limit: 32,
                  offset: weebBaseOffset,
                  sourceId: 'mudai_all',
                }),
                searchVioletScans({query: params.query, page, limit: 32, sourceId: 'mudai_all'}),
                searchAsura({query: params.query, page, limit: 36, sourceId: 'mudai_all'}),
                searchRizzFables({query: params.query, page, limit: 32, sourceId: 'mudai_all'}),
                searchMangaKatana({
                  query: params.query,
                  page,
                  limit: 36,
                  sourceId: 'mudai_all',
                }),
                searchFlame({query: params.query, page, limit: 32, sourceId: 'mudai_all'}),
                searchManhuaPlus({query: params.query, page, limit: 28, sourceId: 'mudai_all'}),
                page === 1 || Boolean(params.query?.trim())
                  ? searchMangaPill({query: params.query, limit: 28, sourceId: 'mudai_all'})
                  : Promise.resolve([] as LiveSeriesItem[]),
              ];
      const settled = await Promise.allSettled(failoverCalls);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<LiveSeriesItem[]> => r.status === 'fulfilled' && r.value.length > 0)
        .map((r) => r.value);
      if (lists.length === 0) throw new Error('Unable to reach Mudai catalog right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 120));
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
    case 'mangapill':
      return searchMangaPill({query: params.query, limit, sourceId: 'mangapill'});
    case 'mudai_manhwa': {
      // Built-in Mudai Manhwa: latest-updated & top-popular Manhwa & Manhua across live scanlators
      const weebBaseOffset = (page - 1) * 64;
      const settled = await Promise.allSettled([
        searchVioletScans({query: params.query, page, limit: 36, sourceId: 'mudai_manhwa'}),
        searchAsura({query: params.query, page, limit: 40, sourceId: 'mudai_manhwa'}),
        searchRizzFables({query: params.query, page, limit: 36, sourceId: 'mudai_manhwa'}),
        searchWeebCentral({
          query: params.query,
          format: 'manhwa',
          limit: 32,
          offset: weebBaseOffset,
          sourceId: 'mudai_manhwa',
        }),
        searchFlame({query: params.query, page, limit: 36, sourceId: 'mudai_manhwa'}),
        searchManhuaPlus({query: params.query, page, limit: 32, sourceId: 'mudai_manhwa'}),
        searchMangaKatana({
          query: params.query,
          format: 'manhwa',
          page,
          limit: 36,
          sourceId: 'mudai_manhwa',
        }),
      ]);
      const lists = settled
        .filter((r): r is PromiseFulfilledResult<LiveSeriesItem[]> => r.status === 'fulfilled' && r.value.length > 0)
        .map((r) => r.value);
      if (lists.length === 0) throw new Error('Unable to reach Manhwa providers right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 120));
    }
    case 'mudai_manga': {
      // Built-in Mudai Manga: top-popularity Manga across live engines
      const weebBaseOffset = (page - 1) * 64;
      const [weebRes1, weebRes2, mkRes, pillRes] = await Promise.allSettled([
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
          limit: 54,
          sourceId: 'mudai_manga',
        }),
        page === 1 || Boolean(params.query?.trim())
          ? searchMangaPill({
              query: params.query,
              limit: 32,
              sourceId: 'mudai_manga',
            })
          : Promise.resolve([] as LiveSeriesItem[]),
      ]);
      const lists: LiveSeriesItem[][] = [];
      if (weebRes1.status === 'fulfilled' && weebRes1.value.length) lists.push(weebRes1.value);
      if (weebRes2.status === 'fulfilled' && weebRes2.value.length) lists.push(weebRes2.value);
      if (mkRes.status === 'fulfilled' && mkRes.value.length) lists.push(mkRes.value);
      if (pillRes.status === 'fulfilled' && pillRes.value.length) lists.push(pillRes.value);
      if (lists.length === 0) throw new Error('Unable to reach Manga providers right now.');
      return dedupeSeriesByTitle(lists, Math.max(limit, 120));
    }
  }
}

export async function getLiveChaptersBySeriesId(
  seriesId: string,
  sourceId?: string,
): Promise<LiveChapterItem[]> {
  if (seriesId.startsWith('asura__')) {
    return getAsuraChapters(seriesId, sourceId || 'asura');
  }
  if (seriesId.startsWith('violet__')) {
    return getVioletScansChapters(seriesId, sourceId || 'violet');
  }
  if (seriesId.startsWith('rizz__')) {
    return getRizzFablesChapters(seriesId, sourceId || 'rizz');
  }
  if (seriesId.startsWith('mplus__')) {
    return getManhuaPlusChapters(seriesId, sourceId || 'manhuaplus');
  }
  if (seriesId.startsWith('flame__')) {
    return getFlameChapters(seriesId, sourceId || 'flame');
  }
  if (seriesId.startsWith('mk__')) {
    return getMangaKatanaChapters(seriesId, sourceId || 'mangakatana');
  }
  if (seriesId.startsWith('comix__')) {
    return getComixChapters(seriesId, sourceId || 'comix');
  }
  if (seriesId.startsWith('weeb__')) {
    return getWeebCentralChapters(seriesId, sourceId || 'weebcentral');
  }
  if (seriesId.startsWith('pill__')) {
    return getMangaPillChapters(seriesId, sourceId || 'mangapill');
  }
  throw new Error(`Unsupported live series ID prefix: ${seriesId}`);
}

export async function getLivePagesByChapterId(chapterId: string): Promise<LivePageItem[]> {
  if (chapterId.startsWith('asura__')) {
    return getAsuraPages(chapterId);
  }
  if (chapterId.startsWith('violet__')) {
    return getVioletScansPages(chapterId);
  }
  if (chapterId.startsWith('rizz__')) {
    return getRizzFablesPages(chapterId);
  }
  if (chapterId.startsWith('mplus__')) {
    return getManhuaPlusPages(chapterId);
  }
  if (chapterId.startsWith('flame__')) {
    return getFlamePages(chapterId);
  }
  if (chapterId.startsWith('mk__')) {
    return getMangaKatanaPages(chapterId);
  }
  if (chapterId.startsWith('comix__')) {
    return getComixPages(chapterId);
  }
  if (chapterId.startsWith('weeb__')) {
    return getWeebCentralPages(chapterId);
  }
  if (chapterId.startsWith('pill__')) {
    return getMangaPillPages(chapterId);
  }
  throw new Error(`Unsupported live chapter ID prefix: ${chapterId}`);
}
