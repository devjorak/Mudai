import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AtSign,
  Bell,
  Cloud,
  CloudOff,
  Download,
  EyeOff,
  FileSpreadsheet,
  Globe,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
  User as UserIcon,
  Vibrate,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {LiquidSegmentedControl, LiquidSwitch} from '../components/LiquidControls';
import {InstallGuideModal} from '../components/PWAInstallButton';
import {useApp} from '../context/AppContext';
import {useAppUpdate, usePWAInstall} from '../hooks/usePWAInstall';
import {isAndroidStandaloneWebView, useSimpleMode} from '../services/appearancePrefs';
import {useFeedbackPrefs} from '../services/feedbackService';
import {formatBytes} from '../services/offlineStore';
import {
  buildLibraryCsv,
  buildMudaiBackupPayload,
  clearChapterPagesCache,
  downloadTextFile,
  getChapterCacheCount,
  getIncognitoMode,
  parseAndMergeBackup,
  setIncognitoMode,
  subscribeIncognitoMode,
} from '../services/readerEnhancements';
import {
  getSourceRelayUrl,
  isStaticGitHubHost,
  setSourceRelayUrl,
  testSourceRelayUrl,
} from '../services/sourceRegistry';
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
    deleteUserAccount,
    library,
    readingLogs,
    extensions,
    extensionStores,
    settings,
    updateSettings,
    offlineChapters,
    clearOfflineDownloads,
    importBackupLibrary,
    resetLibraryAndStats,
    notificationPermission,
    enablePushNotifications,
    notify,
  } = useApp();

  const {soundEnabled, hapticsEnabled, setSoundEnabled, setHapticsEnabled} = useFeedbackPrefs();
  const [simpleMode, setSimpleMode] = useSimpleMode();
  const {isInstallable, isInstalled, isAndroid, install} = usePWAInstall();
  const {appVersion, needRefresh, checkingUpdate, checkForAppUpdate, applyAppUpdate} =
    useAppUpdate();

  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearOffline, setConfirmClearOffline] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [relayInput, setRelayInput] = useState(() => getSourceRelayUrl());
  const [relayBusy, setRelayBusy] = useState(false);
  const [relayMessage, setRelayMessage] = useState<string | null>(null);
  const [incognito, setIncognito] = useState<boolean>(getIncognitoMode);
  const [cachedChaptersCount, setCachedChaptersCount] = useState(() => getChapterCacheCount());
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const onStaticGitHub = isStaticGitHubHost();
  const isAndroidNative = useMemo(() => isAndroidStandaloneWebView(), []);

  useEffect(() => subscribeIncognitoMode(setIncognito), []);

  const handleToggleIncognito = (next: boolean) => {
    setIncognitoMode(next);
    setIncognito(next);
    notify(
      next ? 'Incognito Mode enabled — reading history paused.' : 'Incognito Mode disabled.',
    );
  };

  const handleExportBackup = () => {
    const payload = buildMudaiBackupPayload({
      library,
      readingLogs,
      settings,
      extensionStores,
      extensions,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`mudai-backup-${stamp}.json`, JSON.stringify(payload, null, 2));
    notify('Exported full Mudai backup (.json).', 'success');
  };

  const handleExportCsv = () => {
    const items = Object.values(library);
    if (items.length === 0) {
      notify('Your library is empty — nothing to export yet.');
      return;
    }
    const csv = buildLibraryCsv(items);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`mudai-library-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    notify(`Exported ${items.length} library titles to CSV.`, 'success');
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseAndMergeBackup(text, library);
      await importBackupLibrary(result.mergedLibrary, result.settings);
      notify(
        `Merged backup: +${result.addedCount} added, ${result.updatedCount} merged safely.`,
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to restore backup.', 'error');
    }
  };

  const handleClearChapterCache = () => {
    clearChapterPagesCache();
    setCachedChaptersCount(0);
    notify('Cleared 24h chapter page cache.');
  };

  const handleSaveRelay = async () => {
    const trimmed = relayInput.trim();
    if (!trimmed) {
      setSourceRelayUrl('');
      setRelayMessage('Cleared custom proxy relay.');
      notify('Cleared custom source proxy relay.', 'neutral');
      return;
    }
    setRelayBusy(true);
    setRelayMessage(null);
    try {
      const check = await testSourceRelayUrl(trimmed);
      if (!check.ok) {
        setRelayMessage(check.message);
        notify(check.message, 'error');
        return;
      }
      const saved = setSourceRelayUrl(check.normalized);
      setRelayInput(saved);
      setRelayMessage(check.message);
      notify('Source proxy relay saved! Reload Discover to browse sources.', 'success');
    } finally {
      setRelayBusy(false);
    }
  };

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

        {/* Account Deletion (Google Play User Data Policy compliance) */}
        {user && (
          <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Delete Account</p>
              <p className="text-xs text-[#A1A1AA]">
                Permanently delete your Mudai account, synced profile, and saved data.
              </p>
            </div>
            {confirmDeleteAccount ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => {
                    setDeletingAccount(true);
                    void deleteUserAccount().finally(() => {
                      setDeletingAccount(false);
                      setConfirmDeleteAccount(false);
                    });
                  }}
                  className="min-h-[40px] rounded-xl bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setConfirmDeleteAccount(false)}
                  className="liquid-glass-subtle min-h-[40px] rounded-xl px-3 text-xs font-medium text-[#A1A1AA] hover:text-white transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteAccount(true)}
                className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Account</span>
              </button>
            )}
          </div>
        )}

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
              <LiquidSwitch
                checked={item.value}
                onChange={(next) => void updateProfile({[item.key]: next})}
                ariaLabel={item.title}
              />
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
          <LiquidSegmentedControl<ReadingMode>
            variant="grid"
            gridClassName="grid-cols-2 sm:grid-cols-4"
            layoutId="settings-reading-mode-lens"
            ariaLabel="Default reading mode"
            value={settings.defaultReadingMode}
            onChange={(mode) => void updateSettings({defaultReadingMode: mode})}
            options={[
              {value: 'long_strip', label: 'Long Strip'},
              {value: 'long_strip_gap', label: 'Strip + Gap'},
              {value: 'rtl', label: 'Manga RTL'},
              {value: 'ltr', label: 'Comic LTR'},
            ]}
          />
        </div>

        {/* Default Zoom Fit */}
        <div>
          <p className="text-xs font-medium text-[#A1A1AA] mb-2">Default Page Zoom Fit</p>
          <LiquidSegmentedControl<ZoomFit>
            variant="grid"
            gridClassName="grid-cols-3"
            layoutId="settings-zoom-fit-lens"
            ariaLabel="Default page zoom fit"
            value={settings.defaultZoomFit}
            onChange={(fit) => void updateSettings({defaultZoomFit: fit})}
            options={[
              {value: 'fit_height', label: 'Full Page'},
              {value: 'fit_width', label: 'Fit Width'},
              {value: 'original', label: 'Original'},
            ]}
          />
        </div>

        {/* English vs Original JP/KR Titles */}
        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">English Titles</p>
            <p className="text-xs text-[#A1A1AA]">
              On shows English titles. Off displays original Japanese &amp; Korean titles.
            </p>
          </div>
          <LiquidSwitch
            checked={settings.preferEnglishTitles}
            onChange={(next) => void updateSettings({preferEnglishTitles: next})}
            ariaLabel="English Titles"
          />
        </div>

        {/* Data Saver */}
        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Data Saver Mode</p>
            <p className="text-xs text-[#A1A1AA]">
              Prefer lighter compressed pages to save mobile bandwidth.
            </p>
          </div>
          <LiquidSwitch
            checked={settings.dataSaver}
            onChange={(next) => void updateSettings({dataSaver: next})}
            ariaLabel="Data Saver Mode"
          />
        </div>

        {/* Download While Reading */}
        <div className="space-y-3 border-t border-white/8 pt-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
              <div>
                <p className="text-sm font-medium text-[#F4F4F5]">Download While Reading</p>
                <p className="text-xs text-[#A1A1AA]">
                  Automatically save the current chapter and upcoming chapters offline in the background while you read.
                </p>
              </div>
            </div>
            <LiquidSwitch
              checked={Boolean(settings.autoDownloadWhileReading)}
              onChange={(next) => {
                void updateSettings({autoDownloadWhileReading: next});
                notify(
                  next
                    ? `Download While Reading ON — saving current + next ${settings.autoDownloadAheadCount ?? 3} chapters ahead.`
                    : 'Download While Reading turned off.',
                );
              }}
              ariaLabel="Download While Reading"
            />
          </div>
          {settings.autoDownloadWhileReading && (
            <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
              <span className="text-xs text-[#A1A1AA]">Chapters to download ahead</span>
              <div className="flex items-center gap-1.5">
                {[1, 3, 5, 10].map((count) => {
                  const active = (settings.autoDownloadAheadCount ?? 3) === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => void updateSettings({autoDownloadAheadCount: count})}
                      className={`min-h-[32px] rounded-xl px-3 font-mono text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-white text-black'
                          : 'bg-white/[0.06] text-[#D4D4D8] hover:bg-white/[0.12] hover:text-white'
                      }`}
                    >
                      +{count}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Incognito Mode */}
        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div className="flex items-start gap-2.5">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Incognito Reading Mode</p>
              <p className="text-xs text-[#A1A1AA]">
                Pause saving reading history, last page position, and reading time stats.
              </p>
            </div>
          </div>
          <LiquidSwitch
            checked={incognito}
            onChange={handleToggleIncognito}
            ariaLabel="Incognito Reading Mode"
          />
        </div>
      </section>

      {/* 3. Appearance & Performance */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <Zap className="h-4 w-4 text-[#E4E4E7]" />
            <span>Appearance &amp; Performance</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Switch between Smooth Mode (zero visual effects) and full Liquid Glass anytime.
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Zap className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Smooth Mode (Zero Lag · No Effects)</p>
              <p className="text-xs text-[#A1A1AA]">
                Turns off glass blur, glows, shimmers, and motion animations for crisp, instant 60fps scrolling and longer battery life.
              </p>
            </div>
          </div>
          <LiquidSwitch
            checked={simpleMode}
            onChange={(next) => {
              setSimpleMode(next);
              notify(
                next
                  ? 'Smooth Mode enabled — crisp, zero-lag interface.'
                  : 'Liquid Glass Mode restored — visual effects turned back on.',
              );
            }}
            ariaLabel="Smooth Mode — Zero Lag No Effects"
          />
        </div>
      </section>

      {/* 4. Audio & Haptics */}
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
          <LiquidSwitch
            checked={soundEnabled}
            onChange={setSoundEnabled}
            ariaLabel="Click Sound Effects"
          />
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
          <LiquidSwitch
            checked={hapticsEnabled}
            onChange={setHapticsEnabled}
            ariaLabel="Haptic Vibration"
          />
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
            {isAndroidNative
              ? 'Native Android chapter release alerts and app updates.'
              : 'Chapter release alerts, iOS/Android home-screen installation, and OTA updates.'}
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Release Notifications</p>
            <p className="text-xs text-[#A1A1AA]">
              {notificationPermission === 'granted'
                ? 'Release alerts are active for followed library titles.'
                : notificationPermission === 'denied'
                  ? 'Disabled in app settings — tap to open notification settings.'
                  : 'Enable alerts to know when new chapters drop.'}
            </p>
          </div>
          {notificationPermission === 'granted' ? (
            <LiquidSwitch
              checked={settings.notificationsEnabled}
              onChange={(next) => void updateSettings({notificationsEnabled: next})}
              ariaLabel="Release Notifications"
            />
          ) : (
            <button
              type="button"
              onClick={() => void enablePushNotifications()}
              className="liquid-glass-subtle min-h-[40px] rounded-xl px-4 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors shrink-0"
            >
              {notificationPermission === 'denied' ? 'Open Settings' : 'Enable Alerts'}
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
          <div className="flex items-start gap-2.5">
            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">Auto-Update Sources</p>
              <p className="text-xs text-[#A1A1AA]">
                Automatically update your installed sources whenever an added repository or JSON feed publishes a newer version.
              </p>
            </div>
          </div>
          <LiquidSwitch
            checked={settings.autoUpdateExtensions !== false}
            onChange={(next) => {
              void updateSettings({autoUpdateExtensions: next});
              notify(
                next
                  ? 'Auto-update enabled for installed sources.'
                  : 'Auto-update paused — updates will wait for your approval.',
              );
            }}
            ariaLabel="Auto-Update Sources"
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#D4D4D8]" />
            <div>
              <p className="text-sm font-medium text-[#F4F4F5]">
                {isAndroidNative ? 'Mudai Android' : 'Mudai App'}{' '}
                <span className="font-mono text-xs text-[#71717A]">v{appVersion}</span>
              </p>
              <p className="text-xs text-[#A1A1AA]">
                {isAndroidNative
                  ? 'Standalone Android app with on-device sources and offline reading.'
                  : isInstalled
                    ? 'Installed as a standalone app with automatic update checks.'
                    : 'Install Mudai on iOS or Android for fullscreen offline reading.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isInstalled && !isAndroidNative && (
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) void install();
                  else setInstallGuideOpen(true);
                }}
                className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="liquid-btn-glow">
                  {isInstallable ? 'Install App' : 'iOS / Android Guide'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => (needRefresh ? void applyAppUpdate() : void handleCheckUpdate())}
              className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
              <span className="liquid-btn-glow">
                {needRefresh ? 'Apply Update' : checkingUpdate ? 'Checking...' : 'Check Updates'}
              </span>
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
              <span className="liquid-btn-glow">Manage Downloads</span>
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
                  <span className="liquid-btn-glow">Clear</span>
                </button>
              ))}
          </div>
        </div>

        {/* Full JSON Backup, Safe Merge Restore & CSV Export */}
        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Backup &amp; Restore</p>
            <p className="text-xs text-[#A1A1AA]">
              Export your library, notes, bookmarks, and pins. Restoring safely merges without wiping progress.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleRestoreBackupFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleExportBackup}
              className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="liquid-btn-glow">Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="liquid-btn-glow">Merge Restore</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-[#D4D4D8] hover:text-white whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span className="liquid-btn-glow">CSV</span>
            </button>
          </div>
        </div>

        {/* 24-Hour Instant Chapter Cache */}
        <div className="flex flex-col gap-3 border-t border-white/8 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[#F4F4F5]">Chapter Page Cache (24h)</p>
            <p className="font-mono text-xs text-[#A1A1AA] tabular-nums">
              {cachedChaptersCount}{' '}
              {cachedChaptersCount === 1 ? 'chapter' : 'chapters'} cached for instant reopen
            </p>
          </div>
          <button
            type="button"
            disabled={cachedChaptersCount === 0}
            onClick={handleClearChapterCache}
            className="liquid-glass-subtle min-h-[40px] rounded-xl px-3.5 text-xs font-medium text-[#D4D4D8] hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            Clear Cache
          </button>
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

      {/* 6. Source Proxy Relay (web-only — hidden inside standalone Android APK) */}
      {!isAndroidNative && (
        <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#E4E4E7]" />
            <span>Source Proxy Relay</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#A1A1AA] leading-relaxed">
            {onStaticGitHub
              ? 'Static GitHub Pages cannot directly call external feeds that block browser CORS. Paste your free Cloudflare Worker or Vercel deployment URL below to route external source requests.'
              : 'Optional relay URL for routing external catalog requests when hosted on a static site. Leave blank on Vercel, self-hosted servers, or Android APK.'}
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="url"
            value={relayInput}
            onChange={(e) => setRelayInput(e.target.value)}
            placeholder="https://your-mudai-proxy.workers.dev"
            aria-label="Source Proxy Relay URL"
            className="liquid-glass-subtle min-h-[44px] flex-1 rounded-xl px-3.5 font-mono text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none min-w-0"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={relayBusy}
              onClick={() => void handleSaveRelay()}
              className="liquid-glass-accent min-h-[44px] rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
            >
              {relayBusy ? 'Testing...' : 'Test & Save'}
            </button>
            {relayInput.trim() && (
              <button
                type="button"
                disabled={relayBusy}
                onClick={() => {
                  setRelayInput('');
                  setSourceRelayUrl('');
                  setRelayMessage('Cleared custom proxy relay.');
                }}
                className="liquid-glass-subtle min-h-[44px] rounded-xl px-3.5 text-xs font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {relayMessage && (
          <p className="text-xs text-[#D4D4D8] leading-relaxed">{relayMessage}</p>
        )}
      </section>
      )}

      {/* 7. Legal & Privacy (Google Play Store compliance) */}
      <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#E4E4E7]" />
              <span>Privacy &amp; Legal</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A1AA]">
              Review how Mudai handles your data, offline storage, ads, and Google Play purchases.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Privacy Policy</span>
          </button>
        </div>
      </section>

      {/* Subtle Version Footer */}
      <footer className="flex items-center justify-between px-2 pt-1 pb-2 text-[11px] font-mono text-[#71717A]">
        <span>{isAndroidNative ? 'Mudai Android' : 'Mudai Reader'}</span>
        <span>Version {appVersion}</span>
      </footer>

      {privacyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-4"
          onClick={() => setPrivacyOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="liquid-glass-modal w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-[28px] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#E4E4E7]" />
                  <span>Mudai Privacy Policy</span>
                </h3>
                <p className="mt-0.5 font-mono text-[11px] text-[#71717A]">
                  Effective December 2026 · com.devjorak.mudai
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                aria-label="Close privacy policy"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-[#A1A1AA]">
              <p>
                <strong className="text-[#F4F4F5]">Optional Account &amp; Cloud Sync:</strong> Signing in
                with Google or Email via Firebase Authentication is optional. When signed in, your
                library, reading progress, display name, and @username are stored in Google Cloud
                Firestore so your shelves stay synced across devices.
              </p>
              <p>
                <strong className="text-[#F4F4F5]">Offline Chapters &amp; Local Files:</strong> Downloaded
                chapters and imported comic archives (CBZ/ZIP/images) are stored strictly on your
                device and are never uploaded.
              </p>
              <p>
                <strong className="text-[#F4F4F5]">Google Play Billing:</strong> Optional one-time
                supporter upgrades are processed securely by Google Play Billing and Google Pay.
                Mudai never collects or stores payment card information.
              </p>
              <p>
                <strong className="text-[#F4F4F5]">No Third-Party Ad Networks:</strong> Mudai does
                not include third-party advertising SDKs and does not collect your Android
                Advertising ID.
              </p>
              <p>
                <strong className="text-[#F4F4F5]">Account &amp; Data Deletion:</strong> You can
                permanently delete your account and all synced cloud data anytime from{' '}
                <strong className="text-[#E4E4E7]">Settings → Account &amp; Privacy → Delete Account</strong>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setPrivacyOpen(false)}
              className="liquid-glass-accent min-h-[42px] w-full rounded-xl text-xs font-semibold text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}

      <InstallGuideModal
        open={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
        defaultTab={isAndroid ? 'android' : 'ios'}
      />
    </div>
  );
};
