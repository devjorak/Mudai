import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {deleteUser, onAuthStateChanged, type User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  clampInt,
  clampStr,
  db,
  getAndroidNativePackageInfo,
  handleFirestoreError,
  OperationType,
  resolveGoogleRedirectSignIn,
  sanitizeFirestoreId,
  sendPasswordReset as sendFirebasePasswordReset,
  signInAsAnonymousGuest,
  signInWithApplePopup,
  signInWithEmailPassword,
  signInWithGooglePopup,
  signOutFirebase,
  signUpWithEmailPassword,
} from '../lib/firebase';
import {
  dispatchChapterNotification,
  getNotificationStatus,
  isNativeAndroidNotificationSupported,
  openNativeNotificationSettings,
  requestNotificationPermission,
  type NotificationSupportStatus,
} from '../services/notifications';
import {
  clearAllOfflineData,
  deleteOfflineChapter,
  downloadChapterOffline,
  importComicArchiveFile,
  listOfflineChapters,
  saveLocalPack,
  type LocalPackRecord,
} from '../services/offlineStore';
import {getIncognitoMode, getSeriesNote, setSeriesNote} from '../services/readerEnhancements';
import {isPlaceholderRepoEntry} from '../services/genericSourceEngine';
import {
  BUILTIN_MUDAI_STORE,
  BUILTIN_MUDAI_STORE_ID,
  DEFAULT_EXTENSIONS,
  DEFAULT_EXTENSION_STORES,
  MUDAI_OFFICIAL_PACKAGES,
  compareSemver,
  fetchCustomExtensionManifest,
  resolveAdapter,
  syncExtensionStoreRepo,
  validateExtensionStoreUrl,
} from '../services/sourceRegistry';
import {getPlayBillingState, subscribePlayBilling} from '../services/shopBillingService';
import {
  getUsernameCooldownInfo,
  isValidUsernameFormat,
  normalizeUsername,
  validateUsername,
} from '../services/supportService';
import {
  deleteFriendEntry,
  lookupUserByUsername,
  saveFriendEntry,
  subscribeFriends,
} from '../services/chatService';
import {redeemPromoCodeTransaction} from '../services/promoCodeService';
import type {
  Chapter,
  ExtensionStoreRepo,
  ExtensionUpdateItem,
  FriendEntry,
  LibraryItem,
  OfflineChapterMeta,
  ReaderSettings,
  ReadingLog,
  ReleaseNotification,
  Series,
  ShelfType,
  SourceExtension,
  StoreCatalogPackage,
  UserProfileData,
} from '../types/reader';

const STORAGE_KEYS = {
  library: 'mudai_library_v3',
  logs: 'mudai_logs_v3',
  extensions: 'mudai_extensions_v5',
  stores: 'mudai_stores_v5',
  storeCatalog: 'mudai_store_catalog_v2',
  settings: 'mudai_settings_v3',
  profile: 'mudai_profile_v3',
  updates: 'mudai_updates_v3',
  friends: 'mudai_friends_v1',
  playStoreCleanV1: 'mudai_playstore_clean_v1',
};

const DEFAULT_SETTINGS: ReaderSettings = {
  defaultReadingMode: 'long_strip',
  defaultZoomFit: 'fit_height',
  dataSaver: false,
  autoDownloadWhileReading: false,
  autoDownloadAheadCount: 3,
  notificationsEnabled: true,
  preferEnglishTitles: true,
  autoUpdateExtensions: true,
  blockedScanlators: [],
  preferredScanlators: [],
};

const DEFAULT_PROFILE: UserProfileData = {
  displayName: 'Reader',
  username: '',
  isAdFree: false,
  cookieSupporter: false,
  cookies: 0,
  lastUsernameChange: null,
  unlockedChapters: [],
  avatarUrl: '',
  bio: '',
  birthday: '',
  hideProfile: false,
  hideStats: false,
  hideReadList: false,
};

function todayDateKey(daysOffset = 0): string {
  const d = new Date(Date.now() - daysOffset * 86400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createInitialLibrary(): Record<string, LibraryItem> {
  return {};
}

function createInitialLogs(): ReadingLog[] {
  return [];
}

function createInitialUpdates(): ReleaseNotification[] {
  return [];
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || parsed === undefined) return fallback;
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
    if (
      typeof fallback === 'object' &&
      fallback !== null &&
      !Array.isArray(fallback) &&
      (typeof parsed !== 'object' || Array.isArray(parsed))
    ) {
      return fallback;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

const DEPRECATED_MUDAI_EXT_IDS = new Set([
  'mudai_prime',
  'mudai_fresh',
  'mudai_completed',
  'mudai_action',
  'mudai_dark',
  'mudai_isekai',
  'mudai_romance',
  'mudai_scifi',
]);

const BUILTIN_SEED_FLAG_KEY = 'mudai_builtin_sources_v2';

function withBuiltInMudaiStore(stores: ExtensionStoreRepo[]): ExtensionStoreRepo[] {
  const withoutBuiltIn = stores.filter((s) => s.id !== BUILTIN_MUDAI_STORE_ID && !s.isBuiltIn);
  return [BUILTIN_MUDAI_STORE, ...withoutBuiltIn];
}

function withBuiltInMudaiCatalog(
  catalog: Record<string, StoreCatalogPackage[]>,
): Record<string, StoreCatalogPackage[]> {
  return {
    ...catalog,
    [BUILTIN_MUDAI_STORE_ID]: MUDAI_OFFICIAL_PACKAGES,
  };
}

function ensureBuiltInMudaiExtensions(list: SourceExtension[]): SourceExtension[] {
  let alreadySeeded = false;
  try {
    alreadySeeded = localStorage.getItem(BUILTIN_SEED_FLAG_KEY) === '1';
  } catch {
    alreadySeeded = false;
  }

  const cleaned = list.filter((ext) => {
    if (ext.id === 'curated' || DEPRECATED_MUDAI_EXT_IDS.has(ext.id)) return false;
    return ext.type === 'local' || !isPlaceholderRepoEntry(ext.name, ext.endpointUrl);
  });

  if (alreadySeeded && cleaned.length > 0) {
    return cleaned;
  }

  const byId = new Map(cleaned.map((e) => [e.id, e]));
  for (const def of DEFAULT_EXTENSIONS) {
    if (!byId.has(def.id)) {
      byId.set(def.id, def);
    }
  }
  try {
    localStorage.setItem(BUILTIN_SEED_FLAG_KEY, '1');
  } catch {
    // Ignore storage error
  }
  return Array.from(byId.values());
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'neutral' | 'success' | 'error';
}

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  userProfileLoaded: boolean;
  needsUsernameClaim: boolean;
  syncStatus: 'local' | 'syncing' | 'synced' | 'error';
  appleSetupNeeded: boolean;
  authProviderNotice: 'apple' | 'email' | 'anonymous' | null;
  unauthorizedDomain: string | null;
  androidGoogleSetup: {packageName: string; sha1: string} | null;
  dismissAppleSetupNotice: () => void;
  dismissAuthProviderNotice: () => void;
  dismissUnauthorizedDomain: () => void;
  dismissAndroidGoogleSetup: () => void;
  signInWithGoogle: () => Promise<{ok: boolean; message: string}>;
  signInWithApple: () => Promise<{ok: boolean; message: string}>;
  signInWithEmail: (email: string, password: string) => Promise<{ok: boolean; message: string}>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<{ok: boolean; message: string}>;
  sendPasswordReset: (email: string) => Promise<{ok: boolean; message: string}>;
  signInAsGuest: () => Promise<{ok: boolean; message: string; localOnly?: boolean}>;
  signOutUser: () => Promise<void>;
  deleteUserAccount: () => Promise<{ok: boolean; message: string}>;

  profile: UserProfileData;
  updateProfile: (patch: Partial<UserProfileData>) => Promise<void>;
  checkUsernameAvailability: (
    rawHandle: string,
  ) => Promise<'available' | 'taken' | 'current' | 'invalid'>;
  claimUsername: (rawHandle: string) => Promise<{ok: boolean; message: string}>;
  completeProfileOnboarding: (
    displayName: string,
    rawHandle: string,
  ) => Promise<{ok: boolean; message: string}>;
  setCookieSupporter: (enabled: boolean) => Promise<void>;
  setAdFreeVip: (enabled: boolean) => Promise<void>;
  redeemCookieCode: (rawCode: string) => Promise<{ok: boolean; message: string}>;
  addCookies: (amount: number, reason?: string) => Promise<void>;
  spendCookies: (
    amount: number,
    reason: string,
    unlockChapterId?: string,
  ) => Promise<{ok: boolean; message: string}>;

  friends: FriendEntry[];
  addFriendByUsername: (
    rawHandle: string,
  ) => Promise<{ok: boolean; message: string; friend?: FriendEntry}>;
  addFriendDirect: (friendUid: string, username: string, displayName?: string) => Promise<void>;
  removeFriend: (friendUid: string) => Promise<void>;

  library: Record<string, LibraryItem>;
  readingLogs: ReadingLog[];
  extensions: SourceExtension[];
  extensionStores: ExtensionStoreRepo[];
  storePackagesByStoreId: Record<string, StoreCatalogPackage[]>;
  extensionUpdates: ExtensionUpdateItem[];
  syncingStores: boolean;
  settings: ReaderSettings;
  updates: ReleaseNotification[];
  offlineChapters: Record<string, OfflineChapterMeta>;
  downloadProgress: Record<string, {current: number; total: number}>;
  notificationPermission: NotificationSupportStatus;
  toasts: ToastItem[];
  notify: (message: string, tone?: ToastItem['tone']) => void;

  addOrUpdateLibrary: (series: Series, patch?: Partial<LibraryItem>) => Promise<void>;
  removeFromLibrary: (seriesId: string) => Promise<void>;
  toggleFavorite: (series: Series) => Promise<void>;
  toggleSeriesAlerts: (series: Series) => Promise<void>;
  setSeriesShelf: (series: Series, shelf: ShelfType) => Promise<void>;
  setSeriesRating: (series: Series, rating: number) => Promise<void>;
  saveReadingProgress: (params: {
    series: Series;
    chapter: Chapter;
    pageIndex: number;
    totalPages: number;
    totalChapters?: number;
    completedChapter?: boolean;
  }) => Promise<void>;
  recordReadingSession: (params: {
    series: Series;
    pagesDelta: number;
    secondsDelta: number;
    chaptersDelta?: number;
  }) => Promise<void>;

  updateSettings: (patch: Partial<ReaderSettings>) => Promise<void>;
  toggleBlockScanlator: (scanlator: string) => Promise<void>;
  togglePreferScanlator: (scanlator: string) => Promise<void>;
  clearScanlatorFilters: () => Promise<void>;
  toggleExtensionEnabled: (sourceId: string) => Promise<void>;
  toggleExtensionPinned: (sourceId: string) => Promise<void>;
  installStorePackage: (pkg: StoreCatalogPackage) => Promise<void>;
  installStorePackagesBatch: (pkgs: StoreCatalogPackage[], storeName?: string) => Promise<number>;
  uninstallExtension: (sourceId: string) => Promise<void>;
  syncAllExtensionStores: (
    silent?: boolean,
  ) => Promise<{storesSynced: number; updatesFound: number}>;
  updateExtension: (sourceId: string) => Promise<void>;
  updateAllExtensions: () => Promise<number>;
  addExtensionStore: (params: {
    name?: string;
    repoUrl: string;
    websiteUrl?: string;
    communityUrl?: string;
  }) => Promise<ExtensionStoreRepo>;
  removeExtensionStore: (storeId: string) => Promise<void>;
  addCustomExtension: (url: string, customName?: string) => Promise<SourceExtension>;
  removeCustomExtension: (sourceId: string) => Promise<void>;
  importLocalImagePack: (params: {
    title: string;
    author: string;
    format: 'manhwa' | 'manga';
    chapterNumber: string;
    chapterTitle: string;
    files: File[];
  }) => Promise<Series>;
  importComicArchive: (file: File) => Promise<{series: Series; pack: LocalPackRecord}>;
  bulkMarkChaptersRead: (
    series: Series,
    chapterIds: string[],
    markAsRead: boolean,
    totalChapters?: number,
  ) => Promise<void>;
  migrateLibrarySeries: (
    oldSeriesId: string,
    newSeries: Series,
    options?: {newChapters?: Chapter[]; keepOld?: boolean},
  ) => Promise<void>;
  importBackupLibrary: (
    mergedLibrary: Record<string, LibraryItem>,
    patchSettings?: Partial<ReaderSettings>,
  ) => Promise<void>;

  downloadChapter: (
    series: Series,
    chapter: Chapter,
    options?: {silent?: boolean},
  ) => Promise<void>;
  removeDownloadedChapter: (chapterId: string) => Promise<void>;
  clearOfflineDownloads: () => Promise<void>;

  enablePushNotifications: () => Promise<void>;
  checkForUpdates: () => Promise<number>;
  markUpdateSeen: (id: string) => void;
  markAllUpdatesSeen: () => void;
  resetLibraryAndStats: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfileLoaded, setUserProfileLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [appleSetupNeeded, setAppleSetupNeeded] = useState(false);
  const [authProviderNotice, setAuthProviderNotice] = useState<
    'apple' | 'email' | 'anonymous' | null
  >(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [androidGoogleSetup, setAndroidGoogleSetup] = useState<{
    packageName: string;
    sha1: string;
  } | null>(null);

  const [profile, setProfile] = useState<UserProfileData>(() => {
    const saved = loadJson<Partial<UserProfileData>>(STORAGE_KEYS.profile, DEFAULT_PROFILE);
    const mergedIsAdFree = Boolean(saved.isAdFree || saved.cookieSupporter);
    return {
      ...DEFAULT_PROFILE,
      ...saved,
      isAdFree: mergedIsAdFree,
      cookieSupporter: mergedIsAdFree,
      cookies: clampInt(Number(saved.cookies ?? 0), 0, 1_000_000),
      lastUsernameChange:
        typeof saved.lastUsernameChange === 'number' ? saved.lastUsernameChange : null,
      unlockedChapters: Array.isArray(saved.unlockedChapters)
        ? saved.unlockedChapters.filter((x): x is string => typeof x === 'string')
        : [],
    };
  });
  const [library, setLibrary] = useState<Record<string, LibraryItem>>(() =>
    loadJson(STORAGE_KEYS.library, createInitialLibrary()),
  );
  const [readingLogs, setReadingLogs] = useState<ReadingLog[]>(() =>
    loadJson(STORAGE_KEYS.logs, createInitialLogs()),
  );
  const [extensions, setExtensions] = useState<SourceExtension[]>(() =>
    ensureBuiltInMudaiExtensions(loadJson(STORAGE_KEYS.extensions, DEFAULT_EXTENSIONS)),
  );
  const [extensionStores, setExtensionStores] = useState<ExtensionStoreRepo[]>(() =>
    withBuiltInMudaiStore(loadJson(STORAGE_KEYS.stores, DEFAULT_EXTENSION_STORES)),
  );
  const [storePackagesByStoreId, setStorePackagesByStoreId] = useState<
    Record<string, StoreCatalogPackage[]>
  >(() => {
    const raw = loadJson<Record<string, StoreCatalogPackage[]>>(STORAGE_KEYS.storeCatalog, {});
    const cleaned: Record<string, StoreCatalogPackage[]> = {};
    for (const [sid, list] of Object.entries(raw)) {
      if (sid === BUILTIN_MUDAI_STORE_ID) continue;
      cleaned[sid] = Array.isArray(list)
        ? list.filter((pkg) => !isPlaceholderRepoEntry(pkg.name, pkg.endpointUrl))
        : [];
    }
    return withBuiltInMudaiCatalog(cleaned);
  });
  const [customSourcePendingUpdates, setCustomSourcePendingUpdates] = useState<
    Record<string, StoreCatalogPackage>
  >({});
  const [syncingStores, setSyncingStores] = useState(false);
  const [settings, setSettings] = useState<ReaderSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS),
  }));
  const [updates, setUpdates] = useState<ReleaseNotification[]>(() =>
    loadJson(STORAGE_KEYS.updates, createInitialUpdates()),
  );
  const [friends, setFriends] = useState<FriendEntry[]>(() =>
    loadJson(STORAGE_KEYS.friends, []),
  );
  const [offlineChapters, setOfflineChapters] = useState<Record<string, OfflineChapterMeta>>({});
  const [downloadProgress, setDownloadProgress] = useState<
    Record<string, {current: number; total: number}>
  >({});
  const downloadInFlightRef = useRef<Set<string>>(new Set());
  const [notificationPermission, setNotificationPermission] = useState<NotificationSupportStatus>(
    () => getNotificationStatus(),
  );

  // Refresh permission whenever returning from Android App Settings or window focus
  useEffect(() => {
    const syncPermission = () => setNotificationPermission(getNotificationStatus());
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const libraryRef = useRef(library);
  libraryRef.current = library;
  const friendsRef = useRef(friends);
  friendsRef.current = friends;
  const logsRef = useRef(readingLogs);
  logsRef.current = readingLogs;
  const extensionsRef = useRef(extensions);
  extensionsRef.current = extensions;
  const storesRef = useRef(extensionStores);
  storesRef.current = extensionStores;
  const storePackagesRef = useRef(storePackagesByStoreId);
  storePackagesRef.current = storePackagesByStoreId;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const userRootReadyRef = useRef<string | null>(null);
  const didBootStoreSyncRef = useRef(false);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'neutral') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), {id, message, tone}]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Local persistence
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
    } catch {
      // Ignore
    }
  }, [profile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.library, JSON.stringify(library));
    } catch {
      // Ignore
    }
  }, [library]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.logs, JSON.stringify(readingLogs));
    } catch {
      // Ignore
    }
  }, [readingLogs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.extensions, JSON.stringify(extensions));
    } catch {
      // Ignore
    }
  }, [extensions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.stores, JSON.stringify(extensionStores));
    } catch {
      // Ignore
    }
  }, [extensionStores]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.storeCatalog, JSON.stringify(storePackagesByStoreId));
    } catch {
      // Ignore
    }
  }, [storePackagesByStoreId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.updates, JSON.stringify(updates));
    } catch {
      // Ignore
    }
  }, [updates]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.friends, JSON.stringify(friends));
    } catch {
      // Ignore
    }
  }, [friends]);

  useEffect(() => {
    void listOfflineChapters().then((items) => {
      const map: Record<string, OfflineChapterMeta> = {};
      for (const item of items) map[item.chapterId] = item;
      setOfflineChapters(map);
    });
  }, []);

  // Firestore root + subcollection sync helpers
  const ensureUserRoot = useCallback(async (uid: string, authUser?: User | null) => {
    if (userRootReadyRef.current === uid) return;
    const userPath = `users/${uid}`;
    const userDocRef = doc(db, 'users', uid);
    try {
      const snap = await getDoc(userDocRef);
      const s = settingsRef.current;
      const p = profileRef.current;
      if (!snap.exists()) {
        const defaultName = authUser?.isAnonymous
          ? 'Guest Reader'
          : authUser?.displayName || p.displayName || 'Reader';
        await setDoc(userDocRef, {
          uid,
          displayName: clampStr(defaultName, 80, 'Reader'),
          username: '',
          isAdFree: false,
          cookieSupporter: false,
          cookies: 0,
          lastUsernameChange: null,
          unlockedChapters: [],
          avatarUrl: clampStr(authUser?.photoURL || p.avatarUrl || '', 600, ''),
          bio: clampStr(p.bio || '', 280, ''),
          birthday: clampStr(p.birthday || '', 10, ''),
          hideProfile: Boolean(p.hideProfile),
          hideStats: Boolean(p.hideStats),
          hideReadList: Boolean(p.hideReadList),
          defaultReadingMode: s.defaultReadingMode,
          defaultZoomFit: s.defaultZoomFit,
          dataSaver: Boolean(s.dataSaver),
          notificationsEnabled: Boolean(s.notificationsEnabled),
          preferEnglishTitles: Boolean(s.preferEnglishTitles),
          blockedScanlators: (s.blockedScanlators || []).map((x) => clampStr(x, 64)).filter(Boolean).slice(0, 50),
          preferredScanlators: (s.preferredScanlators || []).map((x) => clampStr(x, 64)).filter(Boolean).slice(0, 30),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      userRootReadyRef.current = uid;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }, []);

  const syncLibraryEntryToCloud = useCallback(
    async (uid: string, item: LibraryItem) => {
      await ensureUserRoot(uid);
      const entryId = sanitizeFirestoreId(item.seriesId);
      const docPath = `users/${uid}/library/${entryId}`;
      const ref = doc(db, 'users', uid, 'library', entryId);

      const cleanGenres = item.genres
        .map((g) => clampStr(g, 40))
        .filter(Boolean)
        .slice(0, 12);
      const cleanReadIds = item.readChapterIds
        .map((id) => clampStr(id, 128))
        .filter(Boolean)
        .slice(0, 200);

      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            title: clampStr(item.title, 200, 'Untitled'),
            englishTitle: clampStr(item.englishTitle || item.title, 200, ''),
            originalTitle: clampStr(item.originalTitle || '', 200, ''),
            author: clampStr(item.author, 140, 'Unknown'),
            coverUrl: clampStr(item.coverUrl, 600, ''),
            genres: cleanGenres,
            shelf: item.shelf,
            rating: clampInt(item.rating ?? 0, 0, 10),
            isFavorite: Boolean(item.isFavorite),
            notificationsEnabled: Boolean(item.notificationsEnabled),
            lastChapterId: clampStr(item.lastChapterId, 128, ''),
            lastChapterNumber: clampStr(item.lastChapterNumber, 32, ''),
            lastPage: clampInt(item.lastPage, 0, 5000),
            totalPages: clampInt(item.totalPages, 0, 5000),
            totalChapters: clampInt(item.totalChapters, 0, 10000),
            readChapterIds: cleanReadIds,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            uid,
            seriesId: sanitizeFirestoreId(item.seriesId),
            sourceId: sanitizeFirestoreId(item.sourceId).slice(0, 64),
            title: clampStr(item.title, 200, 'Untitled'),
            englishTitle: clampStr(item.englishTitle || item.title, 200, ''),
            originalTitle: clampStr(item.originalTitle || '', 200, ''),
            author: clampStr(item.author, 140, 'Unknown'),
            coverUrl: clampStr(item.coverUrl, 600, ''),
            format: item.format === 'manga' ? 'manga' : 'manhwa',
            genres: cleanGenres,
            shelf: item.shelf,
            rating: clampInt(item.rating ?? 0, 0, 10),
            isFavorite: Boolean(item.isFavorite),
            notificationsEnabled: Boolean(item.notificationsEnabled),
            lastChapterId: clampStr(item.lastChapterId, 128, ''),
            lastChapterNumber: clampStr(item.lastChapterNumber, 32, ''),
            lastPage: clampInt(item.lastPage, 0, 5000),
            totalPages: clampInt(item.totalPages, 0, 5000),
            totalChapters: clampInt(item.totalChapters, 0, 10000),
            readChapterIds: cleanReadIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    },
    [ensureUserRoot],
  );

  const syncReadingLogToCloud = useCallback(
    async (uid: string, log: ReadingLog) => {
      await ensureUserRoot(uid);
      const logId = sanitizeFirestoreId(log.id);
      const docPath = `users/${uid}/readingLogs/${logId}`;
      const ref = doc(db, 'users', uid, 'readingLogs', logId);
      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            seriesTitle: clampStr(log.seriesTitle, 200, 'Untitled'),
            primaryGenre: clampStr(log.primaryGenre, 64, 'General'),
            chaptersRead: clampInt(log.chaptersRead, 0, 500),
            pagesRead: clampInt(log.pagesRead, 0, 10000),
            secondsSpent: clampInt(log.secondsSpent, 0, 86400),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            uid,
            dateKey: /^\d{4}-\d{2}-\d{2}$/.test(log.dateKey) ? log.dateKey : todayDateKey(),
            seriesId: sanitizeFirestoreId(log.seriesId),
            seriesTitle: clampStr(log.seriesTitle, 200, 'Untitled'),
            format: log.format === 'manga' ? 'manga' : 'manhwa',
            primaryGenre: clampStr(log.primaryGenre, 64, 'General'),
            chaptersRead: clampInt(log.chaptersRead, 0, 500),
            pagesRead: clampInt(log.pagesRead, 0, 10000),
            secondsSpent: clampInt(log.secondsSpent, 0, 86400),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    },
    [ensureUserRoot],
  );

  const syncExtensionToCloud = useCallback(
    async (uid: string, ext: SourceExtension) => {
      await ensureUserRoot(uid);
      const extId = sanitizeFirestoreId(ext.id);
      const docPath = `users/${uid}/extensions/${extId}`;
      const ref = doc(db, 'users', uid, 'extensions', extId);
      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            name: clampStr(ext.name, 100, 'Extension'),
            endpointUrl: clampStr(ext.endpointUrl, 500, ''),
            language: clampStr(ext.language, 16, 'en'),
            storeId: clampStr(ext.storeId || '', 128, ''),
            version: clampStr(ext.version || '', 32, ''),
            enabled: Boolean(ext.enabled),
            pinned: Boolean(ext.pinned),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            uid,
            sourceId: extId,
            name: clampStr(ext.name, 100, 'Extension'),
            type: ext.type,
            endpointUrl: clampStr(ext.endpointUrl, 500, ''),
            language: clampStr(ext.language, 16, 'en'),
            storeId: clampStr(ext.storeId || '', 128, ''),
            version: clampStr(ext.version || '', 32, ''),
            enabled: Boolean(ext.enabled),
            pinned: Boolean(ext.pinned),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    },
    [ensureUserRoot],
  );

  const syncStoreToCloud = useCallback(
    async (uid: string, store: ExtensionStoreRepo) => {
      await ensureUserRoot(uid);
      const storeId = sanitizeFirestoreId(store.id);
      const docPath = `users/${uid}/extensionStores/${storeId}`;
      const ref = doc(db, 'users', uid, 'extensionStores', storeId);
      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            name: clampStr(store.name, 100, 'Extension Store'),
            repoUrl: clampStr(store.repoUrl, 500, 'https://example.com/index.pb'),
            websiteUrl: clampStr(store.websiteUrl, 500, ''),
            communityUrl: clampStr(store.communityUrl, 500, ''),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            uid,
            storeId,
            name: clampStr(store.name, 100, 'Extension Store'),
            repoUrl: clampStr(store.repoUrl, 500, 'https://example.com/index.pb'),
            websiteUrl: clampStr(store.websiteUrl, 500, ''),
            communityUrl: clampStr(store.communityUrl, 500, ''),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, docPath);
      }
    },
    [ensureUserRoot],
  );

  // Firebase Auth & Real-Time Listeners
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setUserProfileLoaded(false);
        setProfile((prev) => ({
          ...prev,
          displayName:
            prev.displayName === 'Reader' && firebaseUser.displayName
              ? firebaseUser.displayName
              : firebaseUser.isAnonymous && prev.displayName === 'Reader'
                ? 'Guest Reader'
                : prev.displayName,
          avatarUrl: prev.avatarUrl || firebaseUser.photoURL || '',
        }));
      } else {
        userRootReadyRef.current = null;
        setUserProfileLoaded(false);
        setSyncStatus('local');
      }
    });
    void resolveGoogleRedirectSignIn()
      .then((res) => {
        if (res?.user) {
          setUnauthorizedDomain(null);
          setAndroidGoogleSetup(null);
          notify('Cloud sync connected with Google.', 'success');
        }
      })
      .catch((err) => {
        const raw =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as {code?: unknown}).code || '')
            : '';
        if (raw.toLowerCase().includes('unauthorized-domain')) {
          const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
          setUnauthorizedDomain(host);
          notify(
            `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`,
            'error',
          );
        }
      });

    return () => unsubAuth();
  }, [notify]);

  useEffect(() => {
    if (!authReady || !user) return;
    let active = true;
    const unsubs: Array<() => void> = [];

    const startSync = async () => {
      setSyncStatus('syncing');
      try {
        await ensureUserRoot(user.uid, user);
        if (!active) return;

        // 1. User Profile + Settings listener
        const userDocPath = `users/${user.uid}`;
        unsubs.push(
          onSnapshot(
            doc(db, 'users', user.uid),
            (snap) => {
              if (snap.exists()) {
                const d = snap.data();
                setSettings({
                  defaultReadingMode: d.defaultReadingMode ?? 'long_strip',
                  defaultZoomFit: d.defaultZoomFit ?? 'fit_width',
                  dataSaver: Boolean(d.dataSaver),
                  notificationsEnabled: Boolean(d.notificationsEnabled),
                  preferEnglishTitles:
                    typeof d.preferEnglishTitles === 'boolean' ? d.preferEnglishTitles : true,
                  blockedScanlators: Array.isArray(d.blockedScanlators)
                    ? d.blockedScanlators.filter((x): x is string => typeof x === 'string')
                    : [],
                  preferredScanlators: Array.isArray(d.preferredScanlators)
                    ? d.preferredScanlators.filter((x): x is string => typeof x === 'string')
                    : [],
                });
                const resolvedAdFree = Boolean(
                  typeof d.isAdFree === 'boolean' ? d.isAdFree : d.cookieSupporter,
                );
                const resolvedLastChange =
                  d.lastUsernameChange && typeof d.lastUsernameChange.toMillis === 'function'
                    ? d.lastUsernameChange.toMillis()
                    : null;
                setProfile((prev) => ({
                  displayName:
                    typeof d.displayName === 'string' && d.displayName
                      ? d.displayName
                      : prev.displayName,
                  username: typeof d.username === 'string' ? d.username : '',
                  isAdFree: resolvedAdFree,
                  cookieSupporter: resolvedAdFree,
                  cookies:
                    typeof d.cookies === 'number'
                      ? clampInt(d.cookies, 0, 1_000_000)
                      : prev.cookies,
                  lastUsernameChange: resolvedLastChange,
                  unlockedChapters: Array.isArray(d.unlockedChapters)
                    ? d.unlockedChapters.filter((x): x is string => typeof x === 'string')
                    : prev.unlockedChapters,
                  avatarUrl: typeof d.avatarUrl === 'string' ? d.avatarUrl : prev.avatarUrl,
                  bio: typeof d.bio === 'string' ? d.bio : prev.bio,
                  birthday: typeof d.birthday === 'string' ? d.birthday : prev.birthday,
                  hideProfile: typeof d.hideProfile === 'boolean' ? d.hideProfile : prev.hideProfile,
                  hideStats: typeof d.hideStats === 'boolean' ? d.hideStats : prev.hideStats,
                  hideReadList:
                    typeof d.hideReadList === 'boolean' ? d.hideReadList : prev.hideReadList,
                }));
                setUserProfileLoaded(true);
              }
            },
            (err) => {
              setSyncStatus('error');
              handleFirestoreError(err, OperationType.GET, userDocPath);
            },
          ),
        );

        // 2. Library listener (auto-purging removed legacy curated docs)
        const libPath = `users/${user.uid}/library`;
        let didInitialLibMerge = false;
        unsubs.push(
          onSnapshot(
            query(collection(db, 'users', user.uid, 'library'), where('uid', '==', user.uid)),
            (snap) => {
              if (snap.empty && !didInitialLibMerge) {
                didInitialLibMerge = true;
                void Promise.all(
                  Object.values(libraryRef.current).map((item) =>
                    syncLibraryEntryToCloud(user.uid, item),
                  ),
                );
              } else {
                didInitialLibMerge = true;
                const next: Record<string, LibraryItem> = {};
                snap.forEach((docSnap) => {
                  const d = docSnap.data();
                  const key = String(d.seriesId || docSnap.id);
                  const srcId = String(d.sourceId || '');
                  if (srcId === 'curated' || key.startsWith('curated_')) {
                    void deleteDoc(docSnap.ref).catch(() => {});
                    return;
                  }
                  const cloudItem: LibraryItem = {
                    seriesId: key,
                    sourceId: srcId || 'local',
                    title: String(d.title || 'Untitled'),
                    englishTitle:
                      typeof d.englishTitle === 'string' && d.englishTitle
                        ? d.englishTitle
                        : undefined,
                    originalTitle:
                      typeof d.originalTitle === 'string' && d.originalTitle
                        ? d.originalTitle
                        : undefined,
                    author: String(d.author || 'Unknown'),
                    coverUrl: String(d.coverUrl || ''),
                    format: d.format === 'manga' ? 'manga' : 'manhwa',
                    genres: Array.isArray(d.genres) ? d.genres : [],
                    shelf: d.shelf || 'reading',
                    rating: Number(d.rating || 0),
                    isFavorite: Boolean(d.isFavorite),
                    notificationsEnabled: Boolean(d.notificationsEnabled),
                    lastChapterId: String(d.lastChapterId || ''),
                    lastChapterNumber: String(d.lastChapterNumber || ''),
                    lastPage: Number(d.lastPage || 0),
                    totalPages: Number(d.totalPages || 0),
                    totalChapters: Number(d.totalChapters || 0),
                    readChapterIds: Array.isArray(d.readChapterIds) ? d.readChapterIds : [],
                    updatedAt: d.updatedAt?.toMillis?.() ?? Date.now(),
                  };
                  // Preserve fresher local reading progress without writing on every page turn
                  const localItem = libraryRef.current[key];
                  if (localItem && localItem.updatedAt > cloudItem.updatedAt) {
                    const mergedRead = Array.from(
                      new Set([...cloudItem.readChapterIds, ...localItem.readChapterIds]),
                    ).slice(-200);
                    next[key] = {
                      ...cloudItem,
                      lastChapterId: localItem.lastChapterId || cloudItem.lastChapterId,
                      lastChapterNumber: localItem.lastChapterNumber || cloudItem.lastChapterNumber,
                      lastPage: localItem.lastPage,
                      totalPages: localItem.totalPages || cloudItem.totalPages,
                      readChapterIds: mergedRead,
                      updatedAt: localItem.updatedAt,
                    };
                  } else {
                    next[key] = cloudItem;
                  }
                });
                // Also keep local-only reading items that haven't been explicitly bookmarked to cloud
                for (const [localKey, localItem] of Object.entries(libraryRef.current)) {
                  if (!next[localKey] && localItem.lastChapterId) {
                    next[localKey] = localItem;
                  }
                }
                setLibrary(next);
              }
              setSyncStatus('synced');
            },
            (err) => {
              setSyncStatus('error');
              handleFirestoreError(err, OperationType.LIST, libPath);
            },
          ),
        );

        // 3. Reading logs listener (merges cloud logs with local reading logs without writing continuously)
        const logsPath = `users/${user.uid}/readingLogs`;
        unsubs.push(
          onSnapshot(
            query(collection(db, 'users', user.uid, 'readingLogs'), where('uid', '==', user.uid)),
            (snap) => {
              if (!snap.empty) {
                const merged = new Map<string, ReadingLog>();
                for (const localLog of logsRef.current) {
                  merged.set(localLog.id, localLog);
                }
                snap.forEach((docSnap) => {
                  const d = docSnap.data();
                  const sId = String(d.seriesId || '');
                  if (sId.startsWith('curated_')) {
                    void deleteDoc(docSnap.ref).catch(() => {});
                    return;
                  }
                  const existingLocal = merged.get(docSnap.id);
                  merged.set(docSnap.id, {
                    id: docSnap.id,
                    dateKey: String(d.dateKey || todayDateKey()),
                    seriesId: sId,
                    seriesTitle: String(d.seriesTitle || 'Untitled'),
                    format: d.format === 'manga' ? 'manga' : 'manhwa',
                    primaryGenre: String(d.primaryGenre || 'General'),
                    chaptersRead: Math.max(
                      Number(d.chaptersRead || 0),
                      existingLocal?.chaptersRead ?? 0,
                    ),
                    pagesRead: Math.max(Number(d.pagesRead || 0), existingLocal?.pagesRead ?? 0),
                    secondsSpent: Math.max(
                      Number(d.secondsSpent || 0),
                      existingLocal?.secondsSpent ?? 0,
                    ),
                    updatedAt: Math.max(
                      d.updatedAt?.toMillis?.() ?? Date.now(),
                      existingLocal?.updatedAt ?? 0,
                    ),
                  });
                });
                setReadingLogs(Array.from(merged.values()));
              }
            },
            (err) => {
              setSyncStatus('error');
              handleFirestoreError(err, OperationType.LIST, logsPath);
            },
          ),
        );

        // 4. Extensions listener (ignoring removed curated extension)
        const extPath = `users/${user.uid}/extensions`;
        let didInitialExtMerge = false;
        unsubs.push(
          onSnapshot(
            query(collection(db, 'users', user.uid, 'extensions'), where('uid', '==', user.uid)),
            (snap) => {
              if (snap.empty && !didInitialExtMerge) {
                didInitialExtMerge = true;
                void Promise.all(extensionsRef.current.map((e) => syncExtensionToCloud(user.uid, e)));
              } else {
                didInitialExtMerge = true;
                const cloudMap = new Map<string, SourceExtension>();
                snap.forEach((docSnap) => {
                  const d = docSnap.data();
                  const id = String(d.sourceId || docSnap.id);
                  const rawType = String(d.type || '');
                  const name = String(d.name || 'Custom Source');
                  const endpointUrl = String(d.endpointUrl || '');
                  if (
                    id === 'curated' ||
                    DEPRECATED_MUDAI_EXT_IDS.has(id) ||
                    rawType === 'builtin' ||
                    (rawType !== 'local' && isPlaceholderRepoEntry(name, endpointUrl))
                  ) {
                    void deleteDoc(docSnap.ref).catch(() => {});
                    return;
                  }
                  const normalizedType: SourceExtension['type'] =
                    rawType === 'asura' ||
                    rawType === 'comix' ||
                    rawType === 'mangadex' ||
                    rawType === 'local' ||
                    rawType === 'store_pkg'
                      ? rawType
                      : 'custom_json';
                  cloudMap.set(id, {
                    id,
                    name,
                    type: normalizedType,
                    endpointUrl,
                    language: String(d.language || 'en'),
                    storeId: typeof d.storeId === 'string' && d.storeId ? d.storeId : undefined,
                    version: typeof d.version === 'string' && d.version ? d.version : undefined,
                    description: 'Synced user catalog extension.',
                    enabled: Boolean(d.enabled),
                    pinned: Boolean(d.pinned),
                    addedAt: d.createdAt?.toMillis?.() ?? Date.now(),
                  });
                });
                setExtensions(ensureBuiltInMudaiExtensions(Array.from(cloudMap.values())));
              }
            },
            (err) => {
              setSyncStatus('error');
              handleFirestoreError(err, OperationType.LIST, extPath);
            },
          ),
        );

        // 5. Extension Stores listener
        const storePath = `users/${user.uid}/extensionStores`;
        let didInitialStoresMerge = false;
        unsubs.push(
          onSnapshot(
            query(collection(db, 'users', user.uid, 'extensionStores'), where('uid', '==', user.uid)),
            (snap) => {
              if (snap.empty && !didInitialStoresMerge) {
                didInitialStoresMerge = true;
                void Promise.all(
                  storesRef.current
                    .filter((s) => !s.isBuiltIn && s.id !== BUILTIN_MUDAI_STORE_ID)
                    .map((s) => syncStoreToCloud(user.uid, s)),
                );
                setExtensionStores((prev) => withBuiltInMudaiStore(prev));
              } else {
                didInitialStoresMerge = true;
                const list: ExtensionStoreRepo[] = [];
                snap.forEach((docSnap) => {
                  const d = docSnap.data();
                  const id = String(d.storeId || docSnap.id);
                  if (id === BUILTIN_MUDAI_STORE_ID) return;
                  list.push({
                    id,
                    name: String(d.name || 'Source Repository'),
                    repoUrl: String(d.repoUrl || ''),
                    websiteUrl: String(d.websiteUrl || ''),
                    communityUrl: String(d.communityUrl || ''),
                    description: 'Verified external source repository.',
                    addedAt: d.createdAt?.toMillis?.() ?? Date.now(),
                  });
                });
                setExtensionStores(withBuiltInMudaiStore(list));
              }
            },
            (err) => {
              setSyncStatus('error');
              handleFirestoreError(err, OperationType.LIST, storePath);
            },
          ),
        );

        // 6. Friends listener (owner-only, limit <= 50)
        unsubs.push(
          subscribeFriends(
            user.uid,
            (friendList) => {
              setFriends(friendList);
            },
            () => {
              // Keep local cache if friends query fails transiently
            },
          ),
        );
      } catch {
        if (active) setSyncStatus('error');
      }
    };

    void startSync();

    return () => {
      active = false;
      for (const unsub of unsubs) unsub();
    };
  }, [
    authReady,
    user,
    ensureUserRoot,
    syncLibraryEntryToCloud,
    syncReadingLogToCloud,
    syncExtensionToCloud,
    syncStoreToCloud,
  ]);

  const signInWithGoogle = useCallback(async (): Promise<{ok: boolean; message: string}> => {
    try {
      const result = await signInWithGooglePopup();
      if (!result) {
        // Installed PWA standalone initiated a full-window redirect to Google Sign-In
        return {ok: true, message: 'Redirecting to Google Sign-In...'};
      }
      setAppleSetupNeeded(false);
      setAuthProviderNotice(null);
      setUnauthorizedDomain(null);
      setAndroidGoogleSetup(null);
      notify('Cloud sync connected with Google.', 'success');
      return {ok: true, message: 'Signed in with Google.'};
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as {code?: unknown}).code || '')
          : '';
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as {message?: unknown}).message || '')
            : '';
      const combined = `${code} ${msg}`.toLowerCase();

      if (combined.includes('android-rebuild-required')) {
        const message =
          msg ||
          'Rebuild the Android app in Android Studio (Sync Gradle + Run) to activate native Google Sign-In.';
        notify(message, 'error');
        return {ok: false, message};
      }
      if (
        combined.includes('android-sha1-required') ||
        combined.includes('credential_error') ||
        combined.includes('native_error')
      ) {
        const livePkg = getAndroidNativePackageInfo();
        const pkg =
          typeof err === 'object' && err !== null && 'packageName' in err
            ? String((err as {packageName?: unknown}).packageName || livePkg?.packageName || 'com.devjorak.mudai')
            : livePkg?.packageName || 'com.devjorak.mudai';
        const sha1 =
          typeof err === 'object' && err !== null && 'sha1' in err
            ? String((err as {sha1?: unknown}).sha1 || livePkg?.sha1 || '')
            : livePkg?.sha1 || '';
        setAndroidGoogleSetup({packageName: pkg, sha1});
        const message = combined.includes('android-sha1-required')
          ? 'Add this Android app package and SHA-1 fingerprint in Firebase Console → Project Settings → Your apps to finish enabling native Google Sign-In.'
          : msg ||
            'Native Google Sign-In needs this Android package & SHA-1 registered in Firebase Console.';
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('provider_unavailable')) {
        const message =
          msg || 'Update Google Play Services on this device or use Email & Password below.';
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setUnauthorizedDomain(host);
        const message =
          host === 'appassets.androidplatform.net'
            ? 'Rebuild the Android project in Android Studio for native Google Sign-In, or use Email & Password below.'
            : `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains to enable Google Sign-In on this site.`;
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('popup-closed') || combined.includes('cancelled-popup-request')) {
        notify('Sign-in cancelled.', 'neutral');
        return {ok: false, message: 'Sign-in was closed before completing.'};
      }
      if (combined.includes('popup-blocked')) {
        const message =
          'Sign-in popup could not open. You can sign in directly with Email & Password below.';
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('network-request-failed')) {
        const message = 'Network error while reaching Google Sign-In. Check your connection and retry.';
        notify(message, 'error');
        return {ok: false, message};
      }
      const message = msg || 'Unable to sign in with Google right now. Try Email & Password below.';
      notify(message, 'error');
      return {ok: false, message};
    }
  }, [notify]);

  const signInWithApple = useCallback(async (): Promise<{ok: boolean; message: string}> => {
    try {
      await signInWithApplePopup();
      setAppleSetupNeeded(false);
      setAuthProviderNotice(null);
      setUnauthorizedDomain(null);
      notify('Cloud sync connected with Apple / iCloud.', 'success');
      return {ok: true, message: 'Signed in with Apple.'};
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as {code?: unknown}).code || '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      const combined = `${code} ${msg}`.toLowerCase();

      if (combined.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setUnauthorizedDomain(host);
        const message =
          host === 'appassets.androidplatform.net'
            ? 'Email & Password sign-in works immediately below! To enable Apple Sign-In in the Android APK, add "appassets.androidplatform.net" to Firebase Authorized domains.'
            : `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains to enable Apple Sign-In on this site.`;
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('operation-not-allowed') || combined.includes('configuration-not-found')) {
        setAppleSetupNeeded(true);
        setAuthProviderNotice('apple');
        const message = 'Enable Apple Sign-In in Firebase Console → Authentication → Sign-in method.';
        notify(message, 'error');
        return {ok: false, message};
      }
      if (combined.includes('popup-closed') || combined.includes('cancelled-popup-request')) {
        notify('Apple sign-in cancelled.', 'neutral');
        return {ok: false, message: 'Apple sign-in was cancelled.'};
      }
      if (combined.includes('popup-blocked')) {
        const message =
          'Sign-in popup could not open. You can sign in directly with Email & Password below.';
        notify(message, 'error');
        return {ok: false, message};
      }
      const message = 'Apple / iCloud sign-in could not be completed right now.';
      notify(message, 'error');
      return {ok: false, message};
    }
  }, [notify]);

  const getAuthErrorCombined = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as {code?: unknown}).code || '')
        : '';
    const msg = err instanceof Error ? err.message : String(err || '');
    return `${code} ${msg}`.toLowerCase();
  };

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<{ok: boolean; message: string}> => {
      const cleanedEmail = email.trim();
      if (!cleanedEmail || !cleanedEmail.includes('@')) {
        return {ok: false, message: 'Please enter a valid email address.'};
      }
      if (!password) {
        return {ok: false, message: 'Please enter your password.'};
      }
      try {
        await signInWithEmailPassword(cleanedEmail, password);
        setAuthProviderNotice(null);
        setUnauthorizedDomain(null);
        notify('Signed in with email.', 'success');
        return {ok: true, message: 'Signed in.'};
      } catch (err) {
        const combined = getAuthErrorCombined(err);
        if (combined.includes('unauthorized-domain')) {
          const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
          setUnauthorizedDomain(host);
          return {
            ok: false,
            message: `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`,
          };
        }
        if (
          combined.includes('operation-not-allowed') ||
          combined.includes('admin-restricted-operation') ||
          combined.includes('configuration-not-found')
        ) {
          setAuthProviderNotice('email');
          return {
            ok: false,
            message:
              'Email/Password sign-in is disabled in Firebase. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.',
          };
        }
        if (
          combined.includes('invalid-credential') ||
          combined.includes('invalid-login-credentials') ||
          combined.includes('wrong-password') ||
          combined.includes('user-not-found')
        ) {
          return {
            ok: false,
            message: 'Invalid email or password. Double-check your details or create an account first.',
          };
        }
        if (combined.includes('invalid-email')) {
          return {ok: false, message: 'Please enter a valid email address.'};
        }
        if (combined.includes('user-disabled')) {
          return {ok: false, message: 'This account has been disabled.'};
        }
        if (combined.includes('too-many-requests')) {
          return {ok: false, message: 'Too many attempts. Wait a moment or use Forgot Password.'};
        }
        if (combined.includes('network-request-failed')) {
          return {ok: false, message: 'Network error. Check your connection and try again.'};
        }
        return {ok: false, message: 'Could not sign in right now. Please try again.'};
      }
    },
    [notify],
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string,
    ): Promise<{ok: boolean; message: string}> => {
      const cleanedEmail = email.trim();
      if (!cleanedEmail || !cleanedEmail.includes('@')) {
        return {ok: false, message: 'Please enter a valid email address.'};
      }
      if (password.length < 6) {
        return {ok: false, message: 'Password must be at least 6 characters.'};
      }
      try {
        await signUpWithEmailPassword(cleanedEmail, password, displayName);
        setAuthProviderNotice(null);
        setUnauthorizedDomain(null);
        notify('Account created! Claim your @username next.', 'success');
        return {ok: true, message: 'Account created.'};
      } catch (err) {
        const combined = getAuthErrorCombined(err);
        if (combined.includes('unauthorized-domain')) {
          const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
          setUnauthorizedDomain(host);
          return {
            ok: false,
            message: `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains.`,
          };
        }
        if (
          combined.includes('operation-not-allowed') ||
          combined.includes('admin-restricted-operation') ||
          combined.includes('configuration-not-found')
        ) {
          setAuthProviderNotice('email');
          return {
            ok: false,
            message:
              'Email/Password sign-up is disabled in Firebase. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.',
          };
        }
        if (combined.includes('email-already-in-use')) {
          return {
            ok: false,
            message: 'An account with this email already exists. Switch to Sign In instead.',
          };
        }
        if (combined.includes('weak-password')) {
          return {ok: false, message: 'Please choose a stronger password (6+ characters).'};
        }
        if (combined.includes('invalid-email')) {
          return {ok: false, message: 'Please enter a valid email address.'};
        }
        if (combined.includes('too-many-requests')) {
          return {ok: false, message: 'Too many requests. Wait a moment and try again.'};
        }
        if (combined.includes('network-request-failed')) {
          return {ok: false, message: 'Network error. Check your connection and try again.'};
        }
        return {ok: false, message: 'Could not create account right now.'};
      }
    },
    [notify],
  );

  const sendPasswordReset = useCallback(
    async (email: string): Promise<{ok: boolean; message: string}> => {
      const cleanedEmail = email.trim();
      if (!cleanedEmail || !cleanedEmail.includes('@')) {
        return {ok: false, message: 'Enter your email address above first.'};
      }
      try {
        await sendFirebasePasswordReset(cleanedEmail);
        notify('Password reset email sent. Check your inbox or spam folder.', 'success');
        return {
          ok: true,
          message: `Password reset link sent to ${cleanedEmail}. Check your inbox or spam folder.`,
        };
      } catch (err) {
        const combined = getAuthErrorCombined(err);
        if (
          combined.includes('operation-not-allowed') ||
          combined.includes('admin-restricted-operation')
        ) {
          setAuthProviderNotice('email');
          return {
            ok: false,
            message:
              'Enable Email/Password in Firebase Console → Authentication → Sign-in method first.',
          };
        }
        if (combined.includes('invalid-email')) {
          return {ok: false, message: 'Please enter a valid email address.'};
        }
        if (combined.includes('user-not-found')) {
          return {ok: false, message: 'No email account found with that address.'};
        }
        if (combined.includes('too-many-requests')) {
          return {ok: false, message: 'Too many reset requests. Wait a moment and try again.'};
        }
        if (combined.includes('network-request-failed')) {
          return {ok: false, message: 'Network error. Check your connection and try again.'};
        }
        return {ok: false, message: 'Could not send reset email right now.'};
      }
    },
    [notify],
  );

  const signInAsGuest = useCallback(
    async (): Promise<{ok: boolean; message: string; localOnly?: boolean}> => {
      try {
        await signInAsAnonymousGuest();
        setAuthProviderNotice(null);
        setUnauthorizedDomain(null);
        notify('Signed in as Guest. Your library and reading progress are ready.', 'success');
        return {ok: true, message: 'Signed in as guest.'};
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('operation-not-allowed') || msg.includes('admin-restricted-operation')) {
          notify('Continuing in Local Guest mode. Library and sources stay saved on this device.', 'neutral');
          return {ok: true, message: 'Continuing in local guest mode.', localOnly: true};
        }
        notify('Continuing in Local Guest mode on this device.', 'neutral');
        return {ok: true, message: 'Continuing in local guest mode.', localOnly: true};
      }
    },
    [notify],
  );

  const signOutUser = useCallback(async () => {
    await signOutFirebase();
    setProfile((prev) => ({...prev, username: '', lastUsernameChange: null}));
    notify('Signed out. Local data remains saved on this device.', 'neutral');
  }, [notify]);

  const deleteUserAccount = useCallback(async (): Promise<{ok: boolean; message: string}> => {
    const activeUser = auth.currentUser;
    if (!activeUser) {
      return {ok: false, message: 'No signed-in account to delete.'};
    }

    const uid = activeUser.uid;
    const claimedUsername = profileRef.current.username.trim().toLowerCase();

    try {
      // 1. Delete user's Firestore documents cleanly (best effort on subcollections)
      try {
        if (claimedUsername) {
          await deleteDoc(doc(db, 'usernames', claimedUsername));
        }
      } catch {
        // Ignore if username doc was already removed or restricted
      }
      try {
        await deleteDoc(doc(db, 'users', uid));
      } catch {
        // Continue to Auth account deletion even if root doc was never created
      }

      // 2. Delete Firebase Authentication account
      await deleteUser(activeUser);

      // 3. Clear local state, offline chapters, and local storage
      await clearAllOfflineData().catch(() => {});
      setOfflineChapters({});
      setLibrary({});
      setReadingLogs([]);
      setFriends([]);
      setUpdates([]);
      setProfile(DEFAULT_PROFILE);
      try {
        localStorage.removeItem(STORAGE_KEYS.library);
        localStorage.removeItem(STORAGE_KEYS.logs);
        localStorage.removeItem(STORAGE_KEYS.profile);
        localStorage.removeItem(STORAGE_KEYS.updates);
        localStorage.removeItem(STORAGE_KEYS.friends);
      } catch {
        // Ignore storage errors
      }

      notify('Your Mudai account and cloud data have been permanently deleted.', 'success');
      return {ok: true, message: 'Account deleted successfully.'};
    } catch (err) {
      const code = (err as {code?: string})?.code || '';
      if (code === 'auth/requires-recent-login') {
        const msg =
          'For security, please sign out and sign back in, then tap Delete Account again.';
        notify(msg, 'error');
        return {ok: false, message: msg};
      }
      const msg = err instanceof Error ? err.message : 'Unable to delete account right now.';
      notify(msg, 'error');
      return {ok: false, message: msg};
    }
  }, [notify]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfileData>) => {
      const next: UserProfileData = {
        ...profileRef.current,
        ...patch,
      };
      setProfile(next);
      if (user) {
        await ensureUserRoot(user.uid, user);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            displayName: clampStr(next.displayName, 80, 'Reader'),
            avatarUrl: clampStr(next.avatarUrl, 600, ''),
            bio: clampStr(next.bio, 280, ''),
            birthday: clampStr(next.birthday, 10, ''),
            hideProfile: Boolean(next.hideProfile),
            hideStats: Boolean(next.hideStats),
            hideReadList: Boolean(next.hideReadList),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
      notify('Profile updated.', 'success');
    },
    [user, ensureUserRoot, notify],
  );

  const checkUsernameAvailability = useCallback(
    async (rawHandle: string): Promise<'available' | 'taken' | 'current' | 'invalid'> => {
      const check = validateUsername(rawHandle);
      if (!check.ok) return 'invalid';
      if (check.normalized === normalizeUsername(profileRef.current.username || '')) return 'current';
      if (!user) return 'available';

      try {
        const snap = await getDoc(doc(db, 'usernames', check.normalized));
        if (!snap.exists()) return 'available';
        return snap.data().uid === user.uid ? 'available' : 'taken';
      } catch {
        return 'taken';
      }
    },
    [user],
  );

  const claimUsername = useCallback(
    async (rawHandle: string): Promise<{ok: boolean; message: string}> => {
      const check = validateUsername(rawHandle);
      if (!check.ok) {
        return {
          ok: false,
          message: check.reason || 'Use 3–15 letters, numbers, or underscores.',
        };
      }
      const clean = check.normalized;
      const currentHandle = normalizeUsername(profileRef.current.username || '');

      if (clean === currentHandle) {
        return {ok: true, message: `You already own @${clean}.`};
      }

      // Enforce 7-day cooldown when changing an existing username
      const cooldown = getUsernameCooldownInfo(
        profileRef.current.lastUsernameChange,
        Boolean(currentHandle),
      );
      if (!cooldown.canChange) {
        return {
          ok: false,
          message: `You can change your username once every 7 days (${cooldown.label}).`,
        };
      }

      if (user) {
        await ensureUserRoot(user.uid, user);
        try {
          const targetRef = doc(db, 'usernames', clean);
          const targetSnap = await getDoc(targetRef);
          if (targetSnap.exists() && targetSnap.data().uid !== user.uid) {
            return {ok: false, message: `@${clean} is already taken. Try another handle.`};
          }

          const batch = writeBatch(db);
          if (currentHandle && isValidUsernameFormat(currentHandle) && currentHandle !== clean) {
            const oldRef = doc(db, 'usernames', currentHandle);
            const oldSnap = await getDoc(oldRef);
            if (oldSnap.exists() && oldSnap.data().uid === user.uid) {
              batch.delete(oldRef);
            }
          }
          if (!targetSnap.exists()) {
            batch.set(targetRef, {
              uid: user.uid,
              handle: clean,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          batch.update(doc(db, 'users', user.uid), {
            username: clean,
            lastUsernameChange: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        } catch {
          return {
            ok: false,
            message: `@${clean} could not be reserved. Check availability or 7-day cooldown.`,
          };
        }
      }

      setProfile((prev) => ({
        ...prev,
        username: clean,
        lastUsernameChange: Date.now(),
      }));
      notify(`Username @${clean} claimed!`, 'success');
      return {ok: true, message: `Claimed @${clean}`};
    },
    [user, ensureUserRoot, notify],
  );

  const completeProfileOnboarding = useCallback(
    async (
      displayName: string,
      rawHandle: string,
    ): Promise<{ok: boolean; message: string}> => {
      const cleanDisplayName = clampStr(displayName.trim(), 80, 'Reader');
      const res = await claimUsername(rawHandle);
      if (!res.ok) return res;

      setProfile((prev) => ({...prev, displayName: cleanDisplayName}));
      if (user) {
        await ensureUserRoot(user.uid, user);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            displayName: cleanDisplayName,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
      return {ok: true, message: `Welcome, ${cleanDisplayName}!`};
    },
    [claimUsername, user, ensureUserRoot],
  );

  const addFriendByUsername = useCallback(
    async (
      rawHandle: string,
    ): Promise<{ok: boolean; message: string; friend?: FriendEntry}> => {
      if (!user) {
        return {ok: false, message: 'Sign in first to add friends.'};
      }
      const lookup = await lookupUserByUsername(rawHandle);
      if (!lookup.ok) {
        return {ok: false, message: lookup.message};
      }
      if (lookup.uid === user.uid) {
        return {ok: false, message: 'You cannot add yourself as a friend.'};
      }
      const existing = friendsRef.current.find((f) => f.friendUid === lookup.uid);
      if (existing) {
        return {
          ok: true,
          message: `@${lookup.username} is already in your friends.`,
          friend: existing,
        };
      }
      await ensureUserRoot(user.uid, user);
      const entry = await saveFriendEntry({
        ownerUid: user.uid,
        friendUid: lookup.uid,
        username: lookup.username,
        displayName: `@${lookup.username}`,
      });
      setFriends((prev) => [entry, ...prev.filter((f) => f.friendUid !== entry.friendUid)]);
      notify(`Added @${lookup.username} to your friends!`, 'success');
      return {ok: true, message: `Added @${lookup.username}`, friend: entry};
    },
    [user, ensureUserRoot, notify],
  );

  const addFriendDirect = useCallback(
    async (friendUid: string, username: string, displayName?: string) => {
      if (!user || friendUid === user.uid) return;
      const cleanHandle = normalizeUsername(username);
      if (!cleanHandle) return;
      if (friendsRef.current.some((f) => f.friendUid === friendUid)) {
        notify(`@${cleanHandle} is already your friend.`, 'neutral');
        return;
      }
      await ensureUserRoot(user.uid, user);
      const entry = await saveFriendEntry({
        ownerUid: user.uid,
        friendUid,
        username: cleanHandle,
        displayName: displayName || `@${cleanHandle}`,
      });
      setFriends((prev) => [entry, ...prev.filter((f) => f.friendUid !== entry.friendUid)]);
      notify(`Added @${cleanHandle} to your friends!`, 'success');
    },
    [user, ensureUserRoot, notify],
  );

  const removeFriend = useCallback(
    async (friendUid: string) => {
      setFriends((prev) => prev.filter((f) => f.friendUid !== friendUid));
      if (user) {
        await ensureUserRoot(user.uid, user);
        await deleteFriendEntry(user.uid, friendUid);
      }
      notify('Removed from friends.', 'neutral');
    },
    [user, ensureUserRoot, notify],
  );

  const setAdFreeVip = useCallback(
    async (enabled: boolean) => {
      setProfile((prev) => ({
        ...prev,
        isAdFree: enabled,
        cookieSupporter: enabled,
      }));
      if (user) {
        await ensureUserRoot(user.uid, user);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            isAdFree: Boolean(enabled),
            cookieSupporter: Boolean(enabled),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
      notify(
        enabled
          ? 'Golden Cookie activated! All ads are now hidden.'
          : 'Cookie ad-free mode turned off.',
        enabled ? 'success' : 'neutral',
      );
    },
    [user, ensureUserRoot, notify],
  );

  const setCookieSupporter = useCallback(
    async (enabled: boolean) => {
      await setAdFreeVip(enabled);
    },
    [setAdFreeVip],
  );

  // Sync verified Google Play Billing Ad-Free ownership automatically on Android
  useEffect(() => {
    const syncOwned = (owned: boolean) => {
      if (owned && !profileRef.current.isAdFree) {
        void setAdFreeVip(true);
      }
    };
    const initial = getPlayBillingState();
    syncOwned(initial.ownedAdFree);
    return subscribePlayBilling((event) => {
      if (event.ownedAdFree) {
        syncOwned(true);
      }
    });
  }, [setAdFreeVip]);

  const redeemCookieCode = useCallback(
    async (rawCode: string): Promise<{ok: boolean; message: string}> => {
      if (!user) {
        return {
          ok: false,
          message: 'Please sign in first so your Golden Cookie stays saved to your account.',
        };
      }
      await ensureUserRoot(user.uid, user);
      const result = await redeemPromoCodeTransaction(user.uid, rawCode);
      if (result.ok) {
        setProfile((prev) => ({
          ...prev,
          isAdFree: true,
          cookieSupporter: true,
        }));
        notify(result.message, 'success');
      }
      return {ok: result.ok, message: result.message};
    },
    [user, ensureUserRoot, notify],
  );

  const addCookies = useCallback(
    async (amount: number, reason?: string) => {
      const delta = clampInt(amount, 1, 1000);
      const nextCookies = clampInt((profileRef.current.cookies || 0) + delta, 0, 1_000_000);
      setProfile((prev) => ({...prev, cookies: nextCookies}));
      if (user) {
        await ensureUserRoot(user.uid, user);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            cookies: nextCookies,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
      notify(reason || `Added +${delta} ${delta === 1 ? 'cookie' : 'cookies'} to your jar!`, 'success');
    },
    [user, ensureUserRoot, notify],
  );

  const spendCookies = useCallback(
    async (
      amount: number,
      reason: string,
      unlockChapterId?: string,
    ): Promise<{ok: boolean; message: string}> => {
      const cost = clampInt(amount, 1, 1000);
      const current = profileRef.current.cookies || 0;
      if (current < cost) {
        return {
          ok: false,
          message: `You need ${cost} ${cost === 1 ? 'cookie' : 'cookies'} (you have ${current}).`,
        };
      }
      const nextCookies = clampInt(current - cost, 0, 1_000_000);
      const nextUnlocked = unlockChapterId
        ? Array.from(
            new Set([
              ...(profileRef.current.unlockedChapters || []),
              clampStr(unlockChapterId, 128),
            ]),
          ).slice(-500)
        : profileRef.current.unlockedChapters || [];

      setProfile((prev) => ({
        ...prev,
        cookies: nextCookies,
        unlockedChapters: nextUnlocked,
      }));

      if (user) {
        await ensureUserRoot(user.uid, user);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            cookies: nextCookies,
            unlockedChapters: nextUnlocked,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
      notify(reason, 'success');
      return {ok: true, message: reason};
    },
    [user, ensureUserRoot, notify],
  );

  const addOrUpdateLibrary = useCallback(
    async (series: Series, patch: Partial<LibraryItem> = {}) => {
      const existingItem = libraryRef.current[series.id];
      const nextItem: LibraryItem = {
        seriesId: series.id,
        sourceId: series.sourceId,
        title: series.title,
        englishTitle: series.englishTitle ?? existingItem?.englishTitle ?? series.title,
        originalTitle: series.originalTitle ?? existingItem?.originalTitle,
        author: series.author,
        coverUrl: series.coverUrl,
        format: series.format,
        genres: series.genres,
        shelf: existingItem?.shelf ?? 'reading',
        rating: existingItem?.rating ?? 0,
        isFavorite: existingItem?.isFavorite ?? false,
        notificationsEnabled: existingItem?.notificationsEnabled ?? true,
        lastChapterId: existingItem?.lastChapterId ?? '',
        lastChapterNumber: existingItem?.lastChapterNumber ?? '',
        lastPage: existingItem?.lastPage ?? 0,
        totalPages: existingItem?.totalPages ?? 0,
        totalChapters: series.chapterCount ?? existingItem?.totalChapters ?? 0,
        readChapterIds: existingItem?.readChapterIds ?? [],
        ...patch,
        updatedAt: Date.now(),
      };

      setLibrary((prev) => ({...prev, [series.id]: nextItem}));

      if (user) {
        await syncLibraryEntryToCloud(user.uid, nextItem);
      }
    },
    [user, syncLibraryEntryToCloud],
  );

  const removeFromLibrary = useCallback(
    async (seriesId: string) => {
      setLibrary((prev) => {
        const next = {...prev};
        delete next[seriesId];
        return next;
      });
      if (user) {
        const entryId = sanitizeFirestoreId(seriesId);
        const docPath = `users/${user.uid}/library/${entryId}`;
        try {
          await ensureUserRoot(user.uid);
          await deleteDoc(doc(db, 'users', user.uid, 'library', entryId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      }
      notify('Removed from library.');
    },
    [user, ensureUserRoot, notify],
  );

  const toggleFavorite = useCallback(
    async (series: Series) => {
      const existing = libraryRef.current[series.id];
      const nextFav = !(existing?.isFavorite ?? false);
      await addOrUpdateLibrary(series, {isFavorite: nextFav});
      notify(nextFav ? `Saved "${series.title}" to favorites.` : `Removed "${series.title}" from favorites.`);
    },
    [addOrUpdateLibrary, notify],
  );

  const toggleSeriesAlerts = useCallback(
    async (series: Series) => {
      const existing = libraryRef.current[series.id];
      const nextAlert = !(existing?.notificationsEnabled ?? false);
      await addOrUpdateLibrary(series, {notificationsEnabled: nextAlert});
      notify(
        nextAlert
          ? `Chapter alerts enabled for "${series.title}".`
          : `Chapter alerts muted for "${series.title}".`,
      );
    },
    [addOrUpdateLibrary, notify],
  );

  const setSeriesShelf = useCallback(
    async (series: Series, shelf: ShelfType) => {
      await addOrUpdateLibrary(series, {shelf});
      const labels: Record<ShelfType, string> = {
        reading: 'Reading',
        plan_to_read: 'Plan to Read',
        completed: 'Completed',
        on_hold: 'On Hold',
      };
      notify(`Moved to ${labels[shelf]}.`);
    },
    [addOrUpdateLibrary, notify],
  );

  const setSeriesRating = useCallback(
    async (series: Series, rating: number) => {
      const clamped = clampInt(rating, 0, 10);
      await addOrUpdateLibrary(series, {rating: clamped});
      notify(clamped > 0 ? `Rated "${series.title}" ${clamped}/10.` : `Cleared rating for "${series.title}".`);
    },
    [addOrUpdateLibrary, notify],
  );

  // Local-only during continuous reading (zero Firestore writes while scrolling/page-turning)
  const saveReadingProgress = useCallback(
    async (params: {
      series: Series;
      chapter: Chapter;
      pageIndex: number;
      totalPages: number;
      totalChapters?: number;
      completedChapter?: boolean;
    }) => {
      if (getIncognitoMode()) return;
      const existing = libraryRef.current[params.series.id];
      const readSet = new Set(existing?.readChapterIds ?? []);
      if (params.completedChapter || (params.totalPages > 0 && params.pageIndex >= params.totalPages - 1)) {
        readSet.add(params.chapter.id);
      }
      const totalCh = params.totalChapters ?? existing?.totalChapters ?? params.series.chapterCount ?? 0;
      const nextShelf: ShelfType =
        totalCh > 0 && readSet.size >= totalCh
          ? 'completed'
          : existing?.shelf === 'plan_to_read' || !existing
            ? 'reading'
            : existing.shelf;

      const nextItem: LibraryItem = {
        seriesId: params.series.id,
        sourceId: params.series.sourceId,
        title: params.series.title,
        englishTitle: params.series.englishTitle ?? existing?.englishTitle ?? params.series.title,
        originalTitle: params.series.originalTitle ?? existing?.originalTitle,
        author: params.series.author,
        coverUrl: params.series.coverUrl,
        format: params.series.format,
        genres: params.series.genres,
        shelf: nextShelf,
        rating: existing?.rating ?? 0,
        isFavorite: existing?.isFavorite ?? false,
        notificationsEnabled: existing?.notificationsEnabled ?? true,
        lastChapterId: params.chapter.id,
        lastChapterNumber: params.chapter.number,
        lastPage: params.pageIndex,
        totalPages: params.totalPages,
        totalChapters: totalCh,
        readChapterIds: Array.from(readSet).slice(-200),
        updatedAt: Date.now(),
      };

      setLibrary((prev) => ({...prev, [params.series.id]: nextItem}));
    },
    [],
  );

  // Local-only during continuous reading (zero Firestore writes on timer ticks)
  const recordReadingSession = useCallback(
    async (params: {
      series: Series;
      pagesDelta: number;
      secondsDelta: number;
      chaptersDelta?: number;
    }) => {
      if (getIncognitoMode()) return;
      if (params.pagesDelta <= 0 && params.secondsDelta <= 0 && !params.chaptersDelta) return;
      const dateKey = todayDateKey();
      const logId = sanitizeFirestoreId(`${dateKey}_${params.series.id}`);
      const existing = logsRef.current.find((l) => l.id === logId);

      const nextLog: ReadingLog = {
        id: logId,
        dateKey,
        seriesId: params.series.id,
        seriesTitle: params.series.title,
        format: params.series.format,
        primaryGenre: params.series.genres[0] || 'General',
        chaptersRead: (existing?.chaptersRead ?? 0) + (params.chaptersDelta ?? 0),
        pagesRead: (existing?.pagesRead ?? 0) + params.pagesDelta,
        secondsSpent: (existing?.secondsSpent ?? 0) + params.secondsDelta,
        updatedAt: Date.now(),
      };

      setReadingLogs((prev) => [...prev.filter((l) => l.id !== logId), nextLog]);
    },
    [],
  );

  const updateSettings = useCallback(
    async (patch: Partial<ReaderSettings>) => {
      const next: ReaderSettings = {
        ...settingsRef.current,
        ...patch,
        blockedScanlators: (patch.blockedScanlators ?? settingsRef.current.blockedScanlators ?? [])
          .map((s) => clampStr(s.trim(), 64))
          .filter(Boolean)
          .slice(0, 50),
        preferredScanlators: (patch.preferredScanlators ?? settingsRef.current.preferredScanlators ?? [])
          .map((s) => clampStr(s.trim(), 64))
          .filter(Boolean)
          .slice(0, 30),
      };
      setSettings(next);
      if (user) {
        await ensureUserRoot(user.uid);
        const docPath = `users/${user.uid}`;
        try {
          await updateDoc(doc(db, 'users', user.uid), {
            defaultReadingMode: next.defaultReadingMode,
            defaultZoomFit: next.defaultZoomFit,
            dataSaver: Boolean(next.dataSaver),
            notificationsEnabled: Boolean(next.notificationsEnabled),
            preferEnglishTitles: Boolean(next.preferEnglishTitles),
            blockedScanlators: next.blockedScanlators,
            preferredScanlators: next.preferredScanlators,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
    },
    [user, ensureUserRoot],
  );

  const toggleBlockScanlator = useCallback(
    async (scanlator: string) => {
      const clean = scanlator.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      const currentBlocked = settingsRef.current.blockedScanlators || [];
      const currentPreferred = settingsRef.current.preferredScanlators || [];
      const isBlocked = currentBlocked.some((s) => s.toLowerCase() === lower);

      const nextBlocked = isBlocked
        ? currentBlocked.filter((s) => s.toLowerCase() !== lower)
        : [...currentBlocked, clean];
      const nextPreferred = isBlocked
        ? currentPreferred
        : currentPreferred.filter((s) => s.toLowerCase() !== lower);

      await updateSettings({
        blockedScanlators: nextBlocked,
        preferredScanlators: nextPreferred,
      });
      notify(
        isBlocked
          ? `Unblocked scanlator "${clean}".`
          : `Filtered out "${clean}" across chapter lists.`,
        isBlocked ? 'neutral' : 'success',
      );
    },
    [updateSettings, notify],
  );

  const togglePreferScanlator = useCallback(
    async (scanlator: string) => {
      const clean = scanlator.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      const currentPreferred = settingsRef.current.preferredScanlators || [];
      const currentBlocked = settingsRef.current.blockedScanlators || [];
      const isPreferred = currentPreferred.some((s) => s.toLowerCase() === lower);

      const nextPreferred = isPreferred
        ? currentPreferred.filter((s) => s.toLowerCase() !== lower)
        : [...currentPreferred, clean];
      const nextBlocked = isPreferred
        ? currentBlocked
        : currentBlocked.filter((s) => s.toLowerCase() !== lower);

      await updateSettings({
        preferredScanlators: nextPreferred,
        blockedScanlators: nextBlocked,
      });
      notify(
        isPreferred
          ? `Removed "${clean}" from preferred scanlators.`
          : `Prioritizing "${clean}" chapters automatically.`,
        'success',
      );
    },
    [updateSettings, notify],
  );

  const clearScanlatorFilters = useCallback(async () => {
    await updateSettings({blockedScanlators: [], preferredScanlators: []});
    notify('Cleared all scanlator filters.');
  }, [updateSettings, notify]);

  const toggleExtensionEnabled = useCallback(
    async (sourceId: string) => {
      const target = extensionsRef.current.find((e) => e.id === sourceId);
      if (!target) return;
      const updated = {...target, enabled: !target.enabled};
      setExtensions((prev) => prev.map((e) => (e.id === sourceId ? updated : e)));
      if (user) await syncExtensionToCloud(user.uid, updated);
      notify(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}.`);
    },
    [user, syncExtensionToCloud, notify],
  );

  const toggleExtensionPinned = useCallback(
    async (sourceId: string) => {
      const target = extensionsRef.current.find((e) => e.id === sourceId);
      if (!target) return;
      const updated = {...target, pinned: !target.pinned};
      setExtensions((prev) => prev.map((e) => (e.id === sourceId ? updated : e)));
      if (user) await syncExtensionToCloud(user.uid, updated);
    },
    [user, syncExtensionToCloud],
  );

  const extensionUpdates = useMemo<ExtensionUpdateItem[]>(() => {
    const storeNameMap = new Map(extensionStores.map((s) => [s.id, s.name]));
    const items: ExtensionUpdateItem[] = [];

    for (const ext of extensions) {
      if (ext.type === 'local') continue;

      if (ext.type === 'custom_json') {
        const pending = customSourcePendingUpdates[ext.id];
        if (pending && compareSemver(pending.version, ext.version || '1.0.0') > 0) {
          items.push({
            extension: ext,
            latestPackage: pending,
            storeName: 'Custom JSON Feed',
            currentVersion: ext.version || '1.0.0',
            latestVersion: pending.version,
            changelog: pending.changelog,
          });
        }
        continue;
      }

      let bestPkg: StoreCatalogPackage | null = null;
      let bestStoreName = '';

      for (const store of extensionStores) {
        const pkgs = storePackagesByStoreId[store.id] || [];
        const match = pkgs.find((p) => p.id === ext.id);
        if (!match) continue;
        if (!bestPkg || compareSemver(match.version, bestPkg.version) > 0) {
          bestPkg = match;
          bestStoreName = storeNameMap.get(store.id) || store.name;
        }
      }

      const hasNewerVersion =
        bestPkg !== null && compareSemver(bestPkg.version, ext.version || '0.0.0') > 0;
      const hasUpdatedEndpoint =
        bestPkg !== null &&
        Boolean(bestPkg.endpointUrl) &&
        bestPkg.endpointUrl !== ext.endpointUrl;

      if (bestPkg && (hasNewerVersion || hasUpdatedEndpoint)) {
        items.push({
          extension: ext,
          latestPackage: bestPkg,
          storeName: bestStoreName,
          currentVersion: ext.version || '1.0.0',
          latestVersion: bestPkg.version,
          changelog:
            bestPkg.changelog ||
            (hasUpdatedEndpoint && !hasNewerVersion ? 'Updated source endpoint URL' : undefined),
        });
      }
    }
    return items;
  }, [extensions, extensionStores, storePackagesByStoreId, customSourcePendingUpdates]);

  const installStorePackage = useCallback(
    async (pkg: StoreCatalogPackage) => {
      const exists = extensionsRef.current.find((e) => e.id === pkg.id);
      const isUpgrade = Boolean(
        exists && compareSemver(pkg.version, exists.version || '0.0.0') > 0,
      );
      const nextExt: SourceExtension = exists
        ? {
            ...exists,
            name: pkg.name || exists.name,
            endpointUrl: pkg.endpointUrl || exists.endpointUrl,
            storeId: pkg.storeId || exists.storeId,
            version: pkg.version,
            description: pkg.description || exists.description,
            enabled: true,
          }
        : {
            id: pkg.id,
            name: pkg.name,
            type: pkg.type,
            endpointUrl: pkg.endpointUrl,
            language: pkg.language,
            storeId: pkg.storeId,
            version: pkg.version,
            description: pkg.description,
            enabled: true,
            pinned: true,
            addedAt: Date.now(),
          };
      setExtensions((prev) => {
        const filtered = prev.filter((e) => e.id !== pkg.id);
        return [...filtered, nextExt];
      });
      if (user) await syncExtensionToCloud(user.uid, nextExt);
      notify(
        isUpgrade
          ? `Updated ${pkg.name} to v${pkg.version}.`
          : `Installed ${pkg.name} (v${pkg.version}).`,
        'success',
      );
    },
    [user, syncExtensionToCloud, notify],
  );

  const installStorePackagesBatch = useCallback(
    async (pkgs: StoreCatalogPackage[], storeName = 'Mudai'): Promise<number> => {
      const existingById = new Map(extensionsRef.current.map((e) => [e.id, e]));
      const toInstall: SourceExtension[] = [];
      const now = Date.now();

      for (let i = 0; i < pkgs.length; i++) {
        const pkg = pkgs[i];
        const existing = existingById.get(pkg.id);
        if (existing && existing.enabled) continue;
        toInstall.push(
          existing
            ? {
                ...existing,
                name: pkg.name || existing.name,
                endpointUrl: pkg.endpointUrl || existing.endpointUrl,
                storeId: pkg.storeId || existing.storeId,
                version: pkg.version,
                description: pkg.description || existing.description,
                enabled: true,
              }
            : {
                id: pkg.id,
                name: pkg.name,
                type: pkg.type,
                endpointUrl: pkg.endpointUrl,
                language: pkg.language,
                storeId: pkg.storeId,
                version: pkg.version,
                description: pkg.description,
                enabled: true,
                pinned: Boolean(pkg.featured),
                addedAt: now + i,
              },
        );
      }

      if (toInstall.length === 0) {
        notify(`All ${storeName} sources are already installed and active.`);
        return 0;
      }

      const installIds = new Set(toInstall.map((e) => e.id));
      setExtensions((prev) => [...prev.filter((e) => !installIds.has(e.id)), ...toInstall]);
      if (user) {
        await Promise.all(toInstall.map((ext) => syncExtensionToCloud(user.uid, ext)));
      }
      notify(
        `Installed ${toInstall.length} ${storeName} ${toInstall.length === 1 ? 'source' : 'sources'}.`,
        'success',
      );
      return toInstall.length;
    },
    [user, syncExtensionToCloud, notify],
  );

  const uninstallExtension = useCallback(
    async (sourceId: string) => {
      const target = extensionsRef.current.find((e) => e.id === sourceId);
      setExtensions((prev) => prev.filter((e) => e.id !== sourceId));
      if (user) {
        const extId = sanitizeFirestoreId(sourceId);
        const docPath = `users/${user.uid}/extensions/${extId}`;
        try {
          await ensureUserRoot(user.uid);
          await deleteDoc(doc(db, 'users', user.uid, 'extensions', extId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      }
      notify(`Uninstalled ${target?.name || 'extension'}.`);
    },
    [user, ensureUserRoot, notify],
  );

  const syncAllExtensionStores = useCallback(
    async (silent = false): Promise<{storesSynced: number; updatesFound: number}> => {
      const currentStores = storesRef.current.filter(
        (s) => !s.isBuiltIn && s.id !== BUILTIN_MUDAI_STORE_ID,
      );
      const customSources = extensionsRef.current.filter((e) => e.type === 'custom_json');

      if (currentStores.length === 0 && customSources.length === 0) {
        if (!silent) {
          notify('Built-in Mudai sources are up to date.');
        }
        return {storesSynced: 0, updatesFound: 0};
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) notify('Offline — reconnect to check source updates.', 'error');
        return {storesSynced: 0, updatesFound: 0};
      }

      setSyncingStores(true);
      try {
        // 1. Sync all connected external repositories
        const settled = await Promise.allSettled(
          currentStores.map(async (store) => {
            const result = await syncExtensionStoreRepo(store);
            return {storeId: store.id, ...result};
          }),
        );

        const nextCatalog: Record<string, StoreCatalogPackage[]> = {...storePackagesRef.current};
        const syncedTimestamps: Record<string, number> = {};
        let storesSynced = 0;

        for (const outcome of settled) {
          if (outcome.status === 'fulfilled') {
            storesSynced += 1;
            nextCatalog[outcome.value.storeId] = outcome.value.packages;
            syncedTimestamps[outcome.value.storeId] = outcome.value.fetchedAt;
          }
        }

        if (storesSynced > 0) {
          setStorePackagesByStoreId(withBuiltInMudaiCatalog(nextCatalog));
          setExtensionStores((prev) =>
            withBuiltInMudaiStore(
              prev.map((s) =>
                syncedTimestamps[s.id] ? {...s, lastSyncedAt: syncedTimestamps[s.id]} : s,
              ),
            ),
          );
        }

        // 2. Also check standalone Custom JSON sources for manifest version/metadata updates
        const nextCustomPending: Record<string, StoreCatalogPackage> = {};
        if (customSources.length > 0) {
          const customSettled = await Promise.allSettled(
            customSources.map(async (ext) => {
              const manifest = await fetchCustomExtensionManifest(ext.endpointUrl);
              return {ext, manifest};
            }),
          );
          for (const outcome of customSettled) {
            if (outcome.status !== 'fulfilled') continue;
            const {ext, manifest} = outcome.value;
            const remoteVer = manifest.version || ext.version || '1.0.0';
            if (compareSemver(remoteVer, ext.version || '1.0.0') > 0) {
              nextCustomPending[ext.id] = {
                id: ext.id,
                storeId: 'custom_json',
                name: manifest.name || ext.name,
                type: 'custom_json',
                language: manifest.language || ext.language,
                version: remoteVer,
                endpointUrl: ext.endpointUrl,
                description:
                  manifest.description ||
                  `Custom catalog source (${manifest.series.length} titles).`,
                formats: 'Custom Feed',
                category: 'multi',
                tags: ['Custom JSON'],
                changelog: manifest.changelog,
                updatedAt: Date.now(),
              };
            }
          }
        }

        // 3. Collect all installed sources that have a newer version or updated endpoint
        const upgradeMap = new Map<string, StoreCatalogPackage>();
        for (const ext of extensionsRef.current) {
          if (ext.type === 'local') continue;
          if (ext.type === 'custom_json') {
            if (nextCustomPending[ext.id]) {
              upgradeMap.set(ext.id, nextCustomPending[ext.id]);
            }
            continue;
          }

          let bestPkg: StoreCatalogPackage | null = null;
          for (const store of currentStores) {
            const match = (nextCatalog[store.id] || []).find((p) => p.id === ext.id);
            if (!match) continue;
            if (!bestPkg || compareSemver(match.version, bestPkg.version) > 0) {
              bestPkg = match;
            }
          }
          if (!bestPkg) continue;
          const isNewer = compareSemver(bestPkg.version, ext.version || '0.0.0') > 0;
          const endpointChanged =
            Boolean(bestPkg.endpointUrl) && bestPkg.endpointUrl !== ext.endpointUrl;
          if (isNewer || endpointChanged) {
            upgradeMap.set(ext.id, bestPkg);
          }
        }

        const updatesFound = upgradeMap.size;
        const autoApply = settingsRef.current.autoUpdateExtensions !== false;

        if (updatesFound > 0 && autoApply) {
          // Automatically apply source updates when Auto-Update Sources is enabled!
          const updatedExts: SourceExtension[] = [];
          setExtensions((prev) =>
            prev.map((ext) => {
              const pkg = upgradeMap.get(ext.id);
              if (!pkg) return ext;
              const upgraded: SourceExtension = {
                ...ext,
                name: pkg.name || ext.name,
                endpointUrl: pkg.endpointUrl || ext.endpointUrl,
                storeId: ext.type === 'custom_json' ? ext.storeId : pkg.storeId || ext.storeId,
                version: pkg.version,
                description: pkg.description || ext.description,
              };
              updatedExts.push(upgraded);
              return upgraded;
            }),
          );
          setCustomSourcePendingUpdates({});
          if (user && updatedExts.length > 0) {
            void Promise.all(updatedExts.map((ext) => syncExtensionToCloud(user.uid, ext)));
          }
          notify(
            `Auto-updated ${updatesFound} ${updatesFound === 1 ? 'source' : 'sources'} to the latest version.`,
            'success',
          );
        } else {
          setCustomSourcePendingUpdates(nextCustomPending);
          if (!silent) {
            if (storesSynced === 0 && customSources.length === 0) {
              notify('Could not reach source repositories right now.', 'error');
            } else if (updatesFound > 0) {
              notify(
                `Synced ${storesSynced} ${storesSynced === 1 ? 'repo' : 'repos'} · ${updatesFound} source ${updatesFound === 1 ? 'update' : 'updates'} available.`,
                'success',
              );
            } else {
              notify(
                storesSynced > 0
                  ? `Synced ${storesSynced} ${storesSynced === 1 ? 'repo' : 'repos'} · All sources are up to date.`
                  : 'All installed sources are up to date.',
                'success',
              );
            }
          } else if (updatesFound > 0) {
            notify(
              `${updatesFound} source ${updatesFound === 1 ? 'update' : 'updates'} ready in Sources.`,
              'success',
            );
          }
        }

        return {storesSynced, updatesFound};
      } finally {
        setSyncingStores(false);
      }
    },
    [notify, user, syncExtensionToCloud],
  );

  const updateExtension = useCallback(
    async (sourceId: string) => {
      const target = extensionUpdates.find((u) => u.extension.id === sourceId);
      if (!target) return;
      await installStorePackage(target.latestPackage);
      setCustomSourcePendingUpdates((prev) => {
        if (!prev[sourceId]) return prev;
        const next = {...prev};
        delete next[sourceId];
        return next;
      });
    },
    [extensionUpdates, installStorePackage],
  );

  const updateAllExtensions = useCallback(async (): Promise<number> => {
    if (extensionUpdates.length === 0) return 0;
    const count = extensionUpdates.length;
    const patchMap = new Map(extensionUpdates.map((u) => [u.extension.id, u.latestPackage]));

    const updatedList: SourceExtension[] = [];
    setExtensions((prev) =>
      prev.map((ext) => {
        const pkg = patchMap.get(ext.id);
        if (!pkg) return ext;
        const upgraded: SourceExtension = {
          ...ext,
          name: pkg.name || ext.name,
          endpointUrl: pkg.endpointUrl || ext.endpointUrl,
          storeId: ext.type === 'custom_json' ? ext.storeId : pkg.storeId || ext.storeId,
          version: pkg.version,
          description: pkg.description || ext.description,
        };
        updatedList.push(upgraded);
        return upgraded;
      }),
    );
    setCustomSourcePendingUpdates({});

    if (user && updatedList.length > 0) {
      await Promise.all(updatedList.map((ext) => syncExtensionToCloud(user.uid, ext)));
    }
    notify(`Updated ${count} ${count === 1 ? 'source' : 'sources'} to latest versions.`, 'success');
    return count;
  }, [extensionUpdates, user, syncExtensionToCloud, notify]);

  // Automatic silent source & repository update check on boot (when user has added external repos or custom feeds)
  useEffect(() => {
    if (didBootStoreSyncRef.current) return;
    const hasExternalStore = extensionStores.some(
      (s) => !s.isBuiltIn && s.id !== BUILTIN_MUDAI_STORE_ID,
    );
    const hasCustomJson = extensionsRef.current.some((e) => e.type === 'custom_json');
    if (!hasExternalStore && !hasCustomJson) return;
    didBootStoreSyncRef.current = true;
    const timer = window.setTimeout(() => {
      if (navigator.onLine) {
        void syncAllExtensionStores(true);
      }
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [extensionStores, syncAllExtensionStores]);

  const addExtensionStore = useCallback(
    async (params: {
      name?: string;
      repoUrl: string;
      websiteUrl?: string;
      communityUrl?: string;
    }): Promise<ExtensionStoreRepo> => {
      const verified = await validateExtensionStoreUrl(params.repoUrl);
      const cleanName =
        params.name?.trim() ||
        verified.host.replace(/^raw\.githubusercontent\.com$/, 'GitHub Extension Repo');
      const id = sanitizeFirestoreId(`store_${cleanName.toLowerCase()}_${Date.now()}`);
      const store: ExtensionStoreRepo = {
        id,
        name: clampStr(cleanName, 100, 'Extension Store'),
        repoUrl: verified.normalizedUrl,
        websiteUrl: params.websiteUrl?.trim() || `https://${verified.host}`,
        communityUrl: params.communityUrl?.trim() || `https://${verified.host}`,
        description:
          verified.kind === 'protobuf_repo'
            ? 'Verified external extension repository.'
            : 'Verified JSON extension repository.',
        addedAt: Date.now(),
      };

      // Immediately fetch live extensions from the repository manifest
      let syncedCount = 0;
      const synced = await syncExtensionStoreRepo(store);
      store.lastSyncedAt = synced.fetchedAt;
      syncedCount = synced.packages.length;
      setStorePackagesByStoreId((prev) => withBuiltInMudaiCatalog({...prev, [store.id]: synced.packages}));

      setExtensionStores((prev) => withBuiltInMudaiStore([...prev, store]));
      if (user) await syncStoreToCloud(user.uid, store);
      notify(
        syncedCount > 0
          ? `Added "${store.name}" · ${syncedCount} ${syncedCount === 1 ? 'extension' : 'extensions'} ready.`
          : `Added "${store.name}" repository (no extensions listed yet).`,
        'success',
      );
      return store;
    },
    [user, syncStoreToCloud, notify],
  );

  const removeExtensionStore = useCallback(
    async (storeId: string) => {
      if (storeId === BUILTIN_MUDAI_STORE_ID) {
        notify('Mudai built-in store cannot be removed.');
        return;
      }
      setExtensionStores((prev) => withBuiltInMudaiStore(prev.filter((s) => s.id !== storeId)));
      setStorePackagesByStoreId((prev) => {
        const next = {...prev};
        delete next[storeId];
        return withBuiltInMudaiCatalog(next);
      });
      if (user) {
        const id = sanitizeFirestoreId(storeId);
        const docPath = `users/${user.uid}/extensionStores/${id}`;
        try {
          await ensureUserRoot(user.uid);
          await deleteDoc(doc(db, 'users', user.uid, 'extensionStores', id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      }
      notify('Source repository removed.');
    },
    [user, ensureUserRoot, notify],
  );

  const addCustomExtension = useCallback(
    async (url: string, customName?: string): Promise<SourceExtension> => {
      const manifest = await fetchCustomExtensionManifest(url);
      const id = sanitizeFirestoreId(`custom_${Date.now()}`);
      const ext: SourceExtension = {
        id,
        name: clampStr(customName || manifest.name || 'Custom Source', 100, 'Custom Source'),
        type: 'custom_json',
        endpointUrl: url.trim(),
        language: clampStr(manifest.language || 'en', 16, 'en'),
        version: manifest.version || '1.0.0',
        description: manifest.description || `Custom catalog source (${manifest.series.length} titles).`,
        enabled: true,
        pinned: true,
        seriesCount: manifest.series.length,
        addedAt: Date.now(),
      };
      setExtensions((prev) => [...prev, ext]);
      if (user) await syncExtensionToCloud(user.uid, ext);
      notify(`Installed "${ext.name}" source (v${ext.version}).`, 'success');
      return ext;
    },
    [user, syncExtensionToCloud, notify],
  );

  const removeCustomExtension = useCallback(
    async (sourceId: string) => {
      setExtensions((prev) => prev.filter((e) => e.id !== sourceId));
      if (user) {
        const extId = sanitizeFirestoreId(sourceId);
        const docPath = `users/${user.uid}/extensions/${extId}`;
        try {
          await ensureUserRoot(user.uid);
          await deleteDoc(doc(db, 'users', user.uid, 'extensions', extId));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      }
      notify('Extension uninstalled.');
    },
    [user, ensureUserRoot, notify],
  );

  const importLocalImagePack = useCallback(
    async (params: {
      title: string;
      author: string;
      format: 'manhwa' | 'manga';
      chapterNumber: string;
      chapterTitle: string;
      files: File[];
    }): Promise<Series> => {
      const sortedFiles = [...params.files].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {numeric: true}),
      );
      const seriesId = sanitizeFirestoreId(`local_${params.title.toLowerCase()}_${Date.now()}`);
      const chapterId = `${seriesId}_ch_${sanitizeFirestoreId(params.chapterNumber || '1')}`;
      const byteSize = sortedFiles.reduce((acc, f) => acc + f.size, 0);

      await saveLocalPack({
        id: chapterId,
        seriesId,
        title: params.title.trim(),
        author: params.author.trim() || 'Local Creator',
        format: params.format,
        genres: ['Local'],
        chapterNumber: params.chapterNumber.trim() || '1',
        chapterTitle: params.chapterTitle.trim() || `Chapter ${params.chapterNumber || '1'}`,
        blobs: sortedFiles,
        byteSize,
        createdAt: Date.now(),
      });

      const coverUrl = sortedFiles[0] ? URL.createObjectURL(sortedFiles[0]) : '';
      const series: Series = {
        id: seriesId,
        sourceId: 'local',
        title: params.title.trim(),
        author: params.author.trim() || 'Local Creator',
        format: params.format,
        status: 'completed',
        genres: ['Local'],
        coverUrl,
        synopsis: `Local offline pack (${sortedFiles.length} pages).`,
        chapterCount: 1,
        updatedAt: new Date().toISOString(),
      };

      await addOrUpdateLibrary(series, {
        shelf: 'reading',
        totalChapters: 1,
        totalPages: sortedFiles.length,
      });
      notify(`Imported "${series.title}" (${sortedFiles.length} pages) for offline reading.`, 'success');
      return series;
    },
    [addOrUpdateLibrary, notify],
  );

  const importComicArchive = useCallback(
    async (file: File): Promise<{series: Series; pack: LocalPackRecord}> => {
      const pack = await importComicArchiveFile(file);
      const coverUrl = pack.blobs[0] ? URL.createObjectURL(pack.blobs[0]) : '';
      const series: Series = {
        id: pack.seriesId,
        sourceId: 'local',
        title: pack.title,
        author: pack.author,
        format: pack.format,
        status: 'completed',
        genres: pack.genres,
        coverUrl,
        synopsis: `Imported CBZ/ZIP archive (${pack.blobs.length} pages).`,
        chapterCount: 1,
        updatedAt: new Date(pack.createdAt).toISOString(),
      };
      await addOrUpdateLibrary(series, {
        shelf: 'reading',
        totalChapters: Math.max(1, libraryRef.current[pack.seriesId]?.totalChapters ?? 1),
        totalPages: pack.blobs.length,
      });
      notify(
        `Imported "${pack.title}" Ch. ${pack.chapterNumber} (${pack.blobs.length} pages).`,
        'success',
      );
      return {series, pack};
    },
    [addOrUpdateLibrary, notify],
  );

  const bulkMarkChaptersRead = useCallback(
    async (
      series: Series,
      chapterIds: string[],
      markAsRead: boolean,
      totalChapters?: number,
    ) => {
      if (!chapterIds.length) return;
      const existing = libraryRef.current[series.id];
      const readSet = new Set(existing?.readChapterIds ?? []);
      for (const id of chapterIds) {
        if (markAsRead) readSet.add(id);
        else readSet.delete(id);
      }
      await addOrUpdateLibrary(series, {
        readChapterIds: Array.from(readSet).slice(-200),
        totalChapters: totalChapters ?? existing?.totalChapters ?? series.chapterCount ?? 0,
      });
    },
    [addOrUpdateLibrary],
  );

  const migrateLibrarySeries = useCallback(
    async (
      oldSeriesId: string,
      newSeries: Series,
      options?: {newChapters?: Chapter[]; keepOld?: boolean},
    ) => {
      const oldItem = libraryRef.current[oldSeriesId];
      const targetNum = parseFloat(oldItem?.lastChapterNumber || '0');
      const matchedReadIds: string[] = [];
      let matchedLastCh: Chapter | undefined;

      if (options?.newChapters?.length && !Number.isNaN(targetNum) && targetNum > 0) {
        for (const ch of options.newChapters) {
          const n = parseFloat(ch.number);
          if (!Number.isNaN(n) && n <= targetNum) {
            matchedReadIds.push(ch.id);
            if (!matchedLastCh || n > parseFloat(matchedLastCh.number || '0')) {
              matchedLastCh = ch;
            }
          }
        }
      }

      await addOrUpdateLibrary(newSeries, {
        shelf: oldItem?.shelf ?? 'reading',
        rating: oldItem?.rating ?? 0,
        isFavorite: oldItem?.isFavorite ?? false,
        notificationsEnabled: oldItem?.notificationsEnabled ?? true,
        lastChapterId: matchedLastCh?.id ?? '',
        lastChapterNumber: matchedLastCh?.number ?? oldItem?.lastChapterNumber ?? '',
        lastPage: 0,
        totalChapters: options?.newChapters?.length ?? newSeries.chapterCount ?? 0,
        readChapterIds: matchedReadIds.slice(-200),
      });

      // Carry over personal notes to migrated series
      const existingNote = getSeriesNote(oldSeriesId);
      if (existingNote && !getSeriesNote(newSeries.id)) {
        setSeriesNote(newSeries.id, existingNote);
      }

      if (!options?.keepOld && oldSeriesId !== newSeries.id && oldItem) {
        await removeFromLibrary(oldSeriesId);
      }
      notify(`Migrated "${newSeries.title}" to new source.`, 'success');
    },
    [addOrUpdateLibrary, removeFromLibrary, notify],
  );

  const importBackupLibrary = useCallback(
    async (
      mergedLibrary: Record<string, LibraryItem>,
      patchSettings?: Partial<ReaderSettings>,
    ) => {
      setLibrary(mergedLibrary);
      if (patchSettings) {
        await updateSettings(patchSettings);
      }
      if (user) {
        await Promise.all(
          Object.values(mergedLibrary)
            .slice(0, 100)
            .map((item) => syncLibraryEntryToCloud(user.uid, item).catch(() => {})),
        );
      }
    },
    [user, updateSettings, syncLibraryEntryToCloud],
  );

  const downloadChapter = useCallback(
    async (series: Series, chapter: Chapter, options?: {silent?: boolean}) => {
      if (downloadInFlightRef.current.has(chapter.id)) return;
      downloadInFlightRef.current.add(chapter.id);
      try {
        const adapter = resolveAdapter(series.sourceId, extensionsRef.current);
        const pageUrls = await adapter.getChapterPages(chapter.id, {
          dataSaver: settingsRef.current.dataSaver,
        });
        if (!pageUrls.length) throw new Error('Chapter has no downloadable pages.');
        setDownloadProgress((prev) => ({
          ...prev,
          [chapter.id]: {current: 0, total: pageUrls.length},
        }));

        const meta = await downloadChapterOffline({
          chapterId: chapter.id,
          seriesId: series.id,
          sourceId: series.sourceId,
          seriesTitle: series.title,
          seriesEnglishTitle: series.englishTitle,
          seriesOriginalTitle: series.originalTitle,
          coverUrl: series.coverUrl,
          author: series.author,
          format: series.format,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
          pageUrls,
          onProgress: (current, total) => {
            setDownloadProgress((prev) => ({...prev, [chapter.id]: {current, total}}));
          },
        });

        setOfflineChapters((prev) => ({...prev, [meta.chapterId]: meta}));
        if (!options?.silent) {
          notify(`Downloaded Ch. ${chapter.number} for offline reading.`, 'success');
        }
      } catch (err) {
        if (!options?.silent) {
          notify(err instanceof Error ? err.message : 'Download failed.', 'error');
        }
      } finally {
        downloadInFlightRef.current.delete(chapter.id);
        setDownloadProgress((prev) => {
          const next = {...prev};
          delete next[chapter.id];
          return next;
        });
      }
    },
    [notify],
  );

  const removeDownloadedChapter = useCallback(
    async (chapterId: string) => {
      await deleteOfflineChapter(chapterId);
      setOfflineChapters((prev) => {
        const next = {...prev};
        delete next[chapterId];
        return next;
      });
      notify('Removed offline download.');
    },
    [notify],
  );

  const clearOfflineDownloads = useCallback(async () => {
    await clearAllOfflineData();
    setOfflineChapters({});
    notify('Cleared all offline chapter downloads.');
  }, [notify]);

  const enablePushNotifications = useCallback(async () => {
    const isNative = isNativeAndroidNotificationSupported();
    const current = getNotificationStatus();
    if (isNative && current === 'denied') {
      openNativeNotificationSettings();
      notify('Opening Android notification settings for Mudai.');
      return;
    }
    const status = await requestNotificationPermission();
    setNotificationPermission(status);
    if (status === 'granted') {
      await updateSettings({notificationsEnabled: true});
      notify('Chapter release notifications enabled.', 'success');
    } else if (status === 'denied') {
      notify(
        isNative
          ? 'Notifications are disabled in Android app settings.'
          : 'Notifications are blocked in your site permissions.',
        'error',
      );
    } else {
      notify(
        isNative
          ? 'Unable to enable notifications on this device.'
          : 'Push notifications are not available on this device.',
        'error',
      );
    }
  }, [updateSettings, notify]);

  const checkForUpdates = useCallback(async (): Promise<number> => {
    const alertItems = Object.values(libraryRef.current).filter((item) => item.notificationsEnabled);
    let newlyFound = 0;

    for (const item of alertItems) {
      try {
        const adapter = resolveAdapter(item.sourceId, extensionsRef.current);
        const chapters = await adapter.getChapters(item.seriesId);
        const latest = [...chapters].sort((a, b) => {
          const na = parseFloat(a.number);
          const nb = parseFloat(b.number);
          if (!Number.isNaN(na) && !Number.isNaN(nb)) return nb - na;
          return b.number.localeCompare(a.number);
        })[0];
        if (!latest) continue;

        const updateId = `upd_${latest.id}`;
        const alreadyLogged = updates.some((u) => u.id === updateId);
        const alreadyRead = item.readChapterIds.includes(latest.id);

        if (!alreadyLogged && !alreadyRead) {
          newlyFound += 1;
          const entry: ReleaseNotification = {
            id: updateId,
            seriesId: item.seriesId,
            sourceId: item.sourceId,
            seriesTitle: item.title,
            coverUrl: item.coverUrl,
            chapterId: latest.id,
            chapterNumber: latest.number,
            chapterTitle: latest.title,
            publishedAt: latest.publishedAt,
            seen: false,
          };
          setUpdates((prev) => [entry, ...prev.filter((p) => p.id !== entry.id)].slice(0, 40));
          if (settingsRef.current.notificationsEnabled) {
            dispatchChapterNotification({
              seriesTitle: item.title,
              chapterNumber: latest.number,
              chapterTitle: latest.title,
            });
          }
        }
      } catch {
        // Skip unreachable sources
      }
    }

    if (newlyFound > 0) {
      notify(`Found ${newlyFound} new chapter ${newlyFound === 1 ? 'release' : 'releases'}.`, 'success');
    } else {
      notify('Library is up to date.');
    }
    return newlyFound;
  }, [updates, notify]);

  const markUpdateSeen = useCallback((id: string) => {
    setUpdates((prev) => prev.map((u) => (u.id === id ? {...u, seen: true} : u)));
  }, []);

  const markAllUpdatesSeen = useCallback(() => {
    setUpdates((prev) => prev.map((u) => ({...u, seen: true})));
  }, []);

  const resetLibraryAndStats = useCallback(async () => {
    const existingLibIds = Object.keys(libraryRef.current);
    const existingLogIds = logsRef.current.map((l) => l.id);

    setLibrary({});
    setReadingLogs([]);
    setUpdates([]);

    if (user) {
      await ensureUserRoot(user.uid);
      await Promise.all([
        ...existingLibIds.map((id) =>
          deleteDoc(doc(db, 'users', user.uid, 'library', sanitizeFirestoreId(id))).catch(() => {}),
        ),
        ...existingLogIds.map((id) =>
          deleteDoc(doc(db, 'users', user.uid, 'readingLogs', sanitizeFirestoreId(id))).catch(() => {}),
        ),
      ]);
    }
    notify('Library, reading hours, and streak have been reset.', 'success');
  }, [user, ensureUserRoot, notify]);

  const needsUsernameClaim = Boolean(user && userProfileLoaded && !profile.username);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authReady,
      userProfileLoaded,
      needsUsernameClaim,
      syncStatus,
      appleSetupNeeded,
      authProviderNotice,
      unauthorizedDomain,
      androidGoogleSetup,
      dismissAppleSetupNotice: () => setAppleSetupNeeded(false),
      dismissAuthProviderNotice: () => setAuthProviderNotice(null),
      dismissUnauthorizedDomain: () => setUnauthorizedDomain(null),
      dismissAndroidGoogleSetup: () => setAndroidGoogleSetup(null),
      signInWithGoogle,
      signInWithApple,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      signInAsGuest,
      signOutUser,
      deleteUserAccount,
      profile,
      updateProfile,
      checkUsernameAvailability,
      claimUsername,
      completeProfileOnboarding,
      setCookieSupporter,
      setAdFreeVip,
      redeemCookieCode,
      addCookies,
      spendCookies,
      friends,
      addFriendByUsername,
      addFriendDirect,
      removeFriend,
      library,
      readingLogs,
      extensions,
      extensionStores,
      storePackagesByStoreId,
      extensionUpdates,
      syncingStores,
      settings,
      updates,
      offlineChapters,
      downloadProgress,
      notificationPermission,
      toasts,
      notify,
      addOrUpdateLibrary,
      removeFromLibrary,
      toggleFavorite,
      toggleSeriesAlerts,
      setSeriesShelf,
      setSeriesRating,
      saveReadingProgress,
      recordReadingSession,
      updateSettings,
      toggleBlockScanlator,
      togglePreferScanlator,
      clearScanlatorFilters,
      toggleExtensionEnabled,
      toggleExtensionPinned,
      installStorePackage,
      installStorePackagesBatch,
      uninstallExtension,
      syncAllExtensionStores,
      updateExtension,
      updateAllExtensions,
      addExtensionStore,
      removeExtensionStore,
      addCustomExtension,
      removeCustomExtension,
      importLocalImagePack,
      importComicArchive,
      bulkMarkChaptersRead,
      migrateLibrarySeries,
      importBackupLibrary,
      downloadChapter,
      removeDownloadedChapter,
      clearOfflineDownloads,
      enablePushNotifications,
      checkForUpdates,
      markUpdateSeen,
      markAllUpdatesSeen,
      resetLibraryAndStats,
    }),
    [
      user,
      authReady,
      userProfileLoaded,
      needsUsernameClaim,
      syncStatus,
      appleSetupNeeded,
      authProviderNotice,
      unauthorizedDomain,
      androidGoogleSetup,
      signInWithGoogle,
      signInWithApple,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      signInAsGuest,
      signOutUser,
      deleteUserAccount,
      profile,
      updateProfile,
      checkUsernameAvailability,
      claimUsername,
      completeProfileOnboarding,
      setCookieSupporter,
      setAdFreeVip,
      redeemCookieCode,
      addCookies,
      spendCookies,
      friends,
      addFriendByUsername,
      addFriendDirect,
      removeFriend,
      library,
      readingLogs,
      extensions,
      extensionStores,
      storePackagesByStoreId,
      extensionUpdates,
      syncingStores,
      settings,
      updates,
      offlineChapters,
      downloadProgress,
      notificationPermission,
      toasts,
      notify,
      addOrUpdateLibrary,
      removeFromLibrary,
      toggleFavorite,
      toggleSeriesAlerts,
      setSeriesShelf,
      setSeriesRating,
      saveReadingProgress,
      recordReadingSession,
      updateSettings,
      toggleBlockScanlator,
      togglePreferScanlator,
      clearScanlatorFilters,
      toggleExtensionEnabled,
      toggleExtensionPinned,
      installStorePackage,
      installStorePackagesBatch,
      uninstallExtension,
      syncAllExtensionStores,
      updateExtension,
      updateAllExtensions,
      addExtensionStore,
      removeExtensionStore,
      addCustomExtension,
      removeCustomExtension,
      importLocalImagePack,
      importComicArchive,
      bulkMarkChaptersRead,
      migrateLibrarySeries,
      importBackupLibrary,
      downloadChapter,
      removeDownloadedChapter,
      clearOfflineDownloads,
      enablePushNotifications,
      checkForUpdates,
      markUpdateSeen,
      markAllUpdatesSeen,
      resetLibraryAndStats,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
