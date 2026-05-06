import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const booleanString = z
  .string()
  .default('false')
  .transform((value) => value.toLowerCase() === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  ADMIN_API_KEY: z.string().default(''),
  ADMIN_ALLOWED_ORIGINS: z.string().default(''),
  AUTH0_ISSUER_BASE_URL: z.string().default(''),
  AUTH0_AUDIENCE: z.string().default(''),
  INTEGRATION_ENCRYPTION_KEY: z.string().default(''),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('pyrus_telegram_sync'),
  PYRUS_SYNC_INTERVAL_SECONDS: z.coerce.number().int().positive().default(600),
  PYRUS_TASKS_CURSOR_SOURCE: z.string().default('pyrus_tasks'),
  PYRUS_COMMENTS_CURSOR_SOURCE: z.string().default('pyrus_comments'),
  TELEGRAM_PARSE_MODE: z.enum(['HTML', 'Markdown', 'MarkdownV2']).default('HTML'),
  TELEGRAM_MIN_REQUEST_INTERVAL_MS: z.coerce.number().int().min(0).default(1200),
  TELEGRAM_MAX_RETRIES: z.coerce.number().int().min(0).default(3),
  SYNC_TASKS_LIMIT: z.coerce.number().int().positive().default(100),
  SYNC_MAX_TASK_PAGES_PER_RUN: z.coerce.number().int().positive().default(100),
  SYNC_MAX_NEW_TOPICS_PER_RUN: z.coerce.number().int().min(0).default(0),
  CREATE_TOPIC_FOR_WATCHED_USERS: booleanString.default('true'),
  CREATE_TOPIC_FOR_WATCHED_ROLES: booleanString.default('true'),
  CREATE_TOPIC_FOR_WATCHED_FORMS: booleanString.default('true'),
  SEND_INITIAL_TASK_CARD: booleanString.default('true'),
  SEND_ATTACHMENTS_AS_LINKS: booleanString.default('true'),
  CLOSE_TOPIC_WHEN_TASK_CLOSED: booleanString.default('false')
}).superRefine((value, ctx) => {
  if (value.NODE_ENV !== 'production') return;

  if (!value.INTEGRATION_ENCRYPTION_KEY) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['INTEGRATION_ENCRYPTION_KEY'],
      message: 'INTEGRATION_ENCRYPTION_KEY is required in production'
    });
  }

  if (!value.AUTH0_ISSUER_BASE_URL || !value.AUTH0_AUDIENCE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['AUTH0_ISSUER_BASE_URL'],
      message: 'AUTH0_ISSUER_BASE_URL and AUTH0_AUDIENCE are required in production'
    });
  }
});

export const env = envSchema.parse(process.env);

export type Env = typeof env;
