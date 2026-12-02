import type {
  Chapter,
  ExtensionStoreRepo,
  LibraryItem,
  ReaderSettings,
  ReadingLog,
  SourceExtension,
} from '../types/reader';

// ---------------------------------------------------------------------------
// Storage keys (all local-only so Firestore security rule whitelists stay 100% pure)
// ---------------------------------------------------------------------------
const KEYS = {
  proPrefs: 'mudai_reader_pro_prefs_v1',
  incognito: 'mudai_incognito_mode_v1',
  seriesNotes: 'mudai_series_notes_v1',
  chapterBookmarks: 'mudai_chapter_bookmarks_v1',
  pageMoments: 'mudai_page_moments_v1',
  chapterCache: 'mudai_chapter_pages_cache_v1',
  cadenceCache: 'mudai_release_cadence_v1',
} as const;

export type ReaderColorFilter = 'none' | 'grayscale' | 'invert' | 'warm_sepia' | 'oled_night';
export type ReaderCanvasBg = 'oled_black' | 'dark_slate' | 'warm_paper';

export interface ReaderProPrefs {
  brightness: number; // 35..100
  contrast: number; // 75..135
  colorFilter: ReaderColorFilter;
  canvasBg: ReaderCanvasBg;
  pageGapPx: number; // 0..48 (for strip modes)
  sidePaddingPx: number; // 0..80
  dualPageMode: boolean; // Two-page spread for RTL / LTR (auto-solos wide spreads)
  ambientGlow: boolean; // Subtle cinema edge light behind panels
  showReadingEta: boolean; // Dynamic remaining chapter reading time (~3m left)
  tapEdgeScroll: boolean; // Tap upper/lower strip edge to page-scroll smoothly
  autoMarkDuplicateChapters: boolean; // Mark same-number scanlator duplicates as read
}

export const DEFAULT_READER_PRO_PREFS: ReaderProPrefs = {
  brightness: 100,
  contrast: 100,
  colorFilter: 'none',
  canvasBg: 'oled_black',
  pageGapPx: 0,
  sidePaddingPx: 0,
  dualPageMode: false,
  ambientGlow: false,
  showReadingEta: true,
  tapEdgeScroll: true,
  autoMarkDuplicateChapters: true,
};

export interface PageMomentPin {
  id: string;
  seriesId: string;
  chapterId: string;
  chapterNumber: string;
  pageIndex: number; // 0-based
  note: string;
  createdAt: number;
}

export interface ReleaseCadencePrediction {
  seriesId: string;
  medianIntervalDays: number;
  lastChapterNumber: string;
  lastPublishedAt: number;
  predictedNextAt: number;
  sampleCount: number;
  computedAt: number;
}

interface ChapterPagesCacheEntry {
  urls: string[];
  savedAt: number;
  dataSaver: boolean;
}

const CHAPTER_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours (Mihon-grade cache)
const MAX_CACHED_CHAPTERS = 80;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

// ---------------------------------------------------------------------------
// 1. Reader Pro Preferences (Color Filters, Dual Page, Gaps, Ambient Glow, ETA)
// ---------------------------------------------------------------------------
export function loadReaderProPrefs(): ReaderProPrefs {
  const saved = readJson<Partial<ReaderProPrefs>>(KEYS.proPrefs, {});
  return {
    ...DEFAULT_READER_PRO_PREFS,
    ...saved,
    brightness: Math.max(35, Math.min(100, Number(saved.brightness ?? 100))),
    contrast: Math.max(75, Math.min(135, Number(saved.contrast ?? 100))),
    pageGapPx: Math.max(0, Math.min(48, Number(saved.pageGapPx ?? 0))),
    sidePaddingPx: Math.max(0, Math.min(80, Number(saved.sidePaddingPx ?? 0))),
  };
}

export function saveReaderProPrefs(patch: Partial<ReaderProPrefs>): ReaderProPrefs {
  const next: ReaderProPrefs = {
    ...loadReaderProPrefs(),
    ...patch,
  };
  writeJson(KEYS.proPrefs, next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mudai:reader-prefs', {detail: next}));
  }
  return next;
}

/**
 * Computes CSS filter string for manga/manhwa page <img> elements ONLY
 * (never applied to HUD, controls, or transition screens — matching Mihon's fix!).
 */
export function buildPageFilterCss(prefs: ReaderProPrefs): string | undefined {
  const parts: string[] = [];
  if (prefs.brightness !== 100) {
    parts.push(`brightness(${(prefs.brightness / 100).toFixed(2)})`);
  }
  if (prefs.contrast !== 100) {
    parts.push(`contrast(${(prefs.contrast / 100).toFixed(2)})`);
  }
  switch (prefs.colorFilter) {
    case 'grayscale':
      parts.push('grayscale(1)');
      break;
    case 'invert':
      parts.push('invert(0.92) hue-rotate(180deg)');
      break;
    case 'warm_sepia':
      parts.push('sepia(0.32) saturate(0.92)');
      break;
    case 'oled_night':
      parts.push('invert(0.96) contrast(1.08) hue-rotate(180deg)');
      break;
    default:
      break;
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function getCanvasBgClass(bg: ReaderCanvasBg): string {
  switch (bg) {
    case 'dark_slate':
      return 'bg-[#14151A]';
    case 'warm_paper':
      return 'bg-[#1D1914]';
    case 'oled_black':
    default:
      return 'bg-[#000000]';
  }
}

// ---------------------------------------------------------------------------
// 2. Incognito Mode (Global + Reader Instant Toggle)
// ---------------------------------------------------------------------------
export function getIncognitoMode(): boolean {
  try {
    return localStorage.getItem(KEYS.incognito) === '1';
  } catch {
    return false;
  }
}

export function setIncognitoMode(enabled: boolean): boolean {
  try {
    localStorage.setItem(KEYS.incognito, enabled ? '1' : '0');
  } catch {
    // Ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mudai:incognito', {detail: enabled}));
  }
  return enabled;
}

export function subscribeIncognitoMode(cb: (enabled: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<boolean>;
    cb(Boolean(custom.detail));
  };
  window.addEventListener('mudai:incognito', handler);
  return () => window.removeEventListener('mudai:incognito', handler);
}

// ---------------------------------------------------------------------------
// 3. Personal Series Notes
// ---------------------------------------------------------------------------
export function getAllSeriesNotes(): Record<string, string> {
  return readJson<Record<string, string>>(KEYS.seriesNotes, {});
}

export function getSeriesNote(seriesId: string): string {
  const all = getAllSeriesNotes();
  return all[seriesId] || '';
}

export function setSeriesNote(seriesId: string, note: string): void {
  const all = getAllSeriesNotes();
  const trimmed = note.trim();
  if (!trimmed) {
    delete all[seriesId];
  } else {
    all[seriesId] = note.slice(0, 2000);
  }
  writeJson(KEYS.seriesNotes, all);
}

// ---------------------------------------------------------------------------
// 4. Bookmarked Chapters
// ---------------------------------------------------------------------------
export function getAllBookmarkedChapters(): Record<string, string[]> {
  return readJson<Record<string, string[]>>(KEYS.chapterBookmarks, {});
}

export function getBookmarkedChapters(seriesId: string): string[] {
  const all = getAllBookmarkedChapters();
  return Array.isArray(all[seriesId]) ? all[seriesId] : [];
}

export function toggleBookmarkedChapter(seriesId: string, chapterId: string): string[] {
  const all = getAllBookmarkedChapters();
  const current = new Set(Array.isArray(all[seriesId]) ? all[seriesId] : []);
  if (current.has(chapterId)) {
    current.delete(chapterId);
  } else {
    current.add(chapterId);
  }
  const next = Array.from(current);
  if (next.length === 0) {
    delete all[seriesId];
  } else {
    all[seriesId] = next;
  }
  writeJson(KEYS.chapterBookmarks, all);
  return next;
}

// ---------------------------------------------------------------------------
// 5. Moment Pins (Per-Page Panel Bookmarks — Beyond Mihon!)
// ---------------------------------------------------------------------------
export function getAllPageMoments(): Record<string, PageMomentPin[]> {
  return readJson<Record<string, PageMomentPin[]>>(KEYS.pageMoments, {});
}

export function getPageMoments(seriesId: string): PageMomentPin[] {
  const all = getAllPageMoments();
  return Array.isArray(all[seriesId]) ? all[seriesId] : [];
}

export function addPageMoment(params: {
  seriesId: string;
  chapterId: string;
  chapterNumber: string;
  pageIndex: number;
  note?: string;
}): PageMomentPin {
  const all = getAllPageMoments();
  const list = Array.isArray(all[params.seriesId]) ? [...all[params.seriesId]] : [];
  // Deduplicate if same chapter + page already pinned (update note)
  const existingIdx = list.findIndex(
    (p) => p.chapterId === params.chapterId && p.pageIndex === params.pageIndex,
  );
  const pin: PageMomentPin = {
    id:
      existingIdx >= 0
        ? list[existingIdx].id
        : `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    seriesId: params.seriesId,
    chapterId: params.chapterId,
    chapterNumber: params.chapterNumber,
    pageIndex: Math.max(0, Math.floor(params.pageIndex)),
    note: (params.note || '').trim().slice(0, 160),
    createdAt: Date.now(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = pin;
  } else {
    list.unshift(pin);
  }
  all[params.seriesId] = list.slice(0, 60);
  writeJson(KEYS.pageMoments, all);
  return pin;
}

export function removePageMoment(seriesId: string, pinId: string): PageMomentPin[] {
  const all = getAllPageMoments();
  const next = (Array.isArray(all[seriesId]) ? all[seriesId] : []).filter((p) => p.id !== pinId);
  if (next.length === 0) {
    delete all[seriesId];
  } else {
    all[seriesId] = next;
  }
  writeJson(KEYS.pageMoments, all);
  return next;
}

// ---------------------------------------------------------------------------
// 6. 24-Hour Chapter Page URL Cache (Mihon-grade instant reopen + prefetch)
// ---------------------------------------------------------------------------
export function getCachedChapterPages(
  chapterId: string,
  dataSaver: boolean,
): string[] | null {
  const store = readJson<Record<string, ChapterPagesCacheEntry>>(KEYS.chapterCache, {});
  const entry = store[chapterId];
  if (!entry || !Array.isArray(entry.urls) || entry.urls.length === 0) return null;
  if (entry.dataSaver !== dataSaver) return null;
  if (Date.now() - entry.savedAt > CHAPTER_CACHE_TTL_MS) {
    delete store[chapterId];
    writeJson(KEYS.chapterCache, store);
    return null;
  }
  return entry.urls;
}

export function setCachedChapterPages(
  chapterId: string,
  urls: string[],
  dataSaver: boolean,
): void {
  if (!urls.length) return;
  const store = readJson<Record<string, ChapterPagesCacheEntry>>(KEYS.chapterCache, {});
  const now = Date.now();
  // Prune expired
  for (const [k, v] of Object.entries(store)) {
    if (!v || now - v.savedAt > CHAPTER_CACHE_TTL_MS) {
      delete store[k];
    }
  }
  store[chapterId] = {urls, savedAt: now, dataSaver};
  const keys = Object.keys(store);
  if (keys.length > MAX_CACHED_CHAPTERS) {
    keys
      .sort((a, b) => (store[a]?.savedAt || 0) - (store[b]?.savedAt || 0))
      .slice(0, keys.length - MAX_CACHED_CHAPTERS)
      .forEach((oldKey) => {
        delete store[oldKey];
      });
  }
  writeJson(KEYS.chapterCache, store);
}

export function getChapterCacheCount(): number {
  const store = readJson<Record<string, ChapterPagesCacheEntry>>(KEYS.chapterCache, {});
  const now = Date.now();
  return Object.values(store).filter((e) => e && now - e.savedAt <= CHAPTER_CACHE_TTL_MS).length;
}

export function clearChapterPagesCache(): void {
  try {
    localStorage.removeItem(KEYS.chapterCache);
  } catch {
    // Ignore
  }
}

// ---------------------------------------------------------------------------
// 7. Smart Release Cadence Prediction (Mihon v0.21 median interval capped at 28d)
// ---------------------------------------------------------------------------
export function predictNextRelease(
  seriesId: string,
  chapters: Chapter[],
): ReleaseCadencePrediction | null {
  if (!chapters || chapters.length < 2) return null;
  const now = Date.now();

  // Deduplicate by chapter number and filter out invalid or future dates
  const byNumber = new Map<string, {num: number; ts: number; rawNum: string}>();
  for (const ch of chapters) {
    const ts = Date.parse(ch.publishedAt);
    if (!Number.isFinite(ts) || ts <= 0 || ts > now + 3600_000) continue;
    const key = ch.number.trim();
    const prev = byNumber.get(key);
    if (!prev || ts < prev.ts) {
      byNumber.set(key, {num: parseFloat(key) || 0, ts, rawNum: key});
    }
  }

  const ordered = Array.from(byNumber.values()).sort((a, b) => a.ts - b.ts);
  if (ordered.length < 2) return null;

  // Use last 10 unique chapter drops for current pacing
  const recent = ordered.slice(-10);
  const intervalsDays: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const diffDays = (recent[i].ts - recent[i - 1].ts) / 86400_000;
    if (diffDays >= 0.5 && diffDays <= 90) {
      intervalsDays.push(diffDays);
    }
  }
  if (intervalsDays.length === 0) return null;

  intervalsDays.sort((a, b) => a - b);
  const mid = Math.floor(intervalsDays.length / 2);
  const median =
    intervalsDays.length % 2 === 0
      ? (intervalsDays[mid - 1] + intervalsDays[mid]) / 2
      : intervalsDays[mid];

  // Mihon v0.21 caps interval at 28 days so long hiatuses don't skew prediction
  const clampedMedian = Math.max(1, Math.min(28, Math.round(median)));
  const last = recent[recent.length - 1];
  const predictedNextAt = last.ts + clampedMedian * 86400_000;

  const prediction: ReleaseCadencePrediction = {
    seriesId,
    medianIntervalDays: clampedMedian,
    lastChapterNumber: last.rawNum,
    lastPublishedAt: last.ts,
    predictedNextAt,
    sampleCount: intervalsDays.length,
    computedAt: now,
  };

  // Persist to cadence cache for Library & Updates Upcoming view
  const cache = readJson<Record<string, ReleaseCadencePrediction>>(KEYS.cadenceCache, {});
  cache[seriesId] = prediction;
  writeJson(KEYS.cadenceCache, cache);

  return prediction;
}

export function getAllCachedCadences(): Record<string, ReleaseCadencePrediction> {
  return readJson<Record<string, ReleaseCadencePrediction>>(KEYS.cadenceCache, {});
}

export function formatReleasePredictionLabel(pred: ReleaseCadencePrediction): string {
  const diffMs = pred.predictedNextAt - Date.now();
  const diffDays = Math.ceil(diffMs / 86400_000);
  if (diffDays <= 0) {
    const overdue = Math.abs(diffDays);
    return overdue <= 2 ? 'Expected any time' : `~${pred.medianIntervalDays}d cadence · due soon`;
  }
  if (diffDays === 1) return 'Est. next chapter tomorrow';
  return `Est. next chapter in ~${diffDays}d`;
}

// ---------------------------------------------------------------------------
// 8. Power Library Search Parser (Mihon-style operators)
//    Supports: author:X, genre:X / tag:X, src:X, shelf:X,
//    unread>N, unread<N, unread=N, fav:yes, -exclude, OR / ||
// ---------------------------------------------------------------------------
function getUnreadCount(item: LibraryItem): number {
  if (!item.totalChapters || item.totalChapters <= 0) return 0;
  return Math.max(0, item.totalChapters - (item.readChapterIds?.length || 0));
}

function matchesSingleClause(
  item: LibraryItem,
  clause: string,
  displayTitle: string,
  sourceName: string,
): boolean {
  // Tokenize keeping quoted phrases intact
  const tokens = clause.match(/-?[a-zA-Z]+(?::|[><=]=?)"[^"]+"|-?"[^"]+"|\S+/g) || [];
  if (tokens.length === 0) return true;

  const titlePool = `${displayTitle} ${item.title} ${item.englishTitle || ''} ${item.originalTitle || ''}`.toLowerCase();
  const authorLower = (item.author || '').toLowerCase();
  const genresLower = (item.genres || []).map((g) => g.toLowerCase());
  const srcLower = `${item.sourceId} ${sourceName}`.toLowerCase();
  const unread = getUnreadCount(item);

  for (const rawToken of tokens) {
    const negated = rawToken.startsWith('-') && rawToken.length > 1;
    const token = negated ? rawToken.slice(1) : rawToken;
    const cleanVal = (s: string) => s.replace(/^"|"$/g, '').toLowerCase();

    let matched = true;

    const unreadMatch = token.match(/^unread([><=]=?)(\d+)$/i);
    if (unreadMatch) {
      const op = unreadMatch[1];
      const target = Number(unreadMatch[2]);
      if (op === '>') matched = unread > target;
      else if (op === '>=') matched = unread >= target;
      else if (op === '<') matched = unread < target;
      else if (op === '<=') matched = unread <= target;
      else matched = unread === target;
    } else if (/^author:/i.test(token)) {
      const val = cleanVal(token.slice(7));
      matched = authorLower.includes(val);
    } else if (/^(genre|tag):/i.test(token)) {
      const val = cleanVal(token.replace(/^(genre|tag):/i, ''));
      matched = genresLower.some((g) => g.includes(val));
    } else if (/^(src|source):/i.test(token)) {
      const val = cleanVal(token.replace(/^(src|source):/i, ''));
      matched = srcLower.includes(val);
    } else if (/^shelf:/i.test(token)) {
      const val = cleanVal(token.slice(6));
      matched = item.shelf.toLowerCase().includes(val);
    } else if (/^fav:(yes|true|1)$/i.test(token)) {
      matched = Boolean(item.isFavorite);
    } else if (/^fav:(no|false|0)$/i.test(token)) {
      matched = !item.isFavorite;
    } else if (/^format:/i.test(token)) {
      const val = cleanVal(token.slice(7));
      matched = item.format.toLowerCase() === val;
    } else {
      const val = cleanVal(token);
      matched =
        titlePool.includes(val) ||
        authorLower.includes(val) ||
        genresLower.some((g) => g.includes(val));
    }

    if (negated ? matched : !matched) {
      return false;
    }
  }
  return true;
}

export function matchesLibraryPowerQuery(
  item: LibraryItem,
  rawQuery: string,
  displayTitle: string,
  sourceName = '',
): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;
  // Split top-level OR / || clauses
  const orClauses = trimmed
    .split(/\s+(?:OR|\|\|)\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
  if (orClauses.length === 0) return true;
  return orClauses.some((clause) => matchesSingleClause(item, clause, displayTitle, sourceName));
}

// ---------------------------------------------------------------------------
// 9. Full JSON Backup Export, Mihon-Style Safe Merge Restore & CSV Export
// ---------------------------------------------------------------------------
export interface MudaiBackupPayload {
  schema: 'mudai-backup-v1';
  exportedAt: string;
  library: Record<string, LibraryItem>;
  readingLogs: ReadingLog[];
  settings: ReaderSettings;
  extensionStores: ExtensionStoreRepo[];
  extensions: SourceExtension[];
  proPrefs: ReaderProPrefs;
  seriesNotes: Record<string, string>;
  chapterBookmarks: Record<string, string[]>;
  pageMoments: Record<string, PageMomentPin[]>;
}

export function buildMudaiBackupPayload(params: {
  library: Record<string, LibraryItem>;
  readingLogs: ReadingLog[];
  settings: ReaderSettings;
  extensionStores: ExtensionStoreRepo[];
  extensions: SourceExtension[];
}): MudaiBackupPayload {
  return {
    schema: 'mudai-backup-v1',
    exportedAt: new Date().toISOString(),
    library: params.library,
    readingLogs: params.readingLogs,
    settings: params.settings,
    extensionStores: params.extensionStores.filter((s) => !s.isBuiltIn),
    extensions: params.extensions,
    proPrefs: loadReaderProPrefs(),
    seriesNotes: getAllSeriesNotes(),
    chapterBookmarks: getAllBookmarkedChapters(),
    pageMoments: getAllPageMoments(),
  };
}

/**
 * Mihon v0.21-style Safe Merge Restore:
 * Never blindly wipes existing library progress — unions read chapters, keeps
 * the latest progress/rating/favorite, and restores notes, bookmarks, and moments.
 */
export function parseAndMergeBackup(
  rawJsonText: string,
  currentLibrary: Record<string, LibraryItem>,
): {
  mergedLibrary: Record<string, LibraryItem>;
  addedCount: number;
  updatedCount: number;
  settings?: Partial<ReaderSettings>;
  restoredExtras: number;
} {
  let parsed: Partial<MudaiBackupPayload>;
  try {
    parsed = JSON.parse(rawJsonText) as Partial<MudaiBackupPayload>;
  } catch {
    throw new Error('Invalid JSON file. Choose a valid Mudai backup (.json).');
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.library || typeof parsed.library !== 'object') {
    throw new Error('This file does not look like a Mudai backup.');
  }

  const mergedLibrary: Record<string, LibraryItem> = {...currentLibrary};
  let addedCount = 0;
  let updatedCount = 0;

  for (const [key, incoming] of Object.entries(parsed.library)) {
    if (!incoming || typeof incoming !== 'object' || !incoming.seriesId) continue;
    const existing = mergedLibrary[key];
    if (!existing) {
      mergedLibrary[key] = {
        ...incoming,
        readChapterIds: Array.isArray(incoming.readChapterIds)
          ? incoming.readChapterIds.slice(-200)
          : [],
      };
      addedCount += 1;
    } else {
      const unionRead = Array.from(
        new Set([...(existing.readChapterIds || []), ...(incoming.readChapterIds || [])]),
      ).slice(-200);
      const useIncomingProgress = (incoming.updatedAt || 0) > (existing.updatedAt || 0);
      mergedLibrary[key] = {
        ...existing,
        isFavorite: existing.isFavorite || Boolean(incoming.isFavorite),
        rating: existing.rating > 0 ? existing.rating : incoming.rating || 0,
        lastChapterId: useIncomingProgress
          ? incoming.lastChapterId || existing.lastChapterId
          : existing.lastChapterId || incoming.lastChapterId,
        lastChapterNumber: useIncomingProgress
          ? incoming.lastChapterNumber || existing.lastChapterNumber
          : existing.lastChapterNumber || incoming.lastChapterNumber,
        lastPage: useIncomingProgress ? incoming.lastPage : existing.lastPage,
        totalPages: Math.max(existing.totalPages || 0, incoming.totalPages || 0),
        totalChapters: Math.max(existing.totalChapters || 0, incoming.totalChapters || 0),
        readChapterIds: unionRead,
        updatedAt: Math.max(existing.updatedAt || 0, incoming.updatedAt || 0),
      };
      updatedCount += 1;
    }
  }

  let restoredExtras = 0;

  if (parsed.proPrefs && typeof parsed.proPrefs === 'object') {
    saveReaderProPrefs(parsed.proPrefs);
    restoredExtras += 1;
  }

  if (parsed.seriesNotes && typeof parsed.seriesNotes === 'object') {
    const mergedNotes = {...parsed.seriesNotes, ...getAllSeriesNotes()};
    writeJson(KEYS.seriesNotes, mergedNotes);
    restoredExtras += Object.keys(parsed.seriesNotes).length;
  }

  if (parsed.chapterBookmarks && typeof parsed.chapterBookmarks === 'object') {
    const currentBm = getAllBookmarkedChapters();
    const mergedBm: Record<string, string[]> = {...currentBm};
    for (const [sid, chs] of Object.entries(parsed.chapterBookmarks)) {
      if (!Array.isArray(chs)) continue;
      mergedBm[sid] = Array.from(new Set([...(mergedBm[sid] || []), ...chs]));
    }
    writeJson(KEYS.chapterBookmarks, mergedBm);
    restoredExtras += Object.keys(parsed.chapterBookmarks).length;
  }

  if (parsed.pageMoments && typeof parsed.pageMoments === 'object') {
    const currentMoments = getAllPageMoments();
    const mergedMoments: Record<string, PageMomentPin[]> = {...currentMoments};
    for (const [sid, pins] of Object.entries(parsed.pageMoments)) {
      if (!Array.isArray(pins)) continue;
      const existingIds = new Set((mergedMoments[sid] || []).map((p) => p.id));
      const next = [...(mergedMoments[sid] || [])];
      for (const pin of pins) {
        if (pin && pin.id && !existingIds.has(pin.id)) next.push(pin);
      }
      mergedMoments[sid] = next.slice(0, 60);
    }
    writeJson(KEYS.pageMoments, mergedMoments);
    restoredExtras += Object.keys(parsed.pageMoments).length;
  }

  return {
    mergedLibrary,
    addedCount,
    updatedCount,
    settings: parsed.settings,
    restoredExtras,
  };
}

export function buildLibraryCsv(items: LibraryItem[]): string {
  const escape = (v: string | number | boolean) => {
    const s = String(v ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = [
    'Title',
    'Author',
    'Format',
    'Shelf',
    'Favorite',
    'Rating',
    'Last Chapter',
    'Chapters Read',
    'Total Chapters',
    'Source',
    'Genres',
  ];
  const rows = items.map((item) =>
    [
      item.englishTitle || item.title,
      item.author,
      item.format,
      item.shelf,
      item.isFavorite ? 'Yes' : 'No',
      item.rating || '',
      item.lastChapterNumber || '',
      item.readChapterIds?.length || 0,
      item.totalChapters || '',
      item.sourceId,
      (item.genres || []).join('; '),
    ]
      .map(escape)
      .join(','),
  );
  return [header.join(','), ...rows].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], {type: mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
