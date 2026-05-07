export type StaleThresholdUnit = 'minutes' | 'hours' | 'days';

export type TopicIconMatchType = 'user' | 'role' | 'form' | 'field';

export interface TopicIconRuleInput {
  matchType: TopicIconMatchType;
  pyrusEntityId: number;
  matchFieldChoiceId: number | null;
  name: string | null;
  iconColor: number | null;
  iconCustomEmojiId: string | null;
  sortOrder: number;
  isEnabled: boolean;
}

export interface StaleReplyRuleInput {
  id?: number;
  thresholdAmount: number;
  thresholdUnit: StaleThresholdUnit;
  isEnabled: boolean;
  responders: Array<{
    responderType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
  }>;
}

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
  staleAlerts: {
    topicName: string;
    iconColor: number | null;
    iconCustomEmojiId: string | null;
  };
  watchRules: Array<{
    ruleType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
  }>;
  staleReplyRules: StaleReplyRuleInput[];
  topicIconRules: TopicIconRuleInput[];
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
  staleAlerts?: {
    topicName?: string;
    iconColor?: number | null;
    iconCustomEmojiId?: string | null;
  };
  watchRules?: Array<{
    ruleType: 'user' | 'role' | 'form';
    pyrusEntityId: number;
    name: string | null;
    isEnabled: boolean;
  }>;
  staleReplyRules?: StaleReplyRuleInput[];
  topicIconRules?: TopicIconRuleInput[];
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
  stale_alerts_topic_name: string;
  stale_alerts_thread_id: number | null;
  stale_alerts_icon_color: number | null;
  stale_alerts_icon_custom_emoji_id: string | null;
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

export interface IntegrationTopicIconRulePublicRow {
  id: number;
  integration_id: number;
  match_type: TopicIconMatchType;
  pyrus_entity_id: number;
  match_field_choice_id: number | null;
  name: string | null;
  icon_color: number | null;
  icon_custom_emoji_id: string | null;
  sort_order: number;
  is_enabled: boolean | number;
}

export interface IntegrationStaleReplyRulePublicRow {
  id: number;
  integration_id: number;
  threshold_amount: number;
  threshold_unit: StaleThresholdUnit;
  is_enabled: boolean | number;
  responders: Array<{
    id: number;
    responder_type: 'user' | 'role' | 'form';
    pyrus_entity_id: number;
    name: string | null;
  }>;
}

export interface IntegrationAdminView extends IntegrationPublicRow {
  watch_rules: IntegrationWatchRulePublicRow[];
  stale_reply_rules: IntegrationStaleReplyRulePublicRow[];
  topic_icon_rules: IntegrationTopicIconRulePublicRow[];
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
  staleAlerts: {
    topicName: string;
    threadId: number | null;
    iconColor: number | null;
    iconCustomEmojiId: string | null;
  };
}
