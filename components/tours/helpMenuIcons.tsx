import { Circle } from 'lucide-react';
import { Footprints } from 'lucide-react';

export const TourIcon: React.FC<{ size?: number; className?: string }> = ({
  size,
  className,
}) => (
  <Footprints
    size={size}
    className={`${className ?? ''} text-brand-blue-primary`}
    aria-hidden="true"
  />
);

export const RecordIcon: React.FC<{ size?: number; className?: string }> = ({
  size,
  className,
}) => (
  <Circle
    size={size}
    className={`${className ?? ''} fill-brand-red-primary text-brand-red-primary`}
    aria-hidden="true"
  />
);
