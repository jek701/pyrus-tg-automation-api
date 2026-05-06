import { env } from './config/env.js';
import { createApp, startSyncWorker } from './app.js';
import { logger } from './utils/logger.js';
import { safeErrorContext } from './utils/safeError.js';

async function main(): Promise<void> {
  const app = await createApp();
  let syncTimer: NodeJS.Timeout | null = null;
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'HTTP server listening');
    syncTimer = startSyncWorker();
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      logger.fatal({ port: env.PORT }, 'HTTP port is already in use. Stop the other process or set PORT in .env');
      process.exit(1);
    }

    logger.fatal({ err: safeErrorContext(error) }, 'HTTP server failed');
    process.exit(1);
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info({ signal }, 'Shutting down');
    if (syncTimer) clearInterval(syncTimer);
    server.close(() => {
      process.exit(0);
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Application failed to start');
  process.exit(1);
});
