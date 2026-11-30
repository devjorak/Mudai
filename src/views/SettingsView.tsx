import React, {useMemo, useState} from 'react';
import {
  AtSign,
  Bell,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  Sliders,
  Smartphone,
  Trash2,
  User as UserIcon,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {InstallGuideModal} from '../components/PWAInstallButton';
import {useApp} from '../context/AppContext';
import {useAppUpdate, usePWAInstall} from '../hooks/usePWAInstall';
import {useFeedbackPrefs} from '../services/feedbackService';
import {formatBytes} from '../services/offlineStore';
import type {ReadingMode, ZoomFit} from '../types/reader';

interface SettingsViewProps {
  onOpenAuth: (forceUsername?: boolean) => void;
  onOpenDownloads: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({onOpenAuth, onOpenDownloads}) => {
  const {
    user,
    syncStatus,
    profile,
    updateProfile,
    signOutUser,
    settings,
    updateSettings,
    offlineChapters,
    clearOfflineDownloads,
    resetLibraryAndStats,
    notificationPermission,
    enablePushNotifications,
    notify,
  } = useApp();

  const {soundEnabled, hapticsEnabled, setSoundEnabled, setHapticsEnabled} = useFeedbackPrefs();
  const {isInstallable, isInstalled, isAndroid, install} = usePWAInstall();
  const {appVersion, needRefresh, checkingUpdate, checkForAppUpdate, applyAppUpdate} =
    useAppUpdate();

  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearOffline, setConfirmClearOffline] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  const offlineList = useMemo(() => Object.values(offlineChapters), [offlineChapters]);
  const totalOfflineBytes = useMemo(
    () => offlineList.reduce((acc, item) => acc + item.byteSize, 0),
    [offlineList],
  );

  const handleCheckUpdate = async () => {
    const result = await checkForAppUpdate();
    if (result === 'update_found') {
      notify('A new Mudai update is ready to install!', 'success');
    } else if (result === 'offline') {
      notify('You are offline. Reconnect to check for app updates.', 'neutral');
    } else {
      notify(`Mudai v${appVersion} is up to date.`, 'success');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* 1. Account & Privacy */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <UserIcon className="h-4 w-4 text-[#E4E4E7]" />
              <span>Account &amp; Privacy</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Manage your Mudai sign-in, display name, unique @username, and profile visibility.
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#D4D4D8]">
            {user ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5 text-[#71717A]" />}
            <span>{user ? (syncStatus === 'synced' ? 'Cloud Synced' : 'Syncing') : 'Local Mode'}</span>
          </span>
        </div>

        <div className="liquid-glass-subtle rounded-2xl p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#F4F4F5] truncate">
              {profile.displayName || 'Reader'}
              {profile.username && (
                <span className="ml-2 font-mono text-xs font-normal text-[#A1A1AA]">
                  @{profile.username}
                </span>
              )}
            </p>
            <p className="text-xs text-[#71717A] truncate mt-0.5">
              {user
                ? user.isAnonymous
                  ? 'Signed in as Anonymous Guest'
                  : user.email || 'Connected Cloud Account'
                : 'Not signed in — sign in to sync bookmarks, add friends, and chat.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth(true)}
                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors"
                >
                  <AtSign className="h-3.5 w-3.5" />
                  <span>{profile.username ? 'Change @username' : 'Set @username'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#D4D4D8] hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth(false)}
                className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white"
              >
                <span>Sign In / Sign Up</span>
              </button>
            )}
          </div>
        </div>

        {/* Privacy Toggles */}
        <div className="space-y-3 border-t border-white/8 pt-4">
          <p className="text-xs font-semibold text-[#D4D4D8] flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#A1A1AA]" />
            <span>Profile Privacy</span>
          </p>
          {(
            [
              {
                key: 'hideProfile',
                title: 'Hide Profile Bio & Photo',
                desc: 'Keep your bio, avatar, and birthday hidden in public preview.',
                value: profile.hideProfile,
              },
              {
                key: 'hideStats',
                title: 'Hide Reading Stats & Streak',
                desc: 'Hide total reading duration, streak flame, and hours leaderboard.',
                value: profile.hideStats,
              },
              {
                key: 'hideReadList',
                title: 'Hide My Read List',
                desc: 'Keep your shelf titles and scores private.',
                value: profile.hideReadList,
              },
            ] as const
          ).map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#F4F4F5]">{item.title}</p>
                <p className="text-xs text-[#A1A1AA]">{item.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={item.value}
                onClick={() => void updateProfile({[item.key]: !item.value})}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  item.value ? 'liquid-prism-fill' : 'bg-white/15'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                    item.value ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Reading Experience */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#E4E4E7]" />
            <span>Reading Experience</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Customize default reader layout, title language, and image quality.
          </p>
        </div>

        {/* Default Reading Mode */}
        <div>
          <p className="text-xs font-medium text-[#A1A1AA] mb-2">Default Reading Mode</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ['long_strip', 'Long Strip'],
                ['long_strip_gap', 'Strip (Gaps)'],
                ['rtl', 'Manga RTL'],
                ['ltr', 'Comic LTR'],
              ] as Array<[ReadingMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => void updateSettings({defaultReadingMode: mode})}
                className={`min-h-[42px] rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                  settings.defaultReadingMode === mode
                    ? 'liquid-glass-accent text-white'
                    : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Default Zoom Fit */}
        <div>
          <p className="text-xs font-medium text-[#A1A1AA] mb-2">Default Page Zoom Fit</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['fit_width', 'Fit Width'],
                ['fit_height', 'Fit Height'],
                ['original', 'Original Size'],
              ] as Array<[ZoomFit, string]>
            ).map(([fit, label]) => (
              <button
                key={fit}
                type="button"
                onClick={() => void updateSettings({defaultZoomFit: fit})}
                className={`min-h-[42px] rounded-xl px-3 text-xs font-semibold transition-all whitespace-nowrap ${
                  settings.defaultZoomFit === fit
                    ? 'liquid-glass-accent text-white'
                    : 'liquid-glass-subtle text-[#A1A1AA] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* English vs Original JP/KR Titles */}
        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">English Titles</p>
            <p className="text-xs text-[#A1A1AA]">
              On shows English titles. Off displays original Japanese &amp; Korean titles.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.preferEnglishTitles}
            onClick={() =>
              void updateSettings({preferEnglishTitles: !settings.preferEnglishTitles})
            }
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              settings.preferEnglishTitles ? 'liquid-prism-fill' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                settings.preferEnglishTitles ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Data Saver */}
        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Data Saver Mode</p>
            <p className="text-xs text-[#A1A1AA]">
              Prefer lighter compressed pages to save mobile bandwidth.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.dataSaver}
            onClick={() => void updateSettings({dataSaver: !settings.dataSaver})}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              settings.dataSaver ? 'liquid-prism-fill' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                settings.dataSaver ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 3. Audio & Haptics */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5]">Sound &amp; Haptics</h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Tactile Liquid Glass feedback when tapping controls across Mudai.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Click Sound Effects</p>
              <p className="text-xs text-[#A1A1AA]">
                Play subtle glass click sounds when tapping navigation and buttons.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={soundEnabled}
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              soundEnabled ? 'liquid-prism-fill' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                soundEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div className="flex items-start gap-2.5">
            <Vibrate className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Haptic Vibration</p>
              <p className="text-xs text-[#A1A1AA]">
                Tactile vibration feedback when interacting on iPhone and Android.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={hapticsEnabled}
            onClick={() => setHapticsEnabled(!hapticsEnabled)}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
              hapticsEnabled ? 'liquid-prism-fill' : 'bg-white/15'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                hapticsEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 4. Notifications & App Updates */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#E4E4E7]" />
            <span>Notifications &amp; App</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Chapter release alerts, iOS/Android home-screen installation, and OTA updates.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Release Notifications</p>
            <p className="text-xs text-[#A1A1AA]">
              {notificationPermission === 'granted'
                ? 'Push alerts are active for followed library titles.'
                : 'Enable alerts to know when new chapters drop.'}
            </p>
          </div>
          {notificationPermission === 'granted' ? (
            <button
              type="button"
              role="switch"
              aria-checked={settings.notificationsEnabled}
              onClick={() =>
                void updateSettings({notificationsEnabled: !settings.notificationsEnabled})
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                settings.notificationsEnabled ? 'liquid-prism-fill' : 'bg-white/15'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                  settings.notificationsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void enablePushNotifications()}
              className="liquid-glass-subtle min-h-[40px] rounded-xl px-4 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors shrink-0"
            >
              Enable Alerts
            </button>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">
                Mudai App <span className="font-mono text-xs text-[#71717A]">v{appVersion}</span>
              </p>
              <p className="text-xs text-[#A1A1AA]">
                {isInstalled
                  ? 'Installed as a standalone app with automatic update checks.'
                  : 'Install Mudai on iOS or Android for fullscreen offline reading.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isInstalled && (
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) void install();
                  else setInstallGuideOpen(true);
                }}
                className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isInstallable ? 'Install App' : 'iOS / Android Guide'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => (needRefresh ? void applyAppUpdate() : void handleCheckUpdate())}
              className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              <span>{needRefresh ? 'Apply Update' : checkingUpdate ? 'Checking...' : 'Check Updates'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 5. Storage & Data */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#E4E4E7]" />
            <span>Storage &amp; Data</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Manage offline chapter storage or reset your reading history.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Offline Chapters</p>
            <p className="font-mono text-xs text-[#A1A1AA] tabular-nums">
              {offlineList.length} {offlineList.length === 1 ? 'chapter' : 'chapters'} ·{' '}
              {formatBytes(totalOfflineBytes)} stored on device
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenDownloads}
              className="liquid-glass-subtle min-h-[40px] rounded-xl px-3.5 text-xs font-semibold text-[#E4E4E7] hover:bg-white/[0.08]"
            >
              Manage Downloads
            </button>
            {offlineList.length > 0 &&
              (confirmClearOffline ? (
                <button
                  type="button"
                  onClick={() => {
                    void clearOfflineDownloads();
                    setConfirmClearOffline(false);
                  }}
                  className="min-h-[40px] rounded-xl bg-white px-3.5 text-xs font-semibold text-black hover:bg-zinc-200"
                >
                  Confirm Clear
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearOffline(true)}
                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#D4D4D8] hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Reset Library &amp; Stats</p>
            <p className="text-xs text-[#A1A1AA]">
              Clear all saved library titles, reading hours, and day streak to start fresh.
            </p>
          </div>
          {confirmReset ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void resetLibraryAndStats();
                  setConfirmReset(false);
                }}
                className="min-h-[40px] rounded-xl bg-white px-3.5 text-xs font-semibold text-black hover:bg-zinc-200 transition-colors whitespace-nowrap"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="liquid-glass-subtle min-h-[40px] rounded-xl px-3.5 text-xs font-medium text-[#D4D4D8] hover:bg-white/12 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Reset All Data
            </button>
          )}
        </div>
      </section>

      {/* Subtle Version 1.0 Footer */}
      <footer className="flex items-center justify-between px-2 pt-1 pb-2 text-[11px] font-mono text-[#71717A]">
        <span>Mudai Reader</span>
        <span>Version {appVersion}</span>
      </footer>

      <InstallGuideModal
        open={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
        defaultTab={isAndroid ? 'android' : 'ios'}
      />
    </div>
  );
};
