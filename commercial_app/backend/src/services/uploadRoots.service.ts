import fs from 'fs';
import path from 'path';
import type { Express } from 'express';
import { assertCommercialDirectory, getCommercialStorage } from '../config/commercialIsolation';

export function getUploadsRoot(): string {
  return getCommercialStorage('uploads');
}

/** Compatibility name only: no discovery of cwd/dist or BTP upload locations. */
export function getLegacyUploadRoots(): string[] {
  return [getUploadsRoot()];
}

export function mountPublicUploadRoutes(app: Express): void {
  for (const type of ['store-logos', 'user-avatars']) {
    app.get('/uploads/' + type + '/:filename', (req, res, next) => {
      try {
        const name = String(req.params.filename || '');
        if (!/^(?!.*\.\.)[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,180}\.(?:jpe?g|jfif|png|webp)$/i.test(name)) {
          return res.status(404).json({ message: 'File tidak tersedia secara publik' });
        }
        const folder = assertCommercialDirectory(path.join(getUploadsRoot(), type));
        const file = path.join(folder, name);
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
          return res.status(404).json({ message: 'File tidak tersedia secara publik' });
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
        res.setHeader('Referrer-Policy', 'no-referrer');
        return res.sendFile(file, err => { if (err) next(err); });
      } catch (err) {
        if (res.headersSent) return next(err);
        return res.status(404).json({ message: 'File tidak tersedia secara publik' });
      }
    });
  }
  app.use('/uploads', (_req, res) => res.status(404).json({ message: 'File tidak tersedia secara publik' }));
}
