import React, { useRef, useState } from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { useTranslation } from 'react-i18next';
import { ArrowUpDown, ChevronDown, ListFilter, X } from 'lucide-react';
import { useClickOutside } from '@/hooks/useClickOutside';
import type { PlcMember } from '@/types';
import {
  DEFAULT_ACTION_ITEM_VIEW,
  isDefaultActionItemView,
  type ActionItemDueFilter,
  type ActionItemSort,
  type ActionItemStatusFilter,
  type ActionItemView,
} from '@/utils/plcActionItemView';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

interface NoteActionItemsToolbarProps {
  view: ActionItemView;
  onChange: (next: ActionItemView) => void;
  members: PlcMember[];
  trailing?: React.ReactNode;
}

const MENU_BUTTON_CLASS =
  'inline-flex items-center gap-1 px-1.5 py-1 rounded-md whitespace-nowrap text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-800 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40';

interface MenuSection {
  heading?: string;
  options: Array<{ value: string; label: string }>;
  value: string;
  onSelect: (value: string) => void;
}

const ToolbarMenu: React.FC<{
  icon: typeof ArrowUpDown;
  label: string;
  ariaLabel: string;
  sections: MenuSection[];
}> = ({ icon: Icon, label, ariaLabel, sections }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));
  return (
    <div ref={ref}>
      <button
        {...tourFieldAttr('plc-notes.toolbar-menu', 'plc', ariaLabel)}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={MENU_BUTTON_CLASS}
      >
        <Icon className="w-3.5 h-3.5 text-slate-400" aria-hidden />
        {label}
        <ChevronDown className="w-3 h-3 text-slate-400" aria-hidden />
      </button>
      {open && (
        <MenuPanel className="absolute left-0 right-0 top-full z-20 max-h-80 pb-2">
          {sections.map((section, i) => (
            <div
              key={section.heading ?? i}
              className={i > 0 ? 'mt-1 pt-1 border-t border-slate-100' : ''}
            >
              {section.heading && (
                <div className="px-3 pt-1.5 pb-1 text-xxs font-bold uppercase tracking-widest text-slate-500">
                  {section.heading}
                </div>
              )}
              {section.options.map((o) => {
                const checked = o.value === section.value;
                return (
                  <MenuRow
                    {...tourFieldAttr(
                      'plc-notes.toolbar-option',
                      'plc',
                      o.value
                    )}
                    key={o.value}
                    role="menuitemradio"
                    aria-checked={checked}
                    label={o.label}
                    checked={checked}
                    onClick={() => section.onSelect(o.value)}
                  />
                );
              })}
            </div>
          ))}
        </MenuPanel>
      )}
    </div>
  );
};

export const NoteActionItemsToolbar: React.FC<NoteActionItemsToolbarProps> = ({
  view,
  onChange,
  members,
  trailing,
}) => {
  const { t } = useTranslation();

  const sortOptions: Array<{ value: ActionItemSort; label: string }> = [
    {
      value: 'manual',
      label: t('plcDashboard.notes.actionItems.view.sortManual', {
        defaultValue: 'Manual order',
      }),
    },
    {
      value: 'status',
      label: t('plcDashboard.notes.actionItems.view.sortStatus', {
        defaultValue: 'Open first',
      }),
    },
    {
      value: 'due',
      label: t('plcDashboard.notes.actionItems.view.sortDue', {
        defaultValue: 'Due date',
      }),
    },
    {
      value: 'assignee',
      label: t('plcDashboard.notes.actionItems.view.sortAssignee', {
        defaultValue: 'Assignee',
      }),
    },
    {
      value: 'created',
      label: t('plcDashboard.notes.actionItems.view.sortCreated', {
        defaultValue: 'Newest first',
      }),
    },
    {
      value: 'text',
      label: t('plcDashboard.notes.actionItems.view.sortText', {
        defaultValue: 'A–Z',
      }),
    },
  ];

  const statusOptions: Array<{ value: ActionItemStatusFilter; label: string }> =
    [
      {
        value: 'all',
        label: t('plcDashboard.notes.actionItems.view.statusAll', {
          defaultValue: 'Any status',
        }),
      },
      {
        value: 'open',
        label: t('plcDashboard.notes.actionItems.view.statusOpen', {
          defaultValue: 'Open',
        }),
      },
      {
        value: 'done',
        label: t('plcDashboard.notes.actionItems.view.statusDone', {
          defaultValue: 'Done',
        }),
      },
    ];

  const dueOptions: Array<{ value: ActionItemDueFilter; label: string }> = [
    {
      value: 'all',
      label: t('plcDashboard.notes.actionItems.view.dueAll', {
        defaultValue: 'Any due date',
      }),
    },
    {
      value: 'overdue',
      label: t('plcDashboard.notes.actionItems.view.dueOverdue', {
        defaultValue: 'Overdue',
      }),
    },
    {
      value: 'today',
      label: t('plcDashboard.notes.actionItems.view.dueToday', {
        defaultValue: 'Due today',
      }),
    },
    {
      value: 'week',
      label: t('plcDashboard.notes.actionItems.view.dueWeek', {
        defaultValue: 'Next 7 days',
      }),
    },
    {
      value: 'none',
      label: t('plcDashboard.notes.actionItems.view.dueNone', {
        defaultValue: 'No due date',
      }),
    },
  ];

  const resetButton = !isDefaultActionItemView(view) && (
    <button
      {...tourAttr('plc-notes.toolbar-reset')}
      type="button"
      onClick={() => onChange(DEFAULT_ACTION_ITEM_VIEW)}
      className="inline-flex items-center gap-0.5 px-1.5 py-1 text-xxs font-semibold text-slate-500 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
    >
      <X className="w-3 h-3" />
      {t('plcDashboard.notes.actionItems.view.clear', {
        defaultValue: 'Reset',
      })}
    </button>
  );

  const assigneeOptions = [
    {
      value: 'all',
      label: t('plcDashboard.notes.actionItems.view.assigneeAll', {
        defaultValue: 'Anyone',
      }),
    },
    {
      value: 'unassigned',
      label: t('plcDashboard.notes.actionItems.unassigned', {
        defaultValue: 'Unassigned',
      }),
    },
    ...members.map((m) => ({ value: m.uid, label: m.displayName })),
  ];
  const activeFilters =
    (view.status !== 'all' ? 1 : 0) +
    (view.due !== 'all' ? 1 : 0) +
    (view.assignee !== 'all' ? 1 : 0);
  const filterWord = t('plcDashboard.notes.actionItems.view.filter', {
    defaultValue: 'Filter',
  });
  return (
    <div className="relative shrink-0 flex items-center gap-1 -mx-1.5 mb-1 pb-2 border-b border-slate-100">
      <ToolbarMenu
        icon={ArrowUpDown}
        label={sortOptions.find((o) => o.value === view.sort)?.label ?? ''}
        ariaLabel={t('plcDashboard.notes.actionItems.view.sortLabel', {
          defaultValue: 'Sort action items',
        })}
        sections={[
          {
            options: sortOptions,
            value: view.sort,
            onSelect: (v) => onChange({ ...view, sort: v as ActionItemSort }),
          },
        ]}
      />
      <ToolbarMenu
        icon={ListFilter}
        label={activeFilters ? `${filterWord} ${activeFilters}` : filterWord}
        ariaLabel={filterWord}
        sections={[
          {
            heading: t('plcDashboard.notes.actionItems.view.statusHeading', {
              defaultValue: 'Status',
            }),
            options: statusOptions,
            value: view.status,
            onSelect: (v) =>
              onChange({ ...view, status: v as ActionItemStatusFilter }),
          },
          {
            heading: t('plcDashboard.notes.actionItems.dueDate', {
              defaultValue: 'Due date',
            }),
            options: dueOptions,
            value: view.due,
            onSelect: (v) =>
              onChange({ ...view, due: v as ActionItemDueFilter }),
          },
          {
            heading: t('plcDashboard.notes.actionItems.assignee', {
              defaultValue: 'Assignee',
            }),
            options: assigneeOptions,
            value: view.assignee,
            onSelect: (v) => onChange({ ...view, assignee: v }),
          },
        ]}
      />
      <div className="ml-auto flex items-center gap-1">
        {resetButton}
        {trailing}
      </div>
    </div>
  );
};
