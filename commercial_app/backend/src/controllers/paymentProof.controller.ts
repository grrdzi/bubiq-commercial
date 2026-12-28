import fs from 'fs/promises';
import path from 'path';
import type { Request, Response } from 'express';
import { getLegacyUploadRoots } from '../services/uploadRoots.service';
import { assertCommercialDirectory } from '../config/commercialIsolation';

const PROOF_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// No slashes, traversal, URLs, whitespace or arbitrary extensions.
const SAFE_NAME = /^(?!\.)(?!.*\.\.)[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,180}\.(?:jpe?g|jfif|png|webp)$/i;

async function findProof(filename: string): Promise<string | null> {
  for (const root of getLegacyUploadRoots()) {
    const folder = path.join(root, 'payment-proofs');
    try {
      const realFolder = assertCommercialDirectory(folder);
      const entry = await fs.lstat(path.join(realFolder, filename));
      if (!entry.isFile() || entry.isSymbolicLink() || entry.nlink !== 1) continue;
      const realFile = await fs.realpath(path.join(folder, filename));
      const relative = path.relative(realFolder, realFile);
      if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        continue; // Symlink escape or invalid path.
      }
      const stat = await fs.stat(realFile);
      if (stat.isFile()) return realFile;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
  }
  return null;
}

export async function getProtectedPaymentProof(req: Request, res: Response) {
  const filename = String(req.params.filename || '');
  if (!SAFE_NAME.test(filename) || filename.length > 200) {
    return res.status(400).json({ message: 'Nama file bukti tidak valid' });
  }

  try {
    const file = await findProof(filename);
    if (!file) return res.status(404).json({ message: 'Bukti pembayaran tidak ditemukan' });

    const mime = PROOF_TYPES[path.extname(filename).toLowerCase()];
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    return res.sendFile(file, (err) => {
      if (err && !res.headersSent) res.status(500).json({ message: 'Gagal membaca bukti pembayaran' });
    });
  } catch (error) {
    console.error('[Private proof] Unable to serve proof:', error);
    return res.status(500).json({ message: 'Gagal mengakses bukti pembayaran' });
  }
}
