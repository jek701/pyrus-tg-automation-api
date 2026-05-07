import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';

export type TopicIconMatchType = 'user' | 'role' | 'form' | 'field';

export interface TopicIconRuleRecord {
  id: number;
  integrationId: number;
  matchType: TopicIconMatchType;
  pyrusEntityId: number;
  matchFieldChoiceId: number | null;
  name: string | null;
  iconColor: number | null;
  iconCustomEmojiId: string | null;
  sortOrder: number;
}

interface TopicIconRulePacket extends RowDataPacket {
  id: number;
  integration_id: number;
  match_type: TopicIconMatchType;
  pyrus_entity_id: number;
  match_field_choice_id: number | null;
  name: string | null;
  icon_color: number | null;
  icon_custom_emoji_id: string | null;
  sort_order: number;
}

export class TopicIconRulesRepository {
  async listEnabledForIntegration(integrationId: number): Promise<TopicIconRuleRecord[]> {
    const [rows] = await pool.execute<TopicIconRulePacket[]>(
      `SELECT id, integration_id, match_type, pyrus_entity_id, match_field_choice_id, name,
              icon_color, icon_custom_emoji_id, sort_order
       FROM integration_topic_icon_rules
       WHERE integration_id = ? AND is_enabled = 1
       ORDER BY sort_order ASC, id ASC`,
      [integrationId]
    );
    return rows.map((row) => ({
      id: row.id,
      integrationId: row.integration_id,
      matchType: row.match_type,
      pyrusEntityId: Number(row.pyrus_entity_id),
      matchFieldChoiceId: row.match_field_choice_id === null ? null : Number(row.match_field_choice_id),
      name: row.name,
      iconColor: row.icon_color === null ? null : Number(row.icon_color),
      iconCustomEmojiId: row.icon_custom_emoji_id,
      sortOrder: row.sort_order
    }));
  }
}
