import React, { useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Armchair,
  Circle,
  Copy,
  ImagePlus,
  ListChecks,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Shuffle,
  Square,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { Select } from '@/components/common/Select';
import { SectionLabel } from '@/components/common/SectionLabel';
import { NumberField, TextField } from '@/components/common/TextField';
import { ToggleRow } from '@/components/common/ToggleRow';
import { Avatar } from './SeatPiece';
import type { SeatingEditor } from './useSeatingEditor';
import type { FurnitureType } from './roomModel';
import { ROOM_LAYOUT_IDS, type RoomLayoutId } from './roomLayouts';

const FURNITURE_BUTTONS: {
  type: FurnitureType;
  label: string;
  icon: React.ElementType;
}[] = [
  { type: 'desk', label: 'Desk', icon: Square },
  { type: 'table-rect', label: 'Table', icon: RectangleHorizontal },
  { type: 'table-round', label: 'Round table', icon: Circle },
  { type: 'teacher-desk', label: 'Teacher desk', icon: User },
  { type: 'rug', label: 'Rug', icon: Armchair },
];

const LAYOUT_LABELS: Record<RoomLayoutId, string> = {
  rows: 'Rows',
  pairs: 'Pairs',
  pods: 'Groups of 4',
  horseshoe: 'Horseshoe',
  tables: 'Tables',
};

const Section: React.FC<{
  title: string;
  children: React.ReactNode;
  className?: string;
}> = ({ title, children, className = '' }) => (
  <section className={`px-3 py-3 border-b border-slate-200 ${className}`}>
    <SectionLabel as="h3" weight="bold" space="sm">
      {title}
    </SectionLabel>
    {children}
  </section>
);

/** Room mode: layouts, furniture to add, and the room itself. */
export const RoomToolsPanel: React.FC<{ editor: SeatingEditor }> = ({
  editor,
}) => {
  const [layout, setLayout] = useState<RoomLayoutId>('rows');
  const [seats, setSeats] = useState<number | undefined>(undefined);
  const [columns, setColumns] = useState(6);
  const seatCount = seats ?? (editor.students.length || 24);
  return (
    <>
      <Section title="Layout">
        <div className="grid grid-cols-2 gap-2">
          <Select
            className="col-span-2"
            size="sm"
            aria-label="Layout"
            value={layout}
            onChange={(v) => setLayout(v)}
            options={ROOM_LAYOUT_IDS.map((id) => ({
              value: id,
              label: LAYOUT_LABELS[id],
            }))}
          />
          <NumberField
            size="sm"
            label="Seats"
            min={1}
            max={60}
            value={seatCount}
            onChange={(n) => setSeats(Math.max(1, Math.min(60, n)))}
          />
          {(layout === 'rows' || layout === 'pairs') && (
            <NumberField
              size="sm"
              label="Columns"
              min={1}
              max={12}
              value={columns}
              onChange={(n) => setColumns(Math.max(1, Math.min(12, n)))}
            />
          )}
        </div>
        <Button
          className="mt-2"
          variant="outline"
          size="sm"
          textCase="sentence"
          fullWidth
          onClick={() =>
            void editor.applyLayout({ layout, seats: seatCount, columns })
          }
        >
          Use layout
        </Button>
      </Section>
      <Section title="Add">
        <div className="grid grid-cols-1 gap-0.5">
          {FURNITURE_BUTTONS.map((b) => (
            <button
              key={b.type}
              type="button"
              onClick={() => editor.addPiece(b.type)}
              className="flex items-center gap-2.5 px-2 py-1.5 rounded-md text-sm font-medium text-slate-700 hover:bg-slate-100 text-left"
            >
              <b.icon className="w-4 h-4 text-slate-500" aria-hidden="true" />
              {b.label}
            </button>
          ))}
        </div>
      </Section>
    </>
  );
};

/** Room mode: what you can do to the selected pieces. */
export const SelectionPanel: React.FC<{
  editor: SeatingEditor;
  compact?: boolean;
}> = ({ editor, compact = false }) => {
  const ids = editor.selectedIds;
  const one =
    ids.size === 1 ? editor.furniture.find((f) => ids.has(f.id)) : undefined;
  if (ids.size === 0) return null;
  const actions = (
    <div className="flex items-center gap-0.5 flex-wrap">
      <IconButton
        icon={<RotateCcw className="w-4 h-4" />}
        label="Rotate left"
        variant="muted"
        size="sm"
        shape="rounded"
        onClick={() => editor.rotateSelected(-90)}
      />
      <IconButton
        icon={<RotateCw className="w-4 h-4" />}
        label="Rotate right"
        variant="muted"
        size="sm"
        shape="rounded"
        onClick={() => editor.rotateSelected(90)}
      />
      <IconButton
        icon={<Copy className="w-4 h-4" />}
        label="Duplicate"
        variant="muted"
        size="sm"
        shape="rounded"
        onClick={editor.duplicateSelected}
      />
      <IconButton
        icon={<Trash2 className="w-4 h-4" />}
        label="Delete"
        variant="danger-hover"
        size="sm"
        shape="rounded"
        onClick={editor.deleteSelected}
      />
    </div>
  );
  if (compact) return actions;
  return (
    <Section title={one ? 'Selected' : `${ids.size} selected`}>
      {actions}
      {one && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <TextField
            className="col-span-2"
            size="sm"
            label="Label"
            value={one.label ?? ''}
            maxLength={40}
            onChange={(v) =>
              editor.updatePiece(one.id, { label: v || undefined })
            }
          />
          <NumberField
            size="sm"
            label="Width"
            min={30}
            max={600}
            value={Math.round(one.width)}
            onChange={(n) =>
              editor.updatePiece(one.id, {
                width: Math.max(30, Math.min(600, n)),
              })
            }
          />
          <NumberField
            size="sm"
            label="Height"
            min={30}
            max={600}
            value={Math.round(one.height)}
            onChange={(n) =>
              editor.updatePiece(one.id, {
                height: Math.max(30, Math.min(600, n)),
              })
            }
          />
        </div>
      )}
      {ids.size > 1 && (
        <div className="mt-2 flex items-center gap-0.5 flex-wrap">
          {(
            [
              ['left', AlignStartVertical, 'Align left'],
              ['hcenter', AlignCenterVertical, 'Align centers'],
              ['right', AlignEndVertical, 'Align right'],
              ['top', AlignStartHorizontal, 'Align top'],
              ['vcenter', AlignCenterHorizontal, 'Align middles'],
              ['bottom', AlignEndHorizontal, 'Align bottom'],
            ] as const
          ).map(([m, Icon, label]) => (
            <IconButton
              key={m}
              icon={<Icon className="w-4 h-4" />}
              label={label}
              variant="muted"
              size="sm"
              shape="rounded"
              onClick={() => editor.align(m)}
            />
          ))}
        </div>
      )}
    </Section>
  );
};

const StudentRow: React.FC<{
  editor: SeatingEditor;
  student: SeatingEditor['students'][number];
  seated: boolean;
}> = ({ editor, student, seated }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const active = editor.activeStudentId === student.id;
  const url = editor.photos.urlFor(student.photoKey);
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-seating-student', student.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => editor.setActiveStudentId(active ? null : student.id)}
      className={`group flex items-center gap-2 px-2 py-1 rounded-md cursor-pointer ${
        active
          ? 'bg-brand-blue-lighter ring-1 ring-brand-blue-primary'
          : 'hover:bg-slate-100'
      }`}
    >
      {editor.showPhotos && (
        <Avatar size={28} occupant={{ ...student, photoUrl: url }} />
      )}
      <span
        className={`flex-1 min-w-0 text-sm truncate ${seated ? 'text-slate-500' : 'font-semibold text-slate-800'}`}
      >
        {student.listName}
      </span>
      {editor.photos.status !== 'off' && (
        <>
          <IconButton
            icon={<ImagePlus className="w-4 h-4" />}
            label={url ? 'Replace photo' : 'Add photo'}
            variant="muted"
            size="xs"
            shape="rounded"
            className="opacity-0 group-hover:opacity-100 touch:opacity-100 focus-visible:opacity-100"
            onClick={(e) => {
              e.stopPropagation();
              fileRef.current?.click();
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void editor.savePhoto(student.id, f);
            }}
          />
        </>
      )}
    </li>
  );
};

/** Seats mode: who still needs a seat, plus seating actions. */
export const SeatsPanel: React.FC<{
  editor: SeatingEditor;
  onOpenRules?: () => void;
}> = ({ editor, onOpenRules }) => {
  const seated = editor.students.filter((s) => editor.seats[s.id]);
  return (
    <>
      <Section title="Seat students">
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<UserPlus className="w-3.5 h-3.5" />}
            onClick={editor.fillEmptySeats}
          >
            Fill seats
          </Button>
          <Button
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<Shuffle className="w-3.5 h-3.5" />}
            onClick={() => void editor.shuffleAll()}
          >
            Shuffle
          </Button>
          {onOpenRules && (
            <Button
              variant="outline"
              size="sm"
              textCase="sentence"
              icon={<ListChecks className="w-3.5 h-3.5" />}
              onClick={onOpenRules}
            >
              Rules
            </Button>
          )}
          <Button
            variant="ghost-danger"
            size="sm"
            textCase="sentence"
            onClick={() => void editor.clearSeats()}
          >
            Clear seats
          </Button>
        </div>
        <ToggleRow
          className="mt-2"
          size="sm"
          label="Photos"
          checked={editor.showPhotos}
          onChange={(v) => editor.patch({ showPhotos: v })}
        />
      </Section>
      <div className="flex-1 overflow-y-auto px-1.5 py-2 pb-4">
        {editor.noClass ? (
          <p className="px-2 py-4 text-sm text-slate-500 text-center">
            Select a class.
          </p>
        ) : (
          <>
            <SectionLabel as="h3" weight="bold" space="xs" className="px-2">
              {`Needs a seat (${editor.unseated.length})`}
            </SectionLabel>
            <ul className="mb-3">
              {editor.unseated.map((s) => (
                <StudentRow
                  key={s.id}
                  editor={editor}
                  student={s}
                  seated={false}
                />
              ))}
            </ul>
            {seated.length > 0 && (
              <>
                <SectionLabel as="h3" weight="bold" space="xs" className="px-2">
                  {`Seated (${seated.length})`}
                </SectionLabel>
                <ul>
                  {seated.map((s) => (
                    <StudentRow key={s.id} editor={editor} student={s} seated />
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
};
