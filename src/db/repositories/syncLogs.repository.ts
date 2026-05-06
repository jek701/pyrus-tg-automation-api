import { pool } from '../pool.js';

export class SyncLogsRepository {
  async error(source: string, message: string, context: Record<string, unknown> = {}, integrationId: number | null = null): Promise<void> {
    await pool.execute(
      `INSERT INTO sync_logs (integration_id, source, action, level, message, error_message, raw_payload, created_at)
       VALUES (?, ?, 'sync_error', 'error', ?, ?, ?, NOW())`,
      [integrationId, source, message, message, JSON.stringify(context)]
    );
  }
}
