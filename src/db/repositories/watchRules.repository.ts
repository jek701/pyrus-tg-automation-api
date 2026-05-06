import { RowDataPacket } from 'mysql2';
import { pool } from '../pool.js';
import { WatchRule } from '../../types/db.types.js';

interface WatchRulePacket extends RowDataPacket {
  id: number;
  rule_type: 'form' | 'user' | 'role';
  entity_id: number;
  is_enabled: boolean | number;
}

export class WatchRulesRepository {
  async listEnabled(integrationId: number): Promise<WatchRule[]> {
    const [rows] = await pool.execute<WatchRulePacket[]>(
      `SELECT id, rule_type, pyrus_entity_id AS entity_id, is_enabled
       FROM integration_watch_rules
       WHERE integration_id = ? AND is_enabled = 1`,
      [integrationId]
    );
    return rows;
  }

  async findUsersInRole(roleId: number): Promise<number[]> {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT pyrus_user_id FROM pyrus_role_members WHERE pyrus_role_id = ?',
      [roleId]
    );
    return rows
      .map((row) => Number(row.pyrus_user_id))
      .filter((id) => Number.isInteger(id));
  }
}
