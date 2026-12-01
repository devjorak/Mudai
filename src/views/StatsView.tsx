import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  AtSign,
  Calendar,
  Camera,
  Check,
  Cloud,
  CloudOff,
  Cookie,
  Eye,
  EyeOff,
  Flame,
  HardDrive,
  Lock,
  LogOut,
  MessageCircle,
  Pencil,
  Play,
  Settings,
  Star,
  Trash2,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {PWAInstallButton} from '../components/PWAInstallButton';
import {SupportAndAppPanel} from '../components/SupportAndAppPanel';
import {useApp} from '../context/AppContext';
import {formatBytes} from '../services/offlineStore';
import {getDisplayTitle} from '../services/sourceRegistry';
import {
  USERNAME_MAX_LENGTH,
  getUsernameCooldownInfo,
  normalizeUsername,
  validateUsername,
} from '../services/supportService';
import type {LibraryItem, Series, ShelfType} from '../types/reader';

interface StatsViewProps {
  onSelectSeries: (series: Series) => void;
  onQuickResume: (item: LibraryItem) => void;
  onOpenDownloads?: () => void;
  onOpenAuth?: (forceUsername?: boolean) => void;
  onOpenShop?: (initialTab?: 'buy' | 'redeem') => void;
  onOpenChat?: () => void;
  onOpenSettings?: () => void;
}

const LOCAL_AVATAR_STORAGE_KEY = 'mudai_local_avatar_data_v1';

/**
 * Formats reading duration naturally:
 * e.g. "0 min", "45 min", "1 hour 30 min", "2 hours", "1 day 4 hours", "2 days"
 */
function formatReadingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return '0 min';
  const totalMins = Math.floor(safe / 60);
  if (totalMins < 1) return '< 1 min';
  if (totalMins < 60) return `${totalMins} min`;

  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;

  if (totalHours < 24) {
    const hrWord = totalHours === 1 ? 'hour' : 'hours';
    return remMins > 0 ? `${totalHours} ${hrWord} ${remMins} min` : `${totalHours} ${hrWord}`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  const dayWord = days === 1 ? 'day' : 'days';
  if (remHours === 0) return `${days} ${dayWord}`;
  const hrWord = remHours === 1 ? 'hour' : 'hours';
  return `${days} ${dayWord} ${remHours} ${hrWord}`;
}

interface StreakFlameTier {
  label: string;
  nextMilestone: string;
  colorClass: string;
  glowStyle: string;
  cardTint: string;
}

function getStreakFlameTier(days: number): StreakFlameTier {
  if (days >= 365) {
    return {
      label: 'Eternal Flame',
      nextMilestone: 'Max tier unlocked',
      colorClass: 'text-[#FEF08A] fill-[#FFFFFF]',
      glowStyle: 'drop-shadow(0 0 10px rgba(254,240,138,0.85)) drop-shadow(0 0 22px rgba(255,255,255,0.65))',
      cardTint: 'border-yellow-200/30',
    };
  }
  if (days >= 100) {
    return {
      label: 'Mythic Violet',
      nextMilestone: '365d solar flame',
      colorClass: 'text-purple-400 fill-fuchsia-400/75',
      glowStyle: 'drop-shadow(0 0 10px rgba(192,132,252,0.85)) drop-shadow(0 0 20px rgba(168,85,247,0.55))',
      cardTint: 'border-purple-400/30',
    };
  }
  if (days >= 30) {
    return {
      label: 'Blue Flame',
      nextMilestone: '100d violet flame',
      colorClass: 'text-sky-400 fill-cyan-300/70',
      glowStyle: 'drop-shadow(0 0 10px rgba(56,189,248,0.8)) drop-shadow(0 0 18px rgba(37,99,235,0.5))',
      cardTint: 'border-sky-400/25',
    };
  }
  if (days >= 7) {
    return {
      label: 'Crimson Blaze',
      nextMilestone: '30d blue flame',
      colorClass: 'text-red-500 fill-orange-400/75',
      glowStyle: 'drop-shadow(0 0 10px rgba(239,68,68,0.75)) drop-shadow(0 0 18px rgba(249,115,22,0.45))',
      cardTint: 'border-red-400/25',
    };
  }
  if (days >= 1) {
    return {
      label: 'Ember',
      nextMilestone: '7d crimson flame',
      colorClass: 'text-amber-400 fill-orange-400/70',
      glowStyle: 'drop-shadow(0 0 9px rgba(251,146,60,0.75))',
      cardTint: 'border-amber-400/20',
    };
  }
  return {
    label: 'Unlit',
    nextMilestone: 'Read today to ignite',
    colorClass: 'text-[#71717A]',
    glowStyle: 'none',
    cardTint: '',
  };
}

function formatBirthday(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
}

function getLast7Days(): Array<{dateKey: string; label: string}> {
  const days: Array<{dateKey: string; label: string}> = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(Date.now() - offset * 86400_000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const label = d.toLocaleDateString(undefined, {weekday: 'short'});
    days.push({dateKey: `${y}-${m}-${day}`, label});
  }
  return days;
}

function libraryItemToSeries(item: LibraryItem): Series {
  return {
    id: item.seriesId,
    sourceId: item.sourceId,
    title: item.title,
    englishTitle: item.englishTitle,
    originalTitle: item.originalTitle,
    author: item.author,
    format: item.format,
    status: item.shelf === 'completed' ? 'completed' : 'ongoing',
    genres: item.genres,
    coverUrl: item.coverUrl,
    synopsis: 'Saved in your personal Mudai reading list.',
    chapterCount: item.totalChapters,
    updatedAt: new Date(item.updatedAt).toISOString(),
  };
}

const AppleGlyph: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
);

const GoogleGlyph: React.FC<{className?: string}> = ({className = 'h-4 w-4'}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M21.805 10.023h-9.72v3.954h5.595c-.242 1.277-.972 2.36-2.07 3.084v2.562h3.344c1.957-1.802 3.084-4.456 3.084-7.612 0-.67-.062-1.324-.233-1.988z"
    />
    <path
      fill="currentColor"
      opacity="0.85"
      d="M12.085 22c2.795 0 5.14-.926 6.854-2.512l-3.344-2.562c-.927.622-2.113.992-3.51.992-2.702 0-4.99-1.825-5.808-4.28H2.825v2.642C4.53 19.662 8.03 22 12.085 22z"
    />
    <path
      fill="currentColor"
      opacity="0.7"
      d="M6.277 13.638a5.98 5.98 0 0 1 0-3.82V7.176H2.825a10.014 10.014 0 0 0 0 9.104l3.452-2.642z"
    />
    <path
      fill="currentColor"
      opacity="0.95"
      d="M12.085 5.995c1.522 0 2.887.523 3.963 1.55l2.97-2.97C17.22 2.9 14.88 2 12.085 2 8.03 2 4.53 4.338 2.825 7.176l3.452 2.642c.818-2.455 3.106-3.823 5.808-3.823z"
    />
  </svg>
);

export const StatsView: React.FC<StatsViewProps> = ({
  onSelectSeries,
  onQuickResume,
  onOpenDownloads,
  onOpenAuth,
  onOpenShop,
  onOpenChat,
  onOpenSettings,
}) => {
  const {
    user,
    syncStatus,
    appleSetupNeeded,
    dismissAppleSetupNotice,
    signInWithGoogle,
    signInWithApple,
    signOutUser,
    profile,
    updateProfile,
    checkUsernameAvailability,
    claimUsername,
    library,
    readingLogs,
    offlineChapters,
    settings,
    setSeriesRating,
    removeDownloadedChapter,
    clearOfflineDownloads,
    notify,
  } = useApp();

  const [editingProfile, setEditingProfile] = useState(false);
  const [publicPreview, setPublicPreview] = useState(false);
  const [listFilter, setListFilter] = useState<'all' | ShelfType>('all');

  // Local device avatar fallback when uploaded as image file (so we never exceed Firestore URL limits)
  const [localAvatarData, setLocalAvatarData] = useState<string>(() => {
    try {
      return localStorage.getItem(LOCAL_AVATAR_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Draft profile edit state
  const [draftName, setDraftName] = useState(profile.displayName);
  const [draftUsername, setDraftUsername] = useState(profile.username || '');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'current' | 'invalid'
  >('idle');
  const [usernameError, setUsernameError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [draftBio, setDraftBio] = useState(profile.bio);
  const [draftBirthday, setDraftBirthday] = useState(profile.birthday);
  const [draftAvatarUrl, setDraftAvatarUrl] = useState(profile.avatarUrl);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);

  const usernameCooldown = getUsernameCooldownInfo(
    profile.lastUsernameChange,
    Boolean(profile.username),
  );

  // Live debounced availability check for unique 3-15 char @username
  useEffect(() => {
    if (!editingProfile) return;
    const raw = draftUsername.trim();
    setUsernameError('');
    if (!raw) {
      setUsernameStatus('idle');
      return;
    }
    const validation = validateUsername(raw);
    if (!validation.ok) {
      setUsernameStatus('invalid');
      setUsernameError(validation.reason || 'Use 3–15 letters, numbers, or underscores.');
      return;
    }
    if (validation.normalized === normalizeUsername(profile.username || '')) {
      setUsernameStatus('current');
      return;
    }

    setUsernameStatus('checking');
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkUsernameAvailability(validation.normalized).then((status) => {
        if (!cancelled) setUsernameStatus(status);
      });
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [draftUsername, editingProfile, profile.username, checkUsernameAvailability]);

  const displayAvatar = localAvatarData || profile.avatarUrl || user?.photoURL || '';
  const libraryItems = useMemo(() => Object.values(library), [library]);

  const offlineList = useMemo(
    () => Object.values(offlineChapters).sort((a, b) => b.downloadedAt - a.downloadedAt),
    [offlineChapters],
  );
  const totalOfflineBytes = useMemo(
    () => offlineList.reduce((acc, item) => acc + item.byteSize, 0),
    [offlineList],
  );

  // Aggregate reading hours per series for the Reading Hours Leaderboard
  const hoursBySeries = useMemo(() => {
    const map = new Map<
      string,
      {
        seriesId: string;
        seriesTitle: string;
        format: 'manhwa' | 'manga';
        secondsSpent: number;
        chaptersRead: number;
        pagesRead: number;
      }
    >();

    for (const log of readingLogs) {
      const prev = map.get(log.seriesId);
      if (prev) {
        prev.secondsSpent += log.secondsSpent;
        prev.chaptersRead += log.chaptersRead;
        prev.pagesRead += log.pagesRead;
      } else {
        map.set(log.seriesId, {
          seriesId: log.seriesId,
          seriesTitle: log.seriesTitle,
          format: log.format,
          secondsSpent: log.secondsSpent,
          chaptersRead: log.chaptersRead,
          pagesRead: log.pagesRead,
        });
      }
    }
    return map;
  }, [readingLogs]);

  const leaderboard = useMemo(() => {
    const rows = Array.from(hoursBySeries.values())
      .map((entry) => {
        const lib = library[entry.seriesId];
        return {
          ...entry,
          displayTitle: lib
            ? getDisplayTitle(lib, settings.preferEnglishTitles)
            : entry.seriesTitle,
          coverUrl: lib?.coverUrl || '',
          author: lib?.author || '',
          rating: lib?.rating ?? 0,
          lastChapterNumber: lib?.lastChapterNumber || '',
          libraryItem: lib ?? null,
        };
      })
      .sort((a, b) => b.secondsSpent - a.secondsSpent);

    const topSeconds = Math.max(60, rows[0]?.secondsSpent ?? 60);
    return rows.map((row, idx) => ({
      ...row,
      rank: idx + 1,
      pct: Math.max(8, Math.round((row.secondsSpent / topSeconds) * 100)),
    }));
  }, [hoursBySeries, library, settings.preferEnglishTitles]);

  const metrics = useMemo(() => {
    const totalChapters = readingLogs.reduce((sum, l) => sum + l.chaptersRead, 0);
    const totalPages = readingLogs.reduce((sum, l) => sum + l.pagesRead, 0);
    const totalSeconds = readingLogs.reduce((sum, l) => sum + l.secondsSpent, 0);

    const rated = libraryItems.filter((i) => (i.rating ?? 0) > 0);
    const meanScore =
      rated.length > 0
        ? (rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length).toFixed(1)
        : '—';

    const activeDates = new Set(
      readingLogs.filter((l) => l.pagesRead > 0 || l.chaptersRead > 0 || l.secondsSpent > 0).map((l) => l.dateKey),
    );
    let streak = 0;
    for (let offset = 0; offset < 400; offset++) {
      const d = new Date(Date.now() - offset * 86400_000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate(),
      ).padStart(2, '0')}`;
      if (activeDates.has(key)) {
        streak += 1;
      } else if (offset > 0) {
        break;
      }
    }

    return {totalChapters, totalPages, totalSeconds, streak, meanScore};
  }, [readingLogs, libraryItems]);

  const weeklyBars = useMemo(() => {
    const days = getLast7Days();
    const byDate = new Map<string, number>();
    for (const log of readingLogs) {
      byDate.set(log.dateKey, (byDate.get(log.dateKey) ?? 0) + log.secondsSpent);
    }
    const items = days.map((d) => ({
      ...d,
      hours: Number(((byDate.get(d.dateKey) ?? 0) / 3600).toFixed(1)),
      seconds: byDate.get(d.dateKey) ?? 0,
    }));
    const maxSec = Math.max(1800, ...items.map((i) => i.seconds));
    return {items, maxSec};
  }, [readingLogs]);

  const topGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of libraryItems) {
      for (const g of item.genres) {
        counts.set(g, (counts.get(g) ?? 0) + 1);
      }
    }
    for (const log of readingLogs) {
      counts.set(log.primaryGenre, (counts.get(log.primaryGenre) ?? 0) + Math.max(1, log.chaptersRead));
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const maxVal = sorted[0]?.[1] ?? 1;
    return sorted.map(([name, count]) => ({
      name,
      count,
      pct: Math.round((count / maxVal) * 100),
    }));
  }, [libraryItems, readingLogs]);

  const filteredReadList = useMemo(() => {
    return libraryItems
      .filter((item) => (listFilter === 'all' ? true : item.shelf === listFilter))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [libraryItems, listFilter]);

  const openEditor = () => {
    setDraftName(profile.displayName);
    setDraftUsername(profile.username || '');
    setUsernameError('');
    setUsernameStatus(profile.username ? 'current' : 'idle');
    setDraftBio(profile.bio);
    setDraftBirthday(profile.birthday);
    setDraftAvatarUrl(profile.avatarUrl);
    setEditingProfile(true);
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Please pick an image file.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        try {
          localStorage.setItem(LOCAL_AVATAR_STORAGE_KEY, dataUrl);
          setLocalAvatarData(dataUrl);
          notify('Profile photo updated.', 'success');
        } catch {
          notify('Unable to store local photo.', 'error');
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setUsernameError('');
    try {
      const cleanDraftHandle = normalizeUsername(draftUsername);
      const currentHandle = normalizeUsername(profile.username || '');

      if (cleanDraftHandle !== currentHandle) {
        const res = await claimUsername(cleanDraftHandle);
        if (!res.ok) {
          setUsernameError(res.message);
          setSavingProfile(false);
          return;
        }
      }

      if (draftAvatarUrl.trim() && draftAvatarUrl.trim() !== profile.avatarUrl) {
        // Clear local override if user explicitly sets a remote URL
        localStorage.removeItem(LOCAL_AVATAR_STORAGE_KEY);
        setLocalAvatarData('');
      }
      await updateProfile({
        displayName: draftName.trim() || 'Reader',
        bio: draftBio.trim(),
        birthday: draftBirthday,
        avatarUrl: draftAvatarUrl.trim(),
      });
      setEditingProfile(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const showProfileDetails = !(profile.hideProfile && publicPreview);
  const showStatsSection = !(profile.hideStats && publicPreview);
  const showReadListSection = !(profile.hideReadList && publicPreview);
  const anyHidden = profile.hideProfile || profile.hideStats || profile.hideReadList;

  return (
    <div className="space-y-8">
      {/* 1. MyAnimeList-Style Simple Profile & Cloud Sync (Google + Apple / iCloud) */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          {/* Avatar + Identity */}
          <div className="flex items-start gap-4 min-w-0">
            <div className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-black/45 shadow-lg">
              {displayAvatar && showProfileDetails ? (
                <img
                  src={displayAvatar}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-[#64748B]">
                  <UserIcon className="h-7 w-7" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="truncate text-xl font-bold tracking-tight text-[#F5F7FA]">
                  {showProfileDetails ? profile.displayName : 'Private Reader'}
                </h2>
                {showProfileDetails && profile.username ? (
                  <span className="font-mono text-xs font-semibold liquid-text-shimmer-silver">
                    @{profile.username}
                  </span>
                ) : showProfileDetails ? (
                  <button
                    type="button"
                    onClick={openEditor}
                    className="inline-flex items-center gap-1 font-mono text-xs text-[#71717A] hover:text-white transition-colors"
                  >
                    <AtSign className="h-3 w-3" />
                    <span>claim username</span>
                  </button>
                ) : null}
                {user ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#E4E4E7]">
                    <Cloud className="h-3.5 w-3.5" />
                    {syncStatus === 'synced' ? 'Synced' : 'Syncing'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#71717A]">
                    <CloudOff className="h-3.5 w-3.5" />
                    Local
                  </span>
                )}
                {(profile.isAdFree || profile.cookieSupporter) && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold">
                    <Cookie className="h-3.5 w-3.5 text-amber-400 liquid-icon-glow-gold" />
                    <span className="liquid-text-shimmer-gold">Cookie Supporter</span>
                  </span>
                )}
              </div>

              {showProfileDetails ? (
                <>
                  <p className="mt-1 text-sm text-[#CBD5E1] leading-relaxed">
                    {profile.bio || 'No bio added yet.'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                    {profile.birthday && (
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>{formatBirthday(profile.birthday)}</span>
                      </span>
                    )}
                    <span className="font-mono tabular-nums">
                      {libraryItems.length} titles · Mean {metrics.meanScore}
                    </span>
                  </div>
                </>
              ) : (
                <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                  <Lock className="h-3.5 w-3.5" />
                  Profile bio, photo, and birthday are hidden.
                </p>
              )}
            </div>
          </div>

          {/* Profile Action Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenChat && (
              <motion.button
                type="button"
                whileHover={{scale: 1.02}}
                whileTap={{scale: 0.96}}
                onClick={onOpenChat}
                className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#F5F7FA] hover:bg-white/[0.09] transition-colors whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#E4E4E7]" />
                <span>Reader Chat</span>
              </motion.button>
            )}

            {anyHidden && (
              <button
                type="button"
                onClick={() => setPublicPreview((v) => !v)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  publicPreview
                    ? 'border border-white/25 bg-white/14 text-white'
                    : 'liquid-glass-subtle text-[#D4D4D8] hover:text-white'
                }`}
              >
                {publicPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{publicPreview ? 'Hidden View' : 'Preview Hidden'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => (editingProfile ? setEditingProfile(false) : openEditor())}
              className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#F5F7FA] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{editingProfile ? 'Close Edit' : 'Edit & Privacy'}</span>
            </button>
          </div>
        </div>

        {/* Cloud Sign-In Bar (Email/Password, Anonymous Guest, Google, Apple / iCloud) */}
        <div className="flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[#A1A1AA]">
            {user
              ? `Signed in as ${user.isAnonymous ? 'Anonymous Guest' : user.email || user.displayName || 'Cloud Account'} — cookies, chat, and bookmarks synced.`
              : 'Sign in with Email, Anonymous Guest, Apple / iCloud, or Google to sync your profile, cookies, and Reader Chat.'}
          </p>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenShop && (
              <button
                type="button"
                onClick={() => onOpenShop('buy')}
                className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-amber-400/25 px-3.5 text-xs font-semibold hover:bg-amber-400/10 transition-colors whitespace-nowrap"
              >
                <Cookie className="h-3.5 w-3.5 text-amber-400 liquid-icon-glow-gold" />
                <span className="liquid-text-shimmer-gold">
                  {profile.isAdFree || profile.cookieSupporter ? 'Cookie Supporter' : 'Cookie'}
                </span>
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Settings</span>
              </button>
            )}
            <PWAInstallButton compact />
            {user ? (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-2 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <>
                {onOpenAuth && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth(false)}
                    className="liquid-glass-accent inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                  >
                    <span>Email / Guest Sign In</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signInWithApple()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#F7F6F2] px-4 text-xs font-semibold text-[#0F1117] hover:bg-white transition-all active:scale-[0.98] whitespace-nowrap shadow-md"
                >
                  <AppleGlyph className="h-4 w-4" />
                  <span>Apple / iCloud</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                >
                  <GoogleGlyph className="h-3.5 w-3.5" />
                  <span>Google</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Inline Firebase Console guide if Apple Sign-In isn't toggled on yet */}
        {appleSetupNeeded && (
          <div className="liquid-glass-subtle flex items-start justify-between gap-3 rounded-2xl border-white/18 px-4 py-3 text-xs text-[#D4D4D8]">
            <p className="leading-relaxed">
              <strong className="font-semibold text-white">One-time Firebase Console step:</strong> Open your Firebase project → <span className="font-mono text-white">Authentication → Sign-in method → Apple</span> and enable it to activate iCloud login. Google Sign-In works immediately.
            </p>
            <button
              type="button"
              onClick={dismissAppleSetupNotice}
              aria-label="Dismiss notice"
              className="p-1 text-[#A1A1AA] hover:text-white shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Inline Profile Editor & Privacy Controls */}
        <AnimatePresence initial={false}>
          {editingProfile && (
            <motion.form
              initial={{height: 0, opacity: 0}}
              animate={{height: 'auto', opacity: 1}}
              exit={{height: 0, opacity: 0}}
              transition={{duration: 0.25, ease: [0.22, 1, 0.36, 1]}}
              onSubmit={(e) => void handleSaveProfile(e)}
              className="overflow-hidden border-t border-white/10 pt-5 space-y-5"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="liquid-glass-subtle min-h-[44px] w-full rounded-xl px-3.5 text-sm text-[#F4F4F5] focus:border-white/30 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-xs font-medium text-[#A1A1AA]">
                      Unique Username
                    </label>
                    {usernameStatus === 'checking' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">Checking...</span>
                    )}
                    {usernameStatus === 'available' && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-white">
                        <Check className="h-3 w-3" /> Available
                      </span>
                    )}
                    {usernameStatus === 'current' && (
                      <span className="font-mono text-[11px] text-[#D4D4D8]">Yours</span>
                    )}
                    {usernameStatus === 'taken' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">Taken</span>
                    )}
                    {usernameStatus === 'invalid' && (
                      <span className="font-mono text-[11px] text-[#A1A1AA]">3–15 a-z, 0-9, _</span>
                    )}
                  </div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-[#71717A]">
                      @
                    </span>
                    <input
                      type="text"
                      maxLength={USERNAME_MAX_LENGTH}
                      disabled={!usernameCooldown.canChange}
                      value={draftUsername}
                      onChange={(e) =>
                        setDraftUsername(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9_]/g, '')
                            .slice(0, USERNAME_MAX_LENGTH),
                        )
                      }
                      placeholder="example"
                      className="liquid-glass-subtle min-h-[44px] w-full rounded-xl pl-8 pr-3.5 font-mono text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none disabled:opacity-55"
                    />
                  </div>
                  {!usernameCooldown.canChange && (
                    <p className="mt-1 font-mono text-[10px] text-[#A1A1AA]">
                      7-day name change cooldown ({usernameCooldown.label})
                    </p>
                  )}
                  {usernameError && (
                    <p className="mt-1 text-[11px] text-[#D4D4D8]">{usernameError}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                    Birthday
                  </label>
                  <input
                    type="date"
                    value={draftBirthday}
                    onChange={(e) => setDraftBirthday(e.target.value)}
                    className="liquid-glass-subtle min-h-[44px] w-full rounded-xl px-3.5 text-sm text-[#F4F4F5] focus:border-white/30 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">Bio</label>
                <textarea
                  rows={2}
                  maxLength={280}
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  placeholder="Write a short bio about your favorite genres or manhwa..."
                  className="liquid-glass-subtle w-full rounded-xl px-3.5 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                    Profile Picture URL (or upload from device)
                  </label>
                  <input
                    type="url"
                    value={draftAvatarUrl}
                    onChange={(e) => setDraftAvatarUrl(e.target.value)}
                    placeholder="https://..."
                    className="liquid-glass-subtle min-h-[44px] w-full rounded-xl px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                  />
                </div>
                <div>
                  <input
                    ref={avatarFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => avatarFileRef.current?.click()}
                    className="liquid-glass-subtle inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap"
                  >
                    <Camera className="h-4 w-4 text-[#D4D4D8]" />
                    <span>Upload Photo</span>
                  </button>
                </div>
              </div>

              {/* Privacy Controls (Hide Profile / Stats / Read List) */}
              <div className="liquid-glass-subtle rounded-2xl p-4 space-y-3">
                <p className="text-xs font-semibold text-[#F5F7FA]">Privacy &amp; Visibility</p>
                {(
                  [
                    {
                      key: 'hideProfile',
                      label: 'Hide profile bio, photo & birthday',
                      value: profile.hideProfile,
                    },
                    {
                      key: 'hideStats',
                      label: 'Hide reading hours & leaderboard',
                      value: profile.hideStats,
                    },
                    {
                      key: 'hideReadList',
                      label: 'Hide what I have read list',
                      value: profile.hideReadList,
                    },
                  ] as const
                ).map((toggle) => (
                  <div key={toggle.key} className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#CBD5E1]">{toggle.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={toggle.value}
                      onClick={() => {
                        const nextVal = !toggle.value;
                        void updateProfile({[toggle.key]: nextVal});
                        if (nextVal) setPublicPreview(true);
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        toggle.value ? 'liquid-prism-fill' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          toggle.value ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProfile(false)}
                  className="min-h-[42px] rounded-xl px-4 text-xs font-medium text-[#94A3B8] hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || usernameStatus === 'taken' || usernameStatus === 'invalid'}
                  className="liquid-glass-accent min-h-[42px] rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-50 transition-all active:scale-[0.98]"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </section>

      {/* 2. Reading Statistics & Hours Leaderboard */}
      {!showStatsSection ? (
        <section className="liquid-glass rounded-3xl px-6 py-10 text-center">
          <Lock className="mx-auto h-5 w-5 text-[#64748B]" />
          <p className="mt-2.5 text-sm font-semibold text-[#F5F7FA]">
            Reading statistics &amp; hours leaderboard are hidden
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            You enabled privacy mode for your stats. Switch back to owner view anytime.
          </p>
          <button
            type="button"
            onClick={() => setPublicPreview(false)}
            className="liquid-glass-subtle mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-[#F5F7FA] hover:bg-white/[0.08]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Show My Stats</span>
          </button>
        </section>
      ) : (
        <>
          {/* Hero KPI Strip led by Human-Friendly Reading Time & Progressive Colored Streak Flame */}
          {(() => {
            const flame = getStreakFlameTier(metrics.streak);
            return (
              <section aria-label="Reading KPIs" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <motion.div
                  initial={{opacity: 0, y: 10, scale: 0.97}}
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: {type: 'spring', stiffness: 380, damping: 28, delay: 0.02},
                  }}
                  whileHover={{y: -3}}
                  transition={{type: 'spring', stiffness: 440, damping: 28}}
                  className="liquid-hover-group liquid-glass-interactive border-white/22 bg-gradient-to-br from-white/[0.09] via-white/[0.03] to-transparent rounded-2xl p-4 sm:p-5"
                >
                  <p className="text-xs text-[#E4E4E7]">Time Reading</p>
                  <p className="liquid-hover-glow mt-2 font-mono text-xl sm:text-2xl font-semibold text-[#F4F4F5] tabular-nums leading-snug">
                    {formatReadingDuration(metrics.totalSeconds)}
                  </p>
                </motion.div>

                <motion.div
                  initial={{opacity: 0, y: 10, scale: 0.97}}
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: {type: 'spring', stiffness: 380, damping: 28, delay: 0.05},
                  }}
                  whileHover={{y: -3}}
                  transition={{type: 'spring', stiffness: 440, damping: 28}}
                  className="liquid-hover-group liquid-glass-interactive rounded-2xl p-4 sm:p-5"
                >
                  <p className="text-xs text-[#A1A1AA]">Chapters Read</p>
                  <p className="liquid-hover-glow mt-2 font-mono text-2xl sm:text-3xl font-semibold text-[#F4F4F5] tabular-nums">
                    {metrics.totalChapters}
                  </p>
                </motion.div>

                <motion.div
                  initial={{opacity: 0, y: 10, scale: 0.97}}
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: {type: 'spring', stiffness: 380, damping: 28, delay: 0.08},
                  }}
                  whileHover={{y: -3}}
                  transition={{type: 'spring', stiffness: 440, damping: 28}}
                  className="liquid-hover-group liquid-glass-interactive rounded-2xl p-4 sm:p-5"
                >
                  <p className="text-xs text-[#A1A1AA]">Mean Score</p>
                  <p className="liquid-hover-glow mt-2 font-mono text-2xl sm:text-3xl font-semibold text-[#F4F4F5] tabular-nums">
                    {metrics.meanScore}
                  </p>
                </motion.div>

                <motion.div
                  initial={{opacity: 0, y: 10, scale: 0.97}}
                  animate={{
                    opacity: 1,
                    y: 0,
                    scale: 1,
                    transition: {type: 'spring', stiffness: 380, damping: 28, delay: 0.11},
                  }}
                  whileHover={{y: -3}}
                  transition={{type: 'spring', stiffness: 440, damping: 28}}
                  className={`liquid-hover-group liquid-glass-interactive rounded-2xl p-4 sm:p-5 ${flame.cardTint}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-xs text-[#A1A1AA]">Day Streak</p>
                    <span className="font-mono text-[10px] text-[#71717A]">{flame.label}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Flame
                      className={`h-6 w-6 shrink-0 ${flame.colorClass} ${
                        metrics.streak > 0 ? 'streak-flame-animated' : ''
                      }`}
                      style={{filter: flame.glowStyle}}
                    />
                    <p
                      className={`${
                        metrics.streak > 0 ? 'liquid-hover-glow-gold' : 'liquid-hover-glow'
                      } font-mono text-2xl sm:text-3xl font-semibold text-[#F4F4F5] tabular-nums`}
                    >
                      {metrics.streak} {metrics.streak === 1 ? 'day' : 'days'}
                    </p>
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-[#71717A] truncate">
                    {flame.nextMilestone}
                  </p>
                </motion.div>
              </section>
            );
          })()}

          {/* Reading Hours Leaderboard (Ranked with Cover Pictures & Reading Time per Title) */}
          <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-[#E4E4E7]" />
                  <span>Reading Time Leaderboard</span>
                </h3>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Ranked by total time spent reading each manhwa and manga — tap any title to read.
                </p>
              </div>
              <span className="font-mono text-xs text-[#D4D4D8] tabular-nums whitespace-nowrap">
                {formatReadingDuration(metrics.totalSeconds)} total
              </span>
            </div>

            {leaderboard.length === 0 ? (
              <p className="py-6 text-sm text-[#71717A]">
                Open any chapter to start tracking your reading hours leaderboard.
              </p>
            ) : (
              <div className="divide-y divide-white/8">
                {leaderboard.map((row) => (
                  <div
                    key={row.seriesId}
                    className="liquid-hover-group flex items-center gap-3.5 py-3.5 first:pt-1 last:pb-1"
                  >
                    {/* Rank Number */}
                    <span
                      className={`w-7 shrink-0 text-center font-mono text-sm font-bold tabular-nums ${
                        row.rank === 1
                          ? 'text-white'
                          : row.rank === 2
                            ? 'text-[#D4D4D8]'
                            : 'text-[#71717A]'
                      }`}
                    >
                      {String(row.rank).padStart(2, '0')}
                    </span>

                    {/* Manhwa / Manga Cover Art */}
                    <button
                      type="button"
                      onClick={() => {
                        if (row.libraryItem) onSelectSeries(libraryItemToSeries(row.libraryItem));
                      }}
                      className="h-16 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#0A0A0C]"
                    >
                      <CoverImage
                        src={row.coverUrl}
                        alt={row.displayTitle}
                        className="h-full w-full"
                      />
                    </button>

                    {/* Title + Hours Bar */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (row.libraryItem) onSelectSeries(libraryItemToSeries(row.libraryItem));
                          }}
                          className="liquid-hover-glow truncate text-left text-sm font-semibold text-[#F4F4F5] transition-colors"
                        >
                          {row.displayTitle}
                        </button>
                        <span className="liquid-hover-glow shrink-0 font-mono text-xs sm:text-sm font-semibold text-[#F4F4F5] tabular-nums">
                          {formatReadingDuration(row.secondsSpent)}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-[#A1A1AA]">
                        {row.format === 'manhwa' ? 'Manhwa' : 'Manga'} · {row.chaptersRead} ch ·{' '}
                        {row.pagesRead} pages
                        {row.rating > 0 ? ` · ★ ${row.rating}/10` : ''}
                      </p>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                        <div
                          className={`liquid-prism-fill h-full rounded-full transition-all duration-300 ${
                            row.rank === 1 ? 'opacity-100' : 'opacity-85'
                          }`}
                          style={{width: `${row.pct}%`}}
                        />
                      </div>
                    </div>

                    {/* Direct Resume / Read Button */}
                    {row.libraryItem && (
                      <button
                        type="button"
                        onClick={() => onQuickResume(row.libraryItem!)}
                        aria-label={`Continue reading ${row.seriesTitle}`}
                        className="liquid-glass-subtle flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#E4E4E7] hover:bg-white hover:text-black hover:border-white transition-colors"
                      >
                        <Play className="h-4 w-4 fill-current" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Weekly Hours Chart & Top Genres */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="liquid-glass rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h3 className="text-base font-semibold text-[#F5F7FA]">Weekly Reading Hours</h3>
                  <p className="text-xs text-[#94A3B8]">Hours logged over the last 7 days</p>
                </div>
                <span className="font-mono text-xs text-[#64748B] tabular-nums">
                  {formatReadingDuration(weeklyBars.items.reduce((s, i) => s + i.seconds, 0))}
                </span>
              </div>

              <div className="grid grid-cols-7 items-end gap-2.5 h-40 pt-4">
                {weeklyBars.items.map((bar) => {
                  const heightPct = Math.max(6, Math.round((bar.seconds / weeklyBars.maxSec) * 100));
                  return (
                    <div key={bar.dateKey} className="flex h-full flex-col items-center justify-end gap-2">
                      <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                        {bar.hours > 0 ? `${bar.hours}h` : ''}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-lg transition-all duration-300 ${
                            bar.seconds > 0 ? 'liquid-prism-fill-vertical' : 'bg-white/8'
                          }`}
                          style={{height: `${heightPct}%`}}
                        />
                      </div>
                      <span className="text-[11px] text-[#64748B]">{bar.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
              <div>
                <h3 className="text-base font-semibold text-[#F5F7FA]">Top Genres</h3>
                <p className="text-xs text-[#94A3B8]">Most read genres across your library</p>
              </div>

              {topGenres.length === 0 ? (
                <p className="text-sm text-[#64748B]">Start reading titles to generate genre insights.</p>
              ) : (
                <div className="space-y-3.5">
                  {topGenres.map((genre) => (
                    <div key={genre.name}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-[#F5F7FA]">{genre.name}</span>
                        <span className="font-mono text-[#94A3B8] tabular-nums">{genre.count}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                        <div
                          className="liquid-prism-fill h-full rounded-full"
                          style={{width: `${genre.pct}%`}}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* 3. MyAnimeList-Style Read List (Rate & Read Directly) */}
      {!showReadListSection ? (
        <section className="liquid-glass rounded-3xl px-6 py-8 text-center">
          <Lock className="mx-auto h-5 w-5 text-[#64748B]" />
          <p className="mt-2 text-sm font-semibold text-[#F5F7FA]">Read list is hidden</p>
          <button
            type="button"
            onClick={() => setPublicPreview(false)}
            className="liquid-glass-subtle mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F5F7FA]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Show Read List</span>
          </button>
        </section>
      ) : (
        <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#F5F7FA]">My Read List</h3>
              <p className="text-xs text-[#94A3B8]">
                Track scores, chapters, and hours — and jump directly into any chapter.
              </p>
            </div>

            <div className="liquid-segment-track inline-flex items-center gap-0.5 rounded-full p-[3px] overflow-x-auto no-scrollbar">
              {(
                [
                  ['all', 'All'],
                  ['reading', 'Reading'],
                  ['completed', 'Completed'],
                  ['plan_to_read', 'Plan'],
                ] as const
              ).map(([val, label]) => {
                const active = listFilter === val;
                return (
                  <motion.button
                    key={val}
                    type="button"
                    whileTap={{scale: 0.96}}
                    onClick={() => setListFilter(val)}
                    className={`relative min-h-[34px] rounded-full px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active ? 'font-semibold text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="readlist-filter-pill"
                        transition={{type: 'spring', stiffness: 460, damping: 34, mass: 0.72}}
                        className="liquid-segment-thumb inset-0 rounded-full"
                      />
                    )}
                    <span className={`relative z-10 ${active ? 'liquid-segment-label-active' : ''}`}>
                      {label}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {filteredReadList.length === 0 ? (
            <p className="py-6 text-sm text-[#64748B]">No titles in this list yet.</p>
          ) : (
            <div className="divide-y divide-white/8">
              {filteredReadList.map((item) => {
                const hrs = hoursBySeries.get(item.seriesId)?.secondsSpent ?? 0;
                const seriesObj = libraryItemToSeries(item);

                return (
                  <div
                    key={item.seriesId}
                    className="liquid-hover-group flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectSeries(seriesObj)}
                        className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#12151E]"
                      >
                        <CoverImage
                          src={item.coverUrl}
                          alt={getDisplayTitle(item, settings.preferEnglishTitles)}
                          className="h-full w-full"
                        />
                      </button>

                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectSeries(seriesObj)}
                          className="liquid-hover-glow truncate block max-w-full text-left text-sm font-semibold text-[#F4F4F5]"
                        >
                          {getDisplayTitle(item, settings.preferEnglishTitles)}
                        </button>
                        <p className="mt-0.5 truncate text-xs text-[#A1A1AA] font-mono tabular-nums">
                          {item.lastChapterNumber ? `Ch. ${item.lastChapterNumber}` : 'Not started'}
                          {item.totalChapters > 0 ? `/${item.totalChapters}` : ''}
                          {hrs > 0 ? ` · ${formatReadingDuration(hrs)}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="liquid-glass-subtle inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs">
                        <Star
                          className={`h-3.5 w-3.5 ${
                            (item.rating ?? 0) > 0
                              ? 'text-white fill-white'
                              : 'text-[#71717A]'
                          }`}
                        />
                        <select
                          aria-label={`Score for ${item.title}`}
                          value={item.rating ?? 0}
                          onChange={(e) => void setSeriesRating(seriesObj, Number(e.target.value))}
                          className="bg-transparent font-mono text-xs text-[#F5F7FA] focus:outline-none cursor-pointer"
                        >
                          <option value={0} className="bg-[#0B0D12]">—</option>
                          {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n} className="bg-[#0B0D12]">
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>

                      <button
                        type="button"
                        onClick={() => onQuickResume(item)}
                        className="liquid-glass-accent inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>Read</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 4. Offline Downloads — Placed Cleanly BELOW Stats */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-[#E4E4E7]" />
              <span>Offline Downloads</span>
            </h3>
            <p className="text-xs text-[#A1A1AA] font-mono tabular-nums mt-0.5">
              {offlineList.length} {offlineList.length === 1 ? 'chapter' : 'chapters'} ·{' '}
              {formatBytes(totalOfflineBytes)} stored on this device
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenDownloads && (
              <button
                type="button"
                onClick={onOpenDownloads}
                className="liquid-glass-subtle min-h-[38px] rounded-xl px-3 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors whitespace-nowrap"
              >
                Open Tab
              </button>
            )}
            {offlineList.length > 0 && (
              <button
                type="button"
                onClick={() => void clearOfflineDownloads()}
                className="liquid-glass-subtle min-h-[38px] rounded-xl px-3 text-xs font-medium text-[#D4D4D8] hover:bg-white/12 hover:text-white transition-colors whitespace-nowrap"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {offlineList.length === 0 ? (
          <p className="text-sm text-[#71717A] py-2">
            No chapters downloaded yet. Tap the download icon on any chapter list to read completely offline.
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto divide-y divide-white/8 pr-1">
            {offlineList.map((ch) => (
              <div key={ch.chapterId} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#F4F4F5]">
                    {getDisplayTitle(
                      {
                        title: ch.seriesTitle,
                        englishTitle: ch.seriesEnglishTitle,
                        originalTitle: ch.seriesOriginalTitle,
                      },
                      settings.preferEnglishTitles,
                    )}
                  </p>
                  <p className="font-mono text-xs text-[#71717A] tabular-nums">
                    Ch. {ch.chapterNumber} · {ch.pageCount} pages · {formatBytes(ch.byteSize)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void removeDownloadedChapter(ch.chapterId)}
                  aria-label={`Delete downloaded chapter ${ch.chapterNumber}`}
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Support Mudai (Firebase Tiered Daily Ads + Warm Buy Me a Cookie) & Downloadable App Updates */}
      <SupportAndAppPanel
        onOpenShop={onOpenShop}
        onOpenAuth={onOpenAuth ? () => onOpenAuth(false) : undefined}
      />
    </div>
  );
};
