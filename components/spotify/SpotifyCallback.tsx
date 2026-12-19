import React, { useEffect, useState } from 'react';

import type { SpotifyCallbackMessage } from '@/utils/spotifyAuth';
import { logError } from '@/utils/logError';
import { Spinner } from '@/components/common/Spinner';

interface InitialState {
  status: 'posting' | 'orphaned';
  message: SpotifyCallbackMessage;
  initialError: string;
}

function computeInitialState(): InitialState {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code') ?? undefined;
  const state = params.get('state') ?? undefined;
  const error = params.get('error') ?? undefined;
  const message: SpotifyCallbackMessage = {
    source: 'spartboard-spotify-callback',
    code,
    state,
    error,
  };
  const opener = window.opener as Window | null;
  const hasOpener = !!opener && !opener.closed;
  return {
    status: hasOpener ? 'posting' : 'orphaned',
    message,
    initialError: error ?? '',
  };
}

export const SpotifyCallback: React.FC = () => {
  const [initial] = useState<InitialState>(computeInitialState);
  const [postError, setPostError] = useState<string | null>(null);

  useEffect(() => {
    if (initial.status !== 'posting') return;
    const opener = window.opener as Window | null;
    if (!opener || opener.closed) return;

    try {
      opener.postMessage(initial.message, window.location.origin);
    } catch (err) {
      logError('SpotifyCallback.postMessage', err);
      queueMicrotask(() =>
        setPostError(err instanceof Error ? err.message : String(err))
      );
      return;
    }

    const t = window.setTimeout(() => {
      try {
        window.close();
      } catch {
        /* ignored */
      }
    }, 100);
    return () => window.clearTimeout(t);
  }, [initial]);

  const showError = postError !== null;
  const orphanedMessage = initial.initialError
    ? `Spotify reported: ${initial.initialError}`
    : 'Return to SpartBoard to finish connecting Spotify.';

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="max-w-sm w-full bg-white rounded-2xl shadow-lg p-8 text-center">
        {showError ? (
          <>
            <h1 className="text-lg font-semibold text-slate-800">
              Something went wrong
            </h1>
            <p className="text-sm text-slate-500 mt-2">{postError}</p>
          </>
        ) : initial.status === 'orphaned' ? (
          <>
            <h1 className="text-lg font-semibold text-slate-800">
              Spotify connection
            </h1>
            <p className="text-sm text-slate-500 mt-2">{orphanedMessage}</p>
            {/* no-tour-anchor: OAuth popup window, never on the board */}
            <button
              type="button"
              onClick={() => window.close()}
              className="mt-4 px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-medium hover:bg-slate-700"
            >
              Close window
            </button>
          </>
        ) : (
          <>
            <Spinner size="xl" className="text-green-600 mx-auto mb-4" />
            <h1 className="text-lg font-semibold text-slate-800">
              Connecting Spotify…
            </h1>
            <p className="text-sm text-slate-500 mt-2">
              You can close this window if it doesn&apos;t close on its own.
            </p>
          </>
        )}
      </div>
    </div>
  );
};
