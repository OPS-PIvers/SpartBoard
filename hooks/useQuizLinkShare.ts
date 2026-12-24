import type {
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizWidgetKind,
} from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import type { QuizSessionOptions } from '@/hooks/useQuizSession';
import { quizHasBankSlots, resolveQuizAssignment } from '@/utils/questionBanks';
import { DEFAULT_TAB_AWAY_LIMIT_SECONDS } from '@/utils/tabAwayLimit';
import { copyLinkWithToast } from '@/hooks/useCopyShortLink';

const VIEW_ONLY_SESSION_OPTIONS: Required<
  Omit<
    QuizSessionOptions,
    'boardRankLimit' | 'focusLevel' | 'requireSchoolProfile'
  >
> = {
  tabWarningsEnabled: false,
  tabWarningThreshold: 'off',
  tabAwayLimitSeconds: DEFAULT_TAB_AWAY_LIMIT_SECONDS,
  tabAwayAutoSubmit: false,
  readAloudAll: false,
  blockCopyPaste: false,
  blockPrint: false,
  allowStimulusQuotes: false,
  showResultToStudent: false,
  showCorrectAnswerToStudent: false,
  showCorrectOnBoard: false,
  showLearningTargets: false,
  showExplanations: false,
  speedBonusEnabled: false,
  streakBonusEnabled: false,
  showPodiumBetweenQuestions: false,
  soundEffectsEnabled: false,
  handRaiseEnabled: false,
  showScoreOnSubmit: false,
  showRightWrongOnSubmit: false,
  showPreviousAnswers: false,
  showPreviousVerdicts: false,
  allowPreviousAnswerCopy: false,
  resultsProtection: null,
  timeLimitMinutes: null,
  shuffleQuestions: false,
  shuffleAnswerOptions: false,
};

interface UseQuizLinkShareArgs {
  quizzes: QuizMetadata[];
  addToast: DashboardContextValue['addToast'];
  shareQuiz: UseQuizResult['shareQuiz'];
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  loadQuizQuietly: (meta: QuizMetadata) => Promise<QuizData | null>;
  createAssignment: UseQuizAssignmentsResult['createAssignment'];
  shareAssignment: UseQuizAssignmentsResult['shareAssignment'];
  kindTag: { widgetKind: QuizWidgetKind };
}

export const useQuizLinkShare = ({
  quizzes,
  addToast,
  shareQuiz,
  loadBankContentsForQuiz,
  loadQuizQuietly,
  createAssignment,
  shareAssignment,
  kindTag,
}: UseQuizLinkShareArgs) => {
  const onShare = async (meta: QuizMetadata) => {
    let url: string;
    try {
      url = await shareQuiz(meta, loadBankContentsForQuiz);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Share failed', 'error');
      return;
    }
    await copyLinkWithToast(url, addToast, {
      success: 'Share link copied to clipboard!',
      failure: `Share link: ${url}`,
      failureType: 'info',
    });
  };

  const onCreateViewOnlyShare = async (meta: QuizMetadata) => {
    const data = await loadQuizQuietly(meta);
    if (!data) {
      throw new Error('Failed to load quiz data');
    }
    let viewQuestions = data.questions;
    let viewStimuli = data.stimuli;
    if (quizHasBankSlots(data)) {
      const contents = await loadBankContentsForQuiz(data);
      const resolved = resolveQuizAssignment(data, contents);
      viewQuestions = resolved.questions;
      viewStimuli = resolved.stimuli;
    }
    const { code } = await createAssignment(
      {
        id: meta.id,
        title: meta.title,
        driveFileId: meta.driveFileId,
        questions: viewQuestions,
        ...(viewStimuli ? { stimuli: viewStimuli } : {}),
        ...(data.language ? { language: data.language } : {}),
      },
      {
        sessionMode: 'student',
        sessionOptions: VIEW_ONLY_SESSION_OPTIONS,
        attemptLimit: null,
      },
      { ...kindTag, initialStatus: 'active', mode: 'view-only' }
    );
    return `${window.location.origin}/quiz?code=${encodeURIComponent(code)}`;
  };

  const onArchiveShare = async (a: QuizAssignment) => {
    const meta = quizzes.find((q) => q.id === a.quizId);
    if (!meta) {
      addToast('Quiz no longer in library — cannot share assignment.', 'error');
      return;
    }
    try {
      const data = await loadQuizQuietly(meta);
      if (!data) return;
      const url = await shareAssignment(
        a.id,
        data,
        loadBankContentsForQuiz,
        meta.districtOrigin
      );
      await copyLinkWithToast(url, addToast, {
        success: 'Assignment share link copied!',
        failure: `Assignment share link: ${url}`,
        failureType: 'info',
      });
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Share failed', 'error');
    }
  };

  return { onShare, onCreateViewOnlyShare, onArchiveShare };
};
