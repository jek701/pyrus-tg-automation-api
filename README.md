# Pyrus Telegram Sync

Node.js + TypeScript MVP service for one-way sync from Pyrus tasks/comments into Telegram forum topics.

## What It Does

- Every sync cycle fetches all available Pyrus task pages, then syncs comments for all mapped Telegram topics.
- Syncs every enabled integration from `integration_accounts`.
- Checks per-integration `integration_watch_rules` to decide whether a task should be synced.
- Creates one Telegram forum topic per watched Pyrus task.
- Saves the Pyrus task to Telegram topic mapping.
- Sends an initial task card with generic fields and attachment links.
- Syncs new Pyrus comments/events into the existing topic.
- Avoids duplicate comments/messages using database checks.

## MVP Scope

Supported:

- Pyrus -> Telegram only.
- Telegram forum topic creation.
- Initial task cards.
- Generic Pyrus field rendering.
- Comments/events rendered defensively.
- Attachments as links only.
- Telegram requests are throttled with `TELEGRAM_MIN_REQUEST_INTERVAL_MS`.
- `PYRUS_SYNC_INTERVAL_SECONDS` defaults to 600 seconds.
- `SYNC_MAX_NEW_TOPICS_PER_RUN=0` means no per-cycle topic cap; set a positive number if you want a safety cap.
- Basic retry queue inserts for failed topic creation.
- `/health` endpoint.

Not supported yet:

- Telegram -> Pyrus comments.
- Telegram commands such as `/close`, `/approve`, `/reject`.
- Inline buttons.
- File download/upload.
- Edited message sync.
- Complex retry worker processing.

## Telegram Setup

1. Create a Telegram bot with BotFather.
2. Add the bot to a supergroup.
3. Enable forum topics in the group.
4. Make the bot an admin.
5. Grant the bot permission to manage topics and send messages.
6. Save the bot token and supergroup chat id through the Admin API/admin panel.

## Pyrus Setup

Create or obtain API credentials for every customer/integration and save them through the Admin API/admin panel.

The client authenticates against `POST /auth` and caches the returned token. If your Pyrus account uses a slightly different auth response shape, adjust `src/clients/pyrus.client.ts`.

## ENV Setup

```bash
cp .env.example .env
```

Fill in:

- MySQL credentials if they differ from the defaults
- `INTEGRATION_ENCRYPTION_KEY`
- `AUTH0_ISSUER_BASE_URL` and `AUTH0_AUDIENCE` for production admin auth
- `ADMIN_API_KEY` as a local/dev or emergency fallback

Optional:

- `PYRUS_SYNC_INTERVAL_SECONDS`: sync interval, defaults to 600 seconds.
- `TELEGRAM_MIN_REQUEST_INTERVAL_MS`: minimum delay between Telegram Bot API calls.

Customer Pyrus and Telegram secrets are no longer stored in `.env`. They are encrypted at rest in `integration_accounts`. Secrets are never logged and `.env` is ignored by git.

## DB Setup

This MVP assumes the existing MySQL database and tables already exist:

- `pyrus_users`
- `pyrus_roles`
- `pyrus_role_members`
- `sync_watch_rules`
- `pyrus_tasks`
- `telegram_topics`
- `pyrus_comments`
- `telegram_messages`
- `attachments`
- `sync_state`
- `sync_logs`
- `retry_queue`
- `telegram_commands`

The service uses parameterized SQL and assumes conventional columns matching the table names, for example `pyrus_task_id`, `telegram_chat_id`, `telegram_thread_id`, `pyrus_comment_id`, `cursor_value`, and `last_synced_at`.

On startup, the app creates the admin tables if they are missing:

- `integration_accounts`
- `integration_watch_rules`

It also adds `integration_id` columns/indexes to sync tables so the worker can scope data per customer. Existing foreign keys and old unique indexes are kept in place to avoid destructive schema changes during the MVP migration.

## Watch Rules

A task syncs when any enabled rule matches:

- task `form_id`
- assigned/responsible user id
- assigned/responsible role/department id
- a watched user or role in task subscribers, participants, or approvals
- a watched user who belongs to any related role on the task

Example inserts:

```sql
INSERT INTO integration_watch_rules (integration_id, rule_type, pyrus_entity_id, name, is_enabled)
VALUES (1, 'form', 123, 'Marketing form', 1);

INSERT INTO integration_watch_rules (integration_id, rule_type, pyrus_entity_id, name, is_enabled)
VALUES (1, 'user', 456, 'Watched user', 1);

INSERT INTO integration_watch_rules (integration_id, rule_type, pyrus_entity_id, name, is_enabled)
VALUES (1, 'role', 789, 'Watched role', 1);
```

## Run Locally

```bash
npm install
npm run dev
```

Health check:

```bash
curl http://localhost:3000/health
```

Production build:

```bash
npm run build
npm start
```

## Admin API

The Admin API is shaped for a simple Auth0-backed admin panel with one table of clients.

Authentication:

- If `AUTH0_ISSUER_BASE_URL` and `AUTH0_AUDIENCE` are set, send an Auth0 access token as `Authorization: Bearer <token>`.
- Otherwise, local/dev fallback uses `Authorization: Bearer <ADMIN_API_KEY>`.

Useful env:

```env
ADMIN_ALLOWED_ORIGINS=https://your-admin.example.com
AUTH0_ISSUER_BASE_URL=https://your-tenant.us.auth0.com/
AUTH0_AUDIENCE=https://pyrus-telegram-sync-api
ADMIN_API_KEY=local-or-emergency-admin-key
```

Endpoints:

```http
GET    /api/integrations?search=&page=1&limit=50
GET    /api/integrations/:id
POST   /api/integrations
PATCH  /api/integrations/:id
DELETE /api/integrations/:id
POST   /api/integrations/:id/topic-mappings
```

List response is optimized for one admin table:

```json
{
  "items": [
    {
      "id": 1,
      "name": "Bellissimo IT group",
      "is_enabled": true,
      "pyrus": {
        "login": "user@example.com",
        "api_base_url": "https://api.pyrus.com/v4",
        "task_list_id": null,
        "has_security_key": true
      },
      "telegram": {
        "chat_id": "-1001234567890",
        "topic_prefix": "Pyrus",
        "disable_notification": false,
        "has_bot_token": true
      },
      "watch_rules": [],
      "created_at": "2026-05-02T...",
      "updated_at": "2026-05-02T..."
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 1, "pages": 1 }
}
```

Secrets are write-only. The API returns `has_security_key` / `has_bot_token`, never raw secrets.

## Register An Integration

For production onboarding, create one integration per Telegram group/customer:

```bash
curl -X POST "http://localhost:3000/api/integrations" \
  -H "Authorization: Bearer YOUR_ADMIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Bellissimo IT group",
    "pyrus": {
      "login": "user@example.com",
      "security_key": "PYRUS_SECURITY_KEY",
      "api_base_url": "https://api.pyrus.com/v4",
      "task_list_id": null
    },
    "telegram": {
      "bot_token": "123:telegram-token",
      "chat_id": "-1001234567890",
      "topic_prefix": "Pyrus",
      "disable_notification": false
    },
    "watch_rules": [
      { "rule_type": "user", "pyrus_entity_id": 1136378, "name": "Ikromjon" },
      { "rule_type": "form", "pyrus_entity_id": 1498458, "name": "Marketing actions" }
    ]
  }'
```

Response does not include secrets:

```json
{
  "integration": {
    "id": 1,
    "name": "Bellissimo IT group",
    "pyrus_login": "user@example.com",
    "pyrus_api_base_url": "https://api.pyrus.com/v4",
    "pyrus_task_list_id": null,
    "telegram_chat_id": "-1001234567890",
    "telegram_topic_prefix": "Pyrus",
    "is_enabled": true,
    "created_at": "2026-05-02T..."
  }
}
```

Required production env for this endpoint:

- `AUTH0_ISSUER_BASE_URL` and `AUTH0_AUDIENCE`: protect `/api/integrations` with Auth0 access tokens.
- `ADMIN_API_KEY`: local/dev or emergency fallback when Auth0 env is not set.
- `INTEGRATION_ENCRYPTION_KEY`: base64 32-byte key used to encrypt Pyrus and Telegram secrets at rest.

Generate the encryption key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

The sync worker uses these rows directly. Each enabled integration gets its own Pyrus client, Telegram bot client, watch rules, sync state, tasks, comments, topics, messages, attachments, logs, and retry rows.

## Repair Existing Telegram Topics

The worker can avoid duplicates only when `telegram_topics` has a mapping for the Pyrus task. Telegram Bot API does not provide a reliable way to list all forum topics and infer which task they belong to.

If a topic already exists in Telegram but was not saved in MySQL, create the mapping manually:

```bash
curl -X POST "http://localhost:3000/api/integrations/1/topic-mappings" \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "pyrus_task_id": 324863847,
    "telegram_thread_id": 123,
    "topic_name": "#324863847 Existing topic"
  }'
```

After this, the next sync will reuse that topic instead of creating a new one.

## Notes For Future Telegram -> Pyrus

The code keeps API clients, repositories, sync services, and mappers separate so incoming Telegram handlers can be added without rewriting the current one-way sync. The `telegram_messages` mapping and `telegram_commands` table are intentionally left compatible with future replies, commands, inline buttons, and edited-message sync.
