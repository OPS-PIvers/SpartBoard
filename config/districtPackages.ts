// Which district package (OrgRecord.plan) unlocks each widget and feature; functions/src/districtPackages.ts mirrors it.
import type { GlobalFeature, WidgetType } from '@/types';
import type { Plan } from '@/types/organization';

/** A plan, the AI add-on (on top of Live class), AI on Full only, or the operator district only. */
export type PackageSlot = Plan | 'ai' | 'ai-full' | 'operator';

/** A district's licence: its plan plus whether it bought the AI add-on. */
export interface DistrictPackage {
  plan: Plan;
  aiAddOn: boolean;
}

/** The operator district (Orono) is never package-gated. */
export const OPERATOR_ORG_ID = 'orono';

const PLAN_RANK: Record<Plan, number> = { basic: 0, expanded: 1, full: 2 };

export const isPlan = (value: unknown): value is Plan =>
  value === 'basic' || value === 'expanded' || value === 'full';

/** Package 1 Classroom tools, 2 Live class, 3 Full; see the second-district plan doc. */
export const WIDGET_PACKAGES: Record<WidgetType, PackageSlot> = {
  clock: 'basic',
  'time-tool': 'basic',
  countdown: 'basic',
  traffic: 'basic',
  text: 'basic',
  checklist: 'basic',
  random: 'basic',
  dice: 'basic',
  sound: 'basic',
  soundboard: 'basic',
  drawing: 'basic',
  qr: 'basic',
  url: 'basic',
  embed: 'basic',
  scoreboard: 'basic',
  expectations: 'basic',
  schedule: 'basic',
  'work-symbols': 'basic',
  'blooms-taxonomy': 'basic',
  'blooms-detail': 'basic',
  'need-do-put-then': 'basic',
  breathing: 'basic',
  numberLine: 'basic',
  mathTools: 'basic',
  mathTool: 'basic',
  'reveal-grid': 'basic',
  'syntax-framer': 'basic',
  'concept-web': 'basic',
  'graphic-organizer': 'basic',
  stickers: 'basic',
  sticker: 'basic',
  materials: 'basic',
  'seating-chart': 'basic',
  instructionalRoutines: 'basic',
  routineGuide: 'basic',
  'starter-pack': 'basic',
  'talking-tool': 'basic',
  'blending-board': 'basic',
  stations: 'basic',
  'hotspot-image': 'basic',
  pdf: 'basic',
  smartNotebook: 'basic',
  webcam: 'basic',
  music: 'basic',
  weather: 'basic',
  catalyst: 'basic',
  'catalyst-instruction': 'basic',
  'catalyst-visual': 'basic',
  onboarding: 'basic',
  'ai-responsible-use': 'basic',
  poll: 'expanded',
  'activity-wall': 'expanded',
  nextUp: 'expanded',
  review: 'expanded',
  flashcards: 'expanded',
  quiz: 'expanded',
  'video-activity': 'expanded',
  'guided-learning': 'expanded',
  miniApp: 'expanded',
  classes: 'expanded',
  writing: 'full',
  projects: 'full',
  focus: 'full',
  agenda: 'full',
  'custom-widget': 'full',
  'first-5': 'full',
  recessGear: 'full',
  calendar: 'operator',
  lunchCount: 'operator',
  'car-rider-pro': 'operator',
  'specialist-schedule': 'operator',
  'arts-letters-agenda': 'operator',
};

export const FEATURE_PACKAGES: Record<GlobalFeature, PackageSlot> = {
  // Board-only tools and appearance upgrades.
  'dashboard-sharing': 'basic',
  'dashboard-import': 'basic',
  'substitute-sharing': 'basic',
  'district-admins': 'basic',
  'share-link-tracking': 'basic',
  'share-content-safeguards': 'basic',
  'org-admin-writes': 'basic',
  'personal-spotify': 'basic',
  'music-my-songs': 'basic',
  'clock-analog-face': 'basic',
  'embed-reload': 'basic',
  'need-do-put-then-redesign': 'basic',
  'weather-details': 'basic',
  'seating-chart-plans': 'basic',
  'document-camera-pro': 'basic',
  'noise-meter-pro': 'basic',
  'whiteboard-pro': 'basic',
  'checklist-face-edit': 'basic',
  'scoreboard-custom-points': 'basic',
  'routine-guide': 'basic',
  'roster-groups': 'basic',
  'group-reminders': 'basic',
  'group-symbols': 'basic',
  'group-schedules': 'basic',
  'group-settings': 'basic',
  'universal-import': 'basic',
  'import-board-drop': 'basic',
  'import-new-board': 'basic',
  'import-notebook': 'basic',
  'import-pdf': 'basic',
  'import-sticker': 'basic',
  'import-embed': 'basic',
  'import-link': 'basic',
  'import-straight-to-board': 'basic',
  // Students on their own devices.
  'live-session': 'expanded',
  'remote-control': 'expanded',
  'anonymous-join': 'expanded',
  'assignment-modes': 'expanded',
  'staff-audience': 'expanded',
  'district-library': 'expanded',
  'library-page': 'expanded',
  'library-folder-sharing': 'expanded',
  'class-editor-page': 'expanded',
  'class-student-page': 'expanded',
  'speech-to-text': 'expanded',
  'tab-away-timer': 'expanded',
  'quiz-student-view': 'expanded',
  'quiz-live-view': 'expanded',
  'quiz-live-view-nudge': 'expanded',
  'quiz-live-view-nudge-note': 'expanded',
  'quiz-live-view-screenshot': 'expanded',
  'quiz-score-on-submit': 'expanded',
  'quiz-roster-grading': 'expanded',
  'quiz-time-limit': 'expanded',
  'quiz-blank-types': 'expanded',
  'quiz-random-numbers': 'expanded',
  'quiz-keep-option-order': 'expanded',
  'quiz-stimulus-quotes': 'expanded',
  'quiz-passage-tools': 'expanded',
  'quiz-cross-out': 'expanded',
  'quiz-calculator-stimulus': 'expanded',
  'quiz-word-bank': 'expanded',
  'quiz-document-import': 'expanded',
  'quiz-import-versions-plain': 'expanded',
  'choose-all-extra-picks': 'expanded',
  'previous-attempt-answers': 'expanded',
  'video-activity-live': 'expanded',
  'mini-app-results': 'expanded',
  'mini-app-student-results': 'expanded',
  'import-flashcards': 'expanded',
  'import-activity-wall': 'expanded',
  'import-guided-learning': 'expanded',
  'import-video-activity': 'expanded',
  'import-mini-app': 'expanded',
  'assigned-tab': 'expanded',
  'assignment-page': 'expanded',
  'assignments-hub': 'expanded',
  'assigned-student-search': 'expanded',
  'activity-wall-assign': 'expanded',
  'student-attempts-left': 'expanded',
  'assign-manual-close': 'expanded',
  'absent-blocks-assignment': 'expanded',
  'delete-attempt': 'expanded',
  'merge-assignments': 'expanded',
  'quiz-export': 'expanded',
  'assign-live-choice': 'expanded',
  'student-pause': 'expanded',
  'student-live-tours': 'expanded',
  // Grading, recordings, scans, PLCs and the Chrome extension.
  gradebook: 'full',
  analysis: 'full',
  'student-gradebook': 'full',
  'course-agenda': 'full',
  'screen-recording': 'full',
  'quiz-media-response': 'full',
  'quiz-whiteboard-response': 'full',
  'quiz-question-audio': 'full',
  'quiz-teacher-audio-upload': 'full',
  'paper-answer-sheets': 'full',
  'paper-handwritten-responses': 'full',
  'paper-written-hybrid': 'full',
  'paper-reword-sync': 'full',
  'paper-kept-pages': 'full',
  'paper-pages-student-view': 'full',
  'paper-image-markup': 'full',
  'paper-score-bubbles': 'full',
  'paper-rubric-pages': 'full',
  'rubric-score-scaling': 'full',
  'levels-rubric-scale': 'full',
  'grade-from-monitor': 'full',
  'grader-pop-out': 'full',
  'grader-paper-scan': 'full',
  'modification-levels': 'full',
  'writing-peer-review': 'full',
  'writing-student-results': 'full',
  'focus-sessions': 'full',
  'input-signals': 'full',
  'managed-profile-check': 'full',
  'require-school-profile': 'full',
  'import-extension-send': 'full',
  'web-tours': 'full',
  'live-tour-editing-v2': 'full',
  'claude-connector': 'full',
  // The AI add-on.
  'gemini-functions': 'ai',
  'smart-paste': 'ai',
  'smart-poll': 'ai',
  'ai-file-context': 'ai',
  'video-activity-audio-transcription': 'ai',
  'quiz-read-aloud': 'ai',
  'speech-to-text-ai-transcription': 'ai',
  'speech-to-text-tidy-up': 'ai',
  'quiz-translation': 'ai',
  'question-bank-ai': 'ai',
  'quiz-document-ai-reader': 'ai',
  'paper-handwriting-ai': 'ai-full',
  'rubric-ai-import': 'ai-full',
  quiz: 'ai',
  'video-activity-ai': 'ai',
  'guided-learning-ai': 'ai',
  'mini-app-ai': 'ai',
  'drawing-ai': 'ai',
  'webcam-ai': 'ai',
  'flashcards-ai': 'ai',
  'flashcards-speak': 'ai',
  'dashboard-layout': 'ai',
  'magic-layout': 'ai',
  'instructional-routine': 'ai',
  ocr: 'ai',
  'video-import-ai': 'ai',
  'help-center-ai': 'ai',
  'plc-meeting-ai-notes': 'ai-full',
  'plc-goal-coach': 'ai-full',
  // Orono-only for now: Calendar, Tasks, Forms, Classroom and PLC Sheets scopes, Schoology, FreshService, Lunch Count, support staff.
  'google-classroom': 'operator',
  'google-tasks-sync': 'operator',
  'import-google-forms': 'operator',
  'plc-docs-toolbar': 'operator',
  'schoology-quiz-import': 'operator',
  'import-schoology-course': 'operator',
  'freshservice-sync': 'operator',
  'live-tour-freshservice': 'operator',
  'lunch-count-redesign': 'operator',
  'lunch-count-server-send': 'operator',
  'support-staff': 'operator',
  'support-notes': 'operator',
  'support-staff-run': 'operator',
};

/** Whether a package unlocks a slot; a null package is the operator district or a user with no district, never gated here. */
export function packageAllows(
  pkg: DistrictPackage | null,
  slot: PackageSlot | undefined
): boolean {
  if (pkg === null) return true;
  // An id missing from the tables is treated as Full, so a new key never opens to a smaller package.
  const need = slot ?? 'full';
  switch (need) {
    case 'operator':
      return false;
    case 'ai':
      return pkg.aiAddOn && PLAN_RANK[pkg.plan] >= PLAN_RANK.expanded;
    case 'ai-full':
      return pkg.aiAddOn && pkg.plan === 'full';
    default:
      return PLAN_RANK[pkg.plan] >= PLAN_RANK[need];
  }
}

export const packageAllowsWidget = (
  pkg: DistrictPackage | null,
  widgetType: string
): boolean =>
  packageAllows(
    pkg,
    (WIDGET_PACKAGES as Record<string, PackageSlot>)[widgetType]
  );

export const packageAllowsFeature = (
  pkg: DistrictPackage | null,
  featureId: string
): boolean =>
  packageAllows(
    pkg,
    (FEATURE_PACKAGES as Record<string, PackageSlot>)[featureId]
  );

/** A district's package from its org doc; anything unreadable falls back to Classroom tools with no AI. */
export function packageFromOrgDoc(data: unknown): DistrictPackage {
  const doc = (data ?? {}) as { plan?: unknown; aiEnabled?: unknown };
  return {
    plan: isPlan(doc.plan) ? doc.plan : 'basic',
    aiAddOn: doc.aiEnabled === true,
  };
}
