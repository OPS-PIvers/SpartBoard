import { slugify } from './slug';

export const SHORT_LINK_PREFIX = '/r/';

export const buildShortUrl = (code: string): string => {
  if (typeof window === 'undefined') return SHORT_LINK_PREFIX + code;
  return `${window.location.origin}${SHORT_LINK_PREFIX}${code}`;
};

export const MIN_SLUG_LENGTH = 2;
export const MAX_SLUG_LENGTH = 32;
export const MAX_DESTINATION_LENGTH = 2048;
export const RANDOM_CODE_LENGTH = 8;

export const RESERVED_SLUGS: readonly string[] = [
  'r',
  'admin',
  'api',
  'join',
  'quiz',
  'activity',
  'activity-wall',
  'guided-learning',
  'miniapp',
  'nextup',
  'remote',
  'invite',
  'plc-invite',
  'student',
  'my-assignments',
];

export type SlugValidationResult =
  { ok: true; slug: string } | { ok: false; reason: string };

export type DestinationValidationResult =
  { ok: true; url: string } | { ok: false; reason: string };

export const validateSlug = (raw: string): SlugValidationResult => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Slug cannot be empty.' };
  }

  const normalized = slugify(trimmed);
  if (!normalized) {
    return {
      ok: false,
      reason: 'Slug must contain at least one letter or number.',
    };
  }

  if (normalized.length < MIN_SLUG_LENGTH) {
    return {
      ok: false,
      reason: `Slug must be at least ${MIN_SLUG_LENGTH} characters.`,
    };
  }

  if (normalized.length > MAX_SLUG_LENGTH) {
    return {
      ok: false,
      reason: `Slug must be at most ${MAX_SLUG_LENGTH} characters.`,
    };
  }

  if (RESERVED_SLUGS.includes(normalized)) {
    return {
      ok: false,
      reason: `"${normalized}" is reserved. Pick a different slug.`,
    };
  }

  return { ok: true, slug: normalized };
};

export const validateDestination = (
  raw: string
): DestinationValidationResult => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: 'Destination URL is required.' };
  }

  if (trimmed.length > MAX_DESTINATION_LENGTH) {
    return {
      ok: false,
      reason: `URL is too long (max ${MAX_DESTINATION_LENGTH} characters).`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: 'Enter a complete URL including https://',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reason: 'Only http and https URLs are allowed.',
    };
  }

  return { ok: true, url: parsed.toString() };
};

const UUID_HEX_LENGTH = 32;

export const generateRandomCode = (
  length: number = RANDOM_CODE_LENGTH
): string => {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.randomUUID && length <= UUID_HEX_LENGTH) {
    return cryptoObj
      .randomUUID()
      .replace(/-/g, '')
      .slice(0, length)
      .toLowerCase();
  }
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(Math.ceil(length / 2));
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, length);
  }
  throw new Error(
    'No secure random source available — Web Crypto API is required to generate short codes.'
  );
};
