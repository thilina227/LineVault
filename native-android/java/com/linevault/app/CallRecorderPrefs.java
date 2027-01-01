package com.linevault.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;

final class CallRecorderPrefs {
    private static final String PREFS_NAME = "linevault_call_recorder";

    private static final String KEY_AUTO_ENABLED = "auto_record_enabled";
    private static final String KEY_AUTO_SCOPE = "auto_record_scope";
    private static final String KEY_SELECTED_CONTACTS = "selected_contacts";
    private static final String KEY_AUDIO_QUALITY = "audio_quality";

    private static final String KEY_IS_RECORDING = "is_recording";
    private static final String KEY_LAST_DIRECTION = "last_direction";
    private static final String KEY_LAST_NUMBER = "last_number";
    private static final String KEY_PREV_STATE = "prev_state";
    private static final String KEY_ACTIVE_ID = "active_id";
    private static final String KEY_ACTIVE_START = "active_start";
    private static final String KEY_ACTIVE_DIRECTION = "active_direction";
    private static final String KEY_ACTIVE_NUMBER = "active_number";
    private static final String KEY_LAST_ERROR = "last_error";

    private CallRecorderPrefs() {}

    static SharedPreferences get(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static File getPendingDir(Context context) {
        File dir = new File(context.getFilesDir(), "pending_recordings");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    static boolean isAutoRecordEnabled(Context context) {
        return get(context).getBoolean(KEY_AUTO_ENABLED, true);
    }

    static String getAutoRecordScope(Context context) {
        return get(context).getString(KEY_AUTO_SCOPE, "all");
    }

    static String getSelectedContactsRaw(Context context) {
        return get(context).getString(KEY_SELECTED_CONTACTS, "");
    }

    static String getAudioQuality(Context context) {
        return get(context).getString(KEY_AUDIO_QUALITY, "high");
    }

    static void saveSettings(
            Context context,
            boolean enabled,
            String scope,
            String selectedContactsRaw,
            String quality
    ) {
        get(context).edit()
                .putBoolean(KEY_AUTO_ENABLED, enabled)
                .putString(KEY_AUTO_SCOPE, scope != null ? scope : "all")
                .putString(KEY_SELECTED_CONTACTS, selectedContactsRaw != null ? selectedContactsRaw : "")
                .putString(KEY_AUDIO_QUALITY, quality != null ? quality : "high")
                .apply();
    }

    static boolean isRecording(Context context) {
        return get(context).getBoolean(KEY_IS_RECORDING, false);
    }

    static void setActiveRecording(Context context, String id, long startedAt, String direction, String number) {
        get(context).edit()
                .putBoolean(KEY_IS_RECORDING, true)
                .putString(KEY_ACTIVE_ID, id)
                .putLong(KEY_ACTIVE_START, startedAt)
                .putString(KEY_ACTIVE_DIRECTION, direction != null ? direction : "incoming")
                .putString(KEY_ACTIVE_NUMBER, number != null ? number : "")
                .apply();
    }

    static void clearActiveRecording(Context context) {
        get(context).edit()
                .putBoolean(KEY_IS_RECORDING, false)
                .remove(KEY_ACTIVE_ID)
                .remove(KEY_ACTIVE_START)
                .remove(KEY_ACTIVE_DIRECTION)
                .remove(KEY_ACTIVE_NUMBER)
                .apply();
    }

    static String getActiveId(Context context) {
        return get(context).getString(KEY_ACTIVE_ID, "");
    }

    static long getActiveStart(Context context) {
        return get(context).getLong(KEY_ACTIVE_START, System.currentTimeMillis());
    }

    static String getActiveDirection(Context context) {
        return get(context).getString(KEY_ACTIVE_DIRECTION, "incoming");
    }

    static String getActiveNumber(Context context) {
        return get(context).getString(KEY_ACTIVE_NUMBER, "");
    }

    static void setLastState(Context context, String state) {
        get(context).edit().putString(KEY_PREV_STATE, state).apply();
    }

    static String getLastState(Context context) {
        return get(context).getString(KEY_PREV_STATE, "IDLE");
    }

    static void setLastDirection(Context context, String direction) {
        get(context).edit().putString(KEY_LAST_DIRECTION, direction).apply();
    }

    static String getLastDirection(Context context) {
        return get(context).getString(KEY_LAST_DIRECTION, "outgoing");
    }

    static void setLastNumber(Context context, String number) {
        if (number != null && !number.trim().isEmpty()) {
            get(context).edit().putString(KEY_LAST_NUMBER, number.trim()).apply();
        }
    }

    static String getLastNumber(Context context) {
        return get(context).getString(KEY_LAST_NUMBER, "");
    }

    static void clearLastNumber(Context context) {
        get(context).edit().remove(KEY_LAST_NUMBER).apply();
    }

    static int getBitrate(Context context) {
        String quality = getAudioQuality(context);
        if ("standard".equals(quality)) return 64000;
        if ("studio".equals(quality)) return 192000;
        return 128000;
    }

    static void setLastError(Context context, String error) {
        get(context).edit().putString(KEY_LAST_ERROR, error != null ? error : "").apply();
    }

    static String getLastError(Context context) {
        return get(context).getString(KEY_LAST_ERROR, "");
    }

    static void clearLastError(Context context) {
        get(context).edit().remove(KEY_LAST_ERROR).apply();
    }

    static boolean shouldAutoRecord(Context context, String direction, String number) {
        if (!isAutoRecordEnabled(context)) return false;
        String scope = getAutoRecordScope(context);
        if ("all".equals(scope)) return true;
        if ("incoming".equals(scope)) return "incoming".equals(direction);
        if ("outgoing".equals(scope)) return "outgoing".equals(direction);
        if ("unknown".equals(scope)) return number == null || number.trim().isEmpty();
        if ("selected".equals(scope)) {
            if (number == null || number.trim().isEmpty()) return false;
            String normalizedNum = number.replaceAll("[^0-9a-zA-Z]", "").toLowerCase();
            String raw = getSelectedContactsRaw(context);
            if (raw.trim().isEmpty()) return false;
            String[] entries = raw.split("\\n");
            for (String entry : entries) {
                String clean = entry.replaceAll("[^0-9a-zA-Z]", "").toLowerCase();
                if (!clean.isEmpty() && (normalizedNum.contains(clean) || clean.contains(normalizedNum))) {
                    return true;
                }
            }
            return false;
        }
        return true;
    }
}
