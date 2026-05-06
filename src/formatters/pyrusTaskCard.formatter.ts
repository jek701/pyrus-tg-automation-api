import { NormalizedPyrusTask, PyrusAttachment } from '../types/pyrus.types.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { formatDateTime } from '../utils/dates.js';
import { normalizePyrusFieldValue } from '../utils/normalizePyrusFieldValue.js';
import { bold, link } from './telegramHtml.formatter.js';

export function formatInitialTaskCard(task: NormalizedPyrusTask): string[] {
  const sections: string[] = [];
  sections.push(formatTaskMetadata(task));

  if (task.description) {
    sections.push(`${bold('Description')}\n${escapeHtml(task.description)}`);
  }

  const fields = formatFields(task);
  if (fields) sections.push(`${bold('Task fields')}\n${fields}`);

  const attachments = formatAttachments(task.attachments, task.link);
  if (attachments) sections.push(`${bold('Files')}\n${attachments}`);

  sections.push(link('Open in Pyrus', task.link));
  return sections;
}

function formatTaskMetadata(task: NormalizedPyrusTask): string {
  const form = task.formName || task.formId ? `${task.formName ?? 'Form'}${task.formId ? ` (#${task.formId})` : ''}` : null;
  const lines = [
    bold('New Pyrus task'),
    '',
    `#${task.id} - ${escapeHtml(task.subject)}`,
    form ? `Form: ${escapeHtml(form)}` : null,
    task.status ? `Status: ${escapeHtml(task.status)}` : null,
    task.createdByName ? `Created by: ${escapeHtml(task.createdByName)}` : null,
    task.assignedToName ? `Assigned to: ${escapeHtml(task.assignedToName)}` : null,
    `Created: ${escapeHtml(formatDateTime(task.createdAt))}`,
    `Updated: ${escapeHtml(formatDateTime(task.updatedAt))}`
  ];
  return lines.filter((line): line is string => Boolean(line)).join('\n');
}

function formatFields(task: NormalizedPyrusTask): string | null {
  const lines = task.fields
    .map((field) => {
      const value = normalizePyrusFieldValue(field);
      if (!value) return null;
      const label = field.name ?? field.title ?? (field.id ? `Field ${field.id}` : 'Field');
      return value.includes('\n')
        ? `• ${escapeHtml(label)}\n${escapeHtml(value)}`
        : `• ${escapeHtml(label)}: ${escapeHtml(value)}`;
    })
    .filter((line): line is string => Boolean(line));

  return lines.length > 0 ? lines.join('\n') : null;
}

export function formatAttachments(attachments: PyrusAttachment[], taskLink: string): string | null {
  const lines = attachments.map((attachment) => {
    const name = attachment.name ?? attachment.filename ?? attachment.file_name ?? 'File';
    const url = attachment.url ?? attachment.link ?? attachment.download_url;
    return url ? `• ${link(name, url)}` : `• ${escapeHtml(name)} - ${link('open in Pyrus task', taskLink)}`;
  });

  return lines.length > 0 ? lines.join('\n') : null;
}
