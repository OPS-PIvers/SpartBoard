import { formatRelativeEpoch } from '../formatEpochDate';
import { MetricRow, Section } from './AnalyticsParts';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import React, { useMemo, useState } from 'react';
import { Link2, AlertCircle, ExternalLink } from 'lucide-react';

import { useShortLinks, ADMIN_LIST_LIMIT } from '@/hooks/useShortLinks';
import {
  buildShortUrl,
  validateDestination,
} from '@/utils/shortLinkValidation';
import { ShortLink } from '@/types';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const NUMBER_FORMATTER = new Intl.NumberFormat();
const formatNumber = (value: number) => NUMBER_FORMATTER.format(value);

interface LinksKpis {
  totalLinks: number;
  totalClicks: number;
  createdLast7Days: number;
  zeroClickLinks: number;
}

// eslint-disable-next-line react-refresh/only-export-components
export const computeLinksKpis = (
  links: ShortLink[],
  now: number = Date.now()
): LinksKpis => {
  const cutoff = now - SEVEN_DAYS_MS;
  let totalClicks = 0;
  let createdLast7Days = 0;
  let zeroClickLinks = 0;
  for (const link of links) {
    totalClicks += link.clicks ?? 0;
    if (typeof link.createdAt === 'number' && link.createdAt >= cutoff) {
      createdLast7Days += 1;
    }
    if (!link.clicks) {
      zeroClickLinks += 1;
    }
  }
  return {
    totalLinks: links.length,
    totalClicks,
    createdLast7Days,
    zeroClickLinks,
  };
};

const LinkCell: React.FC<{ link: ShortLink }> = ({ link }) => (
  <td className="px-4 py-3 align-top">
    <a
      href={buildShortUrl(link.code)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 font-mono text-sm text-slate-800 hover:text-brand-blue-primary"
    >
      /r/{link.code}
      <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
    </a>
    {link.label && (
      <div className="text-xs text-slate-500 mt-0.5">{link.label}</div>
    )}
  </td>
);

const DestinationLink: React.FC<{ destination: string }> = ({
  destination,
}) => {
  const result = validateDestination(destination);
  return result.ok ? (
    <a
      href={result.url}
      target="_blank"
      rel="noopener noreferrer"
      className="block truncate text-slate-700 hover:text-brand-blue-primary"
      title={destination}
    >
      {destination}
    </a>
  ) : (
    <span className="block truncate text-slate-500" title={destination}>
      {destination}
    </span>
  );
};

export const LinksPanel: React.FC = () => {
  const { links, loading, error } = useShortLinks();
  const [now] = useState(() => Date.now());

  const kpis = useMemo(() => computeLinksKpis(links, now), [links, now]);

  const isTruncated = links.length >= ADMIN_LIST_LIMIT;

  const topLinks = useMemo(
    () =>
      [...links].sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0)).slice(0, 10),
    [links]
  );

  const recentLinks = useMemo(
    () =>
      [...links]
        .filter((link) => link.lastClickedAt != null)
        .sort((a, b) => (b.lastClickedAt ?? 0) - (a.lastClickedAt ?? 0))
        .slice(0, 10),
    [links]
  );

  if (loading) {
    return (
      <div className="px-5">
        <PageSkeleton
          layout="list"
          toolbar={false}
          padded={false}
          plain
          rows={5}
          label="Loading link analytics…"
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-800 p-6 rounded-2xl flex items-start gap-3">
        <AlertCircle className="w-6 h-6 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h3 className="font-bold mb-1">Failed to Load Link Analytics</h3>
          <p className="text-sm">{error}</p>
        </div>
      </div>
    );
  }

  if (links.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
        <div className="inline-flex p-3 rounded-2xl bg-slate-100 text-slate-400 mb-3">
          <Link2 className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-slate-800">No short links yet</h3>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Section
        title="Short links"
        note={
          isTruncated
            ? `Counts cover the newest ${formatNumber(ADMIN_LIST_LIMIT)} links.`
            : undefined
        }
        flush
        className="overflow-hidden"
      >
        <MetricRow
          metrics={[
            { label: 'Links', value: formatNumber(kpis.totalLinks) },
            { label: 'Clicks', value: formatNumber(kpis.totalClicks) },
            {
              label: 'New this week',
              value: formatNumber(kpis.createdLast7Days),
            },
            {
              label: 'Never clicked',
              value: formatNumber(kpis.zeroClickLinks),
            },
          ]}
        />
      </Section>

      <Section title="Most clicked">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr>
                <th className="text-left px-4 py-2 font-semibold">Short URL</th>
                <th className="text-left px-4 py-2 font-semibold">
                  Destination
                </th>
                <th className="text-right px-4 py-2 font-semibold">Clicks</th>
                <th className="text-left px-4 py-2 font-semibold">
                  Last clicked
                </th>
              </tr>
            </thead>
            <tbody>
              {topLinks.map((link) => (
                <tr
                  key={link.code}
                  className="border-t border-slate-100 hover:bg-slate-50/50"
                >
                  <LinkCell link={link} />
                  <td className="px-4 py-3 align-top max-w-md">
                    <DestinationLink destination={link.destination} />
                  </td>
                  <td className="px-4 py-3 align-top text-right font-semibold text-slate-800">
                    {formatNumber(link.clicks ?? 0)}
                  </td>
                  <td className="px-4 py-3 align-top text-slate-500">
                    {formatRelativeEpoch(link.lastClickedAt, now)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Clicked lately">
        {recentLinks.length === 0 ? (
          <p className="text-sm text-slate-500 px-1 py-4">
            No clicks recorded yet. Activity appears here once a short link is
            visited.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">
                    Short URL
                  </th>
                  <th className="text-left px-4 py-2 font-semibold">
                    Destination
                  </th>
                  <th className="text-left px-4 py-2 font-semibold">
                    Last clicked
                  </th>
                  <th className="text-right px-4 py-2 font-semibold">Clicks</th>
                </tr>
              </thead>
              <tbody>
                {recentLinks.map((link) => (
                  <tr
                    key={link.code}
                    className="border-t border-slate-100 hover:bg-slate-50/50"
                  >
                    <LinkCell link={link} />
                    <td className="px-4 py-3 align-top max-w-md">
                      <DestinationLink destination={link.destination} />
                    </td>
                    <td className="px-4 py-3 align-top text-slate-500">
                      {formatRelativeEpoch(link.lastClickedAt, now)}
                    </td>
                    <td className="px-4 py-3 align-top text-right font-semibold text-slate-800">
                      {formatNumber(link.clicks ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
};
