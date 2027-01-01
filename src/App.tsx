import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Mic,
  Moon,
  PhoneCall,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSettings,
  CallFilter,
  CallRecording,
  DEFAULT_SETTINGS,
  NavTab,
  TagDefinition,
} from './types';
import {
  deleteRecording,
  deleteRecordingsBulk,
  deleteTag,
  getAllRecordings,
  getAllTags,
  getSettings,
  saveRecording,
  saveSettings,
  saveTag,
} from './lib/db';
import {
  extractAudioMetadata,
  formatCallDate,
  formatDuration,
  getRetentionInfo,
} from './lib/audioUtils';
import {
  importPendingNativeRecordings,
  syncNativeRecorderSettings,
} from './lib/nativeCallRecorder';
import { ConfirmDialog } from './components/ConfirmDialog';
import { RecordView } from './components/RecordView';
import { RecordingDetail } from './components/RecordingDetail';
import { SettingsView } from './components/SettingsView';
import { TagsView } from './components/TagsView';

const QUICK_TAG_COLORS = ['#0F766E', '#1D4ED8', '#6D28D9', '#B45309', '#BE123C', '#0369A1'];

interface PendingConfirm {
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  action: () => Promise<void>;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('calls');
  const [recordings, setRecordings] = useState<CallRecording[]>([]);
  const [tags, setTags] = useState<TagDefinition[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [callFilter, setCallFilter] = useState<CallFilter>('all');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [expiredBannerDismissed, setExpiredBannerDismissed] = useState(false);

  const quickImportRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const importingNativeRef = useRef(false);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  };

  const checkPendingNativeCalls = async () => {
    if (importingNativeRef.current) return;
    importingNativeRef.current = true;
    try {
      const count = await importPendingNativeRecordings(async (recording, blob) => {
        await saveRecording(recording, blob);
        setRecordings((prev) => {
          if (prev.some((r) => r.id === recording.id)) return prev;
          return [recording, ...prev];
        });
        setSelectedId((prev) => prev ?? recording.id);
      });
      if (count > 0) {
        showToast(
          count === 1
            ? 'Imported 1 recorded call.'
            : `Imported ${count} recorded calls.`
        );
      }
    } finally {
      importingNativeRef.current = false;
    }
  };

  // Load IndexedDB state on startup
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [loadedRecs, loadedTags, loadedSettings] = await Promise.all([
          getAllRecordings(),
          getAllTags(),
          getSettings(),
        ]);
        if (!mounted) return;
        setRecordings(loadedRecs);
        setTags(loadedTags);
        setSettings(loadedSettings);
        if (loadedRecs.length > 0) {
          setSelectedId(loadedRecs[0].id);
        }
        await syncNativeRecorderSettings(loadedSettings);
        await checkPendingNativeCalls();
      } catch {
        showToast('Local storage could not be initialized.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Re-check for newly captured native call recordings whenever the user returns to the app
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void checkPendingNativeCalls();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.darkMode]);

  // Support Android back button / edge swipe when mobile detail sheet is open
  useEffect(() => {
    const handlePopState = () => {
      setMobileDetailOpen(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openMobileDetail = (id: string) => {
    setSelectedId(id);
    if (!mobileDetailOpen) {
      window.history.pushState({ linevaultDetail: true }, '');
      setMobileDetailOpen(true);
    }
  };

  const closeMobileDetail = () => {
    setMobileDetailOpen(false);
    if (window.history.state?.linevaultDetail) {
      window.history.back();
    }
  };

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    void saveSettings(next);
    void syncNativeRecorderSettings(next);
  };

  const handleSaveRecording = async (recording: CallRecording, blob: Blob) => {
    await saveRecording(recording, blob);
    setRecordings((prev) => [recording, ...prev]);
    setActiveTab('calls');
    openMobileDetail(recording.id);
    showToast('Call recording saved locally.');
  };

  const handleUpdateRecording = (updated: CallRecording) => {
    setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    void saveRecording(updated);
  };

  const executeDeleteRecording = async (recording: CallRecording) => {
    await deleteRecording(recording.id);
    setRecordings((prev) => {
      const remaining = prev.filter((r) => r.id !== recording.id);
      if (selectedId === recording.id) {
        setSelectedId(remaining[0]?.id ?? null);
        setMobileDetailOpen(false);
      }
      return remaining;
    });
    showToast('Recording deleted.');
  };

  const handleRequestDeleteRecording = (recording: CallRecording) => {
    if (!settings.confirmBeforeDelete) {
      void executeDeleteRecording(recording);
      return;
    }
    setPendingConfirm({
      title: 'Delete this recording?',
      description:
        'This permanently removes the audio file, tags, and notes from this device.',
      items: [`${recording.contactName} · ${formatCallDate(recording.createdAt)}`],
      confirmLabel: 'Delete recording',
      tone: 'danger',
      action: () => executeDeleteRecording(recording),
    });
  };

  const expiredRecordings = useMemo(
    () => recordings.filter((r) => getRetentionInfo(r, settings.retentionDays).isExpired),
    [recordings, settings.retentionDays]
  );

  const handleRequestCleanExpired = () => {
    if (expiredRecordings.length === 0) return;
    setPendingConfirm({
      title: `Delete ${expiredRecordings.length} expired recording${expiredRecordings.length === 1 ? '' : 's'}?`,
      description: `These recordings are older than your ${settings.retentionDays}-day retention setting and are not marked Keep forever.`,
      items: expiredRecordings.map((r) => `${r.contactName} · ${formatCallDate(r.createdAt)}`),
      confirmLabel: `Delete ${expiredRecordings.length} expired`,
      tone: 'danger',
      action: async () => {
        const ids = expiredRecordings.map((r) => r.id);
        await deleteRecordingsBulk(ids);
        setRecordings((prev) => {
          const next = prev.filter((r) => !ids.includes(r.id));
          if (selectedId && ids.includes(selectedId)) {
            setSelectedId(next[0]?.id ?? null);
            setMobileDetailOpen(false);
          }
          return next;
        });
        showToast(`Removed ${ids.length} expired recording${ids.length === 1 ? '' : 's'}.`);
      },
    });
  };

  const handleCreateTag = (name: string, color: string): TagDefinition => {
    const newTag: TagDefinition = {
      id: `tag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      color,
    };
    setTags((prev) => [...prev, newTag]);
    void saveTag(newTag);
    showToast(`Tag "${name}" created.`);
    return newTag;
  };

  const handleQuickCreateTag = (name: string): TagDefinition => {
    const color = QUICK_TAG_COLORS[tags.length % QUICK_TAG_COLORS.length];
    return handleCreateTag(name, color);
  };

  const handleRequestDeleteTag = (tag: TagDefinition) => {
    setPendingConfirm({
      title: `Delete tag "${tag.name}"?`,
      description: 'The tag will be removed from all recordings. Your recordings will not be deleted.',
      confirmLabel: 'Delete tag',
      tone: 'danger',
      action: async () => {
        await deleteTag(tag.id);
        setTags((prev) => prev.filter((t) => t.id !== tag.id));
        if (activeTagFilter === tag.id) setActiveTagFilter(null);
        const updatedList = recordings.map((r) =>
          r.tagIds.includes(tag.id)
            ? { ...r, tagIds: r.tagIds.filter((id) => id !== tag.id) }
            : r
        );
        setRecordings(updatedList);
        for (const r of updatedList) {
          if (recordings.find((orig) => orig.id === r.id)?.tagIds.length !== r.tagIds.length) {
            await saveRecording(r);
          }
        }
        showToast(`Deleted tag "${tag.name}".`);
      },
    });
  };

  const handleQuickImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const meta = await extractAudioMetadata(file, 72);
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const recording: CallRecording = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        contactName: baseTitle || 'Imported Recording',
        phoneNumber: '',
        direction: 'incoming',
        createdAt: Date.now(),
        durationSeconds: meta.durationSeconds,
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        channels: meta.channels,
        waveformYou: meta.waveformYou,
        waveformCaller: meta.waveformCaller,
        tagIds: [],
        notes: '',
        bookmarks: [],
        keepForever: false,
        autoRecorded: false,
        captureSource: 'import',
      };
      await handleSaveRecording(recording, file);
    } catch {
      showToast('Could not import that audio file.');
    }
  };

  const filteredRecordings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recordings.filter((r) => {
      if (activeTagFilter && !r.tagIds.includes(activeTagFilter)) return false;

      if (callFilter === 'kept' && !r.keepForever) return false;
      if (callFilter === 'incoming' && r.direction !== 'incoming') return false;
      if (callFilter === 'outgoing' && r.direction !== 'outgoing') return false;
      if (callFilter === 'expiring') {
        const info = getRetentionInfo(r, settings.retentionDays);
        if (!info.isExpiringSoon) return false;
      }

      if (!q) return true;
      const tagNames = r.tagIds
        .map((id) => tags.find((t) => t.id === id)?.name || '')
        .join(' ');
      return (
        r.contactName.toLowerCase().includes(q) ||
        r.phoneNumber.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q) ||
        tagNames.toLowerCase().includes(q)
      );
    });
  }, [recordings, searchQuery, callFilter, activeTagFilter, tags, settings.retentionDays]);

  const selectedRecording = useMemo(
    () => recordings.find((r) => r.id === selectedId) ?? null,
    [recordings, selectedId]
  );

  const keptForeverCount = useMemo(
    () => recordings.filter((r) => r.keepForever).length,
    [recordings]
  );

  const navItems: { id: NavTab; label: string; icon: typeof PhoneCall }[] = [
    { id: 'calls', label: 'Calls', icon: PhoneCall },
    { id: 'record', label: 'Record', icon: Mic },
    { id: 'tags', label: 'Tags', icon: Tag },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const activeTagObj = activeTagFilter ? tags.find((t) => t.id === activeTagFilter) ?? null : null;

  return (
    <div className="min-h-screen bg-[#F4F6F9] dark:bg-[#0C0F14] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      <input
        ref={quickImportRef}
        type="file"
        accept="audio/*"
        onChange={(e) => void handleQuickImportFile(e)}
        className="hidden"
      />

      {/* Desktop Left Sidebar Rail */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151C] sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            LineVault
          </span>
          <button
            type="button"
            onClick={() => handleUpdateSettings({ ...settings, darkMode: !settings.darkMode })}
            aria-label={settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            {settings.darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Primary navigation">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full min-h-[44px] flex items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800/80 px-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('record');
                setMobileDetailOpen(false);
              }}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors shadow-sm"
            >
              <span className="h-2 w-2 rounded-full bg-white" aria-hidden="true" />
              Record Call
            </button>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800/80 space-y-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <div className="flex items-center justify-between">
            <span>Storage</span>
            <span className="font-semibold text-slate-700 dark:text-slate-200">On device</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Retention</span>
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {settings.retentionDays === 0 ? 'Never delete' : `${settings.retentionDays} days`}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Kept forever</span>
            <span className="font-semibold text-teal-700 dark:text-teal-400">{keptForeverCount}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Top Header (safe-area aware) */}
      <header className="lg:hidden sticky top-0 z-30 pt-safe flex items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-[#11151C]/90 backdrop-blur-md px-4 min-h-[56px] shrink-0">
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          LineVault
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handleUpdateSettings({ ...settings, darkMode: !settings.darkMode })}
            aria-label={settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300"
          >
            {settings.darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        {activeTab === 'calls' && (
          <div className="flex-1 flex flex-col lg:grid lg:grid-cols-[minmax(320px,420px)_1fr] lg:h-screen lg:overflow-hidden">
            {/* Call List Pane */}
            <section className="flex flex-col lg:border-r lg:border-slate-200 lg:dark:border-slate-800 lg:h-screen lg:overflow-hidden bg-[#F4F6F9] dark:bg-[#0C0F14]">
              <div className="p-4 sm:p-5 space-y-3 shrink-0 border-b border-slate-200/70 dark:border-slate-800/70 bg-white/70 dark:bg-[#11151C]/70">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                    Recordings
                  </h1>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => quickImportRef.current?.click()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('record')}
                      className="lg:hidden min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 transition-colors whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Record
                    </button>
                  </div>
                </div>

                {/* Search */}
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search callers, numbers, tags, notes"
                    aria-label="Search recordings"
                    className="min-h-[42px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  />
                </div>

                {/* Interactive Filter Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'kept', label: 'Kept forever' },
                    { id: 'expiring', label: 'Expiring soon' },
                    { id: 'incoming', label: 'Incoming' },
                    { id: 'outgoing', label: 'Outgoing' },
                  ] as const).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCallFilter(id)}
                      className={`min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                        callFilter === id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {activeTagObj && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: activeTagObj.color }}
                        aria-hidden="true"
                      />
                      Filtered by {activeTagObj.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTagFilter(null)}
                      className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-semibold hover:underline"
                    >
                      <X className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  </div>
                )}

                {expiredRecordings.length > 0 && !expiredBannerDismissed && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <span>
                      {expiredRecordings.length} expired{' '}
                      {expiredRecordings.length === 1 ? 'recording' : 'recordings'} past{' '}
                      {settings.retentionDays}d retention
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleRequestCleanExpired}
                        className="font-semibold underline hover:text-amber-700 dark:hover:text-amber-100"
                      >
                        Review
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpiredBannerDismissed(true)}
                        aria-label="Dismiss expiration notice"
                        className="text-amber-700 dark:text-amber-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Scrollable List */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {loading ? (
                  <div className="p-5 space-y-3">
                    <div className="h-16 rounded-2xl bg-white dark:bg-slate-900 animate-pulse" />
                    <div className="h-16 rounded-2xl bg-white dark:bg-slate-900 animate-pulse" />
                    <div className="h-16 rounded-2xl bg-white dark:bg-slate-900 animate-pulse" />
                  </div>
                ) : filteredRecordings.length === 0 ? (
                  <div className="px-6 py-16 text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      <PhoneCall className="h-6 w-6" />
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {recordings.length === 0 ? 'No recordings yet' : 'No matching recordings'}
                    </h2>
                    <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {recordings.length === 0
                        ? 'Start a live call recording or import an existing audio file. Saved calls stay on this device for 30 days by default unless marked Keep forever.'
                        : 'Try clearing your search or switching filters.'}
                    </p>
                    {recordings.length === 0 && (
                      <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActiveTab('record')}
                          className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
                        >
                          <Mic className="h-4 w-4" />
                          Record a call
                        </button>
                        <button
                          type="button"
                          onClick={() => quickImportRef.current?.click()}
                          className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                        >
                          <Upload className="h-4 w-4" />
                          Import audio
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  filteredRecordings.map((rec) => {
                    const selected = rec.id === selectedId;
                    const retention = getRetentionInfo(rec, settings.retentionDays);
                    const recTags = rec.tagIds
                      .map((id) => tags.find((t) => t.id === id))
                      .filter((t): t is TagDefinition => Boolean(t));

                    return (
                      <div
                        key={rec.id}
                        className={`flex items-center gap-1 px-3 py-1 transition-colors ${
                          selected
                            ? 'bg-teal-50/70 dark:bg-teal-950/30'
                            : 'bg-white/60 dark:bg-[#11151C]/50 hover:bg-white dark:hover:bg-[#141921]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openMobileDetail(rec.id)}
                          className="flex min-h-[68px] flex-1 items-center gap-3.5 px-2 py-2.5 text-left min-w-0"
                        >
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {rec.direction === 'incoming' ? (
                              <ArrowDownLeft className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                            ) : rec.direction === 'outgoing' ? (
                              <ArrowUpRight className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                            ) : (
                              <Mic className="h-4 w-4" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {rec.contactName}
                              </span>
                              <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                {formatDuration(rec.durationSeconds)}
                              </span>
                            </div>
                            {rec.phoneNumber && rec.phoneNumber !== rec.contactName && (
                              <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {rec.phoneNumber}
                              </div>
                            )}

                            {/* Unboxed clean typographic metadata */}
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>{formatCallDate(rec.createdAt)}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  retention.isExempt
                                    ? 'font-medium text-teal-700 dark:text-teal-400'
                                    : retention.isExpiringSoon
                                      ? 'font-medium text-amber-700 dark:text-amber-400'
                                      : ''
                                }
                              >
                                {retention.label}
                              </span>
                            </div>

                            {(recTags.length > 0 || rec.notes.trim()) && (
                              <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                                {recTags.length > 0 && (
                                  <span className="font-medium text-slate-700 dark:text-slate-300">
                                    {recTags.map((t) => t.name).join(', ')}
                                  </span>
                                )}
                                {recTags.length > 0 && rec.notes.trim() && (
                                  <span aria-hidden="true"> · </span>
                                )}
                                {rec.notes.trim()}
                              </div>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateRecording({ ...rec, keepForever: !rec.keepForever })
                          }
                          aria-label={
                            rec.keepForever
                              ? `Remove keep forever from ${rec.contactName}`
                              : `Keep ${rec.contactName} forever`
                          }
                          title={rec.keepForever ? 'Kept forever' : 'Keep forever'}
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                            rec.keepForever
                              ? 'text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {rec.keepForever ? (
                            <ShieldCheck className="h-4 w-4" />
                          ) : (
                            <Shield className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Desktop Detail Inspector Pane */}
            <section className="hidden lg:block lg:h-screen lg:overflow-hidden bg-white dark:bg-[#141921]">
              {selectedRecording ? (
                <RecordingDetail
                  recording={selectedRecording}
                  tags={tags}
                  retentionDays={settings.retentionDays}
                  onUpdate={handleUpdateRecording}
                  onDelete={handleRequestDeleteRecording}
                  onQuickCreateTag={handleQuickCreateTag}
                  onToast={showToast}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-10 text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400">
                    <Mic className="h-7 w-7" />
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Select a recording to play back
                  </h2>
                  <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                    Scrub both voices, pin timestamped notes, assign tags, mark Keep forever exceptions, and share audio to WhatsApp or Google Drive.
                  </p>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'record' && (
          <RecordView
            settings={settings}
            onSaveRecording={handleSaveRecording}
            onOpenSettings={() => setActiveTab('settings')}
          />
        )}

        {activeTab === 'tags' && (
          <TagsView
            tags={tags}
            recordings={recordings}
            onCreateTag={(name, color) => {
              handleCreateTag(name, color);
            }}
            onDeleteTag={handleRequestDeleteTag}
            onSelectTagFilter={(tagId) => {
              setActiveTagFilter(tagId);
              setCallFilter('all');
              setActiveTab('calls');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            recordings={recordings}
            onUpdateSettings={handleUpdateSettings}
            onRequestCleanExpired={handleRequestCleanExpired}
          />
        )}
      </main>

      {/* Mobile Full-Screen Detail Sheet */}
      {mobileDetailOpen && selectedRecording && activeTab === 'calls' && (
        <div className="lg:hidden fixed inset-0 z-40 bg-white dark:bg-[#141921] flex flex-col">
          <RecordingDetail
            recording={selectedRecording}
            tags={tags}
            retentionDays={settings.retentionDays}
            onBack={closeMobileDetail}
            onUpdate={handleUpdateRecording}
            onDelete={handleRequestDeleteRecording}
            onQuickCreateTag={handleQuickCreateTag}
            onToast={showToast}
          />
        </div>
      )}

      {/* Mobile Fixed Bottom Navigation Bar (64px) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#11151C]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileDetailOpen(false);
                }}
                className={`flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        items={pendingConfirm?.items}
        confirmLabel={pendingConfirm?.confirmLabel}
        tone={pendingConfirm?.tone}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
        onConfirm={() => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          void pendingConfirm
            .action()
            .catch(() => showToast('Action could not be completed.'))
            .finally(() => {
              setConfirmBusy(false);
              setPendingConfirm(null);
            });
        }}
      />

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-medium text-white dark:text-slate-900 shadow-lg whitespace-nowrap max-w-[90vw] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
