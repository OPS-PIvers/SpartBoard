import React, { useState } from 'react';
import type { ProficiencyScale } from '@/utils/gradebook/gradebookCore';
import { tourFieldAttr } from '@/config/tourAnchors';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { Button } from '@/components/common/Button';
import { Private } from '@/components/gradebook/Private';
import { LevelGlyph, LevelLegend } from './LevelLegend';
import {
  levelColors,
  shownScore,
  reteachGroups,
  type ReteachGroup,
  type StandardsStudent,
  type StandardsTarget,
} from './levels';

interface ReteachListProps {
  scale: ProficiencyScale;
  targets: StandardsTarget[];
  students: StandardsStudent[];
  value: (uid: string, targetId: string) => number | null;
  onSelectTarget?: (id: string) => void;
  onSelectStudent?: (uid: string) => void;
  /** Saves the group as a Student team on the Class roster; absent across several Classes. */
  onSaveTeam?: (name: string, uids: string[]) => Promise<void>;
}

/** The Reteach card: each standard with its Reteach group. */
export const ReteachList: React.FC<ReteachListProps> = ({
  scale,
  targets,
  students,
  value,
  onSelectTarget,
  onSelectStudent,
  onSaveTeam,
}) => {
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const groups = reteachGroups(scale, targets, students, value);
  const scored = targets.some((t) =>
    students.some((s) => value(s.uid, t.id) !== null)
  );
  if (!scored) {
    return (
      <div className="text-xs text-slate-500">No tagged evidence yet.</div>
    );
  }
  if (groups.length === 0) {
    return (
      <div className="text-xs text-slate-500">
        Every student is {scale.levels[0].name} on{' '}
        {targets.length === 1 ? 'this target' : 'every target'}.
      </div>
    );
  }
  const n = scale.levels.length;
  const colors = levelColors(scale);
  const top = scale.levels[0].name;
  // "Saved" holds only while the group on screen has the members that were saved.
  const keyOf = (g: ReteachGroup) =>
    `${g.target.id}|${g.below
      .map((x) => x.uid)
      .sort()
      .join(',')}`;
  const save = (g: ReteachGroup) => {
    if (!onSaveTeam || saving) return;
    const key = keyOf(g);
    setSaving(true);
    onSaveTeam(
      `Reteach ${g.target.code}`,
      g.below.map((x) => x.uid)
    )
      .then(() => setSaved((s) => new Set(s).add(key)))
      .catch(() => undefined)
      .finally(() => setSaving(false));
  };
  return (
    <div className="flex flex-col gap-4">
      <LevelLegend scale={scale} glyph />
      <ul className="m-0 flex list-none flex-col p-0">
        {groups.map((g) => {
          const isSaved = saved.has(keyOf(g));
          return (
            <li
              key={g.target.id}
              className="flex flex-col gap-2 border-t border-slate-100 py-3 first:border-t-0 first:pt-0"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1" title={g.target.label}>
                  {onSelectTarget ? (
                    <TextLinkButton
                      anchor={tourFieldAttr(
                        'analysis.reteach-standard',
                        'analysis',
                        g.target.id
                      )}
                      onClick={() => onSelectTarget(g.target.id)}
                      size="sm"
                      underline
                      className="text-slate-900!"
                    >
                      {g.target.code}
                    </TextLinkButton>
                  ) : (
                    <b className="text-sm text-slate-900">{g.target.code}</b>
                  )}
                  <span className="block text-xs tabular-nums text-slate-600 sm:ml-2 sm:inline">
                    <Private>
                      {g.below.length} of {g.total}
                    </Private>{' '}
                    below {top}
                  </span>
                </span>
                {onSaveTeam && (
                  <Button
                    variant="outline"
                    size="xs"
                    textCase="sentence"
                    aria-label={
                      isSaved
                        ? `${g.target.code} Reteach group saved`
                        : `Save ${g.target.code} Reteach group as Student team`
                    }
                    aria-disabled={saving || isSaved}
                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                    {...tourFieldAttr(
                      'analysis.reteach-save',
                      'analysis',
                      g.target.id
                    )}
                    onClick={() => {
                      if (!isSaved) save(g);
                    }}
                  >
                    {isSaved ? 'Saved' : 'Save as Student team'}
                  </Button>
                )}
              </div>
              <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-x-6 p-0">
                {g.below.map((x) => (
                  <li
                    key={x.uid}
                    className="flex min-w-0 items-center justify-between gap-3 border-b border-slate-100 py-1 text-sm"
                  >
                    <button
                      type="button"
                      {...tourFieldAttr(
                        'analysis.reteach-student',
                        'analysis',
                        `${g.target.id}:${x.uid}`
                      )}
                      onClick={() => onSelectStudent?.(x.uid)}
                      className="min-w-0 truncate text-left text-slate-800 hover:text-brand-blue-primary hover:underline"
                    >
                      <Private>{x.name}</Private>
                    </button>
                    <span className="inline-flex items-center gap-1.5 tabular-nums text-slate-600">
                      <Private>{shownScore(x.value, scale)}</Private>
                      <LevelGlyph
                        level={x.level}
                        count={n}
                        color={colors[x.level]}
                      />
                      <span className="sr-only">
                        {scale.levels[x.level].name}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
