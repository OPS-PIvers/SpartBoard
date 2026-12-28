import React from 'react';
import { RoutineGuideStep } from '@/types';
import { getRoutineGuideColor } from '@/config/routineGuide';
import { RoutineIcon } from './RoutineIcon';
export const StepBadge: React.FC<{ step: RoutineGuideStep; size: string }> = ({
  step,
  size,
}) => {
  const color = getRoutineGuideColor(step.color);
  if (step.imageUrl) {
    return (
      <img
        src={step.imageUrl}
        alt=""
        className="shrink-0 object-cover rounded-lg border border-slate-200 bg-white"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="shrink-0 rounded-full flex items-center justify-center"
      style={{
        width: size,
        height: size,
        backgroundColor: color.tint,
        color: color.ink,
      }}
    >
      <RoutineIcon name={step.icon} style={{ width: '55%', height: '55%' }} />
    </span>
  );
};
