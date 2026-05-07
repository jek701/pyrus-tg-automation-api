import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import {
  CreateIntegrationInput,
  IntegrationAdminView,
  IntegrationPublicRow,
  IntegrationStaleReplyRulePublicRow,
  IntegrationSyncConfig,
  IntegrationTopicIconRulePublicRow,
  IntegrationWatchRulePublicRow,
  StaleReplyRuleInput,
  TopicIconRuleInput,
  UpdateIntegrationInput
} from '../../types/integration.types.js';
import { decryptSecret, encryptSecret } from '../../utils/encryption.js';

interface IntegrationPublicPacket extends RowDataPacket, IntegrationPublicRow {}
interface IntegrationWatchRulePacket extends RowDataPacket, IntegrationWatchRulePublicRow {}
interface IntegrationStaleRulePacket extends RowDataPacket {
  id: number;
  integration_id: number;
  threshold_amount: number;
  threshold_unit: 'minutes' | 'hours' | 'days';
  is_enabled: boolean | number;
}
interface IntegrationStaleResponderPacket extends RowDataPacket {
  id: number;
  rule_id: number;
  responder_type: 'user' | 'role' | 'form';
  pyrus_entity_id: number;
  name: string | null;
}
interface IntegrationTopicIconRulePacket extends RowDataPacket, IntegrationTopicIconRulePublicRow {}
interface IntegrationSecretPacket extends RowDataPacket {
  id: number;
  name: string;
  pyrus_login: string;
  pyrus_security_key_encrypted: string;
  pyrus_api_base_url: string;
  pyrus_task_list_id: number | null;
  telegram_bot_token_encrypted: string;
  telegram_chat_id: string;
  telegram_topic_prefix: string;
  telegram_disable_notification: boolean | number;
  stale_alerts_topic_name: string;
  stale_alerts_thread_id: number | null;
  stale_alerts_icon_color: number | null;
  stale_alerts_icon_custom_emoji_id: string | null;
}

export class IntegrationsRepository {
  async listEnabledForSync(): Promise<IntegrationSyncConfig[]> {
    const [rows] = await pool.execute<IntegrationSecretPacket[]>(
      `SELECT id, name, pyrus_login, pyrus_security_key_encrypted, pyrus_api_base_url, pyrus_task_list_id,
              telegram_bot_token_encrypted, telegram_chat_id, telegram_topic_prefix, telegram_disable_notification,
              stale_alerts_topic_name, stale_alerts_thread_id,
              stale_alerts_icon_color, stale_alerts_icon_custom_emoji_id
       FROM integration_accounts
       WHERE is_enabled = 1
       ORDER BY id ASC`
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      pyrus: {
        login: row.pyrus_login,
        securityKey: decryptSecret(row.pyrus_security_key_encrypted),
        apiBaseUrl: row.pyrus_api_base_url,
        taskListId: row.pyrus_task_list_id
      },
      telegram: {
        botToken: decryptSecret(row.telegram_bot_token_encrypted),
        chatId: row.telegram_chat_id,
        topicPrefix: row.telegram_topic_prefix,
        disableNotification: Boolean(row.telegram_disable_notification)
      },
      staleAlerts: {
        topicName: row.stale_alerts_topic_name,
        threadId: row.stale_alerts_thread_id,
        iconColor: row.stale_alerts_icon_color === null ? null : Number(row.stale_alerts_icon_color),
        iconCustomEmojiId: row.stale_alerts_icon_custom_emoji_id
      }
    }));
  }

  async setStaleAlertsThreadId(integrationId: number, threadId: number | null): Promise<void> {
    await pool.execute(
      'UPDATE integration_accounts SET stale_alerts_thread_id = ? WHERE id = ?',
      [threadId, integrationId]
    );
  }

  async list(input: { search?: string; limit: number; offset: number }): Promise<{ items: IntegrationAdminView[]; total: number }> {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (input.search) {
      where.push('(name LIKE ? OR pyrus_login LIKE ? OR telegram_chat_id LIKE ?)');
      const search = `%${input.search}%`;
      params.push(search, search, search);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await pool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM integration_accounts ${whereSql}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);

    const safeLimit = Math.max(1, Math.min(input.limit, 200));
    const safeOffset = Math.max(0, input.offset);
    const [rows] = await pool.execute<IntegrationPublicPacket[]>(
      `SELECT ${this.publicColumns()}
       FROM integration_accounts
       ${whereSql}
       ORDER BY id DESC
       LIMIT ${safeLimit} OFFSET ${safeOffset}`,
      params
    );

    return { items: await this.attachWatchRules(rows), total };
  }

  async create(input: CreateIntegrationInput): Promise<IntegrationPublicRow> {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [result] = await connection.execute<ResultSetHeader>(
        `INSERT INTO integration_accounts
         (name, pyrus_login, pyrus_security_key_encrypted, pyrus_api_base_url, pyrus_task_list_id,
          telegram_bot_token_encrypted, telegram_chat_id, telegram_topic_prefix, telegram_disable_notification,
          stale_alerts_topic_name, stale_alerts_icon_color, stale_alerts_icon_custom_emoji_id,
          is_enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NOW(), NOW())`,
        [
          input.name,
          input.pyrus.login,
          encryptSecret(input.pyrus.securityKey),
          input.pyrus.apiBaseUrl,
          input.pyrus.taskListId,
          encryptSecret(input.telegram.botToken),
          input.telegram.chatId,
          input.telegram.topicPrefix,
          input.telegram.disableNotification ? 1 : 0,
          input.staleAlerts.topicName,
          input.staleAlerts.iconColor,
          input.staleAlerts.iconCustomEmojiId
        ]
      );

      const integrationId = result.insertId;

      await this.replaceWatchRules(integrationId, input.watchRules.map((rule) => ({ ...rule, isEnabled: true })), connection);
      await this.replaceStaleReplyRules(integrationId, input.staleReplyRules, connection);
      await this.replaceTopicIconRules(integrationId, input.topicIconRules, connection);

      await connection.commit();

      const created = await this.findPublicById(integrationId);
      if (!created) throw new Error('Created integration was not found');
      return created;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async findPublicById(id: number): Promise<IntegrationPublicRow | null> {
    const [rows] = await pool.execute<IntegrationPublicPacket[]>(
      `SELECT ${this.publicColumns()}
       FROM integration_accounts
       WHERE id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  }

  async findAdminViewById(id: number): Promise<IntegrationAdminView | null> {
    const row = await this.findPublicById(id);
    if (!row) return null;
    const [view] = await this.attachWatchRules([row]);
    return view ?? null;
  }

  async update(id: number, input: UpdateIntegrationInput): Promise<IntegrationAdminView | null> {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const updates: string[] = [];
      const params: Array<string | number | null> = [];

      if (input.name !== undefined) {
        updates.push('name = ?');
        params.push(input.name);
      }
      if (input.isEnabled !== undefined) {
        updates.push('is_enabled = ?');
        params.push(input.isEnabled ? 1 : 0);
      }
      if (input.pyrus?.login !== undefined) {
        updates.push('pyrus_login = ?');
        params.push(input.pyrus.login);
      }
      if (input.pyrus?.securityKey !== undefined) {
        updates.push('pyrus_security_key_encrypted = ?');
        params.push(encryptSecret(input.pyrus.securityKey));
      }
      if (input.pyrus?.apiBaseUrl !== undefined) {
        updates.push('pyrus_api_base_url = ?');
        params.push(input.pyrus.apiBaseUrl);
      }
      if (input.pyrus && Object.hasOwn(input.pyrus, 'taskListId')) {
        updates.push('pyrus_task_list_id = ?');
        params.push(input.pyrus.taskListId ?? null);
      }
      if (input.telegram?.botToken !== undefined) {
        updates.push('telegram_bot_token_encrypted = ?');
        params.push(encryptSecret(input.telegram.botToken));
      }
      if (input.telegram?.chatId !== undefined) {
        updates.push('telegram_chat_id = ?');
        params.push(input.telegram.chatId);
      }
      if (input.telegram?.topicPrefix !== undefined) {
        updates.push('telegram_topic_prefix = ?');
        params.push(input.telegram.topicPrefix);
      }
      if (input.telegram?.disableNotification !== undefined) {
        updates.push('telegram_disable_notification = ?');
        params.push(input.telegram.disableNotification ? 1 : 0);
      }
      let staleTopicNeedsRecreate = false;
      if (input.staleAlerts?.topicName !== undefined) {
        updates.push('stale_alerts_topic_name = ?');
        params.push(input.staleAlerts.topicName);
        staleTopicNeedsRecreate = true;
      }
      if (input.staleAlerts && Object.hasOwn(input.staleAlerts, 'iconColor')) {
        updates.push('stale_alerts_icon_color = ?');
        params.push(input.staleAlerts.iconColor ?? null);
        staleTopicNeedsRecreate = true;
      }
      if (input.staleAlerts && Object.hasOwn(input.staleAlerts, 'iconCustomEmojiId')) {
        updates.push('stale_alerts_icon_custom_emoji_id = ?');
        params.push(input.staleAlerts.iconCustomEmojiId ?? null);
        staleTopicNeedsRecreate = true;
      }
      if (staleTopicNeedsRecreate) {
        updates.push('stale_alerts_thread_id = NULL');
      }

      if (updates.length > 0) {
        params.push(id);
        await connection.execute(
          `UPDATE integration_accounts SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`,
          params
        );
      }

      if (input.watchRules) {
        await this.replaceWatchRules(id, input.watchRules, connection);
      }

      if (input.staleReplyRules) {
        await this.replaceStaleReplyRules(id, input.staleReplyRules, connection);
      }

      if (input.topicIconRules) {
        await this.replaceTopicIconRules(id, input.topicIconRules, connection);
      }

      await connection.commit();
      return await this.findAdminViewById(id);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async delete(id: number): Promise<boolean> {
    const [result] = await pool.execute<ResultSetHeader>('DELETE FROM integration_accounts WHERE id = ?', [id]);
    return result.affectedRows > 0;
  }

  private async attachWatchRules(rows: IntegrationPublicRow[]): Promise<IntegrationAdminView[]> {
    if (rows.length === 0) return [];

    const ids = rows.map((row) => row.id);
    const placeholders = ids.map(() => '?').join(',');
    const [watchRules] = await pool.execute<IntegrationWatchRulePacket[]>(
      `SELECT id, integration_id, rule_type, pyrus_entity_id, name, is_enabled
       FROM integration_watch_rules
       WHERE integration_id IN (${placeholders})
       ORDER BY id ASC`,
      ids
    );

    const [staleRules] = await pool.execute<IntegrationStaleRulePacket[]>(
      `SELECT id, integration_id, threshold_amount, threshold_unit, is_enabled
       FROM integration_stale_reply_rules
       WHERE integration_id IN (${placeholders})
       ORDER BY id ASC`,
      ids
    );

    const respondersByRuleId = new Map<number, IntegrationStaleResponderPacket[]>();
    if (staleRules.length > 0) {
      const ruleIds = staleRules.map((rule) => rule.id);
      const responderPlaceholders = ruleIds.map(() => '?').join(',');
      const [responders] = await pool.execute<IntegrationStaleResponderPacket[]>(
        `SELECT id, rule_id, responder_type, pyrus_entity_id, name
         FROM integration_stale_reply_rule_responders
         WHERE rule_id IN (${responderPlaceholders})
         ORDER BY id ASC`,
        ruleIds
      );
      for (const responder of responders) {
        const list = respondersByRuleId.get(Number(responder.rule_id)) ?? [];
        list.push(responder);
        respondersByRuleId.set(Number(responder.rule_id), list);
      }
    }

    const [topicIconRules] = await pool.execute<IntegrationTopicIconRulePacket[]>(
      `SELECT id, integration_id, match_type, pyrus_entity_id, match_field_choice_id, name,
              icon_color, icon_custom_emoji_id, sort_order, is_enabled
       FROM integration_topic_icon_rules
       WHERE integration_id IN (${placeholders})
       ORDER BY sort_order ASC, id ASC`,
      ids
    );

    return rows.map((row) => ({
      ...row,
      watch_rules: watchRules.filter((rule) => Number(rule.integration_id) === Number(row.id)),
      stale_reply_rules: staleRules
        .filter((rule) => Number(rule.integration_id) === Number(row.id))
        .map<IntegrationStaleReplyRulePublicRow>((rule) => ({
          id: rule.id,
          integration_id: rule.integration_id,
          threshold_amount: rule.threshold_amount,
          threshold_unit: rule.threshold_unit,
          is_enabled: rule.is_enabled,
          responders: (respondersByRuleId.get(Number(rule.id)) ?? []).map((responder) => ({
            id: responder.id,
            responder_type: responder.responder_type,
            pyrus_entity_id: responder.pyrus_entity_id,
            name: responder.name
          }))
        })),
      topic_icon_rules: topicIconRules.filter((rule) => Number(rule.integration_id) === Number(row.id))
    }));
  }

  private async replaceWatchRules(
    integrationId: number,
    rules: Array<{ ruleType: 'user' | 'role' | 'form'; pyrusEntityId: number; name: string | null; isEnabled: boolean }>,
    executor: Pick<typeof pool, 'execute'>
  ): Promise<void> {
    await executor.execute('DELETE FROM integration_watch_rules WHERE integration_id = ?', [integrationId]);

    for (const rule of rules) {
      await executor.execute(
        `INSERT INTO integration_watch_rules
         (integration_id, rule_type, pyrus_entity_id, name, is_enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NOW(), NOW())`,
        [integrationId, rule.ruleType, rule.pyrusEntityId, rule.name, rule.isEnabled ? 1 : 0]
      );
    }
  }

  private async replaceStaleReplyRules(
    integrationId: number,
    rules: StaleReplyRuleInput[],
    executor: Pick<typeof pool, 'execute'>
  ): Promise<void> {
    const [existing] = await executor.execute<RowDataPacket[]>(
      'SELECT id FROM integration_stale_reply_rules WHERE integration_id = ?',
      [integrationId]
    );
    const existingIds = new Set(existing.map((row) => Number((row as { id: number }).id)));
    const incomingIds = new Set<number>();

    for (const rule of rules) {
      let ruleId: number;
      if (rule.id && existingIds.has(rule.id)) {
        ruleId = rule.id;
        incomingIds.add(ruleId);
        await executor.execute(
          `UPDATE integration_stale_reply_rules
           SET threshold_amount = ?, threshold_unit = ?, is_enabled = ?, updated_at = NOW()
           WHERE id = ? AND integration_id = ?`,
          [rule.thresholdAmount, rule.thresholdUnit, rule.isEnabled ? 1 : 0, ruleId, integrationId]
        );
      } else {
        const [result] = await executor.execute<ResultSetHeader>(
          `INSERT INTO integration_stale_reply_rules
           (integration_id, threshold_amount, threshold_unit, is_enabled, created_at, updated_at)
           VALUES (?, ?, ?, ?, NOW(), NOW())`,
          [integrationId, rule.thresholdAmount, rule.thresholdUnit, rule.isEnabled ? 1 : 0]
        );
        ruleId = result.insertId;
      }

      await executor.execute('DELETE FROM integration_stale_reply_rule_responders WHERE rule_id = ?', [ruleId]);
      for (const responder of rule.responders) {
        await executor.execute(
          `INSERT INTO integration_stale_reply_rule_responders
           (rule_id, responder_type, pyrus_entity_id, name, created_at)
           VALUES (?, ?, ?, ?, NOW())`,
          [ruleId, responder.responderType, responder.pyrusEntityId, responder.name]
        );
      }
    }

    const toDelete = [...existingIds].filter((id) => !incomingIds.has(id));
    if (toDelete.length > 0) {
      const placeholders = toDelete.map(() => '?').join(',');
      await executor.execute(
        `DELETE FROM integration_stale_reply_rules WHERE integration_id = ? AND id IN (${placeholders})`,
        [integrationId, ...toDelete]
      );
    }
  }

  private async replaceTopicIconRules(
    integrationId: number,
    rules: TopicIconRuleInput[],
    executor: Pick<typeof pool, 'execute'>
  ): Promise<void> {
    await executor.execute('DELETE FROM integration_topic_icon_rules WHERE integration_id = ?', [integrationId]);

    for (const rule of rules) {
      await executor.execute(
        `INSERT INTO integration_topic_icon_rules
         (integration_id, match_type, pyrus_entity_id, match_field_choice_id, name, icon_color, icon_custom_emoji_id,
          sort_order, is_enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
        [
          integrationId,
          rule.matchType,
          rule.pyrusEntityId,
          rule.matchFieldChoiceId,
          rule.name,
          rule.iconColor,
          rule.iconCustomEmojiId,
          rule.sortOrder,
          rule.isEnabled ? 1 : 0
        ]
      );
    }
  }

  private publicColumns(): string {
    return `id, name, pyrus_login, pyrus_api_base_url, pyrus_task_list_id,
            telegram_chat_id, telegram_topic_prefix, telegram_disable_notification,
            stale_alerts_topic_name, stale_alerts_thread_id,
            stale_alerts_icon_color, stale_alerts_icon_custom_emoji_id,
            is_enabled, created_at, updated_at`;
  }
}
