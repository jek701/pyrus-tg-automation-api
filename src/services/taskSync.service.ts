import { PyrusClient } from '../clients/pyrus.client.js';
import { TelegramClient, buildTopicName } from '../clients/telegram.client.js';
import { PyrusTasksRepository } from '../db/repositories/pyrusTasks.repository.js';
import { RetryQueueRepository } from '../db/repositories/retryQueue.repository.js';
import { TelegramMessagesRepository } from '../db/repositories/telegramMessages.repository.js';
import { TelegramTopicsRepository } from '../db/repositories/telegramTopics.repository.js';
import { formatTaskClosedMessage, TASK_CLOSED_SYSTEM_TEXT } from '../formatters/pyrusTaskState.formatter.js';
import { mapPyrusTask } from '../mappers/pyrusTask.mapper.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';
import { InitialTaskCardService } from './initialTaskCard.service.js';
import { WatchRulesService } from './watchRules.service.js';

export class TaskSyncService {
  constructor(
    private readonly integrationId: number,
    private readonly telegramChatId: string,
    private readonly telegramTopicPrefix: string,
    private readonly sendInitialTaskCard: boolean,
    private readonly pyrusClient: PyrusClient,
    private readonly telegramClient: TelegramClient,
    private readonly pyrusTasksRepository = new PyrusTasksRepository(),
    private readonly telegramTopicsRepository = new TelegramTopicsRepository(),
    private readonly watchRulesService = new WatchRulesService(integrationId),
    private readonly initialTaskCardService = new InitialTaskCardService(integrationId, telegramClient),
    private readonly telegramMessagesRepository = new TelegramMessagesRepository(),
    private readonly retryQueueRepository = new RetryQueueRepository()
  ) {}

  async syncTask(taskId: number): Promise<'created' | 'exists' | 'skipped' | 'failed'> {
    const task = mapPyrusTask(await this.pyrusClient.fetchTask(taskId));
    await this.pyrusTasksRepository.upsert(this.integrationId, task);

    if (!(await this.watchRulesService.shouldSyncTask(task))) {
      logger.debug({ taskId: task.id }, 'Pyrus task is not covered by watch rules');
      return 'skipped';
    }

    const existingTopic = await this.telegramTopicsRepository.findByTaskAndChat(this.integrationId, task.id, this.telegramChatId);
    if (existingTopic) {
      if (task.isClosed) {
        await this.syncClosedTaskNotice(task, existingTopic.telegram_chat_id, existingTopic.telegram_thread_id);
      }
      return 'exists';
    }

    if (task.isClosed) {
      logger.info({ taskId: task.id }, 'Pyrus task is closed and has no Telegram topic, skipping topic creation');
      return 'skipped';
    }

    const topicName = buildTopicName(task.id, task.subject, this.telegramTopicPrefix);
    try {
      const topic = await this.telegramClient.createForumTopic(this.telegramChatId, topicName);
      await this.telegramTopicsRepository.create(this.integrationId, task.id, topic.chatId, topic.threadId, topic.name);
      logger.info({ taskId: task.id, threadId: topic.threadId }, 'Telegram topic created');

      if (this.sendInitialTaskCard) {
        await this.initialTaskCardService.send(task, topic.chatId, topic.threadId);
        logger.info({ taskId: task.id, threadId: topic.threadId }, 'Initial task card sent');
      }
      return 'created';
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Telegram topic creation error';
      const context = safeErrorContext(error);
      logger.error({ taskId: task.id, err: context }, 'Failed to create Telegram topic');
      await this.retryQueueRepository.enqueue(
        this.integrationId,
        'telegram_topic_create',
        { taskId: task.id, topicName, telegramChatId: this.telegramChatId },
        message
      );
      return 'failed';
    }
  }

  private async syncClosedTaskNotice(task: ReturnType<typeof mapPyrusTask>, chatId: string, threadId: number): Promise<void> {
    const alreadySent = await this.telegramMessagesRepository.existsSystemText(
      this.integrationId,
      task.id,
      TASK_CLOSED_SYSTEM_TEXT
    );

    if (!alreadySent) {
      const messages = await this.telegramClient.sendLongMessage(chatId, threadId, formatTaskClosedMessage(task));
      for (const message of messages) {
        await this.telegramMessagesRepository.create({
          integrationId: this.integrationId,
          pyrusTaskId: task.id,
          telegramChatId: message.chatId,
          telegramThreadId: message.threadId,
          telegramMessageId: message.messageId,
          messageType: 'system',
          text: TASK_CLOSED_SYSTEM_TEXT
        });
      }
      logger.info({ taskId: task.id, threadId }, 'Pyrus task closed notice sent to Telegram');
    }

    await this.telegramTopicsRepository.markClosed(this.integrationId, task.id, chatId);
    logger.info({ taskId: task.id, threadId }, 'Telegram topic marked closed for sync');
  }
}
