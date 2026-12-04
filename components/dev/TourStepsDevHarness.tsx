// The Steps view on seeded tours with drawn pictures, for screenshots. Dev builds only; reads nothing from any backend.
import React, { useEffect, useMemo, useState } from 'react';
import { StepsView, type StepsMode } from '@/components/tours/steps/StepsView';
import { StepsWalkthrough } from '@/components/tours/steps/StepsWalkthrough';
import { stepsFromLiveTour } from '@/components/tours/steps/liveSteps';
import {
  stepsFromWebTour,
  type StepPictures,
} from '@/components/tours/steps/stepsModel';
import { useStepsLabels } from '@/components/tours/steps/useStepsLabels';
import { renderStepText } from '@/components/widgets/GuidedLearning/utils/richText';
import {
  CROSS,
  LIVE,
  WEB,
  blobToDataUrl,
  draw,
  liveSet,
  many,
  stepId,
  webTour,
} from './tourStepsDevFixtures';

const param = (name: string) =>
  new URLSearchParams(window.location.search).get(name);

export const TourStepsDevHarness: React.FC = () => {
  const kind = param('kind') === 'live' ? 'live' : 'web';
  const state = param('state') ?? 'normal';
  const mode: StepsMode = param('mode') === 'walk' ? 'walkthrough' : 'steps';
  const crowded = param('many') === '1';
  const cross = param('cross') === '1';
  const labels = useStepsLabels();
  const fixtures = useMemo(() => {
    const base = kind === 'web' ? (cross ? CROSS : WEB) : LIVE;
    return crowded ? many(base) : base;
  }, [kind, crowded, cross]);
  const [urls, setUrls] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      fixtures.map(async (f, i): Promise<[string, string]> => [
        stepId(kind, i),
        await blobToDataUrl(await draw(kind, f)),
      ])
    ).then((entries) => {
      if (!cancelled) setUrls(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
  }, [fixtures, kind]);

  const view = useMemo(() => {
    if (kind === 'web') {
      const steps = stepsFromWebTour(webTour(fixtures));
      return { steps, text: undefined };
    }
    return {
      steps: stepsFromLiveTour(liveSet(fixtures, urls ?? {})).steps,
      text: renderStepText,
    };
  }, [kind, fixtures, urls]);

  const pictures = useMemo<StepPictures>(() => {
    const out: Record<string, StepPictures[string]> = {};
    view.steps.forEach((s, i) => {
      if (!s.picture) return;
      const f = fixtures[i];
      const src = urls?.[s.id];
      out[s.id] =
        state === 'loading' || !src
          ? { status: 'loading' }
          : f.broken || state === 'failed'
            ? { status: 'failed' }
            : { status: 'ready', src };
    });
    return out;
  }, [view, fixtures, urls, state]);

  const steps =
    state === 'empty' || state === 'loading-steps' ? [] : view.steps;
  return (
    <main className="h-screen [height:100dvh] overflow-y-auto bg-white px-4 py-10 pb-16">
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {kind === 'web' ? 'Web tour' : 'Live tour'}
        </p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">
          {kind === 'web'
            ? cross
              ? 'Add a Gemini skill to Claude'
              : 'Post materials to a course'
            : 'Run a timer'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {kind === 'web' && !cross ? 'On learning.example.org · ' : ''}
          {steps.length} steps
        </p>
        <div className="mt-8">
          <StepsView
            key={`${kind}-${mode}-${crowded}-${cross}`}
            steps={steps}
            pictures={pictures}
            labels={labels}
            loading={state === 'loading-steps'}
            walkthrough={StepsWalkthrough}
            initialMode={mode}
            renderText={view.text}
            print={{
              title:
                kind === 'web' ? 'Post materials to a course' : 'Run a timer',
            }}
          />
        </div>
      </div>
    </main>
  );
};
