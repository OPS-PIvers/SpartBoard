import React from 'react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import type { LibraryMenuAction } from '../types';

export type AssignmentPageView = 'students' | 'results';

const VIEWS: readonly [AssignmentPageView, string][] = [
  ['students', 'Students'],
  ['results', 'Results'],
];

/** P1, P3: the assignment page's Students / Results switch and its ⋯ menu, under the page header. */
export const AssignmentPageViews: React.FC<{
  view: AssignmentPageView;
  onView: (view: AssignmentPageView) => void;
  /** False hides Results, for kinds with no scores or answers (K1). */
  hasResults?: boolean;
  /** The same whole-assignment menu as the row's ⋯ (W3). */
  menuActions?: LibraryMenuAction[];
  tourWidgetType: string;
}> = ({ view, onView, hasResults = true, menuActions, tourWidgetType }) => (
  <div
    className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white"
    style={{
      gap: 'min(8px, 2cqmin)',
      padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
    }}
  >
    {hasResults ? (
      <div
        role="group"
        aria-label="View"
        className="inline-flex rounded-lg bg-slate-100"
        style={{ gap: 2, padding: 3 }}
      >
        {VIEWS.map(([v, text]) => {
          const on = v === view;
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              onClick={() => onView(v)}
              {...tourFieldAttr('assignment-page.view', tourWidgetType, v)}
              className={`rounded-md font-sans font-semibold transition-colors ${
                on
                  ? 'bg-white text-brand-blue-dark shadow-sm'
                  : 'text-slate-600 hover:text-brand-blue-dark'
              }`}
              style={{
                fontSize:
                  'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
                padding: 'min(5px, 1.3cqmin) min(14px, 3.4cqmin)',
              }}
            >
              {text}
            </button>
          );
        })}
      </div>
    ) : (
      <span />
    )}
    {menuActions && menuActions.length > 0 && (
      <OverflowMenu
        items={menuActions}
        {...libraryMenuProps({ widgetType: tourWidgetType, archive: true })}
        triggerAnchor={tourTypeAttr('assignment-page.menu', tourWidgetType)}
        itemAnchor={(path) =>
          tourFieldAttr('assignment-page.menu-item', tourWidgetType, path)
        }
      />
    )}
  </div>
);
