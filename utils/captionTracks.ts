import type { YTPlayer } from '@/utils/youtube';

export interface CaptionTrack {
  languageCode?: string;
  kind?: string;
  translationLanguage?: unknown;
}

const baseLanguage = (code: string) => code.toLowerCase().split('-')[0];

const isAutomatic = (track: CaptionTrack) => track.kind === 'asr';

function inLanguage(
  tracks: CaptionTrack[],
  language: string
): CaptionTrack | undefined {
  const same = tracks.filter(
    (track) => baseLanguage(track.languageCode ?? '') === baseLanguage(language)
  );
  const written = same.filter((track) => !isAutomatic(track));
  return (
    written.find(
      (track) => track.languageCode?.toLowerCase() === language.toLowerCase()
    ) ??
    written[0] ??
    same[0]
  );
}

export function pickCaptionTrack(
  tracks: CaptionTrack[],
  viewerLanguages: readonly string[]
): CaptionTrack | null {
  const usable = tracks.filter((track) => track.languageCode);
  const written = usable.filter((track) => !isAutomatic(track));
  for (const language of viewerLanguages) {
    const match = inLanguage(written, language);
    if (match) return match;
  }
  const spoken = usable.find(isAutomatic)?.languageCode;
  for (const language of [...(spoken ? [spoken] : []), 'en']) {
    const match = inLanguage(usable, language);
    if (match) return match;
  }
  return usable[0] ?? null;
}

export function captionTrackOf(
  player: YTPlayer,
  known: CaptionTrack | null = null
): CaptionTrack | null {
  try {
    const list = player.getOption?.('captions', 'tracklist') as
      CaptionTrack[] | undefined;
    if (list?.length) {
      const picked = pickCaptionTrack(list, navigator.languages ?? []);
      return known?.languageCode === picked?.languageCode &&
        known?.kind === picked?.kind
        ? known
        : picked;
    }
    if (known) return known;
    const track = player.getOption?.('captions', 'track') as
      CaptionTrack | undefined;
    return track?.languageCode && !track.translationLanguage ? track : null;
  } catch {
    return known;
  }
}

export function showsCaptions(player: YTPlayer): boolean {
  try {
    const track = player.getOption?.('captions', 'track') as
      CaptionTrack | undefined;
    return Boolean(track?.languageCode);
  } catch {
    return false;
  }
}
