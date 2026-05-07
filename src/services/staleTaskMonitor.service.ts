import { TelegramClient } from '../clients/telegram.client.js';
import { IntegrationsRepository } from '../db/repositories/integrations.repository.js';
import { PyrusCommentsRepository, CommentRecord } from '../db/repositories/pyrusComments.repository.js';
import { OpenTaskRow, PyrusTasksRepository } from '../db/repositories/pyrusTasks.repository.js';
import { StaleReplyRuleRecord, StaleReplyRulesRepository } from '../db/repositories/staleReplyRules.repository.js';
import { IntegrationSyncConfig, StaleThresholdUnit } from '../types/integration.types.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';
import { toMysqlDateTime } from '../utils/dates.js';

export class StaleTaskMonitorService {
  constructor(
    private readonly integrationsRepository = new IntegrationsRepository(),
    private readonly staleRulesRepository = new StaleReplyRulesRepository(),
    private readonly pyrusTasksRepository = new PyrusTasksRepository(),
    private readonly pyrusCommentsRepository = new PyrusCommentsRepository()
  ) {}

  async runForIntegration(integration: IntegrationSyncConfig, telegramClient: TelegramClient): Promise<void> {
    const rules = await this.staleRulesRepository.listEnabledForIntegration(integration.id);
    if (rules.length === 0) return;

    const tasks = await this.pyrusTasksRepository.listOpenForIntegration(integration.id);
    if (tasks.length === 0) return;

    const taskIds = tasks.map((task) => Number(task.pyrus_task_id));
    const latestComments = await this.pyrusCommentsRepository.findLatestForTasks(integration.id, taskIds);
    const now = Date.now();

    let threadId = integration.staleAlerts.threadId;

    for (const rule of rules) {
      const thresholdMs = thresholdToMs(rule.thresholdAmount, rule.thresholdUnit);
      if (thresholdMs <= 0) continue;

      for (const task of tasks) {
        try {
          const decision = evaluateTask(rule, task, latestComments.get(Number(task.pyrus_task_id)) ?? null, now, thresholdMs);
          if (!decision.shouldAlert) continue;

          const existing = await this.staleRulesRepository.findAlert(integration.id, rule.id, Number(task.pyrus_task_id));
          const referenceChanged = !existing || !sameMoment(existing.referenceAt, decision.referenceAt);
          const previousStep = referenceChanged ? 0 : existing?.lastStep ?? 0;
          if (decision.step <= previousStep) continue;

          if (threadId === null) {
            threadId = await this.ensureTopic(integration, telegramClient);
          }

          await telegramClient.sendMessage(
            integration.telegram.chatId,
            threadId,
            renderAlert(integration, rule, task, decision)
          );

          await this.staleRulesRepository.upsertAlert(
            integration.id,
            rule.id,
            Number(task.pyrus_task_id),
            toMysqlDateTime(new Date(decision.referenceAt)),
            decision.step
          );
        } catch (error) {
          logger.error(
            { err: safeErrorContext(error), integrationId: integration.id, ruleId: rule.id, pyrusTaskId: task.pyrus_task_id },
            'Stale-task alert failed'
          );
        }
      }
    }
  }

  private async ensureTopic(integration: IntegrationSyncConfig, telegramClient: TelegramClient): Promise<number> {
    const iconOptions: { iconColor?: number | null; iconCustomEmojiId?: string | null } = {};
    if (integration.staleAlerts.iconColor !== null) iconOptions.iconColor = integration.staleAlerts.iconColor;
    if (integration.staleAlerts.iconCustomEmojiId) iconOptions.iconCustomEmojiId = integration.staleAlerts.iconCustomEmojiId;

    const topic = await telegramClient.createForumTopic(
      integration.telegram.chatId,
      integration.staleAlerts.topicName,
      iconOptions
    );
    await this.integrationsRepository.setStaleAlertsThreadId(integration.id, topic.threadId);
    return topic.threadId;
  }
}

interface AlertDecision {
  shouldAlert: boolean;
  referenceAt: number;
  ageMs: number;
  step: number;
}

function evaluateTask(
  rule: StaleReplyRuleRecord,
  task: OpenTaskRow,
  latestComment: CommentRecord | null,
  now: number,
  thresholdMs: number
): AlertDecision {
  const noReferenceFallback: AlertDecision = { shouldAlert: false, referenceAt: now, ageMs: 0, step: 0 };

  const formResponderIds = rule.responders
    .filter((responder) => responder.responderType === 'form')
    .map((responder) => responder.pyrusEntityId);
  const userResponderIds = rule.responders
    .filter((responder) => responder.responderType === 'user')
    .map((responder) => responder.pyrusEntityId);
  const roleResponderIds = rule.responders
    .filter((responder) => responder.responderType === 'role')
    .map((responder) => responder.pyrusEntityId);

  const taskFormId = task.pyrus_form_id ? Number(task.pyrus_form_id) : null;
  const formMatches = taskFormId !== null && formResponderIds.includes(taskFormId);
  const hasFormResponderOnly =
    formResponderIds.length > 0 && userResponderIds.length === 0 && roleResponderIds.length === 0;

  if (hasFormResponderOnly && !formMatches) return noReferenceFallback;

  const lastQualifyingTime = latestComment && isQualifyingComment(latestComment, userResponderIds, roleResponderIds, formMatches)
    ? toTime(latestComment.created_at_pyrus)
    : null;

  const referenceAt = lastQualifyingTime ?? toTime(task.task_created_at) ?? toTime(task.last_modified_at);
  if (referenceAt === null) return noReferenceFallback;

  const ageMs = now - referenceAt;
  const step = Math.floor(ageMs / thresholdMs);
  return {
    shouldAlert: step >= 1,
    referenceAt,
    ageMs,
    step
  };
}

function isQualifyingComment(
  comment: CommentRecord,
  userIds: number[],
  roleIds: number[],
  formMatches: boolean
): boolean {
  if (formMatches) return true;
  const authorId = comment.author_id ? Number(comment.author_id) : null;
  if (authorId === null) return false;
  if (comment.author_type === 'role') return roleIds.includes(authorId);
  return userIds.includes(authorId);
}

function thresholdToMs(amount: number, unit: StaleThresholdUnit): number {
  const positive = Math.max(0, Math.floor(amount));
  switch (unit) {
    case 'minutes':
      return positive * 60_000;
    case 'hours':
      return positive * 3_600_000;
    case 'days':
      return positive * 86_400_000;
  }
}

function toTime(value: Date | string | null): number | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function sameMoment(stored: Date | string, computed: number): boolean {
  const storedTs = new Date(stored).getTime();
  if (!Number.isFinite(storedTs)) return false;
  return Math.abs(storedTs - computed) < 1000;
}

function renderAlert(
  integration: IntegrationSyncConfig,
  rule: StaleReplyRuleRecord,
  task: OpenTaskRow,
  decision: AlertDecision
): string {
  const subject = escapeHtml(task.subject ?? `Pyrus task ${task.pyrus_task_id}`);
  const link = `https://pyrus.com/t#id${task.pyrus_task_id}`;
  const author = task.author_name ?? '—';
  const responsible = task.responsible_name ?? '—';
  const created = task.task_created_at ? new Date(task.task_created_at).toISOString() : '—';
  const ageHuman = humanizeDuration(decision.ageMs);
  const respondersText = rule.responders
    .map((responder) => `${responder.responderType}:${responder.pyrusEntityId}${responder.name ? ` (${responder.name})` : ''}`)
    .join(', ') || '—';

  return [
    `<b>⏰ Without answer ${ageHuman}</b>`,
    `<b>Task:</b> <a href="${link}">${subject}</a>`,
    `<b>Pyrus task ID:</b> ${task.pyrus_task_id}`,
    `<b>Author:</b> ${escapeHtml(author)}`,
    `<b>Appointed:</b> ${escapeHtml(responsible)}`,
    `<b>Created at:</b> ${escapeHtml(created)}`,
    `<b>Rules:</b> ${rule.thresholdAmount} ${rule.thresholdUnit}`,
    `<b>Waiting answer from:</b> ${escapeHtml(respondersText)}`,
    `<b>Integration:</b> ${escapeHtml(integration.name)}`
  ].join('\n');
}

function humanizeDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / (60 * 24));
  if (days >= 1) return `${days}days`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 1) return `${hours}hours`;
  return `${Math.max(1, minutes)}minutes`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
