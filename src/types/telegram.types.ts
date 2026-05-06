export interface TelegramTopic {
  chatId: string;
  threadId: number;
  name: string;
}

export interface SentTelegramMessage {
  chatId: string;
  messageId: number;
  threadId: number;
}
