// Named stimulus tabs in the panel beside a question (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M11–M14); every tab stays mounted so a PDF or calculator keeps its place.
import { SegmentedControl } from '@/components/common/SegmentedControl';
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { QuizStimulus } from '@/types';
import { activeStimulusTab, stimulusTabLabels } from '@/utils/quizStimulusTabs';
import { tourFieldAttr } from '@/config/tourAnchors';

export const StimulusTabsPanel: React.FC<{
  stimuli: QuizStimulus[];
  light: boolean;
  renderStimulus: (s: QuizStimulus) => React.ReactNode;
}> = ({ stimuli, light, renderStimulus }) => {
  const { t } = useTranslation();
  const [chosen, setChosen] = React.useState<string | null>(null);
  const active = activeStimulusTab(stimuli, chosen);
  const labels = stimulusTabLabels(stimuli, {
    calculator: t('quizStimulusTabs.calculator', 'Calculator'),
    numbered: (n) => t('quizStimulusTabs.numbered', 'Tab {{n}}', { n }),
  });
  const baseId = React.useId();

  if (stimuli.length < 2) {
    return (
      <>
        {stimuli.map((s) => (
          <div key={s.id} className="flex-1 min-h-[280px] flex flex-col">
            {renderStimulus(s)}
          </div>
        ))}
      </>
    );
  }

  return (
    <div
      className="flex-1 min-h-[280px] flex flex-col"
      // Stacked on a phone, a picture also leaves room for the tab row.
      style={{
        ['--stimulus-img-max' as string]: 'max(10rem, calc(45vh - 8rem))',
      }}
    >
      <SegmentedControl
        scrollable
        size="touch"
        tone={light ? 'light' : 'dark'}
        className="self-start"
        ariaLabel={t('quizStimulusTabs.sources', 'Sources')}
        value={active ?? stimuli[0].id}
        onChange={setChosen}
        tabId={(id) => `${baseId}-tab-${stimuli.findIndex((s) => s.id === id)}`}
        panelId={(id) =>
          `${baseId}-panel-${stimuli.findIndex((s) => s.id === id)}`
        }
        options={stimuli.map((s, i) => ({
          value: s.id,
          label: labels[i],
          anchor: tourFieldAttr(
            'student.quiz.source-tab',
            'quiz-student',
            `row-${i + 1}`
          ),
        }))}
      />
      {stimuli.map((s, i) => (
        <div
          key={s.id}
          role="tabpanel"
          id={`${baseId}-panel-${i}`}
          aria-labelledby={`${baseId}-tab-${i}`}
          hidden={s.id !== active}
          className={s.id === active ? 'flex-1 min-h-0 flex flex-col pt-3' : ''}
        >
          {renderStimulus(s)}
        </div>
      ))}
    </div>
  );
};
