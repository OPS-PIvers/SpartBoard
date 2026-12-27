import React from 'react';
import { Target, ChevronDown, Filter } from 'lucide-react';
import { ChipSelect } from '@/components/common/ChipSelect';
import {
  anyRosterHasGroups,
  groupMakerGroups,
  countRosterGroupMembers,
} from '@/utils/rosterGroups';
import { useDashboard } from '@/context/useDashboard';
import { SelectClassButton } from '@/components/common/SelectClassButton';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface ActiveClassChipGroupSelection {
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string | null) => void;
}

interface ActiveClassChipProps {
  className?: string;
  groupSelection?: ActiveClassChipGroupSelection;
  anchor?: TourAnchorAttrs;
  rosterId: string | null;
  onSelectRoster: (rosterId: string) => void;
  selectAnchor?: TourAnchorAttrs;
}

const GROUP_SEP = '|';

export const ActiveClassChip: React.FC<ActiveClassChipProps> = ({
  className,
  groupSelection,
  anchor,
  rosterId,
  onSelectRoster,
  selectAnchor,
}) => {
  const { rosters } = useDashboard();
  const selectRoster = onSelectRoster;
  const activeRoster = rosters.find((r) => r.id === rosterId);

  const selectedGroupId = groupSelection?.selectedGroupId ?? null;
  const selectedGroupSize =
    selectedGroupId && activeRoster
      ? countRosterGroupMembers(activeRoster, selectedGroupId)
      : null;
  const groupSelectable =
    groupSelection !== undefined && anyRosterHasGroups(rosters);

  const interactive = rosters.length > 1 || groupSelectable;

  if (!activeRoster) {
    return (
      <SelectClassButton
        compact
        className={className}
        anchor={selectAnchor}
        onSelect={(id) => {
          selectRoster(id);
          groupSelection?.onSelectGroup(null);
        }}
      />
    );
  }

  const iconSizeStyle = {
    width: 'clamp(14px, 4cqmin, 22px)',
    height: 'clamp(14px, 4cqmin, 22px)',
  };
  const labelFontStyle = {
    fontSize: 'calc(clamp(13px, 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
  };
  const chevronSizeStyle = {
    width: 'clamp(12px, 3.5cqmin, 18px)',
    height: 'clamp(12px, 3.5cqmin, 18px)',
  };

  const faceLabel =
    selectedGroupSize === null
      ? activeRoster.name
      : `${activeRoster.name} · ${selectedGroupSize} ${
          selectedGroupSize === 1 ? 'student' : 'students'
        }`;

  const chipContent = (
    <>
      {selectedGroupSize === null ? (
        <Target
          className="text-brand-blue-primary shrink-0"
          style={iconSizeStyle}
        />
      ) : (
        <Filter
          className="text-brand-blue-primary shrink-0"
          style={iconSizeStyle}
        />
      )}
      <SectionLabel
        as="span"
        size="inherit"
        weight="black"
        tone="brand"
        tracking="widest"
        block={false}
        className="truncate min-w-0"
        style={labelFontStyle}
      >
        {faceLabel}
      </SectionLabel>
      {interactive && (
        <ChevronDown
          className="text-brand-blue-primary shrink-0 opacity-70"
          style={{
            ...chevronSizeStyle,
          }}
          aria-hidden
        />
      )}
    </>
  );

  const chipStyle: React.CSSProperties = {
    gap: 'clamp(6px, 1.5cqmin, 10px)',
    padding: 'clamp(6px, 1.5cqmin, 10px) clamp(10px, 2.5cqmin, 18px)',
    minHeight: 'clamp(32px, 8cqmin, 48px)',
  };

  if (!interactive) {
    return (
      <div
        className={`flex items-center rounded-xl bg-white border border-slate-200 ${className ?? ''}`.trim()}
        style={chipStyle}
        aria-label={`Active class: ${faceLabel}`}
      >
        {chipContent}
      </div>
    );
  }

  const listedGroup =
    groupSelectable &&
    groupMakerGroups(activeRoster).some((g) => g.id === selectedGroupId);
  const value = listedGroup
    ? `${activeRoster.id}${GROUP_SEP}${selectedGroupId}`
    : activeRoster.id;
  const classOption = (r: (typeof rosters)[number]) => (
    <option key={r.id} value={r.id}>
      {`${r.name} (${r.studentCount})`}
    </option>
  );

  return (
    <ChipSelect
      face={chipContent}
      value={value}
      anchor={anchor}
      ariaLabel={`Active class: ${faceLabel}`}
      onChange={(next) => {
        const [nextId, groupId = null] = next.split(GROUP_SEP);
        if (nextId !== rosterId) selectRoster(nextId);
        groupSelection?.onSelectGroup(groupId);
      }}
      className={`flex items-center rounded-xl bg-white border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer ${className ?? ''}`.trim()}
      style={chipStyle}
    >
      {rosters.map((r) => {
        const groups = groupSelectable ? groupMakerGroups(r) : [];
        if (groups.length === 0) return classOption(r);
        return (
          <optgroup key={r.id} label={r.name}>
            {classOption(r)}
            {groups.map((g) => (
              <option key={g.id} value={`${r.id}${GROUP_SEP}${g.id}`}>
                {`${g.name} (${countRosterGroupMembers(r, g.id) ?? 0})`}
              </option>
            ))}
          </optgroup>
        );
      })}
    </ChipSelect>
  );
};
