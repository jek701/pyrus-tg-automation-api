import { Telegraf } from 'telegraf';
import { env } from '../config/env.js';
import { chunkText } from '../utils/chunkText.js';
import { SentTelegramMessage, TelegramTopic } from '../types/telegram.types.js';
import { sleep } from '../utils/sleep.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';

const TELEGRAM_TOPIC_NAME_LIMIT = 128;

export interface TelegramClientConfig {
  botToken: string;
  disableNotification: boolean;
}

export class TelegramClient {
  private readonly bot: Telegraf;
  private static nextRequestAt = 0;

  constructor(private readonly config: TelegramClientConfig) {
    this.bot = new Telegraf(config.botToken);
  }

  async createForumTopic(
    chatId: string,
    topicName: string,
    options: { iconColor?: number | null; iconCustomEmojiId?: string | null } = {}
  ): Promise<TelegramTopic> {
    const name = truncateTopicName(topicName);
    const extra: Record<string, number | string> = {};
    if (typeof options.iconColor === 'number') extra.icon_color = options.iconColor;
    if (options.iconCustomEmojiId) extra.icon_custom_emoji_id = options.iconCustomEmojiId;

    const result = await this.callWithRateLimit(() =>
      this.bot.telegram.createForumTopic(chatId, name, extra as Parameters<typeof this.bot.telegram.createForumTopic>[2])
    );
    return {
      chatId,
      threadId: result.message_thread_id,
      name
    };
  }

  async getForumTopicIconStickers(): Promise<Array<{ customEmojiId: string; emoji: string | null; fileId: string }>> {
    const stickers = await this.callWithRateLimit(() => this.bot.telegram.getForumTopicIconStickers());
    return stickers
      .filter((sticker): sticker is typeof sticker & { custom_emoji_id: string } => Boolean(sticker.custom_emoji_id))
      .map((sticker) => ({
        customEmojiId: sticker.custom_emoji_id,
        emoji: sticker.emoji ?? null,
        fileId: sticker.file_id
      }));
  }

  async sendMessage(chatId: string, threadId: number, html: string): Promise<SentTelegramMessage> {
    const message = await this.callWithRateLimit(() => this.bot.telegram.sendMessage(chatId, html, {
      parse_mode: env.TELEGRAM_PARSE_MODE,
      message_thread_id: threadId,
      disable_notification: this.config.disableNotification,
      link_preview_options: { is_disabled: true }
    }));

    return {
      chatId,
      threadId,
      messageId: message.message_id
    };
  }

  async sendLongMessage(chatId: string, threadId: number, html: string): Promise<SentTelegramMessage[]> {
    const chunks = chunkText(html);
    const sent: SentTelegramMessage[] = [];
    for (const chunk of chunks) {
      sent.push(await this.sendMessage(chatId, threadId, chunk));
    }
    return sent;
  }

  private async callWithRateLimit<T>(operation: () => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt <= env.TELEGRAM_MAX_RETRIES; attempt += 1) {
      await this.waitForTurn();
      try {
        return await operation();
      } catch (error) {
        const retryAfter = getRetryAfterSeconds(error);
        if (retryAfter === null || attempt >= env.TELEGRAM_MAX_RETRIES) throw error;

        const waitMs = retryAfter * 1000 + env.TELEGRAM_MIN_REQUEST_INTERVAL_MS;
        logger.warn({ err: safeErrorContext(error), waitMs, attempt }, 'Telegram rate limit hit, retrying');
        await sleep(waitMs);
      }
    }

    throw new Error('Telegram request failed after retries');
  }

  private async waitForTurn(): Promise<void> {
    const now = Date.now();
    if (TelegramClient.nextRequestAt > now) {
      await sleep(TelegramClient.nextRequestAt - now);
    }
    TelegramClient.nextRequestAt = Date.now() + env.TELEGRAM_MIN_REQUEST_INTERVAL_MS;
  }
}

export function buildTopicName(taskId: number, subject: string, prefixValue: string): string {
  const prefix = prefixValue.trim();
  const base = `${subject || 'Pyrus task'}`;
  return truncateTopicName(prefix ? `${prefix} ${base}` : base);
}

function getRetryAfterSeconds(error: unknown): number | null {
  if (!isRecord(error)) return null;
  const response = isRecord(error.response) ? error.response : null;
  const parameters = isRecord(error.parameters)
    ? error.parameters
    : isRecord(response?.parameters)
      ? response.parameters
      : null;
  const retryAfter = parameters?.retry_after;
  return typeof retryAfter === 'number' ? retryAfter : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateTopicName(value: string): string {
  if (value.length <= TELEGRAM_TOPIC_NAME_LIMIT) return value;
  return `${value.slice(0, TELEGRAM_TOPIC_NAME_LIMIT - 1).trimEnd()}…`;
}
