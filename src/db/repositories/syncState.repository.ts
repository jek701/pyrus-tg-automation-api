import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { SyncStateRow } from '../../types/db.types.js';
import { toMysqlDateTime } from '../../utils/dates.js';

interface SyncStatePacket extends RowDataPacket, SyncStateRow {}

export class SyncStateRepository {
  async findBySource(source: string): Promise<SyncStateRow | null> {
    const [rows] = await pool.execute<SyncStatePacket[]>(
      'SELECT source, cursor_value, last_synced_at FROM sync_state WHERE source = ? LIMIT 1',
      [source]
    );
    return rows[0] ?? null;
  }

  async upsert(source: string, cursorValue: string | null, lastSyncedAt = new Date()): Promise<void> {
    await pool.execute(
      `INSERT INTO sync_state (source, cursor_value, last_synced_at)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE cursor_value = VALUES(cursor_value), last_synced_at = VALUES(last_synced_at)`,
      [source, cursorValue, toMysqlDateTime(lastSyncedAt)]
    );
  }
}
