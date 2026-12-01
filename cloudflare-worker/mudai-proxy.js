/**
 * Mudai Source Proxy Relay (Cloudflare Worker - Free Tier: 100,000 req/day)
 *
 * Deploy in 30 seconds at https://dash.cloudflare.com -> Workers & Pages -> Create Worker:
 * 1. Paste this entire file and click "Deploy".
 * 2. Copy your worker URL (e.g. https://mudai-proxy.yourname.workers.dev).
 * 3. Paste it into Mudai -> Settings -> Source Proxy Relay.
 */

const MANGADEX_API = 'https://api.mangadex.org';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_HOST_RE = /^(uploads\.mangadex\.org|[a-z0-9-]+\.mangadex\.network)$/i;

const PRESETS = {
  asura: {langs: ['ko'], orderKey: 'order[latestUploadedChapter]'},
  comix: {orderKey: 'order[rating]'},
  reaper: {langs: ['ko'], orderKey: 'order[followedCount]'},
  flame: {langs: ['ko'], orderKey: 'order[followedCount]'},
  mangapark: {langs: ['ja', 'ko'], orderKey: 'order[followedCount]', offset: 18},
  mangasee: {langs: ['ja'], orderKey: 'order[rating]', demographics: ['seinen']},
  bato: {langs: ['ko', 'ja'], orderKey: 'order[followedCount]'},
  webtoons: {langs: ['ko'], orderKey: 'order[rating]'},
  komikcast: {langs: ['ko', 'ja', 'zh'], orderKey: 'order[latestUploadedChapter]'},
  mangakakalot: {langs: ['ja'], orderKey: 'order[followedCount]', demographics: ['shounen']},
  toonily: {langs: ['ko'], orderKey: 'order[rating]'},
  dynasty: {langs: ['ja'], orderKey: 'order[rating]'},
  zero_scans: {langs: ['ko', 'zh'], orderKey: 'order[followedCount]'},
  luminous: {langs: ['ko'], orderKey: 'order[followedCount]'},
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
    },
  });
}

async function fetchMdJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'MudaiReaderPWA/1.0',
      Accept: 'application/json',
    },
  });
  return res;
}

async function handleMangaQuery(searchParams, preset = null) {
  const title = (searchParams.get('title') || '').trim().slice(0, 120);
  const author = (searchParams.get('author') || '').trim().slice(0, 100);
  const format = searchParams.get('format') || 'all';
  const tagIds = (searchParams.get('tags') || '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => UUID_RE.test(t))
    .slice(0, 8);
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 18, 1), 30);
  const offset = Math.min(Math.max(Number(searchParams.get('offset')) || (preset?.offset ?? 0), 0), 200);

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
  else if (preset?.langs) {
    for (const l of preset.langs) params.append('originalLanguage[]', l);
  }

  if (preset?.demographics && !title) {
    for (const d of preset.demographics) params.append('publicationDemographic[]', d);
  }

  if (title) {
    params.set('title', title);
    params.set('order[relevance]', 'desc');
  } else {
    params.set(preset?.orderKey || 'order[followedCount]', 'desc');
  }

  for (const id of tagIds) params.append('includedTags[]', id);

  if (author) {
    const aRes = await fetchMdJson(
      `${MANGADEX_API}/author?${new URLSearchParams({name: author, limit: '5'}).toString()}`,
    );
    if (aRes.ok) {
      const aJson = await aRes.json();
      const ids = (aJson.data || []).map((a) => a.id).filter((id) => UUID_RE.test(id));
      if (ids.length === 0) return jsonResponse({data: [], total: 0});
      for (const id of ids) params.append('authors[]', id);
    }
  }

  const upstream = await fetchMdJson(`${MANGADEX_API}/manga?${params.toString()}`);
  if (!upstream.ok) return jsonResponse({error: 'Catalog query failed.'}, upstream.status);
  return jsonResponse(await upstream.json());
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: CORS_HEADERS});
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (path === '/' || path === '/api/health') {
        return jsonResponse({status: 'ok', service: 'mudai-proxy'});
      }

      if (path === '/api/mangadex/tags') {
        const up = await fetchMdJson(`${MANGADEX_API}/manga/tag`);
        if (!up.ok) return jsonResponse({error: 'Failed to load tags.'}, up.status);
        return jsonResponse(await up.json());
      }

      if (path === '/api/mangadex/manga') {
        return handleMangaQuery(url.searchParams);
      }

      if (path === '/api/sources/asura/manga') {
        return handleMangaQuery(url.searchParams, PRESETS.asura);
      }

      if (path === '/api/sources/comix/manga') {
        return handleMangaQuery(url.searchParams, PRESETS.comix);
      }

      const presetMatch = path.match(/^\/api\/sources\/preset\/([^/]+)\/manga$/);
      if (presetMatch) {
        const key = decodeURIComponent(presetMatch[1]).toLowerCase();
        return handleMangaQuery(url.searchParams, PRESETS[key] || {orderKey: 'order[followedCount]'});
      }

      const feedMatch = path.match(/^\/api\/mangadex\/manga\/([^/]+)\/feed$/);
      if (feedMatch) {
        const id = decodeURIComponent(feedMatch[1]);
        if (!UUID_RE.test(id)) return jsonResponse({error: 'Invalid title ID.'}, 400);
        const params = new URLSearchParams();
        params.set('limit', '500');
        params.set('offset', '0');
        params.append('translatedLanguage[]', 'en');
        params.append('includes[]', 'scanlation_group');
        params.set('order[chapter]', 'asc');
        params.set('includeFuturePublishAt', '0');
        params.append('contentRating[]', 'safe');
        params.append('contentRating[]', 'suggestive');
        const up = await fetchMdJson(`${MANGADEX_API}/manga/${id}/feed?${params.toString()}`);
        if (!up.ok) return jsonResponse({error: 'Failed to load chapters.'}, up.status);
        return jsonResponse(await up.json());
      }

      const atHomeMatch = path.match(/^\/api\/mangadex\/at-home\/([^/]+)$/);
      if (atHomeMatch) {
        const chId = decodeURIComponent(atHomeMatch[1]);
        if (!UUID_RE.test(chId)) return jsonResponse({error: 'Invalid chapter ID.'}, 400);
        const up = await fetchMdJson(`${MANGADEX_API}/at-home/server/${chId}`);
        if (!up.ok) return jsonResponse({error: 'Failed to resolve chapter server.'}, up.status);
        return jsonResponse(await up.json());
      }

      if (path === '/api/mangadex/image') {
        const rawUrl = url.searchParams.get('url') || '';
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' || !IMAGE_HOST_RE.test(parsed.hostname)) {
          return jsonResponse({error: 'Image host not allowed.'}, 403);
        }
        const up = await fetch(parsed.toString(), {headers: {'User-Agent': 'MudaiReaderPWA/1.0'}});
        if (!up.ok) return new Response(null, {status: up.status, headers: CORS_HEADERS});
        const ct = up.headers.get('content-type') || 'image/jpeg';
        return new Response(up.body, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': ct,
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }

      if (path === '/api/extensions/sync-repo' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const repoUrl = String(body.url || '').trim();
        const parsed = new URL(repoUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return jsonResponse({error: 'Invalid repo URL.'}, 400);
        }
        const up = await fetch(parsed.toString(), {headers: {'User-Agent': 'MudaiReaderPWA/1.0'}});
        if (!up.ok) return jsonResponse({fetchedAt: Date.now(), parsedFromRemote: false, packages: []});
        const txt = await up.text();
        let raw = null;
        try {
          raw = JSON.parse(txt);
        } catch {
          return jsonResponse({fetchedAt: Date.now(), parsedFromRemote: false, packages: []});
        }
        const entries = Array.isArray(raw) ? raw : Array.isArray(raw?.packages) ? raw.packages : [];
        const packages = [];
        for (const entry of entries) {
          if (!entry || typeof entry !== 'object') continue;
          const sources = Array.isArray(entry.sources) ? entry.sources : [];
          const version = typeof entry.version === 'string' ? entry.version : '1.0.0';
          const lang = typeof entry.lang === 'string' ? entry.lang : 'en';
          for (const src of sources) {
            if (!src || !src.name) continue;
            packages.push({
              id: String(src.id || src.name).toLowerCase().replace(/[^a-z0-9]+/g, '_'),
              name: String(src.name).trim(),
              language: String(src.lang || lang),
              version,
              endpointUrl: String(src.baseUrl || src.endpointUrl || ''),
            });
          }
        }
        return jsonResponse({fetchedAt: Date.now(), parsedFromRemote: packages.length > 0, packages});
      }

      if (path === '/api/extensions/validate-store' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const parsed = new URL(String(body.url || '').trim());
        return jsonResponse({
          valid: true,
          host: parsed.hostname,
          normalizedUrl: parsed.toString(),
          kind: parsed.toString().toLowerCase().includes('.json') ? 'json_repo' : 'protobuf_repo',
        });
      }

      return jsonResponse({error: 'Not found'}, 404);
    } catch {
      return jsonResponse({error: 'Upstream source request failed.'}, 502);
    }
  },
};
