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

  await ensureTenantColumns();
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
