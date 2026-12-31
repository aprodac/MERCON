import { api, ApiResponse } from '@/lib/api';

export type BackupKind = 'auto' | 'manual' | 'safety' | 'release' | 'nightly';
export type BackupPhase = 'starting' | 'saving' | 'loading' | 'migrating' | 'switching' | 'restarting' | 'done' | 'failed';

export interface Backup {
  file: string;
  kind: BackupKind;
  created_at: string;
  bytes: number;
  /** Read back in full after it was written. */
  checked: boolean;
  by: string | null;
  note: string | null;
}

export interface BackupJob {
  id: string;
  type: 'auto' | 'backup' | 'restore' | 'undo';
  phase: BackupPhase;
  active: boolean;
  error: string | null;
  by: string | null;
  started_at: string;
  finished_at: string | null;
  /** The time a restore goes back to. */
  backup_at: string | null;
}

export type BackupStatus =
  | { configured: false }
  | {
      configured: true;
      online: boolean;
      late: boolean;
      every_hours: number;
      undo_days: number;
      free_mb: number;
      queued: boolean;
      backups: Backup[];
      undo: { switched_at: string; until: string } | null;
      job: BackupJob | null;
    };

export interface BackupImpact {
  since: string;
  added: Record<'trips' | 'invoices' | 'payments' | 'expenses' | 'customers' | 'drivers' | 'quotations' | 'documents', number>;
  zatca_sent: number;
}

/** Superadmin: database backups and going back to one. */
export const backupService = {
  async get(): Promise<BackupStatus> {
    return (await api.get<ApiResponse<BackupStatus>>('/settings/backups')).data.data;
  },
  async create(note: string): Promise<void> {
    await api.post('/settings/backups', { note });
  },
  /** What was added since a backup (or, for 'undo', since the last restore) and would go. */
  async impact(file: string): Promise<BackupImpact> {
    return (await api.get<ApiResponse<BackupImpact>>('/settings/backups/impact', { params: { file } })).data.data;
  },
  async goBack(file: string, confirm: string): Promise<void> {
    await api.post(file === 'undo' ? '/settings/backups/undo' : `/settings/backups/${encodeURIComponent(file)}/restore`, { confirm });
  },
};
