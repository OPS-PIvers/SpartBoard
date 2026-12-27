export const extractGoogleFileId = (url: string): string | null => {
  if (!url) return null;
  const trimmedUrl = url.trim();

  const fileIdMatch = /\/(?:d|vids|file\/d)\/([a-zA-Z0-9_-]+)/.exec(trimmedUrl);
  if (fileIdMatch) {
    return fileIdMatch[1];
  }

  const idParamMatch = /[?&]id=([a-zA-Z0-9_-]+)/.exec(trimmedUrl);
  if (idParamMatch) {
    return idParamMatch[1];
  }

  return null;
};
export const getOriginUrl = (): string => {
  return typeof window !== 'undefined' ? window.location.origin : '';
};

export const getJoinUrl = (): string => {
  const origin = getOriginUrl();
  return origin ? `${origin}/join` : '/join';
};

export const withPreviewFlag = (baseUrl: string): string => {
  const fallbackOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  const url = new URL(baseUrl, fallbackOrigin);
  url.searchParams.set('preview', '1');
  return url.toString();
};

export const ensureProtocol = (url: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

export const isGoogleFileUrl = (raw: string): boolean => {
  let url: URL;
  try {
    url = new URL(ensureProtocol(raw));
  } catch {
    return false;
  }
  if (!['docs.google.com', 'drive.google.com'].includes(url.hostname))
    return false;
  return (
    extractGoogleFileId(`${url.pathname}${url.search}`) !== null ||
    /\/folders\/[\w-]+/.test(url.pathname)
  );
};

const embedHostname = (url: string): string => {
  try {
    return new URL(ensureProtocol(url)).hostname.toLowerCase();
  } catch {
    return '';
  }
};

const unwrapGoogleRedirect = (url: string): string => {
  try {
    const parsed = new URL(ensureProtocol(url));
    if (!/(?:^|\.)google\.[a-z.]+$/i.test(parsed.hostname)) return url;
    if (parsed.pathname !== '/url') return url;
    const target =
      parsed.searchParams.get('q') ?? parsed.searchParams.get('url');
    if (!target || !/^https?:\/\//i.test(target)) return url;
    const targetHost = new URL(target).hostname.toLowerCase();
    if (/(?:^|\.)google\.com$/.test(targetHost)) return target;
  } catch {
    // Not parseable — leave it alone
  }
  return url;
};

const PUBLISHED_TO_WEB =
  /^\/(document|presentation|spreadsheets)\/d\/e\/([a-zA-Z0-9_-]+)(?:\/([a-z]+))?/;

export const convertToEmbedUrl = (url: string): string => {
  if (!url) return '';
  const trimmedUrl = unwrapGoogleRedirect(url.trim());
  const host = embedHostname(trimmedUrl);

  const ytWatchMatch =
    /(?:https?:\/\/)?(?:www\.)?youtube\.com\/watch(?:\?[^#]*[?&])??[?&]?v=([a-zA-Z0-9_-]{11})/.exec(
      trimmedUrl
    );
  const ytShortMatch = /(?:https?:\/\/)?youtu\.be\/([a-zA-Z0-9_-]{11})/.exec(
    trimmedUrl
  );
  const ytMatch = ytWatchMatch ?? ytShortMatch;
  if (ytMatch) {
    return `https://www.youtube.com/embed/${ytMatch[1]}`;
  }

  const ytLiveMatch =
    /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com|youtu\.be)\/live\/([a-zA-Z0-9_-]{11})/.exec(
      trimmedUrl
    );
  if (ytLiveMatch) {
    return `https://www.youtube.com/embed/${ytLiveMatch[1]}`;
  }

  const driveFileMatch = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(
    trimmedUrl
  );
  if (driveFileMatch) {
    return `https://drive.google.com/file/d/${driveFileMatch[1]}/preview`;
  }

  const driveOpenMatch =
    /drive\.google\.com\/open\?(?:.*&)?id=([a-zA-Z0-9_-]+)/.exec(trimmedUrl);
  if (driveOpenMatch) {
    return `https://drive.google.com/file/d/${driveOpenMatch[1]}/preview`;
  }

  const vidsMatch =
    /vids\.google\.com\/(?:u\/\d+\/)?vids\/([a-zA-Z0-9_-]+)/.exec(trimmedUrl);
  if (vidsMatch) {
    return `https://vids.google.com/vids/${vidsMatch[1]}/preview`;
  }

  if (host === 'docs.google.com') {
    try {
      const parsed = new URL(ensureProtocol(trimmedUrl));

      const published = PUBLISHED_TO_WEB.exec(parsed.pathname);
      if (published) {
        const [, kind, token, view] = published;
        if (kind === 'presentation' && view !== 'embed') {
          parsed.pathname = `/presentation/d/e/${token}/embed`;
          return parsed.toString();
        }
        return trimmedUrl;
      }

      if (parsed.pathname.includes('/document/')) {
        const docIdMatch = /\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(
          parsed.pathname
        );
        if (docIdMatch) {
          const docId = docIdMatch[1];
          parsed.pathname = `/document/d/${docId}/edit`;
          parsed.searchParams.set('rm', 'minimal');

          const tabMatch = /[?&]tab=([^&]+)/.exec(trimmedUrl);
          if (tabMatch) {
            parsed.searchParams.set('tab', tabMatch[1]);
          }

          return parsed.toString();
        }
      }

      if (parsed.pathname.includes('/presentation/')) {
        const slideIdMatch =
          /\/presentation\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(
            parsed.pathname
          );
        if (slideIdMatch) {
          const slideId = slideIdMatch[1];
          parsed.pathname = `/presentation/d/${slideId}/preview`;
          parsed.search = '';
          parsed.hash = '';
          return parsed.toString();
        }
      }

      if (parsed.pathname.includes('/spreadsheets/')) {
        const sheetIdMatch =
          /\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/.exec(
            parsed.pathname
          );
        if (sheetIdMatch) {
          const sheetId = sheetIdMatch[1];
          parsed.pathname = `/spreadsheets/d/${sheetId}/preview`;
          return parsed.toString();
        }
      }

      if (parsed.pathname.includes('/forms/')) {
        parsed.searchParams.set('embedded', 'true');
        return parsed.toString();
      }
    } catch (_e) {
      // Fallback if URL constructor fails
    }
  }

  return trimmedUrl;
};

export const withGoogleDocsToolbar = (embedUrl: string): string => {
  try {
    const parsed = new URL(embedUrl);
    if (!parsed.pathname.includes('/document/d/')) return embedUrl;
    parsed.searchParams.delete('rm');
    return parsed.toString();
  } catch {
    return embedUrl;
  }
};
