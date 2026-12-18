import { LTI } from './config';

export const MESSAGE_TYPE_DL_RESPONSE = 'LtiDeepLinkingResponse';

export interface ContentItem {
  type: 'ltiResourceLink';
  url: string;
  title: string;
  custom?: Record<string, string>;
  lineItem?: { scoreMaximum: number; label: string };
  submission?: { endDateTime: string };
}

export function dueAtToSubmissionEndDateTime(
  dueAtMs: number | undefined
): string | null {
  if (
    typeof dueAtMs !== 'number' ||
    !Number.isFinite(dueAtMs) ||
    dueAtMs <= 0
  ) {
    return null;
  }
  return new Date(dueAtMs).toISOString();
}

export function buildQuizContentItem(opts: {
  launchUrl: string;
  title: string;
  custom: Record<string, string>;
  maxPoints?: number;
  dueAtMs?: number;
}): ContentItem {
  const item: ContentItem = {
    type: 'ltiResourceLink',
    url: opts.launchUrl,
    title: opts.title,
    custom: opts.custom,
  };
  if (typeof opts.maxPoints === 'number' && opts.maxPoints > 0) {
    item.lineItem = { scoreMaximum: opts.maxPoints, label: opts.title };
  }
  const endDateTime = dueAtToSubmissionEndDateTime(opts.dueAtMs);
  if (endDateTime) {
    item.submission = { endDateTime };
  }
  return item;
}

export function buildDeepLinkResponseClaims(opts: {
  deploymentId: string;
  nonce: string;
  data?: string;
  contentItems: ContentItem[];
}): Record<string, unknown> {
  const claims: Record<string, unknown> = {
    [LTI.MESSAGE_TYPE]: MESSAGE_TYPE_DL_RESPONSE,
    [LTI.VERSION]: '1.3.0',
    [LTI.DEPLOYMENT_ID]: opts.deploymentId,
    [LTI.DL_CONTENT_ITEMS]: opts.contentItems,
    nonce: opts.nonce,
  };
  if (opts.data) claims[LTI.DL_DATA] = opts.data;
  return claims;
}

export function isSchoologyReturnUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)schoology\.com$/.test(u.hostname);
  } catch {
    return false;
  }
}
