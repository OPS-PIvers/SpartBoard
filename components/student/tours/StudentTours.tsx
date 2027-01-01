import React, { Suspense, lazy } from 'react';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import { useStudentFeatureOpen } from '@/hooks/useStudentFeatureOpen';
import {
  useStudentTourIdentity,
  type StudentTourIdentity,
} from './useStudentTourIdentity';

const StudentTourLayer = lazy(() => import('./StudentTourLayer'));

export const StudentTours: React.FC = () => {
  const identity = useStudentTourIdentity();
  return identity ? <OpenForStudents identity={identity} /> : null;
};

const OpenForStudents: React.FC<{ identity: StudentTourIdentity }> = ({
  identity,
}) => {
  const open = useStudentFeatureOpen('student-live-tours');
  if (!open) return null;
  return (
    <LazyChunkErrorBoundary fallback={() => null}>
      <Suspense fallback={null}>
        <StudentTourLayer identity={identity} />
      </Suspense>
    </LazyChunkErrorBoundary>
  );
};
