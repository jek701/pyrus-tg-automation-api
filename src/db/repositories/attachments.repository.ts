import { pool } from '../pool.js';
import { PyrusAttachment } from '../../types/pyrus.types.js';

export class AttachmentsRepository {
  async createForTask(integrationId: number, pyrusTaskId: number, attachment: PyrusAttachment): Promise<void> {
    await pool.execute(
      `INSERT IGNORE INTO attachments
       (integration_id, pyrus_task_id, pyrus_attachment_id, pyrus_file_name, pyrus_file_url, status, raw_payload, created_at)
       VALUES (?, ?, ?, ?, ?, 'sent_as_link', ?, NOW())`,
      [
        integrationId,
        pyrusTaskId,
        attachment.id ? String(attachment.id) : null,
        attachment.name ?? attachment.filename ?? attachment.file_name ?? 'File',
        attachment.url ?? attachment.link ?? attachment.download_url ?? null,
        JSON.stringify(attachment)
      ]
    );
  }
}
