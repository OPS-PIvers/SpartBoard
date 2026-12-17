import { useCallback, useContext } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import {
  useDashboardActions,
  useDashboardCanvasStateGetter,
} from '@/context/dashboardCanvasStore';
import { logError } from '@/utils/logError';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type {
  AddWidgetOverrides,
  LinkTarget,
  MiniAppItem,
  WidgetType,
} from '@/types';
import { LINKABLE_LIBRARIES, normalizeUrl, widgetItemId } from './linkTargets';

type Config = Record<string, unknown>;

/** The config that puts a library item on its widget, the same way the widget's own library does. */
async function itemConfig(
  type: WidgetType,
  id: string,
  title: string,
  uid: string
): Promise<Config | null> {
  switch (type) {
    case 'quiz':
      return {
        view: 'manager',
        managerTab: 'library',
        selectedQuizId: id,
        selectedQuizTitle: title,
        selectedQuizOwnerUid: uid,
        pendingPreviewQuizId: id,
      };
    case 'video-activity':
      return {
        view: 'manager',
        selectedActivityId: id,
        selectedActivityTitle: title,
        selectedActivityOwnerUid: uid,
      };
    case 'flashcards':
      return { view: 'present', presentSetId: id, presentSetOwnerUid: uid };
    case 'guided-learning':
      return { view: 'player', playerSetId: id, playerSetOwnerUid: uid };
    case 'activity-wall':
      return { activeActivityId: id, activeActivityOwnerUid: uid };
    case 'miniApp': {
      const snap = await getDoc(doc(db, 'users', uid, 'miniapps', id));
      if (!snap.exists()) return null;
      const app = { ...(snap.data() as MiniAppItem), id };
      return { activeApp: app, activeAppUnsaved: false };
    }
    default:
      return null;
  }
}

/** Opens a link: a web address in a new tab, or a widget (and its item) on the board. */
export function useOpenLinkTarget(): (target: LinkTarget) => void {
  const auth = useContext(AuthContext);
  const uid = auth?.user?.uid;
  const canAccessWidget = auth?.canAccessWidget;
  const { addWidget, updateWidget, bringToFront, addToast } =
    useDashboardActions();
  const getCanvas = useDashboardCanvasStateGetter();

  return useCallback(
    (target: LinkTarget) => {
      if (target.kind === 'url') {
        const url = normalizeUrl(target.url);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      const { activeDashboard, isActiveBoardReadOnly } = getCanvas();
      const widgets = activeDashboard?.widgets ?? [];
      const { widgetType, itemId } = target;
      const existing = widgets.find(
        (w) =>
          w.type === widgetType &&
          (!itemId ||
            widgetItemId(widgetType, w.config as unknown as Config) === itemId)
      );
      if (existing) {
        if (existing.minimized) updateWidget(existing.id, { minimized: false });
        bringToFront(existing.id);
        return;
      }
      if (isActiveBoardReadOnly) {
        addToast('This board is view-only.', 'error');
        return;
      }
      const known = Object.hasOwn(WIDGET_DEFAULTS, widgetType);
      if (!known || !canAccessWidget?.(widgetType)) {
        addToast("This widget isn't available to you.", 'error');
        return;
      }
      if (!itemId || !LINKABLE_LIBRARIES[widgetType] || !uid) {
        addWidget(widgetType);
        return;
      }
      void itemConfig(widgetType, itemId, target.itemTitle ?? 'Untitled', uid)
        .then((config) => {
          if (!config) {
            addToast('This item is no longer in your library.', 'error');
            return;
          }
          addWidget(widgetType, {
            config: config as AddWidgetOverrides['config'],
          });
        })
        .catch((err: unknown) => {
          logError('useOpenLinkTarget', err, { widgetType });
          addToast("Couldn't open this link. Try again.", 'error');
        });
    },
    [
      getCanvas,
      updateWidget,
      bringToFront,
      addWidget,
      addToast,
      uid,
      canAccessWidget,
    ]
  );
}
