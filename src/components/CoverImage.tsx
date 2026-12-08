import React, {useEffect, useMemo, useRef, useState} from 'react';
import {BookOpen} from 'lucide-react';
import {
  DEFAULT_GITHUB_PAGES_RELAY,
  getSourceRelayUrl,
} from '../services/sourceRegistry';

interface CoverImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

const LOAD_TIMEOUT_MS = 8000;

function isAndroidAssetRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {MudaiNative?: {fetchUrl?: (u: string) => string}};
  return (
    window.location.hostname === 'appassets.androidplatform.net' ||
    Boolean(win.MudaiNative?.fetchUrl)
  );
}

function getPreferredApiOrigin(): string {
  if (isAndroidAssetRuntime()) return '';
  const relay = getSourceRelayUrl();
  if (relay) return relay;
  return '';
}

function unwrapProxyUrl(raw: string): {
  kind: 'direct' | 'mangadex' | 'proxy';
  innerUrl: string;
  referer?: string;
} {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://mudai.local';
    const parsed = new URL(raw, base);
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith('/api/mangadex/image')) {
      const inner = parsed.searchParams.get('url')?.trim() || '';
      if (inner) return {kind: 'mangadex', innerUrl: inner};
    }
    if (path.endsWith('/api/proxy/image')) {
      const inner = parsed.searchParams.get('url')?.trim() || '';
      const ref = parsed.searchParams.get('ref')?.trim() || undefined;
      if (inner) return {kind: 'proxy', innerUrl: inner, referer: ref};
    }
  } catch {
    // Fallback to raw URL
  }
  return {kind: 'direct', innerUrl: raw};
}

export function buildCoverCandidates(rawSrc: string): string[] {
  const cleaned = (rawSrc || '').trim();
  if (!cleaned) return [];
  if (cleaned.startsWith('data:') || cleaned.startsWith('blob:')) {
    return [cleaned];
  }

  const unwrapped = unwrapProxyUrl(cleaned);
  const innerUrl = unwrapped.innerUrl;
  const referer = unwrapped.referer;
  const apiOrigin = getPreferredApiOrigin();
  const isMangadexCover =
    unwrapped.kind === 'mangadex' ||
    /uploads\.mangadex\.org/i.test(innerUrl);

  const candidates: string[] = [];
  const push = (url: string) => {
    if (url && !candidates.includes(url)) {
      candidates.push(url);
    }
  };

  if (isMangadexCover && /^https?:\/\//i.test(innerUrl)) {
    // Expand .512.jpg -> .256.jpg -> original cover file in case a resized thumb is missing
    const variants: string[] = [innerUrl];
    if (innerUrl.includes('.512.jpg')) {
      variants.push(innerUrl.replace('.512.jpg', '.256.jpg'));
      variants.push(innerUrl.replace('.512.jpg', ''));
    } else if (innerUrl.includes('.256.jpg')) {
      variants.push(innerUrl.replace('.256.jpg', '.512.jpg'));
      variants.push(innerUrl.replace('.256.jpg', ''));
    }

    for (const v of variants) {
      push(`${apiOrigin}/api/mangadex/image?url=${encodeURIComponent(v)}`);
    }
    // Secondary fallback via relay if running on another host (e.g. stale preview/offline relay)
    if (apiOrigin !== DEFAULT_GITHUB_PAGES_RELAY && !isAndroidAssetRuntime()) {
      for (const v of variants) {
        push(`${DEFAULT_GITHUB_PAGES_RELAY}/api/mangadex/image?url=${encodeURIComponent(v)}`);
      }
    }
    // Generic proxy fallback for MangaDex cover
    push(`${apiOrigin}/api/proxy/image?url=${encodeURIComponent(innerUrl)}`);
    return candidates;
  }

  if (/^https?:\/\//i.test(innerUrl)) {
    const qs = `url=${encodeURIComponent(innerUrl)}${
      referer ? `&ref=${encodeURIComponent(referer)}` : ''
    }`;
    // 1. Current host's active proxy (re-normalizes any saved Library cover from another host!)
    push(`${apiOrigin}/api/proxy/image?${qs}`);
    // 2. Direct CDN fallback with no-referrer (Flame, WeebCentral, Asura, Violet, Rizz CDNs often serve directly!)
    push(innerUrl);
    // 3. Fallback to official Vercel relay if current host proxy fails
    if (apiOrigin !== DEFAULT_GITHUB_PAGES_RELAY && !isAndroidAssetRuntime()) {
      push(`${DEFAULT_GITHUB_PAGES_RELAY}/api/proxy/image?${qs}`);
    }
    return candidates;
  }

  push(cleaned);
  return candidates;
}

export const CoverImage: React.FC<CoverImageProps> = ({
  src,
  alt,
  className = '',
  priority = false,
}) => {
  const candidates = useMemo(() => buildCoverCandidates(src), [src]);
  const [attemptIdx, setAttemptIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [inView, setInView] = useState(priority);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setAttemptIdx(0);
    setLoaded(false);
  }, [src]);

  useEffect(() => {
    if (priority || inView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      {rootMargin: '420px 0px'},
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [priority, inView]);

  const activeSrc = candidates[attemptIdx] || '';

  // Handle already-cached images immediately + stall recovery ONLY once near/in viewport
  useEffect(() => {
    if (!activeSrc || !inView) return;
    const img = imgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth > 0) {
        setLoaded(true);
        return;
      }
      setLoaded(false);
      setAttemptIdx((prev) => prev + 1);
      return;
    }

    if (loaded) return;
    const timer = window.setTimeout(() => {
      setLoaded(false);
      setAttemptIdx((prev) => prev + 1);
    }, LOAD_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [activeSrc, loaded, inView]);

  if (!activeSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-b from-[#12151E] to-[#05070B] p-4 text-center ${className}`}
        aria-label={alt}
      >
        <BookOpen className="h-7 w-7 text-[#64748B]" strokeWidth={1.5} />
        <span className="mt-2 line-clamp-3 text-xs font-medium text-[#94A3B8]">{alt}</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden bg-[#0B0D12] ring-1 ring-inset ring-white/[0.06] [contain:layout_paint] ${className}`}
    >
      {!loaded && (
        <div
          className="absolute inset-0 flex items-center justify-center bg-[#12151E]"
          aria-hidden="true"
        >
          <BookOpen className="h-7 w-7 text-[#64748B]/60" strokeWidth={1.5} />
        </div>
      )}
      {inView && (
        <img
          ref={imgRef}
          key={activeSrc}
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setAttemptIdx((prev) => prev + 1);
          }}
          className={`mudai-hd-image h-full w-full object-cover transition-opacity duration-150 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
};
