import { TelegramClient } from '../clients/telegram.client.js';
import { AttachmentsRepository } from '../db/repositories/attachments.repository.js';
import { PyrusCommentsRepository } from '../db/repositories/pyrusComments.repository.js';
import { TelegramMessagesRepository } from '../db/repositories/telegramMessages.repository.js';
import { formatInitialTaskCard } from '../formatters/pyrusTaskCard.formatter.js';
import { NormalizedPyrusTask } from '../types/pyrus.types.js';

export class InitialTaskCardService {
  constructor(
    private readonly integrationId: number,
    private readonly telegramClient: TelegramClient,
    private readonly telegramMessagesRepository = new TelegramMessagesRepository(),
    private readonly attachmentsRepository = new AttachmentsRepository(),
    private readonly pyrusCommentsRepository = new PyrusCommentsRepository()
  ) {}

  async send(task: NormalizedPyrusTask, chatId: string, threadId: number): Promise<void> {
    for (const attachment of task.attachments) {
      await this.attachmentsRepository.createForTask(this.integrationId, task.id, attachment);
    }

    const sections = formatInitialTaskCard(task);
    for (const section of sections) {
      const messages = await this.telegramClient.sendLongMessage(chatId, threadId, section);
      for (const message of messages) {
        await this.telegramMessagesRepository.create({
          integrationId: this.integrationId,
          pyrusTaskId: task.id,
          telegramChatId: message.chatId,
          telegramThreadId: message.threadId,
          telegramMessageId: message.messageId,
          messageType: 'initial_task_card'
        });
      }
    }

    for (const comment of task.comments) {
      await this.pyrusCommentsRepository.create(this.integrationId, task.id, comment);
    }
  }
}
