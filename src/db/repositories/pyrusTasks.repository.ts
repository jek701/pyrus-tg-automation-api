import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { NormalizedPyrusTask } from '../../types/pyrus.types.js';
import { parseDate, toMysqlDateTime } from '../../utils/dates.js';

interface PyrusTaskPacket extends RowDataPacket {
  pyrus_task_id: number;
  last_modified_at?: Date | string | null;
}

export interface OpenTaskRow {
  pyrus_task_id: number;
  pyrus_form_id: number | null;
  subject: string | null;
  author_type: string | null;
  author_id: number | null;
  author_name: string | null;
  responsible_type: string | null;
  responsible_id: number | null;
  responsible_name: string | null;
  task_created_at: Date | string | null;
  last_modified_at: Date | string | null;
}

interface OpenTaskPacket extends RowDataPacket, OpenTaskRow {}

export class PyrusTasksRepository {
  async findById(integrationId: number, pyrusTaskId: number): Promise<PyrusTaskPacket | null> {
    const [rows] = await pool.execute<PyrusTaskPacket[]>(
      'SELECT pyrus_task_id, last_modified_at FROM pyrus_tasks WHERE integration_id = ? AND pyrus_task_id = ? LIMIT 1',
      [integrationId, pyrusTaskId]
    );
    return rows[0] ?? null;
  }

  async listOpenForIntegration(integrationId: number): Promise<OpenTaskRow[]> {
    const [rows] = await pool.execute<OpenTaskPacket[]>(
      `SELECT pyrus_task_id, pyrus_form_id, subject,
              author_type, author_id, author_name,
              responsible_type, responsible_id, responsible_name,
              task_created_at, last_modified_at
       FROM pyrus_tasks
       WHERE integration_id = ? AND (is_closed = 0 OR is_closed IS NULL)`,
      [integrationId]
    );
    return rows;
  }

  async upsert(integrationId: number, task: NormalizedPyrusTask): Promise<void> {
    await pool.execute(
      `INSERT INTO pyrus_tasks
       (integration_id, pyrus_task_id, pyrus_form_id, pyrus_form_name, subject, description, status,
        author_type, author_id, author_name, responsible_type, responsible_id, responsible_name,
        task_created_at, last_modified_at, is_closed, raw_payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         integration_id = COALESCE(integration_id, VALUES(integration_id)),
         subject = VALUES(subject),
         description = VALUES(description),
         pyrus_form_id = VALUES(pyrus_form_id),
         pyrus_form_name = VALUES(pyrus_form_name),
         status = VALUES(status),
         author_type = VALUES(author_type),
         author_id = VALUES(author_id),
         author_name = VALUES(author_name),
         responsible_type = VALUES(responsible_type),
         responsible_id = VALUES(responsible_id),
         responsible_name = VALUES(responsible_name),
         task_created_at = VALUES(task_created_at),
         last_modified_at = VALUES(last_modified_at),
         is_closed = VALUES(is_closed),
         raw_payload = VALUES(raw_payload)`,
      [
        integrationId,
        task.id,
        task.formId,
        task.formName,
        task.subject,
        task.description,
        task.status,
        task.createdByUserId ? 'user' : task.createdByRoleId ? 'role' : 'unknown',
        task.createdByUserId ?? task.createdByRoleId,
        task.createdByName,
        task.assignedUserId ? 'user' : task.assignedRoleId ? 'role' : 'unknown',
        task.assignedUserId ?? task.assignedRoleId,
        task.assignedToName,
        toDbDateTime(task.createdAt),
        toDbDateTime(task.updatedAt),
        task.isClosed ? 1 : 0,
        JSON.stringify(task)
      ]
    );
  }

  async ensurePlaceholder(integrationId: number, pyrusTaskId: number, subject: string | null): Promise<void> {
    await pool.execute(
      `INSERT INTO pyrus_tasks
       (integration_id, pyrus_task_id, subject, author_type, responsible_type, raw_payload)
       VALUES (?, ?, ?, 'unknown', 'unknown', JSON_OBJECT())
       ON DUPLICATE KEY UPDATE
         integration_id = COALESCE(integration_id, VALUES(integration_id)),
         subject = COALESCE(subject, VALUES(subject))`,
      [integrationId, pyrusTaskId, subject]
    );
  }
}

function toDbDateTime(value: string | null): string | null {
  const date = parseDate(value);
  return date ? toMysqlDateTime(date) : null;
}
