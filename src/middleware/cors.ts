import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const allowedOrigins = env.ADMIN_ALLOWED_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

export function adminCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header('origin');
  const allowAny = allowedOrigins.length === 0 || allowedOrigins.includes('*');
  if (origin && (allowAny || allowedOrigins.includes(origin))) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Credentials', 'true');
  }

  res.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.status(204).send();
    return;
  }

  next();
}
