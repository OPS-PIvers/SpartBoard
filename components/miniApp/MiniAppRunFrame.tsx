// A library Mini App running in its sandboxed frame, downloading a big app's HTML from Drive first.
import React, { useMemo } from 'react';
import { injectStorageShim } from '@/utils/miniAppHelper';
import { useMiniAppHtml } from '@/hooks/useMiniAppHtml';
import type { MiniAppHtmlSource } from '@/utils/miniAppHtmlFile';
import { MiniAppHtmlGate } from './MiniAppHtmlGate';

export const MiniAppRunFrame: React.FC<{
  app: MiniAppHtmlSource & { title: string };
  className?: string;
}> = ({ app, className = '' }) => {
  const state = useMiniAppHtml(app);
  const html = state.status === 'ready' ? state.html : '';
  const srcDoc = useMemo(() => injectStorageShim(html), [html]);
  return (
    <MiniAppHtmlGate state={state}>
      {() => (
        <iframe
          srcDoc={srcDoc}
          className={className}
          // No allow-same-origin: untrusted app HTML would inherit the page's origin.
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          title={app.title}
        />
      )}
    </MiniAppHtmlGate>
  );
};
