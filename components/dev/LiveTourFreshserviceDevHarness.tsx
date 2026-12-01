// A live tour's FreshService button, send dialog and article on a seeded tour, for screenshots. Dev builds only.
import React, { useEffect, useMemo, useState } from 'react';
import type { HelpResourceItem } from '@/types/helpCenter';
import { HelpItemDetail } from '@/components/admin/HelpCenter/HelpItemDetail';
import { STEPS_LABELS_EN } from '@/components/tours/steps/stepsModel';
import {
  buildStepsHtml,
  liveTourExportParts,
} from '@/components/tours/web/stepsHtmlExport';
import {
  LIVE,
  blobToDataUrl,
  draw,
  liveSet,
  stepId,
} from './tourStepsDevFixtures';

const param = (name: string) =>
  new URLSearchParams(window.location.search).get(name);

const ITEM: HelpResourceItem = {
  id: 'help-dev',
  kind: 'guided-learning',
  title: 'Run a timer',
  description: 'Add a Timer to your board and start it.',
  categoryId: '',
  order: 0,
  visible: true,
  orgId: null,
  widgetTypes: ['time-tool'],
  url: null,
  embedType: null,
  setId: 'live-dev',
  openCount: 12,
  createdBy: 'mock-user-id',
  createdByEmail: 'admin@example.org',
  createdAt: 1,
  updatedAt: 1,
};

const ARTICLE_URL = 'https://orono.freshservice.com/a/solutions/articles/7';

export const LiveTourFreshserviceDevHarness: React.FC = () => {
  const view = param('view') ?? 'detail';
  const article = param('article');
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      LIVE.map(async (f, i): Promise<[string, string]> => [
        stepId('live', i),
        await blobToDataUrl(await draw('live', f)),
      ])
    ).then((entries) => {
      if (cancelled) return;
      const next = Object.fromEntries(entries);
      window.__helpFreshserviceDevSeed = {
        published: {
          set: liveSet(LIVE, next),
          publishedAt: 20,
          publishedBy: 'mock-user-id',
        },
        article:
          article === 'draft' || article === 'stale'
            ? {
                published: false,
                url: ARTICLE_URL,
                sentAt: article === 'stale' ? 10 : 30,
              }
            : null,
      };
      setUrls(next);
    });
    return () => {
      cancelled = true;
    };
  }, [article]);

  const set = useMemo(() => (urls ? liveSet(LIVE, urls) : null), [urls]);

  useEffect(() => {
    if (view !== 'article' || !set) return;
    let cancelled = false;
    void liveTourExportParts(set).then(({ steps, pictures }) => {
      if (!cancelled)
        setHtml(
          buildStepsHtml(set.title, steps, pictures, STEPS_LABELS_EN, {
            startHost: 'spartboard.web.app',
          })
        );
    });
    return () => {
      cancelled = true;
    };
  }, [view, set]);

  if (!set) return <p className="p-6 text-sm">Loading</p>;

  if (view === 'article')
    return html ? (
      <iframe
        title="Article"
        data-testid="article-frame"
        srcDoc={html}
        sandbox=""
        className="h-screen w-full border-0 bg-white"
      />
    ) : (
      <p className="p-6 text-sm">Building</p>
    );

  return (
    <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 p-6 pb-16">
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm">
        <HelpItemDetail
          item={ITEM}
          info={{ kind: 'live-tour', published: true, attention: false }}
          set={set}
          refusal={null}
          categories={[]}
          canWrite
          scopeLabel="Everyone"
          scopeOptions={null}
          audiences={[]}
          canFreshservice
          onBack={() => undefined}
          onPatch={() => Promise.resolve()}
          onScopeChange={() => Promise.resolve()}
          onEdit={() => undefined}
          onViewSteps={() => undefined}
          onCopyToLibrary={() => Promise.resolve()}
          onPublish={() => Promise.resolve()}
          onHide={() => Promise.resolve()}
          onDelete={() => Promise.resolve()}
        />
      </div>
    </div>
  );
};
