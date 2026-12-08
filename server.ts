import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import type {Request, Response} from 'express';
import {
  genericRuntimeChapterPages,
  genericRuntimeSearch,
  genericRuntimeSeriesAndChapters,
  isPlaceholderRepoEntry,
  type EngineFetcher,
  type ImageUrlRewriter,
} from './src/services/genericSourceEngine.ts';
import {
  getLiveChaptersBySeriesId,
  getLivePagesByChapterId,
  searchLiveProvider,
  type LiveProviderId,
} from './src/services/liveSourcesEngine.ts';
import type {SearchFilters} from './src/types/reader.ts';

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.resolve(import.meta.dirname || process.cwd(), 'dist');
const HAS_DIST_BUILD = fs.existsSync(path.join(DIST_DIR, 'index.html'));
const IS_DEV_RUNNER =
  process.env.NODE_ENV === 'development' ||
  process.execArgv.some((arg) => arg.includes('tsx'));
const isProduction =
  process.env.NODE_ENV === 'production' || (!IS_DEV_RUNNER && HAS_DIST_BUILD);
const MANGADEX_API = 'https://api.mangadex.org';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANGADEX_IMAGE_HOST_REGEX = /^(uploads\.mangadex\.org|[a-z0-9-]+\.mangadex\.network)$/i;

let tagsCache: {fetchedAt: number; data: unknown} | null = null;

async function fetchMangaDexJson(url: string, timeoutMs = 10000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        'User-Agent': 'MudaiReaderPWA/1.0',
        Accept: 'application/json',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.') ||
      normalized.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function validatePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Private or local hostnames are blocked.');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private IP addresses are blocked.');
  }
  const resolved = await dns.lookup(hostname, {all: true});
  if (!resolved.length) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const record of resolved) {
    if (isPrivateIp(record.address)) {
      throw new Error('Target resolves to a restricted network address.');
    }
  }
  return parsed;
}

/**
 * SSRF-safe fetch that follows up to 5 HTTP redirects while re-validating every hop
 * against private IP / localhost rules.
 */
async function fetchWithSafeRedirects(
  rawUrl: string,
  options: {
    method?: 'GET' | 'POST';
    timeoutMs?: number;
    accept?: string;
    referer?: string;
    requireHttps?: boolean;
  } = {},
): Promise<{response: globalThis.Response; finalUrl: string}> {
  const {
    method = 'GET',
    timeoutMs = 11000,
    accept = 'application/json, text/plain, */*',
    referer,
    requireHttps = false,
  } = options;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= 5; hop++) {
    const safeUrl = await validatePublicUrl(currentUrl);
    if (requireHttps && safeUrl.protocol !== 'https:') {
      throw new Error('Only HTTPS URLs are permitted.');
    }

    const isImageReq = accept.startsWith('image/');
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      Accept: accept,
      'Accept-Language': 'en-US,en;q=0.9',
    };
    if (isImageReq) {
      headers['Sec-Fetch-Dest'] = 'image';
      headers['Sec-Fetch-Mode'] = 'no-cors';
    }
    if (referer) {
      headers.Referer = referer;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: globalThis.Response;
    try {
      response = await fetch(safeUrl.toString(), {
        method,
        signal: controller.signal,
        redirect: 'manual',
        headers,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return {response, finalUrl: safeUrl.toString()};
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    return {response, finalUrl: safeUrl.toString()};
  }

  throw new Error('Too many redirects while fetching remote URL.');
}

const serverEngineFetcher: EngineFetcher = async (url, opts) => {
  const {response, finalUrl} = await fetchWithSafeRedirects(url, {
    method: opts?.method || 'GET',
    timeoutMs: 11000,
    accept: opts?.accept || 'text/html,application/json,*/*;q=0.8',
    referer: opts?.referer,
  });
  const text = await response.text();
  if (text.length > 6 * 1024 * 1024) {
    return {
      ok: false,
      status: 413,
      body: '',
      finalUrl,
      contentType: response.headers.get('content-type') || '',
    };
  }
  return {
    ok: response.ok,
    status: response.status,
    body: text,
    finalUrl,
    contentType: response.headers.get('content-type') || '',
  };
};

const serverImageRewriter: ImageUrlRewriter = (imageUrl, refererOrigin) => {
  if (!imageUrl || imageUrl.startsWith('/') || imageUrl.startsWith('data:')) return imageUrl;
  const params = new URLSearchParams({url: imageUrl});
  if (refererOrigin) {
    params.set('ref', refererOrigin);
  }
  return `/api/proxy/image?${params.toString()}`;
};

async function startServer() {
  const app = express();
  app.use(express.json({limit: '256kb'}));

  app.use('/api', (_req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok'});
  });

  app.get('/api/mangadex/tags', async (_req: Request, res: Response) => {
    try {
      if (tagsCache && Date.now() - tagsCache.fetchedAt < 3600_000) {
        res.json(tagsCache.data);
        return;
      }
      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/manga/tag`, 9000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Failed to load catalog tags.'});
        return;
      }
      const data = await upstream.json();
      tagsCache = {fetchedAt: Date.now(), data};
      res.json(data);
    } catch {
      res.status(502).json({error: 'Unable to reach catalog tags service.'});
    }
  });

  app.get('/api/mangadex/manga', async (req: Request, res: Response) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
      const author = typeof req.query.author === 'string' ? req.query.author.trim().slice(0, 100) : '';
      const format = typeof req.query.format === 'string' ? req.query.format : 'all';
      const tagIds = typeof req.query.tags === 'string'
        ? req.query.tags.split(',').map((t) => t.trim()).filter((t) => UUID_REGEX.test(t)).slice(0, 8)
        : [];
      const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 100);
      const offset = Math.min(Math.max(Number(req.query.offset) || 0, 0), 5000);

      const params = new URLSearchParams();
      params.set('limit', String(limit));
      params.set('offset', String(offset));
      params.append('includes[]', 'cover_art');
      params.append('includes[]', 'author');
      params.append('includes[]', 'artist');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('availableTranslatedLanguage[]', 'en');
      params.set('hasAvailableChapters', 'true');

      if (title) {
        params.set('title', title);
        params.set('order[relevance]', 'desc');
      } else {
        params.set('order[followedCount]', 'desc');
      }

      if (format === 'manhwa') params.append('originalLanguage[]', 'ko');
      else if (format === 'manga') params.append('originalLanguage[]', 'ja');

      for (const tagId of tagIds) params.append('includedTags[]', tagId);

      if (author) {
        const authorRes = await fetchMangaDexJson(
          `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
          7000,
        );
        if (authorRes.ok) {
          const authorJson = (await authorRes.json()) as {data?: Array<{id: string}>};
          const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_REGEX.test(id));
          if (authorIds.length === 0) {
            res.json({data: [], total: 0});
            return;
          }
          for (const id of authorIds) params.append('authors[]', id);
        }
      }

      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'MangaDex catalog query failed.'});
        return;
      }
      res.json(await upstream.json());
    } catch {
      res.status(502).json({error: 'MangaDex is currently unreachable.'});
    }
  });

  app.get('/api/mangadex/manga/:id/feed', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!id || !UUID_REGEX.test(id)) {
      res.status(400).json({error: 'Invalid MangaDex title ID.'});
      return;
    }
    try {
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
        const upstream = await fetchMangaDexJson(
          `${MANGADEX_API}/manga/${id}/feed?${params.toString()}`,
          10000,
        );
        if (!upstream.ok) {
          return {ok: false as const, status: upstream.status, data: [] as unknown[], total: 0};
        }
        const json = (await upstream.json()) as {data?: unknown[]; total?: number};
        return {
          ok: true as const,
          status: 200,
          data: Array.isArray(json.data) ? json.data : [],
          total: typeof json.total === 'number' ? json.total : 0,
        };
      };

      const firstPage = await fetchFeedPage(0);
      if (!firstPage.ok) {
        res.status(firstPage.status).json({error: 'Failed to load chapter feed.'});
        return;
      }

      const combined: unknown[] = [...firstPage.data];
      const total = firstPage.total;

      if (total > 500) {
        const cappedTotal = Math.min(total, 4000);
        const extraOffsets: number[] = [];
        for (let off = 500; off < cappedTotal; off += 500) {
          extraOffsets.push(off);
        }
        for (let i = 0; i < extraOffsets.length; i += 4) {
          const batch = extraOffsets.slice(i, i + 4);
          const extraPages = await Promise.all(batch.map((off) => fetchFeedPage(off)));
          for (const page of extraPages) {
            if (page.ok) combined.push(...page.data);
          }
        }
      }

      res.json({data: combined, total});
    } catch {
      res.status(502).json({error: 'Unable to fetch chapters from source.'});
    }
  });

  app.get('/api/mangadex/at-home/:chapterId', async (req: Request, res: Response) => {
    const chapterId = req.params.chapterId;
    if (!chapterId || !UUID_REGEX.test(chapterId)) {
      res.status(400).json({error: 'Invalid chapter ID.'});
      return;
    }
    try {
      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/at-home/server/${chapterId}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Failed to resolve chapter server.'});
        return;
      }
      res.json(await upstream.json());
    } catch {
      res.status(502).json({error: 'Unable to resolve chapter pages.'});
    }
  });

  app.get('/api/mangadex/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 700) {
      res.status(400).json({error: 'Missing or invalid image URL.'});
      return;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || !MANGADEX_IMAGE_HOST_REGEX.test(parsed.hostname)) {
        res.status(403).json({error: 'Image host is not in the allowlist.'});
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const candidates = [parsed.toString()];
        if (parsed.hostname === 'uploads.mangadex.org' && parsed.pathname.endsWith('.512.jpg')) {
          candidates.push(parsed.toString().replace(/\.512\.jpg$/, '.256.jpg'));
          candidates.push(parsed.toString().replace(/\.512\.jpg$/, ''));
        }
        let upstream: globalThis.Response | null = null;
        for (const candidateUrl of candidates) {
          const attempt = await fetch(candidateUrl, {
            signal: controller.signal,
            redirect: 'error',
            headers: {'User-Agent': 'MudaiReaderPWA/1.3'},
          });
          if (attempt.ok) {
            upstream = attempt;
            break;
          }
          upstream = attempt;
          if (attempt.status !== 404) break;
        }
        if (!upstream || !upstream.ok) {
          res.status(upstream?.status || 502).end();
          return;
        }
        const contentType = upstream.headers.get('content-type') || '';
        if (!contentType.startsWith('image/')) {
          res.status(415).json({error: 'Upstream resource is not an image.'});
          return;
        }
        const arrayBuffer = await upstream.arrayBuffer();
        if (arrayBuffer.byteLength > 15 * 1024 * 1024) {
          res.status(413).json({error: 'Image exceeds maximum size.'});
          return;
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(Buffer.from(arrayBuffer));
      } finally {
        clearTimeout(timer);
      }
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/sources/asura/manga', async (req: Request, res: Response) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
      const author = typeof req.query.author === 'string' ? req.query.author.trim().slice(0, 100) : '';
      const tagIds = typeof req.query.tags === 'string'
        ? req.query.tags.split(',').map((t) => t.trim()).filter((t) => UUID_REGEX.test(t)).slice(0, 8)
        : [];

      const params = new URLSearchParams();
      params.set('limit', '18');
      params.append('includes[]', 'cover_art');
      params.append('includes[]', 'author');
      params.append('includes[]', 'artist');
      params.append('originalLanguage[]', 'ko');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('availableTranslatedLanguage[]', 'en');
      params.set('hasAvailableChapters', 'true');
      if (title) {
        params.set('title', title);
        params.set('order[relevance]', 'desc');
      } else {
        params.set('order[latestUploadedChapter]', 'desc');
      }
      for (const tagId of tagIds) params.append('includedTags[]', tagId);

      if (author) {
        const authorRes = await fetchMangaDexJson(
          `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
          7000,
        );
        if (authorRes.ok) {
          const authorJson = (await authorRes.json()) as {data?: Array<{id: string}>};
          const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_REGEX.test(id));
          if (authorIds.length === 0) {
            res.json({data: [], total: 0});
            return;
          }
          for (const id of authorIds) params.append('authors[]', id);
        }
      }

      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Asura Scans catalog query failed.'});
        return;
      }
      res.json(await upstream.json());
    } catch {
      res.status(502).json({error: 'Asura Scans source is currently unreachable.'});
    }
  });

  app.get('/api/sources/comix/manga', async (req: Request, res: Response) => {
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
      const author = typeof req.query.author === 'string' ? req.query.author.trim().slice(0, 100) : '';
      const format = typeof req.query.format === 'string' ? req.query.format : 'all';
      const tagIds = typeof req.query.tags === 'string'
        ? req.query.tags.split(',').map((t) => t.trim()).filter((t) => UUID_REGEX.test(t)).slice(0, 8)
        : [];

      const params = new URLSearchParams();
      params.set('limit', '18');
      params.append('includes[]', 'cover_art');
      params.append('includes[]', 'author');
      params.append('includes[]', 'artist');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('availableTranslatedLanguage[]', 'en');
      params.set('hasAvailableChapters', 'true');
      if (format === 'manhwa') params.append('originalLanguage[]', 'ko');
      else if (format === 'manga') params.append('originalLanguage[]', 'ja');
      if (title) {
        params.set('title', title);
        params.set('order[relevance]', 'desc');
      } else {
        params.set('order[rating]', 'desc');
      }
      for (const tagId of tagIds) params.append('includedTags[]', tagId);

      if (author) {
        const authorRes = await fetchMangaDexJson(
          `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
          7000,
        );
        if (authorRes.ok) {
          const authorJson = (await authorRes.json()) as {data?: Array<{id: string}>};
          const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_REGEX.test(id));
          if (authorIds.length === 0) {
            res.json({data: [], total: 0});
            return;
          }
          for (const id of authorIds) params.append('authors[]', id);
        }
      }

      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Comix catalog query failed.'});
        return;
      }
      res.json(await upstream.json());
    } catch {
      res.status(502).json({error: 'Comix source is currently unreachable.'});
    }
  });

  const LIVE_PROVIDERS = new Set<LiveProviderId>([
    'asura',
    'violet',
    'rizz',
    'manhuaplus',
    'comix',
    'weebcentral',
    'flame',
    'mangakatana',
    'mangapill',
    'mudai_manhwa',
    'mudai_manga',
  ]);

  app.get('/api/sources/live/:provider/search', async (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase() as LiveProviderId;
    if (!LIVE_PROVIDERS.has(provider)) {
      res.status(404).json({error: 'Unknown live provider.'});
      return;
    }
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
      const rawFormat = typeof req.query.format === 'string' ? req.query.format : 'all';
      const format = rawFormat === 'manhwa' || rawFormat === 'manga' ? rawFormat : 'all';
      const page = Math.max(1, Math.min(30, Number(req.query.page) || 1));
      const limit = Math.max(1, Math.min(140, Number(req.query.limit) || 120));
      const items = await searchLiveProvider({provider, query: q, format, page, limit});
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({provider, items});
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch from live source.',
      });
    }
  });

  app.get('/api/sources/live/chapters/:seriesId', async (req: Request, res: Response) => {
    const seriesId = String(req.params.seriesId || '').trim();
    const sourceId =
      typeof req.query.sourceId === 'string' ? req.query.sourceId.slice(0, 64) : undefined;
    if (!seriesId || seriesId.length > 200) {
      res.status(400).json({error: 'Invalid series ID.'});
      return;
    }
    try {
      const chapters = await getLiveChaptersBySeriesId(seriesId, sourceId);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({seriesId, chapters});
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch live chapters.',
      });
    }
  });

  app.get('/api/sources/live/pages/:chapterId', async (req: Request, res: Response) => {
    const chapterId = String(req.params.chapterId || '').trim();
    if (!chapterId || chapterId.length > 200) {
      res.status(400).json({error: 'Invalid chapter ID.'});
      return;
    }
    try {
      const pages = await getLivePagesByChapterId(chapterId);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({chapterId, pages});
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch live chapter pages.',
      });
    }
  });

  app.get('/api/sources/preset/:presetId/manga', async (req: Request, res: Response) => {
    const presetId = String(req.params.presetId || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!presetId) {
      res.status(400).json({error: 'Invalid source preset ID.'});
      return;
    }

    const PRESET_CONFIGS: Record<
      string,
      {
        langs?: string[];
        orderKey: string;
        demographics?: string[];
        tagNames?: string[];
        statuses?: string[];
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

    const cfg = PRESET_CONFIGS[presetId] ?? {orderKey: 'order[followedCount]'};
    try {
      const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 120) : '';
      const author = typeof req.query.author === 'string' ? req.query.author.trim().slice(0, 100) : '';
      const format = typeof req.query.format === 'string' ? req.query.format : 'all';
      const userTagIds = typeof req.query.tags === 'string'
        ? req.query.tags.split(',').map((t) => t.trim()).filter((t) => UUID_REGEX.test(t)).slice(0, 8)
        : [];

      const params = new URLSearchParams();
      params.set('limit', '18');
      if (!title && cfg.offset) params.set('offset', String(cfg.offset));
      params.append('includes[]', 'cover_art');
      params.append('includes[]', 'author');
      params.append('includes[]', 'artist');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('availableTranslatedLanguage[]', 'en');
      params.set('hasAvailableChapters', 'true');

      if (format === 'manhwa') params.append('originalLanguage[]', 'ko');
      else if (format === 'manga') params.append('originalLanguage[]', 'ja');
      else if (cfg.langs?.length) {
        for (const lang of cfg.langs) params.append('originalLanguage[]', lang);
      }

      if (cfg.demographics?.length && !title) {
        for (const demo of cfg.demographics) params.append('publicationDemographic[]', demo);
      }

      if (cfg.statuses?.length && !title) {
        for (const st of cfg.statuses) params.append('status[]', st);
      }

      if (title) {
        params.set('title', title);
        params.set('order[relevance]', 'desc');
      } else {
        params.set(cfg.orderKey, 'desc');
      }

      const combinedTagIds = [...userTagIds];
      if (!title && combinedTagIds.length === 0 && cfg.tagNames?.length) {
        if (!tagsCache || Date.now() - tagsCache.fetchedAt >= 3600_000) {
          const tagRes = await fetchMangaDexJson(`${MANGADEX_API}/manga/tag`, 7000).catch(() => null);
          if (tagRes?.ok) tagsCache = {fetchedAt: Date.now(), data: await tagRes.json()};
        }
        const tagList = ((tagsCache?.data as {data?: Array<{id: string; attributes?: {name?: Record<string, string>}}>})?.data) || [];
        for (const wanted of cfg.tagNames) {
          const hit = tagList.find((t) => t.attributes?.name?.en?.toLowerCase() === wanted.toLowerCase());
          if (hit?.id) combinedTagIds.push(hit.id);
        }
      }
      for (const tagId of combinedTagIds.slice(0, 8)) params.append('includedTags[]', tagId);

      if (author) {
        const authorRes = await fetchMangaDexJson(
          `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
          7000,
        );
        if (authorRes.ok) {
          const authorJson = (await authorRes.json()) as {data?: Array<{id: string}>};
          const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_REGEX.test(id));
          if (authorIds.length === 0) {
            res.json({data: [], total: 0});
            return;
          }
          for (const id of authorIds) params.append('authors[]', id);
        }
      }

      const upstream = await fetchMangaDexJson(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Preset source catalog query failed.'});
        return;
      }
      const payload = (await upstream.json()) as {data?: unknown[]; total?: number};
      if (title && (!Array.isArray(payload.data) || payload.data.length === 0)) {
        params.delete('hasAvailableChapters');
        params.delete('availableTranslatedLanguage[]');
        const retry = await fetchMangaDexJson(
          `${MANGADEX_API}/manga?${params.toString()}`,
          9000,
        ).catch(() => null);
        if (retry?.ok) {
          res.json(await retry.json());
          return;
        }
      }
      res.json(payload);
    } catch {
      res.status(502).json({error: 'Source is currently unreachable.'});
    }
  });

  // Generic SSRF-safe image proxy for user-added source covers & chapter pages (with optional Referer)
  app.get('/api/proxy/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
    if (!rawUrl || rawUrl.length > 900) {
      res.status(400).json({error: 'Missing or invalid image URL.'});
      return;
    }
    try {
      let safeReferer: string | undefined;
      if (rawRef && rawRef.length <= 300) {
        try {
          const refParsed = await validatePublicUrl(rawRef);
          safeReferer = `${refParsed.origin}/`;
        } catch {
          safeReferer = undefined;
        }
      }

      let parsedImg: URL | null = null;
      try {
        parsedImg = new URL(rawUrl);
      } catch {
        parsedImg = null;
      }

      let upstream: globalThis.Response;
      if (parsedImg && MANGADEX_IMAGE_HOST_REGEX.test(parsedImg.hostname)) {
        upstream = await fetch(parsedImg.toString(), {
          headers: {'User-Agent': 'MudaiReaderPWA/1.3'},
          signal: AbortSignal.timeout(15000),
        });
      } else {
        const imgAccept = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8';
        upstream = (
          await fetchWithSafeRedirects(rawUrl, {
            timeoutMs: 15000,
            accept: imgAccept,
            referer: safeReferer,
          })
        ).response;
        if (!upstream.ok && (upstream.status === 403 || upstream.status === 401 || upstream.status === 404)) {
          const altRef = safeReferer ? undefined : parsedImg ? `${parsedImg.origin}/` : undefined;
          if (altRef !== safeReferer) {
            const retry = await fetchWithSafeRedirects(rawUrl, {
              timeoutMs: 12000,
              accept: imgAccept,
              referer: altRef,
            });
            if (retry.response.ok) {
              upstream = retry.response;
            }
          }
        }
      }
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        res.status(415).json({error: 'Upstream resource is not an image.'});
        return;
      }
      const arrayBuffer = await upstream.arrayBuffer();
      if (arrayBuffer.byteLength > 15 * 1024 * 1024) {
        res.status(413).json({error: 'Image exceeds maximum size.'});
        return;
      }
      res.setHeader('Content-Type', contentType.startsWith('image/') ? contentType : 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).end();
    }
  });

  // Fetch any user-supplied Custom JSON catalog manifest
  app.post('/api/extensions/fetch', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({error: 'A valid extension catalog URL is required.'});
      return;
    }
    try {
      const {response: upstream} = await fetchWithSafeRedirects(rawUrl, {timeoutMs: 10000});
      if (!upstream.ok) {
        res.status(upstream.status).json({error: `Source returned HTTP ${upstream.status}.`});
        return;
      }
      const text = await upstream.text();
      if (text.length > 4 * 1024 * 1024) {
        res.status(413).json({error: 'Extension catalog payload exceeds 4MB limit.'});
        return;
      }
      const parsed = JSON.parse(text) as {name?: unknown; language?: unknown; series?: unknown};
      if (!Array.isArray(parsed.series)) {
        res.status(422).json({error: 'Catalog JSON must include a "series" array.'});
        return;
      }
      res.json(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load custom extension.';
      res.status(400).json({error: message});
    }
  });

  // Generic protocol-driven extension runtime: Search / Browse
  app.post('/api/extensions/runtime/search', async (req: Request, res: Response) => {
    const endpointUrl = typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl.trim() : '';
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : 'ext';
    const rawFilters = (req.body?.filters || {}) as Partial<SearchFilters>;
    if (!endpointUrl || endpointUrl.length > 500) {
      res.status(400).json({error: 'A valid source endpoint URL is required.'});
      return;
    }
    try {
      await validatePublicUrl(endpointUrl);
      const filters: SearchFilters = {
        query: typeof rawFilters.query === 'string' ? rawFilters.query.slice(0, 120) : '',
        author: typeof rawFilters.author === 'string' ? rawFilters.author.slice(0, 80) : '',
        genres: Array.isArray(rawFilters.genres)
          ? rawFilters.genres.filter((g): g is string => typeof g === 'string').slice(0, 8)
          : [],
        format:
          rawFilters.format === 'manhwa' || rawFilters.format === 'manga'
            ? rawFilters.format
            : 'all',
        sourceId,
      };
      const series = await genericRuntimeSearch({
        endpointUrl,
        sourceId,
        filters,
        fetcher: serverEngineFetcher,
        rewriteImage: serverImageRewriter,
      });
      res.json({series});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load catalog from source.',
      });
    }
  });

  // Generic protocol-driven extension runtime: Series Detail + Chapters
  app.post('/api/extensions/runtime/series', async (req: Request, res: Response) => {
    const seriesId = typeof req.body?.seriesId === 'string' ? req.body.seriesId.trim() : '';
    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId.trim() : 'ext';
    const language = typeof req.body?.language === 'string' ? req.body.language.trim() : 'en';
    if (!seriesId || seriesId.length > 900) {
      res.status(400).json({error: 'A valid series reference is required.'});
      return;
    }
    try {
      const result = await genericRuntimeSeriesAndChapters({
        seriesId,
        sourceId,
        language,
        fetcher: serverEngineFetcher,
        rewriteImage: serverImageRewriter,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load series chapters.',
      });
    }
  });

  // Generic protocol-driven extension runtime: Chapter Pages
  app.post('/api/extensions/runtime/pages', async (req: Request, res: Response) => {
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
    const dataSaver = Boolean(req.body?.dataSaver);
    if (!chapterId || chapterId.length > 900) {
      res.status(400).json({error: 'A valid chapter reference is required.'});
      return;
    }
    try {
      const pages = await genericRuntimeChapterPages({
        chapterId,
        dataSaver,
        fetcher: serverEngineFetcher,
        rewriteImage: serverImageRewriter,
      });
      res.json({pages});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to load chapter pages.',
      });
    }
  });

  // Strictly validate any user-supplied HTTPS extension repository URL
  app.post('/api/extensions/validate-store', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({error: 'Enter a valid HTTPS Extension Store repository URL.'});
      return;
    }
    try {
      const safeUrl = await validatePublicUrl(rawUrl);
      if (safeUrl.protocol !== 'https:') {
        res.status(400).json({error: 'Extension repository URLs must use HTTPS.'});
        return;
      }
      const lowerPath = safeUrl.pathname.toLowerCase();
      const isRepoIndex =
        lowerPath.endsWith('index.pb') ||
        lowerPath.endsWith('index.min.json') ||
        lowerPath.endsWith('.json') ||
        lowerPath.endsWith('/');
      if (!isRepoIndex) {
        res.status(422).json({
          error: 'Repository URL must point to an index.min.json, index.json, index.pb, or JSON manifest.',
        });
        return;
      }
      res.json({
        valid: true,
        host: safeUrl.hostname,
        normalizedUrl: safeUrl.toString(),
        kind: lowerPath.endsWith('.pb') ? 'protobuf_repo' : 'json_repo',
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Repository URL failed security validation.',
      });
    }
  });

  // Live sync any user-supplied extension repository manifest (standard JSON repo or catalog)
  app.post('/api/extensions/sync-repo', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({error: 'A valid repository URL is required.'});
      return;
    }
    try {
      const safeUrl = await validatePublicUrl(rawUrl);
      if (safeUrl.protocol !== 'https:') {
        res.status(400).json({error: 'Repository URLs must use HTTPS.'});
        return;
      }

      const candidateUrls: string[] = [];
      const rawStr = safeUrl.toString();
      const lowerPath = safeUrl.pathname.toLowerCase();
      if (lowerPath.endsWith('index.pb')) {
        candidateUrls.push(rawStr.replace(/index\.pb$/i, 'index.min.json'));
        candidateUrls.push(rawStr.replace(/index\.pb$/i, 'index.json'));
      } else if (lowerPath.endsWith('/')) {
        candidateUrls.push(`${rawStr}index.min.json`);
        candidateUrls.push(`${rawStr}index.json`);
      } else {
        candidateUrls.push(rawStr);
      }

      let rawJson: unknown = null;
      let resolvedEndpoint = rawStr;
      let lastStatusError = '';

      for (const candidate of candidateUrls) {
        try {
          const {response: upstream} = await fetchWithSafeRedirects(candidate, {
            timeoutMs: 10000,
            requireHttps: true,
          });
          if (!upstream.ok) {
            lastStatusError = `Repository returned HTTP ${upstream.status}.`;
            continue;
          }
          const text = await upstream.text();
          if (text.length > 6 * 1024 * 1024) {
            lastStatusError = 'Repository manifest exceeds size limit.';
            continue;
          }
          rawJson = JSON.parse(text);
          resolvedEndpoint = candidate;
          break;
        } catch (err) {
          lastStatusError = err instanceof Error ? err.message : 'Unable to parse repository JSON.';
        }
      }

      if (!rawJson) {
        if (lowerPath.endsWith('.pb')) {
          res.json({
            ok: true,
            fetchedAt: Date.now(),
            parsedFromRemote: false,
            repoName: '',
            packages: [],
          });
          return;
        }
        res.status(422).json({
          error:
            lastStatusError ||
            'Could not read a valid JSON index from this URL. Make sure it points to an index.min.json or JSON manifest.',
        });
        return;
      }

      interface ParsedRepoPkg {
        id: string;
        pkg?: string;
        name: string;
        language: string;
        version: string;
        endpointUrl: string;
        description?: string;
        changelog?: string;
      }

      const parsedPackages: ParsedRepoPkg[] = [];
      const seenSlugs = new Set<string>();
      let repoName = '';

      // Format A: Standard top-level array repository manifest (index.min.json)
      if (Array.isArray(rawJson)) {
        const prioritized: ParsedRepoPkg[] = [];
        const secondary: ParsedRepoPkg[] = [];

        for (const item of rawJson) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          if (Number(obj.nsfw || 0) === 1) continue;

          const pkgLang = String(obj.lang || obj.language || 'en').toLowerCase();
          const version = String(obj.version || '1.0.0').trim();
          const pkgId = String(obj.pkg || '').trim();
          const changelog =
            typeof obj.changelog === 'string' ? obj.changelog.trim().slice(0, 220) : undefined;
          const rawName = String(obj.name || '')
            .replace(/^[A-Za-z0-9_-]{3,20}:\s+/i, '')
            .trim();

          const sources = Array.isArray(obj.sources) ? obj.sources : [];
          const sourceObjects =
            sources.length > 0
              ? sources.filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
              : [{name: rawName, lang: pkgLang, baseUrl: obj.endpointUrl || obj.url || ''}];

          for (const src of sourceObjects) {
            const sourceName = String(src.name || rawName || '').trim();
            const baseUrl = String(src.baseUrl || obj.endpointUrl || obj.url || '').trim();
            const lang = String(src.lang || pkgLang || 'en').toLowerCase();

            // Strictly filter out dummy placeholder entries like "Outdated App" or missing baseUrls
            if (isPlaceholderRepoEntry(sourceName, baseUrl)) continue;

            const slug = sourceName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 48);
            if (!slug || seenSlugs.has(slug)) continue;
            seenSlugs.add(slug);

            const entry: ParsedRepoPkg = {
              id: slug,
              pkg: pkgId || undefined,
              name: sourceName,
              language: lang === 'all' ? 'en' : lang,
              version,
              endpointUrl: baseUrl,
              changelog,
            };

            if (lang === 'en' || lang === 'all') {
              prioritized.push(entry);
            } else {
              secondary.push(entry);
            }
          }
        }

        parsedPackages.push(...prioritized, ...secondary);
        if (parsedPackages.length > 250) {
          parsedPackages.length = 250;
        }
      } else if (typeof rawJson === 'object' && rawJson !== null) {
        const obj = rawJson as Record<string, unknown>;
        if (typeof obj.name === 'string') repoName = obj.name.trim().slice(0, 100);

        // Format B: Direct JSON catalog ({ name, series: [...] }) added as a store
        if (Array.isArray(obj.series)) {
          const catalogName = repoName || safeUrl.hostname;
          const slug = catalogName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 48);
          parsedPackages.push({
            id: slug || `catalog_${Date.now()}`,
            name: catalogName,
            language: String(obj.language || 'en').toLowerCase(),
            version: String(obj.version || '1.0.0').trim(),
            endpointUrl: resolvedEndpoint,
            description: `JSON catalog (${obj.series.length} titles).`,
          });
        } else {
          // Format C: Mudai extension repository manifest ({ name, packages: [...] })
          const list = Array.isArray(obj.packages)
            ? obj.packages
            : Array.isArray(obj.extensions)
              ? obj.extensions
              : [];
          for (const entry of list) {
            if (!entry || typeof entry !== 'object') continue;
            const p = entry as Record<string, unknown>;
            const name = String(p.name || '').trim();
            const endpoint = String(p.endpointUrl || p.baseUrl || p.url || '').trim();
            if (isPlaceholderRepoEntry(name, endpoint)) continue;
            const id = String(p.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '_')).slice(0, 48);
            if (!id || seenSlugs.has(id)) continue;
            seenSlugs.add(id);
            parsedPackages.push({
              id,
              name,
              language: String(p.language || p.lang || 'en').toLowerCase(),
              version: String(p.version || '1.0.0').trim(),
              endpointUrl: endpoint,
              description:
                typeof p.description === 'string' ? p.description.trim().slice(0, 200) : undefined,
              changelog:
                typeof p.changelog === 'string' ? p.changelog.trim().slice(0, 220) : undefined,
            });
            if (parsedPackages.length >= 250) break;
          }
        }
      }

      res.json({
        ok: true,
        fetchedAt: Date.now(),
        parsedFromRemote: parsedPackages.length > 0,
        repoName,
        packages: parsedPackages,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to sync extension repository.',
      });
    }
  });

  const httpServer = http.createServer(app);

  // Clean up any legacy vite-plugin-pwa dev-sw.js still registered in user browsers
  app.get('/dev-sw.js', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Cache-Control', 'no-store');
    res.send(
      `self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.map(k=>caches.delete(k)))).then(()=>self.registration.unregister()).then(()=>self.clients.matchAll({type:'window'})).then(cs=>cs.forEach(c=>c.navigate(c.url))))});`,
    );
  });

  // Always serve /sw.js uncached so browsers immediately pick up updates or preview cleanup
  app.use('/sw.js', (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  if (isProduction) {
    if (fs.existsSync(DIST_DIR)) {
      app.use(express.static(DIST_DIR));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(DIST_DIR, 'index.html'));
      });
    } else {
      console.warn(`Warning: dist directory not found at ${DIST_DIR}`);
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).send('Application bundle is building. Please refresh shortly.');
      });
    }
  } else {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {server: httpServer},
        hmr: hmrDisabled ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
