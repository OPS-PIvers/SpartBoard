import React from 'react';
import { useTranslation } from 'react-i18next';
import { Users2 } from 'lucide-react';
import {
  PageNavButton,
  PageNavRail,
  PageNavSeparator,
} from '@/components/common/PageNavRail';
import { initials } from '@/components/plc/home/avatarInitials';
import type { HomeAvatarPerson } from '@/components/plc/home/HomeAvatarCluster';
import { tourAliasAttr, tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { TeamShellViewProps } from './TeamShellView';

const HereNow: React.FC<{ people: HomeAvatarPerson[] }> = ({ people }) => {
  const { t } = useTranslation();
  return (
    <ul
      aria-label={t('teams.members.hereNow', { defaultValue: 'Here now' })}
      className="flex flex-col gap-2 px-3 py-2 max-md:hidden"
    >
      {people.map((p) => (
        <li key={p.id} className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 ring-2 ring-emerald-500"
          >
            {initials(p.name)}
          </span>
          <span className="min-w-0 truncate text-sm text-slate-700">
            {p.name}
          </span>
        </li>
      ))}
    </ul>
  );
};

export const TeamFrameRail: React.FC<
  Pick<
    TeamShellViewProps,
    | 'people'
    | 'memberCount'
    | 'pages'
    | 'activePage'
    | 'onPage'
    | 'onMembers'
    | 'membersActive'
  >
> = ({
  people,
  memberCount,
  pages,
  activePage,
  onPage,
  onMembers,
  membersActive = false,
}) => {
  const { t } = useTranslation();
  const here = people.filter((p) => p.online);
  return (
    <PageNavRail label="Sections">
      {pages.map((p) => (
        <PageNavButton
          key={p.id}
          label={p.label}
          icon={p.icon}
          selected={p.id === activePage}
          onClick={() => onPage(p.id)}
          anchor={tourFieldAttr('plc-dashboard.section-tab', 'plc', p.id)}
        />
      ))}
      {onMembers && (
        <>
          <PageNavSeparator />
          <PageNavButton
            label={t('plcDashboard.tabs.members', {
              defaultValue: 'Members',
            })}
            icon={Users2}
            count={memberCount}
            selected={membersActive}
            onClick={onMembers}
            anchor={{
              ...tourAttr('teams.menu.members'),
              ...tourAliasAttr('plc-home.members-avatars', 'side-menu'),
            }}
            overlayAnchor={tourAliasAttr('teams.members.manage', 'side-menu')}
            status={
              here.length > 0
                ? {
                    tone: 'live',
                    label: t('teams.members.hereNowCount', {
                      count: here.length,
                      defaultValue: '{{count}} here now',
                    }),
                  }
                : undefined
            }
          />
          {here.length > 0 && <HereNow people={here} />}
        </>
      )}
    </PageNavRail>
  );
};
