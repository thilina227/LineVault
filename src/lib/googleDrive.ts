import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { CallRecording, DriveBackupItem, DriveFileRef } from '../types';
import { buildRecordingFilename } from './audioUtils';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'LineVault Recordings';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope(DRIVE_SCOPE);

// Strictly in-memory token caching (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedFolderId: string | null = null;

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthCleared?: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      cachedFolderId = null;
      onAuthCleared?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive access permission. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedDriveToken(): void {
  cachedAccessToken = null;
  cachedFolderId = null;
}

export async function signOutGoogleDrive(): Promise<void> {
  await auth.signOut();
  clearCachedDriveToken();
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    clearCachedDriveToken();
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  return res;
}

async function ensureLineVaultFolder(accessToken: string): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const query = encodeURIComponent(
    `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
    accessToken
  );

  if (!searchRes.ok) {
    throw new Error('Could not access Google Drive folders.');
  }

  const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (searchData.files && searchData.files.length > 0) {
    cachedFolderId = searchData.files[0].id;
    return cachedFolderId;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: { app: 'linevault' },
    }),
  });

  if (!createRes.ok) {
    throw new Error('Failed to create the LineVault Recordings folder in Google Drive.');
  }

  const created = (await createRes.json()) as { id: string };
  cachedFolderId = created.id;
  return cachedFolderId;
}

export async function uploadRecordingToDrive(
  accessToken: string,
  recording: CallRecording,
  audioBlob: Blob
): Promise<DriveFileRef> {
  const folderId = await ensureLineVaultFolder(accessToken);
  const fileName = buildRecordingFilename(recording);

  const descriptionLines = [
    `Contact: ${recording.contactName || 'Unknown'}`,
    recording.phoneNumber ? `Phone: ${recording.phoneNumber}` : null,
    `Direction: ${recording.direction}`,
    `Kept forever: ${recording.keepForever ? 'Yes' : 'No'}`,
    recording.notes ? `Notes:\n${recording.notes}` : null,
  ].filter(Boolean);

  const metadata = {
    name: fileName,
    mimeType: audioBlob.type || recording.mimeType || 'audio/webm',
    parents: [folderId],
    description: descriptionLines.join('\n'),
    appProperties: {
      app: 'linevault',
      recordingId: recording.id,
    },
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', audioBlob, fileName);

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,size',
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${res.status}). ${errText.slice(0, 120)}`);
  }

  const data = (await res.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
    size?: string;
  };

  return {
    fileId: data.id,
    fileName: data.name,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
    uploadedAt: Date.now(),
    sizeBytes: data.size ? Number(data.size) : audioBlob.size,
  };
}

export async function listLineVaultDriveFiles(accessToken: string): Promise<DriveBackupItem[]> {
  const folderId = await ensureLineVaultFolder(accessToken);
  const query = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=createdTime desc&pageSize=30&fields=files(id,name,size,createdTime,webViewLink,mimeType)`,
    accessToken
  );

  if (!res.ok) {
    throw new Error('Could not load uploaded recordings from Google Drive.');
  }

  const data = (await res.json()) as { files?: DriveBackupItem[] };
  return data.files ?? [];
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, accessToken, {
    method: 'DELETE',
  });
  if (!res.ok && res.status !== 204 && res.status !== 404) {
    throw new Error('Failed to delete file from Google Drive.');
  }
}
