import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { safeErrorContext } from '../utils/safeError.js';
import { logger } from '../utils/logger.js';

export async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!env.ADMIN_API_KEY) {
      next();
      return;
    }

    if (req.header('authorization') === `Bearer ${env.ADMIN_API_KEY}`) {
      next();
      return;
    }

    res.status(401).json({ error: 'unauthorized' });
  } catch (error) {
    logger.warn({ err: safeErrorContext(error) }, 'Admin API auth failed');
    res.status(401).json({ error: 'unauthorized' });
  }
}
