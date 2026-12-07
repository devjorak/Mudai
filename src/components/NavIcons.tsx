import React from 'react';

export interface NavIconProps {
  active?: boolean;
  className?: string;
}

/**
 * Dual-state filled/outlined navigation icons crafted for Mudai's Liquid Glass chrome.
 * Inactive state renders a crisp stroke outline; active state fills solidly with
 * clean negative-space cutouts so the user always knows where they are at a glance.
 */

export const LibraryNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M6.5 2.5A2.5 2.5 0 0 0 4 5v14a2.5 2.5 0 0 0 2.5 2.5h12A1.5 1.5 0 0 0 20 20V4a1.5 1.5 0 0 0-1.5-1.5h-12ZM10 4.5h5v6.25a.6.6 0 0 1-.96.48L12.5 10.1l-1.54 1.13a.6.6 0 0 1-.96-.48V4.5ZM6.5 17.25a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 0 1.5H7.25a.75.75 0 0 1-.75-.75Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
      <path d="M10 2v8l2.5-1.8L15 10V2" />
    </svg>
  );

export const DiscoverNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2Zm4.42 5.58a.75.75 0 0 0-.84-.16l-5.22 2.24a1.5 1.5 0 0 0-.79.79l-2.24 5.22a.75.75 0 0 0 .99.99l5.22-2.24a1.5 1.5 0 0 0 .79-.79l2.24-5.22a.75.75 0 0 0-.15-.83ZM12 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );

export const SavedNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5.75 3A2.75 2.75 0 0 0 3 5.75v12.5A2.75 2.75 0 0 0 5.75 21h12.5A2.75 2.75 0 0 0 21 18.25V5.75A2.75 2.75 0 0 0 18.25 3H5.75ZM12 6.75a.9.9 0 0 1 .9.9v5.15l1.62-1.62a.9.9 0 1 1 1.27 1.27l-3.15 3.16a.9.9 0 0 1-1.28 0l-3.15-3.16a.9.9 0 1 1 1.27-1.27l1.62 1.62V7.65a.9.9 0 0 1 .9-.9Zm-4.25 10a.85.85 0 0 1 .85-.85h6.8a.85.85 0 1 1 0 1.7H8.6a.85.85 0 0 1-.85-.85Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.2" />
      <path d="M12 7.5v6.5" />
      <path d="m9.2 11.4 2.8 2.8 2.8-2.8" />
      <path d="M8.2 17h7.6" />
    </svg>
  );

export const SourcesNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M11.35 2.66a1.4 1.4 0 0 1 1.3 0l8.6 4.53a.9.9 0 0 1 0 1.6l-8.6 4.53a1.4 1.4 0 0 1-1.3 0l-8.6-4.53a.9.9 0 0 1 0-1.6l8.6-4.53Z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.82"
        d="M3.04 12.16a.9.9 0 0 1 1.2-.36L12 15.88l7.76-4.08a.9.9 0 1 1 .84 1.6l-7.95 4.18a1.4 1.4 0 0 1-1.3 0L3.4 13.4a.9.9 0 0 1-.36-1.24Z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.64"
        d="M3.04 16.06a.9.9 0 0 1 1.2-.36L12 19.78l7.76-4.08a.9.9 0 1 1 .84 1.6l-7.95 4.18a1.4 1.4 0 0 1-1.3 0L3.4 17.3a.9.9 0 0 1-.36-1.24Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m12 3 9 4.7-9 4.7-9-4.7L12 3Z" />
      <path d="m3 12.5 9 4.7 9-4.7" />
      <path d="m3 16.8 9 4.7 9-4.7" />
    </svg>
  );

export const ProfileNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="8.2" r="4.3" fill="currentColor" />
      <path
        fill="currentColor"
        d="M4.2 19.35c0-3.3 3.49-5.65 7.8-5.65s7.8 2.35 7.8 5.65c0 .9-.73 1.65-1.65 1.65H5.85A1.65 1.65 0 0 1 4.2 19.35Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="8.2" r="4" />
      <path d="M4.75 20c0-3.3 3.25-5.6 7.25-5.6s7.25 2.3 7.25 5.6" />
    </svg>
  );

export const CookieNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12.2 2.04a10 10 0 1 0 9.76 10.66.95.95 0 0 0-.98-.97 2.85 2.85 0 0 1-2.83-3.13 2.85 2.85 0 0 1-3.14-3.12 2.85 2.85 0 0 1-2.06-2.54.94.94 0 0 0-.75-.9ZM8.6 8.3a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm6.2 4.1a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Zm-4.9 3.6a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3Zm-3.1-3.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm8.8 3.8a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5" />
      <circle cx="8.5" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="14" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="11" cy="16.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="7.5" cy="14" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="0.7" fill="currentColor" stroke="none" />
    </svg>
  );

export const BellNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v3.12c0 .9-.32 1.77-.9 2.46l-.98 1.17A1.25 1.25 0 0 0 4.58 17.8h14.84a1.25 1.25 0 0 0 .96-2.05l-.98-1.17a3.85 3.85 0 0 1-.9-2.46V9A6.5 6.5 0 0 0 12 2.5Z"
      />
      <path
        fill="currentColor"
        d="M9.35 19.2a2.75 2.75 0 0 0 5.3 0h-5.3Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M6 8.5a6 6 0 0 1 12 0c0 4.3 1.5 6.2 2.2 7.1a.6.6 0 0 1-.47.97H4.27a.6.6 0 0 1-.47-.97C4.5 14.7 6 12.8 6 8.5Z" />
      <path d="M9.8 19.5a2.3 2.3 0 0 0 4.4 0" />
    </svg>
  );

export const SettingsNavIcon: React.FC<NavIconProps> = ({active = false, className = 'h-[22px] w-[22px]'}) =>
  active ? (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9.72 2.56a1.75 1.75 0 0 1 1.72-1.44h1.12c.85 0 1.58.61 1.72 1.44l.22 1.28a7.4 7.4 0 0 1 1.54.89l1.22-.45a1.75 1.75 0 0 1 2.13.77l.56.97a1.75 1.75 0 0 1-.39 2.22l-1 .83c.08.47.12.96.12 1.45s-.04.98-.12 1.45l1 .83a1.75 1.75 0 0 1 .39 2.22l-.56.97a1.75 1.75 0 0 1-2.13.77l-1.22-.45a7.4 7.4 0 0 1-1.54.89l-.22 1.28a1.75 1.75 0 0 1-1.72 1.44h-1.12a1.75 1.75 0 0 1-1.72-1.44l-.22-1.28a7.4 7.4 0 0 1-1.54-.89l-1.22.45a1.75 1.75 0 0 1-2.13-.77l-.56-.97a1.75 1.75 0 0 1 .39-2.22l1-.83a7.9 7.9 0 0 1 0-2.9l-1-.83a1.75 1.75 0 0 1-.39-2.22l.56-.97a1.75 1.75 0 0 1 2.13-.77l1.22.45a7.4 7.4 0 0 1 1.54-.89l.22-1.28ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
