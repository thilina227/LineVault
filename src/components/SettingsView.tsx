import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Moon, Plus, RefreshCw, Square, Sun, X } from 'lucide-react';
import {
  AppSettings,
  AudioQuality,
  AutoRecordScope,
  CallRecording,
  RETENTION_OPTIONS,
  RetentionDays,
} from '../types';
import { getRetentionInfo } from '../lib/audioUtils';
import {
  getNativeRecorderStatus,
  isNativeCallRecorderAvailable,
  NativeRecorderStatus,
  requestBatteryExemption,
  requestNativeCallPermissions,
  requestOverlayPermission,
  requestShizukuPermission,
  stopActiveNativeRecording,
} from '../lib/nativeCallRecorder';

interface SettingsViewProps {
  settings: AppSettings;
  recordings: CallRecording[];
  onUpdateSettings: (next: AppSettings) => void;
  onRequestCleanExpired: () => void;
}

const SCOPE_OPTIONS: { value: AutoRecordScope; label: string }[] = [
  { value: 'all', label: 'All calls' },
  { value: 'unknown', label: 'Unknown callers only' },
  { value: 'incoming', label: 'Incoming calls only' },
  { value: 'outgoing', label: 'Outgoing calls only' },
  { value: 'selected', label: 'Selected contacts' },
];

const QUALITY_OPTIONS: { value: AudioQuality; label: string; meta: string }[] = [
  { value: 'standard', label: 'Standard', meta: '64 kbps · smallest files' },
  { value: 'high', label: 'High', meta: '128 kbps · balanced clarity' },
  { value: 'studio', label: 'Studio', meta: '192 kbps · best voice detail' },
];

export function SettingsView({
  settings,
  recordings,
  onUpdateSettings,
  onRequestCleanExpired,
}: SettingsViewProps) {
  const [newContact, setNewContact] = useState('');
  const [nativeAvailable] = useState(() => isNativeCallRecorderAvailable());
  const [nativeStatus, setNativeStatus] = useState<NativeRecorderStatus | null>(null);

  const refreshNativeStatus = async () => {
    const status = await getNativeRecorderStatus();
    if (status) setNativeStatus(status);
  };

  useEffect(() => {
    if (!nativeAvailable) return;
    void refreshNativeStatus();
    const onFocus = () => void refreshNativeStatus();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshNativeStatus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [nativeAvailable]);

  const keptCount = recordings.filter((r) => r.keepForever).length;
  const expiredCount = recordings.filter((r) => getRetentionInfo(r, settings.retentionDays).isExpired).length;
  const expiringSoonCount = recordings.filter((r) => {
    const info = getRetentionInfo(r, settings.retentionDays);
    return !info.isExpired && info.isExpiringSoon;
  }).length;

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newContact.trim();
    if (!trimmed) return;
    if (!settings.selectedContacts.includes(trimmed)) {
      onUpdateSettings({
        ...settings,
        selectedContacts: [...settings.selectedContacts, trimmed],
      });
    }
    setNewContact('');
  };

  const handleGrantPermissions = async () => {
    await requestNativeCallPermissions();
    window.setTimeout(() => {
      void refreshNativeStatus();
    }, 600);
  };

  const handleStopActive = async () => {
    await stopActiveNativeRecording();
    window.setTimeout(() => {
      void refreshNativeStatus();
    }, 300);
  };

  const allRequiredGranted = Boolean(
    nativeStatus?.permissions.recordAudio &&
      nativeStatus?.permissions.readPhoneState &&
      nativeStatus?.permissions.readCallLog &&
      nativeStatus?.permissions.readContacts
  );

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-8 space-y-6 pb-20">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Everything is stored privately on this device with no cloud account or API keys required.
        </p>
      </div>

      {/* Automatic recording */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-5 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Auto-record when call connects
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Uses the native Android call listener and microphone foreground service (best clarity on speakerphone).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoRecordEnabled}
            onClick={() =>
              onUpdateSettings({ ...settings, autoRecordEnabled: !settings.autoRecordEnabled })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              settings.autoRecordEnabled ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                settings.autoRecordEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Native Android permissions status */}
        {nativeAvailable ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Android call-recording permissions
              </div>
              <button
                type="button"
                onClick={() => void refreshNativeStatus()}
                aria-label="Refresh permissions status"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            {nativeStatus && (
              <ul className="space-y-2.5 text-xs">
                {[
                  { label: 'Microphone (required)', ok: nativeStatus.permissions.recordAudio },
                  { label: 'Phone state (required)', ok: nativeStatus.permissions.readPhoneState },
                  { label: 'Call log (number & Google Caller ID)', ok: nativeStatus.permissions.readCallLog },
                  { label: 'Contacts (Google contact name)', ok: Boolean(nativeStatus.permissions.readContacts) },
                  { label: 'Notifications (active call bar)', ok: nativeStatus.permissions.notifications },
                ].map((item) => (
                  <li key={item.label} className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        item.ok
                          ? 'text-teal-700 dark:text-teal-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.ok ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Granted
                        </>
                      ) : (
                        <>
                          <CircleAlert className="h-3.5 w-3.5" />
                          Needed
                        </>
                      )}
                    </span>
                  </li>
                ))}

                {/* Android 12–15+ background microphone auto-start exemptions */}
                <li className="flex items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-800 pt-2.5">
                  <div className="min-w-0">
                    <div className="text-slate-800 dark:text-slate-200 font-medium">
                      Display over other apps
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Allows hands-free auto-record on Android 12+
                    </div>
                  </div>
                  {nativeStatus.permissions.overlay ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Allowed
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void requestOverlayPermission()}
                      className="min-h-[34px] rounded-lg bg-amber-600 px-3 text-[11px] font-semibold text-white hover:bg-amber-700 shrink-0"
                    >
                      Allow
                    </button>
                  )}
                </li>

                <li className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-800 dark:text-slate-200 font-medium">
                      Unrestricted battery
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Prevents Android from pausing call listener
                    </div>
                  </div>
                  {nativeStatus.permissions.batteryUnrestricted ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Allowed
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void requestBatteryExemption()}
                      className="min-h-[34px] rounded-lg bg-amber-600 px-3 text-[11px] font-semibold text-white hover:bg-amber-700 shrink-0"
                    >
                      Allow
                    </button>
                  )}
                </li>

                {/* Shizuku non-root two-way cellular call capture (Pixel Android 11–15+) */}
                <li className="flex items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-800 pt-2.5">
                  <div className="min-w-0">
                    <div className="text-slate-800 dark:text-slate-200 font-medium">
                      Shizuku (two-way call audio)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {nativeStatus.shizuku?.granted
                        ? 'Records real incoming & outgoing voices on Pixel'
                        : nativeStatus.shizuku?.running
                          ? 'Shizuku is running — tap Allow to enable'
                          : nativeStatus.shizuku?.installed
                            ? 'Open Shizuku & start via Wireless Debugging'
                            : 'Install Shizuku app & start via Wireless Debugging'}
                    </div>
                  </div>
                  {nativeStatus.shizuku?.granted ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Ready
                    </span>
                  ) : nativeStatus.shizuku?.running ? (
                    <button
                      type="button"
                      onClick={() => {
                        void requestShizukuPermission();
                        window.setTimeout(() => void refreshNativeStatus(), 800);
                      }}
                      className="min-h-[34px] rounded-lg bg-teal-700 px-3 text-[11px] font-semibold text-white hover:bg-teal-800 shrink-0"
                    >
                      Allow
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                      <CircleAlert className="h-3.5 w-3.5" />
                      {nativeStatus.shizuku?.installed ? 'Stopped' : 'Not installed'}
                    </span>
                  )}
                </li>
              </ul>
            )}

            {nativeStatus?.lastError && (
              <p className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                Last attempt: {nativeStatus.lastError}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {!allRequiredGranted && (
                <button
                  type="button"
                  onClick={() => void handleGrantPermissions()}
                  className="min-h-[42px] flex-1 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 transition-colors"
                >
                  Grant permissions
                </button>
              )}
              {nativeStatus?.isRecording && (
                <button
                  type="button"
                  onClick={() => void handleStopActive()}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop active recording
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400">
            Background auto-record activates inside the installed Android APK. In a web browser, use the Record tab or Test auto-record simulator.
          </div>
        )}

        <div className={settings.autoRecordEnabled ? 'space-y-4' : 'opacity-50 pointer-events-none space-y-4'}>
          <div>
            <label
              htmlFor="auto-record-scope"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Which calls to record
            </label>
            <select
              id="auto-record-scope"
              value={settings.autoRecordScope}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  autoRecordScope: e.target.value as AutoRecordScope,
                })
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            >
              {SCOPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {settings.autoRecordScope === 'selected' && (
            <div className="space-y-2.5">
              <form onSubmit={handleAddContact} className="flex gap-2">
                <input
                  type="text"
                  value={newContact}
                  onChange={(e) => setNewContact(e.target.value)}
                  placeholder="Contact name or phone number"
                  className="min-h-[40px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[40px] inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </form>
              {settings.selectedContacts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {settings.selectedContacts.map((entry) => (
                    <span
                      key={entry}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      {entry}
                      <button
                        type="button"
                        aria-label={`Remove ${entry}`}
                        onClick={() =>
                          onUpdateSettings({
                            ...settings,
                            selectedContacts: settings.selectedContacts.filter((c) => c !== entry),
                          })
                        }
                        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Dual-channel stereo recording
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Keep your voice on the left channel and the caller on the right channel during in-app/desktop capture.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.dualChannelEnabled}
              onClick={() =>
                onUpdateSettings({ ...settings, dualChannelEnabled: !settings.dualChannelEnabled })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.dualChannelEnabled ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  settings.dualChannelEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Audio quality
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {QUALITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, audioQuality: opt.value })}
                  className={`rounded-xl border p-3 text-left transition-colors ${
                    settings.audioQuality === opt.value
                      ? 'border-teal-700 bg-teal-50/70 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {opt.label}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {opt.meta}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Retention policy */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Retention &amp; Auto-cleanup
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Recordings older than this window are eligible for removal. Any recording marked Keep forever is always exempt.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {RETENTION_OPTIONS.map((opt) => {
            const active = settings.retentionDays === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, retentionDays: opt.value as RetentionDays })
                }
                className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            <span>{recordings.length} saved</span>
            <span aria-hidden="true"> · </span>
            <span className="text-teal-700 dark:text-teal-400 font-medium">{keptCount} kept forever</span>
            <span aria-hidden="true"> · </span>
            <span>{expiringSoonCount} expiring soon</span>
            {expiredCount > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                  {expiredCount} expired
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            disabled={expiredCount === 0}
            onClick={onRequestCleanExpired}
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-red-50 hover:border-red-200 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            Clean expired ({expiredCount})
          </button>
        </div>
      </section>

      {/* Appearance & safety */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] divide-y divide-slate-100 dark:divide-slate-800">
        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Appearance
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Switch between light and dark themes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, darkMode: !settings.darkMode })}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            {settings.darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {settings.darkMode ? 'Light mode' : 'Dark mode'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Confirm before deleting recordings
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Ask before permanently removing local recordings from this device.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.confirmBeforeDelete}
            onClick={() =>
              onUpdateSettings({
                ...settings,
                confirmBeforeDelete: !settings.confirmBeforeDelete,
              })
            }
            className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              settings.confirmBeforeDelete ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                settings.confirmBeforeDelete ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Android reality & install guide */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-5 space-y-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Using LineVault on Android
        </h2>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          Grant Microphone, Phone state, Call log, and Notifications permissions above, then allow Display over other apps and Unrestricted battery so Android lets LineVault start recording automatically in the background when calls connect. Because Android 10+ restricts direct cellular line audio capture for third-party apps, the native service records via your microphone—turn on speakerphone for clearest capture of both voices.
        </p>
      </section>
    </div>
  );
}
