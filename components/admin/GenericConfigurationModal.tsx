import { Button } from '@/components/common/Button';
import { tourTypeAttr } from '@/config/tourAnchors';
import React from 'react';
import { X, Save } from 'lucide-react';
import {
  FeaturePermission,
  WidgetType,
  InternalToolType,
  ToolMetadata,
} from '@/types';
import { FeatureConfigurationPanel } from './FeatureConfigurationPanel';
import { Modal } from '@/components/common/Modal';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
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
  /** The widget's graduated feature switches. */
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
    <div className="px-6 py-3.5 flex items-center justify-between gap-3 bg-brand-blue-primary text-white rounded-t-2xl shrink-0">
      <div className="flex items-center gap-3">
        <div className={`bg-white/15 p-2 rounded-xl text-white`}>
          <tool.icon className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-black text-white tracking-tight">
            {tool.label} Administration
          </h2>
          <p className="text-xs text-white/80 font-medium uppercase tracking-wider">
            Global Settings & Building Defaults
          </p>
        </div>
      </div>
      <IconButton
        icon={<X className="w-6 h-6" />}
        label="Close"
        variant="on-dark"
        onClick={onClose}
        {...tourTypeAttr('admin.widget-config.close', tool.type)}
      />
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between w-full">
      <SectionLabel as="p" tone="faint" space="none">
        {hasUnsavedChanges ? 'Unsaved changes' : 'All changes saved'}
      </SectionLabel>
      <div className="flex gap-3">
        <button
          onClick={onClose}
          {...tourTypeAttr('admin.widget-config.close', tool.type)}
          className="px-6 py-2.5 rounded-2xl text-sm font-black text-slate-500 hover:bg-white transition-all border border-transparent hover:border-slate-200"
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
