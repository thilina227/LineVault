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
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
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
    private ShizukuHelper.Session shizukuSession;
    private volatile boolean shizukuStarting = false;
    private volatile boolean stopRequested = false;
    private File currentOutputFile;
    private String currentFileName = "";
    private String currentMimeType = "audio/mp4";
    private String currentId;
    private long startedAt;
    private String currentDirection = "incoming";
    private String currentNumber = "";
    private View overlayView;
    private WindowManager windowManager;
    private final Handler ampHandler = new Handler(Looper.getMainLooper());
    private int peakAmplitude = 0;
    private String audioSourceUsed = "";
    private final Runnable ampSampler = new Runnable() {
        @Override
        public void run() {
            MediaRecorder mr = mediaRecorder;
            if (mr != null) {
                try {
                    int amp = mr.getMaxAmplitude();
                    if (amp > peakAmplitude) {
                        peakAmplitude = amp;
                    }
                } catch (Exception ignored) {
                    // Ignore transient state errors
                }
                ampHandler.postDelayed(this, 800L);
            }
        }
    };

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
            if (mediaRecorder != null || shizukuSession != null || shizukuStarting) {
                return START_STICKY;
            }
            stopRequested = false;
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
            RecordTrampolineActivity.notifyServiceAttemptDone();
            stopSelf();
            return;
        }

        showRecordingOverlay();

        boolean fgStarted = false;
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
            fgStarted = true;
        } catch (Exception e) {
            String detail = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
            CallRecorderPrefs.setLastError(this, "Android blocked mic start (" + detail + ").");
            Log.w(TAG, "Android blocked background microphone foreground service", e);
            removeRecordingOverlay();
            postTapToRecordFallbackNotification();
            stopSelf();
            return;
        } finally {
            RecordTrampolineActivity.notifyServiceAttemptDone();
            if (!fgStarted) {
                removeRecordingOverlay();
            }
        }

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(FALLBACK_NOTIFICATION_ID);
        }
        CallRecorderPrefs.clearLastError(this);

        currentId = "native-" + System.currentTimeMillis();
        startedAt = System.currentTimeMillis();
        peakAmplitude = 0;
        audioSourceUsed = "";

        // Prefer Shizuku privileged two-way cellular call capture when Shizuku is installed/running
        if (ShizukuHelper.isInstalled(this)) {
            shizukuStarting = true;
            currentFileName = currentId + ".wav";
            currentMimeType = "audio/wav";
            currentOutputFile = new File(CallRecorderPrefs.getPendingDir(this), currentFileName);
            CallRecorderPrefs.setActiveRecording(this, currentId, startedAt, currentDirection, currentNumber);

            new Thread(() -> {
                StringBuilder err = new StringBuilder();
                ShizukuHelper.Session session = ShizukuHelper.startCaptureSession(
                        getApplicationContext(),
                        currentOutputFile,
                        16000,
                        err
                );
                ampHandler.post(() -> {
                    shizukuStarting = false;
                    if (stopRequested) {
                        if (session != null) {
                            new Thread(() -> {
                                peakAmplitude = session.stop();
                                safeDelete(currentOutputFile);
                                CallRecorderPrefs.clearActiveRecording(getApplicationContext());
                            }).start();
                        } else {
                            safeDelete(currentOutputFile);
                            CallRecorderPrefs.clearActiveRecording(getApplicationContext());
                        }
                        removeRecordingOverlay();
                        stopForegroundCompat();
                        stopSelf();
                        return;
                    }
                    if (session != null) {
                        shizukuSession = session;
                        audioSourceUsed = "SHIZUKU:" + (session.sourceUsed != null && !session.sourceUsed.isEmpty()
                                ? session.sourceUsed
                                : "VOICE_CALL");
                        CallRecorderPrefs.clearLastError(this);
                        Log.i(TAG, "Started Shizuku call recording: " + currentId + " src=" + audioSourceUsed);
                    } else {
                        safeDelete(currentOutputFile);
                        String detail = err.toString().trim();
                        if (!detail.isEmpty()) {
                            CallRecorderPrefs.setLastError(this, detail + " (fell back to standard mic).");
                            Log.w(TAG, "Shizuku capture unavailable: " + detail);
                        }
                        startStandardMediaRecorder();
                    }
                });
            }, "LineVaultShizukuStart").start();
            return;
        }

        startStandardMediaRecorder();
    }

    private void startStandardMediaRecorder() {
        currentFileName = currentId + ".m4a";
        currentMimeType = "audio/mp4";
        currentOutputFile = new File(CallRecorderPrefs.getPendingDir(this), currentFileName);
        int bitrate = CallRecorderPrefs.getBitrate(this);
        peakAmplitude = 0;
        audioSourceUsed = "";

        // Prefer MIC (open room/speakerphone audio), then VOICE_RECOGNITION, then VOICE_COMMUNICATION.
        boolean started = false;
        if (tryStartMediaRecorder(MediaRecorder.AudioSource.MIC, bitrate)) {
            audioSourceUsed = "MIC";
            started = true;
        } else if (tryStartMediaRecorder(MediaRecorder.AudioSource.VOICE_RECOGNITION, bitrate)) {
            audioSourceUsed = "VOICE_RECOGNITION";
            started = true;
        } else if (tryStartMediaRecorder(MediaRecorder.AudioSource.VOICE_COMMUNICATION, bitrate)) {
            audioSourceUsed = "VOICE_COMMUNICATION";
            started = true;
        }

        if (!started) {
            CallRecorderPrefs.setLastError(this, "Android could not open the microphone during the call.");
            Log.e(TAG, "MIC, VOICE_RECOGNITION, and VOICE_COMMUNICATION sources all failed.");
            safeDelete(currentOutputFile);
            CallRecorderPrefs.clearActiveRecording(this);
            removeRecordingOverlay();
            stopForegroundCompat();
            stopSelf();
            return;
        }

        ampHandler.removeCallbacks(ampSampler);
        ampHandler.postDelayed(ampSampler, 800L);

        CallRecorderPrefs.setActiveRecording(this, currentId, startedAt, currentDirection, currentNumber);
        Log.i(TAG, "Started call recording: " + currentId + " using " + audioSourceUsed);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }

    private void showRecordingOverlay() {
        if (overlayView != null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            return;
        }
        try {
            windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (windowManager == null) return;

            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            pill.setPadding(dp(10), dp(6), dp(10), dp(6));

            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#E6111827"));
            bg.setCornerRadius(dp(99));
            bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
            pill.setBackground(bg);

            View dot = new View(this);
            LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(dp(8), dp(8));
            dotParams.setMarginEnd(dp(6));
            dot.setLayoutParams(dotParams);
            GradientDrawable dotBg = new GradientDrawable();
            dotBg.setShape(GradientDrawable.OVAL);
            dotBg.setColor(Color.parseColor("#EF4444"));
            dot.setBackground(dotBg);
            pill.addView(dot);

            TextView label = new TextView(this);
            label.setText("REC");
            label.setTextColor(Color.WHITE);
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            label.setAllCaps(true);
            label.setPadding(0, 0, dp(8), 0);
            pill.addView(label);

            TextView stopBtn = new TextView(this);
            stopBtn.setText("Stop");
            stopBtn.setTextColor(Color.parseColor("#FCA5A5"));
            stopBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            stopBtn.setOnClickListener(v -> stopRecordingAndShutdown());
            pill.addView(stopBtn);

            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    //noinspection deprecation
                    : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
                    PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.TOP | Gravity.END;
            params.x = dp(12);
            params.y = dp(48);

            windowManager.addView(pill, params);
            overlayView = pill;
        } catch (Exception e) {
            Log.w(TAG, "Could not show recording overlay: " + e.getMessage());
            overlayView = null;
        }
    }

    private void removeRecordingOverlay() {
        if (overlayView != null && windowManager != null) {
            try {
                windowManager.removeView(overlayView);
            } catch (Exception ignored) {
                // Already detached
            }
        }
        overlayView = null;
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
        stopRequested = true;
        ampHandler.removeCallbacks(ampSampler);

        final ShizukuHelper.Session activeShizuku = shizukuSession;
        shizukuSession = null;
        if (activeShizuku != null) {
            final File outFile = currentOutputFile;
            final String recId = currentId;
            final String recFileName = currentFileName;
            final String recMime = currentMimeType;
            final long recStartedAt = startedAt;
            final String recDir = currentDirection;
            final String recNum = currentNumber;
            final String recSrc = audioSourceUsed;
            currentOutputFile = null;
            currentId = null;

            new Thread(() -> {
                int finalPeak = activeShizuku.stop();
                boolean saved = outFile != null && outFile.exists() && outFile.length() > 512;
                if (saved && recId != null) {
                    writeMetadataFile(recId, outFile, recFileName, recMime, recStartedAt, recDir, recNum, finalPeak, recSrc);
                } else {
                    safeDelete(outFile);
                }
                CallRecorderPrefs.clearActiveRecording(getApplicationContext());
                ampHandler.post(() -> {
                    removeRecordingOverlay();
                    stopForegroundCompat();
                    stopSelf();
                });
            }, "LineVaultShizukuStop").start();
            return;
        }

        if (shizukuStarting) {
            // Startup thread will clean up when bind finishes
            return;
        }

        MediaRecorder mr = mediaRecorder;
        mediaRecorder = null;
        boolean savedAudio = false;

        if (mr != null) {
            try {
                int finalAmp = mr.getMaxAmplitude();
                if (finalAmp > peakAmplitude) {
                    peakAmplitude = finalAmp;
                }
            } catch (Exception ignored) {
                // Ignore amplitude read errors on stop
            }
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
            writeMetadataFile(
                    currentId,
                    currentOutputFile,
                    currentFileName,
                    currentMimeType,
                    startedAt,
                    currentDirection,
                    currentNumber,
                    peakAmplitude,
                    audioSourceUsed
            );
        } else {
            safeDelete(currentOutputFile);
        }

        CallRecorderPrefs.clearActiveRecording(this);
        currentOutputFile = null;
        currentId = null;
        removeRecordingOverlay();
        stopForegroundCompat();
        stopSelf();
    }

    private void writeMetadataFile(
            String recId,
            File outFile,
            String recFileName,
            String recMime,
            long recStartedAt,
            String recDirection,
            String recNumber,
            int recPeakAmp,
            String recSource
    ) {
        try {
            CallerLookup.CallerInfo info = CallerLookup.resolveForCall(
                    this,
                    recStartedAt,
                    recNumber,
                    recDirection
            );
            String finalNumber = !info.phoneNumber.isEmpty() ? info.phoneNumber : (recNumber != null ? recNumber : "");
            String finalName = info.contactName != null ? info.contactName : "";
            String finalDirection = !info.direction.isEmpty() ? info.direction : (recDirection != null ? recDirection : "incoming");

            long durationSec = Math.max(1, (System.currentTimeMillis() - recStartedAt) / 1000L);
            JSONObject meta = new JSONObject();
            meta.put("id", recId);
            meta.put("fileName", recFileName);
            meta.put("phoneNumber", finalNumber);
            meta.put("contactName", finalName);
            meta.put("direction", finalDirection);
            meta.put("createdAt", recStartedAt);
            meta.put("durationSeconds", durationSec);
            meta.put("sizeBytes", outFile.length());
            meta.put("mimeType", recMime);
            meta.put("peakAmplitude", recPeakAmp);
            meta.put("audioSource", recSource);

            File metaFile = new File(CallRecorderPrefs.getPendingDir(this), recId + ".json");
            try (FileOutputStream fos = new FileOutputStream(metaFile)) {
                fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
            }
            Log.i(TAG, "Saved pending recording metadata: " + metaFile.getName() + " peakAmp=" + recPeakAmp + " src=" + recSource);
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
        ampHandler.removeCallbacks(ampSampler);
        removeRecordingOverlay();
        if (mediaRecorder != null || shizukuSession != null) {
            stopRecordingAndShutdown();
        }
        super.onDestroy();
    }
}
