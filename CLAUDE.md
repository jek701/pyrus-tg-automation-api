# Pyrus → Telegram Sync (backend)

One-way sync service: Pyrus tasks/comments → Telegram forum topics. Express API + cron-style sync worker, MySQL storage.

## Stack
TypeScript (NodeNext ESM, `.js` import suffixes), Express 4, mysql2, telegraf, axios, zod, pino, node-cron. No tests.

## Layout (`src/`)
- `server.ts` — entry. Calls `createApp()` then `startSyncWorker()`.
- `app.ts` — Express setup. Mounts `adminCors` → `/health` → `/api` (integrations router). No body-level auth on the app; auth is per-router.
- `config/env.ts` — zod-validated env. `ADMIN_API_KEY`, `ADMIN_ALLOWED_ORIGINS`, `INTEGRATION_ENCRYPTION_KEY`, DB_*, `PYRUS_SYNC_INTERVAL_SECONDS`, sync flags. No Auth0 (removed).
- `middleware/`
  - `adminAuth.ts` — opt-in bearer check. If `ADMIN_API_KEY` is empty, passes through; otherwise requires `Authorization: Bearer <key>`.
  - `cors.ts` — if `ADMIN_ALLOWED_ORIGINS` empty or `*`, reflects request origin (with `Allow-Credentials`); otherwise allowlist.
- `routes/integrations.routes.ts` — main router. CRUD for integrations + watch rules + stale rules + topic-icon rules + topic mappings. Uses `requireAdminAuth`. Mounted at `/api`.
- `routes/topicIcons.routes.ts` — `GET /api/topic-icons`. In-process 6h cache; calls `bot.getForumTopicIconStickers()` via the first enabled integration's bot token.
- `clients/` — `pyrus.client.ts` (axios, auth + tasks + comments + files), `telegram.client.ts` (telegraf-based, rate-limited).
- `services/` — `sync.service.ts` orchestrates per-integration runs; `taskSync.service.ts`, `commentSync.service.ts`, `initialTaskCard.service.ts`, `watchRules.service.ts`, `staleTaskMonitor.service.ts` (alerts on tasks without expected-responder reply within threshold).
- `db/`
  - `pool.ts` — mysql2 pool.
  - `migrations.ts` — `ensureApplicationTables()` runs at boot.
  - `repositories/` — one per table: integrations, watchRules, staleReplyRules (rules + alerts dedupe), topicIconRules, pyrusTasks, pyrusComments, telegramTopics, telegramMessages, attachments, syncState (cursors), syncLogs, retryQueue.
- `mappers/`, `formatters/` — DB row ↔ domain, Pyrus → Telegram message formatting.
- `types/` — `integration.types.ts` (admin DTOs + decrypted/encrypted forms), `pyrus.types.ts`, `pyrusEvent.types.ts`, `telegram.types.ts`, `db.types.ts`.
- `utils/` — `logger.ts` (pino, redacts secrets), `safeError.ts`, crypto helpers for `INTEGRATION_ENCRYPTION_KEY`.

## Conventions
- ESM with `.js` extensions in imports (NodeNext). Don't drop the `.js`.
- Repositories return mapped domain types; routes wrap in admin DTOs (`toAdminDto`).
- Integrations store encrypted Pyrus security keys + Telegram bot tokens; admin DTOs expose masked previews.
- Sync worker is a single `setInterval`; `runOnce()` iterates enabled integrations sequentially.
- Cursors live in `sync_state` keyed by source string (`PYRUS_TASKS_CURSOR_SOURCE`, `PYRUS_COMMENTS_CURSOR_SOURCE`).
- Logger redacts `ADMIN_API_KEY`, `INTEGRATION_ENCRYPTION_KEY`, `*.token`, `*.bot_token`, `*.security_key`, `*.password`, `*.authorization`.

## Scripts
- `npm run dev` — tsx watch.
- `npm run build` — tsc to `dist/`.
- `npm start` — runs `dist/server.js`.
- `npm run typecheck`.

## Companion
Admin UI lives at `../Pyrus automation with tg admin ui` (Vite + React). It does client-side username/password auth and currently sends no `Authorization` header to this API — keep `ADMIN_API_KEY` unset for local dev or wire the UI to send it.

## Stale-task alerts
Per-integration "if no expected responder answered in N minutes/hours/days" rules.

- Tables: `integration_stale_reply_rules` (threshold + enabled), `integration_stale_reply_rule_responders` (per-rule allowlist of user/role/form), `integration_stale_alerts_sent` (dedupe by `(integration_id, rule_id, pyrus_task_id)`, stores `reference_at` + `last_step` so re-alert only fires when the qualifying-comment timestamp moves or another step crosses).
- Rule update path is **merge by id**, not delete-and-recreate: `IntegrationsRepository.replaceStaleReplyRules` UPDATEs existing rules (matched on `id`), INSERTs new ones, DELETEs only ids missing from the payload. This preserves dedup history because `integration_stale_alerts_sent.rule_id` would otherwise cascade-delete on rule rebuild and re-fire backlogs. The admin UI must round-trip `rule.id` for existing rules — both `IntegrationPayload` and the form schema include `id?: number`.
- Columns on `integration_accounts`: `stale_alerts_topic_name` (default `Not answered tasks`), `stale_alerts_thread_id` (lazy — populated on first alert), `stale_alerts_icon_color` (INT, one of the 6 Telegram color presets), `stale_alerts_icon_custom_emoji_id` (VARCHAR). The thread ID is cleared automatically whenever name, color, or emoji change so the next alert recreates the topic (Telegram does not allow editing color of an existing forum topic).
- Scope: tasks already imported for the integration (existing watch_rules drive what's imported, so we just iterate `pyrus_tasks WHERE integration_id = ? AND is_closed != 1`).
- Reference timestamp = latest *qualifying* `pyrus_comments.created_at_pyrus`, falling back to `task_created_at`. Qualifying = author matches a `user`/`role` responder, or — if a `form` responder matches the task's `pyrus_form_id` — any commenter counts. Rules with only form responders apply only to tasks of those forms.
- Alert is one Telegram message per stale task, posted into the integration's alerts topic in the same chat as the integration.
- Re-fire cadence: stepped on the threshold. `step = floor(age_ms / threshold_ms)`. We send when `step > last_step` stored in `integration_stale_alerts_sent.last_step`. So on first run for a task already 30 days stale (threshold 10d) → one alert at step=3, next at step=4 (10 days later), etc. If `reference_at` changes (qualifying response arrived), step resets to 0 and the cycle restarts.
- Monitor runs at end of `SyncService.syncIntegration` (`StaleTaskMonitorService.runForIntegration`).

## Topic icons
Per-integration colored/iconed forum topics by Pyrus author/responsible/form_id.

- Table: `integration_topic_icon_rules` (`match_type` user/role/form, `pyrus_entity_id`, `icon_color` INT or NULL, `icon_custom_emoji_id` VARCHAR or NULL, `sort_order`, `is_enabled`).
- Match in `TaskSyncService.syncTask` BEFORE creating the topic: iterate rules in `sort_order ASC, id ASC`, first match wins. Tested fields: `task.formId`, `task.createdByUserId/createdByRoleId`, `task.assignedUserId/assignedRoleId`. Additional `field` match_type compares against task form fields by `field_id` + `match_field_choice_id` (multiple_choice — checks both `value.choice_id` and `value.choice_ids[]`); recurses into nested fields (`value.fields`, table `value.rows[].cells`).
- Allowed colors are the 6 Telegram presets: `7322096, 16766590, 13338331, 9367192, 16749490, 16478047` (validated in zod).
- `TelegramClient.createForumTopic` accepts `iconColor` and `iconCustomEmojiId`. `getForumTopicIconStickers` fetches the standard preset icon set; cached at the route layer for 6 hours.
- **Existing topics are not re-styled**: Telegram's `editForumTopic` does not accept `icon_color` (color is fixed at creation), and we don't currently update `icon_custom_emoji_id` retroactively. Document in UI.

## Notes
- `jose` is still in `package.json` but unused since Auth0 removal — safe to drop.
