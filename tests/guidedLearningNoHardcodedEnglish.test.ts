import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILES = [
  'components/guidedLearning/GuidedLearningStudentApp.tsx',
  'components/guidedLearning/GuidedLearningClosedScreen.tsx',
  'components/guidedLearning/GuidedLearningStudentScreens.tsx',
  'components/student/StudentScreenShell.tsx',
  'components/student/StudentPeriodScreens.tsx',
  'components/student/StudentPeriodPausedOverlay.tsx',
  'components/student/StudentPinJoinCard.tsx',
  'components/widgets/GuidedLearning/components/GuidedLearningPlayer.tsx',
  'components/widgets/GuidedLearning/components/GuidedLearningStage.tsx',
  'components/widgets/GuidedLearning/components/interactions/AudioInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/BannerInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/QuestionInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/SpotlightInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/TextPopoverInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/TooltipInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/VideoInteraction.tsx',
  'components/widgets/GuidedLearning/components/player/FooterOverflow.tsx',
  'components/widgets/GuidedLearning/components/player/ResumePrompt.tsx',
  'components/widgets/GuidedLearning/components/player/SpeedControl.tsx',
  'components/widgets/GuidedLearning/components/player/StepOutline.tsx',
  'components/widgets/GuidedLearning/components/player/WatchScrubber.tsx',
];

const LIGHT_SURFACE_FILES = new Set([
  'components/guidedLearning/GuidedLearningClosedScreen.tsx',
  'components/student/StudentScreenShell.tsx',
  'components/student/StudentPeriodScreens.tsx',
  'components/student/StudentPinJoinCard.tsx',
  'components/guidedLearning/GuidedLearningStudentScreens.tsx',
  'components/widgets/GuidedLearning/components/interactions/AudioInteraction.tsx',
  'components/widgets/GuidedLearning/components/interactions/QuestionInteraction.tsx',
  'components/widgets/GuidedLearning/components/player/FooterOverflow.tsx',
  'components/widgets/GuidedLearning/components/player/ResumePrompt.tsx',
  'components/widgets/GuidedLearning/components/player/SpeedControl.tsx',
  'components/widgets/GuidedLearning/components/player/StepOutline.tsx',
  'components/widgets/GuidedLearning/components/player/WatchScrubber.tsx',
]);
const DARK_SURFACE_FILES = FILES.filter((f) => !LIGHT_SURFACE_FILES.has(f));

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function hardcodedEnglish(src: string): string[] {
  const code = stripComments(src);
  const hits: string[] = [];
  const patterns = [
    /(?<![=\-\s])>\s*([A-Za-z][^<>{}\n]*[A-Za-z.!?:])\s*</g,
    /^\s+([A-Z][a-z']+(?: [A-Za-z'.,!?:]+)+)\s*$/gm,
    /\b(?:aria-label|title|placeholder|alt|label|message)="([^"]*[A-Za-z]{2,}[^"]*)"/g,
    /'([A-Z][a-z']*(?: [A-Za-z'.,!?:…-]+)+)'/g,
    /"([A-Z][a-z']*(?: [A-Za-z'.,!?:…-]+)+)"/g,
    /`([A-Z][a-z]+ [^`]*)`/g,
    /`[^`a-z-]*\$\{[^}]+\}\s+([a-z]{3,})`/g,
    /(?:\?\?|\?|:)\s*'([A-Z][a-z]+)'/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) hits.push(m[1].trim());
  }
  return hits;
}

describe('Guided Learning player and student app strings', () => {
  it.each(FILES)('%s has no hard-coded English', (file) => {
    const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
    expect(hardcodedEnglish(src)).toEqual([]);
  });

  it.each(DARK_SURFACE_FILES)(
    '%s has no slate-400/500 text on its dark surfaces',
    (file) => {
      const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
      expect(src.match(/\btext-slate-(?:400|500|600)\b/g) ?? []).toEqual([]);
    }
  );

  it('catches the kinds of string the check is for', () => {
    expect(
      new Set(
        hardcodedEnglish(
          [
            '<p>Answer recorded</p>',
            '<button aria-label="Close player" />',
            'setSeatError("Couldn\'t join your class.");',
            "{step.label ?? 'Audio'}",
            '<p>',
            '  Keep this tab open',
            '</p>',
            '`Step ${n}`',
            '` · ${count} steps`',
          ].join('\n')
        )
      )
    ).toEqual(
      new Set([
        'Answer recorded',
        'Keep this tab open',
        'Close player',
        "Couldn't join your class.",
        'Step ${n}',
        'Audio',
        'steps',
      ])
    );
  });
});
