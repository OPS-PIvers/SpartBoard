// `/section-labels-dev?site=…`: the real sites that use SectionLabel, for before and after screenshots.
import React from 'react';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { MetaItem, MetaSelect } from '@/components/common/MetaField';
import { WritingRecordView } from '@/components/common/WritingRecord';
import { StationEditor } from '@/components/widgets/Stations/components/StationEditor';
import { RemoteEmbedControl } from '@/components/remote/controls/RemoteEmbedControl';
import { PictureUploadPage } from '@/components/claudeConnector/PictureUploadPage';
import { SubmitReportModal } from '@/components/widgets/LunchCount/SubmitReportModal';
import { AuthProvider } from '@/context/AuthContext';
import type { WidgetData } from '@/types';
import { buildWritingRecordSample } from './writingRecordSample';

const SAMPLE = buildWritingRecordSample();

const STATION = {
  id: 's1',
  title: 'Reading corner',
  description: 'Read quietly and write one question.',
  maxStudents: 4,
  iconName: 'BookOpen',
  color: '#10b981',
  order: 0,
};

const EMBED = { id: 'w1', type: 'embed', maximized: false } as WidgetData;

const Gallery: React.FC = () => (
  <div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-white p-6">
    {(
      [
        ['xxs / bold / muted', {}],
        ['xxs / black / faint', { weight: 'black', tone: 'faint' }],
        ['xs / bold / muted / wider', { size: 'xs', tracking: 'wider' }],
        [
          'xs / semibold / wide',
          { size: 'xs', weight: 'semibold', tracking: 'wide' },
        ],
        [
          'sm / black / strong',
          { size: 'sm', weight: 'black', tone: 'strong' },
        ],
        ['xs / brand', { size: 'xs', tone: 'brand' }],
        ['xs / success', { size: 'xs', tone: 'success' }],
        ['xs / warn', { size: 'xs', tone: 'warn' }],
        ['xs / danger', { size: 'xs', tone: 'danger' }],
      ] as const
    ).map(([text, props]) => (
      <SectionLabel key={text} as="span" space="none" {...props}>
        {text}
      </SectionLabel>
    ))}
    <div className="rounded-lg bg-slate-800 p-3">
      <SectionLabel as="span" size="xs" tone="onDark" space="none">
        xs / on dark
      </SectionLabel>
    </div>
    <SettingsLabel as="span">Settings label</SettingsLabel>
  </div>
);

const Meta: React.FC = () => (
  <div className="mx-auto max-w-md space-y-1 rounded-2xl bg-white p-6">
    <MetaItem label="DOK" htmlFor="dok">
      <MetaSelect
        id="dok"
        value="2"
        options={[
          { value: '', label: 'None' },
          { value: '2', label: '2' },
        ]}
        onChange={() => undefined}
      />
    </MetaItem>
    <MetaItem label="Learning targets" htmlFor="lt">
      <span className="text-sm text-slate-800">8P.3.1.1.3</span>
    </MetaItem>
  </div>
);

const SITES: Record<string, () => React.ReactElement> = {
  gallery: () => <Gallery />,
  meta: () => <Meta />,
  station: () => (
    <div className="mx-auto max-w-md">
      <StationEditor
        station={STATION}
        index={0}
        total={1}
        onChange={() => undefined}
        onDelete={() => undefined}
        onMoveUp={() => undefined}
        onMoveDown={() => undefined}
      />
    </div>
  ),
  writing: () => (
    <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6">
      <WritingRecordView
        chunks={SAMPLE.chunks}
        facts={{ summary: SAMPLE.summary }}
      />
    </div>
  ),
  remote: () => (
    <div className="mx-auto h-[560px] max-w-sm bg-slate-900">
      <RemoteEmbedControl widget={EMBED} updateWidget={() => undefined} />
    </div>
  ),
  picture: () => <PictureUploadPage />,
  lunch: () => (
    <SubmitReportModal
      isOpen
      onClose={() => undefined}
      onSubmit={() => Promise.resolve()}
      isSubmitting={false}
      data={{
        date: 'Dec 8, 2026',
        staffName: 'J. Smith',
        hotLunch: 14,
        bentoBox: 6,
        hotLunchName: 'Cheese pizza',
        bentoBoxName: 'Bento box',
        schoolSite: 'schumann-elementary',
        lunchTime: '11:30',
        gradeLabel: 'GR3',
        submissionLabel: '11:30 - GR3 - J. Smith',
      }}
    />
  ),
};

export const SectionLabelDevHarness: React.FC = () => {
  const asked = new URLSearchParams(window.location.search).get('site');
  const site = Object.keys(SITES).find((key) => key === asked) ?? 'gallery';
  const render = Object.hasOwn(SITES, site) ? SITES[site] : undefined;
  return (
    <AuthProvider>
      <div className="min-h-screen bg-slate-100 p-8">
        {typeof render === 'function' ? render() : SITES.gallery()}
      </div>
    </AuthProvider>
  );
};
