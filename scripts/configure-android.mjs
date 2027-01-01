import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
const gradlePath = path.resolve('android/app/build.gradle');
const nativeSrcDir = path.resolve('native-android/java/com/linevault/app');
const androidJavaDir = path.resolve('android/app/src/main/java/com/linevault/app');
const mainActivityPath = path.join(androidJavaDir, 'MainActivity.java');

function ensureManifestPermissionsAndComponents() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.READ_MEDIA_AUDIO',
    'android.permission.READ_PHONE_STATE',
    'android.permission.READ_CALL_LOG',
    'android.permission.READ_CONTACTS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  ];

  const missingPerms = permissions.filter((perm) => !xml.includes(perm));
  if (missingPerms.length > 0) {
    const block = missingPerms
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    xml = xml.replace('<application', `${block}\n\n    <application`);
    console.log(`Added Android permissions: ${missingPerms.join(', ')}`);
  }

  const additions = [];
  if (!xml.includes('CallRecordingService')) {
    additions.push(`        <service
            android:name=".CallRecordingService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="microphone" />`);
  }

  if (!xml.includes('CallStateReceiver')) {
    additions.push(`        <receiver
            android:name=".CallStateReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.PHONE_STATE" />
            </intent-filter>
        </receiver>`);
  }

  if (!xml.includes('RecordTrampolineActivity')) {
    additions.push(`        <activity
            android:name=".RecordTrampolineActivity"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:excludeFromRecents="true"
            android:noHistory="true"
            android:taskAffinity=""
            android:launchMode="singleInstance"
            android:exported="false" />`);
  }

  if (additions.length > 0) {
    xml = xml.replace('</application>', `\n${additions.join('\n\n')}\n    </application>`);
    console.log('Registered native call recording components in AndroidManifest.xml');
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
}

function copyNativeJavaSourcesAndRegisterPlugin() {
  if (!fs.existsSync(nativeSrcDir)) {
    throw new Error(`Native Android source directory not found at ${nativeSrcDir}`);
  }
  fs.mkdirSync(androidJavaDir, { recursive: true });

  const files = fs.readdirSync(nativeSrcDir).filter((name) => name.endsWith('.java'));
  for (const file of files) {
    fs.copyFileSync(path.join(nativeSrcDir, file), path.join(androidJavaDir, file));
  }
  console.log(`Copied native Java sources: ${files.join(', ')}`);

  const mainActivityJava = `package com.linevault.app;

import android.content.Intent;
import android.os.Bundle;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CallRecorderPlugin.class);
        super.onCreate(savedInstanceState);
        handleStartRecordingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleStartRecordingIntent(intent);
    }

    private void handleStartRecordingIntent(Intent intent) {
        if (intent != null && intent.getBooleanExtra(CallRecordingService.EXTRA_START_FROM_TAP, false)) {
            intent.removeExtra(CallRecordingService.EXTRA_START_FROM_TAP);
            Intent serviceIntent = new Intent(this, CallRecordingService.class);
            serviceIntent.setAction(CallRecordingService.ACTION_START);
            serviceIntent.putExtra(
                    CallRecordingService.EXTRA_DIRECTION,
                    intent.getStringExtra(CallRecordingService.EXTRA_DIRECTION)
            );
            serviceIntent.putExtra(
                    CallRecordingService.EXTRA_NUMBER,
                    intent.getStringExtra(CallRecordingService.EXTRA_NUMBER)
            );
            ContextCompat.startForegroundService(this, serviceIntent);
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log('Registered CallRecorderPlugin in MainActivity.java');
}

function configureGradleVersionAndSigning() {
  if (!fs.existsSync(gradlePath)) {
    throw new Error(`build.gradle not found at ${gradlePath}`);
  }
  let gradle = fs.readFileSync(gradlePath, 'utf8');

  const rawVersion = (process.env.APP_VERSION || '').trim().replace(/^v/i, '');
  if (rawVersion) {
    gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${rawVersion}"`);
    console.log(`Set Android versionName to ${rawVersion}`);
  }

  const runNumber = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '', 10);
  if (Number.isInteger(runNumber) && runNumber > 0) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${runNumber}`);
    console.log(`Set Android versionCode to ${runNumber}`);
  }

  if (process.env.SIGNING_ENABLED === 'true' && !gradle.includes('signingConfigs {')) {
    const signingBlock = `
    signingConfigs {
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keystorePath) {
                storeFile file(keystorePath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
`;
    // Inject signingConfig inside buildTypes.release BEFORE inserting signingConfigs block
    gradle = gradle.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
      `$1\n            signingConfig signingConfigs.release`
    );
    gradle = gradle.replace(/buildTypes\s*\{/, `${signingBlock}\n    buildTypes {`);
    console.log('Configured Android release signing from environment variables.');
  }

  fs.writeFileSync(gradlePath, gradle, 'utf8');
}

ensureManifestPermissionsAndComponents();
copyNativeJavaSourcesAndRegisterPlugin();
configureGradleVersionAndSigning();
