import React, { useMemo } from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  EmptyNote,
  GrowBar,
  LegendKey,
  Section,
  Sparkline,
} from './AnalyticsParts';
import { ANALYTICS_NUMBER, INK } from './analyticsTheme';
import type { AnalyticsData } from './analyticsData';
import { peerBuildings } from './buildingPeers';
import { useBuildingNames } from './buildingNames';
import { widgetGaps } from './insights';
import { WIDGET_LABELS } from './widgetLabels';

const pct = (n: number) => `${Math.round(n * 100)}%`;

const SERIES = [
  { key: 'daily', label: 'Today', color: INK.navy },
  { key: 'weekly', label: 'This week', color: INK.mid },
  { key: 'monthly', label: 'This month', color: INK.pale },
] as const;

export const BuildingsSection: React.FC<{
  data: AnalyticsData;
  onWidget: (type: string) => void;
}> = ({ data, onWidget }) => {
  const { buildings, nameOf } = useBuildingNames();
  const trend = data.buildingTrend;
  const usage = data.widgets.usage;

  const rows = useMemo(
    () =>
      Object.entries(data.users.buildings)
        .filter(([id, c]) => id !== 'none' && c.total > 0)
        .map(([id, counts]) => ({ id, counts }))
        .sort((a, b) => b.counts.total - a.counts.total),
    [data.users.buildings]
  );

  const gaps = useMemo(() => {
    const members = Object.fromEntries(rows.map((r) => [r.id, r.counts.total]));
    return rows.map(({ id }) => {
      const peers = peerBuildings(id, buildings).filter((p) => members[p] > 0);
      return {
        id,
        peers,
        gaps: usage ? widgetGaps({ usage, members, building: id, peers }) : [],
      };
    });
  }, [rows, buildings, usage]);

  if (rows.length === 0)
    return (
      <Section title="Buildings">
        <EmptyNote>No staff are assigned to a building yet.</EmptyNote>
      </Section>
    );

  return (
    <div className="space-y-4">
      <Section
        title="Staff who use SpartBoard"
        flush
        actions={
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {SERIES.map((s) => (
              <LegendKey key={s.key} color={s.color} label={s.label} />
            ))}
          </div>
        }
      >
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {rows.map(({ id, counts }, i) => {
            const active = trend?.active[id];
            return (
              <li
                key={id}
                className="grid items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-5 lg:grid-cols-[14rem_minmax(0,1fr)_9rem]"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {nameOf(id)}
                  </p>
                  <p className="text-sm text-slate-500">
                    {pct(counts.weekly / counts.total)} of{' '}
                    {ANALYTICS_NUMBER.format(counts.total)} staff this week
                  </p>
                </div>
                <div className="space-y-1">
                  {SERIES.map((s) => (
                    <div
                      key={s.key}
                      className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-2"
                    >
                      <GrowBar
                        share={counts[s.key] / counts.total}
                        color={s.color}
                        index={i}
                        className="h-2.5 bg-slate-100"
                      />
                      <span className="text-right text-xs font-semibold text-slate-700 tabular-nums">
                        {ANALYTICS_NUMBER.format(counts[s.key])}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-3 lg:flex-col lg:items-end lg:gap-1">
                  {active && (
                    <Sparkline
                      values={active}
                      label={`${nameOf(id)}: weekly active staff, last 26 weeks`}
                      className="h-8 w-36"
                    />
                  )}
                  {active && (
                    <span className="text-xs text-slate-500">
                      Weekly, last 6 months
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      {usage && (
        <Section
          title="Widgets each building uses less"
          note="Share of staff with the widget on a board, next to similar buildings."
          flush
        >
          <div className="grid border-t border-slate-100 md:grid-cols-2">
            {gaps.map(({ id, peers, gaps: found }) => (
              <div
                key={id}
                className="border-b border-slate-100 px-4 py-4 sm:px-5 md:odd:border-r"
              >
                <p className="text-sm font-semibold text-slate-900">
                  {nameOf(id)}
                </p>
                {found.length === 0 ? (
                  <EmptyNote>
                    {peers.length === 0
                      ? 'No similar building to compare.'
                      : 'Keeps up with similar buildings.'}
                  </EmptyNote>
                ) : (
                  <ul className="mt-1">
                    {found.map((g) => (
                      <li
                        key={g.type}
                        className="flex items-baseline justify-between gap-3 py-1 text-sm"
                      >
                        <button
                          {...tourFieldAttr(
                            'admin.analytics.building-widget',
                            'admin',
                            g.type
                          )}
                          type="button"
                          onClick={() => onWidget(g.type)}
                          className="touch-target-expand relative text-left font-medium text-brand-blue-primary underline-offset-2 hover:underline"
                        >
                          {WIDGET_LABELS[g.type] ?? g.type}
                        </button>
                        <span className="whitespace-nowrap text-slate-600 tabular-nums">
                          <b className="text-slate-900">{pct(g.here)}</b> here,{' '}
                          {pct(g.peers)} elsewhere
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
};
