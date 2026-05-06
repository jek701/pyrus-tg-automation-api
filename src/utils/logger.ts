import pino, { LoggerOptions } from 'pino';
import { env } from '../config/env.js';

const loggerOptions: LoggerOptions = {
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: [
    'PYRUS_SECURITY_KEY',
    'TELEGRAM_BOT_TOKEN',
    'DB_PASSWORD',
    'ADMIN_API_KEY',
    'AUTH0_AUDIENCE',
    'INTEGRATION_ENCRYPTION_KEY',
    '*.token',
    '*.bot_token',
    '*.securityKey',
    '*.security_key',
    '*.password',
    '*.authorization',
    '*.Authorization'
  ]
};

if (env.NODE_ENV !== 'production') {
  loggerOptions.transport = {
    target: 'pino-pretty',
    options: { colorize: true, singleLine: true }
  };
}

export const logger = pino(loggerOptions);
