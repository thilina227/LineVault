import { CallRecording } from '../types';
import { buildRecordingFilename, formatCallDate, formatDuration } from './audioUtils';

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      Filesystem?: {
        writeFile: (options: {
          path: string;
          data: string;
          directory: string;
          recursive?: boolean;
        }) => Promise<{ uri: string }>;
        getUri: (options: { path: string; directory: string }) => Promise<{ uri: string }>;
      };
      Share?: {
        share: (options: {
          title?: string;
          text?: string;
          url?: string;
          files?: string[];
          dialogTitle?: string;
        }) => Promise<{ activityType?: string }>;
      };
    };
  };
}

function getCapacitor(): CapacitorWindow['Capacitor'] | undefined {
  return (window as CapacitorWindow).Capacitor;
}

export function isNativeAndroidApp(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap?.Plugins?.Share && cap?.Plugins?.Filesystem);
}

export function canShareFilesInBrowser(blob: Blob, recording: CallRecording): boolean {
  if (isNativeAndroidApp()) return true;
  if (typeof navigator === 'undefined' || !navigator.canShare) return false;
  try {
    const file = new File([blob], buildRecordingFilename(recording), {
      type: blob.type || recording.mimeType || 'audio/webm',
    });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function buildCallShareText(recording: CallRecording, durationSeconds: number): string {
  return [
    `Call recording: ${recording.contactName} (${formatDuration(durationSeconds)})`,
    recording.phoneNumber ? `Number: ${recording.phoneNumber}` : null,
    `Date: ${formatCallDate(recording.createdAt)}`,
    recording.notes.trim() ? `\nNotes:\n${recording.notes.trim()}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio file'));
    reader.readAsDataURL(blob);
  });
}

export type ShareOutcome = 'shared' | 'cancelled' | 'downloaded' | 'unavailable';

export async function shareAudioFile(
  recording: CallRecording,
  blob: Blob,
  durationSeconds: number
): Promise<ShareOutcome> {
  const fileName = buildRecordingFilename(recording);
  const text = buildCallShareText(recording, durationSeconds);

  // 1. Native Capacitor Android APK path (launches real Android share sheet with audio file)
  const cap = getCapacitor();
  if (cap?.isNativePlatform?.() && cap.Plugins?.Filesystem && cap.Plugins?.Share) {
    try {
      const base64Data = await blobToBase64(blob);
      const cachePath = `share/${fileName}`;
      await cap.Plugins.Filesystem.writeFile({
        path: cachePath,
        data: base64Data,
        directory: 'CACHE',
        recursive: true,
      });
      const { uri } = await cap.Plugins.Filesystem.getUri({
        path: cachePath,
        directory: 'CACHE',
      });
      await cap.Plugins.Share.share({
        title: recording.contactName,
        text,
        files: [uri],
        dialogTitle: 'Share call recording',
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) {
        return 'cancelled';
      }
      // Fall through to web share / download if plugin fails
    }
  }

  // 2. Web Share API with file attachment (mobile Chrome / Safari)
  try {
    const file = new File([blob], fileName, {
      type: blob.type || recording.mimeType || 'audio/webm',
    });
    if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: recording.contactName,
        text,
      });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'cancelled';
    }
  }

  // 3. No native file share available
  return 'unavailable';
}

export function downloadAudioBlob(recording: CallRecording, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = buildRecordingFilename(recording);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
