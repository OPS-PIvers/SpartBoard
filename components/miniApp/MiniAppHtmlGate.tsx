// Shows a big Mini App's loading and download-failed states, then renders the app once its HTML is here.
import React from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/common/Spinner';
import type { MiniAppHtmlState } from '@/hooks/useMiniAppHtml';

export const MiniAppHtmlGate: React.FC<{
  state: MiniAppHtmlState;
  /** `dark` for the student page and other dark surfaces. */
  tone?: 'light' | 'dark';
  children: (html: string) => React.ReactNode;
}> = ({ state, tone = 'light', children }) => {
  if (state.status === 'ready') return <>{children(state.html)}</>;
  const dark = tone === 'dark';
  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center ${dark ? 'text-slate-200' : 'text-slate-600'}`}
    >
      {state.status === 'loading' ? (
        <Spinner
          layout="block"
          tone={dark ? 'onDark' : 'brand'}
          text="Loading app"
        />
      ) : (
        <>
          <p className="max-w-xs text-sm font-medium" role="alert">
            This app couldn&apos;t load. Check your connection, then select Try
            again.
          </p>
          {/* no-tour-anchor: only shown after a failed download */}
          <Button
            variant={dark ? 'secondary' : 'primary'}
            size="sm"
            textCase="sentence"
            icon={<RotateCcw className="h-4 w-4" />}
            onClick={state.retry}
          >
            Try again
          </Button>
        </>
      )}
    </div>
  );
};
