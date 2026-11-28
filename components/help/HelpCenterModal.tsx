import React, { useEffect, useRef, useState } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { ExternalLink, Keyboard, LibraryBig, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { HelpShortcutsTab } from './HelpShortcutsTab';
import { HelpGuidesTab } from './HelpGuidesTab';
import { setLastHelpTab, type HelpTab } from './helpCenterState';
import type { WidgetType } from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Sparty } from '@/components/sparty/Sparty';
import { useShowSparty } from '@/components/sparty/useShowSparty';
import { SearchField } from '@/components/common/SearchField';
import { useTourAuthor } from '@/components/tours/web/useTourAuthor';

interface HelpCenterModalProps {
  isOpen: boolean;
  tab: HelpTab;
  onTabChange: (tab: HelpTab) => void;
  onClose: () => void;
  widgetType?: WidgetType;
  itemId?: string;
}

const TABS: {
  id: HelpTab;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'shortcuts', icon: Keyboard },
  { id: 'guides', icon: LibraryBig },
];

/** Tour authors and admins get a way to the Web tours page; mounted only while Help is open. */
const WebToursLink: React.FC = () => {
  const { t } = useTranslation();
  const access = useTourAuthor();
  if (!access.ready || !access.author || !access.passes('web-tours'))
    return null;
  return (
    <a
      href="/web-tours"
      target="_blank"
      rel="noopener"
      className="flex h-11 shrink-0 items-center gap-1 px-2 text-sm font-semibold text-white/90 hover:text-white hover:underline"
      {...tourAttr('help-center.web-tours-link')}
    >
      {t('helpCenter.webTours')}
      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
    </a>
  );
};

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({
  isOpen,
  tab,
  onTabChange,
  onClose,
  widgetType,
  itemId,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const showSparty = useShowSparty();
  const tabRefs = useRef<Partial<Record<HelpTab, HTMLButtonElement | null>>>(
    {}
  );

  useEffect(() => {
    if (!isOpen) return;
    // Onboarding detector listens for both the flag and the event.
    try {
      localStorage.setItem('spart_cheatsheet_opened', 'true');
    } catch {
      // Ignore storage errors so Help can still open
    }
    window.dispatchEvent(new Event('spart:cheatsheet-opened'));
    searchRef.current?.focus();
  }, [isOpen]);

  // Remember whichever tab is showing, including the one the opener picked.
  const [recordedTab, setRecordedTab] = useState<HelpTab | null>(null);
  if (isOpen && tab !== recordedTab) {
    setRecordedTab(tab);
    setLastHelpTab(tab);
  }

  const onTabListKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const keys = [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
    ];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const current = TABS.findIndex((x) => x.id === tab);
    const last = TABS.length - 1;
    let nextIndex: number;
    if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = last;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      nextIndex = (current + last) % TABS.length;
    else nextIndex = (current + 1) % TABS.length;
    const nextId = TABS[nextIndex].id;
    onTabChange(nextId);
    tabRefs.current[nextId]?.focus();
  };

  const header = (
    // Marker lets the global Ctrl+/ handler toggle Help even though the search box has focus.
    <div
      data-help-modal=""
      className="flex items-center gap-3 px-5 py-3.5 shrink-0 bg-brand-blue-primary text-white rounded-t-2xl"
    >
      <h2 className="font-black text-lg text-white shrink-0">
        {t('helpCenter.title')}
      </h2>
      <SearchField
        inputRef={searchRef}
        value={query}
        onChange={setQuery}
        placeholder={t('helpCenter.search')}
        anchor={tourAttr('help-center.search')}
        className="flex-1 min-w-0 max-w-md"
      />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <WebToursLink />
        <button
          type="button"
          onClick={onClose}
          aria-label={t('helpCenter.close')}
          className="p-1 rounded-full text-white/80 hover:bg-white/15 hover:text-white transition-colors"
          {...tourAttr('help-center.close')}
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      variant="default"
      maxWidth="max-w-6xl"
      className="h-[88vh]"
      contentClassName="p-0 flex overflow-hidden"
      customHeader={header}
      ariaLabel={t('helpCenter.title')}
    >
      <div
        data-help-modal=""
        className="flex flex-1 min-h-0 min-w-0 flex-col md:flex-row"
      >
        <nav
          role="tablist"
          aria-label={t('helpCenter.title')}
          onKeyDown={onTabListKeyDown}
          className="hidden md:flex md:w-[220px] shrink-0 flex-col gap-1 border-r border-slate-200 p-3"
        >
          {TABS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`help-tab-${id}`}
              aria-controls="help-tabpanel"
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              onClick={() => onTabChange(id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold text-left transition-colors ${
                tab === id
                  ? 'bg-brand-blue-primary/10 text-brand-blue-primary'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
              {...tourFieldAttr('help-center.tab', 'help', id)}
            >
              <Icon className="w-4 h-4" />
              {t(`helpCenter.tabs.${id}`)}
            </button>
          ))}
          {showSparty && (
            <div className="mt-auto flex justify-center pt-4">
              <Sparty
                pose={query.trim() ? 'think' : 'wave'}
                size={64}
                decorative
              />
            </div>
          )}
        </nav>

        <div className="md:hidden p-3 border-b border-slate-200">
          <label className="sr-only" htmlFor="help-tab-select">
            {t('helpCenter.title')}
          </label>
          <select
            id="help-tab-select"
            value={tab}
            onChange={(e) => onTabChange(e.target.value as HelpTab)}
            className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800"
            {...tourAttr('help-center.tab-select')}
          >
            {TABS.map(({ id }) => (
              <option key={id} value={id}>
                {t(`helpCenter.tabs.${id}`)}
              </option>
            ))}
          </select>
        </div>

        <div
          id="help-tabpanel"
          role="tabpanel"
          aria-labelledby={`help-tab-${tab}`}
          tabIndex={0}
          className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-5"
        >
          {tab === 'shortcuts' ? (
            <HelpShortcutsTab query={query} />
          ) : (
            <HelpGuidesTab
              query={query}
              widgetType={widgetType}
              itemId={itemId}
            />
          )}
          <p className="mt-8 text-center text-xs text-slate-500">
            <Trans i18nKey="helpCenter.footer" components={{ kbd: <kbd /> }} />
          </p>
        </div>
      </div>
    </Modal>
  );
};
