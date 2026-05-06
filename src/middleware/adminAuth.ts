import { createRemoteJWKSet, jwtVerify } from 'jose';
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { safeErrorContext } from '../utils/safeError.js';
import { logger } from '../utils/logger.js';

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

export async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (env.AUTH0_ISSUER_BASE_URL && env.AUTH0_AUDIENCE) {
      await verifyAuth0Token(req);
      next();
      return;
    }

    if (env.ADMIN_API_KEY && req.header('authorization') === `Bearer ${env.ADMIN_API_KEY}`) {
      next();
      return;
    }

    res.status(401).json({ error: 'unauthorized' });
  } catch (error) {
    logger.warn({ err: safeErrorContext(error) }, 'Admin API auth failed');
    res.status(401).json({ error: 'unauthorized' });
  }
}

async function verifyAuth0Token(req: Request): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) throw new Error('Missing bearer token');

  const issuer = normalizeIssuer(env.AUTH0_ISSUER_BASE_URL);
  jwks ??= createRemoteJWKSet(new URL(`${issuer}.well-known/jwks.json`));

  await jwtVerify(token, jwks, {
    issuer,
    audience: env.AUTH0_AUDIENCE
  });
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

function normalizeIssuer(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}
