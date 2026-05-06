import { NormalizedPyrusTask, PyrusTask } from '../types/pyrus.types.js';

type Entity = {
  id?: number;
  name?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  title?: string;
  email?: string;
  type?: string;
};

export function mapPyrusTask(task: PyrusTask): NormalizedPyrusTask {
  const creator = (task.creator ?? task.author) as Entity | undefined;
  const assignee = (task.assignee ?? task.assigned_to ?? task.responsible) as Entity | undefined;
  const relatedEntities = collectRelatedEntities(task, creator, assignee);

  return {
    id: Number(task.id),
    subject: task.subject?.trim() || task.text?.trim() || `Task #${task.id}`,
    formId: numberOrNull(task.form_id),
    formName: task.form_name ?? null,
    status: task.status ?? null,
    isClosed: Boolean(task.is_closed ?? task.closed ?? isClosedStatus(task.status)),
    createdAt: task.created_at ?? task.create_date ?? null,
    updatedAt: task.modified_at ?? task.last_modified_date ?? null,
    createdByName: displayName(creator),
    createdByUserId: inferUserId(creator),
    createdByRoleId: inferRoleId(creator),
    assignedToName: displayName(assignee),
    assignedUserId: inferUserId(assignee),
    assignedRoleId: inferRoleId(assignee),
    relatedUserIds: uniqueNumbers(relatedEntities.map(inferUserId)),
    relatedRoleIds: uniqueNumbers(relatedEntities.map(inferRoleId)),
    description: task.description ?? task.text ?? firstCommentText(task),
    fields: task.fields ?? [],
    comments: task.comments ?? [],
    attachments: task.attachments ?? [],
    link: `https://pyrus.com/t#id${task.id}`,
    raw: task
  };
}

function isClosedStatus(status: string | undefined): boolean {
  if (!status) return false;
  return ['closed', 'finished', 'done', 'completed', 'canceled', 'cancelled'].includes(status.trim().toLowerCase());
}

function displayName(entity: Entity | undefined): string | null {
  const fullName = [entity?.first_name, entity?.last_name].filter(Boolean).join(' ').trim();
  return entity?.full_name ?? entity?.name ?? entity?.title ?? (fullName || null) ?? entity?.email ?? null;
}

function numberOrNull(value: unknown): number | null {
  const numberValue = Number(value);
  return Number.isInteger(numberValue) ? numberValue : null;
}

function inferUserId(entity: Entity | undefined): number | null {
  if (!entity?.id) return null;
  if (entity.type === 'user') return entity.id;
  if (entity.email || entity.full_name) return entity.id;
  return null;
}

function inferRoleId(entity: Entity | undefined): number | null {
  if (!entity?.id) return null;
  if (entity.type === 'role') return entity.id;
  if (entity.title || (entity.name && !entity.email && !entity.full_name)) return entity.id;
  return null;
}

function firstCommentText(task: PyrusTask): string | null {
  const first = task.comments?.[0];
  return first?.formatted_text ?? first?.text ?? first?.body ?? null;
}

function collectRelatedEntities(task: PyrusTask, creator: Entity | undefined, assignee: Entity | undefined): Entity[] {
  const entities: Entity[] = [];
  if (creator) entities.push(creator);
  if (assignee) entities.push(assignee);

  for (const item of task.subscribers ?? []) {
    const entity = unwrapPerson(item);
    if (entity) entities.push(entity);
  }

  for (const item of task.participants ?? []) {
    const entity = unwrapPerson(item);
    if (entity) entities.push(entity);
  }

  for (const approvalStep of task.approvals ?? []) {
    for (const item of approvalStep) {
      const entity = unwrapPerson(item);
      if (entity) entities.push(entity);
    }
  }

  return entities;
}

function unwrapPerson(value: unknown): Entity | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.person)) return value.person as Entity;
  return value as Entity;
}

function uniqueNumbers(values: Array<number | null>): number[] {
  return [...new Set(values.filter((value): value is number => Number.isInteger(value)))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
