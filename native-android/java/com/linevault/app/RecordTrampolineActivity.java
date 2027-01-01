package com.linevault.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import java.lang.ref.WeakReference;

/**
 * Transparent, short-lived Activity launched when a call connects (using the
 * user-granted SYSTEM_ALERT_WINDOW exemption). Brings the app briefly into the
 * foreground TOP state so Android 14/15 allows starting CallRecordingService
 * with FOREGROUND_SERVICE_TYPE_MICROPHONE, then closes itself immediately.
 */
public class RecordTrampolineActivity extends Activity {
    private static final String TAG = "LineVaultTrampoline";
    private static final long START_DELAY_MS = 100L;
    private static final long SAFETY_FINISH_MS = 2500L;

    private static WeakReference<RecordTrampolineActivity> activeRef = new WeakReference<>(null);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean startedService = false;
    private boolean finished = false;

    public static void notifyServiceAttemptDone() {
        RecordTrampolineActivity act = activeRef.get();
        if (act != null) {
            act.handler.post(act::finishQuietly);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeRef = new WeakReference<>(this);

        // Keep phone call screen touchable behind this transparent trampoline
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
        } else {
            //noinspection deprecation
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        }

        //noinspection deprecation
        overridePendingTransition(0, 0);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (startedService) return;
        startedService = true;

        // Wait briefly so WindowManagerService/ActivityManagerService confirms TOP state
        handler.postDelayed(this::launchRecordingService, START_DELAY_MS);
        handler.postDelayed(this::finishQuietly, SAFETY_FINISH_MS);
    }

    private void launchRecordingService() {
        if (finished || isFinishing()) return;

        Intent incoming = getIntent();
        String direction = incoming != null ? incoming.getStringExtra(CallRecordingService.EXTRA_DIRECTION) : "incoming";
        String number = incoming != null ? incoming.getStringExtra(CallRecordingService.EXTRA_NUMBER) : "";

        Intent serviceIntent = new Intent(this, CallRecordingService.class);
        serviceIntent.setAction(CallRecordingService.ACTION_START);
        serviceIntent.putExtra(CallRecordingService.EXTRA_DIRECTION, direction);
        serviceIntent.putExtra(CallRecordingService.EXTRA_NUMBER, number);

        try {
            ContextCompat.startForegroundService(this, serviceIntent);
        } catch (Exception e) {
            String detail = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
            CallRecorderPrefs.setLastError(this, "Trampoline could not start recorder (" + detail + ").");
            Log.w(TAG, "Failed to start CallRecordingService from trampoline", e);
            finishQuietly();
        }
    }

    private void finishQuietly() {
        if (finished || isFinishing()) return;
        finished = true;
        handler.removeCallbacksAndMessages(null);
        finish();
        //noinspection deprecation
        overridePendingTransition(0, 0);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (activeRef.get() == this) {
            activeRef.clear();
        }
        super.onDestroy();
    }
}
