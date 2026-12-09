import React from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import type { GradebookScaleOption } from '@/hooks/useGradebookSettings';
import {
  ProficiencyFields,
  type ProficiencyValue,
} from '@/components/gradebook/settings/ProficiencyFields';

/** ANALYSIS.md D11: edit one Course's (or unlinked Class's) scale and Combine evidence method. */
export const ProficiencyDialog: React.FC<{
  name: string;
  courseName: string | null;
  value: ProficiencyValue;
  scaleOptions: GradebookScaleOption[];
  onChange: (next: ProficiencyValue) => void;
  onClose: () => void;
}> = ({ name, courseName, value, scaleOptions, onChange, onClose }) => (
  <Modal
    isOpen
    onClose={onClose}
    title={`Proficiency for ${courseName ?? name}`}
    maxWidth="max-w-[560px]"
    closeTourId="analysis.proficiency-close"
    footer={
      <div className="flex justify-center">
        {/* no-tour-anchor: closes the window, like its close button */}
        <Button variant="primary" textCase="sentence" onClick={onClose}>
          Done
        </Button>
      </div>
    }
  >
    <div className="flex flex-col gap-3">
      {courseName && (
        <p className="m-0 text-sm text-slate-600">
          Applies to every class in {courseName}.
        </p>
      )}
      <ProficiencyFields
        value={value}
        readOnly={false}
        scaleOptions={scaleOptions}
        onChange={(patch) => onChange({ ...value, ...patch })}
        anchors={{
          scale: tourAttr('analysis.proficiency-scale'),
          method: tourAttr('analysis.proficiency-method'),
        }}
        idPrefix="analysis-prof"
      />
    </div>
  </Modal>
);
