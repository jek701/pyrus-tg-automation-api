import { PyrusClient } from '../clients/pyrus.client.js';
import { TelegramClient } from '../clients/telegram.client.js';
import { AttachmentsRepository } from '../db/repositories/attachments.repository.js';
import { PyrusCommentsRepository } from '../db/repositories/pyrusComments.repository.js';
import { TelegramMessagesRepository } from '../db/repositories/telegramMessages.repository.js';
import { formatPyrusComment } from '../formatters/pyrusComment.formatter.js';
import { telegramMessageTypeForPyrusComment } from '../mappers/telegramMessage.mapper.js';
import { mapPyrusTask } from '../mappers/pyrusTask.mapper.js';
import { TelegramTopicRow } from '../types/db.types.js';
import { PyrusComment } from '../types/pyrus.types.js';
import { logger } from '../utils/logger.js';

export class CommentSyncService {
  constructor(
    private readonly integrationId: number,
    private readonly pyrusClient: PyrusClient,
    private readonly telegramClient: TelegramClient,
    private readonly pyrusCommentsRepository = new PyrusCommentsRepository(),
    private readonly telegramMessagesRepository = new TelegramMessagesRepository(),
    private readonly attachmentsRepository = new AttachmentsRepository()
  ) {}

  async syncTopic(topic: TelegramTopicRow): Promise<number> {
    const task = mapPyrusTask(await this.pyrusClient.fetchTask(topic.pyrus_task_id));
    let sentCount = 0;

    for (const comment of task.comments) {
      if (await this.isDuplicate(comment)) {
        logger.debug({ taskId: task.id, commentId: comment.id }, 'Skipped duplicate Pyrus comment');
        continue;
      }

      await this.pyrusCommentsRepository.create(this.integrationId, task.id, comment);
      for (const attachment of comment.attachments ?? []) {
        await this.attachmentsRepository.createForTask(this.integrationId, task.id, attachment);
      }

      const html = formatPyrusComment(comment, task.link);
      const messages = await this.telegramClient.sendLongMessage(
        topic.telegram_chat_id,
        topic.telegram_thread_id,
        html
      );

      for (const message of messages) {
        await this.telegramMessagesRepository.create({
          integrationId: this.integrationId,
          pyrusTaskId: task.id,
          pyrusCommentId: String(comment.id),
          telegramChatId: message.chatId,
          telegramThreadId: message.threadId,
          telegramMessageId: message.messageId,
          messageType: telegramMessageTypeForPyrusComment(comment)
        });
      }
      sentCount += 1;
      logger.info({ taskId: task.id, commentId: comment.id }, 'Pyrus comment sent to Telegram');
    }

    return sentCount;
  }

  private async isDuplicate(comment: PyrusComment): Promise<boolean> {
    const commentId = String(comment.id);
    return (
      (await this.pyrusCommentsRepository.exists(this.integrationId, commentId)) ||
      (await this.telegramMessagesRepository.existsByPyrusComment(this.integrationId, commentId))
    );
  }
}
