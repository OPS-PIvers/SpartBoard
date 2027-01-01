import { Button } from '@/components/common/Button';
import { tourTypeAttr } from '@/config/tourAnchors';
import React from 'react';
import { Save } from 'lucide-react';
import {
  FeaturePermission,
  WidgetType,
  InternalToolType,
  ToolMetadata,
} from '@/types';
import { FeatureConfigurationPanel } from './FeatureConfigurationPanel';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface GenericConfigurationModalProps {
  tool: ToolMetadata;
  permission: FeaturePermission;
  onClose: () => void;
  onSave: () => void | Promise<void>;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
  updatePermission: (
    widgetType: WidgetType | InternalToolType,
    updates: Partial<FeaturePermission>
  ) => void;
  showMessage: (type: 'success' | 'error', text: string) => void;
  uploadWeatherImage: (rangeId: string, file: File) => Promise<string>;
  features?: React.ReactNode;
}

export const GenericConfigurationModal: React.FC<
  GenericConfigurationModalProps
> = ({
  tool,
  permission,
  onClose,
  onSave,
  isSaving,
  hasUnsavedChanges,
  updatePermission,
  showMessage,
  uploadWeatherImage,
  features,
}) => {
  const header = (
    <ModalHeader
      leading={
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
          <tool.icon className="h-5 w-5" />
        </div>
      }
      title={`${tool.label} Administration`}
      subtitle="Global Settings & Building Defaults"
      onClose={onClose}
      closeAttrs={tourTypeAttr('admin.widget-config.close', tool.type)}
    />
  );

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-3">
      <SectionLabel as="p" tone="faint" space="none">
        {hasUnsavedChanges ? 'Unsaved changes' : 'All changes saved'}
      </SectionLabel>
      <div className="ml-auto flex flex-wrap justify-end gap-3">
        <button
          onClick={onClose}
          {...tourTypeAttr('admin.widget-config.close', tool.type)}
          className="px-4 sm:px-6 py-2.5 rounded-2xl text-sm font-black text-slate-500 hover:bg-white transition-all border border-transparent hover:border-slate-200"
        >
          Cancel
        </button>
        <Button
          onClick={() => {
            void onSave();
          }}
          disabled={isSaving || !hasUnsavedChanges}
          {...tourTypeAttr('admin.widget-config.save', tool.type)}
          type="button"
          textCase="sentence"
          shape="xl"
        >
          {isSaving ? (
            <>
              <Spinner size="sm" /> Saving...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" /> Save Configuration
            </>
          )}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      maxWidth="max-w-4xl"
      customHeader={header}
      footer={footer}
      className="p-0!"
      contentClassName="bg-slate-50"
      footerClassName="px-6 py-4 flex items-center justify-between w-full"
    >
      <div className="p-6 space-y-8">
        <FeatureConfigurationPanel
          tool={tool}
          permission={permission}
          updatePermission={updatePermission}
          showMessage={showMessage}
          uploadWeatherImage={uploadWeatherImage}
        />
        {features && (
          <section className="space-y-3">
            <SectionLabel as="h3" size="xs" space="none">
              Features
            </SectionLabel>
            {features}
          </section>
        )}
      </div>
    </Modal>
  );
};
