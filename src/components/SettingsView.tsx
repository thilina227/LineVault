import { useEffect, useState } from 'react';
import {
  ExternalLink,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AppSettings,
  AutoRecordScope,
  AudioQuality,
  CallRecording,
  DriveBackupItem,
  RETENTION_OPTIONS,
  RetentionDays,
} from '../types';
import { formatFileSize, getRetentionInfo } from '../lib/audioUtils';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SettingsViewProps {
  settings: AppSettings;
  recordings: CallRecording[];
  driveUser: User | null;
  driveFiles: DriveBackupItem[];
  driveLoading: boolean;
  driveError: string | null;
  onUpdateSettings: (next: AppSettings) => void;
  onDriveSignIn: () => Promise<void>;
  onDriveSignOut: () => Promise<void>;
  onRefreshDriveFiles: () => Promise<void>;
  onRequestDeleteDriveItem: (item: DriveBackupItem) => void;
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
  driveUser,
  driveFiles,
  driveLoading,
  driveError,
  onUpdateSettings,
  onDriveSignIn,
  onDriveSignOut,
  onRefreshDriveFiles,
  onRequestDeleteDriveItem,
  onRequestCleanExpired,
}: SettingsViewProps) {
  const [newContact, setNewContact] = useState('');

  useEffect(() => {
    if (driveUser && driveFiles.length === 0 && !driveLoading && !driveError) {
      void onRefreshDriveFiles();
    }
  }, [driveUser]);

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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 lg:py-8 space-y-6 pb-20">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure automatic call recording, retention duration, and Google Drive backups.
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
              Automatically starts capturing audio as soon as a matching call is answered.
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
                Keep your voice on the left channel and the caller on the right channel when available.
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

      {/* Google Drive Backup */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141921] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Google Drive
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {driveUser
                ? `Connected as ${driveUser.email || driveUser.displayName || 'Google account'}`
                : 'Connect Google Drive to upload recordings into a LineVault Recordings folder.'}
            </p>
          </div>
          {!driveUser ? (
            <GoogleSignInButton onClick={() => void onDriveSignIn()} disabled={driveLoading} />
          ) : (
            <button
              type="button"
              onClick={() => void onDriveSignOut()}
              className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          )}
        </div>

        {driveUser && (
          <>
            <div className="flex items-start justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-4">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Auto-upload new recordings
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Uploads each newly saved call recording while signed in.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoUploadDrive}
                onClick={() =>
                  onUpdateSettings({ ...settings, autoUploadDrive: !settings.autoUploadDrive })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  settings.autoUploadDrive ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    settings.autoUploadDrive ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Uploaded files in Drive
                </span>
                <button
                  type="button"
                  disabled={driveLoading}
                  onClick={() => void onRefreshDriveFiles()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {driveError && (
                <p className="text-xs text-red-600 dark:text-red-400">{driveError}</p>
              )}

              {driveLoading ? (
                <div className="space-y-2">
                  <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-10 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                </div>
              ) : driveFiles.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No recordings uploaded to Google Drive yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {driveFiles.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/40 dark:bg-slate-900/40"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.size ? formatFileSize(Number(item.size)) : 'Audio file'}
                          {item.createdTime
                            ? ` · ${new Date(item.createdTime).toLocaleDateString()}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.webViewLink && (
                          <a
                            href={item.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${item.name} in Drive`}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRequestDeleteDriveItem(item)}
                          aria-label={`Delete ${item.name} from Drive`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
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
              Ask before permanently removing local recordings. Drive deletions always confirm.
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
          Open this app in Chrome on Android and tap the menu icon then Add to Home screen for an app-like experience. Because Android 10 and newer block standard apps and web browsers from tapping directly into cellular carrier call audio streams, live browser recording uses microphone audio (and dual-channel tab/system audio on supported desktop browsers). You can also import recordings saved by your phone dialer to tag, annotate, retain, share to WhatsApp, and back up to Google Drive.
        </p>
      </section>
    </div>
  );
}
