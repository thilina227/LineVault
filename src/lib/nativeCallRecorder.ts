import { AppSettings, CallDirection, CallRecording } from '../types';
import { extractAudioMetadata } from './audioUtils';

export interface NativeRecorderPermissions {
  recordAudio: boolean;
  readPhoneState: boolean;
  readCallLog: boolean;
  readContacts?: boolean;
  notifications: boolean;
  overlay: boolean;
  batteryUnrestricted: boolean;
}

export interface ShizukuStatus {
  installed: boolean;
  running: boolean;
  granted: boolean;
}

export interface NativeRecorderStatus {
  permissions: NativeRecorderPermissions;
  shizuku?: ShizukuStatus;
  isRecording: boolean;
  pendingCount: number;
  autoRecordEnabled: boolean;
  lastError?: string;
}

interface PendingNativeMeta {
  id: string;
  phoneNumber: string;
  contactName?: string;
  direction: string;
  createdAt: number;
  durationSeconds: number;
  sizeBytes: number;
  mimeType: string;
  peakAmplitude?: number;
  audioSource?: string;
}

interface CallRecorderNativePlugin {
  getStatus: () => Promise<NativeRecorderStatus>;
  requestPermissions: () => Promise<NativeRecorderStatus>;
  requestShizukuPermission: () => Promise<NativeRecorderStatus>;
  requestOverlayPermission: () => Promise<NativeRecorderStatus>;
  requestBatteryExemption: () => Promise<NativeRecorderStatus>;
  syncSettings: (settings: {
    autoRecordEnabled: boolean;
    autoRecordScope: string;
    selectedContacts: string[];
    audioQuality: string;
  }) => Promise<{ ok: boolean }>;
  getPendingRecordings: () => Promise<{ recordings: PendingNativeMeta[] }>;
  readPendingAudio: (opts: { id: string }) => Promise<{ base64: string; mimeType: string }>;
  deletePendingRecording: (opts: { id: string }) => Promise<{ ok: boolean }>;
  stopActiveRecording: () => Promise<{ ok: boolean }>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CallRecorder?: CallRecorderNativePlugin;
    };
  };
}

function getPlugin(): CallRecorderNativePlugin | null {
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.() || !cap.Plugins?.CallRecorder) {
    return null;
  }
  return cap.Plugins.CallRecorder;
}

export function isNativeCallRecorderAvailable(): boolean {
  return getPlugin() !== null;
}

export async function getNativeRecorderStatus(): Promise<NativeRecorderStatus | null> {
  const plugin = getPlugin();
  if (!plugin) return null;
  try {
    return await plugin.getStatus();
  } catch {
    return null;
  }
}

export async function requestNativeCallPermissions(): Promise<NativeRecorderStatus | null> {
  const plugin = getPlugin();
  if (!plugin) return null;
  try {
    return await plugin.requestPermissions();
  } catch {
    return null;
  }
}

export async function requestShizukuPermission(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.requestShizukuPermission();
  } catch {
    // Ignore on unsupported devices
  }
}

export async function requestOverlayPermission(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.requestOverlayPermission();
  } catch {
    // Ignore on unsupported devices
  }
}

export async function requestBatteryExemption(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.requestBatteryExemption();
  } catch {
    // Ignore on unsupported devices
  }
}

export async function syncNativeRecorderSettings(settings: AppSettings): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.syncSettings({
      autoRecordEnabled: settings.autoRecordEnabled,
      autoRecordScope: settings.autoRecordScope,
      selectedContacts: settings.selectedContacts,
      audioQuality: settings.audioQuality,
    });
  } catch {
    // Non-fatal on unsupported platforms
  }
}

export async function stopActiveNativeRecording(): Promise<void> {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    await plugin.stopActiveRecording();
  } catch {
    // Ignore
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function importPendingNativeRecordings(
  saveFn: (recording: CallRecording, blob: Blob) => Promise<void>
): Promise<number> {
  const plugin = getPlugin();
  if (!plugin) return 0;

  let imported = 0;
  try {
    const { recordings } = await plugin.getPendingRecordings();
    if (!recordings || recordings.length === 0) return 0;

    for (const meta of recordings) {
      try {
        const audio = await plugin.readPendingAudio({ id: meta.id });
        const blob = base64ToBlob(audio.base64, audio.mimeType || meta.mimeType || 'audio/mp4');
        const extracted = await extractAudioMetadata(blob, 72);

        const direction: CallDirection =
          meta.direction === 'outgoing' ? 'outgoing' : 'incoming';

        const phoneNumber = meta.phoneNumber?.trim() || '';
        const resolvedName = meta.contactName?.trim() || '';
        const displayName = resolvedName || phoneNumber || 'Unknown Caller';
        const isSilenced =
          extracted.isSilent || (typeof meta.peakAmplitude === 'number' && meta.peakAmplitude === 0);

        const recording: CallRecording = {
          id: meta.id,
          contactName: displayName,
          phoneNumber,
          direction,
          createdAt: meta.createdAt || Date.now(),
          durationSeconds:
            extracted.durationSeconds > 0.2 ? extracted.durationSeconds : meta.durationSeconds,
          mimeType: blob.type || 'audio/mp4',
          sizeBytes: blob.size || meta.sizeBytes,
          channels: extracted.channels,
          waveformYou: extracted.waveformYou,
          waveformCaller: extracted.waveformCaller,
          tagIds: [],
          notes: '',
          bookmarks: [],
          keepForever: false,
          autoRecorded: true,
          captureSource: 'mic',
          audioSilenced: isSilenced,
          audioSource: meta.audioSource || undefined,
        };

        await saveFn(recording, blob);
        await plugin.deletePendingRecording({ id: meta.id });
        imported++;
      } catch {
        // Leave item pending so it retries on next foreground
      }
    }
  } catch {
    return imported;
  }

  return imported;
}
