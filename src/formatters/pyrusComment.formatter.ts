import { extractPyrusEvents, hasCommentText } from '../mappers/pyrusEvent.mapper.js';
import { PyrusComment, PyrusPerson } from '../types/pyrus.types.js';
import { PyrusEvent, PyrusEventKind } from '../types/pyrusEvent.types.js';
import { escapeHtml } from '../utils/escapeHtml.js';
import { formatPyrusCommentBody } from '../utils/formatPyrusCommentBody.js';
import { normalizePyrusFieldValue } from '../utils/normalizePyrusFieldValue.js';
import { formatAttachments } from './pyrusTaskCard.formatter.js';
import { bold } from './telegramHtml.formatter.js';

export function formatPyrusComment(comment: PyrusComment, taskLink: string): string {
  const author = personName(comment.author) ?? 'Pyrus';
  const events = extractPyrusEvents(comment);
  const textBlock = hasCommentText(comment) ? formatTextBlock(comment) : null;
  const eventBlocks = events.map((event) => formatEventBlock(event));
  const attachments = comment.attachments?.length ? formatAttachments(comment.attachments, taskLink) : null;

  const header = bold(headerLine(comment, events, textBlock !== null));
  const body: string[] = [];

  if (textBlock) body.push(textBlock);
  for (const block of eventBlocks) body.push(block);
  if (!textBlock && eventBlocks.length === 0) body.push('[No text content]');
  if (attachments) body.push(`${bold('Files')}\n${attachments}`);

  return [header, `<b>Author:</b> ${escapeHtml(author)}`, '', ...body]
    .filter((line) => line !== null && line !== undefined)
    .join('\n');
}

function headerLine(comment: PyrusComment, events: PyrusEvent[], hasText: boolean): string {
  if (hasText && events.length === 0) return 'Pyrus comment';
  if (!hasText && events.length === 1 && events[0]) return `Pyrus event: ${eventTitle(events[0])}`;
  if (!hasText && events.length > 1) return 'Pyrus event';
  return 'Pyrus comment';
}

function formatTextBlock(comment: PyrusComment): string {
  const body = comment.formatted_text ?? comment.text ?? comment.body ?? '';
  return `<b>Comment:</b> ${formatPyrusCommentBody(body)}`;
}

function formatEventBlock(event: PyrusEvent): string {
  switch (event.kind) {
    case PyrusEventKind.TaskFinished:
      return `🏁 ${bold('Task finished')}`;
    case PyrusEventKind.TaskReopened:
      return `↩️ ${bold('Task reopened')}`;
    case PyrusEventKind.Approval:
      return `${approvalIcon(event.choice)} ${bold(approvalLabel(event.choice))}`;
    case PyrusEventKind.Reassigned:
      return `👤 <b>Reassigned to:</b> ${escapeHtml(personName(event.person) ?? 'unknown')}`;
    case PyrusEventKind.SubscribersAdded:
      return `👥 <b>Subscribers added:</b> ${escapeHtml(joinPeople(event.people))}`;
    case PyrusEventKind.SubscribersRemoved:
      return `👥 <b>Subscribers removed:</b> ${escapeHtml(joinPeople(event.people))}`;
    case PyrusEventKind.ParticipantsAdded:
      return `👥 <b>Participants added:</b> ${escapeHtml(joinPeople(event.people))}`;
    case PyrusEventKind.ParticipantsRemoved:
      return `👥 <b>Participants removed:</b> ${escapeHtml(joinPeople(event.people))}`;
    case PyrusEventKind.DueDateChanged:
      return `📅 <b>Due date set:</b> ${escapeHtml(event.date)}`;
    case PyrusEventKind.ScheduledDateChanged:
      return `📅 <b>Scheduled date set:</b> ${escapeHtml(event.date)}`;
    case PyrusEventKind.StatusChanged: {
      const value = normalizePyrusFieldValue(event.field) ?? '—';
      return `🔄 <b>Status changed:</b> ${escapeHtml(value)}`;
    }
    case PyrusEventKind.FieldChanged: {
      const label = event.field.name ?? event.field.title ?? `Field ${event.field.id ?? ''}`.trim();
      const value = normalizePyrusFieldValue(event.field) ?? '—';
      return `✏️ <b>Field updated</b> — ${escapeHtml(label)}: ${escapeHtml(value)}`;
    }
  }
}

function eventTitle(event: PyrusEvent): string {
  switch (event.kind) {
    case PyrusEventKind.TaskFinished: return 'task finished';
    case PyrusEventKind.TaskReopened: return 'task reopened';
    case PyrusEventKind.Approval: return `approval (${event.choice})`;
    case PyrusEventKind.Reassigned: return 'reassigned';
    case PyrusEventKind.SubscribersAdded: return 'subscribers added';
    case PyrusEventKind.SubscribersRemoved: return 'subscribers removed';
    case PyrusEventKind.ParticipantsAdded: return 'participants added';
    case PyrusEventKind.ParticipantsRemoved: return 'participants removed';
    case PyrusEventKind.DueDateChanged: return 'due date changed';
    case PyrusEventKind.ScheduledDateChanged: return 'scheduled date changed';
    case PyrusEventKind.StatusChanged: return 'status changed';
    case PyrusEventKind.FieldChanged: return 'field updated';
  }
}

function approvalIcon(choice: string): string {
  switch (choice) {
    case 'approved': return '✅';
    case 'rejected': return '❌';
    case 'acknowledged': return '👀';
    case 'revoked': return '↩️';
    default: return '🗳️';
  }
}

function approvalLabel(choice: string): string {
  switch (choice) {
    case 'approved': return 'Approved';
    case 'rejected': return 'Rejected';
    case 'acknowledged': return 'Acknowledged';
    case 'revoked': return 'Approval revoked';
    default: return `Approval: ${choice}`;
  }
}

function personName(person: PyrusPerson | undefined): string | null {
  if (!person) return null;
  const full = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
  return person.full_name ?? person.name ?? (full || null) ?? person.email ?? null;
}

function joinPeople(people: PyrusPerson[]): string {
  return people.map((p) => personName(p) ?? 'unknown').join(', ');
}
