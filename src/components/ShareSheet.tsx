import { Copy, Download, Mail, MessageCircle, Share2, X } from 'lucide-react';
import { CallRecording } from '../types';
import { buildRecordingFilename, formatDuration } from '../lib/audioUtils';
import { buildCallShareText, canShareFilesInBrowser } from '../lib/nativeShare';

interface ShareSheetProps {
  open: boolean;
  recording: CallRecording;
  durationSeconds: number;
  audioBlob: Blob | null;
  busy: boolean;
  onClose: () => void;
  onShareAudio: () => void;
  onDownload: () => void;
  onCopySummary: () => void;
}

export function ShareSheet({
  open,
  recording,
  durationSeconds,
  audioBlob,
  busy,
  onClose,
  onShareAudio,
  onDownload,
  onCopySummary,
}: ShareSheetProps) {
  if (!open) return null;

  const shareText = buildCallShareText(recording, durationSeconds);
  const encodedText = encodeURIComponent(shareText);
  const emailSubject = encodeURIComponent(`Call recording: ${recording.contactName}`);
  const fileName = buildRecordingFilename(recording);
  const nativeFileShareAvailable = audioBlob ? canShareFilesInBrowser(audioBlob, recording) : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141921] border border-slate-200 dark:border-slate-800 shadow-2xl px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200 dark:bg-slate-700 sm:hidden" />

        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="share-sheet-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Share recording
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
              {recording.contactName} · {formatDuration(durationSeconds)} · {fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share options"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {nativeFileShareAvailable && (
            <button
              type="button"
              disabled={busy || !audioBlob}
              onClick={onShareAudio}
              className="w-full min-h-[54px] flex items-center gap-3.5 rounded-2xl bg-teal-700 px-4 py-3 text-left text-white hover:bg-teal-800 transition-colors disabled:opacity-60"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
                <Share2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold">
                  {busy ? 'Preparing audio…' : 'Share audio to apps'}
                </div>
                <div className="text-xs text-teal-100">
                  WhatsApp, Google Drive, Telegram, Gmail &amp; more
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            disabled={!audioBlob}
            onClick={onDownload}
            className={`w-full min-h-[54px] flex items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition-colors disabled:opacity-50 ${
              nativeFileShareAvailable
                ? 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                nativeFileShareAvailable
                  ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  : 'bg-white/15 text-white'
              }`}
            >
              <Download className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">Save audio file to device</div>
              <div
                className={`text-xs ${
                  nativeFileShareAvailable ? 'text-slate-500 dark:text-slate-400' : 'text-teal-100'
                }`}
              >
                Download to attach in WhatsApp, Drive, or email
              </div>
            </div>
          </button>

          <a
            href={`https://wa.me/?text=${encodedText}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="w-full min-h-[52px] flex items-center gap-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 px-4 py-2.5 text-left text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">Send notes on WhatsApp</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Opens WhatsApp with call details &amp; notes
              </div>
            </div>
          </a>

          <div className="grid grid-cols-2 gap-2.5">
            <a
              href={`mailto:?subject=${emailSubject}&body=${encodedText}`}
              onClick={onClose}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Mail className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              Email notes
            </a>
            <button
              type="button"
              onClick={onCopySummary}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Copy className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              Copy summary
            </button>
          </div>
        </div>

        {!nativeFileShareAvailable && (
          <p className="mt-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            This browser view cannot attach audio directly to other apps. Save the audio file to share it in WhatsApp or Google Drive, or use the updated Android APK for direct system sharing.
          </p>
        )}
      </div>
    </div>
  );
}
