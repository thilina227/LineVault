import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Share2,
  Shield,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CallRecording, RetentionDays, TagDefinition } from '../types';
import {
  formatCallDate,
  formatDuration,
  formatFileSize,
  getRetentionInfo,
} from '../lib/audioUtils';
import { getAudioBlob } from '../lib/db';
import {
  buildCallShareText,
  copyTextToClipboard,
  downloadAudioBlob,
  shareAudioFile,
} from '../lib/nativeShare';
import { ShareSheet } from './ShareSheet';

interface RecordingDetailProps {
  recording: CallRecording;
  tags: TagDefinition[];
  retentionDays: RetentionDays;
  onBack?: () => void;
  onUpdate: (updated: CallRecording) => void;
  onDelete: (recording: CallRecording) => void;
  onQuickCreateTag: (name: string) => TagDefinition;
  onToast: (message: string) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function RecordingDetail({
  recording,
  tags,
  retentionDays,
  onBack,
  onUpdate,
  onDelete,
  onQuickCreateTag,
  onToast,
}: RecordingDetailProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(recording.durationSeconds || 0);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(recording.contactName);
  const [phoneDraft, setPhoneDraft] = useState(recording.phoneNumber);
  const [notesDraft, setNotesDraft] = useState(recording.notes);
  const [bookmarkText, setBookmarkText] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [showNewTag, setShowNewTag] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharing, setSharing] = useState(false);

  const retention = getRetentionInfo(recording, retentionDays);

  useEffect(() => {
    setTitleDraft(recording.contactName);
    setPhoneDraft(recording.phoneNumber);
    setNotesDraft(recording.notes);
    setEditingTitle(false);
    setCurrentTime(0);
    setIsPlaying(false);
    setDuration(recording.durationSeconds || 0);
    setShareOpen(false);
  }, [recording.id]);

  // Load real audio blob from IndexedDB
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setAudioUrl(null);
    setAudioBlob(null);

    void getAudioBlob(recording.id).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setAudioBlob(blob);
      setAudioUrl(objectUrl);
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [recording.id]);

  const latestRecordingRef = useRef(recording);
  latestRecordingRef.current = recording;

  // Debounced notes auto-save using latest recording ref
  useEffect(() => {
    if (notesDraft === latestRecordingRef.current.notes) return;
    const currentId = recording.id;
    const handle = window.setTimeout(() => {
      if (latestRecordingRef.current.id === currentId) {
        onUpdate({ ...latestRecordingRef.current, notes: notesDraft });
      }
    }, 450);
    return () => window.clearTimeout(handle);
  }, [notesDraft, recording.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed, audioUrl]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
  }, [muted, audioUrl]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        onToast('Unable to play this audio format in the current browser.');
      }
    }
  };

  const seekTo = (seconds: number) => {
    const el = audioRef.current;
    const clamped = Math.max(0, Math.min(duration || 0, seconds));
    setCurrentTime(clamped);
    if (el) el.currentTime = clamped;
  };

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * duration);
  };

  const handleSaveTitle = () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim() || 'Unknown Caller';
    if (trimmed !== recording.contactName || phoneDraft.trim() !== recording.phoneNumber) {
      onUpdate({ ...recording, contactName: trimmed, phoneNumber: phoneDraft.trim() });
    }
  };

  const toggleTag = (tagId: string) => {
    const exists = recording.tagIds.includes(tagId);
    const tagIds = exists
      ? recording.tagIds.filter((id) => id !== tagId)
      : [...recording.tagIds, tagId];
    onUpdate({ ...recording, tagIds });
  };

  const handleCreateQuickTag = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed) return;
    const existing = tags.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      if (!recording.tagIds.includes(existing.id)) {
        onUpdate({ ...recording, tagIds: [...recording.tagIds, existing.id] });
      }
    } else {
      const created = onQuickCreateTag(trimmed);
      onUpdate({ ...recording, tagIds: [...recording.tagIds, created.id] });
    }
    setNewTagName('');
    setShowNewTag(false);
  };

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = bookmarkText.trim();
    if (!trimmed) return;
    const next = [
      ...recording.bookmarks,
      {
        id: `bm-${Date.now()}`,
        timeSeconds: Math.floor(currentTime),
        text: trimmed,
        createdAt: Date.now(),
      },
    ].sort((a, b) => a.timeSeconds - b.timeSeconds);
    onUpdate({ ...recording, bookmarks: next });
    setBookmarkText('');
  };

  const handleDeleteBookmark = (id: string) => {
    onUpdate({ ...recording, bookmarks: recording.bookmarks.filter((b) => b.id !== id) });
  };

  const handleShareAudio = async () => {
    if (!audioBlob) {
      onToast('Audio file is still loading.');
      return;
    }
    setSharing(true);
    try {
      const outcome = await shareAudioFile(recording, audioBlob, duration);
      if (outcome === 'shared') {
        setShareOpen(false);
      } else if (outcome === 'unavailable') {
        downloadAudioBlob(recording, audioBlob);
        setShareOpen(false);
        onToast('Saved audio file to device so you can attach it in any app.');
      }
    } catch {
      onToast('Could not open sharing. Try Save audio file to device.');
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = () => {
    if (!audioBlob) return;
    downloadAudioBlob(recording, audioBlob);
    setShareOpen(false);
    onToast('Audio file saved to device.');
  };

  const handleCopySummary = async () => {
    const ok = await copyTextToClipboard(buildCallShareText(recording, duration));
    setShareOpen(false);
    onToast(ok ? 'Call summary copied to clipboard.' : 'Could not copy to clipboard.');
  };

  const directionLabel =
    recording.direction === 'incoming'
      ? 'Incoming call'
      : recording.direction === 'outgoing'
        ? 'Outgoing call'
        : 'Voice memo';

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const barCount = Math.max(recording.waveformYou.length, recording.waveformCaller.length, 1);

  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#141921]">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Safe-area-aware accessible top bar */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-[#141921]/95 backdrop-blur-md px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 sm:px-6 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="lg:hidden min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100 active:scale-[0.98] transition-transform whitespace-nowrap"
            >
              <ArrowLeft className="h-5 w-5" />
              Back
            </button>
          ) : null}
          <span className="hidden lg:inline text-xs font-medium text-slate-500 dark:text-slate-400">
            {directionLabel}
            {recording.autoRecorded ? ' · Auto-recorded' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onUpdate({ ...recording, keepForever: !recording.keepForever })}
            className={`hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              recording.keepForever
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {recording.keepForever ? (
              <>
                <ShieldCheck className="h-4 w-4" />
                Kept forever
              </>
            ) : (
              <>
                <Shield className="h-4 w-4" />
                Keep forever
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="hidden lg:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 px-3.5 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" />
            Share
          </button>

          <button
            type="button"
            onClick={() => onDelete(recording)}
            aria-label="Delete recording"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:border-red-200 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-6">
        {/* Identity & metadata */}
        <div>
          <p className="lg:hidden mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            {directionLabel}
            {recording.autoRecorded ? ' · Auto-recorded' : ''}
          </p>

          {editingTitle ? (
            <div className="space-y-2.5">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                autoFocus
                placeholder="Contact name"
                className="min-h-[44px] w-full rounded-xl border border-teal-600 bg-slate-50 dark:bg-slate-900 px-3 text-base font-bold text-slate-900 dark:text-slate-100 focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="tel"
                  value={phoneDraft}
                  onChange={(e) => setPhoneDraft(e.target.value)}
                  placeholder="Phone number"
                  className="min-h-[40px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveTitle}
                  className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="group text-left"
            >
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors">
                {recording.contactName}
              </h2>
              {recording.phoneNumber && recording.phoneNumber !== recording.contactName && (
                <p className="mt-0.5 font-mono text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                  {recording.phoneNumber}
                </p>
              )}
            </button>
          )}

          {/* Unboxed typographic metadata */}
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{formatCallDate(recording.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(recording.sizeBytes)}</span>
            <span aria-hidden="true">·</span>
            <span>{recording.channels === 2 ? 'Dual-channel stereo' : 'Mono audio'}</span>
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
        </div>

        {/* Dual-channel waveform player */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>You (top) · Caller (bottom)</span>
            <span className="font-mono tabular-nums">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>
          </div>

          <div
            onClick={handleWaveformClick}
            role="slider"
            aria-label="Audio playback timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') seekTo(currentTime + 5);
              if (e.key === 'ArrowLeft') seekTo(currentTime - 5);
              if (e.key === ' ') {
                e.preventDefault();
                void togglePlay();
              }
            }}
            className="relative cursor-pointer select-none py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-lg"
          >
            <div className="flex h-24 items-center gap-[2px]">
              {Array.from({ length: barCount }).map((_, idx) => {
                const pos = idx / barCount;
                const played = pos <= progressRatio;
                const youH = Math.max(8, (recording.waveformYou[idx] ?? 0.15) * 44);
                const callerH = Math.max(8, (recording.waveformCaller[idx] ?? 0.12) * 44);
                return (
                  <div key={idx} className="flex flex-1 flex-col items-center justify-center gap-[3px]">
                    <span
                      className={`w-full rounded-sm transition-colors ${
                        played ? 'bg-teal-600 dark:bg-teal-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                      style={{ height: `${youH}px` }}
                    />
                    <span
                      className={`w-full rounded-sm transition-colors ${
                        played ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300/70 dark:bg-slate-700/70'
                      }`}
                      style={{ height: `${callerH}px` }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Timestamp bookmark markers */}
            {duration > 0 &&
              recording.bookmarks.map((bm) => {
                const pct = Math.min(99, Math.max(1, (bm.timeSeconds / duration) * 100));
                return (
                  <span
                    key={bm.id}
                    title={`${formatDuration(bm.timeSeconds)} — ${bm.text}`}
                    className="pointer-events-none absolute top-1 bottom-1 w-0.5 bg-amber-600"
                    style={{ left: `${pct}%` }}
                  />
                );
              })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => seekTo(currentTime - 10)}
                aria-label="Rewind 10 seconds"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <RotateCcw className="h-5 w-5" />
              </button>
              <button
                type="button"
                disabled={!audioUrl}
                onClick={() => void togglePlay()}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-700 text-white hover:bg-teal-800 transition-colors shadow-sm disabled:opacity-50"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => seekTo(currentTime + 10)}
                aria-label="Skip forward 10 seconds"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
              >
                <RotateCw className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const nextIdx = (SPEED_OPTIONS.indexOf(speed) + 1) % SPEED_OPTIONS.length;
                  setSpeed(SPEED_OPTIONS[nextIdx]);
                }}
                aria-label="Change playback speed"
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 tabular-nums"
              >
                {speed}x
              </button>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </div>
          </div>

          {(recording.audioSilenced ||
            (recording.autoRecorded &&
              recording.waveformYou.length > 0 &&
              recording.waveformYou.every((v) => v <= 0.07))) && (
            <p className="mt-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
              No voice audio detected in this recording. On unrooted Google Pixel devices (Android 14/15), the OS mutes third-party microphone apps during cellular calls. Try switching to speakerphone, or use the Google Phone app&apos;s built-in call recorder and import the file.
              {recording.audioSource ? ` (Source: ${recording.audioSource})` : ''}
            </p>
          )}
        </section>

        {/* Single Share button for desktop (mobile uses thumb-zone bottom bar + this inline option) */}
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3.5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Share or export
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              WhatsApp, Google Drive, email, copy notes, or save file.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Share2 className="h-4 w-4" />
            Share
          </button>
        </section>

        {/* Tags */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tags</h3>
            <button
              type="button"
              onClick={() => setShowNewTag((v) => !v)}
              className="min-h-[36px] inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              New tag
            </button>
          </div>

          {showNewTag && (
            <form onSubmit={handleCreateQuickTag} className="flex gap-2">
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Tag name"
                maxLength={24}
                autoFocus
                className="min-h-[40px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Add
              </button>
            </form>
          )}

          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const active = recording.tagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`min-h-[40px] inline-flex items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors border ${
                    active
                      ? 'text-white border-transparent'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  style={active ? { backgroundColor: tag.color } : undefined}
                >
                  {!active && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden="true"
                    />
                  )}
                  {tag.name}
                </button>
              );
            })}
          </div>
        </section>

        {/* Call notes */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="call-notes-textarea"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Notes
            </label>
            <span className="text-[11px] text-slate-400">Saved locally</span>
          </div>
          <textarea
            id="call-notes-textarea"
            rows={4}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Write summary notes, action items, or reference numbers from this call…"
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </section>

        {/* Timestamped notes */}
        <section className="space-y-3 pb-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Timestamped bookmarks
          </h3>
          <form onSubmit={handleAddBookmark} className="flex gap-2">
            <input
              type="text"
              value={bookmarkText}
              onChange={(e) => setBookmarkText(e.target.value)}
              placeholder={`Pin note at ${formatDuration(currentTime)}…`}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <BookmarkPlus className="h-4 w-4 text-amber-600" />
              Pin
            </button>
          </form>

          {recording.bookmarks.length > 0 && (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              {recording.bookmarks.map((bm) => (
                <li
                  key={bm.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/50 dark:bg-slate-900/40"
                >
                  <button
                    type="button"
                    onClick={() => seekTo(bm.timeSeconds)}
                    className="flex flex-1 items-center gap-3 text-left min-w-0"
                  >
                    <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400 tabular-nums shrink-0">
                      {formatDuration(bm.timeSeconds)}
                    </span>
                    <span className="text-sm text-slate-800 dark:text-slate-200 truncate">
                      {bm.text}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteBookmark(bm.id)}
                    aria-label="Remove bookmark"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Mobile thumb-zone bottom action bar (reachable one-handed!) */}
      {onBack && (
        <div className="lg:hidden grid grid-cols-3 gap-2.5 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#11151C]/95 backdrop-blur-md px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-100 dark:bg-slate-800 px-3 text-sm font-semibold text-slate-900 dark:text-slate-100 active:scale-[0.98] transition-transform whitespace-nowrap"
          >
            <ArrowLeft className="h-5 w-5" />
            Back
          </button>

          <button
            type="button"
            onClick={() => onUpdate({ ...recording, keepForever: !recording.keepForever })}
            className={`min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-2xl px-3 text-sm font-semibold active:scale-[0.98] transition-all whitespace-nowrap ${
              recording.keepForever
                ? 'bg-teal-50 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border border-teal-600/40'
                : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
            }`}
          >
            {recording.keepForever ? (
              <>
                <ShieldCheck className="h-4 w-4" />
                Kept
              </>
            ) : (
              <>
                <Shield className="h-4 w-4" />
                Keep
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-teal-700 px-3 text-sm font-semibold text-white active:scale-[0.98] transition-transform whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" />
            Share
          </button>
        </div>
      )}

      <ShareSheet
        open={shareOpen}
        recording={recording}
        durationSeconds={duration}
        audioBlob={audioBlob}
        busy={sharing}
        onClose={() => setShareOpen(false)}
        onShareAudio={() => void handleShareAudio()}
        onDownload={handleDownload}
        onCopySummary={() => void handleCopySummary()}
      />
    </div>
  );
}
