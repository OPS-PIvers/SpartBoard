import React, { useEffect, useState } from 'react';
import { spaNavigate } from '@/utils/plcPath';
import { LibraryPage } from './LibraryPage';
import { openedFromSidebar } from './libraryRoute';

export const LIBRARY_PATH = '/library';

export const LibraryRouteHost: React.FC = () => {
  const [fromSidebar] = useState(() => openedFromSidebar(window.history.state));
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
