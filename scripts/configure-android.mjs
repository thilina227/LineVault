import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
const gradlePath = path.resolve('android/app/build.gradle');

function ensureManifestPermissions() {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`AndroidManifest.xml not found at ${manifestPath}`);
  }
  let xml = fs.readFileSync(manifestPath, 'utf8');
  const permissions = [
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.READ_MEDIA_AUDIO',
  ];

  const missing = permissions.filter((perm) => !xml.includes(perm));
  if (missing.length > 0) {
    const block = missing
      .map((perm) => `    <uses-permission android:name="${perm}" />`)
      .join('\n');
    xml = xml.replace('<application', `${block}\n\n    <application`);
    fs.writeFileSync(manifestPath, xml, 'utf8');
    console.log(`Added Android permissions: ${missing.join(', ')}`);
  } else {
    console.log('Android audio permissions already present.');
  }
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

ensureManifestPermissions();
configureGradleVersionAndSigning();
