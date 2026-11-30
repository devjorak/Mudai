import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import express from 'express';
import type {Request, Response} from 'express';
import {createServer as createViteServer} from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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
  options: {timeoutMs?: number; accept?: string; requireHttps?: boolean} = {},
): Promise<globalThis.Response> {
  const {timeoutMs = 10000, accept = 'application/json, text/plain, */*', requireHttps = false} = options;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= 5; hop++) {
    const safeUrl = await validatePublicUrl(currentUrl);
    if (requireHttps && safeUrl.protocol !== 'https:') {
      throw new Error('Only HTTPS URLs are permitted.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: globalThis.Response;
    try {
      response = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'MudaiReader/1.0',
          Accept: accept,
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return response;
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    return response;
  }

  throw new Error('Too many redirects while fetching remote URL.');
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '256kb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok'});
  });

  // Generic SSRF-safe image proxy for user-added JSON catalog covers & chapter pages
  app.get('/api/proxy/image', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 600) {
      res.status(400).json({error: 'Missing or invalid image URL.'});
      return;
    }
    try {
      const upstream = await fetchWithSafeRedirects(rawUrl, {
        timeoutMs: 15000,
        accept: 'image/*,*/*;q=0.8',
        requireHttps: true,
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
      const upstream = await fetchWithSafeRedirects(rawUrl, {timeoutMs: 10000});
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
          const upstream = await fetchWithSafeRedirects(candidate, {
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
      let repoName = '';

      // Format A: Standard top-level array repository manifest (index.min.json)
      if (Array.isArray(rawJson)) {
        const prioritized: ParsedRepoPkg[] = [];
        const secondary: ParsedRepoPkg[] = [];

        for (const item of rawJson) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const isNsfw = Number(obj.nsfw || 0) === 1;
          if (isNsfw) continue;

          const lang = String(obj.lang || obj.language || 'en').toLowerCase();
          const version = String(obj.version || '1.0.0').trim();
          const pkgId = String(obj.pkg || '').trim();
          const changelog =
            typeof obj.changelog === 'string' ? obj.changelog.trim().slice(0, 220) : undefined;
          const rawName = String(obj.name || '')
            .replace(/^[A-Za-z0-9_-]{3,20}:\s+/i, '')
            .trim();
          const sources = Array.isArray(obj.sources) ? obj.sources : [];
          const firstSource =
            sources.length > 0 && sources[0] && typeof sources[0] === 'object'
              ? (sources[0] as Record<string, unknown>)
              : null;
          const sourceName = String(firstSource?.name || rawName || '').trim();
          const baseUrl = String(
            firstSource?.baseUrl || obj.endpointUrl || obj.url || '',
          ).trim();
          if (!sourceName) continue;

          const slug = sourceName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 48);
          if (!slug) continue;

          const entry: ParsedRepoPkg = {
            id: slug,
            pkg: pkgId || undefined,
            name: sourceName,
            language: lang === 'all' ? 'en' : lang,
            version,
            endpointUrl: baseUrl || resolvedEndpoint,
            changelog,
          };

          if (lang === 'en' || lang === 'all') {
            prioritized.push(entry);
          } else {
            secondary.push(entry);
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
            if (!name) continue;
            const id = String(p.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '_')).slice(0, 48);
            parsedPackages.push({
              id,
              name,
              language: String(p.language || p.lang || 'en').toLowerCase(),
              version: String(p.version || '1.0.0').trim(),
              endpointUrl: String(p.endpointUrl || p.baseUrl || p.url || resolvedEndpoint).trim(),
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
