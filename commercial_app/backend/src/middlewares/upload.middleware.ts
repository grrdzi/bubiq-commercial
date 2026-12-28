import multer from 'multer';
import path from 'path';
import { assertCommercialDirectory, getCommercialStorage } from '../config/commercialIsolation';

const allowedImageTypes = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

function imageFileFilter(
  _req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) {
  if (allowedImageTypes.includes(file.mimetype)) {
    cb(null, true);
    return;
  }

  cb(new Error('File harus berupa gambar JPG, PNG, atau WEBP'));
}

function createImageUploader({
  folderName,
  filenamePrefix,
  maxSizeMb = 2,
}: {
  folderName: string;
  filenamePrefix: string;
  maxSizeMb?: number;
}) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        const destination = assertCommercialDirectory(path.join(getCommercialStorage('uploads'), folderName));
        cb(null, destination);
      } catch (error) {
        cb(error instanceof Error ? error : new Error('Unsafe upload destination'), '');
      }
    },

    filename: (_req, file, cb) => {
      const extension = path.extname(file.originalname || '').toLowerCase();
      const safeExtension = extension || '.jpg';

      const uniqueName =
        filenamePrefix +
        '-' +
        Date.now() +
        '-' +
        Math.round(Math.random() * 1e9) +
        safeExtension;

      cb(null, uniqueName);
    },
  });

  return multer({
    storage,
    fileFilter: imageFileFilter,
    limits: {
      fileSize: maxSizeMb * 1024 * 1024,
    },
  });
}

export const uploadPaymentProof = createImageUploader({
  folderName: 'payment-proofs',
  filenamePrefix: 'payment',
  maxSizeMb: 2,
});

export const uploadStoreLogo = createImageUploader({
  folderName: 'store-logos',
  filenamePrefix: 'store-logo',
  maxSizeMb: 3,
});

export const uploadUserAvatar = createImageUploader({
  folderName: 'user-avatars',
  filenamePrefix: 'user-avatar',
  maxSizeMb: 2,
});
