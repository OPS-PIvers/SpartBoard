import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, LayoutTemplate, Square } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type { DashboardTemplate } from '@/types';

const BLANK_ID = 'blank';

interface Props {
  templates: readonly DashboardTemplate[];
  busy: boolean;
  onStart: (template: DashboardTemplate | null) => void;
  onClose: () => void;
}

export const StarterBoardDialog: React.FC<Props> = ({
  templates,
  busy,
  onStart,
  onClose,
}) => {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? BLANK_ID);
  const options = [
    ...templates.map((tpl) => ({
      id: tpl.id,
      name: tpl.name,
      description: tpl.description,
      blank: false,
    })),
    {
      id: BLANK_ID,
      name: t('starterBoard.blank', { defaultValue: 'Blank board' }),
      description: '',
      blank: true,
    },
  ];

  const start = () => {
    onStart(templates.find((tpl) => tpl.id === selectedId) ?? null);
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('starterBoard.title', { defaultValue: 'Start with a board' })}
      maxWidth="max-w-lg"
      zIndex="z-modal-deep"
      closeOnBackdrop={false}
      footer={
        <div className="flex justify-end">
          <Button
            {...tourAttr('starter-board.start')}
            type="button"
            textCase="sentence"
            onClick={start}
            disabled={busy}
            isLoading={busy}
            data-testid="starter-board-start"
          >
            {t('starterBoard.start', { defaultValue: 'Start' })}
          </Button>
        </div>
      }
    >
      <div
        role="radiogroup" // allow-radiogroup: template cards with names and descriptions
        aria-label={t('starterBoard.title', {
          defaultValue: 'Start with a board',
        })}
        className="space-y-2"
      >
        {options.map((option) => {
          const selected = option.id === selectedId;
          const Icon = option.blank ? Square : LayoutTemplate;
          return (
            <button
              {...tourFieldAttr(
                'starter-board.option',
                'starter-board',
                option.id
              )}
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={busy}
              onClick={() => setSelectedId(option.id)}
              data-testid={`starter-board-option-${option.id}`}
              className={`w-full flex items-center gap-3 rounded-xl border-2 p-3 text-left transition-colors disabled:cursor-not-allowed ${
                selected
                  ? 'border-brand-blue-primary bg-brand-blue-primary/5'
                  : 'border-slate-200 bg-white hover:border-brand-blue-light'
              }`}
            >
              <span className="w-9 h-9 shrink-0 rounded-xl bg-brand-blue-primary/10 flex items-center justify-center">
                <Icon className="w-4 h-4 text-brand-blue-primary" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-slate-800 break-words">
                  {option.name}
                </span>
                {option.description && (
                  <span className="block text-xs text-slate-500 break-words">
                    {option.description}
                  </span>
                )}
              </span>
              {selected && (
                <Check className="w-5 h-5 shrink-0 text-brand-blue-primary" />
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
};
