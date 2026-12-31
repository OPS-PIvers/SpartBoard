import { Button } from '@/components/common/Button';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Users2, ArrowLeft } from 'lucide-react';

import { usePlcs } from '@/hooks/usePlcs';
import { useAuth } from '@/context/useAuth';
import { PlcProvider } from '@/context/PlcContext';
import { TeamDashboard } from './teams/shell/TeamDashboard';
import { PlcIndexHub } from './PlcIndexHub';
import { spaNavigate, type ParsedPlcPath } from '@/utils/plcPath';
import { tourAttr } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';
import { PageFrame } from '@/components/common/PageFrame';
import {
  PageSkeleton,
  PageSkeletonRail,
} from '@/components/common/PageSkeleton';
import { usePageFrame } from '@/hooks/usePageFrame';
import { FullPageDialog } from '@/components/common/FullPageDialog';

interface PlcRouteHostProps {
  parsed: ParsedPlcPath;
}

const FullScreenSurface: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { t } = useTranslation();
  return (
    <FullPageDialog
      className="fixed inset-0 z-modal bg-slate-50 flex flex-col items-center justify-center overscroll-none"
      aria-label={t('plcRoute.groupsHubTitle', { defaultValue: 'My Teams' })}
    >
      {children}
    </FullPageDialog>
  );
};

export const PlcRouteHost: React.FC<PlcRouteHostProps> = ({ parsed }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const userEmail = user?.email ?? null;
  const { plcs, loading } = usePlcs({ enabled: true });

  const { plcId, section, meetingId, assessmentId, docId } = parsed;

  const activePlc = useMemo(
    () => (plcId ? (plcs.find((p) => p.id === plcId) ?? null) : null),
    [plcs, plcId]
  );

  const framed = usePageFrame();
  const goHome = () => spaNavigate('/');
  const teamsPage = (content: React.ReactNode, rail?: React.ReactNode) => (
    <PageFrame
      title={t('plcRoute.groupsHubTitle', { defaultValue: 'My Teams' })}
      icon={Users2}
      onBack={goHome}
      backLabel={t('teams.header.backToBoard', {
        defaultValue: 'Back to board',
      })}
      backAnchor={tourAttr('teams.shell.close')}
      rail={rail}
    >
      {content}
    </PageFrame>
  );

  if (!plcId) {
    return (
      <PlcIndexHub
        plcs={plcs}
        loading={loading}
        userUid={user?.uid ?? null}
        userEmail={userEmail}
        onClose={goHome}
      />
    );
  }

  if (loading && !activePlc) {
    if (framed)
      return teamsPage(
        <PageSkeleton toolbar={false} padded={false} />,
        <PageSkeletonRail />
      );
    return (
      <FullScreenSurface>
        <Spinner
          size="xl"
          tone="brand"
          label={t('plcRoute.groupLoading', {
            defaultValue: 'Loading team…',
          })}
        />
      </FullScreenSurface>
    );
  }

  if (!activePlc) {
    const Heading = framed ? 'h2' : 'h1';
    const notFound = (
      <div
        className={`max-w-md w-full p-8 text-center ${framed ? 'mx-auto' : 'mx-4 bg-white rounded-2xl shadow-lg border border-slate-200'}`}
      >
        <div className="w-14 h-14 mx-auto rounded-full bg-slate-100 flex items-center justify-center mb-4">
          <Users2 className="w-7 h-7 text-slate-300" aria-hidden="true" />
        </div>
        <Heading className="text-lg font-bold text-slate-800">
          {t('plcRoute.groupNotFoundTitle', {
            defaultValue: 'Team not found',
          })}
        </Heading>
        <p className="text-sm text-slate-500 mt-2">
          {t('plcRoute.notFoundBody', {
            defaultValue:
              "This PLC doesn't exist or you're no longer a member of it.",
          })}
        </p>
        <Button
          {...tourAttr('plc-dashboard.home')}
          type="button"
          onClick={goHome}
          size="sm"
          shape="xl"
          className={`mt-6 ${framed ? 'mx-auto' : ''}`}
        >
          <ArrowLeft className="w-4 h-4" />
          {t('plcRoute.backToBoard', {
            defaultValue: 'Back to my board',
          })}
        </Button>
      </div>
    );
    return framed ? (
      teamsPage(notFound)
    ) : (
      <FullScreenSurface>{notFound}</FullScreenSurface>
    );
  }

  return (
    <PlcProvider
      key={plcId}
      plcId={plcId}
      plc={activePlc}
      activeSection={section}
    >
      <TeamDashboard
        plc={activePlc}
        activeSection={section}
        meetingId={meetingId}
        assessmentId={assessmentId}
        docId={docId}
        onClose={goHome}
      />
    </PlcProvider>
  );
};
