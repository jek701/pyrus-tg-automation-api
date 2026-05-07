import { Router } from 'express';
import { TelegramClient } from '../clients/telegram.client.js';
import { IntegrationsRepository } from '../db/repositories/integrations.repository.js';
import { requireAdminAuth } from '../middleware/adminAuth.js';
import { logger } from '../utils/logger.js';
import { safeErrorContext } from '../utils/safeError.js';

interface IconPreset {
  custom_emoji_id: string;
  emoji: string | null;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let cachedPresets: { fetchedAt: number; items: IconPreset[] } | null = null;

export function createTopicIconsRouter(integrationsRepository = new IntegrationsRepository()): Router {
  const router = Router();
  router.use(requireAdminAuth);

  router.get('/topic-icons', async (_req, res) => {
    if (cachedPresets && Date.now() - cachedPresets.fetchedAt < CACHE_TTL_MS) {
      res.json({ items: cachedPresets.items, cached: true });
      return;
    }

    try {
      const integrations = await integrationsRepository.listEnabledForSync();
      const integration = integrations[0];
      if (!integration) {
        res.status(503).json({ error: 'no_integration_with_bot_token' });
        return;
      }

      const telegram = new TelegramClient({
        botToken: integration.telegram.botToken,
        disableNotification: true
      });
      const stickers = await telegram.getForumTopicIconStickers();
      const items: IconPreset[] = stickers.map((sticker) => ({
        custom_emoji_id: sticker.customEmojiId,
        emoji: sticker.emoji
      }));
      cachedPresets = { fetchedAt: Date.now(), items };
      res.json({ items, cached: false });
    } catch (error) {
      logger.error({ err: safeErrorContext(error) }, 'Failed to fetch forum topic icon presets');
      res.status(502).json({ error: 'failed_to_fetch_icons' });
    }
  });

  return router;
}
