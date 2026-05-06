export interface WatchRule {
  id: number;
  rule_type: 'form' | 'user' | 'role';
  entity_id: number;
  is_enabled: boolean | number;
}

export interface TelegramTopicRow {
  id: number;
  pyrus_task_id: number;
  telegram_chat_id: string;
  telegram_thread_id: number;
  topic_name?: string;
}

export interface PyrusTaskRow {
  pyrus_task_id: number;
  last_modified_at?: Date | string | null;
}

export interface PyrusCommentRow {
  pyrus_comment_id: string;
  pyrus_task_id: number;
}

export interface SyncStateRow {
  source: string;
  cursor_value: string | null;
  last_synced_at: Date | string | null;
}
