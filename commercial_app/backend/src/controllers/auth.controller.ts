import { Request, Response } from 'express';

import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import jwt from 'jsonwebtoken';
import { getJwtSecret, sessionBinding, consumeDesktopSetupProof } from '../config/jwtSecret';

import prisma from '../config/prisma';

// M5H: single-process, bounded, per-exact-username throttling for offline Commercial.
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const MAX_LOGIN_KEYS = 4096;
type LoginState = { failures: number[]; blockedUntil: number; inFlight: boolean };
const loginStates = new Map<string, LoginState>();

function pruneLoginState(state: LoginState, now: number): void {
  state.failures = state.failures.filter(t => now - t < LOGIN_WINDOW_MS);
  if (state.blockedUntil && state.blockedUntil <= now) {
    state.blockedUntil = 0;
    state.failures = [];
  }
}

function loginRetry(res: Response, waitMs: number) {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  res.setHeader('Retry-After', String(seconds));
  return res.status(429).json({
    message: `Percobaan login dibatasi. Coba lagi dalam ${seconds} detik.`,
  });
}

function loginFailure(res: Response, state: LoginState, status: number, message: string) {
  const now = performance.now();
  pruneLoginState(state, now);
  state.failures.push(now);
  if (state.failures.length >= MAX_LOGIN_FAILURES) {
    state.blockedUntil = now + LOGIN_COOLDOWN_MS;
    return loginRetry(res, LOGIN_COOLDOWN_MS);
  }
  return res.status(status).json({ message });
}

export const login = async (
  req: Request,
  res: Response
) => {
  let lease: { key: string; state: LoginState } | undefined;
  try {
    const {
      username,
      password,
    } = req.body ?? {};

    if (typeof username !== 'string' || !username ||
        typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }

    // Bound storage and avoid retaining username/password strings in limiter state.
    const key = createHash('sha256').update(username, 'utf8').digest('hex');
    const now = performance.now();
    let state = loginStates.get(key);
    if (!state) {
      if (loginStates.size >= MAX_LOGIN_KEYS) {
        for (const [oldKey, oldState] of loginStates) {
          pruneLoginState(oldState, now);
          if (!oldState.inFlight && !oldState.blockedUntil && !oldState.failures.length) {
            loginStates.delete(oldKey);
          }
        }
      }
      // Fail closed for new keys rather than evicting unexpired cooldowns.
      if (loginStates.size >= MAX_LOGIN_KEYS) return loginRetry(res, LOGIN_WINDOW_MS);
      state = { failures: [], blockedUntil: 0, inFlight: false };
      loginStates.set(key, state);
    }
    pruneLoginState(state, now);
    if (state.blockedUntil > now) return loginRetry(res, state.blockedUntil - now);
    // Reserve before any await. Parallel attempts for the same username cannot bypass the limit.
    if (state.inFlight) return loginRetry(res, 1000);
    state.inFlight = true;
    lease = { key, state };

    const user = await prisma.users.findUnique({
      where: {
        username,
      },
    });

    if (!user) {
      return loginFailure(res, state, 401, 'Invalid username or password');
    }
    
    if (user.is_active === false) {
      return loginFailure(res, state, 403, 'Akun user sudah dinonaktifkan');
    }

    const validPassword =
      await bcrypt.compare(
        password,
        user.password
      );

    if (!validPassword) {
      return loginFailure(res, state, 401, 'Invalid username or password');
    }

    if (user.role !== 'OWNER' && user.role !== 'STAFF') {
      return loginFailure(res, state, 403, 'Forbidden access');
    }

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
        session_binding: sessionBinding(user.id, user.password),
      },
      getJwtSecret(),
      {
        expiresIn: '7d',
        algorithm: 'HS256',
      }
    );

    state.failures = [];
    state.blockedUntil = 0;
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        avatar_url: user.avatar_url,
      },
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: 'Login failed',
    });
  } finally {
    if (lease) {
      lease.state.inFlight = false;
      if (!lease.state.failures.length && !lease.state.blockedUntil) {
        loginStates.delete(lease.key);
      }
    }
  }
};

export const getSetupStatus = async (
  _req: Request,
  res: Response,
) => {
  try {
    const ownerCount = await prisma.users.count({
      where: {
        role: "OWNER",
      },
    });

    res.json({
      needs_setup: ownerCount === 0,
      has_owner: ownerCount > 0,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Failed to check setup status",
    });
  }
};

export const setupOwner = async (
  req: Request,
  res: Response,
) => {
  try {
    if (!consumeDesktopSetupProof(req.get('X-Bubiq-Desktop-Proof'))) {
      return res.status(403).json({ message: 'Setup OWNER hanya dapat dilakukan dari aplikasi Bubiq Commercial yang terverifikasi.' });
    }
    const ownerCount = await prisma.users.count({
      where: {
        role: "OWNER",
      },
    });

    if (ownerCount > 0) {
      return res.status(403).json({
        message:
          "Setup owner sudah pernah dilakukan. Akun baru hanya bisa dibuat oleh OWNER dari Manajemen User.",
      });
    }

    const { name, username, password, confirm_password } = req.body ?? {};

    if (typeof name !== 'string' || !name.trim() ||
        typeof username !== 'string' || !username.trim() ||
        typeof password !== 'string' || !password ||
        (confirm_password !== undefined && typeof confirm_password !== 'string')) {
      return res.status(400).json({
        message: "Nama, username, dan password wajib diisi",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        message: "Password minimal 6 karakter",
      });
    }

    if (
      confirm_password !== undefined &&
      password !== confirm_password
    ) {
      return res.status(400).json({
        message: "Konfirmasi password tidak sama",
      });
    }

    // Hash outside the transaction to keep the database critical section short.
    const hashedPassword = await bcrypt.hash(password, 10);
    const result = await prisma.$transaction(async (tx) => {
      // This recheck and creation must share a SERIALIZABLE transaction.
      const ownerCount = await tx.users.count({ where: { role: "OWNER" } });
      if (ownerCount > 0) return { kind: "owner_exists" } as const;

      const existingUser = await tx.users.findUnique({
        where: { username: username.trim() },
      });
      if (existingUser) return { kind: "username_exists" } as const;

      const user = await tx.users.create({
        data: {
          name: name.trim(),
          username: username.trim(),
          password: hashedPassword,
          role: "OWNER",
          is_active: true,
        },
        select: {
          id: true,
          name: true,
          username: true,
          role: true,
          is_active: true,
          avatar_url: true,
          created_at: true,
        },
      });
      return { kind: "created", user } as const;
    }, { isolationLevel: "Serializable" });

    if (result.kind === "owner_exists") {
      return res.status(403).json({
        message: "Setup owner sudah pernah dilakukan. Akun baru hanya bisa dibuat oleh OWNER dari Manajemen User.",
      });
    }
    if (result.kind === "username_exists") {
      return res.status(400).json({ message: "Username sudah digunakan" });
    }
    const user = result.user;

    res.status(201).json({
      message: "Akun owner pertama berhasil dibuat",
      user,
    });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error
      ? error.code : undefined;
    if (code === "P2034" || code === "P2002") {
      // Do not silently retry a public bootstrap write. Refresh setup status.
      return res.status(409).json({
        message: "Setup bersamaan terdeteksi. Periksa kembali status setup sebelum mencoba lagi.",
      });
    }
    // Do not expose database errors or hash/request data to the client.
    console.error("Owner setup failed", typeof code === "string" ? code : "UNKNOWN");
    return res.status(500).json({ message: "Failed to setup owner" });
  }
};
