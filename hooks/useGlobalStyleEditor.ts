import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GlobalStyle, DEFAULT_GLOBAL_STYLE } from '@/types';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import { useDashboard } from '@/context/useDashboard';

export interface TransparencyControl {
  value: number;
  onChange: (value: number) => void;
}

export interface GlobalStyleEditor {
  currentStyle: GlobalStyle;
  isReadOnly: boolean;
  setField: <K extends keyof GlobalStyle>(
    field: K,
    value: GlobalStyle[K]
  ) => void;
  commit: (next: Partial<GlobalStyle>) => void;
  windowTransparency: TransparencyControl;
  dockTransparency: TransparencyControl;
}

export function useGlobalStyleEditor(): GlobalStyleEditor {
  const { t } = useTranslation();
  const { activeDashboard, setGlobalStyle, isActiveBoardReadOnly, addToast } =
    useDashboard();

  const currentStyle = activeDashboard?.globalStyle ?? DEFAULT_GLOBAL_STYLE;

  const [readOnlyToastShown, setReadOnlyToastShown] = useState(false);
  const [pendingWindow, setPendingWindow] = useState<number | null>(null);
  const [pendingDock, setPendingDock] = useState<number | null>(null);
  const [prevBoardId, setPrevBoardId] = useState(activeDashboard?.id);
  if (activeDashboard?.id !== prevBoardId) {
    setPrevBoardId(activeDashboard?.id);
    setReadOnlyToastShown(false);
    setPendingWindow(null);
    setPendingDock(null);
  }

  const commit = useCallback(
    (next: Partial<GlobalStyle>) => {
      if (isActiveBoardReadOnly) {
        if (!readOnlyToastShown) {
          addToast(
            t('style.readOnlyNotice', {
              defaultValue:
                'This board is read-only. Style changes are not saved.',
            }),
            'info'
          );
          setReadOnlyToastShown(true);
        }
        return;
      }
      setGlobalStyle(next);
    },
    [setGlobalStyle, isActiveBoardReadOnly, readOnlyToastShown, addToast, t]
  );

  const setField = useCallback(
    <K extends keyof GlobalStyle>(field: K, value: GlobalStyle[K]) =>
      commit({ [field]: value }),
    [commit]
  );

  const commitWindowTransparency = useDebouncedCallback(
    (originBoardId: string | undefined, value: number) => {
      if (originBoardId !== activeDashboard?.id) return;
      commit({ windowTransparency: value });
    },
    200
  );
  const commitDockTransparency = useDebouncedCallback(
    (originBoardId: string | undefined, value: number) => {
      if (originBoardId !== activeDashboard?.id) return;
      commit({ dockTransparency: value });
    },
    200
  );

  const [prevCommittedWindow, setPrevCommittedWindow] = useState(
    currentStyle.windowTransparency
  );
  if (prevCommittedWindow !== currentStyle.windowTransparency) {
    setPrevCommittedWindow(currentStyle.windowTransparency);
    if (pendingWindow === currentStyle.windowTransparency) {
      setPendingWindow(null);
    }
  }

  const [prevCommittedDock, setPrevCommittedDock] = useState(
    currentStyle.dockTransparency
  );
  if (prevCommittedDock !== currentStyle.dockTransparency) {
    setPrevCommittedDock(currentStyle.dockTransparency);
    if (pendingDock === currentStyle.dockTransparency) {
      setPendingDock(null);
    }
  }

  return {
    currentStyle,
    isReadOnly: isActiveBoardReadOnly,
    setField,
    commit,
    windowTransparency: {
      value: pendingWindow ?? currentStyle.windowTransparency,
      onChange: (value: number) => {
        setPendingWindow(value);
        commitWindowTransparency(activeDashboard?.id, value);
      },
    },
    dockTransparency: {
      value: pendingDock ?? currentStyle.dockTransparency,
      onChange: (value: number) => {
        setPendingDock(value);
        commitDockTransparency(activeDashboard?.id, value);
      },
    },
  };
}
