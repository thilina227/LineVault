import { CallRecording, RetentionDays } from '../types';

const MS_PER_DAY = 86_400_000;

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatCallDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  const yesterday = new Date(now.getTime() - MS_PER_DAY);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Today, ${timeStr}`;
  if (isYesterday) return `Yesterday, ${timeStr}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })}, ${timeStr}`;
}

export interface RetentionInfo {
  isExempt: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysLeft: number | null;
  expiresAt: number | null;
  label: string;
}

export function getRetentionInfo(recording: CallRecording, retentionDays: RetentionDays): RetentionInfo {
  if (recording.keepForever) {
    return {
      isExempt: true,
      isExpired: false,
      isExpiringSoon: false,
      daysLeft: null,
      expiresAt: null,
      label: 'Kept forever',
    };
  }
  if (retentionDays === 0) {
    return {
      isExempt: false,
      isExpired: false,
      isExpiringSoon: false,
      daysLeft: null,
      expiresAt: null,
      label: 'No expiry',
    };
  }
  const expiresAt = recording.createdAt + retentionDays * MS_PER_DAY;
  const remainingMs = expiresAt - Date.now();
  const daysLeft = Math.ceil(remainingMs / MS_PER_DAY);

  if (remainingMs <= 0) {
    return {
      isExempt: false,
      isExpired: true,
      isExpiringSoon: true,
      daysLeft: 0,
      expiresAt,
      label: 'Expired',
    };
  }

  return {
    isExempt: false,
    isExpired: false,
    isExpiringSoon: daysLeft <= 5,
    daysLeft,
    expiresAt,
    label: daysLeft === 1 ? 'Expires in 1d' : `Expires in ${daysLeft}d`,
  };
}

export function getFileExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'webm';
}

export function buildRecordingFilename(recording: CallRecording): string {
  const cleanPart = (val: string) =>
    val
      .replace(/[^a-zA-Z0-9+_-]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const name = (recording.contactName || '').trim();
  const number = (recording.phoneNumber || '').trim();
  const parts: string[] = [];
  if (name && name.toLowerCase() !== 'unknown caller') {
    parts.push(cleanPart(name).slice(0, 32));
  }
  if (number && number !== name) {
    parts.push(cleanPart(number).slice(0, 20));
  }
  const identity = parts.filter(Boolean).join('_') || 'Unknown_Caller';
  const d = new Date(recording.createdAt);
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
  const ext = getFileExtension(recording.mimeType);
  return `LineVault_${identity}_${stamp}.${ext}`;
}

function downsampleChannel(data: Float32Array, bars: number): number[] {
  const blockSize = Math.max(1, Math.floor(data.length / bars));
  const peaks: number[] = [];
  let maxVal = 0.001;

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    let sumSq = 0;
    const end = Math.min(data.length, start + blockSize);
    for (let j = start; j < end; j++) {
      sumSq += data[j] * data[j];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    peaks.push(rms);
    if (rms > maxVal) maxVal = rms;
  }

  return peaks.map((p) => Number(Math.min(1, Math.max(0.06, p / maxVal)).toFixed(3)));
}

export async function extractAudioMetadata(
  blob: Blob,
  bars = 72
): Promise<{
  durationSeconds: number;
  channels: 1 | 2;
  waveformYou: number[];
  waveformCaller: number[];
  isSilent: boolean;
}> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const durationSeconds = audioBuffer.duration || 0;
    const ch0 = audioBuffer.getChannelData(0);

    let peakAbs = 0;
    const stride = Math.max(1, Math.floor(ch0.length / 8000));
    for (let i = 0; i < ch0.length; i += stride) {
      const a = Math.abs(ch0[i]);
      if (a > peakAbs) peakAbs = a;
    }

    const waveformYou = downsampleChannel(ch0, bars);

    if (audioBuffer.numberOfChannels >= 2) {
      const ch1 = audioBuffer.getChannelData(1);
      for (let i = 0; i < ch1.length; i += stride) {
        const a = Math.abs(ch1[i]);
        if (a > peakAbs) peakAbs = a;
      }
      const waveformCaller = downsampleChannel(ch1, bars);
      return { durationSeconds, channels: 2, waveformYou, waveformCaller, isSilent: peakAbs < 0.002 };
    }

    // Mono fallback: mirror gently with subtle attenuation for display consistency
    return {
      durationSeconds,
      channels: 1,
      waveformYou,
      waveformCaller: waveformYou.map((v) => Number((v * 0.65).toFixed(3))),
      isSilent: peakAbs < 0.002,
    };
  } catch {
    // Graceful fallback if browser cannot decode container metadata
    const flat = Array.from({ length: bars }, (_, i) => Number((0.18 + Math.abs(Math.sin(i * 0.45)) * 0.45).toFixed(3)));
    return {
      durationSeconds: 0,
      channels: 1,
      waveformYou: flat,
      waveformCaller: flat.map((v) => Number((v * 0.6).toFixed(3))),
      isSilent: false,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}
