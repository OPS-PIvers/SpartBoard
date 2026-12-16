import React, { useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  AppWindow,
  Archive,
  Bean,
  Circle,
  CircleDot,
  Copy,
  DoorOpen,
  Droplet,
  Grid3x3,
  LibraryBig,
  Monitor,
  PanelTop,
  Presentation,
  Sofa,
  SquareDashed,
  Save,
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
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SectionLabel } from '@/components/common/SectionLabel';
import { NumberField, TextField } from '@/components/common/TextField';
import { ToggleRow } from '@/components/common/ToggleRow';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  ImagePicker,
  type ImagePickerHandle,
} from '@/components/common/imagePicker/ImagePicker';
import { Avatar } from './SeatPiece';

const SC = 'seating-chart';
import { useSavedRooms } from './useSavedRooms';
import type { SeatingEditor } from './useSeatingEditor';
import type { RoomFrontSide } from '@/types';
import { seatCapacity, type FurnitureType, type RoomShape } from './roomModel';
import { FURNITURE, ROOM_LAYOUT_IDS, type RoomLayoutId } from './roomLayouts';

const TrapezoidIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinejoin="round"
    {...props}
  >
    <path d="M2 18h20L17 6H7z" />
  </svg>
);

interface FurnitureButton {
  type: FurnitureType;
  label: string;
  icon: React.ElementType;
}

const SEAT_BUTTONS: FurnitureButton[] = [
  { type: 'desk', label: 'Desk', icon: Square },
  { type: 'table-rect', label: 'Table', icon: RectangleHorizontal },
  { type: 'table-round', label: 'Round table', icon: Circle },
  { type: 'table-kidney', label: 'Kidney table', icon: Bean },
  { type: 'table-trapezoid', label: 'Trapezoid table', icon: TrapezoidIcon },
  { type: 'couch', label: 'Couch', icon: Sofa },
  { type: 'beanbag', label: 'Beanbag', icon: CircleDot },
  { type: 'computer', label: 'Computer', icon: Monitor },
];

const ROOM_BUTTONS: FurnitureButton[] = [
  { type: 'teacher-desk', label: 'Teacher desk', icon: User },
  { type: 'rug', label: 'Rug', icon: SquareDashed },
  { type: 'bookshelf', label: 'Bookshelf', icon: LibraryBig },
  { type: 'cubbies', label: 'Cubbies', icon: Grid3x3 },
  { type: 'cabinet', label: 'Cabinet', icon: Archive },
  { type: 'counter', label: 'Counter', icon: PanelTop },
  { type: 'sink', label: 'Sink', icon: Droplet },
  { type: 'board', label: 'Board', icon: Presentation },
  { type: 'door', label: 'Door', icon: DoorOpen },
  { type: 'window', label: 'Window', icon: AppWindow },
];

const SHAPE_OPTIONS: { value: RoomShape; label: string }[] = [
  { value: 'landscape', label: 'Landscape' },
  { value: 'square', label: 'Square' },
  { value: 'portrait', label: 'Portrait' },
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
  <section
    className={`px-3 py-3 border-b border-brand-blue-primary/15 ${className}`}
  >
    <div className="text-brand-blue-primary">
      <SectionLabel as="h3" weight="bold" space="sm" tone="inherit">
        {title}
      </SectionLabel>
    </div>
    {children}
  </section>
);

/** Room mode: layouts, furniture to add, and the room itself. */
const SavedRoomsSection: React.FC<{ editor: SeatingEditor }> = ({ editor }) => {
  const saved = useSavedRooms(editor);
  return (
    <Section title="Saved rooms">
      {saved.rooms.length === 0 ? (
        <p className="text-xs text-slate-500 mb-2">No saved rooms yet.</p>
      ) : (
        <ul className="-mx-1 mb-2 divide-y divide-slate-100">
          {saved.rooms.map((r) => (
            <li key={r.id} className="flex items-center gap-1">
              <Button
                variant="quiet"
                size="sm"
                textCase="sentence"
                className="flex-1 min-w-0 justify-start"
                title={`Use ${r.name}`}
                onClick={() => void saved.use(r)}
                {...tourAttr('seating.use-saved-room', editor.widget.id, SC)}
              >
                <span className="truncate">{r.name}</span>
              </Button>
              <IconButton
                icon={<Trash2 className="w-3.5 h-3.5" />}
                label={`Delete ${r.name}`}
                variant="muted"
                size="sm"
                shape="rounded"
                onClick={() => void saved.remove(r)}
                {...tourAttr('seating.delete-saved-room', editor.widget.id, SC)}
              />
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="outline"
        size="sm"
        textCase="sentence"
        fullWidth
        icon={<Save className="w-4 h-4" />}
        onClick={() => void saved.save()}
        {...tourAttr('seating.save-room', editor.widget.id, SC)}
      >
        Save room
      </Button>
    </Section>
  );
};

const FRONT_OPTIONS: { value: RoomFrontSide; label: string }[] = [
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];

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
            anchor={tourAttr('seating.layout', editor.widget.id, SC)}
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
            anchor={tourAttr('seating.layout-seats', editor.widget.id, SC)}
            min={1}
            max={60}
            value={seatCount}
            onChange={(n) => setSeats(Math.max(1, Math.min(60, n)))}
          />
          {(layout === 'rows' || layout === 'pairs') && (
            <NumberField
              size="sm"
              label="Columns"
              anchor={tourAttr(
                'seating.template-columns',
                editor.widget.id,
                SC
              )}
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
          {...tourAttr('seating.apply-layout', editor.widget.id, SC)}
        >
          Use layout
        </Button>
        {editor.furniture.length > 0 && (
          <Button
            className="mt-1"
            variant="ghost-danger"
            size="sm"
            textCase="sentence"
            fullWidth
            onClick={() => void editor.clearRoom()}
            {...tourAttr('seating.reset-canvas', editor.widget.id, SC)}
          >
            Clear room
          </Button>
        )}
      </Section>
      <Section title="Room shape">
        <SegmentedControl
          size="sm"
          ariaLabel="Room shape"
          fullWidth
          value={editor.roomShape}
          onChange={editor.setRoomShape}
          options={SHAPE_OPTIONS.map((o) => ({
            ...o,
            anchor: tourFieldAttr('seating.room-shape', SC, o.value),
          }))}
        />
        <p className="mt-1.5 text-xs text-slate-500">
          Drag the edges to adjust the classroom size.
        </p>
      </Section>
      <Section title="Front of room">
        <SegmentedControl
          size="sm"
          ariaLabel="Front of room"
          fullWidth
          value={editor.frontSide}
          onChange={editor.setFrontSide}
          options={FRONT_OPTIONS.map((o) => ({
            ...o,
            anchor: tourFieldAttr('seating.front-side', SC, o.value),
          }))}
        />
      </Section>
      <SavedRoomsSection editor={editor} />
      <Section title="Add">
        <FurnitureButtons editor={editor} title="Seats" items={SEAT_BUTTONS} />
        <FurnitureButtons
          editor={editor}
          title="Room"
          items={ROOM_BUTTONS}
          className="mt-2"
        />
      </Section>
    </>
  );
};

const FurnitureButtons: React.FC<{
  editor: SeatingEditor;
  title: string;
  items: FurnitureButton[];
  className?: string;
}> = ({ editor, title, items, className = '' }) => (
  <div className={className}>
    <p className="text-xs font-semibold text-slate-500 mb-1">{title}</p>
    <div className="grid grid-cols-1 gap-0.5">
      {items.map((b) => (
        <Button
          key={b.type}
          variant="quiet"
          size="sm"
          textCase="sentence"
          className="justify-start"
          icon={<b.icon className="w-4 h-4 text-slate-500 shrink-0" />}
          onClick={() => editor.addPiece(b.type)}
          {...tourFieldAttr('seating.add-furniture', SC, b.type)}
        >
          {b.label}
        </Button>
      ))}
    </div>
  </div>
);

/** Rotate, duplicate and delete, floating beside the selected piece or pieces. */
export const PieceActions: React.FC<{ editor: SeatingEditor }> = ({
  editor,
}) => (
  <div className="flex items-center gap-0.5 rounded-lg bg-white border border-slate-200 shadow-md p-0.5">
    <IconButton
      icon={<RotateCcw className="w-4 h-4" />}
      label="Rotate left"
      variant="muted"
      size="sm"
      shape="rounded"
      onClick={() => editor.rotateSelected(-90)}
      {...tourAttr('seating.rotate-selected-left', editor.widget.id, SC)}
    />
    <IconButton
      icon={<RotateCw className="w-4 h-4" />}
      label="Rotate right"
      variant="muted"
      size="sm"
      shape="rounded"
      onClick={() => editor.rotateSelected(90)}
      {...tourAttr('seating.rotate-selected-right', editor.widget.id, SC)}
    />
    <IconButton
      icon={<Copy className="w-4 h-4" />}
      label="Duplicate"
      variant="muted"
      size="sm"
      shape="rounded"
      onClick={editor.duplicateSelected}
      {...tourAttr('seating.duplicate-item', editor.widget.id, SC)}
    />
    <IconButton
      icon={<Trash2 className="w-4 h-4" />}
      label="Delete"
      variant="danger-hover"
      size="sm"
      shape="rounded"
      onClick={editor.deleteSelected}
      {...tourAttr('seating.remove-selected', editor.widget.id, SC)}
    />
  </div>
);

/** Room mode: what you can do to the selected pieces. */
export const SelectionPanel: React.FC<{ editor: SeatingEditor }> = ({
  editor,
}) => {
  const ids = editor.selectedIds;
  const one =
    ids.size === 1 ? editor.furniture.find((f) => ids.has(f.id)) : undefined;
  if (ids.size === 0) return null;
  return (
    <Section title={one ? 'Selected' : `${ids.size} selected`}>
      {one && (
        <div className="grid grid-cols-2 gap-2">
          <TextField
            className="col-span-2"
            size="sm"
            label="Label"
            anchor={tourAttr('seating.piece-label', editor.widget.id, SC)}
            value={one.label ?? ''}
            maxLength={40}
            onChange={(v) =>
              editor.updatePiece(one.id, { label: v || undefined })
            }
          />
          <NumberField
            size="sm"
            label="Width"
            anchor={tourFieldAttr('seating.piece-size', SC, 'width')}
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
            anchor={tourFieldAttr('seating.piece-size', SC, 'height')}
            min={30}
            max={600}
            value={Math.round(one.height)}
            onChange={(n) =>
              editor.updatePiece(one.id, {
                height: Math.max(30, Math.min(600, n)),
              })
            }
          />
          {FURNITURE[one.type].seats > 1 && (
            <NumberField
              size="sm"
              label="Seats"
              anchor={tourAttr('seating.piece-seats', editor.widget.id, SC)}
              min={1}
              max={12}
              value={seatCapacity(one)}
              onChange={(n) =>
                editor.updatePiece(one.id, {
                  seats: Math.max(1, Math.min(12, Math.round(n))),
                })
              }
            />
          )}
        </div>
      )}
      {ids.size > 1 && (
        <div className="flex items-center gap-0.5 flex-wrap">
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
              {...tourFieldAttr('seating.align', SC, m)}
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
  onAddPhoto: (studentId: string, at: HTMLElement) => void;
}> = ({ editor, student, seated, onAddPhoto }) => {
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
      {...tourAttr('seating.unseated-student', editor.widget.id, SC)}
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
        <IconButton
          icon={<ImagePlus className="w-4 h-4" />}
          label={url ? 'Replace photo' : 'Add photo'}
          variant="muted"
          size="xs"
          shape="rounded"
          className="opacity-0 group-hover:opacity-100 touch:opacity-100 focus-visible:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onAddPhoto(student.id, e.currentTarget);
          }}
          {...tourAttr('seating.add-photo', editor.widget.id, SC)}
        />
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
  const pickerRef = useRef<ImagePickerHandle>(null);
  const photoFor = useRef<string | null>(null);
  const addPhoto = (studentId: string, at: HTMLElement) => {
    photoFor.current = studentId;
    pickerRef.current?.openAt(at);
  };
  const takePhoto = async (files: File[]) => {
    const id = photoFor.current;
    if (!id || !files[0]) return false;
    await editor.savePhoto(id, files[0]);
    return true;
  };
  return (
    <>
      <ImagePicker
        layout="detached"
        handleRef={pickerRef}
        label="Student photo"
        takeFiles={takePhoto}
        tourScope={{ type: 'seating-chart', field: 'student-photo' }}
      />
      <Section title="Seat students">
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<UserPlus className="w-3.5 h-3.5" />}
            onClick={editor.fillEmptySeats}
            {...tourAttr('seating.add-all-random', editor.widget.id, SC)}
          >
            Fill seats
          </Button>
          <Button
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<Shuffle className="w-3.5 h-3.5" />}
            onClick={() => void editor.shuffleAll()}
            {...tourAttr('seating.reshuffle', editor.widget.id, SC)}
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
              {...tourAttr('seating.rules', editor.widget.id, SC)}
            >
              Rules
            </Button>
          )}
          <Button
            variant="ghost-danger"
            size="sm"
            textCase="sentence"
            onClick={() => void editor.clearSeats()}
            {...tourAttr('seating.clear-seats', editor.widget.id, SC)}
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
          anchor={tourAttr('seating.show-photos', editor.widget.id, SC)}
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
                  onAddPhoto={addPhoto}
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
                    <StudentRow
                      key={s.id}
                      editor={editor}
                      student={s}
                      seated
                      onAddPhoto={addPhoto}
                    />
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
