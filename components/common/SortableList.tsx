import React, { useMemo } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import { restrictToParentElement } from '@dnd-kit/modifiers';
import {
  arrayMove,
  SortableContext,
  SortingStrategy,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

export interface SortableListDragHandleProps {
  attributes: React.HTMLAttributes<HTMLElement>;
  listeners: Record<string, (event: Event) => void> | undefined;
  isDragging: boolean;
}

interface SortableListProps<T> {
  items: T[];
  getId: (item: T) => string;
  onReorder: (next: T[], movedId: string) => void;
  renderItem: (
    item: T,
    dragHandle: SortableListDragHandleProps,
    index: number
  ) => React.ReactNode;
  className?: string;
  layout?: 'vertical' | 'grid';
}

const STRATEGY_BY_LAYOUT: Record<'vertical' | 'grid', SortingStrategy> = {
  vertical: verticalListSortingStrategy,
  grid: rectSortingStrategy,
};

const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 8 } };
const KEYBOARD_SENSOR_OPTIONS = {
  coordinateGetter: sortableKeyboardCoordinates,
};

interface SortableRowProps {
  id: string;
  children: (handle: SortableListDragHandleProps) => React.ReactNode;
}

const SortableRow: React.FC<SortableRowProps> = ({ id, children }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    position: 'relative',
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style}>
      {children({
        attributes: attributes,
        listeners: listeners as
          Record<string, (event: Event) => void> | undefined,
        isDragging,
      })}
    </div>
  );
};

export function SortableList<T>({
  items,
  getId,
  onReorder,
  renderItem,
  className,
  layout = 'vertical',
}: SortableListProps<T>): React.ReactElement {
  const sensors = useSensors(
    useSensor(PointerSensor, POINTER_SENSOR_OPTIONS),
    useSensor(KeyboardSensor, KEYBOARD_SENSOR_OPTIONS)
  );

  const ids = useMemo(() => items.map(getId), [items, getId]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(items, oldIndex, newIndex), String(active.id));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToParentElement]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ids} strategy={STRATEGY_BY_LAYOUT[layout]}>
        <div className={className}>
          {items.map((item, index) => {
            const id = ids[index];
            return (
              <SortableRow key={id} id={id}>
                {(handle) => renderItem(item, handle, index)}
              </SortableRow>
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
}
