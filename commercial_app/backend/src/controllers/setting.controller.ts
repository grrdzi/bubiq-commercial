import { Request, Response } from 'express';
import prisma from '../config/prisma';

const STORE_SETTING_ID = 1;

const EMPTY_STORE_SETTING = {
  id: STORE_SETTING_ID,
  store_name: '',
  store_address: '',
  store_phone: '',
  owner_whatsapp: '',
  store_email: '',
  store_logo_url: '',
  invoice_prefix: '',
  invoice_footer: '',
};

function sanitizeText(value: unknown, fallback = '') {
  if (typeof value !== 'string') return fallback;
  return value.trim();
}

function sanitizeInvoicePrefix(value: unknown) {
  if (typeof value !== 'string') return '';

  return value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 20);
}

function normalizeWhatsAppNumber(value: unknown) {
  const digits = String(value || '').replace(/\D/g, '');

  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;

  return digits;
}

function isValidWhatsAppNumber(value: string) {
  return /^62\d{8,13}$/.test(value);
}

type StoreSettingRecord = {
  id?: number | null;
  store_name?: string | null;
  store_address?: string | null;
  store_phone?: string | null;
  owner_whatsapp?: string | null;
  store_email?: string | null;
  store_logo_url?: string | null;
  invoice_prefix?: string | null;
  invoice_footer?: string | null;
  created_at?: Date | null;
  updated_at?: Date | null;
};

function normalizeStoreSetting(setting?: StoreSettingRecord | null) {
  return {
    ...EMPTY_STORE_SETTING,
    ...(setting || {}),
    id: setting?.id || STORE_SETTING_ID,
    store_name: setting?.store_name || '',
    store_address: setting?.store_address || '',
    store_phone: setting?.store_phone || '',
    owner_whatsapp: normalizeWhatsAppNumber(
      setting?.owner_whatsapp || '',
    ),
    store_email: setting?.store_email || '',
    store_logo_url: setting?.store_logo_url || '',
    invoice_prefix: setting?.invoice_prefix || '',
    invoice_footer: setting?.invoice_footer || '',
  };
}

function normalizeSettingPayload(body: Record<string, unknown>) {
  return {
    store_name: sanitizeText(body.store_name),
    store_address: sanitizeText(body.store_address),
    store_phone: sanitizeText(body.store_phone),
    owner_whatsapp: normalizeWhatsAppNumber(body.owner_whatsapp),
    store_email: sanitizeText(body.store_email),
    invoice_prefix: sanitizeInvoicePrefix(body.invoice_prefix),
    invoice_footer: sanitizeText(body.invoice_footer),
  };
}

async function findStoreSetting() {
  return prisma.store_settings.findUnique({
    where: {
      id: STORE_SETTING_ID,
    },
  });
}

export const getPublicSettings = async (
  _req: Request,
  res: Response,
) => {
  try {
    const setting = await findStoreSetting();
    const publicSetting = normalizeStoreSetting(setting);

    // Nomor WhatsApp Owner hanya untuk halaman Settings yang terautentikasi.
    // Jangan bocorkan nomor internal melalui endpoint public settings.
    delete (publicSetting as { owner_whatsapp?: string })
      .owner_whatsapp;

    // Jangan membuat row database hanya karena aplikasi/preview dibuka.
    res.json(publicSetting);
  } catch (error) {
    console.error('Failed to fetch public settings:', error);

    res.status(500).json({
      message: 'Gagal mengambil pengaturan toko',
    });
  }
};

export const getSettings = async (
  _req: Request,
  res: Response,
) => {
  try {
    const setting = await findStoreSetting();

    // Row store_settings baru dibuat saat user klik Simpan/Upload logo.
    res.json(normalizeStoreSetting(setting));
  } catch (error) {
    console.error('Failed to fetch settings:', error);

    res.status(500).json({
      message: 'Gagal mengambil pengaturan toko',
    });
  }
};

export const updateSettings = async (
  req: Request,
  res: Response,
) => {
  try {
    const payload = normalizeSettingPayload(req.body || {});

    if (
      payload.owner_whatsapp &&
      !isValidWhatsAppNumber(payload.owner_whatsapp)
    ) {
      return res.status(400).json({
        message:
          'Nomor WhatsApp Owner tidak valid. Gunakan nomor Indonesia, contoh 0817-7000-5531.',
      });
    }

    const updated = await prisma.store_settings.upsert({
      where: {
        id: STORE_SETTING_ID,
      },
      update: payload,
      create: {
        ...EMPTY_STORE_SETTING,
        ...payload,
      },
    });

    return res.json({
      message: 'Pengaturan toko berhasil disimpan',
      setting: normalizeStoreSetting(updated),
    });
  } catch (error) {
    console.error('Failed to update settings:', error);

    return res.status(500).json({
      message: 'Gagal menyimpan pengaturan toko',
    });
  }
};

export const uploadStoreLogo = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        message: 'Logo toko belum dipilih',
      });
    }

    const logoUrl = `/uploads/store-logos/${req.file.filename}`;

    const updated = await prisma.store_settings.upsert({
      where: {
        id: STORE_SETTING_ID,
      },
      update: {
        store_logo_url: logoUrl,
      },
      create: {
        ...EMPTY_STORE_SETTING,
        store_logo_url: logoUrl,
      },
    });

    return res.json({
      message: 'Logo toko berhasil diupload',
      store_logo_url: logoUrl,
      setting: normalizeStoreSetting(updated),
    });
  } catch (error) {
    console.error('Failed to upload store logo:', error);

    return res.status(500).json({
      message: 'Gagal upload logo toko',
    });
  }
};

export const removeStoreLogo = async (
  _req: Request,
  res: Response,
) => {
  try {
    const existing = await findStoreSetting();

    if (!existing) {
      return res.json({
        message: 'Logo toko berhasil dihapus',
        setting: normalizeStoreSetting(null),
      });
    }

    const updated = await prisma.store_settings.update({
      where: {
        id: existing.id,
      },
      data: {
        store_logo_url: '',
      },
    });

    return res.json({
      message: 'Logo toko berhasil dihapus',
      setting: normalizeStoreSetting(updated),
    });
  } catch (error) {
    console.error('Failed to remove store logo:', error);

    return res.status(500).json({
      message: 'Gagal menghapus logo toko',
    });
  }
};
