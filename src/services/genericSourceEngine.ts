import type {Chapter, SearchFilters, Series, SeriesFormat} from '../types/reader';

export interface EngineFetchResult {
  ok: boolean;
  status: number;
  body: string;
  finalUrl?: string;
  contentType?: string;
}

export type EngineFetcher = (
  url: string,
  options?: {method?: 'GET' | 'POST'; referer?: string; accept?: string},
) => Promise<EngineFetchResult>;

export type ImageUrlRewriter = (imageUrl: string, refererOrigin: string) => string;

const PLACEHOLDER_PACKAGE_PATTERNS = [
  /^outdated\s*app$/i,
  /^update\s*(your\s*)?app$/i,
  /^update\s+to\b/i,
  /^deprecated$/i,
  /^repo\s*(notice|info|warning)$/i,
  /^notice$/i,
  /^warning$/i,
  /outdated\s+app/i,
  /please\s+update/i,
  /\bmihon\b/i,
  /\btachiyomi\b/i,
];

const PLACEHOLDER_HOSTS = new Set([
  'example.com',
  'example.org',
  'localhost',
  '127.0.0.1',
  'mihon.app',
  'tachiyomi.org',
  'keiyoushi.github.io',
  'yuzono.github.io',
]);

export function isPlaceholderRepoEntry(name: string, endpointUrl: string): boolean {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length < 2) return true;
  if (PLACEHOLDER_PACKAGE_PATTERNS.some((re) => re.test(cleanName))) return true;

  if (!endpointUrl) return true;
  try {
    const parsed = new URL(endpointUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase();
    if (PLACEHOLDER_HOSTS.has(host) || host.endsWith('.local')) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

export function encodeRefId(prefix: 'u' | 'r', value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${prefix}_${b64}`;
}

export function decodeRefId(id: string): {prefix: 'u' | 'r'; value: string} | null {
  if (!id || id.length < 3 || (id[0] !== 'u' && id[0] !== 'r') || id[1] !== '_') {
    return null;
  }
  const prefix = id[0] as 'u' | 'r';
  const raw = id.slice(2).replace(/-/g, '+').replace(/_/g, '/');
  const padded = raw + '='.repeat((4 - (raw.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const value = new TextDecoder().decode(bytes);
    return {prefix, value};
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&#8217;|&rsquo;/g, "'")
    .replace(/&#8216;|&lsquo;/g, "'")
    .replace(/&#8220;|&ldquo;|&#8221;|&rdquo;/g, '"')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isNaN(code) ? '' : String.fromCodePoint(code);
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function resolveUrl(raw: string, base: string): string {
  const cleaned = decodeHtmlEntities(raw || '').trim();
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('javascript:') || cleaned.startsWith('#')) {
    return '';
  }
  try {
    const u = new URL(cleaned, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

function getRootDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return hostname.toLowerCase();
  return parts.slice(-2).join('.');
}

function inferFormatFromText(text: string, genres: string[] = []): SeriesFormat {
  const lower = `${text} ${genres.join(' ')}`.toLowerCase();
  if (lower.includes('manhwa') || lower.includes('webtoon') || lower.includes('manhua') || lower.includes('korean')) {
    return 'manhwa';
  }
  if (lower.includes('manga') || lower.includes('japanese') || lower.includes('seinen') || lower.includes('shonen')) {
    return 'manga';
  }
  return 'manhwa';
}

function matchesSearchFilters(series: Series, filters: SearchFilters): boolean {
  if (filters.format !== 'all' && series.format !== filters.format) return false;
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
    if (
      !series.author.toLowerCase().includes(a) &&
      !(series.artist?.toLowerCase().includes(a) ?? false)
    ) {
      return false;
    }
  }
  if (filters.genres.length > 0) {
    const lowerGenres = series.genres.map((g) => g.toLowerCase());
    if (!filters.genres.every((req) => lowerGenres.includes(req.toLowerCase()))) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Protocol 1: Standard OpenAPI Manga REST v5 detection (derived dynamically from user's baseUrl)
// ---------------------------------------------------------------------------
interface RestApiContext {
  apiBase: string;
  uploadsBase: string;
  origin: string;
}

function getRestApiCandidates(baseUrl: string): RestApiContext[] {
  try {
    const parsed = new URL(baseUrl);
    const rootDomain = getRootDomain(parsed.hostname);
    const origin = parsed.origin;
    const candidates: RestApiContext[] = [];
    if (parsed.hostname.startsWith('api.')) {
      candidates.push({
        apiBase: origin,
        uploadsBase: `https://uploads.${rootDomain}`,
        origin: `https://${rootDomain}`,
      });
    } else {
      candidates.push({
        apiBase: `https://api.${rootDomain}`,
        uploadsBase: `https://uploads.${rootDomain}`,
        origin,
      });
      candidates.push({
        apiBase: origin,
        uploadsBase: `https://uploads.${rootDomain}`,
        origin,
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

function pickLocalizedTitle(record?: Record<string, string>): {
  primary: string;
  english?: string;
  original?: string;
} {
  if (!record || typeof record !== 'object') return {primary: 'Untitled'};
  const en = record.en || record['en-us'] || record['ja-ro'] || record['ko-ro'];
  const orig = record.ja || record.ko || record.zh || record['zh-hk'];
  const firstVal = Object.values(record).find((v) => typeof v === 'string' && v.trim().length > 0);
  return {
    primary: (en || firstVal || orig || 'Untitled').trim(),
    english: en?.trim(),
    original: orig?.trim(),
  };
}

function mapRestMangaItem(
  item: Record<string, unknown>,
  sourceId: string,
  ctx: RestApiContext,
  rewriteImage: ImageUrlRewriter,
): Series | null {
  const id = String(item.id || '').trim();
  const attrs = (item.attributes || {}) as Record<string, unknown>;
  if (!id || !attrs) return null;

  const titles = pickLocalizedTitle(attrs.title as Record<string, string> | undefined);
  const altTitles = Array.isArray(attrs.altTitles)
    ? (attrs.altTitles as Array<Record<string, string>>)
    : [];
  let englishTitle = titles.english;
  let originalTitle = titles.original;
  for (const alt of altTitles) {
    if (!englishTitle && alt.en) englishTitle = alt.en.trim();
    if (!originalTitle && (alt.ja || alt.ko || alt.zh)) {
      originalTitle = (alt.ja || alt.ko || alt.zh || '').trim();
    }
  }

  const rels = Array.isArray(item.relationships)
    ? (item.relationships as Array<Record<string, unknown>>)
    : [];
  let author = 'Unknown Author';
  let artist: string | undefined;
  let coverFile = '';
  for (const rel of rels) {
    const rType = String(rel.type || '');
    const rAttrs = (rel.attributes || {}) as Record<string, unknown>;
    if (rType === 'author' && typeof rAttrs.name === 'string') {
      author = rAttrs.name;
    } else if (rType === 'artist' && typeof rAttrs.name === 'string') {
      artist = rAttrs.name;
    } else if (rType === 'cover_art' && typeof rAttrs.fileName === 'string') {
      coverFile = rAttrs.fileName;
    }
  }

  const tags = Array.isArray(attrs.tags) ? (attrs.tags as Array<Record<string, unknown>>) : [];
  const genres: string[] = [];
  for (const tag of tags) {
    const tAttrs = (tag.attributes || {}) as Record<string, unknown>;
    const tName = pickLocalizedTitle(tAttrs.name as Record<string, string> | undefined).primary;
    if (tName && tName !== 'Untitled' && !genres.includes(tName)) {
      genres.push(tName);
    }
  }

  const origLang = String(attrs.originalLanguage || '').toLowerCase();
  const format: SeriesFormat =
    origLang === 'ko' ||
    origLang === 'zh' ||
    origLang === 'zh-hk' ||
    genres.some((g) => g.toLowerCase().includes('long strip') || g.toLowerCase().includes('web comic'))
      ? 'manhwa'
      : 'manga';

  const rawStatus = String(attrs.status || 'ongoing').toLowerCase();
  const status: Series['status'] =
    rawStatus === 'completed' ? 'completed' : rawStatus === 'hiatus' ? 'hiatus' : 'ongoing';

  const desc = pickLocalizedTitle(attrs.description as Record<string, string> | undefined).primary;
  const rawCover = coverFile ? `${ctx.uploadsBase}/covers/${id}/${coverFile}.512.jpg` : '';

  return {
    id: encodeRefId('r', JSON.stringify({api: ctx.apiBase, up: ctx.uploadsBase, id})),
    sourceId,
    title: titles.primary,
    englishTitle: englishTitle || titles.primary,
    originalTitle,
    author,
    artist,
    format,
    status,
    genres: genres.slice(0, 8),
    coverUrl: rawCover ? rewriteImage(rawCover, ctx.origin) : '',
    synopsis: desc && desc !== 'Untitled' ? desc.slice(0, 1200) : 'No synopsis available.',
    year: typeof attrs.year === 'number' ? attrs.year : undefined,
    updatedAt: String(attrs.updatedAt || new Date().toISOString()),
  };
}

async function tryRestApiSearch(
  baseUrl: string,
  sourceId: string,
  filters: SearchFilters,
  fetcher: EngineFetcher,
  rewriteImage: ImageUrlRewriter,
): Promise<Series[] | null> {
  const candidates = getRestApiCandidates(baseUrl);
  for (const ctx of candidates) {
    const params = new URLSearchParams();
    params.set('limit', '28');
    params.append('includes[]', 'cover_art');
    params.append('includes[]', 'author');
    params.append('includes[]', 'artist');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    if (filters.query.trim()) {
      params.set('title', filters.query.trim());
    } else {
      params.set('order[followedCount]', 'desc');
    }
    if (filters.format === 'manhwa') {
      params.append('originalLanguage[]', 'ko');
      params.append('originalLanguage[]', 'zh');
    } else if (filters.format === 'manga') {
      params.append('originalLanguage[]', 'ja');
    }

    const probeUrl = `${ctx.apiBase}/manga?${params.toString()}`;
    try {
      const res = await fetcher(probeUrl, {accept: 'application/json'});
      if (!res.ok || !res.body) continue;
      const json = JSON.parse(res.body) as {result?: string; data?: unknown};
      if (json.result !== 'ok' || !Array.isArray(json.data)) continue;

      const list: Series[] = [];
      for (const rawItem of json.data) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        if (item.type !== 'manga') continue;
        const mapped = mapRestMangaItem(item, sourceId, ctx, rewriteImage);
        if (mapped) list.push(mapped);
      }

      return list.filter((s) => {
        if (filters.author.trim()) {
          const a = filters.author.trim().toLowerCase();
          if (
            !s.author.toLowerCase().includes(a) &&
            !(s.artist?.toLowerCase().includes(a) ?? false)
          ) {
            return false;
          }
        }
        if (filters.genres.length > 0) {
          const lowerGenres = s.genres.map((g) => g.toLowerCase());
          if (!filters.genres.every((req) => lowerGenres.includes(req.toLowerCase()))) return false;
        }
        return true;
      });
    } catch {
      // Not a standard REST manga API — continue to next candidate/protocol
    }
  }
  return null;
}

async function fetchRestSeriesDetail(
  ref: {api: string; up: string; id: string},
  sourceId: string,
  language: string,
  fetcher: EngineFetcher,
  rewriteImage: ImageUrlRewriter,
): Promise<{series: Series | null; chapters: Chapter[]}> {
  const ctx: RestApiContext = {apiBase: ref.api, uploadsBase: ref.up, origin: ref.api};
  let series: Series | null = null;
  try {
    const sRes = await fetcher(
      `${ref.api}/manga/${encodeURIComponent(ref.id)}?includes[]=cover_art&includes[]=author&includes[]=artist`,
      {accept: 'application/json'},
    );
    if (sRes.ok && sRes.body) {
      const sJson = JSON.parse(sRes.body) as {data?: Record<string, unknown>};
      if (sJson.data) {
        series = mapRestMangaItem(sJson.data, sourceId, ctx, rewriteImage);
      }
    }
  } catch {
    // ignore
  }

  const chapters: Chapter[] = [];
  try {
    const lang = (language || 'en').toLowerCase().slice(0, 5);
    const feedUrl = `${ref.api}/manga/${encodeURIComponent(ref.id)}/feed?limit=100&translatedLanguage[]=${encodeURIComponent(lang)}&includes[]=scanlation_group&order[chapter]=asc&contentRating[]=safe&contentRating[]=suggestive`;
    const cRes = await fetcher(feedUrl, {accept: 'application/json'});
    if (cRes.ok && cRes.body) {
      const cJson = JSON.parse(cRes.body) as {data?: Array<Record<string, unknown>>};
      for (const ch of cJson.data || []) {
        const chId = String(ch.id || '').trim();
        const attrs = (ch.attributes || {}) as Record<string, unknown>;
        if (!chId) continue;
        // Skip chapters hosted on external redirect-only URLs without hosted pages
        if (attrs.externalUrl && Number(attrs.pages || 0) === 0) continue;

        const rels = Array.isArray(ch.relationships)
          ? (ch.relationships as Array<Record<string, unknown>>)
          : [];
        let scanlator = 'No Group';
        for (const rel of rels) {
          if (rel.type === 'scanlation_group') {
            const rAttrs = (rel.attributes || {}) as Record<string, unknown>;
            if (typeof rAttrs.name === 'string' && rAttrs.name.trim()) {
              scanlator = rAttrs.name.trim();
              break;
            }
          }
        }

        const num = String(attrs.chapter || '0').trim() || '0';
        const title = String(attrs.title || '').trim() || `Chapter ${num}`;
        chapters.push({
          id: encodeRefId('r', JSON.stringify({api: ref.api, chId})),
          seriesId: encodeRefId('r', JSON.stringify(ref)),
          sourceId,
          number: num,
          title,
          publishedAt: String(attrs.publishAt || attrs.readableAt || new Date().toISOString()),
          pageCount: Number(attrs.pages || 0),
          language: String(attrs.translatedLanguage || lang),
          scanlator,
        });
      }
    }
  } catch {
    // ignore
  }

  return {series, chapters};
}

async function fetchRestChapterPages(
  ref: {api: string; chId: string},
  dataSaver: boolean,
  fetcher: EngineFetcher,
  rewriteImage: ImageUrlRewriter,
): Promise<string[]> {
  const res = await fetcher(`${ref.api}/at-home/server/${encodeURIComponent(ref.chId)}`, {
    accept: 'application/json',
  });
  if (!res.ok || !res.body) return [];
  const json = JSON.parse(res.body) as {
    baseUrl?: string;
    chapter?: {hash?: string; data?: string[]; dataSaver?: string[]};
  };
  const baseUrl = json.baseUrl;
  const hash = json.chapter?.hash;
  if (!baseUrl || !hash) return [];
  const files =
    dataSaver && Array.isArray(json.chapter?.dataSaver) && json.chapter!.dataSaver!.length > 0
      ? json.chapter!.dataSaver!
      : json.chapter?.data || [];
  const folder = dataSaver && json.chapter?.dataSaver?.length ? 'data-saver' : 'data';
  return files.map((file) => rewriteImage(`${baseUrl}/${folder}/${hash}/${file}`, ref.api));
}

// ---------------------------------------------------------------------------
// Protocol 2: Generic HTML / WordPress / Themesia / Madara / Next.js Parser
// ---------------------------------------------------------------------------
function extractFirstImageUrl(fragment: string, baseUrl: string): string {
  const imgTag = fragment.match(/<img\b[^>]*>/i)?.[0];
  if (!imgTag) return '';

  const attrOrder = [
    'data-src',
    'data-lazy-src',
    'data-original',
    'data-cfsrc',
    'data-url',
    'src',
  ];
  for (const attr of attrOrder) {
    const re = new RegExp(`\\b${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
    const hit = imgTag.match(re)?.[1];
    if (hit && !hit.startsWith('data:image/svg') && !hit.includes('blank.gif') && !hit.includes('loading')) {
      const resolved = resolveUrl(hit, baseUrl);
      if (resolved) return resolved;
    }
  }

  const srcset =
    imgTag.match(/\b(?:data-srcset|srcset)\s*=\s*["']([^"']+)["']/i)?.[1] || '';
  if (srcset) {
    const firstCandidate = srcset.split(',')[0]?.trim().split(/\s+/)[0] || '';
    const resolved = resolveUrl(firstCandidate, baseUrl);
    if (resolved) return resolved;
  }

  return '';
}

function isLikelySeriesUrl(url: URL, origin: string): boolean {
  if (url.origin !== origin) return false;
  const p = url.pathname.toLowerCase();
  if (p === '/' || p.length < 4) return false;
  if (
    /\/(wp-content|wp-admin|wp-json|login|register|account|profile|bookmarks|contact|about|privacy|terms|dmca|tag|tags|genre|genres|author|artist|page|category|search|blog|news|announcement)\b/.test(
      p,
    )
  ) {
    return false;
  }
  if (/\.(jpg|jpeg|png|webp|gif|svg|css|js|xml|json|ico|pdf|zip)$/i.test(p)) return false;
  if (/chapter[-_/]?\d+/i.test(p) || /\/ch[-_/]?\d+/i.test(p) || /episode[-_/]?\d+/i.test(p)) {
    return false;
  }
  return (
    /\/(series|manga|manhwa|manhua|comic|comics|title|titles|webtoon|read|book|books|work|works)\/[^/]+/i.test(
      p,
    ) || p.split('/').filter(Boolean).length >= 1
  );
}

function extractSeriesCardsFromHtml(
  html: string,
  pageUrl: string,
  sourceId: string,
  rewriteImage: ImageUrlRewriter,
): Series[] {
  const base = new URL(pageUrl);
  const origin = base.origin;
  const byUrl = new Map<string, Series>();

  // Strategy A: Anchor elements wrapping cover images (works on Madara, Themesia, Next.js, custom themes)
  const anchorRegex = /<a\b([^>]*?)href\s*=\s*["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const attrs = `${match[1]} ${match[3]}`;
    const rawHref = match[2];
    const inner = match[4];

    if (!inner.includes('<img') && !attrs.includes('title=')) continue;
    const resolvedHref = resolveUrl(rawHref, pageUrl);
    if (!resolvedHref) continue;

    let parsedHref: URL;
    try {
      parsedHref = new URL(resolvedHref);
    } catch {
      continue;
    }
    if (!isLikelySeriesUrl(parsedHref, origin)) continue;

    // Require either a clear series path segment OR an embedded cover <img>
    const hasImg = inner.includes('<img');
    const hasSeriesPath = /\/(series|manga|manhwa|manhua|comic|comics|title|webtoon|read|book)\/[^/]+/i.test(
      parsedHref.pathname,
    );
    if (!hasImg && !hasSeriesPath) continue;

    const imgUrl = extractFirstImageUrl(inner, pageUrl);
    if (!imgUrl && !hasSeriesPath) continue;

    // Skip obvious site logos / avatars
    if (imgUrl && /(logo|favicon|avatar|icon|discord|banner|ads?)\b/i.test(imgUrl) && !hasSeriesPath) {
      continue;
    }

    const titleAttr = attrs.match(/\btitle\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const altAttr = inner.match(/\balt\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const headingText = inner.match(/<(?:h[1-5]|span|div|p)[^>]*class="[^"]*(?:title|tt|name)[^"]*"[^>]*>([\s\S]*?)<\/(?:h[1-5]|span|div|p)>/i)?.[1] || '';
    const rawText = stripTags(headingText || inner);

    const candidateTitle = decodeHtmlEntities(titleAttr || altAttr || rawText)
      .replace(/\s*(chapter|ch\.?)\s*\d+.*$/i, '')
      .trim();

    if (!candidateTitle || candidateTitle.length < 2 || candidateTitle.length > 160) continue;
    if (/^(home|menu|search|login|register|next|prev|previous|read more|view all|latest|popular|bookmarks?)$/i.test(candidateTitle)) {
      continue;
    }

    const canonical = `${parsedHref.origin}${parsedHref.pathname.replace(/\/+$/, '')}`;
    const existing = byUrl.get(canonical);
    if (existing) {
      if (!existing.coverUrl && imgUrl) {
        existing.coverUrl = rewriteImage(imgUrl, origin);
      }
      if (candidateTitle.length > existing.title.length && candidateTitle.length < 90) {
        existing.title = candidateTitle;
      }
      continue;
    }

    byUrl.set(canonical, {
      id: encodeRefId('u', canonical),
      sourceId,
      title: candidateTitle,
      author: base.hostname,
      format: inferFormatFromText(`${parsedHref.pathname} ${candidateTitle}`),
      status: 'ongoing',
      genres: [],
      coverUrl: imgUrl ? rewriteImage(imgUrl, origin) : '',
      synopsis: 'Tap to load synopsis and chapters from source.',
      updatedAt: new Date().toISOString(),
    });

    if (byUrl.size >= 48) break;
  }

  // Strategy B: Fallback for cards where <img> and <a> are siblings inside <article> or .bsx/.page-item-detail
  if (byUrl.size < 4) {
    const cardRegex = /<(?:article|div)\b[^>]*class="[^"]*(?:page-item-detail|bsx|bs|manga-item|series-card|comic-item|grid-item|utao|listupd)[^"]*"[^>]*>([\s\S]*?)<\/(?:article|div)>/gi;
    while ((match = cardRegex.exec(html)) !== null) {
      const block = match[1];
      const href = block.match(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/i)?.[1] || '';
      const resolvedHref = resolveUrl(href, pageUrl);
      if (!resolvedHref) continue;
      let parsedHref: URL;
      try {
        parsedHref = new URL(resolvedHref);
      } catch {
        continue;
      }
      if (!isLikelySeriesUrl(parsedHref, origin)) continue;

      const canonical = `${parsedHref.origin}${parsedHref.pathname.replace(/\/+$/, '')}`;
      if (byUrl.has(canonical)) continue;

      const imgUrl = extractFirstImageUrl(block, pageUrl);
      const titleMatch =
        block.match(/<a\b[^>]*title\s*=\s*["']([^"']+)["']/i)?.[1] ||
        block.match(/<h[2-5][^>]*>([\s\S]*?)<\/h[2-5]>/i)?.[1] ||
        block.match(/<img\b[^>]*alt\s*=\s*["']([^"']+)["']/i)?.[1] ||
        '';
      const title = stripTags(titleMatch).trim();
      if (!title || title.length < 2) continue;

      byUrl.set(canonical, {
        id: encodeRefId('u', canonical),
        sourceId,
        title,
        author: base.hostname,
        format: inferFormatFromText(`${parsedHref.pathname} ${title}`),
        status: 'ongoing',
        genres: [],
        coverUrl: imgUrl ? rewriteImage(imgUrl, origin) : '',
        synopsis: 'Tap to load synopsis and chapters from source.',
        updatedAt: new Date().toISOString(),
      });

      if (byUrl.size >= 48) break;
    }
  }

  // Prioritize items that have a cover image
  return Array.from(byUrl.values()).sort((a, b) => {
    if (Boolean(a.coverUrl) !== Boolean(b.coverUrl)) return a.coverUrl ? -1 : 1;
    return 0;
  });
}

function parseChapterNumber(text: string, urlPath: string): string {
  const fromText = text.match(/(?:chapter|ch\.?|episode|ep\.?)\s*#?\s*(\d+(?:\.\d+)?)/i)?.[1];
  if (fromText) return fromText;
  const fromUrl = urlPath.match(/(?:chapter|ch|episode|ep|c)[-_\/]?(\d+(?:[.-]\d+)?)/i)?.[1];
  if (fromUrl) return fromUrl.replace('-', '.');
  const bareNum = text.match(/\b(\d+(?:\.\d+)?)\b/)?.[1];
  return bareNum || '0';
}

function extractChaptersFromHtml(
  html: string,
  seriesUrl: string,
  seriesId: string,
  sourceId: string,
  language: string,
): Chapter[] {
  const base = new URL(seriesUrl);
  const byUrl = new Map<string, Chapter>();
  const anchorRegex = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = anchorRegex.exec(html)) !== null) {
    const resolved = resolveUrl(match[1], seriesUrl);
    if (!resolved) continue;
    let parsed: URL;
    try {
      parsed = new URL(resolved);
    } catch {
      continue;
    }
    if (parsed.origin !== base.origin) continue;
    if (parsed.pathname.replace(/\/+$/, '') === base.pathname.replace(/\/+$/, '')) continue;

    const label = stripTags(match[2]).trim();
    const isChapterPath =
      /(?:chapter|ch|episode|ep)[-_\/]?\d+/i.test(parsed.pathname) ||
      /\/c\d+(?:[./-]|$)/i.test(parsed.pathname);
    const isChapterText = /^(?:chapter|ch\.?|ep\.?|episode)\s*#?\s*\d+/i.test(label);

    if (!isChapterPath && !isChapterText) continue;

    const canonical = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    if (byUrl.has(canonical)) continue;

    const num = parseChapterNumber(label, parsed.pathname);
    const cleanTitle = label
      ? label.slice(0, 120)
      : `Chapter ${num}`;

    byUrl.set(canonical, {
      id: encodeRefId('u', canonical),
      seriesId,
      sourceId,
      number: num,
      title: cleanTitle,
      publishedAt: new Date().toISOString(),
      pageCount: 0,
      language: language || 'en',
      scanlator: base.hostname,
    });
  }

  return Array.from(byUrl.values()).sort((a, b) => {
    const na = parseFloat(a.number);
    const nb = parseFloat(b.number);
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return a.number.localeCompare(b.number);
  });
}

function isLikelyPageImage(url: string): boolean {
  const lower = url.toLowerCase();
  if (!/\.(jpg|jpeg|png|webp|avif|gif)(\?|$)/i.test(lower) && !lower.includes('/image') && !lower.includes('/media') && !lower.includes('/storage')) {
    return false;
  }
  if (
    /(logo|favicon|avatar|emoji|icon|spinner|loader|loading|blank\.gif|pixel|badge|discord|patreon|ko-fi|paypal|banner|advert|thumbnail|thumb_small|cover_small|gravatar)/i.test(
      lower,
    )
  ) {
    return false;
  }
  return true;
}

function extractPagesFromChapterHtml(
  html: string,
  chapterUrl: string,
  rewriteImage: ImageUrlRewriter,
): string[] {
  const origin = new URL(chapterUrl).origin;
  const pages: string[] = [];
  const seen = new Set<string>();

  const pushPage = (raw: string) => {
    const resolved = resolveUrl(raw.replace(/\\\//g, '/'), chapterUrl);
    if (!resolved || !isLikelyPageImage(resolved)) return;
    if (seen.has(resolved)) return;
    seen.add(resolved);
    pages.push(rewriteImage(resolved, origin));
  };

  // Strategy 1: Embedded Themesia / ts_reader JSON ("images":[...])
  const tsReaderMatch = html.match(/"images"\s*:\s*(\[[\s\S]*?\])/i);
  if (tsReaderMatch) {
    try {
      const arr = JSON.parse(tsReaderMatch[1]) as unknown[];
      for (const item of arr) {
        if (typeof item === 'string') pushPage(item);
      }
    } catch {
      // ignore malformed match
    }
  }

  // Strategy 2: Embedded Next.js / JSON page arrays ("pages":[...] or "url":"https://...jpg")
  if (pages.length < 3) {
    const pagesArrayMatch = html.match(/"pages"\s*:\s*(\[[\s\S]{10,60000}?\])/i);
    if (pagesArrayMatch) {
      const urls = pagesArrayMatch[1].match(/https?:\\?\/\\?\/[^"'\s\\]+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"'\s\\]*)?/gi);
      if (urls) {
        for (const u of urls) pushPage(u);
      }
    }
  }

  // Strategy 3: Targeted reader container HTML (#readerarea, .reading-content, .page-break, .chapter-content)
  if (pages.length < 3) {
    const readerSectionMatch =
      html.match(/<div\b[^>]*(?:id|class)\s*=\s*["'][^"']*(?:readerarea|reading-content|chapter-content|container-chapter-reader|chapter-images|pages-list)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>|<div\b[^>]*class="[^"]*(?:nav|comment|footer))/i)?.[1] ||
      html;

    const imgRegex = /<img\b[^>]*>/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgRegex.exec(readerSectionMatch)) !== null) {
      const tag = imgMatch[0];
      const url = extractFirstImageUrl(tag, chapterUrl);
      if (url) pushPage(url);
    }
  }

  // Strategy 4: Fallback scan of full HTML images if targeted section yielded nothing
  if (pages.length === 0) {
    const imgRegex = /<img\b[^>]*>/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgRegex.exec(html)) !== null) {
      const url = extractFirstImageUrl(imgMatch[0], chapterUrl);
      if (url) pushPage(url);
    }
  }

  return pages;
}

// ---------------------------------------------------------------------------
// Public Generic Runtime Entry Points
// ---------------------------------------------------------------------------
export async function genericRuntimeSearch(params: {
  endpointUrl: string;
  sourceId: string;
  filters: SearchFilters;
  fetcher: EngineFetcher;
  rewriteImage: ImageUrlRewriter;
}): Promise<Series[]> {
  const {endpointUrl, sourceId, filters, fetcher, rewriteImage} = params;
  const cleanEndpoint = endpointUrl.trim().replace(/\/+$/, '');
  if (!cleanEndpoint) return [];

  // 1. Direct JSON catalog (.json)
  if (cleanEndpoint.toLowerCase().endsWith('.json')) {
    const res = await fetcher(cleanEndpoint, {accept: 'application/json'});
    if (!res.ok || !res.body) {
      throw new Error(`Source returned HTTP ${res.status || 'network error'}.`);
    }
    const parsed = JSON.parse(res.body) as {series?: Array<Record<string, unknown>>};
    if (Array.isArray(parsed.series)) {
      const origin = new URL(cleanEndpoint).origin;
      const mapped: Series[] = parsed.series.map((s) => ({
        id: String(s.id || ''),
        sourceId,
        title: String(s.title || 'Untitled'),
        englishTitle: typeof s.englishTitle === 'string' ? s.englishTitle : undefined,
        originalTitle: typeof s.originalTitle === 'string' ? s.originalTitle : undefined,
        author: typeof s.author === 'string' ? s.author : 'Unknown Author',
        artist: typeof s.artist === 'string' ? s.artist : undefined,
        format: s.format === 'manga' ? 'manga' : 'manhwa',
        status: s.status === 'completed' || s.status === 'hiatus' ? s.status : 'ongoing',
        genres: Array.isArray(s.genres) ? (s.genres as string[]).slice(0, 8) : [],
        coverUrl: typeof s.coverUrl === 'string' && s.coverUrl ? rewriteImage(s.coverUrl, origin) : '',
        synopsis: typeof s.synopsis === 'string' ? s.synopsis : 'Loaded from catalog source.',
        chapterCount: Array.isArray(s.chapters) ? s.chapters.length : 0,
        updatedAt: new Date().toISOString(),
      }));
      return mapped.filter((s) => matchesSearchFilters(s, filters));
    }
  }

  // 2. Standard OpenAPI REST Manga endpoint auto-detection
  const restResults = await tryRestApiSearch(cleanEndpoint, sourceId, filters, fetcher, rewriteImage);
  if (restResults !== null) {
    return restResults;
  }

  // 3. Generic HTML / WordPress / Themesia / Next.js catalog crawler
  const query = filters.query.trim();
  const candidateUrls: string[] = [];
  if (query) {
    const q = encodeURIComponent(query);
    candidateUrls.push(`${cleanEndpoint}/?s=${q}`);
    candidateUrls.push(`${cleanEndpoint}/series?name=${q}`);
    candidateUrls.push(`${cleanEndpoint}/search?q=${q}`);
    candidateUrls.push(`${cleanEndpoint}/manga/?title=${q}`);
  } else {
    candidateUrls.push(cleanEndpoint);
    candidateUrls.push(`${cleanEndpoint}/series`);
    candidateUrls.push(`${cleanEndpoint}/manga`);
  }

  let bestResults: Series[] = [];
  let lastHttpError = '';

  for (const url of candidateUrls) {
    try {
      const res = await fetcher(url, {
        referer: `${cleanEndpoint}/`,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      });
      if (!res.ok || !res.body) {
        if (res.status === 403 || res.status === 503) {
          lastHttpError = `Source blocked automated access (HTTP ${res.status} / anti-bot challenge).`;
        } else if (res.status) {
          lastHttpError = `Source returned HTTP ${res.status}.`;
        }
        continue;
      }

      // Check for Cloudflare/anti-bot interstitial
      if (
        res.body.includes('cf-browser-verification') ||
        res.body.includes('Just a moment...') ||
        res.body.includes('Attention Required! | Cloudflare')
      ) {
        lastHttpError = 'This site is protected by a Cloudflare browser challenge and cannot be scraped directly.';
        continue;
      }

      const extracted = extractSeriesCardsFromHtml(
        res.body,
        res.finalUrl || url,
        sourceId,
        rewriteImage,
      );
      if (extracted.length > bestResults.length) {
        bestResults = extracted;
      }
      if (bestResults.length >= 8) break;
    } catch (err) {
      lastHttpError = err instanceof Error ? err.message : 'Unable to connect to source.';
    }
  }

  if (bestResults.length === 0 && lastHttpError) {
    throw new Error(lastHttpError);
  }

  return bestResults.filter((s) => matchesSearchFilters(s, filters));
}

export async function genericRuntimeSeriesAndChapters(params: {
  seriesId: string;
  sourceId: string;
  language: string;
  fetcher: EngineFetcher;
  rewriteImage: ImageUrlRewriter;
}): Promise<{series: Series | null; chapters: Chapter[]}> {
  const {seriesId, sourceId, language, fetcher, rewriteImage} = params;
  const decoded = decodeRefId(seriesId);
  if (!decoded) return {series: null, chapters: []};

  if (decoded.prefix === 'r') {
    const ref = JSON.parse(decoded.value) as {api: string; up: string; id: string};
    return fetchRestSeriesDetail(ref, sourceId, language, fetcher, rewriteImage);
  }

  const seriesUrl = decoded.value;
  const origin = new URL(seriesUrl).origin;
  const res = await fetcher(seriesUrl, {
    referer: `${origin}/`,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  });
  if (!res.ok || !res.body) {
    return {series: null, chapters: []};
  }

  const html = res.body;
  const finalUrl = res.finalUrl || seriesUrl;

  const ogTitle =
    html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i)?.[1] ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
    '';
  const title = stripTags(ogTitle).replace(/\s*[-|–—]\s*[^-|–—]+$/, '').trim() || 'Untitled';

  const ogImage =
    html.match(/<meta\b[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']/i)?.[1] ||
    '';
  const coverResolved = resolveUrl(ogImage, finalUrl);

  const ogDesc =
    html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<div\b[^>]*class="[^"]*(?:summary__content|entry-content|description-summary)[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ||
    '';
  const synopsis = stripTags(ogDesc).slice(0, 1200) || 'No synopsis available.';

  const genres: string[] = [];
  const genreRe = /<a\b[^>]*href=["'][^"']*\/(?:genre|genres|manga-genre)\/[^"']+["'][^>]*>([\s\S]*?)<\/a>/gi;
  let gMatch: RegExpExecArray | null;
  while ((gMatch = genreRe.exec(html)) !== null) {
    const g = stripTags(gMatch[1]).trim();
    if (g && g.length <= 28 && !genres.includes(g)) genres.push(g);
    if (genres.length >= 8) break;
  }

  let chapters = extractChaptersFromHtml(html, finalUrl, seriesId, sourceId, language);

  // WordPress Madara AJAX chapter fallback (many WP comic themes load chapters via POST /ajax/chapters/)
  if (chapters.length === 0) {
    try {
      const ajaxUrl = `${finalUrl.replace(/\/+$/, '')}/ajax/chapters/`;
      const ajaxRes = await fetcher(ajaxUrl, {
        method: 'POST',
        referer: finalUrl,
        accept: 'text/html, */*',
      });
      if (ajaxRes.ok && ajaxRes.body) {
        chapters = extractChaptersFromHtml(ajaxRes.body, finalUrl, seriesId, sourceId, language);
      }
    } catch {
      // ignore
    }
  }

  const series: Series = {
    id: seriesId,
    sourceId,
    title,
    author: new URL(finalUrl).hostname,
    format: inferFormatFromText(`${title} ${finalUrl}`, genres),
    status: 'ongoing',
    genres,
    coverUrl: coverResolved ? rewriteImage(coverResolved, origin) : '',
    synopsis,
    chapterCount: chapters.length,
    updatedAt: new Date().toISOString(),
  };

  return {series, chapters};
}

export async function genericRuntimeChapterPages(params: {
  chapterId: string;
  dataSaver?: boolean;
  fetcher: EngineFetcher;
  rewriteImage: ImageUrlRewriter;
}): Promise<string[]> {
  const {chapterId, dataSaver = false, fetcher, rewriteImage} = params;
  const decoded = decodeRefId(chapterId);
  if (!decoded) return [];

  if (decoded.prefix === 'r') {
    const ref = JSON.parse(decoded.value) as {api: string; chId: string};
    return fetchRestChapterPages(ref, dataSaver, fetcher, rewriteImage);
  }

  const chapterUrl = decoded.value;
  const origin = new URL(chapterUrl).origin;
  const res = await fetcher(chapterUrl, {
    referer: `${origin}/`,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  });
  if (!res.ok || !res.body) return [];

  return extractPagesFromChapterHtml(res.body, res.finalUrl || chapterUrl, rewriteImage);
}
