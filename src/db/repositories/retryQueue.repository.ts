import { pool } from '../pool.js';

export class RetryQueueRepository {
  async enqueue(integrationId: number | null, type: string, payload: Record<string, unknown>, errorMessage: string): Promise<void> {
    await pool.execute(
      `INSERT INTO retry_queue (integration_id, job_type, payload, last_error, status, attempts, created_at)
       VALUES (?, ?, ?, ?, 'pending', 0, NOW())`,
      [integrationId, normalizeJobType(type), JSON.stringify(payload), errorMessage]
    );
  }
}

function normalizeJobType(type: string): string {
  if (type === 'telegram_topic_create') return 'create_telegram_topic';
  if (type === 'telegram_message_send') return 'send_telegram_message';
  return 'unknown';
}
