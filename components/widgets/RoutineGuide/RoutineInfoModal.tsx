import React from 'react';
import { Modal } from '@/components/common/Modal';
import { RoutineGuideRoutine } from '@/types';
import { ROUTINE_GUIDE_INFO_FIELDS as SECTIONS } from '@/config/routineGuide';
import { SectionLabel } from '@/components/common/SectionLabel';

export const RoutineInfoModal: React.FC<{
  routine: RoutineGuideRoutine;
  onClose: () => void;
}> = ({ routine, onClose }) => (
  <Modal isOpen onClose={onClose} title={routine.name} maxWidth="max-w-xl">
    <div className="space-y-5 pb-2">
      {SECTIONS.map((s) => {
        const text = routine.info?.[s.key]?.trim();
        if (!text) return null;
        return (
          <section key={s.key}>
            <SectionLabel as="h4" size="xs" weight="black">
              {s.label}
            </SectionLabel>
            <p className="text-base text-slate-800 leading-relaxed whitespace-pre-line">
              {text}
            </p>
          </section>
        );
      })}
    </div>
  </Modal>
);
