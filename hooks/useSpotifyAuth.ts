import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/context/useAuth';
import {
  ConnectOutcome,
  cacheAccessToken,
  clearAccessTokenCache,
  disconnectSpotify,
  DisconnectOutcome,
  exchangeSpotifyCode,
  fetchSpotifyProfile,
  getValidAccessToken,
  getValidAccessTokenOrNull,
  prettifyConnectErrorReason,
  runSpotifyAuthPopup,
  SpotifyUserProfile,
} from '@/utils/spotifyAuth';

export type SpotifyConnectionState =
  | { status: 'unknown' }
  | { status: 'disconnected' }
  | { status: 'connected'; profile: SpotifyUserProfile }
  | { status: 'connecting' }
  | { status: 'error'; message: string };

export interface UseSpotifyAuth {
  state: SpotifyConnectionState;
  isConnected: boolean;
  isPremium: boolean;
  connect: () => Promise<ConnectOutcome>;
  disconnect: () => Promise<DisconnectOutcome>;
  getAccessToken: () => Promise<string | null>;
}

let sharedState: SpotifyConnectionState = { status: 'unknown' };
const subscribers = new Set<(s: SpotifyConnectionState) => void>();
let initializedForUid: string | null = null;
let inflight: { uid: string; promise: Promise<void> } | null = null;

function setSharedState(next: SpotifyConnectionState): void {
  sharedState = next;
  subscribers.forEach((cb) => cb(next));
}

function initializeForUid(uid: string): Promise<void> {
  if (initializedForUid === uid && sharedState.status !== 'unknown') {
    return Promise.resolve();
  }
  if (inflight && inflight.uid === uid) return inflight.promise;
  initializedForUid = uid;
  const promise = (async () => {
    setSharedState({ status: 'unknown' });
    const result = await getValidAccessToken();
    if (initializedForUid !== uid) return;
    if (result.status === 'needs-consent') {
      setSharedState({ status: 'disconnected' });
      return;
    }
    if (result.status === 'transient') {
      setSharedState({ status: 'error', message: result.message });
      return;
    }
    if (result.status === 'no-cache-bump') {
      return;
    }
    try {
      const profile = await fetchSpotifyProfile(result.token);
      if (initializedForUid !== uid) return;
      setSharedState({ status: 'connected', profile });
    } catch (err) {
      if (initializedForUid !== uid) return;
      setSharedState({
        status: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  })().finally(() => {
    if (inflight && inflight.uid === uid) inflight = null;
  });
  inflight = { uid, promise };
  return promise;
}

export function useSpotifyAuth(): UseSpotifyAuth {
  const { user } = useAuth();
  const [state, setState] = useState<SpotifyConnectionState>(sharedState);

  useEffect(() => {
    subscribers.add(setState);
    queueMicrotask(() => {
      setState(sharedState);
    });
    return () => {
      subscribers.delete(setState);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      if (initializedForUid !== null) {
        initializedForUid = null;
        inflight = null;
        clearAccessTokenCache();
        setSharedState({ status: 'disconnected' });
      }
      return;
    }
    if (initializedForUid !== null && initializedForUid !== user.uid) {
      clearAccessTokenCache();
      initializedForUid = null;
      inflight = null;
      setSharedState({ status: 'unknown' });
    }
    void initializeForUid(user.uid);
  }, [user]);

  const connect = useCallback(async (): Promise<ConnectOutcome> => {
    const startUid = user?.uid ?? null;
    if (!startUid) {
      return { kind: 'error', reason: 'not-signed-in' };
    }
    setSharedState({ status: 'connecting' });

    const popup = await runSpotifyAuthPopup();

    if (initializedForUid !== startUid) {
      return { kind: 'cancelled' };
    }

    if (popup.kind === 'cancelled') {
      setSharedState({ status: 'disconnected' });
      return { kind: 'cancelled' };
    }
    if (popup.kind === 'error') {
      setSharedState({
        status: 'error',
        message: prettifyConnectErrorReason(popup.reason),
      });
      return { kind: 'error', reason: popup.reason };
    }

    const outcome = await exchangeSpotifyCode({
      code: popup.code,
      codeVerifier: popup.codeVerifier,
      redirectUri: popup.redirectUri,
    });

    if (initializedForUid !== startUid) return { kind: 'cancelled' };

    if (outcome.kind === 'success') {
      cacheAccessToken(outcome.result.accessToken, outcome.result.expiresIn);
      try {
        const profile = await fetchSpotifyProfile(outcome.result.accessToken);
        if (initializedForUid !== startUid) return { kind: 'cancelled' };
        setSharedState({ status: 'connected', profile });
      } catch (err) {
        if (initializedForUid !== startUid) return { kind: 'cancelled' };
        setSharedState({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } else if (outcome.kind === 'needs-consent') {
      setSharedState({
        status: 'error',
        message: `Spotify needs re-consent (${outcome.cause}). Try connecting again.`,
      });
    } else if (outcome.kind === 'error') {
      setSharedState({
        status: 'error',
        message: prettifyConnectErrorReason(outcome.reason),
      });
    } else {
      setSharedState({ status: 'disconnected' });
    }
    return outcome;
  }, [user]);

  const disconnect = useCallback(async (): Promise<DisconnectOutcome> => {
    const result = await disconnectSpotify();
    if (result.ok) {
      setSharedState({ status: 'disconnected' });
    } else {
      setSharedState({ status: 'error', message: result.message });
    }
    return result;
  }, []);

  const getAccessToken = useCallback(() => getValidAccessTokenOrNull(), []);

  return {
    state,
    isConnected: state.status === 'connected',
    isPremium: state.status === 'connected' && state.profile.isPremium,
    connect,
    disconnect,
    getAccessToken,
  };
}
