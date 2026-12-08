import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Printer, Shuffle } from 'lucide-react';
import type { RosterGroup, Student } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { makeRestrictedGroupsByCount } from '@/components/widgets/random/groupMaker';

interface SplitClassFooterProps {
  students: Student[];
  onAddGroups: (groups: RosterGroup[]) => void;
  /** Omitted while the empty state already carries the New group button. */
  onNewGroup?: () => void;
  /** Shown once a group has a reminder schedule to print. */
  onPrint?: () => void;
}

/** Sticky footer of the Groups tab: New group, and Split class into N groups. */
export const SplitClassFooter: React.FC<SplitClassFooterProps> = ({
  students,
  onAddGroups,
  onNewGroup,
  onPrint,
}) => {
  const { t } = useTranslation();
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitCount, setSplitCount] = useState(4);
  const [splitName, setSplitName] = useState('');

  // Dated so six rounds of "Team 1" stay tellable apart in the picker.
  const defaultSplitName = () =>
    `${t('sidebar.classes.splitNamePrefix', { defaultValue: 'Teams' })} – ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

  const openSplit = () => {
    setSplitName(defaultSplitName());
    setSplitCount(Math.min(4, Math.max(2, students.length)));
    setSplitOpen(true);
  };

  const runSplit = () => {
    const base = splitName.trim() || defaultSplitName();
    const count = Math.max(2, Math.min(students.length, splitCount));
    // Restriction-aware rather than a plain shuffle, so a split honors the
    // keep-apart pairs the Students tab already records.
    const made = makeRestrictedGroupsByCount(students, count);
    onAddGroups(
      made.groups.map((g, i) => ({
        id: g.id ?? crypto.randomUUID(),
        name: `${base} (${i + 1})`,
        studentIds: g.studentIds ?? [],
      }))
    );
    setSplitOpen(false);
  };

  return (
    <div className="p-3 sticky bottom-0 bg-slate-50/80 backdrop-blur-xs border-t border-slate-200">
      {splitOpen ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <label
              className="text-xs font-bold text-slate-600 shrink-0"
              htmlFor="roster-split-count"
            >
              {t('sidebar.classes.splitCountLabel', {
                defaultValue: 'Groups',
              })}
            </label>
            <input
              id="roster-split-count"
              type="number"
              min={2}
              max={Math.max(2, students.length)}
              value={splitCount}
              onChange={(e) => setSplitCount(Number(e.target.value))}
              onKeyDown={(e) => e.key === 'Enter' && runSplit()}
              {...tourAttr('roster-groups.split-count')}
              className="w-16 px-2 py-1 text-sm rounded-md border border-slate-300 focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/20 outline-hidden"
            />
            <input
              aria-label={t('sidebar.classes.splitNameLabel', {
                defaultValue: 'Group name',
              })}
              value={splitName}
              onChange={(e) => setSplitName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSplit()}
              {...tourAttr('roster-groups.split-name')}
              className="flex-1 min-w-0 px-2 py-1 text-sm rounded-md border border-slate-300 focus:border-brand-blue-primary focus:ring-2 focus:ring-brand-blue-primary/20 outline-hidden"
            />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() => setSplitOpen(false)}
              {...tourAttr('roster-groups.split-cancel')}
              type="button"
              variant="outline"
              textCase="sentence"
              className="flex-1"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              onClick={runSplit}
              {...tourAttr('roster-groups.split-create')}
              type="button"
              textCase="sentence"
              className="flex-1"
            >
              {t('sidebar.classes.splitConfirm', {
                defaultValue: 'Create groups',
              })}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          {onNewGroup && (
            <Button
              onClick={onNewGroup}
              {...tourAttr('roster-groups.new')}
              type="button"
              variant="outline"
              textCase="sentence"
              className="flex-1"
            >
              <Plus size={16} />
              {t('sidebar.classes.addGroup', { defaultValue: 'New Group' })}
            </Button>
          )}
          <Button
            onClick={openSplit}
            disabled={students.length < 2}
            {...tourAttr('roster-groups.split')}
            type="button"
            variant="outline"
            textCase="sentence"
            className="flex-1"
          >
            <Shuffle size={16} />
            {t('sidebar.classes.splitClass', {
              defaultValue: 'Split class',
            })}
          </Button>
          {onPrint && (
            <Button
              onClick={onPrint}
              {...tourAttr('roster-groups.print')}
              type="button"
              variant="outline"
              textCase="sentence"
              className="flex-1"
            >
              <Printer size={16} />
              {t('groupReminders.printSchedule', {
                defaultValue: 'Print schedule',
              })}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
