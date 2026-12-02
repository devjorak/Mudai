import type {IncomingMessage, ServerResponse} from 'node:http';
import {
  getLiveChaptersBySeriesId,
  getLivePagesByChapterId,
  searchLiveProvider,
  type LiveProviderId,
} from '../src/services/liveSourcesEngine';

const MANGADEX_API = 'https://api.mangadex.org';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_HOST_RE = /^(uploads\.mangadex\.org|[a-z0-9-]+\.mangadex\.network)$/i;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const LIVE_PROVIDERS = new Set<LiveProviderId>([
  'asura',
  'comix',
  'weebcentral',
  'mangapill',
  'mudai_manhwa',
  'mudai_manga',
]);

function isPlaceholderRepoEntry(name: string, endpointUrl: string): boolean {
  const n = (name || '').trim().toLowerCase();
  const u = (endpointUrl || '').trim().toLowerCase();
  return (
    !n ||
    n.includes('outdated app') ||
    n.includes('update your app') ||
    n.includes('unsupported') ||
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
        'User-Agent': 'MudaiReaderPWA/1.1',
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
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 18, 1), 30);
  const offset = Math.min(
    Math.max(Number(searchParams.get('offset')) || (preset?.offset ?? 0), 0),
    200,
  );

  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (!title && offset) params.set('offset', String(offset));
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
      sendJson(res, 200, {status: 'ok', service: 'mudai-vercel-api'});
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
      const page = Math.max(1, Math.min(20, Number(parsedUrl.searchParams.get('page')) || 1));
      const limit = Math.max(1, Math.min(36, Number(parsedUrl.searchParams.get('limit')) || 28));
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

      const headers: Record<string, string> = {
        'User-Agent': BROWSER_UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      };
      if (rawRef && rawRef.length <= 300) {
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

      const up = await fetch(parsed.toString(), {headers, signal: AbortSignal.timeout(15000)});
      if (!up.ok) {
        setCors(res);
        res.statusCode = up.status;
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
        headers: {'User-Agent': 'MudaiReaderPWA/1.1', Accept: 'application/json, text/plain, */*'},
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
          const up = await fetch(candidate, {headers: {'User-Agent': 'MudaiReaderPWA/1.1'}});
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
      sendJson(res, 200, {
        valid: true,
        host: parsed.hostname,
        normalizedUrl: parsed.toString(),
        kind: parsed.toString().toLowerCase().includes('.json') ? 'json_repo' : 'protobuf_repo',
      }, 0);
      return;
    }

    sendJson(res, 404, {error: 'Not found'}, 0);
  } catch {
    sendJson(res, 502, {error: 'Upstream source request failed.'}, 0);
  }
}
