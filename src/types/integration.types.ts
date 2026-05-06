export interface CreateIntegrationInput {
  name: string;
  pyrus: {
    login: string;
    securityKey: string;
    apiBaseUrl: string;
    taskListId: number | null;
  };
  telegram: {
    botToken: string;
    chatId: string;
    topicPrefix: string;
    disableNotification: boolean;
  };
  watchRules: Array<{
    ruleType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
  }>;
}

export interface UpdateIntegrationInput {
  name?: string;
  isEnabled?: boolean;
  pyrus?: {
    login?: string;
    securityKey?: string;
    apiBaseUrl?: string;
    taskListId?: number | null;
  };
  telegram?: {
    botToken?: string;
    chatId?: string;
    topicPrefix?: string;
    disableNotification?: boolean;
  };
  watchRules?: Array<{
    ruleType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
    isEnabled: boolean;
  }>;
}

export interface IntegrationPublicRow {
  id: number;
  name: string;
  pyrus_login: string;
  pyrus_api_base_url: string;
  pyrus_task_list_id: number | null;
  telegram_chat_id: string;
  telegram_topic_prefix: string;
  telegram_disable_notification: boolean | number;
  is_enabled: boolean | number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface IntegrationWatchRulePublicRow {
  id: number;
  integration_id: number;
  rule_type: 'user' | 'role' | 'form';
  pyrus_entity_id: number;
  name: string | null;
  is_enabled: boolean | number;
}

export interface IntegrationAdminView extends IntegrationPublicRow {
  watch_rules: IntegrationWatchRulePublicRow[];
}

export interface IntegrationSyncConfig {
  id: number;
  name: string;
  pyrus: {
    login: string;
    securityKey: string;
    apiBaseUrl: string;
    taskListId: number | null;
  };
  telegram: {
    botToken: string;
    chatId: string;
    topicPrefix: string;
    disableNotification: boolean;
  };
}
