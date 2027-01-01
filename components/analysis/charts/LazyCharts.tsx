import React, { Suspense } from 'react';
import type {
  ScoreHistogramProps,
  ScoreTrendChartProps,
} from './rechartsCharts';
import { lazyNamed } from '@/utils/lazyNamed';

const LazyHistogram = lazyNamed(
  () => import('./rechartsCharts'),
  'ScoreHistogramImpl'
);
const LazyTrend = lazyNamed(
  () => import('./rechartsCharts'),
  'ScoreTrendChartImpl'
);

const Placeholder: React.FC<{ height: number }> = ({ height }) => (
  <div aria-hidden style={{ height }} className="rounded-lg bg-slate-50" />
);

export const ScoreHistogram: React.FC<ScoreHistogramProps> = (props) => (
  <Suspense fallback={<Placeholder height={props.height ?? 180} />}>
    <LazyHistogram {...props} />
  </Suspense>
);

export const ScoreTrendChart: React.FC<ScoreTrendChartProps> = (props) => (
  <Suspense fallback={<Placeholder height={props.height ?? 200} />}>
    <LazyTrend {...props} />
  </Suspense>
);
