import { convertToEmbedUrl } from '@/utils/urlHelpers';
import type { HelpEmbedType } from '@/types/helpCenter';

export const HELP_IFRAME_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-same-origin';

export const isAllowedHelpUrl = (url: string): boolean => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};

// Exact host or a true subdomain. `includes` would accept youtube.com.evil.com,
// which helpIframeSandbox below then trusts with allow-same-origin.
const isHost = (host: string, domain: string): boolean =>
  host === domain || host.endsWith(`.${domain}`);

export const inferHelpEmbedType = (url: string): HelpEmbedType => {
  const trimmed = url.trim();
  let host: string;
  let path: string;
  try {
    const parsed = new URL(trimmed);
    host = parsed.hostname;
    path = parsed.pathname;
  } catch {
    return 'other';
  }
  const isYouTube =
    isHost(host, 'youtube.com') ||
    isHost(host, 'youtube-nocookie.com') ||
    isHost(host, 'youtu.be');
  if (isYouTube) return 'youtube';
  if (isHost(host, 'docs.google.com')) {
    if (path.startsWith('/document')) return 'doc';
    if (path.startsWith('/presentation')) return 'slides';
    if (path.startsWith('/spreadsheets')) return 'sheet';
  }
  if (isHost(host, 'drive.google.com') && path.includes('/file'))
    return 'drive';
  if (path.toLowerCase().endsWith('.pdf')) return 'pdf';
  return 'other';
};

// 'other' and 'pdf' can be any admin-entered host: never pair allow-same-origin with allow-scripts there.
export const helpIframeSandbox = (embedType: HelpEmbedType | null): string =>
  embedType === 'other' || embedType === 'pdf'
    ? 'allow-scripts allow-forms allow-popups'
    : HELP_IFRAME_SANDBOX;

export const toHelpEmbedSrc = (url: string): string => convertToEmbedUrl(url);
