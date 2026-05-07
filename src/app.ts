import express from 'express';
import { env } from './config/env.js';
import { ensureApplicationTables } from './db/migrations.js';
import { assertDbConnection } from './db/pool.js';
import { adminCors } from './middleware/cors.js';
import { createIntegrationsRouter } from './routes/integrations.routes.js';
import { createTopicIconsRouter } from './routes/topicIcons.routes.js';
import { SyncService } from './services/sync.service.js';
import { logger } from './utils/logger.js';

export async function createApp(): Promise<express.Express> {
  await assertDbConnection();
  await ensureApplicationTables();
  logger.info('Connected to MySQL');

  const app = express();
  app.disable('x-powered-by');
  app.use(adminCors);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  app.use('/api', createIntegrationsRouter());
  app.use('/api', createTopicIconsRouter());

  return app;
}

export function startSyncWorker(syncService = new SyncService()): NodeJS.Timeout {
  void syncService.runOnce();
  return setInterval(() => {
    void syncService.runOnce();
  }, env.PYRUS_SYNC_INTERVAL_SECONDS * 1000);
}
