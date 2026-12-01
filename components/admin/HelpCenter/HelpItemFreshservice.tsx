import React, { lazy, Suspense, useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Btn } from '@/components/admin/Organization/components/primitives';
import { usePublishedTour } from '@/components/tours/publishedTours';
import { useStepsLabels } from '@/components/tours/steps/useStepsLabels';
import {
  FRESH_LABEL,
  freshStateOf,
  useFreshserviceArticle,
} from '@/components/tours/web/freshserviceArticles';
import type { SendNotice } from '@/components/tours/web/FreshserviceSendDialog';
import { helpFreshserviceDevSeed } from './helpFreshserviceDevSeed';

const FreshserviceSendDialog = lazy(() =>
  import('@/components/tours/web/FreshserviceSendDialog').then((m) => ({
    default: m.FreshserviceSendDialog,
  }))
);

/** A Live tour's FreshService article: the send button, the article's state and the send dialog. */
export const HelpItemFreshservice: React.FC<{ setId: string }> = ({
  setId,
}) => {
  const labels = useStepsLabels();
  const seed = helpFreshserviceDevSeed();
  const watched = usePublishedTour(setId);
  const fetched = useFreshserviceArticle(setId, !seed);
  const loaded = seed ? true : watched.loaded;
  const tour = seed ? seed.published : watched.tour;
  const article = seed ? seed.article : fetched;
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<SendNotice | null>(null);
  const fresh = freshStateOf(
    article ?? undefined,
    tour && tour.publishedAt > 0 ? tour.publishedAt : null
  );
  const published = loaded && !!tour;

  return (
    <>
      <Btn
        size="lg"
        className="h-11!"
        disabled={!published}
        title={loaded && !tour ? 'Publish the tour first.' : undefined}
        onClick={() => {
          setNotice(null);
          setOpen(true);
        }}
        {...tourAttr('admin.help-center.send-freshservice')}
      >
        Send to FreshService
      </Btn>
      {fresh !== 'none' &&
        (article?.url ? (
          // no-tour-anchor: opens the article in FreshService, outside SpartBoard
          <a
            href={article.url}
            target="_blank"
            rel="noreferrer"
            data-testid="help-freshservice-state"
            title={
              fresh === 'stale'
                ? 'The tour was published after the last send. Open the article in FreshService.'
                : 'Open the article in FreshService'
            }
            className="text-sm font-semibold text-brand-blue-primary hover:underline"
          >
            FreshService: {FRESH_LABEL[fresh]}
          </a>
        ) : (
          <span
            data-testid="help-freshservice-state"
            className="text-sm text-slate-600"
          >
            FreshService: {FRESH_LABEL[fresh]}
          </span>
        ))}
      {notice && (
        <p
          role="status"
          className={`basis-full text-sm ${notice.tone === 'error' ? 'text-red-700' : 'text-emerald-700'}`}
        >
          {notice.text}
        </p>
      )}
      {open && tour && (
        <Suspense fallback={null}>
          <FreshserviceSendDialog
            set={tour.set}
            labels={labels}
            kind="live"
            onClose={() => setOpen(false)}
            onDone={(n) => {
              setOpen(false);
              setNotice(n);
            }}
          />
        </Suspense>
      )}
    </>
  );
};
