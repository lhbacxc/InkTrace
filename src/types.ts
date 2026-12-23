import type { CachedMetadata, MetadataCache } from 'obsidian';

export type Frontmatter = Record<string, unknown>;

export interface ExtraProperty {
  name: string;
  value: unknown;
}

export interface WritingSession {
  id: string;
  filePath: string;
  start: string;
  end: string | null;
  lastActivityAt: string;
  activeSeconds: number;
  editCount: number;
  idleTimeoutMinutes?: number;
}

export interface HeatmapDay {
  created: Set<string>;
  edited: Set<string>;
  seconds: number;
  sessions: number;
}

export type HeatmapActivity = Map<string, HeatmapDay>;

export interface NoteDates {
  created: string | null;
  modified: string | null;
}

export interface SnapshotTime {
  ts: number;
}

export interface Snapshot extends SnapshotTime {
  data: string;
}

export interface FileRecovery {
  options?: { intervalMinutes?: number };
  db?: {
    transaction(store: 'backups', mode: 'readonly'): {
      store: { index(name: 'path'): { getAll(path: string): Promise<Snapshot[]> } };
    };
  };
}

// Optional Obsidian extensions used for File Recovery and exact tag parsing.
export interface InternalMetadataCache extends MetadataCache {
  computeMetadataAsync?(bytes: ArrayBuffer): Promise<CachedMetadata | undefined>;
  fileCache?: Record<string, { hash?: string }>;
}

export interface InternalPluginRegistry {
  getPluginById?(id: 'file-recovery'): { enabled?: boolean; instance?: FileRecovery } | undefined;
}
