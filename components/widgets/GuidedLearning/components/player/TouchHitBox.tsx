import React from 'react';

export const TOUCH_TARGET_PX = 44;

interface Props {
  width?: string;
  round?: boolean;
}

export const TouchHitBox: React.FC<Props> = ({ width, round = false }) => (
  <span
    aria-hidden="true"
    data-gl-hitbox=""
    className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-transparent ${
      round ? 'rounded-full' : ''
    }`}
    style={{
      width: width ?? '100%',
      minWidth: width ? undefined : TOUCH_TARGET_PX,
      height: '100%',
      minHeight: TOUCH_TARGET_PX,
    }}
  />
);
