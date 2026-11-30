import React, {useMemo, useState} from 'react';
import {Bell, BellOff, BellRing, CheckCheck, Play, RefreshCw} from 'lucide-react';
import {CoverImage} from '../components/CoverImage';
import {useApp} from '../context/AppContext';
import {getDisplayTitle} from '../services/sourceRegistry';
import type {ReleaseNotification, Series} from '../types/reader';

interface UpdatesViewProps {
  onOpenRelease: (release: ReleaseNotification) => void;
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hrs = Math.max(1, Math.floor(diffMs / 3600_000));
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

export const UpdatesView: React.FC<UpdatesViewProps> = ({onOpenRelease}) => {
  const {
    updates,
    library,
    settings,
    notificationPermission,
    enablePushNotifications,
    checkForUpdates,
    markUpdateSeen,
    markAllUpdatesSeen,
    toggleSeriesAlerts,
  } = useApp();

  const [checking, setChecking] = useState(false);

  const unreadCount = useMemo(() => updates.filter((u) => !u.seen).length, [updates]);
  const trackedTitles = useMemo(() => Object.values(library), [library]);

  const handleCheck = async () => {
    setChecking(true);
    try {
      await checkForUpdates();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Push Notification Controls */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#F5F7FA]">Chapter Release Alerts</h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              {notificationPermission === 'granted'
                ? 'Browser push notifications are active for your subscribed library titles.'
                : notificationPermission === 'denied'
                  ? 'Push notifications are currently blocked in your browser permissions.'
                  : 'Enable push notifications to get alerted the moment subscribed titles release a new chapter.'}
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
                <span>Enable Push Alerts</span>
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

      {/* Recent Releases Feed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
          <h3 className="text-sm font-semibold text-[#F5F7FA]">
            Recent Releases{' '}
            {unreadCount > 0 && (
              <span className="ml-1 font-mono text-xs text-[#D4D4D8] tabular-nums">
                ({unreadCount} new)
              </span>
            )}
          </h3>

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

        {updates.length === 0 ? (
          <div className="liquid-glass rounded-3xl p-10 text-center">
            <p className="text-sm text-[#94A3B8]">
              No chapter releases logged yet. Tap Check for Updates to scan your library sources.
            </p>
          </div>
        ) : (
          <div className="liquid-glass divide-y divide-white/8 rounded-3xl px-4 sm:px-5">
            {updates.map((rel) => (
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
                    <p className="mt-0.5 truncate text-xs text-[#A1A1AA]">
                      <span className="font-mono text-[#E4E4E7] tabular-nums">
                        Ch. {rel.chapterNumber}
                      </span>
                      {' · '}
                      {rel.chapterTitle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#71717A]">
                      {relativeTime(rel.publishedAt)}
                      {!rel.seen ? ' · Unread release' : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    markUpdateSeen(rel.id);
                    onOpenRelease(rel);
                  }}
                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap shrink-0"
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
                        ? 'bg-white/14 text-white border border-white/25'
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
