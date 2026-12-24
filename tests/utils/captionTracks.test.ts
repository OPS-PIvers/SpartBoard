import { describe, expect, it, vi } from 'vitest';
import { captionTrackOf, pickCaptionTrack } from '@/utils/captionTracks';
import type { YTPlayer } from '@/utils/youtube';

const written = (languageCode: string) => ({ languageCode });
const automatic = (languageCode: string) => ({ languageCode, kind: 'asr' });

describe('pickCaptionTrack', () => {
  it('picks the viewer language over the first one in the list', () => {
    const list = [written('ar'), written('en'), written('es')];
    expect(pickCaptionTrack(list, ['en-US', 'en'])).toEqual(written('en'));
    expect(pickCaptionTrack(list, ['es-MX'])).toEqual(written('es'));
  });

  it('falls back to English, then to the first track', () => {
    expect(pickCaptionTrack([written('ar'), written('en-GB')], ['so'])).toEqual(
      written('en-GB')
    );
    expect(pickCaptionTrack([written('ar')], ['en'])).toEqual(written('ar'));
    expect(pickCaptionTrack([], ['en'])).toBeNull();
  });

  it('follows the spoken language when automatic captions reveal it', () => {
    expect(pickCaptionTrack([written('en'), automatic('es')], ['en'])).toEqual(
      automatic('es')
    );
  });

  it('prefers written captions to automatic ones', () => {
    expect(
      pickCaptionTrack([automatic('en'), written('en')], ['en-US'])
    ).toEqual(written('en'));
  });
});

describe('captionTrackOf', () => {
  const playerWith = (track: unknown, tracklist: unknown) =>
    ({
      getOption: vi.fn((_: string, option: string) =>
        option === 'track' ? track : tracklist
      ),
    }) as unknown as YTPlayer;

  it('ignores a remembered track when the video lists its own', () => {
    expect(
      captionTrackOf(playerWith(written('ar'), [written('ar'), written('en')]))
    ).toEqual(written('en'));
  });

  it('ignores a remembered machine translation', () => {
    const translated = { ...written('en'), translationLanguage: { a: 'ar' } };
    expect(captionTrackOf(playerWith(translated, []))).toBeNull();
    expect(captionTrackOf(playerWith(written('en'), []))).toEqual(
      written('en')
    );
  });
});
