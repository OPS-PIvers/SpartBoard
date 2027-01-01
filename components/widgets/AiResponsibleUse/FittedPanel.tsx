import React from 'react';
import { useFitText } from './useFitText';

export const FittedPanel: React.FC<{
  title: string;
  body: React.ReactNode;
  fitKey: string;
  color?: string;
}> = ({ title, body, fitKey, color }) => {
  const { boxRef, textRef } = useFitText(`${title}\n${fitKey}`);
  return (
    <div
      className="flex h-full w-full flex-col text-slate-900"
      style={{ backgroundColor: color, padding: 'min(14px, 3cqmin)' }}
    >
      <div
        ref={boxRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <div ref={textRef} className="m-auto w-full break-words text-center">
          <div
            className="font-black leading-tight"
            style={{ fontSize: '0.7em' }}
          >
            {title}
          </div>
          <p className="font-bold leading-snug" style={{ marginTop: '0.4em' }}>
            {body}
          </p>
        </div>
      </div>
    </div>
  );
};
