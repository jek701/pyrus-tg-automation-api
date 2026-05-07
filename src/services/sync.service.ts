import { env } from '../config/env.js';
import { PyrusClient } from '../clients/pyrus.client.js';
import { TelegramClient } from '../clients/telegram.client.js';
import { IntegrationsRepository } from '../db/repositories/integrations.repository.js';
import { SyncLogsRepository } from '../db/repositories/syncLogs.repository.js';
import { SyncStateRepository } from '../db/repositories/syncState.repository.js';
import { TelegramTopicsRepository } from '../db/repositories/telegramTopics.repository.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';
import { CommentSyncService } from './commentSync.service.js';
import { StaleTaskMonitorService } from './staleTaskMonitor.service.js';
import { TaskSyncService } from './taskSync.service.js';
import { PyrusTask } from '../types/pyrus.types.js';
import { IntegrationSyncConfig } from '../types/integration.types.js';

export class SyncService {
  private running = false;

  constructor(
    private readonly integrationsRepository = new IntegrationsRepository(),
    private readonly syncStateRepository = new SyncStateRepository(),
    private readonly telegramTopicsRepository = new TelegramTopicsRepository(),
    private readonly syncLogsRepository = new SyncLogsRepository(),
    private readonly staleTaskMonitor = new StaleTaskMonitorService()
  ) {}

  async runOnce(): Promise<void> {
    if (this.running) {
      logger.warn('Previous sync is still running, skipping this tick');
      return;
    }

    this.running = true;
    logger.info('Sync started');
    try {
      const integrations = await this.integrationsRepository.listEnabledForSync();
      logger.info({ count: integrations.length }, 'Loaded enabled integrations');

      for (const integration of integrations) {
        await this.syncIntegration(integration);
      }

      logger.info({ integrations: integrations.length }, 'Sync finished');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown sync error';
      const context = safeErrorContext(error);
      logger.error({ err: context }, 'Sync failed before integration loop completed');
      try {
        await this.syncLogsRepository.error('sync', message, context);
      } catch (logError) {
        logger.error({ err: safeErrorContext(logError) }, 'Failed to write sync error log');
      }
    } finally {
      this.running = false;
    }
  }

  private async syncIntegration(integration: IntegrationSyncConfig): Promise<void> {
    logger.info({ integrationId: integration.id, name: integration.name }, 'Integration sync started');
    const pyrusClient = new PyrusClient({
      apiBaseUrl: integration.pyrus.apiBaseUrl,
      login: integration.pyrus.login,
      securityKey: integration.pyrus.securityKey,
      taskListId: integration.pyrus.taskListId
    });
    const telegramClient = new TelegramClient({
      botToken: integration.telegram.botToken,
      disableNotification: integration.telegram.disableNotification
    });
    const taskSyncService = new TaskSyncService(
      integration.id,
      integration.telegram.chatId,
      integration.telegram.topicPrefix,
      env.SEND_INITIAL_TASK_CARD,
      pyrusClient,
      telegramClient
    );
    const commentSyncService = new CommentSyncService(integration.id, pyrusClient, telegramClient);

    try {
      await this.syncUpdatedTasks(integration, pyrusClient, taskSyncService);
      await this.syncExistingTopicComments(integration, commentSyncService);
      await this.staleTaskMonitor.runForIntegration(integration, telegramClient);
      logger.info({ integrationId: integration.id }, 'Integration sync finished');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown integration sync error';
      const context = safeErrorContext(error);
      logger.error({ err: context, integrationId: integration.id }, 'Integration sync failed');
      await this.syncLogsRepository.error('sync', message, context, integration.id);
    }
  }

  private async syncUpdatedTasks(
    integration: IntegrationSyncConfig,
    pyrusClient: PyrusClient,
    taskSyncService: TaskSyncService
  ): Promise<void> {
    const stateSource = sourceForIntegration(integration.id, env.PYRUS_TASKS_CURSOR_SOURCE);
    const state = await this.syncStateRepository.findBySource(stateSource);
    const { tasks, cursor } = await this.fetchAllTasks(integration, pyrusClient);

    logger.info({ integrationId: integration.id, count: tasks.length }, 'Fetched Pyrus tasks');

    let topicAttempts = 0;
    for (const task of tasks) {
      if (env.SYNC_MAX_NEW_TOPICS_PER_RUN > 0 && topicAttempts >= env.SYNC_MAX_NEW_TOPICS_PER_RUN) {
        logger.info(
          { limit: env.SYNC_MAX_NEW_TOPICS_PER_RUN },
          'New Telegram topic attempt limit reached for this sync run'
        );
        break;
      }

      const result = await taskSyncService.syncTask(Number(task.id));
      if (result === 'created' || result === 'failed') topicAttempts += 1;
    }

    await this.syncStateRepository.upsert(stateSource, cursor ?? state?.cursor_value ?? null);
  }

  private async fetchAllTasks(
    integration: IntegrationSyncConfig,
    pyrusClient: PyrusClient
  ): Promise<{ tasks: PyrusTask[]; cursor: string | null }> {
    const tasksById = new Map<number, PyrusTask>();
    let cursor: string | null = null;
    let lastCursor: string | null = null;
    let modifiedBefore: string | null = null;

    for (let page = 1; page <= env.SYNC_MAX_TASK_PAGES_PER_RUN; page += 1) {
      const response = await pyrusClient.fetchUpdatedTasks({
        cursor,
        modifiedBefore,
        modifiedSince: null,
        limit: env.SYNC_TASKS_LIMIT
      });

      for (const task of response.tasks) {
        tasksById.set(Number(task.id), task);
      }

      lastCursor = response.cursor ?? lastCursor;
      logger.debug({ integrationId: integration.id, page, count: response.tasks.length, hasMore: response.hasMore }, 'Fetched Pyrus task page');

      if (!response.hasMore) break;
      if (response.cursor && response.cursor !== cursor) {
        cursor = response.cursor;
        continue;
      }

      if (integration.pyrus.taskListId) {
        const nextModifiedBefore = oldestModifiedDate(response.tasks);
        if (!nextModifiedBefore || nextModifiedBefore === modifiedBefore) break;
        modifiedBefore = nextModifiedBefore;
        continue;
      }

      logger.warn(
        'Pyrus inbox response has more tasks, but /inbox has no documented pagination cursor. Increase SYNC_TASKS_LIMIT or set integration task_list_id for full list pagination.'
      );
      break;
    }

    return { tasks: [...tasksById.values()], cursor: lastCursor };
  }

  private async syncExistingTopicComments(
    integration: IntegrationSyncConfig,
    commentSyncService: CommentSyncService
  ): Promise<void> {
    const topics = await this.telegramTopicsRepository.listAllActive(integration.id);
    let sentCount = 0;

    for (const topic of topics) {
      try {
        sentCount += await commentSyncService.syncTopic(topic);
      } catch (error) {
        logger.error(
          { err: safeErrorContext(error), integrationId: integration.id, taskId: topic.pyrus_task_id, threadId: topic.telegram_thread_id },
          'Failed to sync comments for Telegram topic'
        );
      }
    }

    await this.syncStateRepository.upsert(sourceForIntegration(integration.id, env.PYRUS_COMMENTS_CURSOR_SOURCE), null);
    logger.info({ integrationId: integration.id, topics: topics.length, sentCount }, 'Comment sync finished');
  }
}

function sourceForIntegration(integrationId: number, source: string): string {
  return `integration:${integrationId}:${source}`;
}

function oldestModifiedDate(tasks: PyrusTask[]): string | null {
  const timestamps = tasks
    .map((task) => task.last_modified_date ?? task.modified_at ?? task.create_date ?? task.created_at ?? null)
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter((value) => Number.isFinite(value));

  if (timestamps.length === 0) return null;

  const oldest = Math.min(...timestamps) - 1000;
  return new Date(oldest).toISOString();
}
