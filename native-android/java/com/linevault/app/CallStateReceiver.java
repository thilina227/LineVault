package com.linevault.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.telephony.TelephonyManager;
import android.util.Log;
import androidx.core.content.ContextCompat;

public class CallStateReceiver extends BroadcastReceiver {
    private static final String TAG = "LineVaultCallReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) {
            return;
        }

        String state = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        if (state == null) return;

        @SuppressWarnings("deprecation")
        String number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
        if (number != null && !number.trim().isEmpty()) {
            CallRecorderPrefs.setLastNumber(context, number);
        }

        String prevState = CallRecorderPrefs.getLastState(context);
        CallRecorderPrefs.setLastState(context, state);

        if (TelephonyManager.EXTRA_STATE_RINGING.equals(state)) {
            CallRecorderPrefs.setLastDirection(context, "incoming");
            Log.i(TAG, "Call ringing");
            return;
        }

        if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(state)) {
            String direction = TelephonyManager.EXTRA_STATE_RINGING.equals(prevState)
                    ? "incoming"
                    : CallRecorderPrefs.getLastDirection(context);
            if (!"incoming".equals(direction)) {
                direction = "outgoing";
            }
            String storedNumber = CallRecorderPrefs.getLastNumber(context);

            if (CallRecorderPrefs.isRecording(context)) {
                return;
            }

            if (!CallRecorderPrefs.shouldAutoRecord(context, direction, storedNumber)) {
                Log.i(TAG, "Auto-record skipped due to user settings.");
                return;
            }

            if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                Log.w(TAG, "Cannot auto-record: RECORD_AUDIO not granted.");
                return;
            }

            Intent serviceIntent = new Intent(context, CallRecordingService.class);
            serviceIntent.setAction(CallRecordingService.ACTION_START);
            serviceIntent.putExtra(CallRecordingService.EXTRA_DIRECTION, direction);
            serviceIntent.putExtra(CallRecordingService.EXTRA_NUMBER, storedNumber);

            boolean canOverlay = android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.M
                    || android.provider.Settings.canDrawOverlays(context);

            if (canOverlay) {
                Intent trampoline = new Intent(context, RecordTrampolineActivity.class);
                trampoline.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK
                                | Intent.FLAG_ACTIVITY_NO_ANIMATION
                                | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
                );
                trampoline.putExtra(CallRecordingService.EXTRA_DIRECTION, direction);
                trampoline.putExtra(CallRecordingService.EXTRA_NUMBER, storedNumber);
                try {
                    context.startActivity(trampoline);
                    return;
                } catch (Exception e) {
                    String detail = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
                    CallRecorderPrefs.setLastError(context, "Could not launch foreground trampoline (" + detail + ").");
                    Log.w(TAG, "Trampoline launch failed, falling back to direct service start", e);
                }
            }

            try {
                ContextCompat.startForegroundService(context, serviceIntent);
            } catch (Exception e) {
                String detail = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
                CallRecorderPrefs.setLastError(
                        context,
                        "Android blocked starting the call recorder (" + detail + ")."
                );
                Log.w(TAG, "Could not start CallRecordingService: " + e.getMessage());
            }
            return;
        }

        if (TelephonyManager.EXTRA_STATE_IDLE.equals(state)) {
            if (CallRecorderPrefs.isRecording(context)) {
                Intent stopIntent = new Intent(context, CallRecordingService.class);
                stopIntent.setAction(CallRecordingService.ACTION_STOP);
                try {
                    context.startService(stopIntent);
                } catch (Exception e) {
                    Log.w(TAG, "Could not stop CallRecordingService: " + e.getMessage());
                }
            }
            CallRecorderPrefs.setLastDirection(context, "outgoing");
            CallRecorderPrefs.clearLastNumber(context);
        }
    }
}
