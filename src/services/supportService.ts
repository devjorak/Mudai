export const APP_VERSION = '1.0.0';
export const OTA_WEB_BUILD_ID = '1.0.0';
export const CURRENT_RELEASE_TITLE = 'Mudai v1.0 — Google Play Release';
export const CURRENT_RELEASE_CHANGES: string[] = [
  'Initial Google Play release with built-in Mudai manga & manhwa catalog and custom source support',
  'Offline chapter downloads with smart chapter-range batch saving and Download While Reading',
  'Cloud library sync with Google Sign-In, reading stats, and Smooth Mode',
  'Google Play Billing (Google Pay) support for Golden Cookie supporter perks',
];
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 15;
export const USERNAME_COOLDOWN_DAYS = 7;
export const USERNAME_COOLDOWN_MS = USERNAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

const CURRENCY_STORAGE_KEY = 'mudai_cookie_currency_v1';

// Basic profanity & reserved handles filter for usernames
const BLOCKED_USERNAME_TERMS = [
  'admin',
  'administrator',
  'moderator',
  'mudai',
  'official',
  'support',
  'system',
  'staff',
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'cock',
  'pussy',
  'slut',
  'whore',
  'nigger',
  'nigga',
  'faggot',
  'fag',
  'retard',
  'kike',
  'spic',
  'chink',
  'nazi',
  'hitler',
  'rape',
  'rapist',
  'porn',
  'hentai',
  'putang',
  'gago',
  'tanga',
  'bobo',
  'ulol',
  'tarantado',
];

export type CookieCurrencyCode =
  | 'PHP'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'CAD'
  | 'AUD'
  | 'SGD'
  | 'JPY'
  | 'KRW';

export interface CookieCurrencyOption {
  code: CookieCurrencyCode;
  symbol: string;
  amount: string;
  numericAmount: number;
  formatted: string;
  region: string;
}

export const COOKIE_CURRENCIES: Record<CookieCurrencyCode, CookieCurrencyOption> = {
  PHP: {code: 'PHP', symbol: '₱', amount: '128', numericAmount: 128, formatted: '₱128', region: 'Philippines'},
  USD: {code: 'USD', symbol: '$', amount: '2.25', numericAmount: 2.25, formatted: '$2.25', region: 'United States'},
  EUR: {code: 'EUR', symbol: '€', amount: '2.09', numericAmount: 2.09, formatted: '€2.09', region: 'Europe'},
  GBP: {code: 'GBP', symbol: '£', amount: '1.79', numericAmount: 1.79, formatted: '£1.79', region: 'United Kingdom'},
  CAD: {code: 'CAD', symbol: 'C$', amount: '3.10', numericAmount: 3.1, formatted: 'C$3.10', region: 'Canada'},
  AUD: {code: 'AUD', symbol: 'A$', amount: '3.45', numericAmount: 3.45, formatted: 'A$3.45', region: 'Australia'},
  SGD: {code: 'SGD', symbol: 'S$', amount: '2.99', numericAmount: 2.99, formatted: 'S$2.99', region: 'Singapore'},
  JPY: {code: 'JPY', symbol: '¥', amount: '340', numericAmount: 340, formatted: '¥340', region: 'Japan'},
  KRW: {code: 'KRW', symbol: '₩', amount: '3,100', numericAmount: 3100, formatted: '₩3,100', region: 'South Korea'},
};

export const COOKIE_CURRENCY_LIST: CookieCurrencyOption[] = Object.values(COOKIE_CURRENCIES);

export function formatCurrencyAmount(code: CookieCurrencyCode, multiplier: number): string {
  const opt = COOKIE_CURRENCIES[code];
  const raw = opt.numericAmount * multiplier;
  if (code === 'PHP' || code === 'JPY' || code === 'KRW') {
    return `${opt.symbol}${Math.round(raw).toLocaleString()}`;
  }
  return `${opt.symbol}${raw.toFixed(2)}`;
}

export function detectDefaultCurrency(): CookieCurrencyCode {
  try {
    const saved = localStorage.getItem(CURRENCY_STORAGE_KEY) as CookieCurrencyCode | null;
    if (saved && saved in COOKIE_CURRENCIES) return saved;
  } catch {
    // Ignore
  }

  if (typeof window === 'undefined') return 'PHP';

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const lang = (navigator.language || '').toUpperCase();

  if (tz === 'Asia/Manila' || lang.endsWith('-PH')) return 'PHP';
  if (tz === 'Europe/London' || lang.endsWith('-GB')) return 'GBP';
  if (tz === 'Asia/Tokyo' || lang.startsWith('JA')) return 'JPY';
  if (tz === 'Asia/Seoul' || lang.startsWith('KO')) return 'KRW';
  if (tz === 'Asia/Singapore' || lang.endsWith('-SG')) return 'SGD';
  if (tz.startsWith('Australia/') || lang.endsWith('-AU')) return 'AUD';
  if (
    lang.endsWith('-CA') ||
    tz === 'America/Toronto' ||
    tz === 'America/Vancouver' ||
    tz === 'America/Montreal'
  ) {
    return 'CAD';
  }
  if (tz.startsWith('Europe/')) return 'EUR';
  if (tz.startsWith('America/') || lang.endsWith('-US')) return 'USD';

  return 'PHP';
}

export function savePreferredCurrency(code: CookieCurrencyCode): void {
  try {
    localStorage.setItem(CURRENCY_STORAGE_KEY, code);
  } catch {
    // Ignore
  }
}

export const DEFAULT_KOFI_COOKIE_URL = 'https://ko-fi.com/s/bafe4c443d';

export function getCookieCheckoutUrl(): string {
  const envUrl = (import.meta.env.VITE_COOKIE_CHECKOUT_URL as string | undefined)?.trim() || '';
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      // Fall back to default Ko-fi Golden Cookie shop URL
    }
  }
  return DEFAULT_KOFI_COOKIE_URL;
}

export function normalizePromoCode(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .toUpperCase();
}

export function isValidPromoCodeFormat(code: string): boolean {
  const normalized = normalizePromoCode(code);
  return /^MUDAI-[A-Z0-9]{6,20}$/.test(normalized);
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsernameFormat(raw: string): boolean {
  const clean = normalizeUsername(raw);
  return /^[a-z0-9_]{3,15}$/.test(clean);
}

export function containsBlockedUsernameTerm(raw: string): boolean {
  const clean = normalizeUsername(raw);
  const compact = clean.replace(/_/g, '');
  return BLOCKED_USERNAME_TERMS.some(
    (term) => clean === term || clean.includes(term) || compact.includes(term),
  );
}

export function validateUsername(raw: string): {
  ok: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = normalizeUsername(raw);
  if (normalized.length < USERNAME_MIN_LENGTH || normalized.length > USERNAME_MAX_LENGTH) {
    return {
      ok: false,
      normalized,
      reason: `Username must be ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} characters.`,
    };
  }
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      reason: 'Use only letters, numbers, and underscores (_).',
    };
  }
  if (containsBlockedUsernameTerm(normalized)) {
    return {
      ok: false,
      normalized,
      reason: 'That username is not allowed. Please pick another.',
    };
  }
  return {ok: true, normalized};
}

export function getUsernameCooldownInfo(lastUsernameChange: number | null, hasExistingUsername: boolean): {
  canChange: boolean;
  remainingMs: number;
  label: string;
} {
  if (!hasExistingUsername || !lastUsernameChange) {
    return {canChange: true, remainingMs: 0, label: ''};
  }
  const elapsed = Date.now() - lastUsernameChange;
  const remainingMs = USERNAME_COOLDOWN_MS - elapsed;
  if (remainingMs <= 0) {
    return {canChange: true, remainingMs: 0, label: ''};
  }
  const days = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
  const hours = Math.ceil((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const label = days > 0 ? `${days}d ${hours}h left` : `${Math.max(1, hours)}h left`;
  return {canChange: false, remainingMs, label};
}
