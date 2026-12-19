import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { WidgetData, MusicConfig } from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { useDashboard } from '@/context/useDashboard';
import { useSpotifyAuth } from '@/hooks/useSpotifyAuth';
import { useSpotifyWebPlayback } from '@/hooks/useSpotifyWebPlayback';
import { playOnDevice } from '@/utils/spotifyAuth';
import { SpotifyPlayablePick } from './PersonalSpotifyLibraryTab';
import { PersonalSpotifyAdaptiveLayout } from './PersonalSpotifyAdaptiveLayout';

interface Props {
  widget: WidgetData;
}

export const PersonalSpotifyBrowser: React.FC<Props> = ({ widget }) => {
  const config = widget.config as MusicConfig;
  const { layout = 'default' } = config;
  const { updateWidget, selectedWidgetId } = useDashboard();
  const isActive = selectedWidgetId === widget.id;
  const { isPremium, getAccessToken, disconnect, connect } = useSpotifyAuth();

  const currentUri = config.personalSpotifyUrl ?? null;

  const playback = useSpotifyWebPlayback(isPremium, getAccessToken, currentUri);

  const handleReconnect = useCallback(async () => {
    await disconnect();
    await connect();
  }, [disconnect, connect]);

  const pendingPickRef = useRef<SpotifyPlayablePick | null>(null);
  const latestDeviceIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    latestDeviceIdRef.current = playback.deviceId;
  });

  const startPick = useCallback(
    async (pick: SpotifyPlayablePick, token: string, deviceId: string) => {
      const payload =
        pick.type === 'track' ? { uris: [pick.uri] } : { contextUri: pick.uri };
      try {
        await playOnDevice(token, deviceId, payload);
      } catch (err) {
        console.warn('[PersonalSpotifyBrowser.handlePlay] play failed', err);
      }
    },
    []
  );

  const handlePlay = useCallback(
    async (pick: SpotifyPlayablePick) => {
      updateWidget(widget.id, {
        config: { personalSpotifyUrl: pick.uri },
      });
      if (!isPremium) return;
      const token = await getAccessToken();
      if (!token) return;
      const currentDeviceId = latestDeviceIdRef.current;
      if (!currentDeviceId) {
        pendingPickRef.current = pick;
        return;
      }
      await startPick(pick, token, currentDeviceId);
    },
    [updateWidget, widget.id, isPremium, getAccessToken, startPick]
  );

  useEffect(() => {
    if (!playback.deviceId) return;
    const queued = pendingPickRef.current;
    if (!queued) return;
    pendingPickRef.current = null;
    void (async () => {
      const token = await getAccessToken();
      if (!token) return;
      const id = latestDeviceIdRef.current;
      if (!id) {
        pendingPickRef.current = queued;
        return;
      }
      await startPick(queued, token, id);
    })();
  }, [playback.deviceId, getAccessToken, startPick]);

  const playbackProps = {
    url: currentUri,
    thumbnail: config.personalSpotifyThumbnail,
    label: config.personalSpotifyLabel,
    isPremium,
    sdkFailed: playback.sdkFailed,
    isReady: playback.isReady,
    currentTrack: playback.currentTrack,
    isPlaying: playback.isPlaying,
    repeatMode: playback.repeatMode,
    shuffle: playback.shuffle,
    onTogglePlay: () => void playback.togglePlay(),
    onNext: () => void playback.next(),
    onPrevious: () => void playback.previous(),
    onCycleRepeat: () => void playback.cycleRepeat(),
    onToggleShuffle: () => void playback.toggleShuffle(),
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <PersonalSpotifyAdaptiveLayout
          variant={layout}
          isActive={isActive}
          currentUri={currentUri}
          onPlay={handlePlay}
          onReconnect={handleReconnect}
          playbackProps={playbackProps}
        />
      }
    />
  );
};
