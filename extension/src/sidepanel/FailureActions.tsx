// The next step a Tours error offers: Try again, Sign in or Update now.
import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { chromeMuted, secondaryBtn } from '@/components/common/lightChrome';
import type { ExtensionUpdateStatus } from '@/components/tours/web/extensionProtocol';
import type { TourFailure } from '../spartboardApi';

const send = <T,>(msg: object): Promise<T> => chrome.runtime.sendMessage(msg);

const UPDATE_TEXT: Record<ExtensionUpdateStatus | 'pending', string> = {
  pending: 'Checking for an update...',
  available: 'Updating...',
  none: 'Already up to date.',
  throttled: 'Try again in a few minutes.',
};

const UpdateNow: React.FC = () => {
  const [status, setStatus] = useState<
    ExtensionUpdateStatus | 'pending' | null
  >(null);
  const update = async () => {
    setStatus('pending');
    try {
      const out = await send<{ status?: ExtensionUpdateStatus } | undefined>({
        type: 'tours/update',
      });
      setStatus(out?.status ?? 'throttled');
    } catch {
      setStatus('throttled');
    }
  };
  return (
    <>
      <button
        type="button"
        className={secondaryBtn}
        disabled={status === 'pending' || status === 'available'}
        onClick={() => void update()}
      >
        Update now
      </button>
      <p className={chromeMuted} aria-live="polite">
        {status ? UPDATE_TEXT[status] : ''}
      </p>
    </>
  );
};

export const FailureActions: React.FC<{
  why: TourFailure;
  onRetry: () => void;
}> = ({ why, onRetry }) => {
  if (why === 'offline')
    return (
      <button
        type="button"
        className={`${secondaryBtn} inline-flex items-center gap-1.5`}
        onClick={onRetry}
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        Try again
      </button>
    );
  if (why === 'signed-out')
    return (
      <button type="button" className={secondaryBtn} onClick={onRetry}>
        Sign in
      </button>
    );
  if (why === 'needs-update') return <UpdateNow />;
  return null;
};
