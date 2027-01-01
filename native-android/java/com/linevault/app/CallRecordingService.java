package com.linevault.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

public class CallRecordingService extends Service {
    private static final String TAG = "LineVaultRecorder";
    public static final String ACTION_START = "com.linevault.app.action.START_RECORDING";
    public static final String ACTION_STOP = "com.linevault.app.action.STOP_RECORDING";
    public static final String EXTRA_DIRECTION = "direction";
    public static final String EXTRA_NUMBER = "number";
    public static final String EXTRA_START_FROM_TAP = "start_from_tap";

    private static final String CHANNEL_ID = "linevault_recording";
    private static final int NOTIFICATION_ID = 4401;
    private static final int FALLBACK_NOTIFICATION_ID = 4402;

    private MediaRecorder mediaRecorder;
    private File currentOutputFile;
    private String currentId;
    private long startedAt;
    private String currentDirection = "incoming";
    private String currentNumber = "";

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureNotificationChannel();
        if (intent == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopRecordingAndShutdown();
            return START_NOT_STICKY;
        }
        if (ACTION_START.equals(action)) {
            if (mediaRecorder != null) {
                return START_STICKY;
            }
            currentDirection = intent.getStringExtra(EXTRA_DIRECTION);
            if (currentDirection == null || currentDirection.isEmpty()) {
                currentDirection = "incoming";
            }
            currentNumber = intent.getStringExtra(EXTRA_NUMBER);
            if (currentNumber == null) {
                currentNumber = "";
            }
            startForegroundAndRecord();
        }
        return START_NOT_STICKY;
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Call Recording",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Shows while LineVault is recording an active phone call.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildActiveNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        Intent stopIntent = new Intent(this, CallRecordingService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(this, 1, stopIntent, piFlags);

        String subtitle = currentNumber.isEmpty()
                ? "Recording microphone audio (use speakerphone for best clarity)"
                : "Call with " + currentNumber;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("LineVault is recording call")
                .setContentText(subtitle)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(contentIntent)
                .addAction(android.R.drawable.ic_media_pause, "Stop", stopPending)
                .build();
    }

    private void postTapToRecordFallbackNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_START_FROM_TAP, true);
        openIntent.putExtra(EXTRA_DIRECTION, currentDirection);
        openIntent.putExtra(EXTRA_NUMBER, currentNumber);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent openPending = PendingIntent.getActivity(this, 2, openIntent, piFlags);

        Notification note = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentTitle("Call detected — tap to record")
                .setContentText("Enable 'Display over other apps' in LineVault Settings for hands-free auto-record.")
                .setAutoCancel(true)
                .setContentIntent(openPending)
                .build();
        manager.notify(FALLBACK_NOTIFICATION_ID, note);
    }

    private void startForegroundAndRecord() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            CallRecorderPrefs.setLastError(this, "Microphone permission is not granted.");
            Log.w(TAG, "RECORD_AUDIO permission missing; skipping auto-record.");
            stopSelf();
            return;
        }

        try {
            Notification notification = buildActiveNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            CallRecorderPrefs.setLastError(
                    this,
                    "Android blocked background mic start. Enable 'Display over other apps' and 'Battery unrestricted' in Settings."
            );
            Log.w(TAG, "Android blocked background microphone foreground service", e);
            postTapToRecordFallbackNotification();
            stopSelf();
            return;
        }

        CallRecorderPrefs.clearLastError(this);

        currentId = "native-" + System.currentTimeMillis();
        startedAt = System.currentTimeMillis();
        currentOutputFile = new File(CallRecorderPrefs.getPendingDir(this), currentId + ".m4a");
        int bitrate = CallRecorderPrefs.getBitrate(this);

        // Prefer VOICE_COMMUNICATION, fall back to MIC if unsupported on device
        if (!tryStartMediaRecorder(MediaRecorder.AudioSource.VOICE_COMMUNICATION, bitrate)) {
            if (!tryStartMediaRecorder(MediaRecorder.AudioSource.MIC, bitrate)) {
                Log.e(TAG, "Both VOICE_COMMUNICATION and MIC sources failed.");
                safeDelete(currentOutputFile);
                CallRecorderPrefs.clearActiveRecording(this);
                stopForegroundCompat();
                stopSelf();
                return;
            }
        }

        CallRecorderPrefs.setActiveRecording(this, currentId, startedAt, currentDirection, currentNumber);
        Log.i(TAG, "Started call recording: " + currentId);
    }

    private boolean tryStartMediaRecorder(int audioSource, int bitrate) {
        MediaRecorder mr = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                mr = new MediaRecorder(this);
            } else {
                mr = new MediaRecorder();
            }
            mr.setAudioSource(audioSource);
            mr.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            mr.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            mr.setAudioEncodingBitRate(bitrate);
            mr.setAudioSamplingRate(44100);
            mr.setOutputFile(currentOutputFile.getAbsolutePath());
            mr.prepare();
            mr.start();
            mediaRecorder = mr;
            return true;
        } catch (Exception e) {
            Log.w(TAG, "AudioSource " + audioSource + " failed: " + e.getMessage());
            if (mr != null) {
                try {
                    mr.reset();
                    mr.release();
                } catch (Exception ignored) {
                    // Ignore cleanup errors
                }
            }
            return false;
        }
    }

    private void stopRecordingAndShutdown() {
        MediaRecorder mr = mediaRecorder;
        mediaRecorder = null;
        boolean savedAudio = false;

        if (mr != null) {
            try {
                mr.stop();
                savedAudio = currentOutputFile != null && currentOutputFile.exists() && currentOutputFile.length() > 512;
            } catch (Exception e) {
                Log.w(TAG, "MediaRecorder stop failed: " + e.getMessage());
            } finally {
                try {
                    mr.reset();
                    mr.release();
                } catch (Exception ignored) {
                    // Ignore cleanup errors
                }
            }
        }

        if (savedAudio && currentId != null && currentOutputFile != null) {
            writeMetadataFile();
        } else {
            safeDelete(currentOutputFile);
        }

        CallRecorderPrefs.clearActiveRecording(this);
        currentOutputFile = null;
        currentId = null;
        stopForegroundCompat();
        stopSelf();
    }

    private void writeMetadataFile() {
        try {
            long durationSec = Math.max(1, (System.currentTimeMillis() - startedAt) / 1000L);
            JSONObject meta = new JSONObject();
            meta.put("id", currentId);
            meta.put("phoneNumber", currentNumber != null ? currentNumber : "");
            meta.put("direction", currentDirection != null ? currentDirection : "incoming");
            meta.put("createdAt", startedAt);
            meta.put("durationSeconds", durationSec);
            meta.put("sizeBytes", currentOutputFile.length());
            meta.put("mimeType", "audio/mp4");

            File metaFile = new File(CallRecorderPrefs.getPendingDir(this), currentId + ".json");
            try (FileOutputStream fos = new FileOutputStream(metaFile)) {
                fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
            }
            Log.i(TAG, "Saved pending recording metadata: " + metaFile.getName());
        } catch (Exception e) {
            Log.e(TAG, "Failed to write metadata file", e);
        }
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    private void safeDelete(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @Override
    public void onDestroy() {
        if (mediaRecorder != null) {
            stopRecordingAndShutdown();
        }
        super.onDestroy();
    }
}
