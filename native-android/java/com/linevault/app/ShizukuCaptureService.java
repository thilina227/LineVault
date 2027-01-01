package com.linevault.app;

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;

/**
 * Shizuku UserService running under ADB shell (UID 2000) so it holds CAPTURE_AUDIO_OUTPUT
 * and can record both sides of a cellular call (VOICE_CALL) on an unrooted Pixel without root.
 * Audio is written as a standard 16-bit PCM WAV file into the ParcelFileDescriptor provided
 * by LineVault's CallRecordingService (no storage permissions or cross-UID path access needed).
 */
public class ShizukuCaptureService extends IShizukuAudioService.Stub {
    private static final String TAG = "LineVaultShizukuCap";
    private static final int WAV_HEADER_SIZE = 44;

    private AudioRecord audioRecord;
    private ParcelFileDescriptor activePfd;
    private FileOutputStream activeStream;
    private Thread captureThread;
    private volatile boolean recording = false;
    private volatile int peakAmplitude = 0;
    private volatile long totalAudioBytes = 0L;
    private volatile String audioSourceUsed = "";
    private int activeSampleRate = 16000;

    public ShizukuCaptureService() {
    }

    @Override
    public synchronized String startRecording(ParcelFileDescriptor outputFd, int sampleRate) {
        if (recording) {
            return "";
        }
        if (outputFd == null) {
            return "Missing output file descriptor.";
        }

        int targetRate = sampleRate > 0 ? sampleRate : 16000;
        int channelConfig = AudioFormat.CHANNEL_IN_MONO;
        int audioFormat = AudioFormat.ENCODING_PCM_16BIT;
        int minBuf = AudioRecord.getMinBufferSize(targetRate, channelConfig, audioFormat);
        int bufferSize = Math.max(minBuf > 0 ? minBuf * 2 : 8192, 8192);

        int[] sources = new int[]{
                MediaRecorder.AudioSource.VOICE_CALL,
                MediaRecorder.AudioSource.VOICE_DOWNLINK,
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                MediaRecorder.AudioSource.MIC
        };
        String[] sourceNames = new String[]{
                "VOICE_CALL",
                "VOICE_DOWNLINK",
                "VOICE_RECOGNITION",
                "MIC"
        };

        AudioRecord chosen = null;
        String chosenName = "";
        StringBuilder errors = new StringBuilder();

        for (int i = 0; i < sources.length; i++) {
            AudioRecord candidate = null;
            try {
                candidate = new AudioRecord(sources[i], targetRate, channelConfig, audioFormat, bufferSize);
                if (candidate.getState() != AudioRecord.STATE_INITIALIZED) {
                    errors.append(sourceNames[i]).append(": uninitialized; ");
                    candidate.release();
                    continue;
                }
                candidate.startRecording();
                if (candidate.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                    errors.append(sourceNames[i]).append(": not recording; ");
                    candidate.release();
                    continue;
                }
                chosen = candidate;
                chosenName = sourceNames[i];
                break;
            } catch (Throwable t) {
                errors.append(sourceNames[i]).append(": ").append(t.getClass().getSimpleName());
                if (t.getMessage() != null) {
                    errors.append("(").append(t.getMessage()).append(")");
                }
                errors.append("; ");
                if (candidate != null) {
                    try {
                        candidate.release();
                    } catch (Throwable ignored) {
                    }
                }
            }
        }

        if (chosen == null) {
            try {
                outputFd.close();
            } catch (IOException ignored) {
            }
            return "No audio source available (" + errors.toString().trim() + ")";
        }

        try {
            activePfd = outputFd;
            activeStream = new FileOutputStream(outputFd.getFileDescriptor());
            // Write placeholder 44-byte WAV header (patched with final sizes on stop)
            activeStream.write(buildWavHeader(0L, targetRate, 1, 16));
            activeStream.flush();
        } catch (IOException e) {
            try {
                chosen.stop();
            } catch (Throwable ignored) {
            }
            chosen.release();
            closeOutputsQuietly();
            return "Failed to open output stream: " + e.getMessage();
        }

        audioRecord = chosen;
        audioSourceUsed = chosenName;
        activeSampleRate = targetRate;
        peakAmplitude = 0;
        totalAudioBytes = 0L;
        recording = true;

        final AudioRecord recRef = chosen;
        final FileOutputStream outRef = activeStream;
        final int readBufSize = Math.max(4096, Math.min(bufferSize, 16384));

        captureThread = new Thread(() -> {
            byte[] buf = new byte[readBufSize];
            while (recording) {
                int read;
                try {
                    read = recRef.read(buf, 0, buf.length);
                } catch (Throwable t) {
                    Log.w(TAG, "AudioRecord read error: " + t.getMessage());
                    break;
                }
                if (read > 0) {
                    try {
                        outRef.write(buf, 0, read);
                        totalAudioBytes += read;
                    } catch (IOException e) {
                        Log.w(TAG, "Audio write error: " + e.getMessage());
                        break;
                    }
                    // Track peak 16-bit PCM sample magnitude (0..32767)
                    for (int i = 0; i + 1 < read; i += 2) {
                        int lo = buf[i] & 0xFF;
                        int hi = buf[i + 1];
                        int sample = (short) ((hi << 8) | lo);
                        int abs = sample == Short.MIN_VALUE ? 32767 : Math.abs(sample);
                        if (abs > peakAmplitude) {
                            peakAmplitude = abs;
                        }
                    }
                } else if (read == 0) {
                    try {
                        Thread.sleep(10L);
                    } catch (InterruptedException ignored) {
                        break;
                    }
                } else {
                    break;
                }
            }
        }, "LineVaultShizukuAudio");
        captureThread.start();

        Log.i(TAG, "Shizuku capture started using " + chosenName + " at " + targetRate + "Hz");
        return "";
    }

    @Override
    public synchronized int stopRecording() {
        if (!recording && audioRecord == null) {
            closeOutputsQuietly();
            return peakAmplitude;
        }
        recording = false;

        AudioRecord rec = audioRecord;
        audioRecord = null;
        if (rec != null) {
            try {
                rec.stop();
            } catch (Throwable ignored) {
            }
        }

        Thread t = captureThread;
        captureThread = null;
        if (t != null) {
            try {
                t.join(1500L);
            } catch (InterruptedException ignored) {
            }
        }

        if (rec != null) {
            try {
                rec.release();
            } catch (Throwable ignored) {
            }
        }

        if (activeStream != null) {
            try {
                activeStream.flush();
                FileChannel channel = activeStream.getChannel();
                if (channel != null && channel.isOpen()) {
                    channel.position(0);
                    channel.write(ByteBuffer.wrap(buildWavHeader(totalAudioBytes, activeSampleRate, 1, 16)));
                    channel.force(false);
                }
            } catch (Throwable e) {
                Log.w(TAG, "Failed to finalize WAV header: " + e.getMessage());
            }
        }

        closeOutputsQuietly();
        Log.i(TAG, "Shizuku capture stopped. bytes=" + totalAudioBytes + " peak=" + peakAmplitude + " src=" + audioSourceUsed);
        return peakAmplitude;
    }

    @Override
    public boolean isRecording() {
        return recording;
    }

    @Override
    public int getPeakAmplitude() {
        return peakAmplitude;
    }

    @Override
    public String getAudioSourceUsed() {
        return audioSourceUsed;
    }

    @Override
    public void destroy() {
        try {
            stopRecording();
        } catch (Throwable ignored) {
        }
        System.exit(0);
    }

    private void closeOutputsQuietly() {
        if (activeStream != null) {
            try {
                activeStream.close();
            } catch (IOException ignored) {
            }
            activeStream = null;
        }
        if (activePfd != null) {
            try {
                activePfd.close();
            } catch (IOException ignored) {
            }
            activePfd = null;
        }
    }

    private static byte[] buildWavHeader(long dataLength, int sampleRate, int channels, int bitsPerSample) {
        long totalDataLen = dataLength + (WAV_HEADER_SIZE - 8);
        long byteRate = (long) sampleRate * channels * bitsPerSample / 8L;
        int blockAlign = channels * bitsPerSample / 8;

        ByteBuffer header = ByteBuffer.allocate(WAV_HEADER_SIZE).order(ByteOrder.LITTLE_ENDIAN);
        header.put(new byte[]{'R', 'I', 'F', 'F'});
        header.putInt((int) totalDataLen);
        header.put(new byte[]{'W', 'A', 'V', 'E'});
        header.put(new byte[]{'f', 'm', 't', ' '});
        header.putInt(16); // PCM chunk size
        header.putShort((short) 1); // AudioFormat = PCM
        header.putShort((short) channels);
        header.putInt(sampleRate);
        header.putInt((int) byteRate);
        header.putShort((short) blockAlign);
        header.putShort((short) bitsPerSample);
        header.put(new byte[]{'d', 'a', 't', 'a'});
        header.putInt((int) dataLength);
        return header.array();
    }
}
