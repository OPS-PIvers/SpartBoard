import React, { useEffect, useState } from 'react';
import { spaNavigate } from '@/utils/plcPath';
import { LibraryPage } from './LibraryPage';
import { openedFromSidebar } from './libraryRoute';

export const LIBRARY_PATH = '/library';

/** `/library`, mounted over the board inside the teacher shell like the Gradebook. */
export const LibraryRouteHost: React.FC = () => {
  const [fromSidebar] = useState(() => openedFromSidebar(window.history.state));
  // Back from a sidebar visit returns to the board with the menu open again.
  useEffect(() => {
    if (!fromSidebar) return;
    return () => {
      if (window.location.pathname === '/') {
        window.dispatchEvent(new CustomEvent('open-sidebar'));
      }
    };
  }, [fromSidebar]);
  const close = () => {
    if (fromSidebar) window.history.back();
    else spaNavigate('/');
  };
  return <LibraryPage onClose={close} />;
};
