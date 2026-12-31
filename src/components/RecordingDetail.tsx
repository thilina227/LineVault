import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  CloudUpload,
  Download,
  ExternalLink,
  MessageCircle,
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
import { User } from 'firebase/auth';
import { CallRecording, RetentionDays, TagDefinition } from '../types';
import {
  buildRecordingFilename,
  formatCallDate,
  formatDuration,
  formatFileSize,
  getRetentionInfo,
} from '../lib/audioUtils';
import { getAudioBlob } from '../lib/db';
import { GoogleSignInButton } from './GoogleSignInButton';

interface RecordingDetailProps {
  recording: CallRecording;
  tags: TagDefinition[];
  retentionDays: RetentionDays;
  driveUser: User | null;
  driveBusy: boolean;
  onBack?: () => void;
  onUpdate: (updated: CallRecording) => void;
  onDelete: (recording: CallRecording) => void;
  onQuickCreateTag: (name: string) => TagDefinition;
  onDriveSignIn: () => Promise<void>;
  onUploadToDrive: (recording: CallRecording) => Promise<void>;
  onRequestDeleteDriveFile: (recording: CallRecording) => void;
  onToast: (message: string) => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function RecordingDetail({
  recording,
  tags,
  retentionDays,
  driveUser,
  driveBusy,
  onBack,
  onUpdate,
  onDelete,
  onQuickCreateTag,
  onDriveSignIn,
  onUploadToDrive,
  onRequestDeleteDriveFile,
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

  const handleNativeShare = async () => {
    if (!audioBlob) {
      onToast('Audio file is still loading.');
      return;
    }
    setSharing(true);
    try {
      const fileName = buildRecordingFilename(recording);
      const file = new File([audioBlob], fileName, {
        type: audioBlob.type || recording.mimeType || 'audio/webm',
      });
      const summaryText = [
        `Call recording: ${recording.contactName}`,
        recording.notes ? `Notes: ${recording.notes}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: recording.contactName,
          text: summaryText,
        });
      } else if (navigator.share) {
        await navigator.share({
          title: recording.contactName,
          text: summaryText,
        });
      } else {
        handleDownload();
        onToast('System share sheet is unavailable on this browser. Audio file downloaded instead.');
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        onToast('Could not open share sheet. Try downloading the audio file.');
      }
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = () => {
    if (!audioBlob) return;
    const url = URL.createObjectURL(audioBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildRecordingFilename(recording);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const whatsappText = encodeURIComponent(
    [
      `Call recording: ${recording.contactName} (${formatDuration(duration)})`,
      recording.phoneNumber ? `Number: ${recording.phoneNumber}` : null,
      `Date: ${formatCallDate(recording.createdAt)}`,
      recording.driveFile ? `Google Drive: ${recording.driveFile.webViewLink}` : null,
      recording.notes ? `\nNotes:\n${recording.notes}` : null,
    ]
      .filter(Boolean)
      .join('\n')
  );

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

      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 px-4 py-3 sm:px-6 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to recordings"
              className="lg:hidden -ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            {recording.direction === 'incoming'
              ? 'Incoming call'
              : recording.direction === 'outgoing'
                ? 'Outgoing call'
                : 'Voice memo'}
            {recording.autoRecorded ? ' · Auto-recorded' : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onUpdate({ ...recording, keepForever: !recording.keepForever })}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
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
            onClick={() => onDelete(recording)}
            aria-label="Delete recording"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-7">
        {/* Identity & metadata */}
        <div>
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
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors">
                {recording.contactName}
              </h2>
              {recording.phoneNumber && (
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
        </section>

        {/* Share & Google Drive Upload */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Share &amp; Backup
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={sharing || !audioBlob}
              onClick={() => void handleNativeShare()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              <Share2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              Share audio
            </button>
            <a
              href={`https://wa.me/?text=${whatsappText}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              <MessageCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              WhatsApp
            </a>
            <button
              type="button"
              disabled={!audioBlob}
              onClick={handleDownload}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-slate-600 dark:text-slate-300" />
              Download
            </button>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Google Drive backup
                </div>
                {recording.driveFile ? (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                    Uploaded {formatCallDate(recording.driveFile.uploadedAt)} · {recording.driveFile.fileName}
                  </p>
                ) : (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Saves audio and call notes to your LineVault Recordings folder in Google Drive.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!driveUser ? (
                  <GoogleSignInButton
                    onClick={() => void onDriveSignIn()}
                    disabled={driveBusy}
                    label="Connect Drive"
                  />
                ) : recording.driveFile ? (
                  <>
                    <a
                      href={recording.driveFile.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open
                    </a>
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={() => onRequestDeleteDriveFile(recording)}
                      aria-label="Remove backup from Google Drive"
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={driveBusy || !audioBlob}
                    onClick={() => void onUploadToDrive(recording)}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <CloudUpload className="h-4 w-4" />
                    {driveBusy ? 'Uploading…' : 'Upload to Drive'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Tags */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tags</h3>
            <button
              type="button"
              onClick={() => setShowNewTag((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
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
                  className={`min-h-[36px] inline-flex items-center gap-2 rounded-lg px-3 text-xs font-semibold transition-colors border ${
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
            <span className="text-[11px] text-slate-400">Saved automatically</span>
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
        <section className="space-y-3 pb-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Timestamped bookmarks
          </h3>
          <form onSubmit={handleAddBookmark} className="flex gap-2">
            <input
              type="text"
              value={bookmarkText}
              onChange={(e) => setBookmarkText(e.target.value)}
              placeholder={`Pin note at ${formatDuration(currentTime)}…`}
              className="min-h-[42px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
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
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
