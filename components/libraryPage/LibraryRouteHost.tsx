import React, { useCallback } from 'react';
import { spaNavigate } from '@/utils/plcPath';
import { LibraryPage } from './LibraryPage';

export const LIBRARY_PATH = '/library';

/** `/library`, mounted over the board inside the teacher shell like the Gradebook. */
export const LibraryRouteHost: React.FC = () => {
  const close = useCallback(() => spaNavigate('/'), []);
  return <LibraryPage onClose={close} />;
};
