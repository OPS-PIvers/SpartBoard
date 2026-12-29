import React from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QuizPublicQuestion } from '@/types';
import {
  AnswerImageReloadArea,
  AnswerImageZoomButton,
  AnswerLabel,
} from './AnswerImage';
import { pictureOnlyName } from './pictureOnlyName';
import { ReadAloudButton } from './readAloud/ReadAloudButton';
import { READ_ALOUD_HIGHLIGHT_CLASS } from './readAloud/readAloudHighlight';
import type { ReadAloudItemControls } from './readAloud/useQuizReadAloud';
import { tourAttr } from '@/config/tourAnchors';

interface OrderingListInputProps {
  question: QuizPublicQuestion;
  initialOrder: number[];
  onChange: (answer: string) => void;
  disabled?: boolean;
  light?: boolean;
  readAloud?: ReadAloudItemControls;
  keep?: { kept: boolean };
}

const Row: React.FC<{
  id: string;
  position: number;
  count: number;
  label: string;
  image?: string;
  pictureOnly?: boolean;
  disabled?: boolean;
  light?: boolean;
  onMove: (dir: 'up' | 'down') => void;
  speaker: React.ReactNode;
  highlighted: boolean;
}> = ({
  id,
  position,
  count,
  label,
  image,
  pictureOnly = false,
  disabled,
  light,
  onMove,
  speaker,
  highlighted,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });
  const { t } = useTranslation();
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const slotPosition = t('quizStudent.ordering.position', 'position {{n}}', {
    n: position + 1,
  });
  const arrowCls = `touch-target-expand min-w-[44px] min-h-[36px] p-1 disabled:opacity-20 transition-colors ${light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-white'}`;
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`relative flex items-center gap-2 rounded-xl ${isDragging ? 'z-10' : ''} ${highlighted ? READ_ALOUD_HIGHLIGHT_CLASS : ''}`}
    >
      <span
        className={`font-black text-sm w-6 shrink-0 text-center ${light ? 'text-brand-blue-primary' : 'text-brand-blue-lighter'}`}
      >
        {position + 1}.
      </span>
      <div
        className={`flex flex-1 min-w-0 items-center gap-2 rounded-xl border-2 p-1.5 text-sm font-bold transition-shadow ${
          isDragging
            ? light
              ? 'bg-white border-brand-blue-light shadow-lg ring-2 ring-brand-blue-light/40 text-slate-700'
              : 'bg-slate-600 border-brand-blue-lighter shadow-lg text-white'
            : light
              ? 'bg-white border-slate-300 text-slate-700'
              : 'bg-slate-700 border-slate-600 text-white'
        }`}
      >
        <button
          {...tourAttr('student.quiz.ordering-drag')}
          type="button"
          ref={setActivatorNodeRef}
          {...listeners}
          {...attributes}
          disabled={disabled}
          aria-label={t(
            'quizStudent.ordering.dragToReorder',
            '{{label}}, {{position}}. Drag to reorder.',
            { label, position: slotPosition }
          )}
          className={`flex h-11 w-8 shrink-0 items-center justify-center rounded-lg touch-none select-none ${disabled ? 'cursor-default opacity-40' : 'cursor-grab active:cursor-grabbing'} ${light ? 'text-slate-400 hover:bg-slate-100 hover:text-slate-700' : 'text-slate-400 hover:bg-slate-600 hover:text-white'}`}
        >
          <GripVertical className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="min-w-0 flex-1 wrap-break-word">
          <AnswerLabel
            label={label}
            image={image}
            layout="compact"
            pictureOnly={pictureOnly}
          />
        </span>
      </div>
      {image ? <AnswerImageZoomButton src={image} label={label} /> : null}
      {speaker}
      <div className="flex flex-col">
        <button
          {...tourAttr('student.quiz.ordering-move-up')}
          type="button"
          onClick={() => onMove('up')}
          disabled={(disabled ?? false) || position === 0}
          className={arrowCls}
          aria-label={t('quizStudent.ordering.moveUp', 'Move {{position}} up', {
            position: slotPosition,
          })}
        >
          ▲
        </button>
        <button
          {...tourAttr('student.quiz.ordering-move-down')}
          type="button"
          onClick={() => onMove('down')}
          disabled={(disabled ?? false) || position === count - 1}
          className={arrowCls}
          aria-label={t(
            'quizStudent.ordering.moveDown',
            'Move {{position}} down',
            { position: slotPosition }
          )}
        >
          ▼
        </button>
      </div>
    </li>
  );
};

export const OrderingListInput: React.FC<OrderingListInputProps> = ({
  question,
  initialOrder,
  onChange,
  disabled,
  light,
  readAloud,
  keep,
}) => {
  const { t } = useTranslation();
  const items = question.orderingItems ?? [];
  const images =
    question.orderingImages?.length === items.length
      ? question.orderingImages
      : undefined;
  const [order, setOrder] = React.useState<number[]>(initialOrder);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const commit = (next: number[]) => {
    setOrder(next);
    onChange(next.map((i) => items[i]).join('|'));
  };

  const move = (position: number, dir: 'up' | 'down') => {
    const target = dir === 'up' ? position - 1 : position + 1;
    if (target < 0 || target >= order.length) return;
    commit(arrayMove(order, position, target));
  };

  const handleDragEnd = (e: DragEndEvent) => {
    if (disabled || !e.over) return;
    const from = order.indexOf(Number(e.active.id));
    const to = order.indexOf(Number(e.over.id));
    if (from < 0 || to < 0) return;
    commit(arrayMove(order, from, to));
  };

  return (
    <AnswerImageReloadArea light={light === true}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={order.map(String)}
          strategy={verticalListSortingStrategy}
        >
          <ol className="space-y-2">
            {order.map((itemIndex, position) => {
              const label = items[itemIndex];
              const pictureName = pictureOnlyName(
                t,
                question,
                label,
                images?.[itemIndex],
                itemIndex + 1
              );
              return (
                <Row
                  key={itemIndex}
                  id={String(itemIndex)}
                  position={position}
                  count={order.length}
                  label={pictureName ?? label}
                  pictureOnly={!!pictureName}
                  image={images?.[itemIndex]}
                  disabled={disabled}
                  light={light}
                  onMove={(dir) => move(position, dir)}
                  speaker={
                    readAloud ? (
                      <ReadAloudButton
                        label={t('quizReadAloud.readItem', 'Read item aloud')}
                        status={readAloud.status('orderingItem', label)}
                        onClick={() => readAloud.play('orderingItem', label)}
                        onStop={readAloud.stop}
                      />
                    ) : null
                  }
                  highlighted={
                    readAloud?.highlighted('orderingItem', label) === true
                  }
                />
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
      {keep && (
        <button
          {...tourAttr('student.quiz.ordering-keep')}
          type="button"
          onClick={() => commit(order)}
          disabled={disabled}
          aria-pressed={keep.kept}
          className={`mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border-2 px-3 py-2 text-sm font-bold disabled:opacity-50 ${
            keep.kept
              ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary'
              : light
                ? 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                : 'border-slate-600 bg-slate-800 text-slate-200 hover:border-slate-500'
          }`}
        >
          {keep.kept && (
            <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
          )}
          {t('quizStudent.ordering.keepOrder', 'Keep this order')}
        </button>
      )}
    </AnswerImageReloadArea>
  );
};
