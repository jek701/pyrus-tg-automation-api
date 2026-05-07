import { pool } from './pool.js';

export async function ensureApplicationTables(): Promise<void> {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_accounts (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      pyrus_login VARCHAR(255) NOT NULL,
      pyrus_security_key_encrypted TEXT NOT NULL,
      pyrus_api_base_url VARCHAR(512) NOT NULL DEFAULT 'https://api.pyrus.com/v4',
      pyrus_task_list_id BIGINT NULL,
      telegram_bot_token_encrypted TEXT NOT NULL,
      telegram_chat_id VARCHAR(64) NOT NULL,
      telegram_topic_prefix VARCHAR(64) NOT NULL DEFAULT 'Pyrus',
      telegram_disable_notification BOOLEAN NOT NULL DEFAULT FALSE,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_integration_chat (telegram_chat_id),
      INDEX idx_integration_enabled (is_enabled)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_watch_rules (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      integration_id BIGINT UNSIGNED NOT NULL,
      rule_type ENUM('user', 'role', 'form') NOT NULL,
      pyrus_entity_id BIGINT NOT NULL,
      name VARCHAR(255) NULL,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_integration_watch_rule (integration_id, rule_type, pyrus_entity_id),
      CONSTRAINT fk_integration_watch_rules_account
        FOREIGN KEY (integration_id)
        REFERENCES integration_accounts(id)
        ON DELETE CASCADE,
      INDEX idx_integration_watch_rules_enabled (integration_id, is_enabled),
      INDEX idx_integration_watch_rules_type_entity (rule_type, pyrus_entity_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_stale_reply_rules (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      integration_id BIGINT UNSIGNED NOT NULL,
      threshold_amount INT NOT NULL,
      threshold_unit ENUM('minutes','hours','days') NOT NULL,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_stale_rules_integration
        FOREIGN KEY (integration_id)
        REFERENCES integration_accounts(id)
        ON DELETE CASCADE,
      INDEX idx_stale_rules_integration_enabled (integration_id, is_enabled)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_stale_reply_rule_responders (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      rule_id BIGINT UNSIGNED NOT NULL,
      responder_type ENUM('user','role','form') NOT NULL,
      pyrus_entity_id BIGINT NOT NULL,
      name VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_stale_responders_rule
        FOREIGN KEY (rule_id)
        REFERENCES integration_stale_reply_rules(id)
        ON DELETE CASCADE,
      UNIQUE KEY uniq_stale_responder (rule_id, responder_type, pyrus_entity_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_stale_alerts_sent (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      integration_id BIGINT UNSIGNED NOT NULL,
      rule_id BIGINT UNSIGNED NOT NULL,
      pyrus_task_id BIGINT NOT NULL,
      reference_at TIMESTAMP NOT NULL,
      alerted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_stale_alert_integration
        FOREIGN KEY (integration_id)
        REFERENCES integration_accounts(id)
        ON DELETE CASCADE,
      CONSTRAINT fk_stale_alert_rule
        FOREIGN KEY (rule_id)
        REFERENCES integration_stale_reply_rules(id)
        ON DELETE CASCADE,
      UNIQUE KEY uniq_stale_alert (integration_id, rule_id, pyrus_task_id),
      INDEX idx_stale_alerts_integration (integration_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await addColumnIfMissing(
    'integration_accounts',
    'stale_alerts_topic_name',
    "VARCHAR(128) NOT NULL DEFAULT 'Не отвеченные задачи'"
  );
  await addColumnIfMissing('integration_accounts', 'stale_alerts_thread_id', 'BIGINT NULL');
  await addColumnIfMissing('integration_accounts', 'stale_alerts_icon_color', 'INT NULL');
  await addColumnIfMissing('integration_accounts', 'stale_alerts_icon_custom_emoji_id', 'VARCHAR(64) NULL');
  await addColumnIfMissing('integration_stale_alerts_sent', 'last_step', 'INT NOT NULL DEFAULT 0');

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS integration_topic_icon_rules (
      id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
      integration_id BIGINT UNSIGNED NOT NULL,
      match_type ENUM('user','role','form') NOT NULL,
      pyrus_entity_id BIGINT NOT NULL,
      name VARCHAR(255) NULL,
      icon_color INT NULL,
      icon_custom_emoji_id VARCHAR(64) NULL,
      sort_order INT NOT NULL DEFAULT 0,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_topic_icon_rules_integration
        FOREIGN KEY (integration_id)
        REFERENCES integration_accounts(id)
        ON DELETE CASCADE,
      INDEX idx_topic_icon_rules_integration_enabled (integration_id, is_enabled, sort_order),
      INDEX idx_topic_icon_rules_match (match_type, pyrus_entity_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await ensureColumnDefinition(
    'integration_topic_icon_rules',
    'match_type',
    "enum('user','role','form','field')",
    "ENUM('user','role','form','field') NOT NULL"
  );
  await addColumnIfMissing('integration_topic_icon_rules', 'match_field_choice_id', 'BIGINT NULL');

  await ensureTenantColumns();
}

async function ensureColumnDefinition(
  tableName: string,
  columnName: string,
  expectedTypePrefix: string,
  fullDefinition: string
): Promise<void> {
  const [rows] = await pool.execute<Array<{ column_type: string } & import('mysql2').RowDataPacket>>(
    `SELECT COLUMN_TYPE AS column_type
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [tableName, columnName]
  );
  const current = rows[0]?.column_type?.toLowerCase() ?? '';
  if (current.startsWith(expectedTypePrefix.toLowerCase())) return;
  await pool.execute(`ALTER TABLE \`${tableName}\` MODIFY COLUMN \`${columnName}\` ${fullDefinition}`);
}

async function ensureTenantColumns(): Promise<void> {
  for (const table of ['pyrus_tasks', 'telegram_topics', 'pyrus_comments', 'telegram_messages', 'attachments', 'retry_queue', 'sync_logs']) {
    await addColumnIfMissing(table, 'integration_id', 'BIGINT UNSIGNED NULL');
    await addIndexIfMissing(table, `idx_${table}_integration_id`, ['integration_id']);
  }

  await addIndexIfMissing('pyrus_tasks', 'idx_pyrus_tasks_task_id_plain', ['pyrus_task_id']);
  await addIndexIfMissing('pyrus_comments', 'idx_pyrus_comments_comment_id_plain', ['pyrus_comment_id']);

  await addUniqueIndexIfMissing('pyrus_tasks', 'uniq_integration_pyrus_task', ['integration_id', 'pyrus_task_id']);

  await addUniqueIndexIfMissing('telegram_topics', 'uniq_integration_task_chat', ['integration_id', 'pyrus_task_id', 'telegram_chat_id']);
  await addUniqueIndexIfMissing('telegram_topics', 'uniq_integration_chat_thread', ['integration_id', 'telegram_chat_id', 'telegram_thread_id']);

  await addUniqueIndexIfMissing('pyrus_comments', 'uniq_integration_pyrus_comment', ['integration_id', 'pyrus_comment_id']);

  await addUniqueIndexIfMissing('telegram_messages', 'uniq_integration_tg_message', ['integration_id', 'telegram_chat_id', 'telegram_message_id']);
  await addUniqueIndexIfMissing('telegram_messages', 'uniq_integration_comment_direction', ['integration_id', 'pyrus_comment_id', 'direction']);

  await backfillTenantIds();
}

async function backfillTenantIds(): Promise<void> {
  await pool.execute(`
    UPDATE telegram_topics tt
    JOIN integration_accounts ia ON tt.telegram_chat_id = ia.telegram_chat_id
    SET tt.integration_id = ia.id
    WHERE tt.integration_id IS NULL
  `);

  await pool.execute(`
    UPDATE pyrus_tasks pt
    JOIN telegram_topics tt ON pt.pyrus_task_id = tt.pyrus_task_id
    SET pt.integration_id = tt.integration_id
    WHERE pt.integration_id IS NULL AND tt.integration_id IS NOT NULL
  `);

  await pool.execute(`
    UPDATE pyrus_comments pc
    JOIN pyrus_tasks pt ON pc.pyrus_task_id = pt.pyrus_task_id
    SET pc.integration_id = pt.integration_id
    WHERE pc.integration_id IS NULL AND pt.integration_id IS NOT NULL
  `);

  await pool.execute(`
    UPDATE telegram_messages tm
    JOIN telegram_topics tt
      ON tm.telegram_chat_id = tt.telegram_chat_id
     AND tm.telegram_thread_id = tt.telegram_thread_id
    SET tm.integration_id = tt.integration_id
    WHERE tm.integration_id IS NULL AND tt.integration_id IS NOT NULL
  `);

  await pool.execute(`
    UPDATE attachments a
    JOIN pyrus_tasks pt ON a.pyrus_task_id = pt.pyrus_task_id
    SET a.integration_id = pt.integration_id
    WHERE a.integration_id IS NULL AND pt.integration_id IS NOT NULL
  `);
}

async function addColumnIfMissing(tableName: string, columnName: string, definition: string): Promise<void> {
  const [rows] = await pool.execute<Array<{ count: number } & import('mysql2').RowDataPacket>>(
    `SELECT COUNT(*) AS count
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [tableName, columnName]
  );
  if (Number(rows[0]?.count ?? 0) > 0) return;
  await pool.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
}

async function addIndexIfMissing(tableName: string, indexName: string, columns: string[]): Promise<void> {
  if (await indexExists(tableName, indexName)) return;
  await pool.execute(`ALTER TABLE \`${tableName}\` ADD INDEX \`${indexName}\` (${columns.map((column) => `\`${column}\``).join(', ')})`);
}

async function addUniqueIndexIfMissing(tableName: string, indexName: string, columns: string[]): Promise<void> {
  if (await indexExists(tableName, indexName)) return;
  await pool.execute(`ALTER TABLE \`${tableName}\` ADD UNIQUE KEY \`${indexName}\` (${columns.map((column) => `\`${column}\``).join(', ')})`);
}

async function indexExists(tableName: string, indexName: string): Promise<boolean> {
  const [rows] = await pool.execute<Array<{ count: number } & import('mysql2').RowDataPacket>>(
    `SELECT COUNT(*) AS count
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
    [tableName, indexName]
  );
  return Number(rows[0]?.count ?? 0) > 0;
}
