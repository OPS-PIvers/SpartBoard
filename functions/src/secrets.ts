import { defineSecret } from 'firebase-functions/params';

export const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
export const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
export const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');
export const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);
export const GOOGLE_OAUTH_CLIENT_ID = defineSecret('GOOGLE_OAUTH_CLIENT_ID');
export const GOOGLE_OAUTH_CLIENT_SECRET = defineSecret(
  'GOOGLE_OAUTH_CLIENT_SECRET'
);
export const GOOGLE_OAUTH_REFRESH_TOKEN_KEY = defineSecret(
  'GOOGLE_OAUTH_REFRESH_TOKEN_KEY'
);
export const TOUR_ANCHOR_API_TOKEN = defineSecret('TOUR_ANCHOR_API_TOKEN');
export const CLAUDE_TOUR_ROUTINE_TRIGGER_TOKEN = defineSecret(
  'CLAUDE_TOUR_ROUTINE_TRIGGER_TOKEN'
);
export const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
export const OPENWEATHER_API_KEY = defineSecret('OPENWEATHER_API_KEY');
export const PEXELS_API_KEY = defineSecret('PEXELS_API_KEY');
