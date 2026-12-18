import { Button } from '@/components/common/Button';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import React, { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  History,
  Play,
  PlayCircle,
  type LucideIcon,
} from 'lucide-react';
import { Plc } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useCanEditPlcContent } from '@/context/usePlcContext';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { PlcVideoActivitiesBody } from './PlcVideoActivitiesBody';
import { PlcAssignmentsInProgressSubTab } from '@/components/plc/tabs/PlcAssignmentsInProgressSubTab';
import { PlcAssignmentsCompletedSubTab } from '@/components/plc/tabs/PlcAssignmentsCompletedSubTab';
import { PlcNewVideoActivityAssignmentModal } from '../PlcNewVideoActivityAssignmentModal';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

type SubTabId = 'library' | 'inProgress' | 'completed';

interface SubTabDef {
  id: SubTabId;
  icon: LucideIcon;
  labelKey: string;
  labelDefault: string;
}

const SUB_TABS: readonly SubTabDef[] = [
  {
    id: 'library',
    icon: BookOpen,
    labelKey: 'plcDashboard.videoActivitiesSubTabs.library',
    labelDefault: 'Library',
  },
  {
    id: 'inProgress',
    icon: Play,
    labelKey: 'plcDashboard.videoActivitiesSubTabs.inProgress',
    labelDefault: 'In-progress',
  },
  {
    id: 'completed',
    icon: History,
    labelKey: 'plcDashboard.videoActivitiesSubTabs.completed',
    labelDefault: 'Completed',
  },
] as const;

interface PlcVideoActivitiesTabsBodyProps {
  plc: Plc;
}

export const PlcVideoActivitiesTabsBody: React.FC<
  PlcVideoActivitiesTabsBodyProps
> = ({ plc }) => {
  const { t } = useTranslation();
  const { user, getAssignmentMode } = useAuth();
  const canEdit = useCanEditPlcContent();
  const [activeSubTab, setActiveSubTab] = useState<SubTabId>('library');
  const [newVideoOpen, setNewVideoOpen] = useState(false);
  const videoCtaReasonId = useId();
  const tabIdBase = useId();
  const tabButtonId = (id: SubTabId) => `${tabIdBase}-tab-${id}`;
  const tabPanelId = (id: SubTabId) => `${tabIdBase}-panel-${id}`;

  const ctaActive = activeSubTab === 'library';
  const { activities, isDriveConnected: videoDriveConnected } =
    useVideoActivity(ctaActive ? user?.uid : undefined);

  const openVideoWizard = useCallback(() => {
    setNewVideoOpen(true);
  }, []);

  const videoAssignmentMode = getAssignmentMode('videoActivity');

  const videoCtaDisabledReason: string | undefined = !videoDriveConnected
    ? t('plcDashboard.newAssignment.video.ctaDisabledDrive', {
        defaultValue: 'Connect Google Drive to assign a video activity.',
      })
    : activities.length === 0
      ? t('plcDashboard.newAssignment.video.ctaDisabledEmpty', {
          defaultValue:
            'You have no video activities in your personal library yet. Create one in the Video Activity widget first.',
        })
      : undefined;

  return (
    <div className="flex flex-col gap-4 min-h-full">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <SegmentedControl
          size="xxs"
          className="self-start"
          ariaLabel={t('plcDashboard.videoActivitiesSubTabs.label', {
            defaultValue: 'Video activity views',
          })}
          value={activeSubTab}
          onChange={setActiveSubTab}
          tabId={tabButtonId}
          panelId={tabPanelId}
          options={SUB_TABS.map((tab) => ({
            value: tab.id,
            label: t(tab.labelKey, { defaultValue: tab.labelDefault }),
            icon: tab.icon,
            anchor: tourFieldAttr('plc-video.tab', 'plc', tab.id),
          }))}
        />
        {activeSubTab === 'library' && canEdit && (
          <div className="flex items-center gap-2">
            <Button
              {...tourAttr('plc-video.cta')}
              type="button"
              onClick={
                videoCtaDisabledReason !== undefined
                  ? undefined
                  : openVideoWizard
              }
              aria-disabled={videoCtaDisabledReason !== undefined}
              aria-describedby={
                videoCtaDisabledReason !== undefined
                  ? videoCtaReasonId
                  : undefined
              }
              title={
                videoCtaDisabledReason ??
                t('plcDashboard.newAssignment.video.ctaTooltip', {
                  defaultValue:
                    'Create a PLC video activity assignment from your personal library.',
                })
              }
              textCase="sentence"
              size="sm"
              className="aria-disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-brand-blue-primary"
            >
              <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
              {t('plcDashboard.newAssignment.video.ctaLabel', {
                defaultValue: 'Assign Video',
              })}
            </Button>
            {videoCtaDisabledReason !== undefined && (
              <span id={videoCtaReasonId} className="sr-only">
                {videoCtaDisabledReason}
              </span>
            )}
          </div>
        )}
      </div>
      <div
        role="tabpanel"
        id={tabPanelId(activeSubTab)}
        aria-labelledby={tabButtonId(activeSubTab)}
        className="flex-1 min-h-0"
      >
        {activeSubTab === 'library' && <PlcVideoActivitiesBody plc={plc} />}
        {activeSubTab === 'inProgress' && (
          <PlcAssignmentsInProgressSubTab
            plc={plc}
            kindFilter="video-activity"
          />
        )}
        {activeSubTab === 'completed' && (
          <PlcAssignmentsCompletedSubTab
            plc={plc}
            kindFilter="video-activity"
          />
        )}
      </div>
      {newVideoOpen && (
        <PlcNewVideoActivityAssignmentModal
          plc={plc}
          assignmentMode={videoAssignmentMode}
          onClose={() => setNewVideoOpen(false)}
          onCreated={() => {
            setActiveSubTab('inProgress');
          }}
        />
      )}
    </div>
  );
};
