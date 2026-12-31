import { AudioQuality } from '../types';

export interface RecorderLevels {
  you: number; // 0..1
  caller: number; // 0..1
  elapsedSeconds: number;
}

export interface RecordingResult {
  blob: Blob;
  mimeType: string;
  durationSeconds: number;
  channels: 1 | 2;
  captureSource: 'mic' | 'dual';
  livePeaksYou: number[];
  livePeaksCaller: number[];
}

function getPreferredMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function getBitrateForQuality(quality: AudioQuality): number {
  switch (quality) {
    case 'standard':
      return 64_000;
    case 'high':
      return 128_000;
    case 'studio':
      return 192_000;
  }
}

export class DualChannelRecorder {
  private audioContext: AudioContext | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private micStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private analyserYou: AnalyserNode | null = null;
  private analyserCaller: AnalyserNode | null = null;
  private chunks: Blob[] = [];
  private rafId: number | null = null;
  private startTime = 0;
  private pausedDuration = 0;
  private pauseStartedAt: number | null = null;
  private activeSource: 'mic' | 'dual' = 'mic';
  private activeChannels: 1 | 2 = 1;
  private mimeType = 'audio/webm';
  private rawPeaksYou: number[] = [];
  private rawPeaksCaller: number[] = [];
  private lastSampleTime = 0;
  private onLevels?: (levels: RecorderLevels) => void;
  private onRemoteEnded?: () => void;

  public async start(options: {
    dualChannel: boolean;
    quality: AudioQuality;
    onLevels?: (levels: RecorderLevels) => void;
    onRemoteEnded?: () => void;
  }): Promise<{ captureSource: 'mic' | 'dual'; warning?: string }> {
    this.onLevels = options.onLevels;
    this.onRemoteEnded = options.onRemoteEnded;
    this.chunks = [];
    this.rawPeaksYou = [];
    this.rawPeaksCaller = [];
    this.pausedDuration = 0;
    this.pauseStartedAt = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is not supported in this browser.');
    }

    // 1. Capture user's voice via microphone
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    let warning: string | undefined;
    this.activeSource = 'mic';
    this.activeChannels = 1;

    // 2. Optionally capture remote/system call audio for dual-channel stereo recording
    if (options.dualChannel && navigator.mediaDevices.getDisplayMedia) {
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true, // Required by Chrome/Edge to enable audio capture picker
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          } as MediaTrackConstraints,
        });

        // Stop video tracks immediately; we only keep audio
        displayStream.getVideoTracks().forEach((t) => t.stop());

        const audioTracks = displayStream.getAudioTracks();
        if (audioTracks.length > 0) {
          this.remoteStream = new MediaStream(audioTracks);
          this.activeSource = 'dual';
          this.activeChannels = 2;
          audioTracks[0].addEventListener('ended', () => {
            this.onRemoteEnded?.();
          });
        } else {
          warning = 'No system or call audio track was shared. Recording your microphone only.';
        }
      } catch {
        warning = 'Second voice capture was skipped or unavailable on this device. Recording microphone audio only.';
      }
    }

    // 3. Build Web Audio graph (Left channel = You, Right channel = Caller)
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioContext = new AudioCtx();
    this.destination = this.audioContext.createMediaStreamDestination();
    this.destination.channelCount = this.activeChannels;

    const micSource = this.audioContext.createMediaStreamSource(this.micStream);
    this.analyserYou = this.audioContext.createAnalyser();
    this.analyserYou.fftSize = 256;
    micSource.connect(this.analyserYou);

    if (this.remoteStream && this.activeChannels === 2) {
      const merger = this.audioContext.createChannelMerger(2);
      const remoteSource = this.audioContext.createMediaStreamSource(this.remoteStream);

      this.analyserCaller = this.audioContext.createAnalyser();
      this.analyserCaller.fftSize = 256;
      remoteSource.connect(this.analyserCaller);

      // Left channel (0) = You, Right channel (1) = Caller
      micSource.connect(merger, 0, 0);
      remoteSource.connect(merger, 0, 1);
      merger.connect(this.destination);
    } else {
      micSource.connect(this.destination);
    }

    // 4. Start MediaRecorder
    const preferred = getPreferredMimeType();
    const recOptions: MediaRecorderOptions = {
      audioBitsPerSecond: getBitrateForQuality(options.quality),
    };
    if (preferred) {
      recOptions.mimeType = preferred;
    }

    this.mediaRecorder = new MediaRecorder(this.destination.stream, recOptions);
    this.mimeType = this.mediaRecorder.mimeType || preferred || 'audio/webm';

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.mediaRecorder.start(250);
    this.startTime = performance.now();
    this.lastSampleTime = this.startTime;
    this.startMeterLoop();

    return { captureSource: this.activeSource, warning };
  }

  public pause(): void {
    if (this.mediaRecorder?.state === 'recording') {
      this.mediaRecorder.pause();
      this.pauseStartedAt = performance.now();
    }
  }

  public resume(): void {
    if (this.mediaRecorder?.state === 'paused') {
      this.mediaRecorder.resume();
      if (this.pauseStartedAt !== null) {
        this.pausedDuration += performance.now() - this.pauseStartedAt;
        this.pauseStartedAt = null;
      }
    }
  }

  private getElapsedSeconds(): number {
    if (this.startTime === 0) return 0;
    const now = this.pauseStartedAt ?? performance.now();
    return Math.max(0, (now - this.startTime - this.pausedDuration) / 1000);
  }

  private readAnalyserLevel(analyser: AnalyserNode | null): number {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const normalized = (data[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / data.length);
    return Math.min(1, rms * 3.2);
  }

  private startMeterLoop(): void {
    const tick = () => {
      if (!this.mediaRecorder) return;
      const isPaused = this.mediaRecorder.state === 'paused';
      const you = isPaused ? 0 : this.readAnalyserLevel(this.analyserYou);
      const caller = isPaused ? 0 : this.readAnalyserLevel(this.analyserCaller);
      const elapsedSeconds = this.getElapsedSeconds();

      const now = performance.now();
      if (!isPaused && now - this.lastSampleTime >= 160) {
        this.rawPeaksYou.push(Math.max(0.06, you));
        this.rawPeaksCaller.push(this.activeChannels === 2 ? Math.max(0.06, caller) : Math.max(0.05, you * 0.55));
        this.lastSampleTime = now;
      }

      this.onLevels?.({ you, caller, elapsedSeconds });
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private normalizePeaks(raw: number[], targetBars = 72): number[] {
    if (raw.length === 0) {
      return Array.from({ length: targetBars }, () => 0.12);
    }
    const max = Math.max(...raw, 0.01);
    const out: number[] = [];
    for (let i = 0; i < targetBars; i++) {
      const idx = Math.floor((i / targetBars) * raw.length);
      out.push(Number(Math.min(1, Math.max(0.06, raw[idx] / max)).toFixed(3)));
    }
    return out;
  }

  public async stop(): Promise<RecordingResult> {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const durationSeconds = this.getElapsedSeconds();
    const recorder = this.mediaRecorder;

    const blob = await new Promise<Blob>((resolve) => {
      if (!recorder || recorder.state === 'inactive') {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
        return;
      }
      recorder.onstop = () => {
        resolve(new Blob(this.chunks, { type: this.mimeType }));
      };
      recorder.stop();
    });

    this.cleanup();

    return {
      blob,
      mimeType: this.mimeType,
      durationSeconds,
      channels: this.activeChannels,
      captureSource: this.activeSource,
      livePeaksYou: this.normalizePeaks(this.rawPeaksYou),
      livePeaksCaller: this.normalizePeaks(this.rawPeaksCaller),
    };
  }

  public cancel(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignore stop errors on cancel
      }
    }
    this.cleanup();
  }

  private cleanup(): void {
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.remoteStream?.getTracks().forEach((t) => t.stop());
    this.audioContext?.close().catch(() => {});
    this.micStream = null;
    this.remoteStream = null;
    this.audioContext = null;
    this.mediaRecorder = null;
    this.destination = null;
    this.analyserYou = null;
    this.analyserCaller = null;
  }
}
