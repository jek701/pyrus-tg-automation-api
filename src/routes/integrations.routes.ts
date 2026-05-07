import { Router } from 'express';
import { z } from 'zod';
import { IntegrationsRepository } from '../db/repositories/integrations.repository.js';
import { PyrusTasksRepository } from '../db/repositories/pyrusTasks.repository.js';
import { TelegramTopicsRepository } from '../db/repositories/telegramTopics.repository.js';
import { requireAdminAuth } from '../middleware/adminAuth.js';
import { IntegrationAdminView, UpdateIntegrationInput } from '../types/integration.types.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';

const watchRuleSchema = z.object({
  rule_type: z.enum(['user', 'role', 'form']),
  pyrus_entity_id: z.number().int().positive(),
  name: z.string().trim().max(255).nullable().optional(),
  is_enabled: z.boolean().default(true)
});

const staleResponderSchema = z.object({
  responder_type: z.enum(['user', 'role', 'form']),
  pyrus_entity_id: z.number().int().positive(),
  name: z.string().trim().max(255).nullable().optional()
});

const staleReplyRuleSchema = z.object({
  id: z.number().int().positive().optional(),
  threshold_amount: z.number().int().positive(),
  threshold_unit: z.enum(['minutes', 'hours', 'days']),
  is_enabled: z.boolean().default(true),
  responders: z.array(staleResponderSchema).min(1)
});

const ALLOWED_TOPIC_ICON_COLORS = new Set([7322096, 16766590, 13338331, 9367192, 16749490, 16478047]);

const staleAlertsSchema = z
  .object({
    topic_name: z.string().trim().min(1).max(128).default('Not answered tasks'),
    icon_color: z.number().int().nullable().optional(),
    icon_custom_emoji_id: z.string().trim().max(64).nullable().optional()
  })
  .superRefine((value, ctx) => {
    if (typeof value.icon_color === 'number' && !ALLOWED_TOPIC_ICON_COLORS.has(value.icon_color)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icon_color'], message: 'Unsupported color' });
    }
  });

const topicIconRuleSchema = z
  .object({
    match_type: z.enum(['user', 'role', 'form', 'field']),
    pyrus_entity_id: z.number().int().positive(),
    match_field_choice_id: z.number().int().positive().nullable().optional(),
    name: z.string().trim().max(255).nullable().optional(),
    icon_color: z.number().int().nullable().optional(),
    icon_custom_emoji_id: z.string().trim().max(64).nullable().optional(),
    sort_order: z.number().int().min(0).default(0),
    is_enabled: z.boolean().default(true)
  })
  .superRefine((value, ctx) => {
    const hasColor = typeof value.icon_color === 'number';
    const hasEmoji = typeof value.icon_custom_emoji_id === 'string' && value.icon_custom_emoji_id.length > 0;
    if (!hasColor && !hasEmoji) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icon_color'], message: 'Pick a color or a custom emoji' });
    }
    if (hasColor && !ALLOWED_TOPIC_ICON_COLORS.has(value.icon_color as number)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icon_color'], message: 'Unsupported color' });
    }
    if (value.match_type === 'field' && !value.match_field_choice_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['match_field_choice_id'],
        message: 'Choice ID is required for field rules'
      });
    }
  });

const createIntegrationSchema = z.object({
  name: z.string().trim().min(1).max(255),
  pyrus: z.object({
    login: z.string().trim().min(1).max(255),
    security_key: z.string().min(1),
    api_base_url: z.string().url().default('https://api.pyrus.com/v4'),
    task_list_id: z.number().int().positive().nullable().optional()
  }),
  telegram: z.object({
    bot_token: z.string().min(1),
    chat_id: z.union([z.string(), z.number()]).transform(String),
    topic_prefix: z.string().trim().min(1).max(64).default('Pyrus'),
    disable_notification: z.boolean().default(false)
  }),
  stale_alerts: staleAlertsSchema.default({ topic_name: 'Not answered tasks' }),
  watch_rules: z.array(watchRuleSchema).default([]),
  stale_reply_rules: z.array(staleReplyRuleSchema).default([]),
  topic_icon_rules: z.array(topicIconRuleSchema).default([])
});

const updateIntegrationSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  is_enabled: z.boolean().optional(),
  pyrus: z
    .object({
      login: z.string().trim().min(1).max(255).optional(),
      security_key: z.string().min(1).optional(),
      api_base_url: z.string().url().optional(),
      task_list_id: z.number().int().positive().nullable().optional()
    })
    .optional(),
  telegram: z
    .object({
      bot_token: z.string().min(1).optional(),
      chat_id: z.union([z.string(), z.number()]).transform(String).optional(),
      topic_prefix: z.string().trim().min(1).max(64).optional(),
      disable_notification: z.boolean().optional()
    })
    .optional(),
  stale_alerts: z
    .object({
      topic_name: z.string().trim().min(1).max(128).optional(),
      icon_color: z.number().int().nullable().optional(),
      icon_custom_emoji_id: z.string().trim().max(64).nullable().optional()
    })
    .superRefine((value, ctx) => {
      if (typeof value.icon_color === 'number' && !ALLOWED_TOPIC_ICON_COLORS.has(value.icon_color)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['icon_color'], message: 'Unsupported color' });
      }
    })
    .optional(),
  watch_rules: z.array(watchRuleSchema).optional(),
  stale_reply_rules: z.array(staleReplyRuleSchema).optional(),
  topic_icon_rules: z.array(topicIconRuleSchema).optional()
});

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(50),
  search: z.string().trim().max(255).optional()
});

const idParamsSchema = z.object({
  id: z.coerce.number().int().positive()
});

const createTopicMappingSchema = z.object({
  pyrus_task_id: z.number().int().positive(),
  telegram_chat_id: z.union([z.string(), z.number()]).transform(String).optional(),
  telegram_thread_id: z.number().int().positive(),
  topic_name: z.string().trim().min(1).max(128).optional(),
  task_subject: z.string().trim().max(512).nullable().optional()
});

export function createIntegrationsRouter(
  integrationsRepository = new IntegrationsRepository(),
  pyrusTasksRepository = new PyrusTasksRepository(),
  telegramTopicsRepository = new TelegramTopicsRepository()
): Router {
  const router = Router();

  router.use(requireAdminAuth);

  router.get('/integrations', async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation_error', details: parsed.error.flatten() });
      return;
    }

    const { page, limit, search } = parsed.data;
    const listInput = {
      limit,
      offset: (page - 1) * limit
    };
    const result = await integrationsRepository.list(search ? { ...listInput, search } : listInput);

    res.json({
      items: result.items.map(toAdminDto),
      pagination: {
        page,
        limit,
        total: result.total,
        pages: Math.ceil(result.total / limit)
      }
    });
  });

  router.get('/integrations/:id', async (req, res) => {
    const parsed = idParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation_error', details: parsed.error.flatten() });
      return;
    }

    const integration = await integrationsRepository.findAdminViewById(parsed.data.id);
    if (!integration) {
      res.status(404).json({ error: 'integration_not_found' });
      return;
    }

    res.json({ integration: toAdminDto(integration) });
  });

  router.post('/integrations', async (req, res) => {
    const parsed = createIntegrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation_error', details: parsed.error.flatten() });
      return;
    }

    try {
      const created = await integrationsRepository.create({
        name: parsed.data.name,
        pyrus: {
          login: parsed.data.pyrus.login,
          securityKey: parsed.data.pyrus.security_key,
          apiBaseUrl: parsed.data.pyrus.api_base_url,
          taskListId: parsed.data.pyrus.task_list_id ?? null
        },
        telegram: {
          botToken: parsed.data.telegram.bot_token,
          chatId: parsed.data.telegram.chat_id,
          topicPrefix: parsed.data.telegram.topic_prefix,
          disableNotification: parsed.data.telegram.disable_notification
        },
        staleAlerts: {
          topicName: parsed.data.stale_alerts.topic_name,
          iconColor: typeof parsed.data.stale_alerts.icon_color === 'number' ? parsed.data.stale_alerts.icon_color : null,
          iconCustomEmojiId: parsed.data.stale_alerts.icon_custom_emoji_id || null
        },
        watchRules: parsed.data.watch_rules.map((rule) => ({
          ruleType: rule.rule_type,
          pyrusEntityId: rule.pyrus_entity_id,
          name: rule.name ?? null
        })),
        staleReplyRules: parsed.data.stale_reply_rules.map((rule) => ({
          ...(rule.id ? { id: rule.id } : {}),
          thresholdAmount: rule.threshold_amount,
          thresholdUnit: rule.threshold_unit,
          isEnabled: rule.is_enabled,
          responders: rule.responders.map((responder) => ({
            responderType: responder.responder_type,
            pyrusEntityId: responder.pyrus_entity_id,
            name: responder.name ?? null
          }))
        })),
        topicIconRules: parsed.data.topic_icon_rules.map((rule, index) => ({
          matchType: rule.match_type,
          pyrusEntityId: rule.pyrus_entity_id,
          matchFieldChoiceId: rule.match_field_choice_id ?? null,
          name: rule.name ?? null,
          iconColor: typeof rule.icon_color === 'number' ? rule.icon_color : null,
          iconCustomEmojiId: rule.icon_custom_emoji_id || null,
          sortOrder: rule.sort_order ?? index,
          isEnabled: rule.is_enabled
        }))
      });

      const full = await integrationsRepository.findAdminViewById(created.id);
      res.status(201).json({
        integration: full
          ? toAdminDto(full)
          : toAdminDto({ ...created, watch_rules: [], stale_reply_rules: [], topic_icon_rules: [] })
      });
    } catch (error) {
      handleMutationError(error, res, 'failed_to_create_integration');
    }
  });

  router.patch('/integrations/:id', async (req, res) => {
    const params = idParamsSchema.safeParse(req.params);
    const body = updateIntegrationSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        error: 'validation_error',
        details: {
          params: params.success ? undefined : params.error.flatten(),
          body: body.success ? undefined : body.error.flatten()
        }
      });
      return;
    }

    try {
      const updateInput: UpdateIntegrationInput = {};
      if (body.data.name !== undefined) updateInput.name = body.data.name;
      if (body.data.is_enabled !== undefined) updateInput.isEnabled = body.data.is_enabled;
      if (body.data.pyrus) {
        const pyrus: NonNullable<UpdateIntegrationInput['pyrus']> = {};
        if (body.data.pyrus.login !== undefined) pyrus.login = body.data.pyrus.login;
        if (body.data.pyrus.security_key !== undefined) pyrus.securityKey = body.data.pyrus.security_key;
        if (body.data.pyrus.api_base_url !== undefined) pyrus.apiBaseUrl = body.data.pyrus.api_base_url;
        if (Object.hasOwn(body.data.pyrus, 'task_list_id')) pyrus.taskListId = body.data.pyrus.task_list_id ?? null;
        updateInput.pyrus = pyrus;
      }
      if (body.data.telegram) {
        const telegram: NonNullable<UpdateIntegrationInput['telegram']> = {};
        if (body.data.telegram.bot_token !== undefined) telegram.botToken = body.data.telegram.bot_token;
        if (body.data.telegram.chat_id !== undefined) telegram.chatId = body.data.telegram.chat_id;
        if (body.data.telegram.topic_prefix !== undefined) telegram.topicPrefix = body.data.telegram.topic_prefix;
        if (body.data.telegram.disable_notification !== undefined) {
          telegram.disableNotification = body.data.telegram.disable_notification;
        }
        updateInput.telegram = telegram;
      }
      if (body.data.watch_rules) {
        updateInput.watchRules = body.data.watch_rules.map((rule) => ({
          ruleType: rule.rule_type,
          pyrusEntityId: rule.pyrus_entity_id,
          name: rule.name ?? null,
          isEnabled: rule.is_enabled
        }));
      }
      if (body.data.stale_alerts) {
        const staleAlerts: NonNullable<UpdateIntegrationInput['staleAlerts']> = {};
        if (body.data.stale_alerts.topic_name !== undefined) staleAlerts.topicName = body.data.stale_alerts.topic_name;
        if (Object.hasOwn(body.data.stale_alerts, 'icon_color')) {
          staleAlerts.iconColor = typeof body.data.stale_alerts.icon_color === 'number' ? body.data.stale_alerts.icon_color : null;
        }
        if (Object.hasOwn(body.data.stale_alerts, 'icon_custom_emoji_id')) {
          staleAlerts.iconCustomEmojiId = body.data.stale_alerts.icon_custom_emoji_id || null;
        }
        if (Object.keys(staleAlerts).length > 0) updateInput.staleAlerts = staleAlerts;
      }
      if (body.data.stale_reply_rules) {
        updateInput.staleReplyRules = body.data.stale_reply_rules.map((rule) => ({
          ...(rule.id ? { id: rule.id } : {}),
          thresholdAmount: rule.threshold_amount,
          thresholdUnit: rule.threshold_unit,
          isEnabled: rule.is_enabled,
          responders: rule.responders.map((responder) => ({
            responderType: responder.responder_type,
            pyrusEntityId: responder.pyrus_entity_id,
            name: responder.name ?? null
          }))
        }));
      }
      if (body.data.topic_icon_rules) {
        updateInput.topicIconRules = body.data.topic_icon_rules.map((rule, index) => ({
          matchType: rule.match_type,
          pyrusEntityId: rule.pyrus_entity_id,
          matchFieldChoiceId: rule.match_field_choice_id ?? null,
          name: rule.name ?? null,
          iconColor: typeof rule.icon_color === 'number' ? rule.icon_color : null,
          iconCustomEmojiId: rule.icon_custom_emoji_id || null,
          sortOrder: rule.sort_order ?? index,
          isEnabled: rule.is_enabled
        }));
      }

      const updated = await integrationsRepository.update(params.data.id, {
        ...updateInput
      });

      if (!updated) {
        res.status(404).json({ error: 'integration_not_found' });
        return;
      }

      res.json({ integration: toAdminDto(updated) });
    } catch (error) {
      handleMutationError(error, res, 'failed_to_update_integration');
    }
  });

  router.delete('/integrations/:id', async (req, res) => {
    const parsed = idParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation_error', details: parsed.error.flatten() });
      return;
    }

    const deleted = await integrationsRepository.delete(parsed.data.id);
    if (!deleted) {
      res.status(404).json({ error: 'integration_not_found' });
      return;
    }

    res.status(204).send();
  });

  router.post('/integrations/:id/topic-mappings', async (req, res) => {
    const params = idParamsSchema.safeParse(req.params);
    const body = createTopicMappingSchema.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        error: 'validation_error',
        details: {
          params: params.success ? undefined : params.error.flatten(),
          body: body.success ? undefined : body.error.flatten()
        }
      });
      return;
    }

    const integration = await integrationsRepository.findAdminViewById(params.data.id);
    if (!integration) {
      res.status(404).json({ error: 'integration_not_found' });
      return;
    }

    const telegramChatId = body.data.telegram_chat_id ?? String(integration.telegram_chat_id);
    const topicName = body.data.topic_name ?? `#${body.data.pyrus_task_id}`;

    try {
      await pyrusTasksRepository.ensurePlaceholder(
        params.data.id,
        body.data.pyrus_task_id,
        body.data.task_subject ?? topicName
      );
      await telegramTopicsRepository.create(
        params.data.id,
        body.data.pyrus_task_id,
        telegramChatId,
        body.data.telegram_thread_id,
        topicName
      );

      res.status(201).json({
        topic_mapping: {
          integration_id: params.data.id,
          pyrus_task_id: body.data.pyrus_task_id,
          telegram_chat_id: telegramChatId,
          telegram_thread_id: body.data.telegram_thread_id,
          topic_name: topicName
        }
      });
    } catch (error) {
      handleMutationError(error, res, 'failed_to_create_topic_mapping');
    }
  });

  return router;
}

function toAdminDto(integration: IntegrationAdminView): Record<string, unknown> {
  return {
    id: integration.id,
    name: integration.name,
    is_enabled: Boolean(integration.is_enabled),
    pyrus: {
      login: integration.pyrus_login,
      api_base_url: integration.pyrus_api_base_url,
      task_list_id: integration.pyrus_task_list_id,
      has_security_key: true
    },
    telegram: {
      chat_id: integration.telegram_chat_id,
      topic_prefix: integration.telegram_topic_prefix,
      disable_notification: Boolean(integration.telegram_disable_notification),
      has_bot_token: true
    },
    stale_alerts: {
      topic_name: integration.stale_alerts_topic_name,
      thread_id: integration.stale_alerts_thread_id,
      icon_color: integration.stale_alerts_icon_color,
      icon_custom_emoji_id: integration.stale_alerts_icon_custom_emoji_id
    },
    watch_rules: integration.watch_rules.map((rule) => ({
      id: rule.id,
      rule_type: rule.rule_type,
      pyrus_entity_id: rule.pyrus_entity_id,
      name: rule.name,
      is_enabled: Boolean(rule.is_enabled)
    })),
    stale_reply_rules: integration.stale_reply_rules.map((rule) => ({
      id: rule.id,
      threshold_amount: rule.threshold_amount,
      threshold_unit: rule.threshold_unit,
      is_enabled: Boolean(rule.is_enabled),
      responders: rule.responders.map((responder) => ({
        id: responder.id,
        responder_type: responder.responder_type,
        pyrus_entity_id: responder.pyrus_entity_id,
        name: responder.name
      }))
    })),
    topic_icon_rules: integration.topic_icon_rules.map((rule) => ({
      id: rule.id,
      match_type: rule.match_type,
      pyrus_entity_id: rule.pyrus_entity_id,
      match_field_choice_id: rule.match_field_choice_id,
      name: rule.name,
      icon_color: rule.icon_color,
      icon_custom_emoji_id: rule.icon_custom_emoji_id,
      sort_order: rule.sort_order,
      is_enabled: Boolean(rule.is_enabled)
    })),
    created_at: integration.created_at,
    updated_at: integration.updated_at
  };
}

function handleMutationError(error: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }, fallback: string): void {
  logger.error({ err: safeErrorContext(error) }, fallback);
  const message = error instanceof Error ? error.message : '';
  if (message.includes('Duplicate entry')) {
    res.status(409).json({ error: 'integration_already_exists' });
    return;
  }
  res.status(500).json({ error: fallback });
}
