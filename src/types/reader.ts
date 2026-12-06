export type SeriesFormat = 'manhwa' | 'manga';

export type ShelfType = 'reading' | 'plan_to_read' | 'completed' | 'on_hold';

export type ReadingMode = 'long_strip' | 'long_strip_gap' | 'rtl' | 'ltr';

export type ZoomFit = 'fit_width' | 'fit_height' | 'original';

export type SourceType = 'asura' | 'comix' | 'mangadex' | 'store_pkg' | 'custom_json' | 'local';

export type AppTab =
  | 'library'
  | 'discover'
  | 'downloads'
  | 'updates'
  | 'sources'
  | 'stats'
  | 'settings';

export interface Series {
  id: string;
  sourceId: string;
  title: string;
  englishTitle?: string;
  originalTitle?: string;
  author: string;
  artist?: string;
  format: SeriesFormat;
  status: 'ongoing' | 'completed' | 'hiatus';
  genres: string[];
  coverUrl: string;
  synopsis: string;
  year?: number;
  chapterCount?: number;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  seriesId: string;
  sourceId: string;
  number: string;
  title: string;
  publishedAt: string;
  pageCount: number;
  language: string;
  scanlator?: string;
}

export interface LibraryItem {
  seriesId: string;
  sourceId: string;
  title: string;
  englishTitle?: string;
  originalTitle?: string;
  author: string;
  coverUrl: string;
  format: SeriesFormat;
  genres: string[];
  shelf: ShelfType;
  rating: number; // 0 = unrated, 1-10 MAL-style score
  isFavorite: boolean;
  notificationsEnabled: boolean;
  lastChapterId: string;
  lastChapterNumber: string;
  lastPage: number;
  totalPages: number;
  totalChapters: number;
  readChapterIds: string[];
  updatedAt: number;
}

export interface ReadingLog {
  id: string;
  dateKey: string; // YYYY-MM-DD
  seriesId: string;
  seriesTitle: string;
  format: SeriesFormat;
  primaryGenre: string;
  chaptersRead: number;
  pagesRead: number;
  secondsSpent: number;
  updatedAt: number;
}

export interface SourceExtension {
  id: string;
  name: string;
  type: SourceType;
  endpointUrl: string;
  language: string;
  description: string;
  storeId?: string;
  version?: string;
  enabled: boolean;
  pinned: boolean;
  seriesCount?: number;
  addedAt: number;
}

export interface ExtensionStoreRepo {
  id: string;
  name: string;
  repoUrl: string;
  websiteUrl: string;
  communityUrl: string;
  description: string;
  addedAt: number;
  lastSyncedAt?: number;
  isBuiltIn?: boolean;
  creator?: string;
}

export interface StoreCatalogPackage {
  id: string;
  storeId: string;
  name: string;
  type: SourceType;
  language: string;
  version: string;
  endpointUrl: string;
  description: string;
  formats: string;
  category: 'manhwa' | 'manga' | 'multi' | 'offline';
  tags: string[];
  hasScanlators?: boolean;
  featured?: boolean;
  changelog?: string;
  updatedAt?: number;
}

export interface ExtensionUpdateItem {
  extension: SourceExtension;
  latestPackage: StoreCatalogPackage;
  currentVersion: string;
  latestVersion: string;
  storeName: string;
  changelog?: string;
}

export interface UserProfileData {
  displayName: string;
  username: string; // 3-15 char unique handle without leading @
  isAdFree: boolean;
  cookieSupporter?: boolean;
  cookies: number;
  lastUsernameChange: number | null; // epoch ms or null
  unlockedChapters: string[];
  avatarUrl: string;
  bio: string;
  birthday: string; // YYYY-MM-DD or empty
  hideProfile: boolean;
  hideStats: boolean;
  hideReadList: boolean;
}

export interface GlobalChatMessage {
  id: string;
  senderId: string;
  username: string;
  text: string;
  isAdFree: boolean;
  createdAt: number;
}

export interface DmThread {
  roomId: string;
  participants: string[];
  participant1: string;
  participant2: string;
  participant1Name: string;
  participant2Name: string;
  lastMessage: string;
  lastSenderId: string;
  updatedAt: number;
}

export interface DmMessage {
  id: string;
  roomId: string;
  senderId: string;
  recipientId: string;
  username: string;
  text: string;
  createdAt: number;
}

export interface FriendEntry {
  friendUid: string;
  username: string;
  displayName: string;
  addedAt: number;
}

export interface ReleaseNotification {
  id: string;
  seriesId: string;
  sourceId: string;
  seriesTitle: string;
  coverUrl: string;
  chapterId: string;
  chapterNumber: string;
  chapterTitle: string;
  publishedAt: string;
  seen: boolean;
}

export interface ReaderSettings {
  defaultReadingMode: ReadingMode;
  defaultZoomFit: ZoomFit;
  dataSaver: boolean;
  autoDownloadWhileReading?: boolean;
  autoDownloadAheadCount?: number;
  notificationsEnabled: boolean;
  preferEnglishTitles: boolean;
  autoUpdateExtensions?: boolean;
  blockedScanlators: string[];
  preferredScanlators: string[];
}

export interface OfflineChapterMeta {
  chapterId: string;
  seriesId: string;
  sourceId: string;
  seriesTitle: string;
  seriesEnglishTitle?: string;
  seriesOriginalTitle?: string;
  coverUrl?: string;
  coverDataUrl?: string;
  author?: string;
  format?: SeriesFormat;
  chapterNumber: string;
  chapterTitle: string;
  pageCount: number;
  byteSize: number;
  downloadedAt: number;
}

export interface SearchFilters {
  query: string;
  author: string;
  genres: string[];
  format: 'all' | SeriesFormat;
  sourceId: string;
  page?: number;
}

export interface SourceAdapter {
  id: string;
  name: string;
  type: SourceType;
  language: string;
  search: (filters: SearchFilters) => Promise<Series[]>;
  getSeriesById: (seriesId: string) => Promise<Series | null>;
  getChapters: (seriesId: string) => Promise<Chapter[]>;
  getChapterPages: (chapterId: string, options?: {dataSaver?: boolean}) => Promise<string[]>;
}
