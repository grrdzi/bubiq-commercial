import type { Request, Response } from 'express';
import fs from 'fs';
import { getCommercialStorage, assertCommercialDirectory } from '../config/commercialIsolation';
import path from 'path';
import { createPostgresArchive, getSafeFileName } from '../services/postgresArchive.service';

/** Legacy Tahap 0A endpoint: download only the whole PostgreSQL database. */
let backupInProgress = false;

export const downloadDatabaseBackup = async (_req: Request, res: Response) => {
  if (backupInProgress) {
    return res.status(429).json({ message: 'Backup lain sedang berjalan.' });
  }
  backupInProgress = true;
  let tempFolder: string | undefined;
  const cleanup = async () => {
    try {
      if (tempFolder) await fs.promises.rm(tempFolder, { recursive: true, force: true });
    } finally {
      backupInProgress = false;
    }
  };
  try {
    tempFolder = await fs.promises.mkdtemp(path.join(getCommercialStorage('backups'), '.bubiq-db-backup-'));
    assertCommercialDirectory(tempFolder);
    if (process.platform !== 'win32') await fs.promises.chmod(tempFolder, 0o700);
    const tempName = 'database.backup';
    const tempPath = path.join(tempFolder, tempName);
    const databaseName = await createPostgresArchive(tempPath);
    const downloadName = getSafeFileName(databaseName);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    return res.download(tempPath, downloadName, async (error) => {
      if (error) {
        if (!res.headersSent) res.status(500).json({ message: 'Gagal mengirim file backup.' });
        else if (!res.destroyed) res.destroy(error);
      }
      await cleanup();
    });
  } catch (error) {
    await cleanup();
    const message = error instanceof Error ? error.message : 'Backup PostgreSQL gagal.';
    if (!res.headersSent) return res.status(500).json({ message });
  }
};
