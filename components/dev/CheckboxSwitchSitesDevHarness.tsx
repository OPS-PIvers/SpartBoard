// DEV-only: the sites moved onto Checkbox, Toggle and ToggleRow, on one page at /checkbox-switch-sites-dev.
import React, { useState } from 'react';
import { ReadAloudControls } from '@/components/quiz/readAloud/ReadAloudToolbar';
import type { QuizReadAloudController } from '@/components/quiz/readAloud/useQuizReadAloud';
import { ResultsProtectionFieldset } from '@/components/common/library/ResultsProtectionFieldset';
import { QuizSettingsScreen } from '@/components/widgets/QuizWidget/components/monitor/QuizSettingsScreen';
import { RubricGradingSettings } from '@/components/widgets/QuizWidget/components/RubricGradingSettings';
import { StudioWelcomeCard } from '@/components/widgets/GuidedLearning/components/studio/StudioWelcomeCard';
import type { QuizConfig, QuizSession, ResultsProtection } from '@/types';

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
      {title}
    </h2>
    {children}
  </section>
);

const noop = () => undefined;

export const CheckboxSwitchSitesDevHarness: React.FC = () => {
  const [protection, setProtection] = useState<ResultsProtection>({
    watermarkEnabled: true,
    tabWarningEnabled: false,
    tabWarningThreshold: 3,
  });
  const [auto, setAuto] = useState(true);
  const [config, setConfig] = useState<Partial<QuizConfig>>({});
  const [welcome, setWelcome] = useState(true);
  const [advance, setAdvance] = useState(true);
  const [openNext, setOpenNext] = useState(false);
  const [order, setOrder] = useState<'high-first' | 'low-first'>('high-first');
  const controller = {
    enabled: true,
    playingPart: null,
    loadingPart: null,
    highlightedPart: null,
    error: null,
    play: noop,
    stop: noop,
    rate: 1,
    cycleRate: noop,
    auto,
    setAuto,
    choicePart: () => null,
    items: {},
    statusOf: () => 'idle',
    readQuestion: noop,
    readingQuestion: false,
    chunkIndex: null,
    stimulusText: () => undefined,
  } as unknown as QuizReadAloudController;

  return (
    <div className="h-screen h-dvh overflow-auto bg-slate-100 p-6 pb-24 font-sans">
      <div className="mx-auto grid max-w-4xl grid-cols-2 gap-4">
        <Panel title="Results protection (Checkbox with description)">
          <ResultsProtectionFieldset
            value={protection}
            onChange={setProtection}
          />
        </Panel>
        <Panel title="Student read aloud (Toggle with label)">
          <div className="flex flex-wrap items-center gap-2">
            <ReadAloudControls controller={controller} />
          </div>
        </Panel>
        <Panel title="Quiz monitor settings (scaled Toggle)">
          <div
            className="h-72 w-80 overflow-auto bg-slate-50 p-2"
            style={{ containerType: 'size' }}
          >
            <QuizSettingsScreen
              session={{} as QuizSession}
              config={config as QuizConfig}
              hideLiveScoreboard
              hasNames
              onUpdateSession={noop}
              onUpdateConfig={(u) => setConfig((c) => ({ ...c, ...u }))}
            />
          </div>
        </Panel>
        <Panel title="Rubric settings menu (ToggleRow, click the gear)">
          <div className="flex h-72 justify-end">
            <RubricGradingSettings
              order={order}
              onOrderChange={setOrder}
              autoAdvance={advance}
              onAutoAdvanceChange={setAdvance}
              openNext={openNext}
              onOpenNextChange={setOpenNext}
            />
          </div>
        </Panel>
        <Panel title="Guided Learning welcome card (small Toggle)">
          <div className="w-40 bg-slate-100 p-2">
            <StudioWelcomeCard
              enabled={welcome}
              imageUrl=""
              selected={false}
              onSelect={noop}
              onEnabledChange={setWelcome}
            />
          </div>
        </Panel>
      </div>
    </div>
  );
};
