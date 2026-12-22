import { isGlobalFeatureGranted } from '../featureGrant';
import { safeErr } from '../safeLog';
import type { ToolContext } from './activity';

export const MINI_APP_SLIM_COPIES_FEATURE = 'mini-app-slim-copies';
const SETTINGS_PATH = 'admin_settings/mini_app_slim_copies';

export async function slimMiniAppCopiesOn(ctx: ToolContext): Promise<boolean> {
  try {
    const settings = await ctx.db.doc(SETTINGS_PATH).get();
    if (settings.get('enabled') !== true) return false;
    return await isGlobalFeatureGranted(
      ctx.db,
      MINI_APP_SLIM_COPIES_FEATURE,
      ctx.email,
      ctx.uid
    );
  } catch (err) {
    console.error('[mcpServer] mini app slim switch unreadable', safeErr(err));
    return false;
  }
}
