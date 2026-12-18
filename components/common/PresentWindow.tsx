import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlockReload } from '@/utils/reloadBlockers';
import { cloneStyles } from './usePopOutWindow';

interface PresentWindowProps {
  title: string;
  onClose: () => void;
  onBlocked: () => void;
  onWindowReady?: (win: Window | null) => void;
  children: React.ReactNode;
}

export const PresentWindow: React.FC<PresentWindowProps> = ({
  title,
  onClose,
  onBlocked,
  onWindowReady,
  children,
}) => {
  const [mount] = useState(() => {
    const el = document.createElement('div');
    el.dataset.presentRoot = 'true';
    return el;
  });
  const winRef = useRef<Window | null>(null);
  useBlockReload(true, 'present-window');
  const cbRef = useRef({ onClose, onBlocked, onWindowReady });
  useEffect(() => {
    cbRef.current = { onClose, onBlocked, onWindowReady };
  });

  useEffect(() => {
    const win = window.open(
      '',
      'spartboard-present',
      'width=1280,height=800,menubar=no,toolbar=no'
    );
    if (!win) {
      cbRef.current.onBlocked();
      return;
    }
    winRef.current = win;
    cloneStyles(win.document);
    win.document.body.className = 'bg-brand-blue-dark';
    win.document.body.appendChild(mount);
    cbRef.current.onWindowReady?.(win);

    const handleUnload = () => cbRef.current.onClose();
    win.addEventListener('beforeunload', handleUnload);
    return () => {
      win.removeEventListener('beforeunload', handleUnload);
      winRef.current = null;
      cbRef.current.onWindowReady?.(null);
      mount.remove();
      win.close();
    };
    // Mount-once: reopening on prop change would steal focus mid-lesson.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (winRef.current) winRef.current.document.title = title;
  }, [title]);

  return createPortal(children, mount);
};
