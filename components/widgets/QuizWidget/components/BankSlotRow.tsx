import React, { useEffect, useState } from 'react';
import { NumberField } from '@/components/common/TextField';
import { TextField } from '@/components/common/TextField';
import { GripVertical, Shuffle, Trash2 } from 'lucide-react';
import type { QuizBankSlot } from '@/types';
import {
  describeBankSlot,
  eligibleBankQuestions,
  randomSlotPool,
  type BankContent,
} from '@/utils/questionBanks';
import { findSlotSource, slotEligibleFromSource } from './bankSlotHelpers';
import { labelClass } from './quizEditorFieldStyles';
import { BankTargetFilter } from './BankTargetFilter';
import { BankDokFilter } from './BankDokFilter';
import type { QuizEditorBankApi } from './QuizEditorModal';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { IconButton } from '@/components/common/IconButton';

interface BankSlotRowProps {
  slot: QuizBankSlot;
  eligibleCount: number | null;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  dragHandleAttributes: React.HTMLAttributes<HTMLElement>;
  dragHandleListeners: Record<string, (event: Event) => void> | undefined;
}

const bankSlotRowPropsEqual = (
  prev: BankSlotRowProps,
  next: BankSlotRowProps
): boolean =>
  prev.slot === next.slot &&
  prev.eligibleCount === next.eligibleCount &&
  prev.isSelected === next.isSelected &&
  prev.onSelect === next.onSelect &&
  prev.onRemove === next.onRemove;

export const BankSlotRow = React.memo(function BankSlotRow({
  slot,
  eligibleCount,
  isSelected,
  onSelect,
  onRemove,
  dragHandleAttributes,
  dragHandleListeners,
}: BankSlotRowProps) {
  return (
    <div
      {...tourFieldAttr('quiz-banks.slot-select', 'quiz', slot.id)}
      onClick={() => onSelect(slot.id)}
      className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg border bg-white cursor-pointer transition-all ${
        isSelected
          ? 'border-brand-blue-primary ring-2 ring-brand-blue-primary/15'
          : 'border-dashed border-slate-300 hover:border-slate-400'
      }`}
    >
      <button
        type="button"
        {...tourFieldAttr('quiz-banks.slot-drag', 'quiz', slot.id)}
        {...dragHandleAttributes}
        onPointerDown={
          dragHandleListeners?.onPointerDown as
            React.PointerEventHandler<HTMLButtonElement> | undefined
        }
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
        className="text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing touch-none p-0.5"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      <span className="w-[13px] shrink-0" aria-hidden />
      <span className="text-slate-500 font-mono font-bold text-xs w-5 shrink-0 text-center">
        ×{slot.count ?? 0}
      </span>
      <StatusBadge tone="info" shape="tag" className="shrink-0">
        <Shuffle className="w-2.5 h-2.5" aria-hidden />
        Bank
      </StatusBadge>
      <span
        role="button"
        tabIndex={0}
        aria-current={isSelected ? 'true' : undefined}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onSelect(slot.id);
        }}
        className="flex-1 min-w-0 flex flex-col gap-0.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary"
      >
        <span className="text-sm text-slate-700 truncate">
          {slot.bankTitle}
        </span>
        <span className="text-xxs text-slate-500 truncate">
          {describeBankSlot(slot, eligibleCount)}
        </span>
      </span>
      <IconButton
        icon={<Trash2 className="w-3.5 h-3.5" />}
        label="Remove bank slot"
        variant="danger-hover"
        size="xs"
        shape="tight"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        {...tourFieldAttr('quiz-banks.slot-remove-icon', 'quiz', slot.id)}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(slot.id);
        }}
      />
    </div>
  );
}, bankSlotRowPropsEqual);

interface BankSlotDetailProps {
  slot: QuizBankSlot;
  bankApi?: QuizEditorBankApi;
  onUpdate: (id: string, patch: Partial<QuizBankSlot>) => void;
  onRemove: (id: string) => void;
  stimulusSection?: React.ReactNode;
}

type LoadState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; content: BankContent }
  | { status: 'error'; message: string };

export const BankSlotDetail: React.FC<BankSlotDetailProps> = ({
  slot,
  bankApi,
  onUpdate,
  onRemove,
  stimulusSection,
}) => {
  const source = findSlotSource(bankApi?.sources, slot);
  const sourceKey = source?.key ?? null;
  const [load, setLoad] = useState<LoadState>(() =>
    bankApi && source ? { status: 'loading' } : { status: 'idle' }
  );
  const [loadSourceKey, setLoadSourceKey] = useState(sourceKey);
  if (sourceKey !== loadSourceKey) {
    setLoadSourceKey(sourceKey);
    if (bankApi && source) setLoad({ status: 'loading' });
  }

  useEffect(() => {
    if (!bankApi || !source) return;
    let cancelled = false;
    bankApi
      .loadBankContent(source)
      .then((content) => {
        if (!cancelled) setLoad({ status: 'ready', content });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setLoad({
            status: 'error',
            message:
              err instanceof Error ? err.message : 'Could not load this bank.',
          });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  const content = load.status === 'ready' ? load.content : null;
  const eligible = content
    ? eligibleBankQuestions(
        content,
        slot.targetFilter,
        randomSlotPool(slot),
        slot.dokFilter
      ).length
    : slotEligibleFromSource(source, slot);
  const count = slot.count ?? 0;
  const overdrawn = eligible != null && count > eligible;

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-slate-200 bg-white sticky top-0 z-10">
        <SectionLabel
          as="div"
          size="xs"
          tracking="wider"
          block={false}
          className="flex items-center gap-1.5"
        >
          <Shuffle
            className="w-3.5 h-3.5 text-brand-blue-primary"
            aria-hidden
          />
          Random from bank
        </SectionLabel>
        <h4 className="text-base font-bold text-slate-900 truncate mt-0.5">
          {slot.bankTitle}
        </h4>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
        {!source && (
          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 font-semibold">
            This bank is no longer available.
          </div>
        )}
        {load.status === 'error' && (
          <div className="p-2.5 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-lg text-xs text-brand-red-dark font-bold">
            {load.message}
          </div>
        )}

        <div>
          <label className={labelClass}>Bank</label>
          {/* no-tour-anchor: read-only display of the chosen bank's title */}
          <TextField
            value={slot.bankTitle}
            onChange={() => undefined}
            readOnly
            aria-label="Bank title"
          />
          {source?.kind === 'plc' && (
            <p className="mt-1 text-xs text-slate-600">
              Shared by {source.sharedByName ?? 'a PLC teammate'}
              {source.plcName ? ` · ${source.plcName}` : ''}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="bank-slot-count">
              Questions per attempt
            </label>
            <NumberField
              id="bank-slot-count"
              anchor={tourTypeAttr('quiz-banks.slot-count', 'quiz')}
              min={1}
              max={eligible ?? undefined}
              value={count}
              normalize={(n) => Math.max(0, Math.trunc(n))}
              onChange={(n) => onUpdate(slot.id, { count: n })}
            />
            <p
              className={`mt-1 text-xs ${overdrawn || count < 1 ? 'text-brand-red-dark font-semibold' : 'text-slate-600'}`}
            >
              {load.status === 'loading'
                ? 'Counting eligible questions…'
                : eligible != null
                  ? `Draws ${count} of ${eligible} eligible`
                  : `Draws ${count}`}
            </p>
          </div>
          <div>
            <label className={labelClass} htmlFor="bank-slot-points">
              Points each
            </label>
            <NumberField
              id="bank-slot-points"
              anchor={tourTypeAttr('quiz-banks.slot-points', 'quiz')}
              min={1}
              max={100}
              value={slot.points ?? 1}
              normalize={(n) => Math.min(100, Math.max(1, Math.trunc(n)))}
              onChange={(n) => onUpdate(slot.id, { points: n })}
            />
          </div>
        </div>

        <div>
          <label className={labelClass} htmlFor="bank-slot-dealing">
            Draw
          </label>
          <Select
            id="bank-slot-dealing"
            anchor={tourTypeAttr('quiz-banks.slot-dealing', 'quiz')}
            value={slot.dealing === 'balanced' ? 'balanced' : 'random'}
            onChange={(value) =>
              onUpdate(slot.id, {
                dealing: value === 'balanced' ? 'balanced' : undefined,
              })
            }
          >
            <option value="random">At random</option>
            <option value="balanced">Evenly in each class</option>
          </Select>
        </div>

        <div>
          <label className={labelClass}>Target filter</label>
          {content ? (
            <BankTargetFilter
              bank={content}
              value={slot.targetFilter ?? []}
              onChange={(next) =>
                onUpdate(slot.id, {
                  targetFilter: next.length > 0 ? next : undefined,
                })
              }
            />
          ) : (
            <p className="text-xs text-slate-500">
              {load.status === 'loading'
                ? 'Loading bank…'
                : slot.targetFilter?.length
                  ? `${slot.targetFilter.length} target${slot.targetFilter.length === 1 ? '' : 's'} selected.`
                  : 'Draws from every question in the bank.'}
            </p>
          )}
        </div>

        {content && (
          <BankDokFilter
            questions={content.questions}
            value={slot.dokFilter ?? []}
            onChange={(next) =>
              onUpdate(slot.id, {
                dokFilter: next.length > 0 ? next : undefined,
              })
            }
          />
        )}

        {stimulusSection}

        <button
          type="button"
          {...tourTypeAttr('quiz-banks.slot-remove', 'quiz')}
          onClick={() => onRemove(slot.id)}
          className="flex items-center gap-1.5 px-3 py-2 border border-rose-200 rounded-lg text-xs font-bold text-rose-700 hover:bg-rose-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Remove slot
        </button>
      </div>
    </div>
  );
};
