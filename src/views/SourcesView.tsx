import React, {useMemo, useRef, useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  Code2,
  Compass,
  Copy,
  Download,
  EyeOff,
  Filter,
  FolderUp,
  Globe,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {LiquidSwitch} from '../components/LiquidControls';
import {useApp} from '../context/AppContext';
import {triggerFeedback} from '../services/feedbackService';
import {CUSTOM_EXTENSION_SCHEMA_EXAMPLE} from '../services/sourceRegistry';
import type {Series, SeriesFormat, StoreCatalogPackage} from '../types/reader';

interface SourcesViewProps {
  onSelectSeries: (series: Series) => void;
  onBrowseSource?: (sourceId: string) => void;
}

type SourcesSubTab = 'stores' | 'installed' | 'scanlators';
type AddModalTab = 'store' | 'custom_json';
type StoreCategoryFilter = 'all' | 'manhwa' | 'manga' | 'available' | 'installed';

const SPRING_SNAPPY = {type: 'spring' as const, stiffness: 440, damping: 34, mass: 0.75};
const EASE_FLOW = [0.16, 1, 0.3, 1] as const;

export const SourcesView: React.FC<SourcesViewProps> = ({onSelectSeries, onBrowseSource}) => {
  const {
    extensions,
    extensionStores,
    storePackagesByStoreId,
    extensionUpdates,
    syncingStores,
    settings,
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
    notify,
  } = useApp();

  const [subTab, setSubTab] = useState<SourcesSubTab>('stores');
  const [expandedStoreId, setExpandedStoreId] = useState<string | null>(
    () => extensionStores[0]?.id ?? null,
  );
  const [updatingAll, setUpdatingAll] = useState(false);

  // Global & per-store extension search + category filtering
  const [globalPkgSearch, setGlobalPkgSearch] = useState('');
  const [storeSearchById, setStoreSearchById] = useState<Record<string, string>>({});
  const [storeCategoryById, setStoreCategoryById] = useState<Record<string, StoreCategoryFilter>>({});
  const [installingIds, setInstallingIds] = useState<Record<string, boolean>>({});
  const [batchInstallingStoreId, setBatchInstallingStoreId] = useState<string | null>(null);

  // Scanlator filter input
  const [scanlatorInput, setScanlatorInput] = useState('');

  // Add Store / Custom JSON Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<AddModalTab>('store');
  const [storeUrlInput, setStoreUrlInput] = useState('');
  const [storeNameInput, setStoreNameInput] = useState('');
  const [storeSiteInput, setStoreSiteInput] = useState('');
  const [addingStore, setAddingStore] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);

  // Custom JSON state
  const [jsonUrlInput, setJsonUrlInput] = useState('');
  const [jsonNameInput, setJsonNameInput] = useState('');
  const [addingJson, setAddingJson] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const [copiedSchema, setCopiedSchema] = useState(false);

  // Collapsible local pack importer inside Installed tab
  const [showLocalImporter, setShowLocalImporter] = useState(false);
  const [packTitle, setPackTitle] = useState('');
  const [packAuthor, setPackAuthor] = useState('');
  const [packChapterNum, setPackChapterNum] = useState('1');
  const [packChapterTitle, setPackChapterTitle] = useState('Chapter 1');
  const [packFormat, setPackFormat] = useState<SeriesFormat>('manhwa');
  const [packFiles, setPackFiles] = useState<File[]>([]);
  const [importingPack, setImportingPack] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const installedIds = useMemo(() => new Set(extensions.map((e) => e.id)), [extensions]);

  const sortedExtensions = useMemo(() => {
    return [...extensions].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.addedAt - b.addedAt;
    });
  }, [extensions]);

  const blockedScanlators = settings.blockedScanlators || [];
  const preferredScanlators = settings.preferredScanlators || [];
  const scanlatorFilterCount = blockedScanlators.length + preferredScanlators.length;

  const updateByExtId = useMemo(
    () => new Map(extensionUpdates.map((u) => [u.extension.id, u])),
    [extensionUpdates],
  );

  const getStorePackages = (storeId: string): StoreCatalogPackage[] => {
    return storePackagesByStoreId[storeId] || [];
  };

  // Cross-store quick search results across user-added stores only
  const globalSearchMatches = useMemo(() => {
    const q = globalPkgSearch.trim().toLowerCase();
    if (!q || extensionStores.length === 0) return [];
    const seen = new Set<string>();
    const results: Array<{pkg: StoreCatalogPackage; storeName: string}> = [];

    for (const store of extensionStores) {
      const pkgs = storePackagesByStoreId[store.id] || [];
      for (const pkg of pkgs) {
        if (seen.has(pkg.id)) continue;
        const hit =
          pkg.name.toLowerCase().includes(q) ||
          pkg.description.toLowerCase().includes(q) ||
          pkg.formats.toLowerCase().includes(q) ||
          pkg.tags.some((t) => t.toLowerCase().includes(q));
        if (hit) {
          seen.add(pkg.id);
          results.push({pkg, storeName: store.name});
        }
      }
    }
    return results;
  }, [globalPkgSearch, extensionStores, storePackagesByStoreId]);

  const handleInstallPackage = async (pkg: StoreCatalogPackage) => {
    setInstallingIds((prev) => ({...prev, [pkg.id]: true}));
    try {
      await new Promise((res) => window.setTimeout(res, 180));
      await installStorePackage(pkg);
    } finally {
      setInstallingIds((prev) => {
        const next = {...prev};
        delete next[pkg.id];
        return next;
      });
    }
  };

  const handleInstallAllFromStore = async (storeId: string, storeName: string) => {
    const pkgs = getStorePackages(storeId).filter((p) => p.category !== 'offline');
    if (pkgs.length === 0) return;
    triggerFeedback('pop');
    setBatchInstallingStoreId(storeId);
    try {
      await installStorePackagesBatch(pkgs, storeName);
    } finally {
      setBatchInstallingStoreId(null);
    }
  };

  const handleUpdateSingle = async (sourceId: string) => {
    triggerFeedback('pop');
    setInstallingIds((prev) => ({...prev, [sourceId]: true}));
    try {
      await new Promise((res) => window.setTimeout(res, 180));
      await updateExtension(sourceId);
    } finally {
      setInstallingIds((prev) => {
        const next = {...prev};
        delete next[sourceId];
        return next;
      });
    }
  };

  const handleUpdateAll = async () => {
    triggerFeedback('pop');
    setUpdatingAll(true);
    try {
      await updateAllExtensions();
    } finally {
      setUpdatingAll(false);
    }
  };

  const handleRefreshStores = () => {
    void syncAllExtensionStores(false);
  };

  const handleCopyUrl = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify(`Copied ${label} repo URL.`);
    } catch {
      notify('Unable to copy URL to clipboard.', 'error');
    }
  };

  const handleAddStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeUrlInput.trim()) return;
    setAddingStore(true);
    setStoreError(null);
    try {
      const added = await addExtensionStore({
        name: storeNameInput.trim() || undefined,
        repoUrl: storeUrlInput.trim(),
        websiteUrl: storeSiteInput.trim() || undefined,
      });
      setStoreUrlInput('');
      setStoreNameInput('');
      setStoreSiteInput('');
      setExpandedStoreId(added.id);
      setAddModalOpen(false);
    } catch (err) {
      setStoreError(
        err instanceof Error
          ? err.message
          : 'Repository URL failed strict verification. Use a public HTTPS index.pb or index.min.json URL.',
      );
    } finally {
      setAddingStore(false);
    }
  };

  const handleAddJsonSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jsonUrlInput.trim()) return;
    setAddingJson(true);
    setJsonError(null);
    try {
      await addCustomExtension(jsonUrlInput.trim(), jsonNameInput.trim() || undefined);
      setJsonUrlInput('');
      setJsonNameInput('');
      setAddModalOpen(false);
      setSubTab('installed');
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Unable to validate JSON catalog.');
    } finally {
      setAddingJson(false);
    }
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(CUSTOM_EXTENSION_SCHEMA_EXAMPLE);
      setCopiedSchema(true);
      notify('JSON source schema copied.');
      window.setTimeout(() => setCopiedSchema(false), 1800);
    } catch {
      notify('Unable to copy schema.', 'error');
    }
  };

  const handleImportLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packTitle.trim() || packFiles.length === 0) {
      notify('Add a title and select at least one image page.', 'error');
      return;
    }
    setImportingPack(true);
    try {
      const created = await importLocalImagePack({
        title: packTitle,
        author: packAuthor,
        format: packFormat,
        chapterNumber: packChapterNum,
        chapterTitle: packChapterTitle,
        files: packFiles,
      });
      setPackTitle('');
      setPackAuthor('');
      setPackChapterNum('1');
      setPackChapterTitle('Chapter 1');
      setPackFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setShowLocalImporter(false);
      onSelectSeries(created);
    } finally {
      setImportingPack(false);
    }
  };

  const subTabs: Array<{id: SourcesSubTab; label: string; count: number}> = [
    {id: 'stores', label: 'Stores', count: extensionStores.length},
    {id: 'installed', label: 'Installed', count: extensions.length},
    {id: 'scanlators', label: 'Scanlators', count: scanlatorFilterCount},
  ];

  return (
    <div className="relative space-y-6 pb-20">
      {/* Top Bar: Liquid Glass Segmented Switcher + Refresh */}
      <div className="flex items-center justify-between gap-3">
        <div className="liquid-segment-track inline-flex items-center gap-0.5 rounded-full p-[3px] overflow-x-auto no-scrollbar">
          {subTabs.map((tab) => {
            const active = subTab === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={{scale: 0.96}}
                onClick={() => setSubTab(tab.id)}
                className={`relative min-h-[38px] rounded-full px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active ? 'text-white' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sources-subtab-pill"
                    transition={SPRING_SNAPPY}
                    className="liquid-segment-thumb inset-0 rounded-full"
                  />
                )}
                <span
                  className={`relative z-10 inline-flex items-center gap-1.5 ${
                    active ? 'liquid-segment-label-active' : ''
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-white/85' : 'text-[#71717A]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </span>
              </motion.button>
            );
          })}
        </div>

        <motion.button
          type="button"
          whileTap={{scale: 0.94}}
          disabled={syncingStores}
          onClick={handleRefreshStores}
          aria-label="Sync repositories and check source updates"
          title="Check source updates"
          className="liquid-glass-subtle flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-xs font-medium text-[#F5F7FA] hover:border-white/20 disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`h-4 w-4 ${syncingStores ? 'animate-spin text-white' : ''}`} />
          <span className="hidden sm:inline">{syncingStores ? 'Syncing...' : 'Check Updates'}</span>
        </motion.button>
      </div>

      {/* Auto-Update Sources Control Bar */}
      {(subTab === 'stores' || subTab === 'installed') && (
        <div className="liquid-glass-subtle flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F4F4F5]">Auto-Update Sources</p>
            <p className="text-[11px] text-[#94A3B8] leading-snug">
              {settings.autoUpdateExtensions !== false
                ? 'Automatically applies newer source versions from your added repositories & JSON feeds.'
                : 'Manual review mode — tap Check Updates to approve source updates yourself.'}
            </p>
          </div>
          <LiquidSwitch
            checked={settings.autoUpdateExtensions !== false}
            onChange={(next) => {
              void updateSettings({autoUpdateExtensions: next});
              notify(
                next
                  ? 'Auto-update enabled — sources will stay up to date automatically.'
                  : 'Auto-update paused — updates will appear here for manual approval.',
              );
            }}
            ariaLabel="Auto-Update Sources"
          />
        </div>
      )}

      {/* Live Extension Push Updates Banner */}
      <AnimatePresence initial={false}>
        {extensionUpdates.length > 0 && (subTab === 'stores' || subTab === 'installed') && (
          <motion.section
            key="extension-updates-card"
            initial={{opacity: 0, y: -8, scale: 0.99}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: -6, scale: 0.99}}
            transition={{duration: 0.22, ease: EASE_FLOW}}
            aria-label="Available extension updates"
            className="liquid-glass overflow-hidden rounded-3xl border border-white/18"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/18 bg-white/10 text-white">
                  <ArrowUpCircle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F5F7FA]">
                    Extension Updates Available{' '}
                    <span className="font-mono text-xs text-[#D4D4D8] tabular-nums">
                      ({extensionUpdates.length})
                    </span>
                  </p>
                  <p className="text-[11px] text-[#94A3B8]">
                    Pushed from your connected extension repositories
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{scale: 0.96}}
                disabled={updatingAll}
                onClick={() => void handleUpdateAll()}
                className="liquid-glass-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>{updatingAll ? 'Updating...' : 'Update All'}</span>
              </motion.button>
            </div>

            <div className="divide-y divide-white/[0.07] px-5">
              {extensionUpdates.map((item) => {
                const isUpdating = Boolean(installingIds[item.extension.id]);
                return (
                  <div
                    key={`ext_upd_${item.extension.id}`}
                    className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-[#F5F7FA]">
                          {item.extension.name}
                        </span>
                        <span className="font-mono text-[11px] text-[#E4E4E7] tabular-nums">
                          v{item.currentVersion} → v{item.latestVersion}
                        </span>
                        <span className="text-[11px] text-[#71717A]">· {item.storeName}</span>
                      </div>
                      {item.changelog && (
                        <p className="mt-0.5 text-xs text-[#94A3B8] line-clamp-2">
                          {item.changelog}
                        </p>
                      )}
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{scale: 0.95}}
                      disabled={isUpdating || updatingAll}
                      onClick={() => void handleUpdateSingle(item.extension.id)}
                      className="liquid-glass-subtle inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      <span>{isUpdating ? 'Updating...' : 'Update'}</span>
                    </motion.button>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Connected Animated Sub-Views */}
      <AnimatePresence mode="wait" initial={false}>
        {subTab === 'stores' && (
          <motion.div
            key="tab-stores"
            initial={{opacity: 0, y: 8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            transition={{duration: 0.2, ease: EASE_FLOW}}
            className="space-y-5"
          >
            {/* Global Extension Finder across added stores */}
            {extensionStores.length > 0 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  value={globalPkgSearch}
                  onChange={(e) => setGlobalPkgSearch(e.target.value)}
                  placeholder="Search extensions across your added repositories..."
                  className="liquid-glass-subtle min-h-[48px] w-full rounded-2xl pl-11 pr-10 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none transition-colors"
                />
                {globalPkgSearch && (
                  <button
                    type="button"
                    onClick={() => setGlobalPkgSearch('')}
                    aria-label="Clear extension search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#94A3B8] hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}

            {/* Instant Global Search Results */}
            <AnimatePresence>
              {globalPkgSearch.trim() && extensionStores.length > 0 && (
                <motion.section
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  exit={{opacity: 0, y: -4}}
                  transition={{duration: 0.18, ease: EASE_FLOW}}
                  className="liquid-glass overflow-hidden rounded-3xl"
                >
                  <div className="flex items-center justify-between border-b border-white/8 px-5 py-3">
                    <p className="text-xs font-medium text-[#94A3B8]">
                      Found{' '}
                      <span className="font-mono text-[#F5F7FA] tabular-nums">
                        {globalSearchMatches.length}
                      </span>{' '}
                      {globalSearchMatches.length === 1 ? 'extension' : 'extensions'} matching &ldquo;
                      {globalPkgSearch.trim()}&rdquo;
                    </p>
                  </div>

                  {globalSearchMatches.length === 0 ? (
                    <div className="px-5 py-8 text-center">
                      <p className="text-sm text-[#94A3B8]">
                        No extensions matched that query. Add another repository with + Add.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/8 px-5">
                      {globalSearchMatches.map(({pkg, storeName}) => {
                        const isInstalled = installedIds.has(pkg.id);
                        const pendingUpdate = updateByExtId.get(pkg.id);
                        const isInstalling = Boolean(installingIds[pkg.id]);

                        return (
                          <div
                            key={`global_${pkg.id}`}
                            className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-sm font-semibold text-[#F5F7FA]">
                                  {pkg.name}
                                </span>
                                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                                  {storeName} · v{pkg.version} · {pkg.formats}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-[#94A3B8]">{pkg.description}</p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isInstalled && onBrowseSource && (
                                <button
                                  type="button"
                                  onClick={() => onBrowseSource(pkg.id)}
                                  className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
                                >
                                  <Compass className="h-3.5 w-3.5 text-[#E4E4E7]" />
                                  <span>Browse</span>
                                </button>
                              )}

                              {pendingUpdate ? (
                                <motion.button
                                  type="button"
                                  whileTap={{scale: 0.96}}
                                  disabled={isInstalling}
                                  onClick={() => void handleUpdateSingle(pkg.id)}
                                  className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-60 whitespace-nowrap"
                                >
                                  <ArrowUpCircle className="h-3.5 w-3.5" />
                                  <span>
                                    {isInstalling
                                      ? 'Updating...'
                                      : `Update v${pendingUpdate.latestVersion}`}
                                  </span>
                                </motion.button>
                              ) : isInstalled ? (
                                <button
                                  type="button"
                                  onClick={() => void uninstallExtension(pkg.id)}
                                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 text-xs font-medium text-[#D4D4D8] hover:border-white/25 hover:bg-white/12 hover:text-white transition-colors whitespace-nowrap"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>Uninstall</span>
                                </button>
                              ) : (
                                <motion.button
                                  type="button"
                                  whileTap={{scale: 0.96}}
                                  disabled={isInstalling}
                                  onClick={() => void handleInstallPackage(pkg)}
                                  className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-60 whitespace-nowrap"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>{isInstalling ? 'Installing...' : 'Install'}</span>
                                </motion.button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>

            {/* Extension Store Repo Cards */}
            <section aria-label="Extension store repositories" className="space-y-3.5">
              {extensionStores.length === 0 ? (
                <div className="liquid-glass rounded-3xl px-6 py-14 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.06] text-[#E4E4E7]">
                    <Tag className="h-5 w-5" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <p className="text-base font-semibold text-[#F5F7FA]">
                      No extension repositories added
                    </p>
                    <p className="text-sm text-[#94A3B8] leading-relaxed">
                      Mudai starts clean with no pre-installed sources. Add an HTTPS extension repository URL (
                      <span className="font-mono text-xs text-[#CBD5E1]">index.min.json</span> or{' '}
                      <span className="font-mono text-xs text-[#CBD5E1]">index.pb</span>) or connect a Custom JSON source to install extensions and receive automatic updates.
                    </p>
                  </div>
                  <div className="pt-1">
                    <motion.button
                      type="button"
                      whileTap={{scale: 0.96}}
                      onClick={() => {
                        setStoreError(null);
                        setJsonError(null);
                        setAddModalTab('store');
                        setAddModalOpen(true);
                      }}
                      className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Add Repository</span>
                    </motion.button>
                  </div>
                </div>
              ) : (
                extensionStores.map((store) => {
                  const isBuiltInStore = Boolean(store.isBuiltIn);
                  const isExpanded = expandedStoreId === store.id;
                  const allStorePackages = getStorePackages(store.id);
                  const installedInStore = allStorePackages.filter((p) => installedIds.has(p.id)).length;
                  const installableOnlinePkgs = allStorePackages.filter(
                    (p) => p.category !== 'offline',
                  );
                  const remainingOnlineCount = installableOnlinePkgs.filter(
                    (p) => !installedIds.has(p.id),
                  ).length;
                  const isBatchInstalling = batchInstallingStoreId === store.id;
                  const storeSearch = storeSearchById[store.id] || '';
                  const storeCategory = storeCategoryById[store.id] || 'all';

                  const filteredPackages = allStorePackages.filter((pkg) => {
                    if (storeCategory === 'manhwa' && pkg.category !== 'manhwa' && pkg.category !== 'multi') {
                      return false;
                    }
                    if (storeCategory === 'manga' && pkg.category !== 'manga' && pkg.category !== 'multi') {
                      return false;
                    }
                    if (storeCategory === 'available' && installedIds.has(pkg.id)) {
                      return false;
                    }
                    if (storeCategory === 'installed' && !installedIds.has(pkg.id)) {
                      return false;
                    }
                    if (storeSearch.trim()) {
                      const q = storeSearch.trim().toLowerCase();
                      return (
                        pkg.name.toLowerCase().includes(q) ||
                        pkg.description.toLowerCase().includes(q) ||
                        pkg.tags.some((t) => t.toLowerCase().includes(q))
                      );
                    }
                    return true;
                  });

                  let hostLabel = store.repoUrl;
                  if (isBuiltInStore) {
                    hostLabel = 'Built-in';
                  } else {
                    try {
                      hostLabel = new URL(store.repoUrl).hostname;
                    } catch {
                      // keep raw
                    }
                  }

                  return (
                    <div
                      key={store.id}
                      className={`liquid-glass overflow-hidden rounded-3xl ${
                        isBuiltInStore
                          ? 'border border-white/22 shadow-[0_22px_48px_-20px_rgba(255,255,255,0.14)]'
                          : ''
                      }`}
                    >
                      {/* Store Header Row */}
                      <div className="p-4 sm:p-5">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStoreId((prev) => (prev === store.id ? null : store.id))
                            }
                            className="flex min-w-0 flex-1 items-start gap-3.5 text-left group"
                          >
                            {isBuiltInStore ? (
                              <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-gradient-to-b from-white/20 to-white/[0.06] text-base font-bold tracking-tight text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
                                M
                              </span>
                            ) : (
                              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.06] text-[#E2E8F0] group-hover:border-white/20 group-hover:text-white transition-colors">
                                <Tag className="h-4 w-4" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <h3 className="truncate text-base font-semibold text-[#F5F7FA]">
                                  {store.name}
                                </h3>
                                <span className="font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                                  {allStorePackages.length} {isBuiltInStore ? 'sources' : 'extensions'} · {installedInStore} installed
                                </span>
                              </div>
                              <p
                                className={`mt-0.5 truncate text-xs ${
                                  isBuiltInStore
                                    ? 'text-[#CBD5E1]'
                                    : 'font-mono text-[#64748B]'
                                }`}
                              >
                                {hostLabel}
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedStoreId((prev) => (prev === store.id ? null : store.id));
                            }}
                            aria-label={
                              isExpanded ? 'Collapse store extensions' : 'Expand store extensions'
                            }
                            aria-expanded={isExpanded}
                            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] text-[#CBD5E1] hover:border-white/20 hover:bg-white/12 hover:text-white active:scale-95 transition-colors"
                          >
                            <motion.span
                              animate={{rotate: isExpanded ? 180 : 0}}
                              transition={{duration: 0.18, ease: EASE_FLOW}}
                              className="inline-flex items-center justify-center"
                            >
                              <ChevronDown className="h-4 w-4" />
                            </motion.span>
                          </button>
                        </div>

                        {/* Store Action Strip */}
                        <div className="mt-3 flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                          <p className="min-w-0 flex-1 text-xs text-[#94A3B8] leading-relaxed">
                            {store.description}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto shrink-0">
                            {isBuiltInStore ? (
                              <>
                                {onBrowseSource && installedInStore > 0 && (
                                  <motion.button
                                    type="button"
                                    whileTap={{scale: 0.96}}
                                    onClick={() => onBrowseSource('all')}
                                    className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#E4E4E7] hover:text-white transition-colors whitespace-nowrap"
                                  >
                                    <Compass className="h-3.5 w-3.5" />
                                    <span>Browse</span>
                                  </motion.button>
                                )}
                                {remainingOnlineCount > 0 ? (
                                  <motion.button
                                    type="button"
                                    whileTap={{scale: 0.96}}
                                    disabled={isBatchInstalling}
                                    onClick={() => void handleInstallAllFromStore(store.id, store.name)}
                                    className="liquid-glass-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-60 whitespace-nowrap"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    <span>
                                      {isBatchInstalling
                                        ? 'Installing...'
                                        : remainingOnlineCount === 1
                                          ? 'Install Mudai'
                                          : `Install All (${remainingOnlineCount})`}
                                    </span>
                                  </motion.button>
                                ) : (
                                  <span className="inline-flex min-h-[38px] items-center gap-1.5 px-2 text-xs font-medium text-[#D4D4D8] whitespace-nowrap">
                                    <Check className="h-3.5 w-3.5 text-white" />
                                    <span>Active</span>
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                {store.websiteUrl && (
                                  <a
                                    href={store.websiteUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${store.name} website`}
                                    title="Website"
                                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#CBD5E1] hover:bg-white/8 hover:text-white transition-colors"
                                  >
                                    <Globe className="h-[18px] w-[18px]" />
                                  </a>
                                )}
                                {store.communityUrl && (
                                  <a
                                    href={store.communityUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open ${store.name} community`}
                                    title="Community / Repo"
                                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#CBD5E1] hover:bg-white/8 hover:text-white transition-colors"
                                  >
                                    <MessageSquare className="h-[18px] w-[18px]" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleCopyUrl(store.repoUrl, store.name)}
                                  aria-label={`Copy ${store.name} repository URL`}
                                  title="Copy repo URL"
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#CBD5E1] hover:bg-white/8 hover:text-white transition-colors"
                                >
                                  <Copy className="h-[18px] w-[18px]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void removeExtensionStore(store.id)}
                                  aria-label={`Delete ${store.name} store`}
                                  title="Remove store"
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#D4D4D8] hover:bg-white/10 hover:text-white transition-colors"
                                >
                                  <Trash2 className="h-[18px] w-[18px]" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Animated Store Package Explorer */}
                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{opacity: 0, height: 0}}
                            animate={{opacity: 1, height: 'auto'}}
                            exit={{opacity: 0, height: 0}}
                            transition={{duration: 0.26, ease: EASE_FLOW}}
                            className="overflow-hidden border-t border-white/10 bg-black/35"
                          >
                            {/* Per-Store Search & Category Filters (only for larger external repos) */}
                            {allStorePackages.length > 3 && (
                              <div className="flex flex-col gap-2.5 border-b border-white/8 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                                <div className="relative flex-1 max-w-sm">
                                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                                  <input
                                    type="text"
                                    value={storeSearch}
                                    onChange={(e) =>
                                      setStoreSearchById((prev) => ({
                                        ...prev,
                                        [store.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={`Search inside ${store.name}...`}
                                    className="min-h-[38px] w-full rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-8 text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                                  />
                                  {storeSearch && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setStoreSearchById((prev) => ({...prev, [store.id]: ''}))
                                      }
                                      aria-label="Clear store search"
                                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-white"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                                  {(
                                    [
                                      ['all', 'All'],
                                      ['available', 'Available'],
                                      ['installed', 'Installed'],
                                      ['manhwa', 'Manhwa'],
                                      ['manga', 'Manga'],
                                    ] as const
                                  ).map(([cat, label]) => {
                                    const active = storeCategory === cat;
                                    return (
                                      <button
                                        key={cat}
                                        type="button"
                                        onClick={() =>
                                          setStoreCategoryById((prev) => ({
                                            ...prev,
                                            [store.id]: cat,
                                          }))
                                        }
                                        className={`min-h-[34px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                          active
                                            ? 'bg-white text-black'
                                            : 'bg-white/[0.04] text-[#94A3B8] hover:bg-white/[0.08] hover:text-white'
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Store Extensions Rows */}
                            {filteredPackages.length === 0 ? (
                              <div className="px-5 py-8 text-center text-xs text-[#94A3B8]">
                                No extensions match this filter inside {store.name}.
                              </div>
                            ) : (
                              <div className="divide-y divide-white/[0.07] px-4 sm:px-5">
                                {filteredPackages.map((pkg) => {
                                  const isInstalled = installedIds.has(pkg.id);
                                  const installedObj = extensions.find((e) => e.id === pkg.id);
                                  const isActive = isInstalled && Boolean(installedObj?.enabled);
                                  const pendingUpdate = updateByExtId.get(pkg.id);
                                  const isInstalling = Boolean(installingIds[pkg.id]);

                                  return (
                                    <div
                                      key={`${store.id}_${pkg.id}`}
                                      className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                          <span className="text-sm font-semibold text-[#F5F7FA]">
                                            {pkg.name}
                                          </span>
                                          <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                                            {pkg.featured ? 'Core · ' : ''}
                                            {pendingUpdate
                                              ? `v${pendingUpdate.currentVersion} → v${pendingUpdate.latestVersion}`
                                              : `v${pkg.version}`}{' '}
                                            · {pkg.language.toUpperCase()} · {pkg.formats}
                                          </span>
                                        </div>
                                        <p className="mt-0.5 text-xs text-[#94A3B8] leading-relaxed">
                                          {pkg.description}
                                        </p>
                                        <p className="mt-1 text-[11px] text-[#64748B]">
                                          {pkg.tags.join(' · ')}
                                          {pkg.hasScanlators ? ' · Scanlator filter ready' : ''}
                                        </p>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {isActive && onBrowseSource && (
                                          <motion.button
                                            type="button"
                                            whileTap={{scale: 0.96}}
                                            onClick={() => onBrowseSource(pkg.id)}
                                            className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
                                          >
                                            <Compass className="h-3.5 w-3.5 text-[#E4E4E7]" />
                                            <span>Browse</span>
                                          </motion.button>
                                        )}

                                        {pendingUpdate ? (
                                          <motion.button
                                            type="button"
                                            whileTap={{scale: 0.96}}
                                            disabled={isInstalling}
                                            onClick={() => void handleUpdateSingle(pkg.id)}
                                            className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-60 whitespace-nowrap"
                                          >
                                            <ArrowUpCircle className="h-3.5 w-3.5" />
                                            <span>
                                              {isInstalling
                                                ? 'Updating...'
                                                : `Update v${pendingUpdate.latestVersion}`}
                                            </span>
                                          </motion.button>
                                        ) : isActive ? (
                                          <div className="flex items-center gap-1.5">
                                            <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/22 bg-white/10 px-3.5 text-xs font-semibold text-white whitespace-nowrap">
                                              <Check className="h-3.5 w-3.5" />
                                              <span>Installed</span>
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => void uninstallExtension(pkg.id)}
                                              aria-label={`Uninstall ${pkg.name}`}
                                              title="Uninstall extension"
                                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#A1A1AA] hover:border-white/25 hover:bg-white/12 hover:text-white transition-colors"
                                            >
                                              <Trash2 className="h-4 w-4" />
                                            </button>
                                          </div>
                                        ) : (
                                          <motion.button
                                            type="button"
                                            whileTap={{scale: 0.96}}
                                            disabled={isInstalling}
                                            onClick={() => void handleInstallPackage(pkg)}
                                            className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white transition-opacity disabled:opacity-60 whitespace-nowrap"
                                          >
                                            <Download
                                              className={`h-3.5 w-3.5 ${
                                                isInstalling ? 'animate-bounce' : ''
                                              }`}
                                            />
                                            <span>{isInstalling ? 'Installing...' : 'Install'}</span>
                                          </motion.button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })
              )}
            </section>

            {/* Strict Verification Notice */}
            <div className="liquid-glass-subtle flex items-start gap-3 rounded-2xl px-4 py-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#E4E4E7]" />
              <p className="text-xs leading-relaxed text-[#94A3B8]">
                Connect any HTTPS extension repository (
                <span className="font-mono text-[#CBD5E1]">index.min.json</span> or{' '}
                <span className="font-mono text-[#CBD5E1]">index.pb</span>). Mudai checks connected repositories automatically and pushes extension updates right here.
              </p>
            </div>
          </motion.div>
        )}

        {subTab === 'installed' && (
          <motion.div
            key="tab-installed"
            initial={{opacity: 0, y: 8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            transition={{duration: 0.2, ease: EASE_FLOW}}
            className="space-y-5"
          >
            {sortedExtensions.length === 0 ? (
              <div className="liquid-glass rounded-3xl px-6 py-12 text-center">
                <p className="text-base font-semibold text-[#F5F7FA]">No extensions installed</p>
                <p className="mt-1.5 text-sm text-[#94A3B8]">
                  Add a repository in the Stores tab and install the extensions you want to read from.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('stores')}
                  className="liquid-glass-accent mt-5 min-h-[44px] rounded-xl px-5 text-xs font-semibold text-white"
                >
                  Open Stores
                </button>
              </div>
            ) : (
              <div className="liquid-glass divide-y divide-white/8 rounded-3xl px-4 sm:px-5">
                {sortedExtensions.map((ext) => {
                  const pendingUpdate = updateByExtId.get(ext.id);
                  const isUpdating = Boolean(installingIds[ext.id]);
                  return (
                  <div
                    key={ext.id}
                    className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h3 className="truncate text-sm font-semibold text-[#F5F7FA]">
                          {ext.name}
                        </h3>
                        <span className="font-mono text-[11px] uppercase text-[#64748B] tabular-nums">
                          {ext.language}
                          {pendingUpdate
                            ? ` · v${pendingUpdate.currentVersion} → v${pendingUpdate.latestVersion}`
                            : ext.version
                              ? ` · v${ext.version}`
                              : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                        {ext.description}
                      </p>
                      {ext.type === 'custom_json' && (
                        <p className="mt-1 truncate font-mono text-[11px] text-[#64748B]">
                          {ext.endpointUrl}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {pendingUpdate && (
                        <motion.button
                          type="button"
                          whileTap={{scale: 0.96}}
                          disabled={isUpdating}
                          onClick={() => void handleUpdateSingle(ext.id)}
                          className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white disabled:opacity-60 whitespace-nowrap"
                        >
                          <ArrowUpCircle className="h-3.5 w-3.5" />
                          <span>{isUpdating ? 'Updating...' : 'Update'}</span>
                        </motion.button>
                      )}

                      {ext.enabled && onBrowseSource && (
                        <button
                          type="button"
                          onClick={() => onBrowseSource(ext.id)}
                          className="liquid-glass-subtle inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
                        >
                          <Compass className="h-3.5 w-3.5 text-[#E4E4E7]" />
                          <span>Open</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void toggleExtensionPinned(ext.id)}
                        aria-label={ext.pinned ? `Unpin ${ext.name}` : `Pin ${ext.name}`}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-colors ${
                          ext.pinned
                            ? 'bg-white/16 text-white border border-white/25'
                            : 'bg-white/[0.04] text-[#71717A] hover:text-white border border-white/8'
                        }`}
                      >
                        <Pin className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void (ext.type === 'custom_json'
                            ? removeCustomExtension(ext.id)
                            : uninstallExtension(ext.id))
                        }
                        aria-label={`Uninstall ${ext.name}`}
                        title="Uninstall extension"
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/8 bg-white/[0.04] text-[#A1A1AA] hover:border-white/25 hover:bg-white/12 hover:text-white transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={ext.enabled}
                        aria-label={`Toggle ${ext.name}`}
                        onClick={() => void toggleExtensionEnabled(ext.id)}
                        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                          ext.enabled ? 'liquid-prism-fill' : 'bg-white/15'
                        }`}
                      >
                        <motion.span
                          layout
                          transition={SPRING_SNAPPY}
                          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm ${
                            ext.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {/* Collapsible Local Device Chapter Import */}
            <div className="liquid-glass rounded-3xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowLocalImporter((v) => !v)}
                className="flex min-h-[56px] w-full items-center justify-between px-5 py-3 text-left hover:bg-white/[0.03] transition-colors"
              >
                <span className="flex items-center gap-2.5 text-sm font-semibold text-[#F5F7FA]">
                  <FolderUp className="h-4 w-4 text-[#E4E4E7]" />
                  <span>Import Local Chapter Images (Offline)</span>
                </span>
                <motion.span
                  animate={{rotate: showLocalImporter ? 180 : 0}}
                  transition={{duration: 0.2, ease: EASE_FLOW}}
                >
                  <ChevronDown className="h-4 w-4 text-[#A1A1AA]" />
                </motion.span>
              </button>

              <AnimatePresence initial={false}>
                {showLocalImporter && (
                  <motion.form
                    initial={{opacity: 0, height: 0}}
                    animate={{opacity: 1, height: 'auto'}}
                    exit={{opacity: 0, height: 0}}
                    transition={{duration: 0.24, ease: EASE_FLOW}}
                    onSubmit={(e) => void handleImportLocal(e)}
                    className="overflow-hidden border-t border-white/8 p-5 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                          Title
                        </label>
                        <input
                          type="text"
                          required
                          value={packTitle}
                          onChange={(e) => setPackTitle(e.target.value)}
                          placeholder="Series title"
                          className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                          Author
                        </label>
                        <input
                          type="text"
                          value={packAuthor}
                          onChange={(e) => setPackAuthor(e.target.value)}
                          placeholder="Author name"
                          className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                          Chapter #
                        </label>
                        <input
                          type="text"
                          value={packChapterNum}
                          onChange={(e) => setPackChapterNum(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-sm text-[#F4F4F5] focus:border-white/30 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                          Format
                        </label>
                        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/[0.04] p-1 border border-white/10">
                          {(['manhwa', 'manga'] as const).map((fmt) => (
                            <button
                              key={fmt}
                              type="button"
                              onClick={() => setPackFormat(fmt)}
                              className={`min-h-[34px] rounded-lg text-xs font-medium capitalize transition-colors ${
                                packFormat === fmt ? 'liquid-glass-accent text-white' : 'text-[#A1A1AA]'
                              }`}
                            >
                              {fmt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                        Page Images (sorted by filename)
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => setPackFiles(Array.from(e.target.files || []))}
                        className="block w-full text-xs text-[#A1A1AA] file:mr-3 file:min-h-[40px] file:rounded-xl file:border-0 file:bg-white/10 file:px-4 file:text-xs file:font-semibold file:text-[#F4F4F5] hover:file:bg-white/15"
                      />
                      {packFiles.length > 0 && (
                        <p className="mt-1.5 font-mono text-xs text-[#E4E4E7] tabular-nums">
                          {packFiles.length} {packFiles.length === 1 ? 'page' : 'pages'} selected
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={importingPack || packFiles.length === 0}
                      className="liquid-glass-accent inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-45 transition-opacity"
                    >
                      <FolderUp className="h-4 w-4" />
                      <span>{importingPack ? 'Saving Offline...' : 'Import to Library'}</span>
                    </button>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}

        {subTab === 'scanlators' && (
          <motion.div
            key="tab-scanlators"
            initial={{opacity: 0, y: 8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            transition={{duration: 0.2, ease: EASE_FLOW}}
            className="space-y-5"
          >
            {/* Scanlator Filter Overview & Quick Add */}
            <section className="liquid-glass rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-[#F4F4F5]">
                    <Filter className="h-4 w-4 text-[#E4E4E7]" />
                    <span>Scanlator Filter</span>
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA] max-w-xl">
                    Prioritize your favorite scanlation groups or hide groups you do not want. You can also filter scanlators directly inside any series chapter list.
                  </p>
                </div>

                {scanlatorFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearScanlatorFilters()}
                    className="min-h-[38px] rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-xs font-medium text-[#D4D4D8] hover:text-white transition-colors whitespace-nowrap"
                  >
                    Clear all filters
                  </button>
                )}
              </div>

              {/* Add custom scanlator rule */}
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={scanlatorInput}
                  onChange={(e) => setScanlatorInput(e.target.value)}
                  placeholder="Enter group name (e.g. No Group)..."
                  className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!scanlatorInput.trim()}
                    onClick={() => {
                      void togglePreferScanlator(scanlatorInput);
                      setScanlatorInput('');
                    }}
                    className="liquid-glass-accent inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-40 whitespace-nowrap"
                  >
                    <Star className="h-3.5 w-3.5" />
                    <span>Prioritize</span>
                  </button>
                  <button
                    type="button"
                    disabled={!scanlatorInput.trim()}
                    onClick={() => {
                      void toggleBlockScanlator(scanlatorInput);
                      setScanlatorInput('');
                    }}
                    className="liquid-glass-subtle inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-[#D4D4D8] hover:bg-white/12 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Filter Out</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Active Prioritized & Hidden Lists */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="liquid-glass rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#F4F4F5]">Prioritized Scanlators</h3>
                  <span className="font-mono text-xs text-[#E4E4E7] tabular-nums">
                    {preferredScanlators.length}
                  </span>
                </div>
                {preferredScanlators.length === 0 ? (
                  <p className="text-xs text-[#71717A]">
                    None prioritized yet. Star a scanlator here or inside a manga&apos;s chapter list to pick it first automatically.
                  </p>
                ) : (
                  <div className="divide-y divide-white/8">
                    {preferredScanlators.map((name) => (
                      <div key={name} className="flex items-center justify-between py-2.5">
                        <span className="text-sm text-[#F4F4F5]">{name}</span>
                        <button
                          type="button"
                          onClick={() => void togglePreferScanlator(name)}
                          className="text-xs text-[#A1A1AA] hover:text-white px-2 py-1"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="liquid-glass rounded-3xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#F4F4F5]">Filtered Out (Hidden)</h3>
                  <span className="font-mono text-xs text-[#D4D4D8] tabular-nums">
                    {blockedScanlators.length}
                  </span>
                </div>
                {blockedScanlators.length === 0 ? (
                  <p className="text-xs text-[#71717A]">
                    No scanlators are filtered out. Any group you hide here or in a series chapter list stays hidden across Mudai.
                  </p>
                ) : (
                  <div className="divide-y divide-white/8">
                    {blockedScanlators.map((name) => (
                      <div key={name} className="flex items-center justify-between py-2.5">
                        <span className="text-sm text-[#D4D4D8]">{name}</span>
                        <button
                          type="button"
                          onClick={() => void toggleBlockScanlator(name)}
                          className="text-xs text-white hover:underline px-2 py-1"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Soft-White "+ Add" Button */}
      <motion.button
        type="button"
        whileHover={{scale: 1.03}}
        whileTap={{scale: 0.95}}
        transition={SPRING_SNAPPY}
        onClick={() => {
          setStoreError(null);
          setJsonError(null);
          setAddModalOpen(true);
        }}
        className="fixed bottom-24 right-4 z-30 inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#F7F6F2] px-5 text-sm font-semibold text-[#0F1117] shadow-[0_14px_34px_rgba(0,0,0,0.75)] ring-1 ring-white/40 hover:bg-white transition-colors"
      >
        <Plus className="h-4 w-4 stroke-[2.5]" />
        <span>Add</span>
      </motion.button>

      {/* Animated Liquid Glass Add Extension Store / Custom Source Modal */}
      <AnimatePresence>
        {addModalOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4"
            onClick={() => setAddModalOpen(false)}
          >
            <motion.div
              initial={{opacity: 0, y: 28, scale: 0.97}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 20, scale: 0.97}}
              transition={SPRING_SNAPPY}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass-modal w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 pb-safe space-y-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-[#F5F7FA]">Add Extension Store</h3>
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  aria-label="Close modal"
                  className="flex min-h-[40px] min-w-[40px] -mr-2 items-center justify-center rounded-xl text-[#94A3B8] hover:bg-white/8 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/[0.04] p-1 border border-white/8">
                <button
                  type="button"
                  onClick={() => setAddModalTab('store')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    addModalTab === 'store' ? 'liquid-glass-accent text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  Store Repo URL
                </button>
                <button
                  type="button"
                  onClick={() => setAddModalTab('custom_json')}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
                    addModalTab === 'custom_json' ? 'liquid-glass-accent text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  Custom JSON Source
                </button>
              </div>

              {addModalTab === 'store' ? (
                <form onSubmit={(e) => void handleAddStoreSubmit(e)} className="space-y-4">
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    Paste any HTTPS extension repository URL. Mudai verifies the endpoint and syncs available extensions and updates automatically.
                  </p>

                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                      Repository URL (HTTPS index.min.json or index.pb)
                    </label>
                    <input
                      type="url"
                      required
                      value={storeUrlInput}
                      onChange={(e) => setStoreUrlInput(e.target.value)}
                      placeholder="https://raw.githubusercontent.com/.../index.min.json"
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-xs text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                        Store Name (optional)
                      </label>
                      <input
                        type="text"
                        value={storeNameInput}
                        onChange={(e) => setStoreNameInput(e.target.value)}
                        placeholder="e.g. Community Repo"
                        className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                        Website URL (optional)
                      </label>
                      <input
                        type="url"
                        value={storeSiteInput}
                        onChange={(e) => setStoreSiteInput(e.target.value)}
                        placeholder="https://..."
                        className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                      />
                    </div>
                  </div>

                  {storeError && <p className="text-xs text-[#D4D4D8]">{storeError}</p>}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAddModalOpen(false)}
                      className="min-h-[44px] rounded-xl px-4 text-xs font-medium text-[#A1A1AA] hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={addingStore}
                      className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{addingStore ? 'Validating...' : 'Add Store'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={(e) => void handleAddJsonSubmit(e)} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-[#A1A1AA]">
                      Connect any HTTPS JSON catalog feed directly.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowSchema((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#E4E4E7] hover:underline"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      <span>{showSchema ? 'Hide Schema' : 'Schema'}</span>
                    </button>
                  </div>

                  {showSchema && (
                    <div className="rounded-2xl border border-white/8 bg-black/70 p-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[11px] text-[#A1A1AA]">catalog.json</span>
                        <button
                          type="button"
                          onClick={() => void handleCopySchema()}
                          className="inline-flex items-center gap-1 text-xs text-[#E4E4E7]"
                        >
                          {copiedSchema ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedSchema ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <pre className="max-h-40 overflow-auto font-mono text-[11px] text-[#D4D4D8]">
                        {CUSTOM_EXTENSION_SCHEMA_EXAMPLE}
                      </pre>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                      JSON Catalog URL
                    </label>
                    <input
                      type="url"
                      required
                      value={jsonUrlInput}
                      onChange={(e) => setJsonUrlInput(e.target.value)}
                      placeholder="https://example.com/catalog.json"
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1.5">
                      Display Name (optional)
                    </label>
                    <input
                      type="text"
                      value={jsonNameInput}
                      onChange={(e) => setJsonNameInput(e.target.value)}
                      placeholder="Defaults to manifest name"
                      className="min-h-[44px] w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-white/30 focus:outline-none"
                    />
                  </div>

                  {jsonError && <p className="text-xs text-[#D4D4D8]">{jsonError}</p>}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAddModalOpen(false)}
                      className="min-h-[44px] rounded-xl px-4 text-xs font-medium text-[#94A3B8] hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={addingJson}
                      className="liquid-glass-accent inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{addingJson ? 'Validating...' : 'Install Source'}</span>
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
