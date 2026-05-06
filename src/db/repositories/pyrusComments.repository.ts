import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { PyrusComment } from '../../types/pyrus.types.js';
import { parseDate, toMysqlDateTime } from '../../utils/dates.js';

interface PyrusCommentPacket extends RowDataPacket {
  id: number;
  pyrus_comment_id: string;
  pyrus_task_id: number;
}

export class PyrusCommentsRepository {
  async exists(integrationId: number, pyrusCommentId: string): Promise<boolean> {
    const [rows] = await pool.execute<PyrusCommentPacket[]>(
      `SELECT id, pyrus_comment_id, pyrus_task_id
       FROM pyrus_comments
       WHERE (integration_id = ? OR integration_id IS NULL) AND pyrus_comment_id = ?
       ORDER BY integration_id IS NULL ASC, id DESC
       LIMIT 1`,
      [integrationId, pyrusCommentId]
    );
    if (rows[0]) {
      await pool.execute('UPDATE pyrus_comments SET integration_id = ? WHERE id = ? AND integration_id IS NULL', [
        integrationId,
        rows[0].id
      ]);
    }
    return rows.length > 0;
  }

  async create(integrationId: number, pyrusTaskId: number, comment: PyrusComment): Promise<void> {
    await pool.execute(
      `INSERT IGNORE INTO pyrus_comments
       (integration_id, pyrus_comment_id, pyrus_task_id, author_type, author_id, author_name, text, formatted_text, event_type, created_at_pyrus, raw_payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        integrationId,
        String(comment.id),
        pyrusTaskId,
        comment.author?.id ? 'user' : 'unknown',
        comment.author?.id ?? null,
        comment.author?.full_name ?? comment.author?.name ?? comment.author?.email ?? null,
        comment.text ?? comment.body ?? null,
        comment.formatted_text ?? null,
        normalizeEventType(comment.event_type ?? comment.type),
        toDbDateTime(comment.create_date ?? comment.created_at ?? null),
        JSON.stringify(comment)
      ]
    );
  }
}

function toDbDateTime(value: string | null): string | null {
  const date = parseDate(value);
  return date ? toMysqlDateTime(date) : null;
}

function normalizeEventType(value: string | undefined): string {
  const allowed = new Set([
    'comment',
    'attachment',
    'field_update',
    'status_change',
    'approval',
    'responsible_changed',
    'participant_changed',
    'deadline_changed',
    'schedule_changed',
    'task_created',
    'task_closed',
    'task_reopened',
    'unknown'
  ]);
  return value && allowed.has(value) ? value : 'unknown';
}
