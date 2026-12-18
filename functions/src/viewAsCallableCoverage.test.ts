import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it, expect } from 'vitest';

// mixed: one read guard and one write guard, picked per action.
type Mode = 'read' | 'write' | 'outward' | 'session' | 'mixed';

// Reviewed View as mode per callable (docs/plans/shipped/ADMIN_VIEW_AS.md D7, D14); a new onCall needs a row here.
const CALLABLE_MODES: Record<string, Mode> = {
  // Reads only: a read-only View as tab may call these.
  checkUrlCompatibility: 'read',
  fetchExternalProxy: 'read',
  fetchImportImage: 'read',
  fetchImportPageV1: 'read',
  fetchLinkPreview: 'read',
  focusOpenV1: 'read',
  getActiveStudentsV1: 'read',
  findSupportStaffStudentsV1: 'read',
  suggestSupportStaffCaseloadV1: 'read',
  listSupportStaffCaseloadV1: 'read',
  listSupportStaffRequestsV1: 'read',
  getSupportAccommodationsV1: 'read',
  getAiProviderStatusV1: 'read',
  getAssignmentPseudonymV1: 'read',
  getClassLinkRosterV1: 'read',
  refreshMyClassesV1: 'read',
  getGoogleTasksSyncStatusV1: 'read',
  getMyQuizAttemptsV1: 'read',
  getMyPreviousAnswersV1: 'read',
  getGradebookRosterV1: 'read',
  getCaseloadV1: 'read',
  getCaseloadStudentV1: 'read',
  getCaseloadWorkV1: 'read',
  getSupportStaffStatusV1: 'read',
  listSupportNotesV1: 'read',
  getSupportNotesUnreadV1: 'read',
  getSupportNotesLatestV1: 'read',
  getCaseloadLiveV1: 'read',
  getCaseloadNowV1: 'read',
  getCaseloadPaperCopyV1: 'read',
  getOrgUserActivity: 'read',
  getPaperWrittenCropV1: 'read',
  getPaperPageV1: 'read',
  getPseudonymsForAssignmentV1: 'read',
  getQuizArtifactPlaybackUrl: 'read',
  getStudentClassDirectoryV1: 'read',
  getMyStudentVersionsV1: 'read',
  listStudentVersionsV1: 'read',
  getStudentVersionQuestionsV1: 'read',
  listSupportStaffV1: 'read',
  suggestSupportStaffStudentsV1: 'read',
  listSupportStaffLogV1: 'read',
  reportStudentLoadIssueV1: 'read',
  reportTransactionFailureV1: 'read',
  recordPreviewUseV1: 'read',
  recordTourPromptsV1: 'read',
  getPreviewUsageV1: 'read',
  getTeammatePrintContextV1: 'read',
  getViewAsDriveTokenV1: 'read',
  listQuizMediaForOrgAdmin: 'read',
  loadSubShareFilesV1: 'read',
  listSpeakWordsToCheckV1: 'read',
  lookupSpeakReferencesV1: 'read',
  hearSpeakIpaV1: 'read',
  ltiResolveNamesForAssignmentV1: 'read',
  ltiSuggestClassLinkMatchV1: 'read',
  ltiToolColumnCategoriesV1: 'read',
  resolveOrgForUser: 'read',
  tourPublicLinkStartV1: 'read',
  // Writes: need an unlocked View as session.
  addSupportStaffCaseloadV1: 'write',
  setPreviewOptInV1: 'write',
  removeSupportStaffCaseloadV1: 'write',
  respondSupportStaffRequestsV1: 'write',
  setSupportStaffNoticeV1: 'write',
  applyPaperNewerScanV1: 'write',
  removeStudentVersionV1: 'write',
  removeSupportStaffV1: 'write',
  caseloadReopenV1: 'write',
  caseloadUnlockAttemptV1: 'write',
  caseloadPauseAttemptV1: 'write',
  caseloadEndAttemptV1: 'write',
  caseloadAddTimeV1: 'write',
  saveCaseloadPaperCopyV1: 'write',
  caseloadStartAttemptV1: 'write',
  setCaseloadStartHoldV1: 'write',
  startHeldStudentV1: 'write',
  checkStartHoldV1: 'write',
  openWritingV1: 'write',
  takeBackWritingV1: 'write',
  turnInTimedWritingV1: 'write',
  turnInWritingV1: 'write',
  writingPeerReviewV1: 'write',
  checkQuizGameAnswerV1: 'write',
  checkVideoActivityAnswerV1: 'write',
  claimOrganizationInvite: 'write',
  claimPaperResponseV1: 'write',
  releasePaperResponseV1: 'write',
  deleteQuizAttemptV1: 'write',
  claimPollCodeV1: 'write',
  classroomAddonLoginV1: 'write',
  commitProjectGroupsV1: 'write',
  commitRosterPinIndexV1: 'write',
  createBuildingGroupV1: 'write',
  deletePlcRecordingAudioV1: 'write',
  drawQuizBankQuestionsV1: 'write',
  deleteQuizMediaForOrgAdmin: 'write',
  detachPlcSyncLinkage: 'write',
  exchangeGoogleAuthCode: 'write',
  finalizePlcRecordingV1: 'write',
  exchangeSpotifyAuthCode: 'write',
  gradebookDemoV1: 'write',
  importPaperResponsesV1: 'write',
  plcMembershipV1: 'write',
  plcContentWriteV1: 'write',
  plcNotesWriteV1: 'write',
  plcSettingsV1: 'write',
  plcTeamItemsV1: 'write',
  orgAdminV1: 'write',
  paperRewordSyncV1: 'write',
  leaveSyncedQuizGroup: 'write',
  leaveSyncedVideoActivityGroup: 'write',
  linkClassroomCourse: 'write',
  linkLtiCourseV1: 'write',
  ltiLinkSectionByUrlV1: 'write',
  ltiFindSchoologySectionsV1: 'write',
  ltiUnlinkSectionV1: 'write',
  ltiExchange: 'write',
  migratePlcs: 'write',
  mintPollCodeV1: 'write',
  pinLoginV1: 'write',
  pullGoogleTasksStatusV1: 'write',
  rebuildGlBuildingIndexV1: 'write',
  recordFlashcardCheckRatingsV1: 'write',
  refreshGoogleAccessToken: 'write',
  refreshSpotifyAccessToken: 'write',
  releaseGuidedLearningMediaV1: 'write',
  rescoreFlashcardCheckV1: 'write',
  resolveFlashcardFlagV1: 'write',
  resolvePlcMeetingNotesDraftV1: 'write',
  resolvePollCodeV1: 'write',
  saveSharedActivityWallV1: 'write',
  revokeGoogleRefreshToken: 'write',
  revokeMcpGrantV1: 'write',
  revokeSpotifyAuth: 'write',
  scoreQuizOnSubmitV1: 'write',
  setGoogleTasksSyncV1: 'write',
  setPlcNormingFlagV1: 'write',
  studentLoginV1: 'write',
  submitFlashcardCheckV1: 'write',
  submitProjectGroupV1: 'write',
  reopenFlashcardCheckV1: 'write',
  submitMiniAppResultV1: 'write',
  syncBuildingGroupV1: 'write',
  syncConfigFromProdV1: 'write',
  syncMyMaterialsFromProdV1: 'write',
  unlinkClassroomCourse: 'write',
  updatePaperTranscriptV1: 'write',
  setPaperBubbleAnswerV1: 'write',
  // Outward actions (assign, share, invite, AI, export): unlocked and confirmed.
  addSupportStaffV1: 'outward',
  submitLunchCountV1: 'outward',
  archiveQuizMediaArtifact: 'outward',
  archivePaperKeptPagesV1: 'outward',
  saveStudentVersionV1: 'outward',
  chooseStudentVersionV1: 'outward',
  assignToClassroomV1: 'outward',
  controlSubAssignmentV1: 'outward',
  focusAddSiteV1: 'outward',
  focusEndV1: 'outward',
  focusExtendV1: 'outward',
  focusReleaseV1: 'outward',
  focusStartV1: 'outward',
  saveCourseV1: 'outward',
  createClassroomAttachment: 'outward',
  verifyClassroomTeacherV1: 'outward',
  createOrganizationInvites: 'outward',
  ltiCreateToolColumnCategoriesV1: 'outward',
  ltiDeleteToolColumnsV1: 'outward',
  ltiPushToolColumnV1: 'outward',
  createTeammatePaperBatchV1: 'outward',
  deleteOrganizationUser: 'outward',
  draftGuidedLearningStepTextV1: 'outward',
  extractQuizFromDocumentV1: 'outward',
  extractStimulusReadAloudTextV1: 'outward',
  generateGuidedLearning: 'outward',
  generateVideoActivity: 'outward',
  generateWithAI: 'outward',
  importConvertV1: 'outward',
  joinPlcAssignmentSyncGroup: 'outward',
  joinPlcQuizSyncGroup: 'outward',
  joinPlcVideoActivitySyncGroup: 'outward',
  joinSyncedQuizGroup: 'outward',
  joinSyncedVideoActivityGroup: 'outward',
  launchSubAssignmentV1: 'outward',
  ltiPushGradesForAssignmentV1: 'outward',
  ltiSignDeepLinkResponseV1: 'outward',
  mcpAuthorizeV1: 'outward',
  plcGoalCoachV1: 'outward',
  prepareQuizReadAloudV1: 'outward',
  publishMiniAppScoresV1: 'outward',
  publishPaperResultsV1: 'outward',
  pushClassroomFinalGradesForAssignment: 'outward',
  pushClassroomGradesForAssignment: 'outward',
  requestPlcMeetingNotesV1: 'outward',
  resetOrganizationUserPassword: 'outward',
  retryPaperTranscriptionV1: 'outward',
  setAssignmentTargetsV1: 'outward',
  plProgressV1: 'outward',
  plPublishModuleV1: 'outward',
  plModuleReportV1: 'read',
  plPathReportV1: 'read',
  plDistrictReportV1: 'read',
  plEventCodesV1: 'read',
  plGrantAttemptV1: 'read',
  plRemindNotFinishedV1: 'read',
  setQuizPasswordsV1: 'outward',
  setMiniAppStudentResultsV1: 'outward',
  saveSupportAccommodationsV1: 'outward',
  saveSupportNoteV1: 'outward',
  editSupportNoteV1: 'outward',
  deleteSupportNoteV1: 'outward',
  synthesizeGuidedLearningNarrationV1: 'outward',
  synthesizeQuizAudioV1: 'outward',
  transcribePaperBlankV1: 'outward',
  transcribeVideoWithGemini: 'outward',
  translateQuizV1: 'outward',
  translateResponseV1: 'outward',
  transcribeSpeechV1: 'outward',
  tidyDictationV1: 'outward',
  getSpeechToTextAccessV1: 'outward',
  withdrawTeammatePaperBatchV1: 'outward',
  writeWebTourTextV1: 'outward',
  generateHelpDetailsV1: 'outward',
  freshserviceV1: 'outward',
  assignWritingV1: 'outward',
  deleteWritingSessionV1: 'outward',
  endWritingSessionV1: 'outward',
  updateWritingSessionV1: 'outward',
  returnWritingV1: 'outward',
  returnWritingForRevisionV1: 'outward',
  saveWritingFeedbackV1: 'outward',
  setWritingResultsV1: 'outward',
  setWritingPeerReviewV1: 'outward',
  // One read guard for shareHost, one write guard for joins and leaves.
  shareMembershipV1: 'mixed',
  // Preview reads; Merge writes.
  mergeQuizAssignmentsV1: 'mixed',
  // The session callables read the claim themselves.
  startViewAsSessionV1: 'session',
  startViewAsStudentV1: 'session',
  updateViewAsSessionV1: 'session',
  unlockQuizWithPasswordV1: 'write',
  // Refuses every View as token itself; the guard ends a stale one first.
  revertViewAsChangeV1: 'write',
};

const SRC = __dirname;
const EXPORT_RE = /export const (\w+)\s*(?::[^=]+)?=\s*onCall\b/g;
const ONCALL_RE = /\bonCall\s*(?:<[^>]*>)?\s*\(/g;
const GUARD_RE = /assertViewAsAllowed\(\s*\w+\s*(?:,\s*(\{[^}]*\}))?\s*\)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function modeOf(options: string | undefined): Mode | 'unknown' {
  // allowDeactivated only lets sign-in run for a deactivated account; it does not change the View as mode.
  const opts = (options ?? '')
    .replace(/\s/g, '')
    .replace('allowDeactivated:true', '')
    .replace(/,+/g, ',')
    .replace(/^\{,|,\}$/g, (m) => (m === '{,' ? '{' : '}'));
  if (opts === '') return 'write';
  if (opts === '{read:true}') return 'read';
  if (opts === '{outward:true}') return 'outward';
  return 'unknown';
}

function mixedModeOf(modes: (Mode | 'unknown')[]): Mode | 'repeated' {
  const sorted = [...modes].sort().join(',');
  return sorted === 'read,write' ? 'mixed' : 'repeated';
}

interface Found {
  file: string;
  mode: Mode | 'missing' | 'unknown' | 'repeated';
}

function scan(): { callables: Map<string, Found>; strays: string[] } {
  const callables = new Map<string, Found>();
  const strays: string[] = [];
  for (const path of sourceFiles(SRC)) {
    const file = relative(SRC, path);
    const source = stripComments(readFileSync(path, 'utf8'));
    const exports = [...source.matchAll(EXPORT_RE)];
    const total = [...source.matchAll(ONCALL_RE)].length;
    if (total !== exports.length) strays.push(file);
    exports.forEach((match) => {
      const start = match.index ?? 0;
      const next = source.indexOf('\nexport ', start + match[0].length);
      const segment = source.slice(start, next < 0 ? undefined : next);
      const guards = [...segment.matchAll(GUARD_RE)];
      const mode =
        CALLABLE_MODES[match[1]] === 'session'
          ? 'session'
          : guards.length === 0
            ? 'missing'
            : guards.length === 1
              ? modeOf(guards[0][1])
              : mixedModeOf(guards.map((g) => modeOf(g[1])));
      callables.set(match[1], { file, mode });
    });
  }
  return { callables, strays };
}

describe('View as callable guard coverage', () => {
  const { callables, strays } = scan();

  it('finds every onCall as an exported callable', () => {
    expect(strays).toEqual([]);
    expect(callables.size).toBeGreaterThan(80);
  });

  it('guards every callable with its reviewed mode', () => {
    const wrong = [...callables]
      .filter(([name, found]) => found.mode !== CALLABLE_MODES[name])
      .map(
        ([name, found]) =>
          `${found.file} ${name}: source ${found.mode}, expected ${CALLABLE_MODES[name] ?? 'no row'}`
      );
    expect(wrong).toEqual([]);
  });

  it('guards every HTTP handler that accepts a Firebase ID token', () => {
    const unguarded = sourceFiles(SRC)
      .map((path) => [
        relative(SRC, path),
        stripComments(readFileSync(path, 'utf8')),
      ])
      .filter(
        ([, source]) =>
          /\.auth\(\)\s*\.verifyIdToken\(/.test(source) &&
          !/assertViewAsAllowed\(/.test(source)
      )
      .map(([file]) => file);
    expect(unguarded).toEqual([]);
  });

  it('has no rows for callables that no longer exist', () => {
    expect(
      Object.keys(CALLABLE_MODES).filter((n) => !callables.has(n))
    ).toEqual([]);
  });
});
