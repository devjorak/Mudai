import React, {useMemo, useState} from 'react';
import {
  ArrowUpCircle,
  Bell,
  BellOff,
  BellRing,
  BookOpen,
  CalendarClock,
  CheckCheck,
  FileText,
  Layers,
  Play,
  RefreshCw,
} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {useAppUpdate} from '../hooks/usePWAInstall';
import {
  formatReleasePredictionLabel,
  getAllCachedCadences,
} from '../services/readerEnhancements';
import {getDisplayTitle} from '../services/sourceRegistry';
import type {ReleaseNotification, Series} from '../types/reader';

interface UpdatesViewProps {
  onOpenRelease: (release: ReleaseNotification) => void;
  onOpenSources?: () => void;
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hrs = Math.max(1, Math.floor(diffMs / 3600_000));
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

export const UpdatesView: React.FC<UpdatesViewProps> = ({onOpenRelease, onOpenSources}) => {
  const {
    updates,
    library,
    extensionStores,
    extensionUpdates,
    settings,
    notificationPermission,
    enablePushNotifications,
    checkForUpdates,
    syncAllExtensionStores,
    updateAllExtensions,
    markUpdateSeen,
    markAllUpdatesSeen,
    toggleSeriesAlerts,
  } = useApp();
  const {needRefresh, updateManifest, openWhatsNew, applyAppUpdate} = useAppUpdate();

  const [checking, setChecking] = useState(false);
  const [updatingExts, setUpdatingExts] = useState(false);
  const [shelfFilter, setShelfFilter] = useState<'all' | 'reading' | 'favorites'>('all');

  const unreadCount = useMemo(() => updates.filter((u) => !u.seen).length, [updates]);
  const trackedTitles = useMemo(() => Object.values(library), [library]);

  const filteredUpdates = useMemo(() => {
    if (shelfFilter === 'all') return updates;
    return updates.filter((u) => {
      const lib = library[u.seriesId];
      if (!lib) return false;
      if (shelfFilter === 'favorites') return lib.isFavorite;
      return lib.shelf === 'reading';
    });
  }, [updates, shelfFilter, library]);

  const upcomingSchedule = useMemo(() => {
    const cadences = getAllCachedCadences();
    return trackedTitles
      .filter((item) => item.shelf !== 'completed' && cadences[item.seriesId])
      .map((item) => ({
        item,
        prediction: cadences[item.seriesId],
      }))
      .sort((a, b) => a.prediction.predictedNextAt - b.prediction.predictedNextAt)
      .slice(0, 6);
  }, [trackedTitles]);

  const handleCheck = async () => {
    setChecking(true);
    try {
      await Promise.all([
        checkForUpdates(),
        extensionStores.length > 0 ? syncAllExtensionStores(true) : Promise.resolve(),
      ]);
    } finally {
      setChecking(false);
    }
  };

  const handleUpdateAllExts = async () => {
    setUpdatingExts(true);
    try {
      await updateAllExtensions();
    } finally {
      setUpdatingExts(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* App Hotfix / OTA Push Update Notice */}
      {needRefresh && (
        <section className="liquid-glass rounded-3xl border border-white/18 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                {updateManifest.updateType === 'hotfix' ? 'Hotfix Push Update' : 'App Update Ready'} · v{updateManifest.appVersion}
              </p>
              <h2 className="mt-1 text-base font-semibold text-[#F5F7FA]">
                {updateManifest.releaseTitle}
              </h2>
              <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                {updateManifest.releaseNotes}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openWhatsNew}
                className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-[#E4E4E7] hover:text-white transition-colors whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>What Changed</span>
              </button>
              <button
                type="button"
                onClick={() => void applyAppUpdate()}
                className="liquid-glass-accent inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white whitespace-nowrap"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>Install Now</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Extension Push Updates Summary Banner */}
      {extensionUpdates.length > 0 && (
        <section className="liquid-glass rounded-3xl border border-white/16 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#F5F7FA]">
                {extensionUpdates.length} Extension{' '}
                {extensionUpdates.length === 1 ? 'Update' : 'Updates'} Available
              </h2>
              <p className="mt-1 text-xs text-[#94A3B8]">
                {extensionUpdates
                  .slice(0, 3)
                  .map((u) => `${u.extension.name} (v${u.latestVersion})`)
                  .join(' · ')}
                {extensionUpdates.length > 3 ? ` · +${extensionUpdates.length - 3} more` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenSources && (
                <button
                  type="button"
                  onClick={onOpenSources}
                  className="liquid-glass-subtle inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-[#E4E4E7] hover:text-white transition-colors whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Sources</span>
                </button>
              )}
              <button
                type="button"
                disabled={updatingExts}
                onClick={() => void handleUpdateAllExts()}
                className="liquid-glass-accent inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>{updatingExts ? 'Updating...' : 'Update All'}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Push Notification Controls */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#F5F7FA]">Chapter Release Alerts</h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              {notificationPermission === 'granted'
                ? 'Release notifications are active for your followed library titles.'
                : notificationPermission === 'denied'
                  ? 'Notifications are currently disabled in app settings.'
                  : 'Enable notifications to get alerted when followed titles release a new chapter.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void enablePushNotifications()}
                className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white transition-all active:scale-[0.98] whitespace-nowrap"
              >
                <BellRing className="h-4 w-4" />
                <span>
                  {notificationPermission === 'denied' ? 'Open App Settings' : 'Enable Alerts'}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={checking}
              onClick={() => void handleCheck()}
              className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-[#F5F7FA] hover:bg-white/[0.08] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking...' : 'Check for Updates'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Upcoming Predicted Releases Schedule (smart cadence) */}
      {upcomingSchedule.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
            <h3 className="text-sm font-semibold text-[#F5F7FA] flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#D4D4D8]" />
              <span>Upcoming Release Schedule</span>
            </h3>
            <span className="font-mono text-[11px] text-[#71717A]">Predicted from cadence</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {upcomingSchedule.map(({item, prediction}) => (
              <div
                key={item.seriesId}
                className="liquid-glass-subtle flex items-center gap-3 rounded-2xl px-3.5 py-3"
              >
                <CoverImage
                  src={item.coverUrl}
                  alt={getDisplayTitle(item, settings.preferEnglishTitles)}
                  className="h-12 w-9 shrink-0 rounded-lg border border-white/10"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#F4F4F5]">
                    {getDisplayTitle(item, settings.preferEnglishTitles)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#D4D4D8]">
                    {formatReleasePredictionLabel(prediction)}
                  </p>
                  <p className="font-mono text-[10px] text-[#71717A] tabular-nums">
                    Last Ch. {prediction.lastChapterNumber} · ~{prediction.medianIntervalDays}d cycle
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent Releases Feed */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2.5">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-[#F5F7FA]">
              Recent Releases{' '}
              {unreadCount > 0 && (
                <span className="ml-1 font-mono text-xs text-[#D4D4D8] tabular-nums">
                  ({unreadCount} new)
                </span>
              )}
            </h3>
            <div className="flex items-center gap-1">
              {(
                [
                  ['all', 'All'],
                  ['reading', 'Reading'],
                  ['favorites', 'Favorites'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setShelfFilter(val)}
                  className={`min-h-[28px] rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                    shelfFilter === val
                      ? 'bg-white text-black'
                      : 'bg-white/[0.04] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllUpdatesSeen}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-white transition-colors"
            >
              <CheckCheck className="h-4 w-4" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        {filteredUpdates.length === 0 ? (
          <div className="liquid-glass rounded-3xl p-10 text-center">
            <BookOpen className="mx-auto mb-3 h-8 w-8 text-[#64748B]" strokeWidth={1.5} />
            <p className="text-sm text-[#94A3B8]">
              {updates.length === 0
                ? 'No chapter releases logged yet. Tap Check for Updates to scan your library sources.'
                : 'No releases match this shelf filter.'}
            </p>
          </div>
        ) : (
          <div className="liquid-glass divide-y divide-white/8 rounded-3xl px-4 sm:px-5">
            {filteredUpdates.map((rel) => (
              <div
                key={rel.id}
                className="liquid-hover-group flex min-h-[76px] items-center justify-between gap-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <CoverImage
                    src={rel.coverUrl}
                    alt={rel.seriesTitle}
                    className="h-14 w-10 shrink-0 rounded-lg border border-white/12"
                  />
                  <div className="min-w-0">
                    <p
                      className={`liquid-hover-glow truncate text-sm font-semibold ${
                        rel.seen ? 'text-[#94A3B8]' : 'text-[#F5F7FA]'
                      }`}
                    >
                      {rel.seriesTitle}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#A1A1AA]">
                      <span className="font-mono text-[#E4E4E7] tabular-nums shrink-0">
                        Ch. {rel.chapterNumber}
                      </span>
                      {rel.chapterTitle &&
                        !new RegExp(
                          `^(?:chapter|ch\\.?)\\s*${rel.chapterNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
                          'i',
                        ).test(rel.chapterTitle.trim()) && (
                          <span className="leading-snug">· {rel.chapterTitle}</span>
                        )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#71717A]">
                      {relativeTime(rel.publishedAt)}
                      {!rel.seen ? ' · New' : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    markUpdateSeen(rel.id);
                    onOpenRelease(rel);
                  }}
                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Read</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Per-Series Alert Subscriptions */}
      {trackedTitles.length > 0 && (
        <section className="space-y-3">
          <div className="border-b border-white/8 pb-2.5">
            <h3 className="text-sm font-semibold text-[#F5F7FA]">Library Alert Subscriptions</h3>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {trackedTitles.map((item) => {
              const asSeries: Series = {
                id: item.seriesId,
                sourceId: item.sourceId,
                title: item.title,
                author: item.author,
                format: item.format,
                status: 'ongoing',
                genres: item.genres,
                coverUrl: item.coverUrl,
                synopsis: '',
                updatedAt: new Date(item.updatedAt).toISOString(),
              };
              return (
                <div
                  key={item.seriesId}
                  className="liquid-hover-group liquid-glass-interactive flex items-center justify-between gap-3 rounded-2xl px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="liquid-hover-glow truncate text-sm font-medium text-[#F5F7FA]">
                      {getDisplayTitle(item, settings.preferEnglishTitles)}
                    </p>
                    <p className="text-xs text-[#64748B]">
                      {item.notificationsEnabled ? 'Alerts active' : 'Muted'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleSeriesAlerts(asSeries)}
                    aria-label={`Toggle alerts for ${getDisplayTitle(item, settings.preferEnglishTitles)}`}
                    className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                      item.notificationsEnabled
                        ? 'liquid-chip-active'
                        : 'liquid-glass-subtle text-[#71717A] hover:text-white'
                    }`}
                  >
                    {item.notificationsEnabled ? (
                      <Bell className="h-4 w-4" />
                    ) : (
                      <BellOff className="h-4 w-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
