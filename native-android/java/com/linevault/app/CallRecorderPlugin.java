package com.linevault.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

@CapacitorPlugin(name = "CallRecorder")
public class CallRecorderPlugin extends Plugin {
    private static final int PERMISSION_REQUEST_CODE = 8821;

    private boolean isGranted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission)
                == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject perms = new JSObject();
        perms.put("recordAudio", isGranted(Manifest.permission.RECORD_AUDIO));
        perms.put("readPhoneState", isGranted(Manifest.permission.READ_PHONE_STATE));
        perms.put("readCallLog", isGranted(Manifest.permission.READ_CALL_LOG));
        perms.put("readContacts", isGranted(Manifest.permission.READ_CONTACTS));
        boolean notifications = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || isGranted(Manifest.permission.POST_NOTIFICATIONS);
        perms.put("notifications", notifications);

        boolean overlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || Settings.canDrawOverlays(ctx);
        perms.put("overlay", overlay);

        boolean batteryUnrestricted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            batteryUnrestricted = pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }
        perms.put("batteryUnrestricted", batteryUnrestricted);

        File[] metas = CallRecorderPrefs.getPendingDir(ctx)
                .listFiles((dir, name) -> name.endsWith(".json"));
        int pendingCount = metas != null ? metas.length : 0;

        JSObject shizuku = new JSObject();
        ShizukuHelper.Status sz = ShizukuHelper.getStatus(ctx);
        shizuku.put("installed", sz.installed);
        shizuku.put("running", sz.running);
        shizuku.put("granted", sz.granted);

        JSObject ret = new JSObject();
        ret.put("permissions", perms);
        ret.put("shizuku", shizuku);
        ret.put("isRecording", CallRecorderPrefs.isRecording(ctx));
        ret.put("pendingCount", pendingCount);
        ret.put("autoRecordEnabled", CallRecorderPrefs.isAutoRecordEnabled(ctx));
        ret.put("lastError", CallRecorderPrefs.getLastError(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void requestShizukuPermission(PluginCall call) {
        ShizukuHelper.requestPermission();
        getStatus(call);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && getActivity() != null) {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())
            );
            getActivity().startActivity(intent);
        }
        getStatus(call);
    }

    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && getActivity() != null) {
            try {
                Intent intent = new Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getContext().getPackageName())
                );
                getActivity().startActivity(intent);
            } catch (Exception e) {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                getActivity().startActivity(fallback);
            }
        }
        getStatus(call);
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        List<String> needed = new ArrayList<>();
        String[] base = new String[]{
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.READ_PHONE_STATE,
                Manifest.permission.READ_CALL_LOG,
                Manifest.permission.READ_CONTACTS
        };
        for (String p : base) {
            if (!isGranted(p)) needed.add(p);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && !isGranted(Manifest.permission.POST_NOTIFICATIONS)) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }

        if (!needed.isEmpty() && getActivity() != null) {
            ActivityCompat.requestPermissions(
                    getActivity(),
                    needed.toArray(new String[0]),
                    PERMISSION_REQUEST_CODE
            );
        }

        getStatus(call);
    }

    @PluginMethod
    public void syncSettings(PluginCall call) {
        boolean enabled = call.getBoolean("autoRecordEnabled", true);
        String scope = call.getString("autoRecordScope", "all");
        String quality = call.getString("audioQuality", "high");
        JSArray contactsArr = call.getArray("selectedContacts", new JSArray());
        StringBuilder sb = new StringBuilder();
        if (contactsArr != null) {
            for (int i = 0; i < contactsArr.length(); i++) {
                String item = contactsArr.optString(i, "").trim();
                if (!item.isEmpty()) {
                    if (sb.length() > 0) sb.append('\n');
                    sb.append(item);
                }
            }
        }
        CallRecorderPrefs.saveSettings(getContext(), enabled, scope, sb.toString(), quality);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getPendingRecordings(PluginCall call) {
        JSArray list = new JSArray();
        File pendingDir = CallRecorderPrefs.getPendingDir(getContext());
        File[] metas = pendingDir.listFiles((dir, name) -> name.endsWith(".json"));
        if (metas != null) {
            Arrays.sort(metas, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (File metaFile : metas) {
                try {
                    String jsonStr = new String(readAllBytes(metaFile), StandardCharsets.UTF_8);
                    JSONObject obj = new JSONObject(jsonStr);
                    String id = obj.optString("id", "");
                    String fileName = obj.optString("fileName", "");
                    File audioFile = !fileName.isEmpty()
                            ? new File(pendingDir, fileName)
                            : findAudioFileForId(pendingDir, id);
                    if (!id.isEmpty() && audioFile != null && audioFile.exists() && audioFile.length() > 512) {
                        String rawNumber = obj.optString("phoneNumber", "");
                        String rawName = obj.optString("contactName", "");
                        String rawDirection = obj.optString("direction", "incoming");
                        long createdAt = obj.optLong("createdAt", metaFile.lastModified());

                        // Re-resolve from CallLog + Google Contacts at import time in case Pixel
                        // finished writing the CallLog row or Caller ID name after hangup.
                        if (rawNumber.isEmpty() || rawName.isEmpty() || rawName.equals(rawNumber)) {
                            CallerLookup.CallerInfo resolved = CallerLookup.resolveForCall(
                                    getContext(),
                                    createdAt,
                                    rawNumber,
                                    rawDirection
                            );
                            if (!resolved.phoneNumber.isEmpty()) {
                                rawNumber = resolved.phoneNumber;
                            }
                            if (!resolved.contactName.isEmpty()) {
                                rawName = resolved.contactName;
                            }
                            if (!resolved.direction.isEmpty()) {
                                rawDirection = resolved.direction;
                            }
                        }

                        String fallbackMime = audioFile.getName().endsWith(".wav") ? "audio/wav" : "audio/mp4";

                        JSObject item = new JSObject();
                        item.put("id", id);
                        item.put("phoneNumber", rawNumber);
                        item.put("contactName", rawName);
                        item.put("direction", rawDirection);
                        item.put("createdAt", createdAt);
                        item.put("durationSeconds", obj.optDouble("durationSeconds", 0));
                        item.put("sizeBytes", audioFile.length());
                        item.put("mimeType", obj.optString("mimeType", fallbackMime));
                        item.put("peakAmplitude", obj.optInt("peakAmplitude", -1));
                        item.put("audioSource", obj.optString("audioSource", ""));
                        list.put(item);
                    }
                } catch (Exception ignored) {
                    // Skip malformed entries
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("recordings", list);
        call.resolve(ret);
    }

    private File findAudioFileForId(File pendingDir, String id) {
        if (id == null || id.isEmpty()) return null;
        File wav = new File(pendingDir, id + ".wav");
        if (wav.exists()) return wav;
        File m4a = new File(pendingDir, id + ".m4a");
        if (m4a.exists()) return m4a;
        return null;
    }

    @PluginMethod
    public void readPendingAudio(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty() || id.contains("/") || id.contains("..")) {
            call.reject("Invalid recording id");
            return;
        }
        File audioFile = findAudioFileForId(CallRecorderPrefs.getPendingDir(getContext()), id);
        if (audioFile == null || !audioFile.exists()) {
            call.reject("Recording file not found");
            return;
        }
        try {
            byte[] bytes = readAllBytes(audioFile);
            String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
            String mimeType = audioFile.getName().endsWith(".wav") ? "audio/wav" : "audio/mp4";
            JSObject ret = new JSObject();
            ret.put("base64", base64);
            ret.put("mimeType", mimeType);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read audio file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void deletePendingRecording(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || id.isEmpty() || id.contains("/") || id.contains("..")) {
            call.reject("Invalid recording id");
            return;
        }
        File pendingDir = CallRecorderPrefs.getPendingDir(getContext());
        File wavFile = new File(pendingDir, id + ".wav");
        File m4aFile = new File(pendingDir, id + ".m4a");
        File metaFile = new File(pendingDir, id + ".json");
        if (wavFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            wavFile.delete();
        }
        if (m4aFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            m4aFile.delete();
        }
        if (metaFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            metaFile.delete();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopActiveRecording(PluginCall call) {
        Intent stopIntent = new Intent(getContext(), CallRecordingService.class);
        stopIntent.setAction(CallRecordingService.ACTION_STOP);
        getContext().startService(stopIntent);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private byte[] readAllBytes(File file) throws Exception {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }
}
