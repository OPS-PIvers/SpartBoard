import React, { useState } from 'react';
import { TextField } from '@/components/common/TextField';

import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { MySong } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import {
  MY_SONGS_LIMIT,
  canonicalYouTubeUrl,
  fetchYouTubeDetails,
  parseYouTubeVideoId,
  youTubeThumbnail,
} from './mySongs';
import { Spinner } from '@/components/common/Spinner';
import { BusyLabel } from '@/components/common/BusyLabel';

export const MySongsFooter: React.FC<{
  ctx: CustomRenderCtx;
  songs: readonly MySong[];
  addSong: (song: MySong) => Promise<void>;
  selectSong: (song: MySong) => void;
  error: string | null;
  setError: (error: string | null) => void;
}> = ({ ctx, songs, addSong, selectSong, error, setError }) => {
  const t = (leaf: string) => ctx.t(`widgetSettings.music.${leaf}`);
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const videoId = parseYouTubeVideoId(link);
    if (!videoId) {
      setError(t('mySongsInvalidLink'));
      return;
    }
    const existing = songs.find(
      (song) => song.url === canonicalYouTubeUrl(videoId)
    );
    if (existing) {
      selectSong(existing);
      setLink('');
      setError(null);
      return;
    }
    if (songs.length >= MY_SONGS_LIMIT) {
      setError(t('mySongsLimit'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const details = await fetchYouTubeDetails(videoId);
      if (details === 'unavailable') {
        setError(t('mySongsUnavailable'));
        return;
      }
      const song: MySong = {
        id: crypto.randomUUID(),
        title: details?.title ?? t('mySongsUntitled'),
        channel: details?.channel ?? '',
        url: canonicalYouTubeUrl(videoId),
        thumbnail: youTubeThumbnail(videoId),
        createdAt: Date.now(),
      };
      await addSong(song);
      selectSong(song);
      setLink('');
    } catch (err) {
      console.error('[MySongsFooter] Save failed', err);
      setError(t('mySongsSaveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 mt-1 border-t border-slate-200 bg-white px-4 pt-3 pb-4">
      <form onSubmit={(e) => void handleAdd(e)} className="flex gap-2">
        <TextField
          type="url"
          inputMode="url"
          value={link}
          onChange={(v) => {
            setLink(v);
            if (error) setError(null);
          }}
          placeholder={t('mySongsLinkPlaceholder')}
          aria-label={t('mySongsLinkPlaceholder')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${ctx.id}-my-songs-error` : undefined}
          maxLength={500}
          anchor={tourAttr(
            'widget-settings.music.my-song-link',
            ctx.widget.id,
            ctx.widget.type
          )}
          size="sm"
          className="min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={saving || link.trim() === ''}
          {...tourAttr(
            'widget-settings.music.my-song-add',
            ctx.widget.id,
            ctx.widget.type
          )}
          className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-40"
        >
          <BusyLabel busy={saving} spinner={<Spinner size="xxs" />}>
            {t('mySongsAdd')}
          </BusyLabel>
        </button>
      </form>
      {error && (
        <p
          id={`${ctx.id}-my-songs-error`}
          role="alert"
          className="mt-1.5 text-xxs text-red-600"
        >
          {error}
        </p>
      )}
    </div>
  );
};
