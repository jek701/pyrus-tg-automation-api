import { PyrusComment, PyrusField } from '../types/pyrus.types.js';
import { PyrusEvent, PyrusEventKind } from '../types/pyrusEvent.types.js';

const STATUS_FIELD_NAMES = ['status', 'статус', 'этап', 'workflow', 'step'];

export function extractPyrusEvents(comment: PyrusComment): PyrusEvent[] {
  const events: PyrusEvent[] = [];

  if (comment.action === 'finished') events.push({ kind: PyrusEventKind.TaskFinished });
  if (comment.action === 'reopened') events.push({ kind: PyrusEventKind.TaskReopened });

  if (comment.approval_choice) {
    events.push({ kind: PyrusEventKind.Approval, choice: comment.approval_choice });
  }

  if (comment.reassigned_to) {
    events.push({ kind: PyrusEventKind.Reassigned, person: comment.reassigned_to });
  }

  if (comment.subscribers_added?.length) {
    events.push({ kind: PyrusEventKind.SubscribersAdded, people: comment.subscribers_added });
  }
  if (comment.subscribers_removed?.length) {
    events.push({ kind: PyrusEventKind.SubscribersRemoved, people: comment.subscribers_removed });
  }
  if (comment.participants_added?.length) {
    events.push({ kind: PyrusEventKind.ParticipantsAdded, people: comment.participants_added });
  }
  if (comment.participants_removed?.length) {
    events.push({ kind: PyrusEventKind.ParticipantsRemoved, people: comment.participants_removed });
  }

  if (comment.due_date) events.push({ kind: PyrusEventKind.DueDateChanged, date: comment.due_date });
  if (comment.scheduled_date) {
    events.push({ kind: PyrusEventKind.ScheduledDateChanged, date: comment.scheduled_date });
  }

  for (const field of comment.field_updates ?? []) {
    events.push({
      kind: isStatusField(field) ? PyrusEventKind.StatusChanged : PyrusEventKind.FieldChanged,
      field
    });
  }

  return events;
}

export function hasCommentText(comment: PyrusComment): boolean {
  return Boolean(comment.text?.trim() || comment.body?.trim() || comment.formatted_text?.trim());
}

function isStatusField(field: PyrusField): boolean {
  const name = (field.name ?? field.title ?? '').toLowerCase().trim();
  if (!name) return false;
  return STATUS_FIELD_NAMES.includes(name);
}
