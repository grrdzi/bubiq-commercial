import { Request, Response, NextFunction } from 'express';
import prisma from '../config/prisma';
import jwt from 'jsonwebtoken';
import { getJwtSecret, validSessionBinding } from '../config/jwtSecret';

export interface AuthRequest extends Request {
  user?: {
    id: number;
    username: string;
    role: string;
  };
}

export const authMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        message: 'Unauthorized',
      });
    }

    const token = /^Bearer ([^\s]+)$/i.exec(authHeader)?.[1];

    if (!token) {
      return res.status(401).json({
        message: 'Token not found',
      });
    }

    const decoded = jwt.verify(
      token,
      getJwtSecret(),
      { algorithms: ['HS256'] },
    ) as {
      id: number;
      username: string;
      role: string;
      session_binding?: unknown;
    };

    if (!Number.isSafeInteger(decoded?.id) || decoded.id <= 0) {
      return res.status(401).json({ message: 'Invalid token' });
    }

    const user = await prisma.users.findUnique({
      where: { id: decoded.id },
      select: { id: true, username: true, role: true, is_active: true, password: true },
    });

    if (!user || user.is_active === false) {
      return res.status(401).json({
        message: 'User inactive',
      });
    }

    if (!validSessionBinding(user.id, user.password, decoded.session_binding)) {
      return res.status(401).json({ message: 'Sesi tidak berlaku. Silakan login ulang.' });
    }

    if (user.role !== 'OWNER' && user.role !== 'STAFF') {
      return res.status(403).json({ message: 'Forbidden access' });
    }

    // Never trust role/username from a stale token after an Owner changes permissions.
    req.user = { id: user.id, username: user.username, role: user.role };

    next();
  } catch (error) {
    return res.status(401).json({
      message: 'Invalid token',
    });
  }
};
