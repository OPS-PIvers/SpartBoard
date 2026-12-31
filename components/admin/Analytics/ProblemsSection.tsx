import React from 'react';
import { EmptyNote, Section } from './AnalyticsParts';
import { ANALYTICS_NUMBER, BODY_CELL, HEAD_CELL } from './analyticsTheme';
import { errorTitle, pageName } from '@/functions/src/shared/appErrorNames';
import { formatDay } from './overviewMetrics';
import type { AppSignalState } from './useAppSignals';

const shortDay = (day: string) => formatDay(day).replace(/, \d{4}$/, '');
const MAX_ERRORS = 40;

export const ProblemsSection: React.FC<{ signals: AppSignalState }> = ({
  signals,
}) => {
  if (signals.status !== 'ready')
    return (
      <Section title="Errors and searches">
        <EmptyNote>
          {signals.status === 'loading'
            ? 'Loading errors and searches'
            : 'Errors and searches did not load. Reload the page to try again.'}
        </EmptyNote>
      </Section>
    );
  const { errors, searches } = signals.summary;
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section
        title="Errors people hit"
        note="Last 30 days, most people affected first."
        flush
      >
        {errors.length === 0 ? (
          <div className="px-4 pb-4 sm:px-5">
            <EmptyNote>No errors in the last 30 days.</EmptyNote>
          </div>
        ) : (
          <table className="w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pl-4 text-left sm:pl-5`}
                >
                  Error
                </th>
                <th scope="col" className={`${HEAD_CELL} text-right`}>
                  People
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} hidden text-right sm:table-cell`}
                >
                  Times
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pr-4 text-right sm:pr-5`}
                >
                  Last seen
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {errors.slice(0, MAX_ERRORS).map((e) => (
                <tr key={e.key}>
                  <td className="py-2.5 pr-3 pl-4 text-sm sm:pl-5">
                    <span className="block font-medium text-slate-900">
                      {errorTitle(e.scope, e.code)}
                    </span>
                    <span className="block text-slate-500 [overflow-wrap:anywhere]">
                      {e.audience === 'student' ? 'Students' : 'Staff'} on{' '}
                      {pageName(e.page)} · {e.scope}
                    </span>
                  </td>
                  <td
                    className={`${BODY_CELL} text-right font-semibold text-slate-900`}
                  >
                    {ANALYTICS_NUMBER.format(e.people)}
                  </td>
                  <td
                    className={`${BODY_CELL} hidden text-right sm:table-cell`}
                  >
                    {ANALYTICS_NUMBER.format(e.times)}
                  </td>
                  <td
                    className={`${BODY_CELL} pr-4 text-right whitespace-nowrap sm:pr-5`}
                  >
                    {shortDay(e.lastDay)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section
        title="Help Center searches with no results"
        note="Each one is a guide someone looked for."
        flush
      >
        {searches.length === 0 ? (
          <div className="px-4 pb-4 sm:px-5">
            <EmptyNote>
              No searches to list. Only searches made by two or more people are
              listed.
            </EmptyNote>
          </div>
        ) : (
          <table className="w-full">
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pl-4 text-left sm:pl-5`}
                >
                  Search
                </th>
                <th
                  scope="col"
                  className={`${HEAD_CELL} pr-4 text-right sm:pr-5`}
                >
                  Staff
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {searches.map((s) => (
                <tr key={s.query}>
                  <td className="py-2.5 pr-3 pl-4 text-sm font-medium text-slate-900 [overflow-wrap:anywhere] sm:pl-5">
                    {s.query}
                  </td>
                  <td
                    className={`${BODY_CELL} pr-4 text-right font-semibold sm:pr-5`}
                  >
                    {ANALYTICS_NUMBER.format(s.people)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
};
