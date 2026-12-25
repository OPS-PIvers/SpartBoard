import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Inbox,
  Search,
  Settings as SettingsIcon,
  Users2,
} from 'lucide-react';
import { PageFrame, PageTitleRow } from '@/components/common/PageFrame';
import { tourAttr } from '@/config/tourAnchors';
import { TeamFrameRail } from './TeamFrameRail';
import type { TeamOverlay, TeamShellViewProps } from './TeamShellView';

const HEADER_BTN =
  'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold transition-colors hover:bg-white/20 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70';

export const TeamFrameView: React.FC<TeamShellViewProps> = ({
  name,
  whatsNew,
  myItems,
  people,
  memberCount,
  pages,
  activePage,
  activeLabel,
  overlay,
  onOverlay,
  onPage,
  onMembers,
  membersActive = false,
  ownTitle = false,
  onClose,
  searchSlot,
  banner,
  headerPopover,
  fullBleed = false,
  panelId,
  children,
}) => {
  const { t } = useTranslation();
  const toggle = (next: Exclude<TeamOverlay, null>) =>
    onOverlay(overlay === next ? null : next);

  return (
    <PageFrame
      title={name}
      icon={Users2}
      onBack={onClose}
      backLabel={t('teams.header.backToBoard', {
        defaultValue: 'Back to board',
      })}
      backAnchor={tourAttr('teams.shell.close')}
      fill
      headerActions={
        <div className="relative flex shrink-0 items-center gap-1 md:gap-2">
          <button
            type="button"
            className={HEADER_BTN}
            aria-expanded={overlay === 'whatsnew'}
            data-team-overlay-toggle
            {...tourAttr('teams.shell.whats-new')}
            onClick={() => toggle('whatsnew')}
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <span className="max-md:sr-only">
              {t('teams.header.whatsNew', { defaultValue: "What's new" })}
            </span>
            <span className="tabular-nums">{whatsNew}</span>
          </button>
          <button
            type="button"
            className={HEADER_BTN}
            aria-expanded={overlay === 'myitems'}
            data-team-overlay-toggle
            {...tourAttr('teams.shell.my-items')}
            onClick={() => toggle('myitems')}
          >
            <Inbox className="h-4 w-4" aria-hidden="true" />
            <span className="max-md:sr-only">
              {t('teams.header.myItems', { defaultValue: 'My items' })}
            </span>
            <span className="tabular-nums">{myItems}</span>
          </button>
          {overlay === 'search' && searchSlot ? (
            <div className="hidden w-64 md:block" data-team-overlay>
              {searchSlot}
            </div>
          ) : (
            <button
              type="button"
              className={`${HEADER_BTN} max-md:hidden`}
              aria-label={t('teams.header.search', { defaultValue: 'Search' })}
              title={t('teams.header.search', { defaultValue: 'Search' })}
              {...tourAttr('teams.shell.search')}
              onClick={() => toggle('search')}
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className={`${HEADER_BTN} ${overlay === 'gear' ? 'bg-white/20' : ''}`}
            aria-label={t('teams.header.teamMenu', {
              defaultValue: 'Team menu',
            })}
            title={t('teams.header.teamMenu', { defaultValue: 'Team menu' })}
            aria-expanded={overlay === 'gear'}
            data-team-overlay-toggle
            aria-haspopup="menu"
            {...tourAttr('teams.shell.team-menu')}
            onClick={() => toggle('gear')}
          >
            <SettingsIcon className="h-5 w-5" aria-hidden="true" />
          </button>
          {headerPopover}
        </div>
      }
      rail={
        <TeamFrameRail
          people={people}
          memberCount={memberCount}
          pages={pages}
          activePage={activePage}
          onPage={onPage}
          onMembers={onMembers}
          membersActive={membersActive}
        />
      }
    >
      {banner}
      <div
        role="region"
        id={`plc-panel-${panelId}`}
        aria-label={activeLabel}
        className={
          fullBleed
            ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white'
            : 'min-h-0 min-w-0 flex-1 overflow-y-auto pb-16 md:px-2'
        }
        data-scroll-root={fullBleed ? undefined : true}
      >
        {activeLabel && !fullBleed && !ownTitle && (
          <div className="-mb-4 px-4 pt-5 md:px-6">
            <PageTitleRow title={activeLabel} />
          </div>
        )}
        {children}
      </div>
    </PageFrame>
  );
};
