import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  loadSpotifySdk,
  SpotifyPlayer,
  SpotifyPlayerState,
} from '@/utils/spotifyPlaybackSdk';
import {
  parseSpotifyResource,
  playOnDevice,
  setRepeatMode,
  setShuffle,
  waitForDeviceRegistration,
} from '@/utils/spotifyAuth';

export interface SpotifyPlaybackTrack {
  name: string;
  artist: string;
  image?: string;
}

export interface UseSpotifyWebPlaybackReturn {
  deviceId: string | null;
  isReady: boolean;
  sdkFailed: boolean;
  currentTrack: SpotifyPlaybackTrack | null;
  isPlaying: boolean;
  repeatMode: number;
  shuffle: boolean;
  togglePlay: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  cycleRepeat: () => Promise<void>;
  toggleShuffle: () => Promise<void>;
}

export function useSpotifyWebPlayback(
  enabled: boolean,
  getAccessToken: () => Promise<string | null>,
  targetUri: string | null
): UseSpotifyWebPlaybackReturn {
  const instanceId = useId();
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [repeatMode, setRepeatModeState] = useState(0);
  const [shuffle, setShuffleState] = useState(false);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<SpotifyPlaybackTrack | null>(
    null
  );
  const playerRef = useRef<SpotifyPlayer | null>(null);
  const deviceIdRef = useRef<string | null>(null);
  const repeatModeRef = useRef(0);
  const shuffleRef = useRef(false);

  const getAccessTokenRef = useRef(getAccessToken);
  const targetUriRef = useRef(targetUri);
  useLayoutEffect(() => {
    getAccessTokenRef.current = getAccessToken;
    targetUriRef.current = targetUri;
  });

  useEffect(() => {
    if (!enabled) return;

    let destroyed = false;
    let pollGeneration = 0;

    const disconnectActivePlayer = () => {
      try {
        playerRef.current?.disconnect();
      } catch {
        /* SDK can throw during teardown — best-effort */
      }
      playerRef.current = null;
    };

    const failSdk = () => {
      if (destroyed) return;
      pollGeneration++;
      disconnectActivePlayer();
      deviceIdRef.current = null;
      setDeviceId(null);
      setSdkFailed(true);
    };

    loadSpotifySdk(
      async () => {
        if (destroyed || !window.Spotify) return;
        setSdkFailed(false);
        const player = new window.Spotify.Player({
          name: `SpartBoard (${instanceId})`,
          getOAuthToken: (cb) => {
            void getAccessTokenRef.current().then((t) => {
              if (t) cb(t);
            });
          },
          volume: 0.5,
        });

        player.addListener('ready', ({ device_id }) => {
          if (destroyed) return;
          const myGeneration = ++pollGeneration;
          const isStillCurrent = () =>
            !destroyed && pollGeneration === myGeneration;
          void waitForDeviceRegistration(
            () => getAccessTokenRef.current(),
            device_id,
            () => !isStillCurrent()
          )
            .then((registered) => {
              if (!isStillCurrent()) return;
              if (registered) {
                deviceIdRef.current = device_id;
                setDeviceId(device_id);
              } else {
                failSdk();
              }
            })
            .catch(() => {
              if (!isStillCurrent()) return;
              failSdk();
            });
        });
        player.addListener('not_ready', () => {
          if (destroyed) return;
          pollGeneration++;
          deviceIdRef.current = null;
          setDeviceId(null);
        });
        player.addListener('player_state_changed', (s: SpotifyPlayerState) => {
          if (destroyed || !s) return;
          setIsPlaying(!s.paused);
          const rm = s.repeat_mode ?? 0;
          repeatModeRef.current = rm;
          setRepeatModeState(rm);
          const sh = s.shuffle ?? false;
          shuffleRef.current = sh;
          setShuffleState(sh);
          const t = s.track_window?.current_track;
          setCurrentTrack(
            t
              ? {
                  name: t.name,
                  artist: t.artists?.map((a) => a.name).join(', ') ?? '',
                  image: t.album?.images?.[0]?.url,
                }
              : null
          );
        });
        player.addListener('initialization_error', failSdk);
        player.addListener('authentication_error', failSdk);
        player.addListener('account_error', failSdk);
        player.addListener('playback_error', (e) => {
          if (destroyed) return;
          console.warn('[useSpotifyWebPlayback] playback_error (transient)', e);
        });

        try {
          const connected = await player.connect();
          if (destroyed) {
            try {
              player.disconnect();
            } catch {
              /* best-effort */
            }
            return;
          }
          if (!connected) {
            try {
              player.disconnect();
            } catch {
              /* best-effort */
            }
            failSdk();
            return;
          }
          playerRef.current = player;
        } catch {
          try {
            player.disconnect();
          } catch {
            /* best-effort */
          }
          failSdk();
        }
      },
      () => {
        failSdk();
      }
    );

    return () => {
      destroyed = true;
      pollGeneration++;
      disconnectActivePlayer();
      deviceIdRef.current = null;
      setDeviceId(null);
      setIsPlaying(false);
      repeatModeRef.current = 0;
      setRepeatModeState(0);
      shuffleRef.current = false;
      setShuffleState(false);
    };
  }, [enabled, instanceId]);

  const togglePlay = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    if (!currentTrack && targetUriRef.current && deviceIdRef.current) {
      const token = await getAccessTokenRef.current();
      if (!token) return;
      const uri = targetUriRef.current;
      const parsed = parseSpotifyResource(uri);
      const payload =
        parsed?.type === 'track' ? { uris: [uri] } : { contextUri: uri };
      try {
        await playOnDevice(token, deviceIdRef.current, payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'spotify-premium-required') {
          setSdkFailed(true);
        } else {
          console.warn(
            '[useSpotifyWebPlayback.togglePlay] first-play failed',
            err
          );
        }
      }
      return;
    }
    try {
      await player.togglePlay();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'spotify-premium-required') {
        setSdkFailed(true);
      }
    }
  }, [currentTrack]);

  const next = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      await player.nextTrack();
    } catch (err) {
      console.warn('[useSpotifyWebPlayback.next] failed', err);
    }
  }, []);

  const previous = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      await player.previousTrack();
    } catch (err) {
      console.warn('[useSpotifyWebPlayback.previous] failed', err);
    }
  }, []);

  const cycleRepeat = useCallback(async () => {
    const device = deviceIdRef.current;
    if (!device) return;
    const token = await getAccessTokenRef.current();
    if (!token) return;
    const nextMode =
      repeatModeRef.current === 0 ? 2 : repeatModeRef.current === 2 ? 1 : 0;
    const nextState =
      nextMode === 2 ? 'track' : nextMode === 1 ? 'context' : 'off';
    try {
      await setRepeatMode(token, device, nextState);
    } catch (err) {
      console.warn('[useSpotifyWebPlayback.cycleRepeat] failed', err);
    }
  }, []);

  const toggleShuffle = useCallback(async () => {
    const device = deviceIdRef.current;
    if (!device) return;
    const token = await getAccessTokenRef.current();
    if (!token) return;
    try {
      await setShuffle(token, device, !shuffleRef.current);
    } catch (err) {
      console.warn('[useSpotifyWebPlayback.toggleShuffle] failed', err);
    }
  }, []);

  return {
    deviceId,
    isReady: deviceId !== null,
    sdkFailed,
    currentTrack,
    isPlaying,
    repeatMode,
    shuffle,
    togglePlay,
    next,
    previous,
    cycleRepeat,
    toggleShuffle,
  };
}
