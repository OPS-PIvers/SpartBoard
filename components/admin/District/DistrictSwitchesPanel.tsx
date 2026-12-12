import React, { useState } from 'react';
import type { GlobalFeature, WidgetCategory, WidgetType } from '@/types';
import { TOOLS, WIDGET_CATEGORIES } from '@/config/tools';
import {
  FEATURE_CATEGORY_LABELS,
  FEATURE_DEFAULTS,
} from '@/config/featureDefaults';
import { isDistrictSwitchable } from '@/config/districtSettings';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { Toggle } from '@/components/common/Toggle';
import { SearchField } from '@/components/common/SearchField';
import { SectionLabel } from '@/components/common/SectionLabel';
import { AdminSwitchRow } from '../access/AdminSwitchRow';

type Kind = 'widget' | 'feature';

interface Row {
  id: string;
  label: string;
  icon: React.ElementType;
  description?: string;
  section: string;
}

const WIDGET_SECTION_LABELS = Object.fromEntries(
  WIDGET_CATEGORIES.map((c) => [c.value, c.label])
) as Record<WidgetCategory, string>;

const OTHER = 'Other';

function widgetRows(offers: (type: WidgetType) => boolean): Row[] {
  return TOOLS.filter(
    (t) =>
      isDistrictSwitchable('widget', t.type) && offers(t.type as WidgetType)
  ).map((t) => ({
    id: t.type,
    label: t.label,
    icon: t.icon,
    section: t.category ? WIDGET_SECTION_LABELS[t.category] : OTHER,
  }));
}

function featureRows(offers: (id: GlobalFeature) => boolean): Row[] {
  return (Object.keys(FEATURE_DEFAULTS) as GlobalFeature[])
    .filter((id) => isDistrictSwitchable('feature', id) && offers(id))
    .map((id) => {
      const def = FEATURE_DEFAULTS[id];
      const category = def.category;
      return {
        id,
        label: def.label,
        icon: def.icon,
        description: def.description,
        section: category ? FEATURE_CATEGORY_LABELS[category] : OTHER,
      };
    });
}

/** Rows grouped in their section order, Other last, names A to Z inside each. */
function grouped(rows: Row[], order: string[]): Array<[string, Row[]]> {
  const sections = [...order, OTHER];
  return sections
    .map((section): [string, Row[]] => [
      section,
      rows
        .filter((r) => r.section === section)
        .sort((a, b) => a.label.localeCompare(b.label)),
    ])
    .filter(([, list]) => list.length > 0);
}

/** A district admin's own on/off list for the widgets or features their package includes. */
export const DistrictSwitchesPanel: React.FC<{ kind: Kind }> = ({ kind }) => {
  const { orgId, districtOffLists, districtOffers } = useAuth();
  const [query, setQuery] = useState('');
  // Saved lists win once the snapshot catches up; until then the tap shows at once.
  const [pending, setPending] = useState<Map<string, boolean>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const saved = {
    widget: districtOffLists?.widgetsOff ?? new Set<string>(),
    feature: districtOffLists?.featuresOff ?? new Set<string>(),
  };
  const isOn = (id: string): boolean => pending.get(id) ?? !saved[kind].has(id);

  const rows =
    kind === 'widget'
      ? widgetRows(districtOffers?.widget ?? (() => false))
      : featureRows(districtOffers?.feature ?? (() => false));
  const q = query.trim().toLowerCase();
  const visible = q
    ? rows.filter(
        (r) =>
          r.label.toLowerCase().includes(q) ||
          (r.description ?? '').toLowerCase().includes(q)
      )
    : rows;
  const sections = grouped(
    visible,
    kind === 'widget'
      ? WIDGET_CATEGORIES.map((c) => c.label)
      : Object.values(FEATURE_CATEGORY_LABELS)
  );

  const change = async (id: string, on: boolean) => {
    if (!orgId) return;
    setError(null);
    const next = new Map(pending).set(id, on);
    setPending(next);
    const target = new Set(saved[kind]);
    for (const [pid, pon] of next) {
      if (pon) target.delete(pid);
      else target.add(pid);
    }
    const other: Kind = kind === 'widget' ? 'feature' : 'widget';
    try {
      await callOrgAdmin({
        action: 'saveDistrictSettings',
        orgId,
        widgetsOff: kind === 'widget' ? [...target] : [...saved[other]],
        featuresOff: kind === 'feature' ? [...target] : [...saved[other]],
      });
    } catch {
      setError("Couldn't save this change. Try again.");
      setPending((p) => {
        const reverted = new Map(p);
        reverted.delete(id);
        return reverted;
      });
    }
  };

  // Drop optimistic values the saved lists now agree with.
  if ([...pending].some(([id, on]) => on === !saved[kind].has(id))) {
    setPending(
      new Map([...pending].filter(([id, on]) => on !== !saved[kind].has(id)))
    );
  }

  const noun = kind === 'widget' ? 'widgets' : 'features';
  return (
    <div className="space-y-3 pb-8">
      <div className="sticky top-0 z-10 -mx-1 px-1 pb-2 bg-slate-50">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={`Search ${noun}`}
          testId={`district-search-${kind}`}
          anchor={tourFieldAttr('admin.district.search', 'admin', kind)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
      {sections.length === 0 && (
        <p className="py-12 text-center font-medium text-slate-500">
          {q ? `No matches for "${query.trim()}".` : `No ${noun}.`}
        </p>
      )}
      {sections.map(([section, list]) => (
        <section key={section} className="space-y-2">
          <SectionLabel as="h3" size="xs" space="none" className="pt-2">
            {section}
          </SectionLabel>
          <div className="divide-y divide-slate-200 border-y border-slate-200">
            {list.map((row) => {
              const Icon = row.icon;
              const on = isOn(row.id);
              return (
                <AdminSwitchRow
                  key={row.id}
                  testId={`district-row-${row.id}`}
                  icon={<Icon className="w-4 h-4" />}
                  title={row.label}
                  detail={
                    row.description ??
                    (on ? 'On for your teachers' : 'Off for your teachers')
                  }
                  controls={
                    <Toggle
                      checked={on}
                      onChange={(next) => void change(row.id, next)}
                      size="sm"
                      label={`${row.label} for your teachers`}
                      anchor={tourFieldAttr(
                        'admin.district.switch',
                        'admin',
                        `${kind}-${row.id}`
                      )}
                    />
                  }
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};

export const DistrictWidgetsPanel: React.FC = () => (
  <DistrictSwitchesPanel kind="widget" />
);

export const DistrictFeaturesPanel: React.FC = () => (
  <DistrictSwitchesPanel kind="feature" />
);
