import { PyrusField, PyrusPerson } from './pyrus.types.js';

export enum PyrusEventKind {
  TaskFinished = 'task_finished',
  TaskReopened = 'task_reopened',
  Approval = 'approval',
  Reassigned = 'reassigned',
  SubscribersAdded = 'subscribers_added',
  SubscribersRemoved = 'subscribers_removed',
  ParticipantsAdded = 'participants_added',
  ParticipantsRemoved = 'participants_removed',
  DueDateChanged = 'due_date_changed',
  ScheduledDateChanged = 'scheduled_date_changed',
  StatusChanged = 'status_changed',
  FieldChanged = 'field_changed',
}

export type PyrusEvent =
  | { kind: PyrusEventKind.TaskFinished }
  | { kind: PyrusEventKind.TaskReopened }
  | { kind: PyrusEventKind.Approval; choice: string }
  | { kind: PyrusEventKind.Reassigned; person: PyrusPerson }
  | { kind: PyrusEventKind.SubscribersAdded; people: PyrusPerson[] }
  | { kind: PyrusEventKind.SubscribersRemoved; people: PyrusPerson[] }
  | { kind: PyrusEventKind.ParticipantsAdded; people: PyrusPerson[] }
  | { kind: PyrusEventKind.ParticipantsRemoved; people: PyrusPerson[] }
  | { kind: PyrusEventKind.DueDateChanged; date: string }
  | { kind: PyrusEventKind.ScheduledDateChanged; date: string }
  | { kind: PyrusEventKind.StatusChanged; field: PyrusField }
  | { kind: PyrusEventKind.FieldChanged; field: PyrusField };
