import React, {useState} from 'react';
import {BookOpen} from 'lucide-react';

interface CoverImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}

export const CoverImage: React.FC<CoverImageProps> = ({
  src,
  alt,
  className = '',
  priority = false,
}) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!src || failed) {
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
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};
