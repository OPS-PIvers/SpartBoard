import React, { useCallback, useRef, useState } from 'react';
import { PresentWindow } from '@/components/common/PresentWindow';
import { PresentScreen, PresentData } from './PresentScreen';
import { PresentControls } from './PresentControls';

interface PresentSessionProps extends PresentData {
  hasMedia: boolean;
  onSavePauseMessage: (message: string) => void;
  onBlocked: () => void;
  onExit: () => void;
  showNames?: boolean;
  onToggleNames?: () => void;
}

export const PresentSession: React.FC<PresentSessionProps> = ({
  hasMedia,
  onSavePauseMessage,
  onBlocked,
  onExit,
  showNames: controlledNames,
  onToggleNames,
  ...data
}) => {
  const [localNames, setLocalNames] = useState(false);
  const showNames = controlledNames ?? localNames;
  const winRef = useRef<Window | null>(null);

  const media = useCallback((action: 'play' | 'pause') => {
    const nodes = winRef.current?.document.querySelectorAll(
      '[data-present-root] audio, [data-present-root] video'
    );
    nodes?.forEach((node) => {
      const el = node as HTMLMediaElement;
      if (action === 'pause') el.pause();
      else void el.play().catch(() => undefined);
    });
  }, []);

  return (
    <>
      <PresentControls
        showNames={showNames}
        onToggleNames={onToggleNames ?? (() => setLocalNames((v) => !v))}
        hasMedia={hasMedia}
        onPlayMedia={() => media('play')}
        onPauseMedia={() => media('pause')}
        paused={data.session.status === 'paused'}
        pauseMessage={data.session.pauseMessage ?? ''}
        onSavePauseMessage={onSavePauseMessage}
        onExit={onExit}
      />
      <PresentWindow
        title={data.session.quizTitle}
        onClose={onExit}
        onBlocked={onBlocked}
        onWindowReady={(win) => {
          winRef.current = win;
        }}
      >
        <PresentScreen {...data} showNames={showNames} />
      </PresentWindow>
    </>
  );
};
