// Unified Assessments section: a left rail of assessment types over the active body.

import React, { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  ClipboardCheck,
  Film,
  Layers,
  Library,
  type LucideIcon,
} from 'lucide-react';
import { Plc, getPlcFeatures } from '@/types';
import { PlcAssessmentList } from '@/components/plc/assessments/PlcAssessmentList';
import { PlcAssessmentDetail } from '@/components/plc/assessments/PlcAssessmentDetail';
import { PlcVideoActivitiesTabsBody } from './PlcVideoActivitiesTabsBody';
import { PlcRubricLibraryBody } from './PlcRubricLibraryBody';
import { PlcQuestionBanksBody } from './PlcQuestionBanksBody';
import { PlcFlashcardsBody } from './PlcFlashcardsBody';
import { tourFieldAttr } from '@/config/tourAnchors';
import { EditorTabs } from '@/components/common/EditorTabs';

type AssessmentType =
  'quiz' | 'bank' | 'video-activity' | 'rubric' | 'flashcards';

interface TypeNavDef {
  id: AssessmentType;
  icon: LucideIcon;
  labelKey: string;
  labelDefault: string;
}

const TYPE_NAV: readonly TypeNavDef[] = [
  {
    id: 'quiz',
    icon: BookOpen,
    labelKey: 'plcDashboard.assessmentsTypes.quizzes',
    labelDefault: 'Quizzes',
  },
  {
    id: 'bank',
    icon: Library,
    labelKey: 'plcDashboard.assessmentsTypes.questionBanks',
    labelDefault: 'Question Banks',
  },
  {
    id: 'video-activity',
    icon: Film,
    labelKey: 'plcDashboard.assessmentsTypes.videoActivities',
    labelDefault: 'Video Activities',
  },
  {
    id: 'rubric',
    icon: ClipboardCheck,
    labelKey: 'plcDashboard.assessmentsTypes.rubrics',
    labelDefault: 'Rubrics',
  },
  {
    id: 'flashcards',
    icon: Layers,
    labelKey: 'plcDashboard.assessmentsTypes.flashcards',
    labelDefault: 'Flashcards',
  },
] as const;

interface PlcAssessmentsBodyProps {
  plc: Plc;
  /** Pooled-results detail id from `/plc/:id/assessments/:assessmentId`. */
  assessmentId?: string | null;
  /** Closes the PLC dashboard so the post-assign hand-off can open the widget. */
  onCloseDashboard: () => void;
}

export const PlcAssessmentsBody: React.FC<PlcAssessmentsBodyProps> = ({
  plc,
  assessmentId = null,
  onCloseDashboard,
}) => {
  const { t } = useTranslation();
  const features = useMemo(() => getPlcFeatures(plc), [plc]);
  // Rubrics and flashcards have no feature flag — they ride along with the section.
  const enabledTypes = useMemo(
    () =>
      TYPE_NAV.filter((f) => {
        if (f.id === 'quiz' || f.id === 'bank') return features.quizzes;
        if (f.id === 'video-activity') return features.videoActivities;
        return true;
      }),
    [features.quizzes, features.videoActivities]
  );

  const [activeType, setActiveType] = useState<AssessmentType>(
    () => enabledTypes[0]?.id ?? 'quiz'
  );

  // Adjust during render if the active type's feature was just turned off.
  const effectiveType: AssessmentType = enabledTypes.some(
    (f) => f.id === activeType
  )
    ? activeType
    : (enabledTypes[0]?.id ?? 'quiz');

  const tabIdBase = useId();
  const tabButtonId = (id: AssessmentType) => `${tabIdBase}-type-${id}`;
  const panelId = `${tabIdBase}-panel`;

  const showNav = enabledTypes.length > 1;

  if (assessmentId) {
    return <PlcAssessmentDetail plc={plc} assessmentId={assessmentId} />;
  }

  const typeNav = showNav ? (
    <EditorTabs
      variant="side"
      ariaLabel={t('plcDashboard.assessmentsTypes.label', {
        defaultValue: 'Assessment type',
      })}
      className="pb-3 border-b border-slate-200"
      tabs={enabledTypes.map((item) => ({
        key: item.id,
        label: t(item.labelKey, { defaultValue: item.labelDefault }),
        icon: item.icon,
        anchor: tourFieldAttr('plc-assessments.tab', 'plc', item.id),
      }))}
      value={effectiveType}
      onChange={setActiveType}
      tabId={tabButtonId}
      panelId={() => panelId}
    />
  ) : null;

  const panelProps = {
    role: 'tabpanel',
    id: panelId,
    'aria-labelledby': showNav ? tabButtonId(effectiveType) : undefined,
  };

  return (
    <div className="flex flex-col min-h-full">
      {effectiveType === 'quiz' ? (
        <div {...panelProps} className="flex-1 min-h-0">
          <PlcAssessmentList
            plc={plc}
            onCloseDashboard={onCloseDashboard}
            rail={typeNav}
          />
        </div>
      ) : (
        <div className="flex flex-col md:flex-row gap-6">
          {typeNav && (
            <div className="w-full md:w-56 md:shrink-0">{typeNav}</div>
          )}
          <div {...panelProps} className="flex-1 min-w-0 min-h-0">
            {effectiveType === 'video-activity' && (
              <PlcVideoActivitiesTabsBody plc={plc} />
            )}
            {effectiveType === 'bank' && <PlcQuestionBanksBody plc={plc} />}
            {effectiveType === 'rubric' && <PlcRubricLibraryBody plc={plc} />}
            {effectiveType === 'flashcards' && <PlcFlashcardsBody plc={plc} />}
          </div>
        </div>
      )}
    </div>
  );
};
