import React from 'react';
import { HeartHandshake, Play } from 'lucide-react';
import { BadgePopover } from '@/components/common/BadgePopover';
import { Button } from '@/components/common/Button';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';

interface HeldForStartBadgeProps {
  studentName: string;
  /** Row key for the trigger's tour anchor. */
  tourRowKey: string;
  onStart: () => void;
  style?: React.CSSProperties;
  iconStyle?: React.CSSProperties;
}

/** C25: a held student's "Waiting for Start" opens why they wait, with Start now beside it. */
export const HeldForStartBadge: React.FC<HeldForStartBadgeProps> = ({
  studentName,
  tourRowKey,
  onStart,
  style,
  iconStyle,
}) => (
  <BadgePopover
    triggerLabel={`Why ${studentName} is waiting for Start`}
    dialogLabel={`${studentName} takes tests with Support staff`}
    triggerAttrs={tourFieldAttr(
      'quiz-monitor.student-held',
      'quiz',
      tourRowKey
    )}
    triggerClassName="touch-target-expand relative"
    panelWidth={280}
    panel={(close) => (
      <>
        <p className="font-bold text-slate-800">
          {studentName} takes tests with Support staff.
        </p>
        <p className="mt-1 text-slate-600">
          Their quiz waits until an adult starts it.
        </p>
        <div className="mt-3 flex justify-center">
          <Button
            size="sm"
            textCase="sentence"
            icon={<Play aria-hidden className="h-4 w-4" />}
            {...tourTypeAttr('quiz-monitor.student-start-now', 'quiz')}
            onClick={() => {
              close();
              onStart();
            }}
          >
            Start now
          </Button>
        </div>
      </>
    )}
  >
    <span
      className="inline-flex items-center font-sans font-medium text-brand-blue-primary"
      style={{ gap: 'min(3px, 0.8cqmin)', ...style }}
    >
      <HeartHandshake aria-hidden className="shrink-0" style={iconStyle} />
      Waiting for Start
    </span>
  </BadgePopover>
);
