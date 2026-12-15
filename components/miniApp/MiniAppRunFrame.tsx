// A library Mini App running in its sandboxed frame, downloading a big app's HTML from Drive first.
import React from 'react';
import { useMiniAppHtml } from '@/hooks/useMiniAppHtml';
import type { MiniAppHtmlSource } from '@/utils/miniAppHtmlFile';
import { MiniAppHtmlGate } from './MiniAppHtmlGate';

export const MiniAppRunFrame: React.FC<{
  app: MiniAppHtmlSource & { title: string };
  className?: string;
}> = ({ app, className = '' }) => {
  const state = useMiniAppHtml(app);
  return (
    <MiniAppHtmlGate state={state}>
      {(html) => (
        <iframe
          srcDoc={html}
          className={className}
          // No allow-same-origin: untrusted app HTML would inherit the page's origin.
          sandbox="allow-scripts allow-forms allow-popups allow-modals"
          title={app.title}
        />
      )}
    </MiniAppHtmlGate>
  );
};
