import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Users2 } from 'lucide-react';
import { getPlcGroupType, type Plc } from '@/types';
import { groupTypeLabel } from './groupTypes';
import type { UsePlcBuildingDirectoryResult } from '@/hooks/usePlcBuildingDirectory';
import { getPlcMembers, getPlcRole } from '@/utils/plc';
import { buildPlcPath, spaNavigate } from '@/utils/plcPath';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { PageFrame, PageList } from '@/components/common/PageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';

const ListSkeleton: React.FC = () => (
  <PageSkeleton layout="list" toolbar={false} padded={false} plain rows={3} />
);

export const PlcIndexFramed: React.FC<{
  plcs: Plc[];
  loading: boolean;
  userUid: string | null;
  userEmail: string | null;
  directory: UsePlcBuildingDirectoryResult;
  onClose: () => void;
}> = ({ plcs, loading, userUid, userEmail, directory, onClose }) => {
  const { t } = useTranslation();
  const memberCount = (count: number) =>
    t('plcDirectory.memberCount', {
      count,
      defaultValue: '{{count}} member',
      defaultValue_other: '{{count}} members',
    });

  return (
    <PageFrame
      title={t('plcRoute.groupsHubTitle', { defaultValue: 'My Teams' })}
      icon={Users2}
      onBack={onClose}
      backAnchor={tourAttr('plc-index.close')}
      backLabel={t('plcRoute.backToBoard', {
        defaultValue: 'Back to my board',
      })}
      narrow
    >
      {loading ? (
        <ListSkeleton />
      ) : (
        <>
          {plcs.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-600">
              <p className="font-bold text-slate-900">
                {t('plcRoute.groupsHubEmptyTitle', {
                  defaultValue: 'No teams yet',
                })}
              </p>
              <p className="mt-1">
                {t('plcRoute.hubEmptySubtitle', {
                  defaultValue: 'Create one from the sidebar.',
                })}
              </p>
            </div>
          ) : (
            <PageList>
              {plcs.map((plc) => (
                <li key={plc.id} className="bg-white">
                  <button
                    {...tourFieldAttr('plc-index.open-plc', 'plc', plc.id)}
                    type="button"
                    onClick={() => spaNavigate(buildPlcPath(plc.id))}
                    className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold text-slate-900">
                        {plc.name}
                      </span>
                      <span className="block text-sm text-slate-600">
                        {[
                          groupTypeLabel(t, getPlcGroupType(plc)),
                          memberCount(getPlcMembers(plc).length),
                          ...(userUid && getPlcRole(plc, userUid) === 'lead'
                            ? [
                                t('plcRoute.leadBadge', {
                                  defaultValue: 'Lead',
                                }),
                              ]
                            : []),
                        ].join(' · ')}
                      </span>
                    </span>
                    <ChevronRight
                      className="h-5 w-5 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </PageList>
          )}
          <DirectorySection
            directory={directory}
            userEmail={userEmail}
            memberCount={memberCount}
          />
        </>
      )}
    </PageFrame>
  );
};

const DirectorySection: React.FC<{
  directory: UsePlcBuildingDirectoryResult;
  userEmail: string | null;
  memberCount: (count: number) => string;
}> = ({ directory, userEmail, memberCount }) => {
  const { t } = useTranslation();
  const { entries, loading, orgId } = directory;
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold text-slate-900">
        {t('plcDirectory.groupHeading', {
          defaultValue: 'Teams in my building',
        })}
      </h2>
      {orgId && !loading && entries.length > 0 && userEmail && (
        <p className="break-words text-sm text-slate-600">
          {t('plcDirectory.requestHint', {
            defaultValue: 'Ask a member to invite {{email}}.',
            email: userEmail,
          })}
        </p>
      )}
      <div className="pt-3">
        {!orgId ? (
          <p className="text-sm text-slate-600">
            {t('plcDirectory.noOrgSubtitle', {
              defaultValue: 'Your account has no school yet.',
            })}
          </p>
        ) : loading ? (
          <ListSkeleton />
        ) : entries.length === 0 ? (
          <p className="text-sm text-slate-600">
            {t('plcDirectory.groupEmptyTitle', {
              defaultValue: 'No other teams to show',
            })}
          </p>
        ) : (
          <PageList>
            {entries.map((entry) => (
              <li key={entry.id} className="bg-white px-3 py-3">
                <p className="break-words font-semibold text-slate-900">
                  {entry.name}
                </p>
                <p className="text-sm text-slate-600">
                  {memberCount(entry.memberCount)}
                </p>
              </li>
            ))}
          </PageList>
        )}
      </div>
    </section>
  );
};
