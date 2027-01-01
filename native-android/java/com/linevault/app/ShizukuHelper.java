package com.linevault.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.os.IBinder;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import java.io.File;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import rikka.shizuku.Shizuku;

/**
 * Safe helper around rikka.shizuku.Shizuku so all calls degrade cleanly if Shizuku
 * is not installed, not started, or permission has not been granted yet.
 */
final class ShizukuHelper {
    private static final String TAG = "LineVaultShizuku";
    private static final String SHIZUKU_PACKAGE = "moe.shizuku.privileged.api";
    static final int REQUEST_CODE = 8832;

    static final class Status {
        final boolean installed;
        final boolean running;
        final boolean granted;

        Status(boolean installed, boolean running, boolean granted) {
            this.installed = installed;
            this.running = running;
            this.granted = granted;
        }
    }

    static final class Session {
        private final IShizukuAudioService service;
        private final ServiceConnection connection;
        private final Shizuku.UserServiceArgs args;
        final String sourceUsed;

        Session(
                IShizukuAudioService service,
                ServiceConnection connection,
                Shizuku.UserServiceArgs args,
                String sourceUsed
        ) {
            this.service = service;
            this.connection = connection;
            this.args = args;
            this.sourceUsed = sourceUsed;
        }

        int stop() {
            int peak = 0;
            try {
                peak = service.stopRecording();
            } catch (Throwable t) {
                Log.w(TAG, "Error stopping Shizuku capture: " + t.getMessage());
            }
            try {
                Shizuku.unbindUserService(args, connection, true);
            } catch (Throwable ignored) {
            }
            return peak;
        }
    }

    private ShizukuHelper() {}

    static boolean isInstalled(Context context) {
        try {
            context.getPackageManager().getPackageInfo(SHIZUKU_PACKAGE, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    static boolean isRunning() {
        try {
            return Shizuku.pingBinder();
        } catch (Throwable t) {
            return false;
        }
    }

    static boolean isGranted() {
        try {
            if (!Shizuku.pingBinder()) return false;
            if (Shizuku.isPreV11()) return false;
            return Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            return false;
        }
    }

    static Status getStatus(Context context) {
        boolean installed = isInstalled(context);
        boolean running = isRunning();
        boolean granted = running && isGranted();
        return new Status(installed, running, granted);
    }

    static boolean requestPermission() {
        try {
            if (!Shizuku.pingBinder() || Shizuku.isPreV11()) return false;
            if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) return true;
            Shizuku.requestPermission(REQUEST_CODE);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "requestPermission failed: " + t.getMessage());
            return false;
        }
    }

    /**
     * Waits briefly for Shizuku binder (handles cold app launch from BroadcastReceiver).
     */
    static boolean waitForReady(long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (isGranted()) return true;
            try {
                Thread.sleep(100L);
            } catch (InterruptedException e) {
                return false;
            }
        }
        return isGranted();
    }

    /**
     * Binds ShizukuCaptureService and starts recording WAV audio to outputFile.
     * Call from a background thread (never main thread).
     */
    static Session startCaptureSession(Context context, File outputFile, int sampleRate, StringBuilder errorOut) {
        if (!waitForReady(1200L)) {
            if (errorOut != null) errorOut.append("Shizuku is not running or permission not granted.");
            return null;
        }

        Shizuku.UserServiceArgs args = new Shizuku.UserServiceArgs(
                new ComponentName(context.getPackageName(), ShizukuCaptureService.class.getName()))
                .daemon(false)
                .processNameSuffix("audio_cap")
                .debuggable(false)
                .version(1);

        CountDownLatch latch = new CountDownLatch(1);
        AtomicReference<IShizukuAudioService> serviceRef = new AtomicReference<>(null);
        ServiceConnection connection = new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName name, IBinder binder) {
                if (binder != null && binder.pingBinder()) {
                    serviceRef.set(IShizukuAudioService.Stub.asInterface(binder));
                }
                latch.countDown();
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {
                serviceRef.set(null);
            }
        };

        try {
            Shizuku.bindUserService(args, connection);
        } catch (Throwable t) {
            if (errorOut != null) {
                errorOut.append("Shizuku bind failed: ").append(t.getMessage());
            }
            return null;
        }

        try {
            if (!latch.await(4000L, TimeUnit.MILLISECONDS)) {
                if (errorOut != null) errorOut.append("Shizuku service timed out.");
                try {
                    Shizuku.unbindUserService(args, connection, true);
                } catch (Throwable ignored) {
                }
                return null;
            }
        } catch (InterruptedException e) {
            try {
                Shizuku.unbindUserService(args, connection, true);
            } catch (Throwable ignored) {
            }
            return null;
        }

        IShizukuAudioService svc = serviceRef.get();
        if (svc == null) {
            if (errorOut != null) errorOut.append("Shizuku binder returned null.");
            return null;
        }

        ParcelFileDescriptor pfd = null;
        try {
            pfd = ParcelFileDescriptor.open(
                    outputFile,
                    ParcelFileDescriptor.MODE_CREATE
                            | ParcelFileDescriptor.MODE_TRUNCATE
                            | ParcelFileDescriptor.MODE_READ_WRITE
            );
            String err = svc.startRecording(pfd, sampleRate);
            if (err != null && !err.isEmpty()) {
                if (errorOut != null) errorOut.append(err);
                try {
                    Shizuku.unbindUserService(args, connection, true);
                } catch (Throwable ignored) {
                }
                return null;
            }
            String src = "";
            try {
                src = svc.getAudioSourceUsed();
            } catch (Throwable ignored) {
            }
            return new Session(svc, connection, args, src);
        } catch (Throwable t) {
            if (errorOut != null) {
                errorOut.append("Shizuku start failed: ").append(t.getMessage());
            }
            try {
                Shizuku.unbindUserService(args, connection, true);
            } catch (Throwable ignored) {
            }
            return null;
        } finally {
            // Remote side receives a duplicated FD over Binder; close our local copy safely
            if (pfd != null) {
                try {
                    pfd.close();
                } catch (Throwable ignored) {
                }
            }
        }
    }
}
