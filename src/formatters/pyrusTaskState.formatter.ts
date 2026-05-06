import { NormalizedPyrusTask } from '../types/pyrus.types.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { formatDateTime } from '../utils/dates.js';
import { bold, link } from './telegramHtml.formatter.js';

export const TASK_CLOSED_SYSTEM_TEXT = 'task_closed';

export function formatTaskClosedMessage(task: NormalizedPyrusTask): string {
  const status = task.status ? `\n<b>Status:</b> ${escapeHtml(task.status)}` : '';
  const updated = task.updatedAt ? `\n<b>Updated:</b> ${escapeHtml(formatDateTime(task.updatedAt))}` : '';

  return [
    bold('Pyrus task closed'),
    '',
    `Task #${task.id} was closed/finished in Pyrus.${status}${updated}`,
    '',
    link('Open in Pyrus', task.link)
  ].join('\n');
}
