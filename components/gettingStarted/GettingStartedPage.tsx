import { Button } from '@/components/common/Button';
import React, { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Link2,
  Rocket,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import {
  GETTING_STARTED_PATH,
  GETTING_STARTED_SHORT_CODE,
} from '@/config/gettingStarted';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { HelpCopyLinkButton } from '@/components/help/HelpCopyLinkButton';
import { Sparty } from '@/components/sparty/Sparty';
import { useShowSparty } from '@/components/sparty/useShowSparty';
import { useCanRunLiveTour } from '@/components/tours/useCanRunLiveTour';
import { requestStartTour } from '@/components/tours/tourState';
import { useCopyShortLink } from '@/hooks/useCopyShortLink';
import {
  useGettingStarted,
  type GettingStartedTour,
} from '@/hooks/useGettingStarted';
import { incrementHelpOpenCount } from '@/hooks/useHelpResources';
import { resetGettingStartedProgress } from '@/utils/gettingStartedProgress';
import { spaNavigate } from '@/utils/plcPath';
import { Spinner } from '@/components/common/Spinner';
import { FullPageDialog } from '@/components/common/FullPageDialog';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { PageFrame, PageTitleRow } from '@/components/common/PageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';

const useCopyPageLink = () => {
  const { state, copy } = useCopyShortLink('GettingStartedPage');
  return {
    state,
    copy: () =>
      void copy({
        destination: `${window.location.origin}${GETTING_STARTED_PATH}`,
        code: GETTING_STARTED_SHORT_CODE,
        label: 'Getting Started',
      }),
  };
};

const PageMenu: React.FC<{ onRestart: () => void }> = ({ onRestart }) => {
  const { t } = useTranslation();
  const { state, copy } = useCopyPageLink();
  return (
    <OverflowMenu
      triggerAnchor={tourAttr('getting-started.more')}
      triggerClassName="touch-target-expand rounded-lg text-white hover:bg-white/20"
      items={[
        {
          id: 'copy-page-link',
          label:
            state === 'done'
              ? t('helpCenter.guides.linkCopied')
              : t('gettingStarted.copyPageLink', {
                  defaultValue: 'Copy page link',
                }),
          icon: state === 'done' ? Check : Link2,
          loading: state === 'working',
          keepOpen: true,
          onClick: copy,
          anchor: tourAttr('getting-started.copy-page-link'),
        },
        {
          id: 'restart',
          label: t('gettingStarted.restart', {
            defaultValue: 'Restart Getting Started',
          }),
          icon: RotateCcw,
          onClick: onRestart,
          anchor: tourAttr('getting-started.restart'),
        },
      ]}
    />
  );
};

const CopyPageLinkButton: React.FC = () => {
  const { t } = useTranslation();
  const { state, copy } = useCopyPageLink();
  return (
    <Button
      {...tourAttr('getting-started.copy-page-link')}
      type="button"
      onClick={copy}
      variant="quiet"
      textCase="sentence"
      className="min-h-11"
    >
      {state === 'working' ? (
        <Spinner size="sm" />
      ) : state === 'done' ? (
        <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
      ) : (
        <Link2 className="w-4 h-4" aria-hidden="true" />
      )}
      {state === 'done'
        ? t('helpCenter.guides.linkCopied')
        : t('gettingStarted.copyPageLink', { defaultValue: 'Copy page link' })}
    </Button>
  );
};

const TourRow: React.FC<{
  tour: GettingStartedTour;
  canRun: boolean;
  onStart: (tour: GettingStartedTour) => void;
  framed?: boolean;
}> = ({ tour, canRun, onStart, framed = false }) => {
  const { t } = useTranslation();
  return (
    <li
      className={`flex items-center gap-3 py-3 ${
        framed
          ? `relative bg-white px-3 ${canRun ? 'hover:bg-slate-50' : ''}`
          : ''
      }`}
    >
      {tour.done ? (
        <CheckCircle2
          className="w-5 h-5 shrink-0 text-emerald-600"
          role="img"
          aria-label={t('gettingStarted.done', { defaultValue: 'Done' })}
        />
      ) : (
        <Circle
          className="w-5 h-5 shrink-0 text-slate-300"
          role="img"
          aria-label={t('gettingStarted.notDone', {
            defaultValue: 'Not done',
          })}
        />
      )}
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-slate-900 break-words">
          {tour.item.title}
        </p>
        {tour.item.description && (
          <p className="mt-0.5 text-sm text-slate-600 break-words">
            {tour.item.description}
          </p>
        )}
      </div>
      <span className={framed ? 'relative z-10' : 'contents'}>
        <HelpCopyLinkButton item={tour.item} variant="icon" />
      </span>
      {canRun && (
        <button
          {...tourFieldAttr(
            'getting-started.start-tour',
            'getting-started',
            tour.itemId
          )}
          type="button"
          onClick={() => onStart(tour)}
          className={
            framed
              ? `min-h-11 min-w-20 shrink-0 rounded-lg px-4 text-sm font-semibold transition-colors after:absolute after:inset-0 ${
                  tour.done
                    ? 'text-slate-700 hover:bg-slate-100'
                    : 'bg-brand-blue-lighter text-brand-blue-dark'
                }`
              : `min-h-11 shrink-0 rounded-lg border px-4 text-sm font-semibold transition-colors ${
                  tour.done
                    ? 'border-slate-200 text-slate-700 hover:bg-slate-100'
                    : 'border-brand-blue-primary text-brand-blue-primary hover:bg-brand-blue-lighter/40'
                }`
          }
        >
          {tour.done
            ? t('gettingStarted.replay', { defaultValue: 'Replay' })
            : t('gettingStarted.start', { defaultValue: 'Start' })}
        </button>
      )}
    </li>
  );
};

export const GettingStartedPage: React.FC = () => {
  const { t } = useTranslation();
  const { user, isAdmin, canAccessFeature } = useAuth();
  const { showConfirm, currentDialog } = useDialog();
  const dialogOpen = currentDialog !== null;
  const { addToast } = useDashboard();
  const showSparty = useShowSparty();
  const canRun = useCanRunLiveTour();
  const { loading, essentials, nextSteps, essentialsDone, nextEssential } =
    useGettingStarted();

  const close = useCallback(() => spaNavigate('/'), []);

  useEffect(() => {
    if (dialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close, dialogOpen]);

  const startTour = (tour: GettingStartedTour) => {
    void incrementHelpOpenCount(tour.itemId);
    spaNavigate('/');
    requestStartTour({ setId: tour.setId, chain: 'getting-started' });
  };

  const restart = async () => {
    if (!user) return;
    const confirmed = await showConfirm(
      t('gettingStarted.restartBody', {
        defaultValue:
          'This clears your own checkmarks and shows the welcome again. Setup you already did stays checked.',
      }),
      {
        title: t('gettingStarted.restart', {
          defaultValue: 'Restart Getting Started',
        }),
        confirmLabel: t('gettingStarted.restartConfirm', {
          defaultValue: 'Restart',
        }),
      }
    );
    if (!confirmed) return;
    try {
      await resetGettingStartedProgress(user.uid);
    } catch {
      addToast(
        t('gettingStarted.restartFailed', {
          defaultValue: "Couldn't restart. Try again.",
        }),
        'error'
      );
    }
  };

  const total = essentials.length;
  const allDone = total > 0 && essentialsDone === total;
  const isEmpty = !loading && total === 0 && nextSteps.length === 0;

  if (canAccessFeature('page-frame')) {
    const essentialsTitle = t('gettingStarted.essentials', {
      defaultValue: 'Essentials',
    });
    const nextStepsTitle = t('gettingStarted.nextSteps', {
      defaultValue: 'Next steps',
    });
    const leadsWithEssentials = loading || total > 0;
    const tourList = (tours: GettingStartedTour[]) => (
      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {tours.map((tour) => (
          <TourRow
            key={tour.itemId}
            tour={tour}
            canRun={canRun}
            onStart={startTour}
            framed
          />
        ))}
      </ul>
    );
    return (
      <PageFrame
        title={t('gettingStarted.title', { defaultValue: 'Getting Started' })}
        icon={Rocket}
        onBack={close}
        backAnchor={tourAttr('getting-started.close')}
        backLabel={t('gettingStarted.back', { defaultValue: 'Back to board' })}
        headerActions={
          isAdmin === true && <PageMenu onRestart={() => void restart()} />
        }
        narrow
      >
        {isEmpty ? (
          <p className="py-16 text-center text-sm text-slate-600">
            {t('gettingStarted.empty', { defaultValue: 'No tours yet.' })}
          </p>
        ) : (
          <>
            <PageTitleRow
              title={leadsWithEssentials ? essentialsTitle : nextStepsTitle}
              subtitle={
                loading
                  ? '\u00a0'
                  : total > 0
                    ? t('gettingStarted.progressShort', {
                        defaultValue: '{{done}} of {{total}} done',
                        done: essentialsDone,
                        total,
                      })
                    : undefined
              }
              media={
                showSparty && (
                  <Sparty
                    pose={allDone ? 'cheer' : 'wave'}
                    size={56}
                    decorative
                    className="shrink-0"
                  />
                )
              }
              actions={
                canRun &&
                nextEssential && (
                  <Button
                    {...tourAttr('getting-started.resume')}
                    onClick={() => startTour(nextEssential)}
                    textCase="sentence"
                    className="min-h-11 shrink-0"
                  >
                    {essentialsDone > 0
                      ? t('gettingStarted.resume', { defaultValue: 'Resume' })
                      : t('gettingStarted.start', { defaultValue: 'Start' })}
                  </Button>
                )
              }
            />
            {!canRun && (
              <p className="pb-4 text-sm text-slate-600">
                {t('gettingStarted.biggerScreen', {
                  defaultValue: 'Tours need a bigger screen.',
                })}
              </p>
            )}
            {loading ? (
              <PageSkeleton layout="list" toolbar={false} padded={false} />
            ) : (
              <>
                {tourList(leadsWithEssentials ? essentials : nextSteps)}
                {leadsWithEssentials && nextSteps.length > 0 && (
                  <section className="mt-8">
                    <h2 className="pb-3 text-lg font-bold text-slate-900">
                      {nextStepsTitle}
                    </h2>
                    {tourList(nextSteps)}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </PageFrame>
    );
  }

  return (
    <FullPageDialog
      className="fixed inset-0 z-modal h-screen [height:100dvh] overflow-y-auto overscroll-none bg-slate-50"
      aria-labelledby="getting-started-title"
    >
      <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-16 md:px-6 md:pt-6">
        <Button
          {...tourAttr('getting-started.close')}
          type="button"
          onClick={close}
          variant="quiet"
          textCase="sentence"
          className="-ml-2 min-h-11"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {t('gettingStarted.back', { defaultValue: 'Back to board' })}
        </Button>

        <header className="mt-4 flex items-center gap-4">
          {showSparty && (
            <Sparty
              pose={allDone ? 'cheer' : 'wave'}
              size={64}
              decorative
              className="shrink-0"
            />
          )}
          <div className="min-w-0">
            <h1
              id="getting-started-title"
              className="text-2xl font-black text-slate-900"
            >
              {t('gettingStarted.title', { defaultValue: 'Getting Started' })}
            </h1>
            {total > 0 && (
              <p className="mt-0.5 text-sm font-semibold text-slate-600">
                {t('gettingStarted.progress', {
                  defaultValue: '{{done}} of {{total}} essentials done',
                  done: essentialsDone,
                  total,
                })}
              </p>
            )}
          </div>
          {canRun && nextEssential && (
            <Button
              {...tourAttr('getting-started.resume')}
              type="button"
              onClick={() => startTour(nextEssential)}
              textCase="sentence"
              className="ml-auto min-h-11 shrink-0"
            >
              {essentialsDone > 0
                ? t('gettingStarted.resume', { defaultValue: 'Resume' })
                : t('gettingStarted.start', { defaultValue: 'Start' })}
            </Button>
          )}
        </header>

        {!canRun && (
          <p className="mt-4 text-sm text-slate-600">
            {t('gettingStarted.biggerScreen', {
              defaultValue: 'Tours need a bigger screen.',
            })}
          </p>
        )}

        {loading ? (
          <div className="flex justify-center py-16 text-slate-400">
            <Spinner size="md" />
          </div>
        ) : isEmpty ? (
          <p className="py-16 text-center text-sm text-slate-600">
            {t('gettingStarted.empty', { defaultValue: 'No tours yet.' })}
          </p>
        ) : (
          <>
            {essentials.length > 0 && (
              <section className="mt-8">
                <h2 className="text-sm font-bold text-slate-900">
                  {t('gettingStarted.essentials', {
                    defaultValue: 'Essentials',
                  })}
                </h2>
                <ul className="mt-1 divide-y divide-slate-200 border-y border-slate-200">
                  {essentials.map((tour) => (
                    <TourRow
                      key={tour.itemId}
                      tour={tour}
                      canRun={canRun}
                      onStart={startTour}
                    />
                  ))}
                </ul>
              </section>
            )}
            {nextSteps.length > 0 && (
              <section className="mt-8">
                <h2 className="text-sm font-bold text-slate-900">
                  {t('gettingStarted.nextSteps', {
                    defaultValue: 'Next steps',
                  })}
                </h2>
                <ul className="mt-1 divide-y divide-slate-200 border-y border-slate-200">
                  {nextSteps.map((tour) => (
                    <TourRow
                      key={tour.itemId}
                      tour={tour}
                      canRun={canRun}
                      onStart={startTour}
                    />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {isAdmin === true && (
          <footer className="mt-8 flex flex-wrap items-center gap-2">
            <CopyPageLinkButton />
            <Button
              {...tourAttr('getting-started.restart')}
              type="button"
              onClick={() => void restart()}
              variant="quiet"
              textCase="sentence"
              className="min-h-11"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              {t('gettingStarted.restart', {
                defaultValue: 'Restart Getting Started',
              })}
            </Button>
          </footer>
        )}
      </div>
    </FullPageDialog>
  );
};
