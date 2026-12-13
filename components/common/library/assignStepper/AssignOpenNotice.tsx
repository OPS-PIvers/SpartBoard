// Under the Assign dialog's class list: this item is already open for some of the teacher's classes.
import React, { useId } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { listNames, type AssignOpenElsewhere } from './assignOpenCheck';

/** The add-to label names the open assignment's classes when there are one or two. */
const joinLabel = (names: readonly string[]): string =>
  names.length >= 1 && names.length <= 2
    ? `Add to the ${listNames(names)} assignment`
    : 'Add to the open assignment';

/** One row per live class: Edit opens that assignment, New copy picks the class for a new one. */
const LiveClassRows: React.FC<{
  live: NonNullable<AssignOpenElsewhere['live']>;
  classes: readonly { id: string; name: string }[];
  pickedIds: readonly string[];
  onPick: (classId: string, on: boolean) => void;
  disabled: boolean;
}> = ({ live, classes, pickedIds, onPick, disabled }) => (
  <div className="space-y-2">
    <p className="text-sm text-slate-700">
      This {live.noun} is already live for{' '}
      {classes.length === 1 ? 'this class' : 'these classes'}.{' '}
      {live.editLabel ?? 'Edit'} the existing assignment or assign a new copy.
    </p>
    <ul
      aria-label="Live classes"
      className="divide-y divide-slate-100 rounded-lg border border-slate-300 bg-white"
    >
      {classes.map((c, i) => {
        const copying = pickedIds.includes(c.id) && live.copyIds.has(c.id);
        const assignmentId = live.assignmentByClass.get(c.id);
        const rowKey = `row-${i + 1}`;
        return (
          <li
            key={c.id}
            className="flex flex-wrap items-center gap-x-2 gap-y-1.5 py-2 pl-3 pr-2"
          >
            <span className="min-w-40 flex-1 text-sm">
              <span className="block font-semibold text-slate-800 wrap-anywhere">
                {c.name}
              </span>
              {copying && (
                <span className="block text-xs text-slate-500">
                  A new copy will be assigned.
                </span>
              )}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <Button
                variant={copying ? 'dark' : 'outline'}
                size="sm"
                textCase="sentence"
                aria-pressed={copying}
                disabled={disabled}
                onClick={() => {
                  live.setCopy(c.id, !copying);
                  onPick(c.id, !copying);
                }}
                icon={
                  copying ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : undefined
                }
                {...tourFieldAttr('assign-classes.live-copy', 'assign', rowKey)}
                className="shrink-0"
              >
                New copy
              </Button>
              {assignmentId && (
                <Button
                  variant="primary"
                  size="sm"
                  textCase="sentence"
                  disabled={disabled}
                  onClick={() => live.onEdit(assignmentId)}
                  aria-label={`${live.editLabel ?? 'Edit'} ${c.name}`}
                  {...tourFieldAttr(
                    'assign-classes.live-edit',
                    'assign',
                    rowKey
                  )}
                  className="shrink-0"
                >
                  {live.editLabel ?? 'Edit'}
                </Button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  </div>
);

export const AssignOpenNotice: React.FC<{
  open: AssignOpenElsewhere;
  /** Any class picked that isn't open yet. */
  pickedNew: boolean;
  /** The live classes, in list order, for the live-class choice. */
  liveClasses?: readonly { id: string; name: string }[];
  pickedIds?: readonly string[];
  onPick?: (classId: string, on: boolean) => void;
  disabled?: boolean;
}> = ({
  open,
  pickedNew,
  liveClasses,
  pickedIds,
  onPick,
  disabled = false,
}) => {
  const group = useId();
  if (open.ids.size === 0) return null;
  const join = open.join;
  return (
    <div className="space-y-2">
      {open.live && liveClasses && onPick ? (
        <LiveClassRows
          live={open.live}
          classes={liveClasses}
          pickedIds={pickedIds ?? []}
          onPick={onPick}
          disabled={disabled}
        />
      ) : (
        <p className="text-sm text-slate-600">
          Already assigned to {listNames(open.names)}. Edit or close it in
          Assigned.
        </p>
      )}
      {join && pickedNew && (
        <div
          role="radiogroup"
          aria-label="Where these classes go"
          className="divide-y divide-slate-100 rounded-lg border border-slate-300 bg-white"
        >
          {(
            [
              [
                'join',
                joinLabel(join.targetNames),
                'The settings for the existing assignment will be applied.',
                tourAttr('assign-classes.add-to-open'),
              ],
              [
                'new',
                'Make a separate assignment',
                null,
                tourAttr('assign-classes.assign-separately'),
              ],
            ] as const
          ).map(([value, label, hint, anchor]) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm text-slate-800 hover:bg-slate-50"
            >
              <input
                type="radio"
                name={group}
                checked={join.value === value}
                onChange={() => join.onChange(value)}
                {...anchor}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand-blue-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{label}</span>
                {hint && (
                  <span className="block text-xs text-slate-500">{hint}</span>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};
