import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Mic,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Play,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { AppSettings, CallDirection, CallRecording } from '../types';
import { DualChannelRecorder, RecorderLevels } from '../lib/audioRecorder';
import { extractAudioMetadata, formatDuration } from '../lib/audioUtils';

interface RecordViewProps {
  settings: AppSettings;
  onSaveRecording: (recording: CallRecording, blob: Blob) => Promise<void>;
  onOpenSettings: () => void;
}

type RecorderPhase = 'idle' | 'ringing' | 'recording' | 'paused' | 'saving';

function shouldAutoRecord(
  direction: CallDirection,
  contactName: string,
  phoneNumber: string,
  settings: AppSettings
): boolean {
  if (!settings.autoRecordEnabled) return false;
  switch (settings.autoRecordScope) {
    case 'all':
      return true;
    case 'incoming':
      return direction === 'incoming';
    case 'outgoing':
      return direction === 'outgoing';
    case 'unknown':
      return !contactName.trim();
    case 'selected': {
      const needles = [contactName.trim().toLowerCase(), phoneNumber.trim().toLowerCase()].filter(Boolean);
      return settings.selectedContacts.some((entry) =>
        needles.some((n) => n.includes(entry.toLowerCase()) || entry.toLowerCase().includes(n))
      );
    }
  }
}

export function RecordView({ settings, onSaveRecording, onOpenSettings }: RecordViewProps) {
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [contactName, setContactName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [direction, setDirection] = useState<CallDirection>('incoming');
  const [dualChannel, setDualChannel] = useState(settings.dualChannelEnabled);
  const [captureSource, setCaptureSource] = useState<'mic' | 'dual'>('mic');
  const [levels, setLevels] = useState<RecorderLevels>({ you: 0, caller: 0, elapsedSeconds: 0 });
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoTriggered, setAutoTriggered] = useState(false);

  const recorderRef = useRef<DualChannelRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDualChannel(settings.dualChannelEnabled);
  }, [settings.dualChannelEnabled]);

  useEffect(() => {
    return () => {
      recorderRef.current?.cancel();
    };
  }, []);

  const startCapture = async (fromAutoTrigger = false) => {
    setError(null);
    setWarning(null);
    setAutoTriggered(fromAutoTrigger);

    const recorder = new DualChannelRecorder();
    recorderRef.current = recorder;

    try {
      const result = await recorder.start({
        dualChannel,
        quality: settings.audioQuality,
        onLevels: (lvl) => setLevels(lvl),
        onRemoteEnded: () => {
          setWarning('Remote call audio stream ended. Still recording your microphone.');
        },
      });
      setCaptureSource(result.captureSource);
      if (result.warning) setWarning(result.warning);
      setPhase('recording');
    } catch (err) {
      recorderRef.current = null;
      setPhase('idle');
      setError(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. Allow microphone permissions in your browser settings to record.'
      );
    }
  };

  const handlePauseResume = () => {
    if (!recorderRef.current) return;
    if (phase === 'recording') {
      recorderRef.current.pause();
      setPhase('paused');
    } else if (phase === 'paused') {
      recorderRef.current.resume();
      setPhase('recording');
    }
  };

  const handleStopAndSave = async () => {
    if (!recorderRef.current) return;
    setPhase('saving');
    try {
      const result = await recorderRef.current.stop();
      recorderRef.current = null;

      let durationSeconds = result.durationSeconds;
      let waveformYou = result.livePeaksYou;
      let waveformCaller = result.livePeaksCaller;
      let channels = result.channels;

      if (result.blob.size > 0) {
        const decoded = await extractAudioMetadata(result.blob, 72);
        if (decoded.durationSeconds > 0.2) {
          durationSeconds = decoded.durationSeconds;
        }
        if (decoded.waveformYou.length > 0) {
          waveformYou = decoded.waveformYou;
          waveformCaller = decoded.waveformCaller;
          channels = decoded.channels;
        }
      }

      const recording: CallRecording = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        contactName: contactName.trim() || (direction === 'memo' ? 'Voice Memo' : 'Unknown Caller'),
        phoneNumber: phoneNumber.trim(),
        direction,
        createdAt: Date.now(),
        durationSeconds,
        mimeType: result.mimeType,
        sizeBytes: result.blob.size,
        channels,
        waveformYou,
        waveformCaller,
        tagIds: [],
        notes: '',
        bookmarks: [],
        keepForever: false,
        autoRecorded: autoTriggered,
        captureSource: result.captureSource,
      };

      await onSaveRecording(recording, result.blob);
      setContactName('');
      setPhoneNumber('');
      setLevels({ you: 0, caller: 0, elapsedSeconds: 0 });
      setPhase('idle');
      setAutoTriggered(false);
    } catch (err) {
      setPhase('idle');
      setError(err instanceof Error ? err.message : 'Failed to save recording.');
    }
  };

  const handleCancel = () => {
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setPhase('idle');
    setLevels({ you: 0, caller: 0, elapsedSeconds: 0 });
    setWarning(null);
    setAutoTriggered(false);
  };

  const handleSimulateCall = () => {
    setError(null);
    setWarning(null);
    setPhase('ringing');
  };

  const handleAnswerSimulatedCall = () => {
    const trigger = shouldAutoRecord(direction, contactName, phoneNumber, settings);
    if (trigger) {
      void startCapture(true);
    } else {
      setWarning(
        'Auto-record is turned off or does not match your current trigger scope. Tap Start Recording manually or update Auto-Record settings.'
      );
      setPhase('idle');
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setPhase('saving');
    try {
      const meta = await extractAudioMetadata(file, 72);
      const baseTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const recording: CallRecording = {
        id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        contactName: contactName.trim() || baseTitle || 'Imported Recording',
        phoneNumber: phoneNumber.trim(),
        direction,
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
      await onSaveRecording(recording, file);
      setContactName('');
      setPhoneNumber('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import audio file.');
    } finally {
      setPhase('idle');
    }
  };

  const isActive = phase === 'recording' || phase === 'paused';

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Record Call
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Capture both sides in stereo where supported, or import an existing call recording.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="self-start sm:self-auto text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
        >
          Auto-record: {settings.autoRecordEnabled ? `On (${settings.autoRecordScope})` : 'Off'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-3 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
          <p className="flex-1">{error}</p>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-red-600 hover:text-red-800 dark:text-red-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {warning && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-4 text-sm text-amber-900 dark:text-amber-200">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <p className="flex-1">{warning}</p>
          <button
            type="button"
            onClick={() => setWarning(null)}
            aria-label="Dismiss notice"
            className="text-amber-700 hover:text-amber-900 dark:text-amber-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Simulated incoming call sheet */}
      {phase === 'ringing' && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-8 text-center shadow-lg">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400">
            <PhoneIncoming className="h-8 w-8" />
          </div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Simulated {direction} call
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
            {contactName.trim() || 'Unknown Caller'}
          </h2>
          {phoneNumber.trim() && (
            <p className="mt-1 font-mono text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {phoneNumber.trim()}
            </p>
          )}
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            {settings.autoRecordEnabled
              ? 'Answering will automatically start recording based on your rules.'
              : 'Auto-record is currently off in Settings.'}
          </p>
          <div className="mt-8 flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => setPhase('idle')}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors shadow-md"
              aria-label="Decline call"
            >
              <PhoneOff className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={handleAnswerSimulatedCall}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-700 text-white hover:bg-teal-800 transition-colors shadow-md"
              aria-label="Answer call and auto-record"
            >
              <Phone className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}

      {/* Active recording studio */}
      {isActive && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-6 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                {phase === 'recording' && (
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {phase === 'recording'
                    ? autoTriggered
                      ? 'Auto-recording call'
                      : 'Recording'
                    : 'Paused'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{captureSource === 'dual' ? 'Stereo (2 voices)' : 'Microphone (1 channel)'}</span>
              </div>
              <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 truncate">
                {contactName.trim() || (direction === 'memo' ? 'Voice Memo' : 'Unknown Caller')}
              </h2>
            </div>
            <div className="font-mono text-3xl sm:text-4xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
              {formatDuration(levels.elapsedSeconds)}
            </div>
          </div>

          {/* Dual voice live level meters */}
          <div className="mt-8 space-y-5">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>You (Left channel)</span>
                <span className="font-mono tabular-nums">{Math.round(levels.you * 100)}%</span>
              </div>
              <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-teal-600 transition-transform duration-75 origin-left"
                  style={{ transform: `scaleX(${Math.max(0.02, levels.you)})` }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>
                  Caller (Right channel)
                  {captureSource !== 'dual' && ' — speakerphone / mic capture'}
                </span>
                <span className="font-mono tabular-nums">
                  {Math.round((captureSource === 'dual' ? levels.caller : levels.you * 0.45) * 100)}%
                </span>
              </div>
              <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-blue-600 transition-transform duration-75 origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0.02, captureSource === 'dual' ? levels.caller : levels.you * 0.45)})`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={handleCancel}
              className="min-h-[48px] inline-flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              <X className="h-4 w-4" />
              Discard
            </button>
            <button
              type="button"
              onClick={handlePauseResume}
              className="min-h-[48px] inline-flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              {phase === 'recording' ? (
                <>
                  <Pause className="h-4 w-4" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Resume
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleStopAndSave}
              className="min-h-[48px] inline-flex items-center gap-2 rounded-2xl bg-red-600 px-6 text-sm font-semibold text-white hover:bg-red-700 transition-colors shadow-sm"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop &amp; Save
            </button>
          </div>
        </div>
      )}

      {/* Pre-call setup */}
      {(phase === 'idle' || phase === 'saving') && (
        <div className="space-y-5">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-5 sm:p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="call-contact-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Contact name
                </label>
                <input
                  id="call-contact-name"
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Optional (e.g. Sarah Patel)"
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
              <div>
                <label
                  htmlFor="call-phone-number"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Phone number
                </label>
                <input
                  id="call-phone-number"
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Optional (e.g. +1 555 014 8821)"
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 tabular-nums"
                />
              </div>
            </div>

            <div className="mt-5">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Call type
              </span>
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1 gap-1">
                {([
                  { id: 'incoming', label: 'Incoming', icon: ArrowDownLeft },
                  { id: 'outgoing', label: 'Outgoing', icon: ArrowUpRight },
                  { id: 'memo', label: 'Voice memo', icon: Mic },
                ] as const).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDirection(id)}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      direction === id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-5">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Capture both voices (Dual-channel)
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Records your mic on the left channel and shared call/tab audio on the right channel when supported.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={dualChannel}
                onClick={() => setDualChannel((v) => !v)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  dualChannel ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    dualChannel ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                disabled={phase === 'saving'}
                onClick={() => void startCapture(false)}
                className="min-h-[50px] flex-1 inline-flex items-center justify-center gap-2.5 rounded-2xl bg-red-600 px-6 text-sm font-semibold text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-60"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-white" aria-hidden="true" />
                {phase === 'saving' ? 'Saving recording…' : 'Start Recording'}
              </button>
              <button
                type="button"
                disabled={phase === 'saving'}
                onClick={handleSimulateCall}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <PhoneIncoming className="h-4 w-4" />
                Test auto-record
              </button>
            </div>
          </div>

          {/* Import audio file card */}
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-[#141921]/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Import an existing call recording
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Bring in MP3, M4A, WAV, OGG, or WebM files to tag, add notes, apply retention rules, or share to WhatsApp and Google Drive.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={phase === 'saving'}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="h-4 w-4" />
              Choose file
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
