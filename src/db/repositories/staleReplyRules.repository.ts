import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { StaleThresholdUnit } from '../../types/integration.types.js';

export interface StaleReplyRuleRecord {
  id: number;
  integrationId: number;
  thresholdAmount: number;
  thresholdUnit: StaleThresholdUnit;
  isEnabled: boolean;
  responders: Array<{
    id: number;
    responderType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
  }>;
}

interface RulePacket extends RowDataPacket {
  id: number;
  integration_id: number;
  threshold_amount: number;
  threshold_unit: StaleThresholdUnit;
  is_enabled: number | boolean;
}

interface ResponderPacket extends RowDataPacket {
  id: number;
  rule_id: number;
  responder_type: 'user' | 'role' | 'form';
  pyrus_entity_id: number;
  name: string | null;
}

interface AlertPacket extends RowDataPacket {
  id: number;
  integration_id: number;
  rule_id: number;
  pyrus_task_id: number;
  reference_at: Date | string;
  alerted_at: Date | string;
  last_step: number;
}

export class StaleReplyRulesRepository {
  async listEnabledForIntegration(integrationId: number): Promise<StaleReplyRuleRecord[]> {
    const [rules] = await pool.execute<RulePacket[]>(
      `SELECT id, integration_id, threshold_amount, threshold_unit, is_enabled
       FROM integration_stale_reply_rules
       WHERE integration_id = ? AND is_enabled = 1
       ORDER BY id ASC`,
      [integrationId]
    );

    if (rules.length === 0) return [];

    const ruleIds = rules.map((rule) => rule.id);
    const placeholders = ruleIds.map(() => '?').join(',');
    const [responders] = await pool.execute<ResponderPacket[]>(
      `SELECT id, rule_id, responder_type, pyrus_entity_id, name
       FROM integration_stale_reply_rule_responders
       WHERE rule_id IN (${placeholders})
       ORDER BY id ASC`,
      ruleIds
    );

    return rules.map((rule) => ({
      id: rule.id,
      integrationId: rule.integration_id,
      thresholdAmount: rule.threshold_amount,
      thresholdUnit: rule.threshold_unit,
      isEnabled: Boolean(rule.is_enabled),
      responders: responders
        .filter((responder) => Number(responder.rule_id) === Number(rule.id))
        .map((responder) => ({
          id: responder.id,
          responderType: responder.responder_type,
          pyrusEntityId: responder.pyrus_entity_id,
          name: responder.name
        }))
    }));
  }

  async findAlert(integrationId: number, ruleId: number, pyrusTaskId: number): Promise<{
    referenceAt: Date | string;
    alertedAt: Date | string;
    lastStep: number;
  } | null> {
    const [rows] = await pool.execute<AlertPacket[]>(
      `SELECT id, integration_id, rule_id, pyrus_task_id, reference_at, alerted_at, last_step
       FROM integration_stale_alerts_sent
       WHERE integration_id = ? AND rule_id = ? AND pyrus_task_id = ?
       LIMIT 1`,
      [integrationId, ruleId, pyrusTaskId]
    );
    if (!rows[0]) return null;
    return { referenceAt: rows[0].reference_at, alertedAt: rows[0].alerted_at, lastStep: Number(rows[0].last_step) };
  }

  async upsertAlert(
    integrationId: number,
    ruleId: number,
    pyrusTaskId: number,
    referenceAt: string,
    step: number
  ): Promise<void> {
    await pool.execute(
      `INSERT INTO integration_stale_alerts_sent
       (integration_id, rule_id, pyrus_task_id, reference_at, alerted_at, last_step)
       VALUES (?, ?, ?, ?, NOW(), ?)
       ON DUPLICATE KEY UPDATE
         reference_at = VALUES(reference_at),
         alerted_at = NOW(),
         last_step = VALUES(last_step)`,
      [integrationId, ruleId, pyrusTaskId, referenceAt, step]
    );
  }
}
