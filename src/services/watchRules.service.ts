import { env } from '../config/env.js';
import { WatchRulesRepository } from '../db/repositories/watchRules.repository.js';
import { NormalizedPyrusTask } from '../types/pyrus.types.js';

export class WatchRulesService {
  constructor(
    private readonly integrationId: number,
    private readonly watchRulesRepository = new WatchRulesRepository()
  ) {}

  async shouldSyncTask(task: NormalizedPyrusTask): Promise<boolean> {
    const rules = await this.watchRulesRepository.listEnabled(this.integrationId);
    const formRules = new Set(rules.filter((rule) => rule.rule_type === 'form').map((rule) => Number(rule.entity_id)));
    const userRules = new Set(rules.filter((rule) => rule.rule_type === 'user').map((rule) => Number(rule.entity_id)));
    const roleRules = new Set(rules.filter((rule) => rule.rule_type === 'role').map((rule) => Number(rule.entity_id)));

    if (env.CREATE_TOPIC_FOR_WATCHED_FORMS && task.formId && formRules.has(task.formId)) return true;
    if (env.CREATE_TOPIC_FOR_WATCHED_USERS && task.assignedUserId && userRules.has(task.assignedUserId)) return true;
    if (env.CREATE_TOPIC_FOR_WATCHED_ROLES && task.assignedRoleId && roleRules.has(task.assignedRoleId)) return true;
    if (env.CREATE_TOPIC_FOR_WATCHED_USERS && task.relatedUserIds.some((userId) => userRules.has(userId))) return true;
    if (env.CREATE_TOPIC_FOR_WATCHED_ROLES && task.relatedRoleIds.some((roleId) => roleRules.has(roleId))) return true;

    if (env.CREATE_TOPIC_FOR_WATCHED_USERS) {
      const relatedRoleMemberIds = await this.findRoleMemberIds(task.relatedRoleIds);
      if (relatedRoleMemberIds.some((userId) => userRules.has(userId))) return true;
    }

    return false;
  }

  private async findRoleMemberIds(roleIds: number[]): Promise<number[]> {
    const userIds: number[] = [];
    for (const roleId of roleIds) {
      const roleMemberIds = await this.watchRulesRepository.findUsersInRole(roleId);
      userIds.push(...roleMemberIds);
    }
    return [...new Set(userIds)];
  }
}
