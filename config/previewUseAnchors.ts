import type { GlobalFeature } from '@/types';
import type { TourAnchorId } from './tourAnchors';

type AnchorPrefix = `${string}*`;

export const PREVIEW_USE_ANCHORS: Partial<
  Record<GlobalFeature, readonly (TourAnchorId | AnchorPrefix)[]>
> = {
  analysis: ['sidebar.analysis'],
  'assignment-passwords': ['assign-password.toggle'],
  'course-agenda': ['agenda.*', 'classes.agenda-*'],
  'dice-modes': ['dice.roll'],
  'document-camera-pro': ['webcam.freeze', 'webcam.draw', 'webcam.compare'],
  'embed-reload': ['embed.reload'],
  'flashcards-speak': ['flashcards-speak.show', 'flashcards.present-speak-*'],
  'google-tasks-sync': ['connected-apps.google-tasks-sync'],
  gradebook: ['sidebar.gradebook'],
  'group-reminders': ['group-wizard.add-alert'],
  'library-copy-links': [
    'video-activity.card-share',
    'video-activity.card-share-link',
    'flashcards.card-share-copy',
  ],
  'question-bank-links': [
    'quiz-banks.card-share',
    'quiz-banks.card-share-link',
  ],
  'library-page': ['sidebar.library'],
  'mini-app-delete-attempt': ['assignment-monitor.student-delete-attempt-pick'],
  'need-do-put-then-redesign': ['need-do-put-then.*'],
  'noise-meter-pro': ['sound.restart-goal', 'sound.summary'],
  'paper-image-markup': ['quiz-grading.markup-*'],
  'plc-docs-toolbar': ['plc-notes.toolbar-*'],
  'plc-tag-questions': ['teams.targets.question'],
  'plc-meeting-ai-notes': ['plc-notes.request-notes', 'plc-notes.review-*'],
  'professional-learning': ['sidebar.professional-learning'],
  'prompt-live-italic': ['quiz-editor.prompt-italic'],
  'quiz-import-versions-plain': ['quiz-import.versions-*'],
  'quiz-read-aloud': ['assign-mods.read-aloud', 'override-row.read-aloud'],
  'quiz-section-scoring': ['quiz-editor.section-scoring'],
  'quiz-skip-students': ['assign-mods.skip-done'],
  'quiz-stimulus-quotes': ['quiz-editor.passage-quote-add'],
  'quiz-time-limit': ['assign-quiz-time.toggle'],
  'quiz-translation': ['assign-mods.generate-translation'],
  'results-fullscreen': ['assign-results-protection.fullscreen'],
  'schoology-quiz-import': ['quiz-import.schoology-save'],
  'starter-board': ['starter-board.start'],
  'student-discourse': ['talking-tool.*'],
  'student-let-in': [
    'quiz-monitor.student-let-in',
    'video-activity.monitor-let-in',
  ],
  'support-notes': ['caseload.note-save', 'student-supports.note-save'],
  'support-staff': ['sidebar.caseload', 'support-staff.save'],
  'support-staff-run': ['caseload.run-start'],
  'universal-import': ['import-screen.*'],
  'video-activity-live': ['video-activity.live-start'],
  'web-tours': ['help-center.web-tours-link'],
  'whiteboard-pro': [
    'drawing.zoom-in',
    'drawing.zoom-out',
    'drawing.hand',
    'drawing.sticky-colors',
    'drawing.highlighter-colors',
    'drawing.shape-dashed',
    'drawing.arrow-both-ends',
    'drawing.duplicate',
  ],
  'widget-links': ['link-dialog.save'],
};

export const anchorMatches = (pattern: string, anchor: string): boolean =>
  pattern.endsWith('*')
    ? anchor.startsWith(pattern.slice(0, -1))
    : pattern === anchor;

const entries = Object.entries(PREVIEW_USE_ANCHORS) as [
  GlobalFeature,
  readonly string[],
][];

export const previewsUsedByAnchor = (anchor: string): GlobalFeature[] =>
  entries
    .filter(([, patterns]) => patterns.some((p) => anchorMatches(p, anchor)))
    .map(([id]) => id);

export const PREVIEW_USE_TRACKED: ReadonlySet<GlobalFeature> =
  new Set<GlobalFeature>([
    'quiz-live-view',
    'clock-analog-face',
    'mini-app-ai-graded',
    ...entries.map(([id]) => id),
  ]);
