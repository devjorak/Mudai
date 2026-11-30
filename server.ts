import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import type {Request, Response} from 'express';
import {createServer as createViteServer} from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const MANGADEX_API = 'https://api.mangadex.org';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANGADEX_IMAGE_HOST_REGEX = /^(uploads\.mangadex\.org|[a-z0-9-]+\.mangadex\.network)$/i;

interface CachedTags {
  fetchedAt: number;
  data: unknown;
}

let tagsCache: CachedTags | null = null;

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

async function fetchWithTimeout(url: string, timeoutMs = 10000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        'User-Agent': 'ModularReaderPWA/1.0',
        Accept: 'application/json',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '256kb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok'});
  });

  app.get('/api/mangadex/tags', async (_req: Request, res: Response) => {
    try {
      if (tagsCache && Date.now() - tagsCache.fetchedAt < 3600_000) {
        res.json(tagsCache.data);
        return;
      }
      const upstream = await fetchWithTimeout(`${MANGADEX_API}/manga/tag`, 9000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Failed to load MangaDex tags.'});
        return;
      }
      const data = await upstream.json();
      tagsCache = {fetchedAt: Date.now(), data};
      res.json(data);
    } catch {
      res.status(502).json({error: 'Unable to reach MangaDex tags service.'});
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
      const limit = Math.min(Math.max(Number(req.query.limit) || 18, 1), 30);
      const offset = Math.min(Math.max(Number(req.query.offset) || 0, 0), 200);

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

      if (format === 'manhwa') {
        params.append('originalLanguage[]', 'ko');
      } else if (format === 'manga') {
        params.append('originalLanguage[]', 'ja');
      }

      for (const tagId of tagIds) {
        params.append('includedTags[]', tagId);
      }

      if (author) {
        const authorParams = new URLSearchParams({name: author, limit: '5'});
        const authorRes = await fetchWithTimeout(`${MANGADEX_API}/author?${authorParams.toString()}`, 7000);
        if (authorRes.ok) {
          const authorJson = (await authorRes.json()) as {data?: Array<{id: string}>};
          const authorIds = (authorJson.data || []).map((a) => a.id).filter((id) => UUID_REGEX.test(id));
          if (authorIds.length === 0) {
            res.json({data: [], total: 0});
            return;
          }
          for (const id of authorIds) {
            params.append('authors[]', id);
          }
        }
      }

      const upstream = await fetchWithTimeout(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'MangaDex catalog query failed.'});
        return;
      }
      const data = await upstream.json();
      res.json(data);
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
        const upstream = await fetchWithTimeout(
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
        const extraOffsets: number[] = [];
        for (let off = 500; off < Math.min(total, 1500); off += 500) {
          extraOffsets.push(off);
        }
        if (total > 1500) {
          extraOffsets.push(Math.max(1500, total - 500));
        }
        const extraPages = await Promise.all(extraOffsets.map((off) => fetchFeedPage(off)));
        for (const page of extraPages) {
          if (page.ok) {
            combined.push(...page.data);
          }
        }
      }

      res.json({data: combined, total});
    } catch {
      res.status(502).json({error: 'Unable to fetch chapters from MangaDex.'});
    }
  });

  app.get('/api/mangadex/at-home/:chapterId', async (req: Request, res: Response) => {
    const chapterId = req.params.chapterId;
    if (!chapterId || !UUID_REGEX.test(chapterId)) {
      res.status(400).json({error: 'Invalid chapter ID.'});
      return;
    }
    try {
      const upstream = await fetchWithTimeout(`${MANGADEX_API}/at-home/server/${chapterId}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Failed to resolve chapter server.'});
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({error: 'Unable to resolve chapter pages.'});
    }
  });

  app.get('/api/mangadex/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 600) {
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
        const upstream = await fetch(parsed.toString(), {
          signal: controller.signal,
          redirect: 'error',
          headers: {'User-Agent': 'ModularReaderPWA/1.0'},
        });
        if (!upstream.ok) {
          res.status(upstream.status).end();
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

  app.post('/api/extensions/fetch', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({error: 'A valid extension catalog URL is required.'});
      return;
    }
    try {
      const safeUrl = await validatePublicUrl(rawUrl);
      const upstream = await fetchWithTimeout(safeUrl.toString(), 8000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: `Extension returned HTTP ${upstream.status}.`});
        return;
      }
      const text = await upstream.text();
      if (text.length > 1024 * 1024) {
        res.status(413).json({error: 'Extension catalog payload exceeds 1MB limit.'});
        return;
      }
      const parsed = JSON.parse(text) as {name?: unknown; language?: unknown; series?: unknown};
      if (!Array.isArray(parsed.series)) {
        res.status(422).json({error: 'Extension JSON must include a "series" array.'});
        return;
      }
      res.json(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load custom extension.';
      res.status(400).json({error: message});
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
        const authorRes = await fetchWithTimeout(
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

      const upstream = await fetchWithTimeout(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Asura Scans catalog query failed.'});
        return;
      }
      const data = await upstream.json();
      res.json(data);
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
        const authorRes = await fetchWithTimeout(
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

      const upstream = await fetchWithTimeout(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: 'Comix catalog query failed.'});
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({error: 'Comix source is currently unreachable.'});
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
        status?: string;
        offset?: number;
      }
    > = {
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

      if (format === 'manhwa') {
        params.append('originalLanguage[]', 'ko');
      } else if (format === 'manga') {
        params.append('originalLanguage[]', 'ja');
      } else if (cfg.langs?.length) {
        for (const lang of cfg.langs) params.append('originalLanguage[]', lang);
      }

      if (cfg.demographics?.length && !title) {
        for (const demo of cfg.demographics) params.append('publicationDemographic[]', demo);
      }

      if (cfg.status && !title) {
        params.append('status[]', cfg.status);
      }

      if (title) {
        params.set('title', title);
        params.set('order[relevance]', 'desc');
      } else {
        params.set(cfg.orderKey, 'desc');
      }

      // Resolve preset tagNames from cached tags if user didn't pass explicit tags
      const combinedTagIds = [...userTagIds];
      if (!title && combinedTagIds.length === 0 && cfg.tagNames?.length) {
        if (!tagsCache || Date.now() - tagsCache.fetchedAt >= 3600_000) {
          const tagRes = await fetchWithTimeout(`${MANGADEX_API}/manga/tag`, 7000).catch(() => null);
          if (tagRes?.ok) {
            tagsCache = {fetchedAt: Date.now(), data: await tagRes.json()};
          }
        }
        const tagData = (tagsCache?.data as {data?: Array<{id: string; attributes?: {name?: {en?: string}}}>})?.data || [];
        for (const wanted of cfg.tagNames) {
          const found = tagData.find((t) => t.attributes?.name?.en?.toLowerCase() === wanted.toLowerCase());
          if (found?.id) combinedTagIds.push(found.id);
        }
      }

      for (const tagId of combinedTagIds) params.append('includedTags[]', tagId);

      if (author) {
        const authorRes = await fetchWithTimeout(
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

      const upstream = await fetchWithTimeout(`${MANGADEX_API}/manga?${params.toString()}`, 10000);
      if (!upstream.ok) {
        res.status(upstream.status).json({error: `Extension "${presetId}" catalog query failed.`});
        return;
      }
      const data = await upstream.json();
      res.json(data);
    } catch {
      res.status(502).json({error: `Extension "${presetId}" is currently unreachable.`});
    }
  });

  app.post('/api/extensions/validate-store', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({error: 'Enter a valid HTTPS Extension Store repository URL.'});
      return;
    }
    try {
      const safeUrl = await validatePublicUrl(rawUrl);
      if (safeUrl.protocol !== 'https:') {
        res.status(400).json({error: 'Strict mode requires HTTPS extension repository URLs.'});
        return;
      }
      const lowerPath = safeUrl.pathname.toLowerCase();
      const isRepoIndex =
        lowerPath.endsWith('index.pb') ||
        lowerPath.endsWith('index.min.json') ||
        lowerPath.endsWith('.json');
      if (!isRepoIndex) {
        res.status(422).json({
          error: 'Strict repo URL must point to an index.pb, index.min.json, or JSON catalog manifest.',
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
        error: err instanceof Error ? err.message : 'Repository URL failed strict security validation.',
      });
    }
  });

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

      // If user supplied a Mihon/Keiyoushi index.pb URL, fetch its sibling index.min.json for live versions
      const candidateUrls: string[] = [];
      const rawStr = safeUrl.toString();
      if (safeUrl.pathname.toLowerCase().endsWith('index.pb')) {
        candidateUrls.push(rawStr.replace(/index\.pb$/i, 'index.min.json'));
      } else {
        candidateUrls.push(rawStr);
      }

      let rawJson: unknown = null;
      for (const candidate of candidateUrls) {
        try {
          const checked = await validatePublicUrl(candidate);
          const upstream = await fetchWithTimeout(checked.toString(), 9000);
          if (!upstream.ok) continue;
          const text = await upstream.text();
          if (text.length > 4 * 1024 * 1024) continue;
          rawJson = JSON.parse(text);
          break;
        } catch {
          // Try next candidate or fall back cleanly
        }
      }

      if (!rawJson) {
        res.json({
          ok: true,
          fetchedAt: Date.now(),
          parsedFromRemote: false,
          repoName: '',
          packages: [],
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
        nsfw?: boolean;
      }

      const parsedPackages: ParsedRepoPkg[] = [];
      let repoName = '';

      // Format A: Standard Mihon / Tachiyomi / Keiyoushi / Yuzono index.min.json (top-level array)
      if (Array.isArray(rawJson)) {
        for (const item of rawJson) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const lang = String(obj.lang || 'en').toLowerCase();
          if (lang !== 'en' && lang !== 'all') continue;
          const isNsfw = Number(obj.nsfw || 0) === 1;
          if (isNsfw) continue;

          const version = String(obj.version || '1.0.0').trim();
          const pkgId = String(obj.pkg || '').trim();
          const changelog = typeof obj.changelog === 'string' ? obj.changelog.trim().slice(0, 220) : undefined;
          const rawName = String(obj.name || '')
            .replace(/^(?:Tachiyomi|Mihon|Keiyoushi):\s*/i, '')
            .trim();
          const sources = Array.isArray(obj.sources) ? obj.sources : [];
          const firstSource =
            sources.length > 0 && sources[0] && typeof sources[0] === 'object'
              ? (sources[0] as Record<string, unknown>)
              : null;
          const sourceName = String(firstSource?.name || rawName || '').trim();
          const baseUrl = String(firstSource?.baseUrl || '').trim();
          if (!sourceName) continue;

          const slug = sourceName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 40);
          if (!slug) continue;

          parsedPackages.push({
            id: slug,
            pkg: pkgId,
            name: sourceName,
            language: lang === 'all' ? 'en' : lang,
            version,
            endpointUrl: baseUrl || rawStr,
            changelog,
          });
          if (parsedPackages.length >= 80) break;
        }
      } else if (typeof rawJson === 'object' && rawJson !== null) {
        // Format B: Custom Mudai extension store manifest ({ name, packages: [...] })
        const obj = rawJson as Record<string, unknown>;
        if (typeof obj.name === 'string') repoName = obj.name.trim().slice(0, 100);
        const list = Array.isArray(obj.packages)
          ? obj.packages
          : Array.isArray(obj.extensions)
            ? obj.extensions
            : [];
        for (const entry of list) {
          if (!entry || typeof entry !== 'object') continue;
          const p = entry as Record<string, unknown>;
          const name = String(p.name || '').trim();
          if (!name) continue;
          const id = String(p.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '_')).slice(0, 48);
          parsedPackages.push({
            id,
            name,
            language: String(p.language || p.lang || 'en').toLowerCase(),
            version: String(p.version || '1.0.0').trim(),
            endpointUrl: String(p.endpointUrl || p.baseUrl || p.url || rawStr).trim(),
            description: typeof p.description === 'string' ? p.description.trim().slice(0, 200) : undefined,
            changelog: typeof p.changelog === 'string' ? p.changelog.trim().slice(0, 220) : undefined,
          });
          if (parsedPackages.length >= 80) break;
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
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {server: httpServer},
        hmr: hmrDisabled ? false : {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
