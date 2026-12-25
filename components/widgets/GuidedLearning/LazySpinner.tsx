import { Spinner } from '@/components/common/Spinner';

export const LazySpinner: React.FC = () => (
  <div className="h-full flex items-center justify-center">
    <Spinner
      size="ml"
      style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
      className="text-indigo-400"
    />
  </div>
);
