import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';

import prisma from '../config/prisma';

type AuthRequest = Request & {
  user?: {
    id: number;
    username: string;
    role: string;
  };
};

type UserPayload = {
  name?: string;
  username?: string;
  password?: string;
  role?: string;
};

type UserUpdatePayload = {
  name?: string;
  username?: string;
  role?: string;
  password?: string;
};

const userSelect = {
  id: true,
  name: true,
  username: true,
  role: true,
  is_active: true,
  avatar_url: true,
  created_at: true,
};

// M5H: no demotion/deletion of an OWNER unless another explicitly active OWNER exists.
const LAST_OWNER_MESSAGE = 'Minimal satu OWNER aktif wajib tersedia. Buat atau aktifkan OWNER lain terlebih dahulu.';
function isConcurrentUserChange(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}

function getUploadedPath(file?: Express.Multer.File) {
  if (!file) return '';

  // Simpan URL publik, bukan path absolut Windows/AppData.
  return `/uploads/user-avatars/${file.filename}`;
}

export const getUsers = async (req: Request, res: Response) => {
  try {
    const users = await prisma.users.findMany({
      orderBy: {
        created_at: 'desc',
      },
      select: userSelect,
    });

    res.json(users);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: 'Failed to fetch users',
    });
  }
};

export const getCurrentUser = async (req: AuthRequest, res: Response) => {
  try {
    const currentUserId = req.user?.id;

    if (!currentUserId) {
      return res.status(401).json({
        message: 'Unauthorized',
      });
    }

    const user = await prisma.users.findUnique({
      where: {
        id: currentUserId,
      },
      select: userSelect,
    });

    if (!user || user.is_active === false) {
      return res.status(404).json({
        message: 'User tidak ditemukan atau sudah nonaktif',
      });
    }

    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: 'Failed to fetch current user',
    });
  }
};

export const createUser = async (req: Request, res: Response) => {
  try {
    const { name, username, password, role } = req.body as UserPayload;

    if (!name || !username || !password) {
      return res.status(400).json({
        message: 'Name, username, and password are required',
      });
    }

    if (role !== undefined && role !== '' && role !== 'OWNER' && role !== 'STAFF') {
      return res.status(400).json({ message: 'Invalid role' });
    }

    const existingUser = await prisma.users.findUnique({
      where: {
        username,
      },
    });

    if (existingUser) {
      return res.status(400).json({
        message: 'Username already exists',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.users.create({
      data: {
        name,
        username,
        password: hashedPassword,
        role: role || 'STAFF',
        is_active: true,
      },
      select: userSelect,
    });

    res.status(201).json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to create user',
    });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const { name, username, password, role } = req.body as UserPayload;

    if (!Number.isInteger(id)) {
      return res.status(400).json({
        message: 'Invalid user id',
      });
    }

    if (role !== undefined && role !== 'OWNER' && role !== 'STAFF') {
      return res.status(400).json({ message: 'Invalid role' });
    }

    const data: UserUpdatePayload = {};

    if (name !== undefined) data.name = name;
    if (username !== undefined) data.username = username;
    if (role !== undefined) data.role = role;

    if (password) {
      data.password = await bcrypt.hash(password, 10);
    }

    const result = await prisma.$transaction(async (tx) => {
      if (data.role === 'STAFF') {
        const target = await tx.users.findUnique({ where: { id }, select: { role: true } });
        if (target?.role === 'OWNER') {
          const others = await tx.users.count({
            where: { role: 'OWNER', is_active: true, id: { not: id } },
          });
          if (others === 0) return { blocked: true } as const;
        }
      }
      const user = await tx.users.update({ where: { id }, data, select: userSelect });
      return { blocked: false, user } as const;
    }, { isolationLevel: 'Serializable' });
    if (result.blocked) return res.status(409).json({ message: LAST_OWNER_MESSAGE });
    const user = result.user;

    res.json(user);
  } catch (error) {
    if (isConcurrentUserChange(error)) {
      return res.status(409).json({ message: 'Akun berubah secara bersamaan. Muat ulang daftar user dan coba lagi.' });
    }
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to update user',
    });
  }
};

export const updateMyProfile = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const currentUserId = req.user?.id;

    if (!currentUserId) {
      return res.status(401).json({
        message: 'Unauthorized',
      });
    }

    const {
      name,
      username,
      current_password,
      new_password,
    } = req.body as {
      name?: string;
      username?: string;
      current_password?: string;
      new_password?: string;
    };

    if (!name?.trim() || !username?.trim()) {
      return res.status(400).json({
        message: 'Nama dan username wajib diisi',
      });
    }

    const currentUser = await prisma.users.findUnique({
      where: {
        id: currentUserId,
      },
    });

    if (!currentUser) {
      return res.status(404).json({
        message: 'User tidak ditemukan',
      });
    }

    if (username !== currentUser.username) {
      const duplicate = await prisma.users.findUnique({
        where: {
          username,
        },
      });

      if (duplicate) {
        return res.status(400).json({
          message: 'Username sudah digunakan user lain',
        });
      }
    }

    const data: UserUpdatePayload = {
      name: name.trim(),
      username: username.trim(),
    };

    if (new_password?.trim()) {
      if (!current_password) {
        return res.status(400).json({
          message: 'Password lama wajib diisi untuk mengganti password',
        });
      }

      const validPassword = await bcrypt.compare(
        current_password,
        currentUser.password,
      );

      if (!validPassword) {
        return res.status(400).json({
          message: 'Password lama tidak sesuai',
        });
      }

      data.password = await bcrypt.hash(new_password, 10);
    }

    const updatedUser = await prisma.users.update({
      where: {
        id: currentUserId,
      },
      data,
      select: userSelect,
    });

    res.json({
      user: updatedUser,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to update profile',
    });
  }
};

export const updateMyAvatar = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const currentUserId = req.user?.id;
    const avatarUrl = getUploadedPath(req.file);

    if (!currentUserId) {
      return res.status(401).json({
        message: 'Unauthorized',
      });
    }

    if (!avatarUrl) {
      return res.status(400).json({
        message: 'File avatar wajib diupload',
      });
    }

    const user = await prisma.users.update({
      where: {
        id: currentUserId,
      },
      data: {
        avatar_url: avatarUrl,
      },
      select: userSelect,
    });

    res.json({
      user,
      avatar_url: user.avatar_url,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: 'Failed to update avatar',
    });
  }
};

export const updateUserAvatar = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const avatarUrl = getUploadedPath(req.file);

    if (!Number.isInteger(id)) {
      return res.status(400).json({
        message: 'Invalid user id',
      });
    }

    if (!avatarUrl) {
      return res.status(400).json({
        message: 'File avatar wajib diupload',
      });
    }

    const user = await prisma.users.update({
      where: {
        id,
      },
      data: {
        avatar_url: avatarUrl,
      },
      select: userSelect,
    });

    res.json({
      user,
      avatar_url: user.avatar_url,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: 'Failed to update user avatar',
    });
  }
};

export const removeMyAvatar = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const currentUserId = req.user?.id;

    if (!currentUserId) {
      return res.status(401).json({
        message: 'Unauthorized',
      });
    }

    const user = await prisma.users.update({
      where: {
        id: currentUserId,
      },
      data: {
        avatar_url: null,
      },
      select: userSelect,
    });

    res.json({
      user,
      avatar_url: null,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: 'Failed to remove avatar',
    });
  }
};

export const updateUserStatus = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);
    const { is_active } = req.body as { is_active?: boolean };

    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ message: 'Invalid account status' });
    }

    const currentUser = req.user;

    if (currentUser?.id === id && is_active === false) {
      return res.status(400).json({
        message: 'User tidak bisa menonaktifkan akun sendiri',
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      const targetUser = await tx.users.findUnique({ where: { id } });
      if (!targetUser) return { kind: 'missing' } as const;
      // Retain the existing stricter rule: no OWNER can be directly deactivated.
      if (targetUser.role === 'OWNER' && is_active === false) {
        return { kind: 'owner' } as const;
      }
      const user = await tx.users.update({
        where: { id },
        data: { is_active },
        select: userSelect,
      });
      return { kind: 'updated', user } as const;
    }, { isolationLevel: 'Serializable' });
    if (result.kind === 'missing') return res.status(404).json({ message: 'User tidak ditemukan' });
    if (result.kind === 'owner') {
      return res.status(400).json({ message: 'User dengan role OWNER tidak bisa dinonaktifkan' });
    }
    const user = result.user;

    res.json(user);
  } catch (error) {
    if (isConcurrentUserChange(error)) {
      return res.status(409).json({ message: 'Akun berubah secara bersamaan. Muat ulang daftar user dan coba lagi.' });
    }
    console.error(error);

    res.status(500).json({
      message: 'Failed to update user status',
    });
  }
};

export const deleteUser = async (
  req: Request,
  res: Response,
) => {
  try {
    const id = Number(req.params.id);

    const blocker = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id} FOR UPDATE`;
      const target = await tx.users.findUnique({ where: { id }, select: { role: true } });
      if (target?.role === 'OWNER') {
        const others = await tx.users.count({
          where: { role: 'OWNER', is_active: true, id: { not: id } },
        });
        if (others === 0) return LAST_OWNER_MESSAGE;
      }
      const usedInSales = await tx.sales.findFirst({
        where: {
          user_id: id,
        },
      });

      if (usedInSales) {
        return 'User tidak bisa dihapus karena sudah memiliki histori transaksi. Gunakan Nonaktifkan.';
      }

      const usedInStockMovements =
        await tx.stock_movements.findFirst({
          where: {
            user_id: id,
          },
        });

      if (usedInStockMovements) {
        return 'User tidak bisa dihapus karena sudah memiliki histori mutasi stok. Gunakan Nonaktifkan.';
      }

      const usedInCashEntries =
        await tx.cash_entries.findFirst({
          where: {
            created_by: id,
          },
        });

      if (usedInCashEntries) {
        return 'User tidak bisa dihapus karena sudah memiliki histori kas. Gunakan Nonaktifkan.';
      }

      const usedInActivityLogs =
        await tx.activity_logs.findFirst({
          where: {
            user_id: id,
          },
        });

      if (usedInActivityLogs) {
        return 'User tidak bisa dihapus karena sudah memiliki activity logs. Gunakan Nonaktifkan.';
      }

      const [titipanObligation, titipanEvent] = await Promise.all([
        tx.third_party_service_obligations.findFirst({ where: { created_by: id }, select: { id: true } }),
        tx.third_party_liability_events.findFirst({ where: { created_by: id }, select: { id: true } }),
      ]);
      if (titipanObligation || titipanEvent) return 'User memiliki histori dana titipan. Gunakan Nonaktifkan.';

      await tx.users.delete({
        where: {
          id,
        },
      });

      return null;
    }, { isolationLevel: 'Serializable' });
    if (blocker) return res.status(blocker === LAST_OWNER_MESSAGE ? 409 : 400).json({ message: blocker });

    res.json({
      message: 'User berhasil dihapus permanen',
    });
  } catch (error) {
    if (isConcurrentUserChange(error)) {
      return res.status(409).json({ message: 'Akun berubah secara bersamaan. Muat ulang daftar user dan coba lagi.' });
    }
    console.error(error);

    res.status(500).json({
      message:
        error instanceof Error
          ? error.message
          : 'Failed to delete user',
    });
  }
};
