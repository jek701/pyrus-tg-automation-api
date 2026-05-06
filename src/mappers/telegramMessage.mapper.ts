import { hasCommentText } from './pyrusEvent.mapper.js';
import { PyrusComment } from '../types/pyrus.types.js';

export function telegramMessageTypeForComment(eventType: string | null): 'comment' | 'event' {
  return eventType && eventType !== 'comment' ? 'event' : 'comment';
}

export function telegramMessageTypeForPyrusComment(comment: PyrusComment): 'comment' | 'event' {
  return hasCommentText(comment) ? 'comment' : 'event';
}
