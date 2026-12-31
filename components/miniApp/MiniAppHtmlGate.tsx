import React from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Spinner } from '@/components/common/Spinner';
import type { MiniAppHtmlState } from '@/hooks/useMiniAppHtml';

export const MiniAppHtmlGate: React.FC<{
  state: MiniAppHtmlState;
  children: (html: string) => React.ReactNode;
}> = ({ state, children }) => {
  if (state.status === 'ready') return <>{children(state.html)}</>;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center text-slate-600">
      {state.status === 'loading' ? (
        <Spinner layout="block" tone="brand" text="Loading app" />
      ) : (
        <>
          <p className="max-w-xs text-sm font-medium" role="alert">
            This app couldn&apos;t load. Check your connection, then select Try
            again.
          </p>
          {/* no-tour-anchor: only shown after a failed download */}
          <Button
            variant="primary"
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
