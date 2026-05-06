import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { TelegramTopicRow } from '../../types/db.types.js';

interface TelegramTopicPacket extends RowDataPacket, TelegramTopicRow {}

export class TelegramTopicsRepository {
  async findByTaskAndChat(integrationId: number, pyrusTaskId: number, telegramChatId: string): Promise<TelegramTopicRow | null> {
    const [rows] = await pool.execute<TelegramTopicPacket[]>(
      `SELECT id, pyrus_task_id, telegram_chat_id, telegram_thread_id, topic_name
       FROM telegram_topics
       WHERE (integration_id = ? OR integration_id IS NULL) AND pyrus_task_id = ? AND telegram_chat_id = ?
       ORDER BY integration_id IS NULL ASC, id DESC
       LIMIT 1`,
      [integrationId, pyrusTaskId, telegramChatId]
    );
    const topic = rows[0] ?? null;
    if (topic) {
      await this.claimLegacyTopic(integrationId, topic.id);
    }
    return topic;
  }

  async listActive(limit: number): Promise<TelegramTopicRow[]> {
    const safeLimit = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 100, 500));
    const [rows] = await pool.execute<TelegramTopicPacket[]>(
      `SELECT id, pyrus_task_id, telegram_chat_id, telegram_thread_id, topic_name
       FROM telegram_topics
       ORDER BY id DESC
       LIMIT ${safeLimit}`
    );
    return rows;
  }

  async listAllActive(integrationId: number): Promise<TelegramTopicRow[]> {
    const [rows] = await pool.execute<TelegramTopicPacket[]>(
      `SELECT id, pyrus_task_id, telegram_chat_id, telegram_thread_id, topic_name
       FROM telegram_topics
       WHERE integration_id = ? AND is_closed = 0
       ORDER BY id DESC`,
      [integrationId]
    );
    return rows;
  }

  async create(integrationId: number, pyrusTaskId: number, telegramChatId: string, telegramThreadId: number, topicName: string): Promise<void> {
    await pool.execute(
      `INSERT INTO telegram_topics (integration_id, pyrus_task_id, telegram_chat_id, telegram_thread_id, topic_name, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         integration_id = COALESCE(integration_id, VALUES(integration_id)),
         telegram_thread_id = VALUES(telegram_thread_id),
         topic_name = VALUES(topic_name)`,
      [integrationId, pyrusTaskId, telegramChatId, telegramThreadId, topicName]
    );
  }

  async markClosed(integrationId: number, pyrusTaskId: number, telegramChatId: string): Promise<void> {
    await pool.execute(
      `UPDATE telegram_topics
       SET is_closed = 1, updated_at = NOW()
       WHERE integration_id = ? AND pyrus_task_id = ? AND telegram_chat_id = ?`,
      [integrationId, pyrusTaskId, telegramChatId]
    );
  }

  private async claimLegacyTopic(integrationId: number, topicRowId: number): Promise<void> {
    await pool.execute(
      'UPDATE telegram_topics SET integration_id = ? WHERE id = ? AND integration_id IS NULL',
      [integrationId, topicRowId]
    );
  }
}
