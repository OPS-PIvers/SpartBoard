// The sketch canvas's end of the Playground top bar in a Claude chat: message Claude, leave full screen, open in SpartBoard.
import React from 'react';
import { ExternalLink, Minimize2 } from 'lucide-react';
import { MessageBox } from './MessageBox';

interface Props {
  openUrl: string;
  onExitFullscreen: () => void;
  sendText: (text: string) => Promise<boolean>;
  open: (url: string) => void;
}

const iconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/80 hover:bg-white/15 hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70';

export const ChatBar: React.FC<Props> = ({
  openUrl,
  onExitFullscreen,
  sendText,
  open,
}) => (
  <div className="flex min-w-0 items-center gap-1">
    <MessageBox send={sendText} tone="dark" />
    {openUrl && (
      // no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go
      <button
        type="button"
        className={iconBtn}
        onClick={() => open(openUrl)}
        aria-label="Open in SpartBoard"
        title="Open in SpartBoard"
      >
        <ExternalLink className="h-4 w-4" aria-hidden />
      </button>
    )}
    {/* no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go */}
    <button
      type="button"
      className={iconBtn}
      onClick={onExitFullscreen}
      aria-label="Exit full screen"
      title="Exit full screen"
    >
      <Minimize2 className="h-4 w-4" aria-hidden />
    </button>
  </div>
);
