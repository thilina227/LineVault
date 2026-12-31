export type CallDirection = 'incoming' | 'outgoing' | 'memo';

export type AutoRecordScope = 'all' | 'unknown' | 'selected' | 'incoming' | 'outgoing';

export type AudioQuality = 'standard' | 'high' | 'studio';

export type RetentionDays = 7 | 14 | 30 | 60 | 90 | 180 | 365 | 0; // 0 = never auto-delete

export type NavTab = 'calls' | 'record' | 'tags' | 'settings';

export type CallFilter = 'all' | 'kept' | 'expiring' | 'incoming' | 'outgoing';

export interface TagDefinition {
  id: string;
  name: string;
  color: string; // Hex color
}

export interface TimestampNote {
  id: string;
  timeSeconds: number;
  text: string;
  createdAt: number;
}

export interface DriveFileRef {
  fileId: string;
  fileName: string;
  webViewLink: string;
  uploadedAt: number;
  sizeBytes?: number;
}

export interface CallRecording {
  id: string;
  contactName: string;
  phoneNumber: string;
  direction: CallDirection;
  createdAt: number;
  durationSeconds: number;
  mimeType: string;
  sizeBytes: number;
  channels: 1 | 2;
  waveformYou: number[]; // Normalized 0..1 peaks
  waveformCaller: number[]; // Normalized 0..1 peaks
  tagIds: string[];
  notes: string;
  bookmarks: TimestampNote[];
  keepForever: boolean;
  autoRecorded: boolean;
  captureSource: 'mic' | 'dual' | 'import';
  driveFile?: DriveFileRef;
}

export interface AppSettings {
  autoRecordEnabled: boolean;
  autoRecordScope: AutoRecordScope;
  selectedContacts: string[];
  retentionDays: RetentionDays;
  dualChannelEnabled: boolean;
  audioQuality: AudioQuality;
  autoUploadDrive: boolean;
  darkMode: boolean;
  confirmBeforeDelete: boolean;
}

export interface DriveBackupItem {
  id: string;
  name: string;
  size?: string;
  createdTime?: string;
  webViewLink?: string;
  mimeType?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoRecordEnabled: true,
  autoRecordScope: 'all',
  selectedContacts: [],
  retentionDays: 30,
  dualChannelEnabled: true,
  audioQuality: 'high',
  autoUploadDrive: false,
  darkMode: false,
  confirmBeforeDelete: true,
};

export const DEFAULT_TAGS: TagDefinition[] = [
  { id: 'tag-work', name: 'Work', color: '#0F766E' },
  { id: 'tag-client', name: 'Client', color: '#1D4ED8' },
  { id: 'tag-personal', name: 'Personal', color: '#6D28D9' },
  { id: 'tag-legal', name: 'Legal', color: '#B45309' },
  { id: 'tag-followup', name: 'Follow-up', color: '#BE123C' },
];

export const RETENTION_OPTIONS: { value: RetentionDays; label: string; description: string }[] = [
  { value: 7, label: '7 days', description: 'Short-term memory' },
  { value: 14, label: '14 days', description: 'Two weeks' },
  { value: 30, label: '30 days', description: 'Default retention' },
  { value: 60, label: '60 days', description: 'Two months' },
  { value: 90, label: '90 days', description: 'Quarterly archive' },
  { value: 180, label: '180 days', description: 'Half-year archive' },
  { value: 365, label: '1 year', description: 'Annual archive' },
  { value: 0, label: 'Never delete', description: 'Keep everything indefinitely' },
];
