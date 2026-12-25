import React, {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { buildingRecordToBuilding } from '@/config/buildings';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useFirstRun } from '@/hooks/useFirstRun';
import { mockTemplateStore } from '@/hooks/useTemplateStore';
import type { AnyTemplate, DashboardTemplate } from '@/types';
import { markStarterBoardDone } from '@/utils/gettingStartedProgress';
import { logError } from '@/utils/logError';
import {
  boardFromTemplate,
  firstBoardId,
  isUntouchedFirstBoard,
  rankStarterTemplates,
  STARTER_BOARD_PREVIEW_EVENT,
  starterBoardAudience,
} from '@/utils/starterBoard';
import { settleStarterBoard } from './starterBoardSettled';
import { StarterBoardDialog } from './StarterBoardDialog';

const loadEnabledTemplates = async (): Promise<AnyTemplate[]> => {
  if (isAuthBypass) return mockTemplateStore.getAll();
  const snap = await getDocs(
    query(collection(db, 'dashboard_templates'), where('enabled', '==', true))
  );
  return snap.docs.map((d) => ({ ...(d.data() as AnyTemplate), id: d.id }));
};

export const StarterBoardGate: React.FC = () => {
  const { user, canAccessFeature } = useAuth();
  const { starterBoardPending } = useFirstRun();
  const [previewCount, setPreviewCount] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    const open = () => {
      setPreviewCount((n) => n + 1);
      setPreviewOpen(true);
    };
    window.addEventListener(STARTER_BOARD_PREVIEW_EVENT, open);
    return () => window.removeEventListener(STARTER_BOARD_PREVIEW_EVENT, open);
  }, []);

  if (!user) return null;
  const firstRun = starterBoardPending && canAccessFeature('starter-board');
  if (firstRun) return <StarterBoardFlow uid={user.uid} preview={false} />;
  if (!previewOpen) return null;
  return (
    <StarterBoardFlow
      key={previewCount}
      uid={user.uid}
      preview
      onFinish={() => setPreviewOpen(false)}
    />
  );
};

const StarterBoardFlow: React.FC<{
  uid: string;
  preview: boolean;
  onFinish?: () => void;
}> = ({ uid, preview, onFinish }) => {
  const {
    selectedBuildings,
    buildingIds,
    userGradeLevels,
    gradesTaught,
    orgBuildings,
    orgBuildingsLoaded,
    isAdmin,
  } = useAuth();
  const { dashboards, createNewDashboard, deleteDashboard } = useDashboard();
  const [templates, setTemplates] = useState<AnyTemplate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(false);
  const latestDashboards = useRef(dashboards);
  useLayoutEffect(() => {
    latestDashboards.current = dashboards;
  });

  const audience = useMemo(
    () =>
      starterBoardAudience({
        selectedBuildings,
        memberBuildingIds: buildingIds,
        userGradeLevels,
        gradesTaught,
        orgBuildings: orgBuildings.map(buildingRecordToBuilding),
        isAdmin: isAdmin === true,
      }),
    [
      selectedBuildings,
      buildingIds,
      userGradeLevels,
      gradesTaught,
      orgBuildings,
      isAdmin,
    ]
  );
  const ranked = useMemo(
    () => (templates ? rankStarterTemplates(templates, audience) : []),
    [templates, audience]
  );
  const untouched = isUntouchedFirstBoard(dashboards, uid);
  const nothingToOffer =
    !preview &&
    templates !== null &&
    orgBuildingsLoaded &&
    (ranked.length === 0 || !untouched);

  const giveUp = useEffectEvent(() => settleStarterBoard(uid));

  useEffect(() => {
    let cancelled = false;
    loadEnabledTemplates()
      .then((loaded) => {
        if (!cancelled) setTemplates(loaded);
      })
      .catch((err: unknown) => {
        logError('StarterBoardGate.load', err);
        if (!cancelled) giveUp();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const settleWithoutOffer = useEffectEvent(() => {
    settleStarterBoard(uid);
    void markStarterBoardDone(uid);
  });

  useEffect(() => {
    if (nothingToOffer) settleWithoutOffer();
  }, [nothingToOffer]);

  const finish = () => {
    setAnswered(true);
    if (preview) {
      onFinish?.();
      return;
    }
    settleStarterBoard(uid);
    void markStarterBoardDone(uid);
  };

  const start = async (template: DashboardTemplate | null) => {
    if (!template) {
      finish();
      return;
    }
    setBusy(true);
    const createdId = await createNewDashboard(
      template.name,
      boardFromTemplate(template)
    );
    setBusy(false);
    if (!createdId) return;
    if (!preview && isUntouchedFirstBoard(latestDashboards.current, uid)) {
      await deleteDashboard(firstBoardId(uid));
    }
    finish();
  };

  if (answered || templates === null) return null;
  if (!preview && (!orgBuildingsLoaded || ranked.length === 0 || !untouched))
    return null;
  return (
    <StarterBoardDialog
      templates={ranked}
      busy={busy}
      onStart={(template) => void start(template)}
      onClose={finish}
    />
  );
};
