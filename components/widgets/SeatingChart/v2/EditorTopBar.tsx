import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Dices,
  MoreHorizontal,
  Printer,
  Redo2,
  Undo2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Select } from '@/components/common/Select';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useDashboard } from '@/context/useDashboard';
import type { CanvasMode } from './RoomCanvas';
import type { SeatingEditor } from './useSeatingEditor';

const SC = 'seating-chart';

const FULL_BAR_MIN_WIDTH = 500;
const MODE_TABS_MIN_WIDTH = 220;

const MODE_OPTIONS: { value: CanvasMode; label: string }[] = [
  { value: 'view', label: 'View' },
  { value: 'seats', label: 'Seats' },
  { value: 'room', label: 'Room' },
];

type BarProps = {
  editor: SeatingEditor;
  onPrint: (everyClass: boolean) => void;
};

const useElementWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth || null);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

const useClassChoice = (editor: SeatingEditor) => {
  const { rosters } = useDashboard();
  const rosterId = editor.widgetRoster.rosterId;
  const known = rosters.some((r) => r.id === rosterId);
  const select = (id: string) => {
    if (!id) return;
    const typed = editor.config.rosterMode === 'custom';
    editor.widgetRoster.selectRoster(
      id,
      typed ? { rosterMode: 'class', names: '' } : {}
    );
  };
  const anchor = known
    ? tourAttr('seating.class-chip', editor.widget.id, SC)
    : tourAttr('seating.select-class', editor.widget.id, SC);
  return { rosters, rosterId, known, select, anchor };
};

const ClassChip: React.FC<{ editor: SeatingEditor }> = ({ editor }) => {
  const { rosters, rosterId, known, select, anchor } = useClassChoice(editor);
  return (
    <Select
      aria-label="Class"
      size="sm"
      look="glass"
      className="min-w-0 max-w-56"
      value={known && rosterId ? rosterId : ''}
      placeholder={known ? undefined : 'Select class'}
      onChange={select}
      options={rosters.map((r) => ({ value: r.id, label: r.name }))}
      anchor={anchor}
    />
  );
};

const UndoRedo: React.FC<{ editor: SeatingEditor }> = ({ editor }) => (
  <div className="flex items-center">
    <IconButton
      icon={<Undo2 className="w-4 h-4" />}
      label="Undo"
      variant="on-dark"
      size="sm"
      shape="rounded"
      disabled={!editor.canUndo}
      onClick={editor.undo}
      {...tourAttr('seating.undo', editor.widget.id, SC)}
    />
    <IconButton
      icon={<Redo2 className="w-4 h-4" />}
      label="Redo"
      variant="on-dark"
      size="sm"
      shape="rounded"
      disabled={!editor.canRedo}
      onClick={editor.redo}
      {...tourAttr('seating.redo', editor.widget.id, SC)}
    />
  </div>
);

const PrintControl: React.FC<BarProps> = ({ editor, onPrint }) =>
  editor.otherSeatedClasses.length > 0 ? (
    <OverflowMenu
      ariaLabel="Print"
      triggerIcon={Printer}
      triggerTitle="Print"
      triggerClassName="rounded-xl p-1.5 text-white/80 hover:bg-white/15 hover:text-white"
      triggerAnchor={tourAttr('seating.print', editor.widget.id, SC)}
      items={[
        {
          label: 'Print this class',
          onClick: () => onPrint(false),
          anchor: tourFieldAttr('seating.print-option', SC, 'class'),
        },
        {
          label: 'Print every class',
          onClick: () => onPrint(true),
          anchor: tourFieldAttr('seating.print-option', SC, 'every'),
        },
      ]}
    />
  ) : (
    <IconButton
      icon={<Printer className="w-4 h-4" />}
      label="Print"
      variant="on-dark"
      size="md"
      shape="rounded"
      onClick={() => onPrint(false)}
      {...tourAttr('seating.print', editor.widget.id, SC)}
    />
  );

const NarrowMenu: React.FC<BarProps & { includeModes: boolean }> = ({
  editor,
  onPrint,
  includeModes,
}) => {
  const { rosters, rosterId, known, select, anchor } = useClassChoice(editor);
  const modeItems: OverflowMenuItem[] = includeModes
    ? MODE_OPTIONS.map((o) => ({
        id: `mode-${o.value}`,
        label: o.label,
        checked: editor.mode === o.value,
        onClick: () => editor.setMode(o.value),
        anchor: tourFieldAttr('seating.mode', SC, o.value),
      }))
    : [];
  const classItems: OverflowMenuItem[] =
    rosters.length > 0
      ? [
          {
            id: 'class',
            label: known ? 'Class' : 'Select class',
            icon: Users,
            onClick: () => undefined,
            anchor,
            submenu: rosters.map((r) => ({
              id: r.id,
              label: r.name,
              checked: r.id === rosterId,
              onClick: () => select(r.id),
            })),
          },
        ]
      : [];
  const modeActions: OverflowMenuItem[] =
    editor.mode === 'view'
      ? [
          {
            label: 'Pick random',
            icon: Dices,
            onClick: editor.pickRandom,
            anchor: tourAttr('seating.pick-random', editor.widget.id, SC),
          },
        ]
      : editor.mode === 'room'
        ? [
            {
              label: 'Undo',
              icon: Undo2,
              disabled: !editor.canUndo,
              keepOpen: true,
              onClick: editor.undo,
              anchor: tourAttr('seating.undo', editor.widget.id, SC),
            },
            {
              label: 'Redo',
              icon: Redo2,
              disabled: !editor.canRedo,
              keepOpen: true,
              onClick: editor.redo,
              anchor: tourAttr('seating.redo', editor.widget.id, SC),
            },
          ]
        : [];
  const printItems: OverflowMenuItem[] =
    editor.otherSeatedClasses.length > 0
      ? [
          {
            label: 'Print this class',
            icon: Printer,
            onClick: () => onPrint(false),
            anchor: tourFieldAttr('seating.print-option', SC, 'class'),
          },
          {
            label: 'Print every class',
            icon: Printer,
            onClick: () => onPrint(true),
            anchor: tourFieldAttr('seating.print-option', SC, 'every'),
          },
        ]
      : [
          {
            label: 'Print',
            icon: Printer,
            onClick: () => onPrint(false),
            anchor: tourAttr('seating.print', editor.widget.id, SC),
          },
        ];
  const currentMode = MODE_OPTIONS.find((o) => o.value === editor.mode)?.label;
  return (
    <OverflowMenu
      items={[...modeItems, ...classItems, ...modeActions, ...printItems]}
      placement={includeModes ? 'bottom-start' : 'bottom-end'}
      triggerClassName={
        includeModes
          ? 'h-8 gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-brand-blue-dark'
          : 'h-8 w-8 rounded-xl text-white/80 hover:bg-white/15 hover:text-white'
      }
      triggerAnchor={tourAttr('seating.toolbar-menu', editor.widget.id, SC)}
      triggerContent={
        includeModes ? (
          <>
            {currentMode}
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </>
        ) : (
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
        )
      }
    />
  );
};

export const EditorTopBar: React.FC<BarProps> = ({ editor, onPrint }) => {
  const { ref, width } = useElementWidth();
  const narrow = width !== null && width < FULL_BAR_MIN_WIDTH;
  const tiny = width !== null && width < MODE_TABS_MIN_WIDTH;
  return (
    <div
      ref={ref}
      className={`h-12 shrink-0 flex items-center gap-2 pl-2 bg-brand-blue-primary ${narrow ? 'pr-2' : 'pr-6'}`}
    >
      {!tiny && (
        <SegmentedControl
          tone="onDark"
          size={narrow ? 'sm' : 'default'}
          ariaLabel="Seating chart mode"
          value={editor.mode}
          onChange={editor.setMode}
          options={MODE_OPTIONS.map((o) => ({
            ...o,
            anchor: tourFieldAttr('seating.mode', SC, o.value),
          }))}
        />
      )}
      {narrow ? (
        <div className={tiny ? '' : 'ml-auto'}>
          <NarrowMenu editor={editor} onPrint={onPrint} includeModes={tiny} />
        </div>
      ) : (
        <>
          {editor.mode === 'room' && <UndoRedo editor={editor} />}
          <div className="ml-auto flex items-center gap-1.5 min-w-0">
            <ClassChip editor={editor} />
            {editor.mode === 'view' && (
              <Button
                className="shrink-0 whitespace-nowrap border-transparent! text-brand-blue-primary! hover:bg-white/90!"
                variant="outline"
                size="sm"
                textCase="sentence"
                icon={<Dices className="w-4 h-4" />}
                onClick={editor.pickRandom}
                {...tourAttr('seating.pick-random', editor.widget.id, SC)}
              >
                Pick random
              </Button>
            )}
            <PrintControl editor={editor} onPrint={onPrint} />
          </div>
        </>
      )}
    </div>
  );
};
