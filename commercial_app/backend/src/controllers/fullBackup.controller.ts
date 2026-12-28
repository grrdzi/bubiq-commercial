import type { Request, Response } from 'express';
import { cleanupFullBackup, createFullBackupBundle } from '../services/fullBackup.service';

/** OWNER only; produces a whole-system read-only archive. No restore endpoint. */
export async function downloadFullBackup(_req: Request, res: Response) {
  try {
    const bundle = await createFullBackupBundle('manual');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    return res.download(bundle.file, bundle.filename, async (error) => {
      if (error) {
        if (!res.headersSent) res.status(500).json({ message: 'Gagal mengirim file backup lengkap.' });
        else if (!res.destroyed) res.destroy(error);
      }
      await cleanupFullBackup(bundle);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Backup lengkap gagal dibuat.';
    if (!res.headersSent) return res.status(message.includes('sedang berjalan') ? 429 : 500).json({ message });
  }
}
