import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Play } from 'lucide-react';
import { StepsView } from '@/components/tours/steps/StepsView';
import { useStepsLabels } from '@/components/tours/steps/useStepsLabels';
import {
  canPlayWebTours,
  pingExtension,
} from '@/components/tours/web/extensionClient';
import { FROM_PUBLIC_LINK_PATH } from '@/components/tours/web/tourLinks';
import { parsePublicTourPath } from './publicLinkModel';
import {
  fetchPublicTour,
  publicPictures,
  type PublicTourView,
} from './publicTourApi';
import { SectionLabel } from '@/components/common/SectionLabel';

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'retry' }
  | { kind: 'ready'; tour: PublicTourView };

const NotFound: React.FC = () => {
  const { t } = useTranslation();
  return (
    <main
      data-testid="public-tour-missing"
      className="h-screen h-dvh overflow-y-auto bg-slate-100 print:bg-white px-4 py-16 pb-16"
    >
      <div className="mx-auto max-w-xl">
        <SectionLabel
          as="p"
          size="xs"
          weight="semibold"
          tracking="wide"
          tone="secondary"
          space="none"
        >
          {t('tourPublicLink.pageEyebrow')}
        </SectionLabel>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">
          {t('tourPublicLink.notFoundTitle')}
        </h1>
        <p className="mt-2 text-base text-slate-600">
          {t('tourPublicLink.notFoundBody')}
        </p>
      </div>
    </main>
  );
};

const TryAgain: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const { t } = useTranslation();
  return (
    <main
      data-testid="public-tour-retry"
      className="h-screen h-dvh overflow-y-auto bg-slate-100 print:bg-white px-4 py-16 pb-16"
    >
      <div className="mx-auto max-w-xl">
        <SectionLabel
          as="p"
          size="xs"
          weight="semibold"
          tracking="wide"
          tone="secondary"
          space="none"
        >
          {t('tourPublicLink.pageEyebrow')}
        </SectionLabel>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">
          {t('tourPublicLink.retryTitle')}
        </h1>
        <p className="mt-2 text-base text-slate-600">
          {t('tourPublicLink.retryBody')}
        </p>
        {/* no-tour-anchor: the public tour page runs outside the board, where live tours can't run */}
        <button
          type="button"
          data-testid="public-tour-try-again"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-blue-primary sm:min-h-9 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark"
        >
          {t('tourPublicLink.tryAgain')}
        </button>
      </div>
    </main>
  );
};

/** `/tour-steps/{token}`: a public tour's Steps view for anyone, signed out, with no app providers behind it. */
export const PublicTourPage: React.FC = () => {
  const { t } = useTranslation();
  const labels = useStepsLabels();
  const token = parsePublicTourPath(window.location.pathname);
  const [load, setLoad] = useState<Load>(
    token ? { kind: 'loading' } : { kind: 'missing' }
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    const abort = new AbortController();
    fetchPublicTour(token, abort.signal)
      .then((result) =>
        setLoad(
          result.kind === 'tour'
            ? { kind: 'ready', tour: result.tour }
            : { kind: result.kind }
        )
      )
      .catch(() => {
        if (!abort.signal.aborted) setLoad({ kind: 'retry' });
      });
    return () => abort.abort();
  }, [token, attempt]);

  const webTour = load.kind === 'ready' && load.tour.kind === 'web';
  // Staff whose extension can play web tours also get Start tour, which opens the staff tour page.
  const [canStart, setCanStart] = useState(false);
  useEffect(() => {
    if (!webTour) return;
    let cancelled = false;
    void pingExtension()
      .then((status) => {
        if (!cancelled) setCanStart(canPlayWebTours(status));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [webTour]);

  const tour = load.kind === 'ready' ? load.tour : null;
  const pictures = useMemo(
    () => (tour && token ? publicPictures(token, tour.steps) : {}),
    [tour, token]
  );
  const tabTitle = tour ? tour.title.trim() || t('webTourHub.untitled') : '';
  useEffect(() => {
    if (tabTitle) document.title = tabTitle;
  }, [tabTitle]);

  if (load.kind === 'missing') return <NotFound />;
  if (load.kind === 'retry')
    return (
      <TryAgain
        onRetry={() => {
          setLoad({ kind: 'loading' });
          setAttempt((n) => n + 1);
        }}
      />
    );
  if (!tour)
    return (
      <div className="flex h-screen h-dvh w-full items-center justify-center bg-slate-100 print:bg-white">
        <Loader2
          role="status"
          aria-label={labels.loading}
          className="h-8 w-8 animate-spin text-slate-400 motion-reduce:animate-none"
        />
      </div>
    );

  const title = tour.title.trim() || t('webTourHub.untitled');
  return (
    <main
      data-testid="public-tour"
      data-print-flow=""
      className="h-screen h-dvh overflow-y-auto bg-slate-100 print:bg-white px-4 py-10 pb-16"
    >
      <div className="mx-auto max-w-3xl">
        <SectionLabel
          as="p"
          size="xs"
          weight="semibold"
          tracking="wide"
          tone="secondary"
          space="none"
        >
          {t('tourPublicLink.pageEyebrow')}
        </SectionLabel>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 wrap-break-word">
          {title}
        </h1>
        <div className="mt-6">
          <StepsView
            steps={tour.steps}
            pictures={pictures}
            labels={labels}
            print={{ title }}
            barStart={
              canStart && webTour && token ? (
                // no-tour-anchor: the public tour page runs outside the board, where live tours can't run
                <a
                  data-testid="public-tour-start"
                  href={`${FROM_PUBLIC_LINK_PATH}?t=${token}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-brand-blue-primary sm:min-h-9 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  {t('webTourHub.start')}
                </a>
              ) : undefined
            }
          />
        </div>
      </div>
    </main>
  );
};
