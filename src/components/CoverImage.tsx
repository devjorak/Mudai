import React, {useEffect, useMemo, useState} from 'react';
import {BookOpen} from 'lucide-react';
import {getSourceRelayUrl} from '../services/sourceRegistry';

interface CoverImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

function buildCoverCandidates(rawSrc: string): string[] {
  const cleaned = (rawSrc || '').trim();
  if (!cleaned) return [];
  const candidates: string[] = [cleaned];

  // If a MangaDex .512.jpg cover thumbnail 404s, fall back to .256.jpg then original image
  if (cleaned.includes('.512.jpg')) {
    candidates.push(cleaned.replace('.512.jpg', '.256.jpg'));
    candidates.push(cleaned.replace('.512.jpg', ''));
  }

  // If a direct external cover fails (e.g. hotlink protection), retry via the Mudai image proxy
  if (
    /^https?:\/\//i.test(cleaned) &&
    !cleaned.includes('/api/proxy/image') &&
    !cleaned.includes('/api/mangadex/image')
  ) {
    const relayBase = getSourceRelayUrl();
    const proxyPrefix = relayBase ? `${relayBase}/api/proxy/image` : '/api/proxy/image';
    candidates.push(`${proxyPrefix}?url=${encodeURIComponent(cleaned)}`);
  }

  return Array.from(new Set(candidates));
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

  useEffect(() => {
    setAttemptIdx(0);
    setLoaded(false);
  }, [src]);

  const activeSrc = candidates[attemptIdx] || '';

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
    <div className={`relative overflow-hidden bg-[#0B0D12] ${className}`}>
      {!loaded && (
        <div className="absolute inset-0 animate-pulse bg-[#12151E]" aria-hidden="true" />
      )}
      <img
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
        className={`h-full w-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
