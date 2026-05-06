import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';

interface TelegramMessagePacket extends RowDataPacket {
  id: number;
  telegram_message_id: number;
}

export class TelegramMessagesRepository {
  async existsByPyrusComment(integrationId: number, pyrusCommentId: string): Promise<boolean> {
    const [rows] = await pool.execute<TelegramMessagePacket[]>(
      `SELECT id, telegram_message_id
       FROM telegram_messages
       WHERE (integration_id = ? OR integration_id IS NULL) AND pyrus_comment_id = ? AND direction = 'pyrus_to_telegram'
       ORDER BY integration_id IS NULL ASC, id DESC
       LIMIT 1`,
      [integrationId, pyrusCommentId]
    );
    if (rows[0]) {
      await pool.execute('UPDATE telegram_messages SET integration_id = ? WHERE id = ? AND integration_id IS NULL', [
        integrationId,
        rows[0].id
      ]);
    }
    return rows.length > 0;
  }

  async create(input: {
    integrationId: number;
    pyrusTaskId: number;
    pyrusCommentId?: string | null;
    telegramChatId: string;
    telegramThreadId: number;
    telegramMessageId: number;
    messageType: 'initial_task_card' | 'comment' | 'event' | 'system';
    text?: string | null;
  }): Promise<void> {
    await pool.execute(
      `INSERT INTO telegram_messages
       (integration_id, pyrus_task_id, pyrus_comment_id, telegram_chat_id, telegram_thread_id, telegram_message_id, direction, message_type, text, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pyrus_to_telegram', ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         integration_id = COALESCE(integration_id, VALUES(integration_id)),
         telegram_thread_id = VALUES(telegram_thread_id),
         message_type = VALUES(message_type),
         text = COALESCE(text, VALUES(text))`,
      [
        input.integrationId,
        input.pyrusTaskId,
        input.pyrusCommentId ?? null,
        input.telegramChatId,
        input.telegramThreadId,
        input.telegramMessageId,
        input.messageType === 'initial_task_card' || input.messageType === 'system' ? 'system' : 'text',
        input.text ?? null
      ]
    );
  }

  async existsSystemText(integrationId: number, pyrusTaskId: number, text: string): Promise<boolean> {
    const [rows] = await pool.execute<TelegramMessagePacket[]>(
      `SELECT id, telegram_message_id
       FROM telegram_messages
       WHERE integration_id = ?
         AND pyrus_task_id = ?
         AND pyrus_comment_id IS NULL
         AND direction = 'pyrus_to_telegram'
         AND message_type = 'system'
         AND text = ?
       LIMIT 1`,
      [integrationId, pyrusTaskId, text]
    );
    return rows.length > 0;
  }
}
