import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Globe,
  PanelBottom,
  Plug,
  Palette,
  Settings,
  Shapes,
  SlidersHorizontal,
  UserCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useGlobalStyleEditor } from '@/hooks/useGlobalStyleEditor';
import { useAuth } from '@/context/useAuth';
import { ProfileSection } from './sections/ProfileSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { DockSection } from './sections/DockSection';
import { BehaviorSection } from './sections/BehaviorSection';
import { LanguageSection } from './sections/LanguageSection';
import { WidgetDefaultsSection } from './sections/WidgetDefaultsSection';
import { ConnectedAppsSection } from './sections/ConnectedAppsSection';
import { PreviewsSection } from './sections/PreviewsSection';
import { usePreviewOptIns } from '@/hooks/usePreviewOptIns';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { EditorTabs } from '@/components/common/EditorTabs';
import { tourAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

export type SettingsSectionId =
  | 'profile'
  | 'appearance'
  | 'dock'
  | 'behavior'
  | 'widgetDefaults'
  | 'language'
  | 'connectedApps'
  | 'previews';

interface SettingsModalProps {
  onClose: () => void;
  initialSection?: SettingsSectionId;
}

type SectionId = SettingsSectionId;

interface SectionConfig {
  id: SectionId;
  labelKey: string;
  fallback: string;
  icon: typeof Palette;
  tour: ReturnType<typeof tourAttr>;
}

const SECTIONS: readonly SectionConfig[] = [
  {
    id: 'profile',
    tour: tourAttr('profile.tab-profile'),
    labelKey: 'settings.profile.title',
    fallback: 'Profile',
    icon: UserCircle,
  },
  {
    id: 'appearance',
    tour: tourAttr('profile.tab-appearance'),
    labelKey: 'sidebar.nav.globalStyle',
    fallback: 'Appearance',
    icon: Palette,
  },
  {
    id: 'dock',
    tour: tourAttr('profile.tab-dock'),
    labelKey: 'style.dock',
    fallback: 'Dock',
    icon: PanelBottom,
  },
  {
    id: 'behavior',
    tour: tourAttr('profile.tab-behavior'),
    labelKey: 'sidebar.nav.preferences',
    fallback: 'Behavior',
    icon: SlidersHorizontal,
  },
  {
    id: 'widgetDefaults',
    tour: tourAttr('profile.tab-widget-defaults'),
    labelKey: 'settings.widgetDefaults.title',
    fallback: 'Widget defaults',
    icon: Shapes,
  },
  {
    id: 'language',
    tour: tourAttr('profile.tab-language'),
    labelKey: 'sidebar.settings.language',
    fallback: 'Language',
    icon: Globe,
  },
  {
    id: 'connectedApps',
    tour: tourAttr('profile.tab-connected-apps'),
    labelKey: 'settings.connectedApps.title',
    fallback: 'Connected apps',
    icon: Plug,
  },
  {
    id: 'previews',
    tour: tourAttr('profile.tab-previews'),
    labelKey: 'settings.previews.title',
    fallback: 'Previews',
    icon: FlaskConical,
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  onClose,
  initialSection = 'profile',
}) => {
  const { t } = useTranslation();
  const editor = useGlobalStyleEditor();
  const { canAccessFeature } = useAuth();
  const hasPreviews = usePreviewOptIns().items.length > 0;
  const sections = SECTIONS.filter((s) => {
    if (s.id === 'previews') return hasPreviews;
    return (
      s.id !== 'connectedApps' ||
      canAccessFeature('claude-connector') ||
      canAccessFeature('google-tasks-sync')
    );
  });
  const [activeSection, setActiveSection] = useState<SectionId>(initialSection);
  const [showMobileMenu, setShowMobileMenu] = useState(true);

  const label = (s: SectionConfig) =>
    t(s.labelKey, { defaultValue: s.fallback });
  const activeConfig = sections.find((s) => s.id === activeSection);
  const mobileTitle =
    !showMobileMenu && activeConfig
      ? label(activeConfig)
      : t('settings.profileAndSettings', {
          defaultValue: 'Profile & Settings',
        });

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'profile':
        return <ProfileSection />;
      case 'appearance':
        return <AppearanceSection editor={editor} />;
      case 'dock':
        return <DockSection editor={editor} />;
      case 'behavior':
        return <BehaviorSection />;
      case 'widgetDefaults':
        return <WidgetDefaultsSection />;
      case 'language':
        return <LanguageSection />;
      case 'connectedApps':
        return <ConnectedAppsSection />;
      case 'previews':
        return <PreviewsSection />;
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="bare"
      fullBleedOnPhone
      maxWidth="md:max-w-4xl"
      ariaLabelledby="settings-modal-title"
      className="md:h-[85vh] md:max-h-[680px] bg-white md:rounded-2xl shadow-2xl overflow-hidden"
    >
      <div className="flex h-full min-h-0 flex-col">
        <ModalHeader
          className="min-h-14 md:min-h-16 rounded-none! px-4! md:px-6!"
          leading={
            <>
              {!showMobileMenu && (
                <IconButton
                  icon={<ChevronLeft className="w-6 h-6" />}
                  label={t('sidebar.header.back', { defaultValue: 'Back' })}
                  variant="on-dark"
                  shape="square"
                  className="md:hidden shrink-0 -ml-2"
                  {...tourAttr('profile.mobile-back')}
                  onClick={() => setShowMobileMenu(true)}
                />
              )}
              <div className="hidden md:flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
                <Settings className="h-5 w-5" />
              </div>
            </>
          }
          title={
            <h2
              id="settings-modal-title"
              className="text-lg font-black leading-snug text-white break-words"
            >
              <span className="md:hidden">{mobileTitle}</span>
              <span className="hidden md:inline">
                {t('settings.profileAndSettings', {
                  defaultValue: 'Profile & Settings',
                })}
              </span>
            </h2>
          }
          closeLabel={t('sidebar.header.closeMenu', {
            defaultValue: 'Close settings',
          })}
          closeAttrs={tourAttr('profile.close')}
          onClose={onClose}
        />

        {/* Body — light rail (md+) + content panel */}
        <div className="flex-1 flex overflow-hidden">
          <div className="hidden md:flex flex-col md:w-[76px] lg:w-56 shrink-0 bg-slate-50 border-r border-slate-200 overflow-y-auto p-2">
            <EditorTabs
              variant="side"
              collapse
              ariaLabel={t('settings.profileAndSettings', {
                defaultValue: 'Profile & Settings',
              })}
              tabs={sections.map((section) => ({
                key: section.id,
                label: label(section),
                icon: section.icon,
                anchor: section.tour,
              }))}
              value={activeSection}
              onChange={setActiveSection}
              tabId={(id) => `settings-tab-${id}`}
              panelId={(id) => `settings-panel-${id}`}
            />
          </div>

          {/* Content column */}
          <div className="flex-1 min-w-0 overflow-y-auto bg-white">
            {/* Mobile drill-in list */}
            <div className={`md:hidden ${showMobileMenu ? 'block' : 'hidden'}`}>
              <div className="flex flex-col py-2">
                {sections.map((section) => (
                  <button
                    key={section.id}
                    {...section.tour}
                    onClick={() => {
                      setActiveSection(section.id);
                      setShowMobileMenu(false);
                    }}
                    className="flex items-center justify-between p-4 min-h-[60px] hover:bg-slate-50 active:bg-slate-100 transition-colors border-b border-slate-100 last:border-b-0 w-full text-left"
                  >
                    <div className="flex items-center gap-4">
                      <div className="bg-slate-100 p-2.5 rounded-xl text-slate-600">
                        <section.icon className="w-5 h-5" />
                      </div>
                      <span className="font-semibold text-slate-700 text-base">
                        {label(section)}
                      </span>
                    </div>
                    <ChevronRight className="w-5 h-5 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>

            {/* Section panel (md+ always; mobile when a section is selected) */}
            <div className={`${!showMobileMenu ? 'block' : 'hidden md:block'}`}>
              {sections.map(
                (section) =>
                  activeSection === section.id && (
                    <div
                      key={section.id}
                      id={`settings-panel-${section.id}`}
                      role="tabpanel"
                      aria-label={label(section)}
                      className="animate-in fade-in slide-in-from-bottom-1 duration-200"
                    >
                      {renderSection(section.id)}
                    </div>
                  )
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
