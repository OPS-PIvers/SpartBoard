/**
 * Cloud Functions entrypoint — a THIN BARREL of re-exports (F12).
 *
 * Every Cloud Function lives in its own leaf module; this file only re-exports
 * them so `firebase deploy --only functions` and the test suite see the exact
 * same set of exported identifiers as before the split. Adding a function means
 * adding a leaf module and a re-export line here — NOT editing a 4000-line file.
 *
 * INVARIANT: the set of exported identifiers (and their names) must stay
 * byte-identical, or Firebase would treat renamed/removed exports as deleted
 * deploy targets. A barrel `export { x } from './m'` preserves the deployed
 * function name `x`.
 *
 * `admin.initializeApp()` + `setGlobalOptions()` are NOT called here anymore —
 * each leaf module imports the shared `./functionsInit` side-effect module,
 * which runs them exactly once (guarded on `admin.apps.length`).
 */

// ── ClassLink roster (teacher-side OneRoster import) ───────────────────────
export { getClassLinkRosterV1 } from './classlinkRoster';
export { classlinkRosterSync } from './classlinkRosterSync';
export { refreshMyClassesV1, verifiedClassesFill } from './verifiedClasses';

// ── AI generation (Gemini): quiz / video-activity / guided-learning / etc. ─
// Includes the test-only validator + cache-introspection re-exports the test
// suites import from `./index`.
export {
  generateWithAI,
  generateVideoActivity,
  transcribeVideoWithGemini,
  generateGuidedLearning,
  draftGuidedLearningStepTextV1,
  validateAndBucketVideoQuestions,
  validateAndBucketQuizQuestions,
  __resetGenerateWithAICaches,
  __getCachedAdminStatus,
  __getGeminiModelConfig,
  __resolveCallerIsAdmin,
  __isVerifiedBetaMember,
} from './aiGeneration';
export { getAiProviderStatusV1 } from './aiProviderStatus';

// ── External-content proxy + iframe embeddability check ────────────────────
export { fetchExternalProxy, checkUrlCompatibility } from './embedProxy';
export { fetchLinkPreview } from './linkPreview';
export { fetchImportPageV1 } from './importPageFetch';
export { fetchImportImage } from './fetchImportImage';
export { submitLunchCountV1 } from './lunchCountSubmit';

// ── Activity Wall media → teacher Drive archive (server-driven) + sweep ────
export {
  archiveActivityWallSubmissionOnCreate,
  archiveActivityWallSubmissionOnUpdate,
} from './activityWallArchive';
export { sweepActivityWallArchives } from './sweepActivityWallArchives';

// ── Quiz media response → transcode → teacher Drive archive + straggler sweep ─
export { archiveQuizMediaArtifact } from './quizMediaArchive';
export { sweepStuckQuizArchives } from './sweepStuckQuizArchives';
export { getQuizArtifactPlaybackUrl } from './getQuizArtifactPlaybackUrl';
// Handwritten paper answers: per-page transcription worker, retry and sweeps.
export {
  transcribePaperWrittenPageV1,
  retryPaperTranscriptionV1,
} from './paperTranscriptionWorker';
export {
  sweepPaperTranscriptionJobs,
  sweepPaperWrittenCrops,
} from './paperTranscriptionSweep';
export { archivePaperKeptPagesV1 } from './archivePaperKeptPages';
export {
  getPaperWrittenCropV1,
  getPaperPageV1,
  updatePaperTranscriptV1,
  setPaperBubbleAnswerV1,
  applyPaperNewerScanV1,
  transcribePaperBlankV1,
} from './paperWrittenCallables';

// ── Quiz read-aloud (Cloud Text-to-Speech; docs/plans/shipped/QUIZ_READ_ALOUD.md) ──
export { prepareQuizReadAloudV1, synthesizeQuizAudioV1 } from './quizReadAloud';
export { synthesizeGuidedLearningNarrationV1 } from './guidedLearningNarration';
export { translateQuizV1, translateResponseV1 } from './quizTranslation';
export {
  transcribeSpeechV1,
  tidyDictationV1,
  getSpeechToTextAccessV1,
} from './speechToText';
export { extractStimulusReadAloudTextV1 } from './quizStimulusText';
export { extractQuizFromDocumentV1 } from './quizDocumentExtract';

// ── Org-admin media review & compliance delete (COPPA review-and-delete) ───
export {
  listQuizMediaForOrgAdmin,
  deleteQuizMediaForOrgAdmin,
} from './deleteQuizMediaForOrgAdmin';

// ── Admin analytics HTTP endpoint (snapshot read) ──────────────────────────
export { adminAnalytics } from './adminAnalyticsEndpoint';
export { getActiveStudentsV1 } from './adminActiveStudents';

// ── Guided Learning Storage slide GC (on set delete) ───────────────────────
export {
  gcGuidedLearningMedia,
  gcBuildingGuidedLearningMedia,
  releaseGuidedLearningMediaV1,
} from './gcGuidedLearningMedia';
export { gcGuidedLearningMediaSweep } from './glMediaSweep';
// Guided Learning building-set library index (server-written) + admin backfill.
export {
  glBuildingIndexMirror,
  rebuildGlBuildingIndexV1,
} from './glBuildingIndex';
// Published live-tour snapshots: set deletes and the one-time publish of existing tours.
export { glTourSnapshots } from './glTours';
// Board share item copies: removed when the share ends or a member leaves.
export { sharedBoardItemsCleanup } from './sharedBoardItemsCleanup';
// Web tour drafts: a deleted draft removes its published snapshot and pictures.
export { webTourCleanup } from './webTours';
export { tourAnchorApi } from './tourAnchorApi';
export { tourAnchorBatchTrigger } from './tourAnchorBatchTrigger';
export { tourAnchorSweep } from './tourAnchorSweep';

// ── Student identity (ClassLink-via-Google SSO) + PIN→SSO unification ───────
export {
  studentLoginV1,
  getAssignmentPseudonymV1,
  getStudentClassDirectoryV1,
  getPseudonymsForAssignmentV1,
  commitRosterPinIndexV1,
  pinLoginV1,
} from './studentIdentity';
export {
  claimPaperResponseV1,
  releasePaperResponseV1,
} from './claimPaperResponse';
export { reportStudentLoadIssueV1 } from './studentLoadIssue';
export { reportTransactionFailureV1 } from './transactionFailureReport';
// Student landing v2: whether a student's teacher has the new page.
// Gradebook D8: roster student → stable uid for the gradebook grid.
export { getGradebookRosterV1 } from './gradebook/getGradebookRosterV1';

// ── Projects widget: group import (docs/plans/shipped/PROJECTS_WIDGET.md D8) ───────
export { commitProjectGroupsV1 } from './projectGroups';
export { submitProjectGroupV1 } from './projectSubmit';
// Projects widget: uploads ride the Activity Wall's Storage → Drive path (D20).
export { archiveProjectUploadOnCreate } from './projectUploadArchive';
export { sweepProjectUploadArchives } from './sweepProjectUploadArchives';

// ── Individual assignment targeting (M17): assign-time pseudonym fan-out to
// /student_assignments, plus the deletion triggers that reap those pointers. ─
export { setAssignmentTargetsV1 } from './setAssignmentTargets';
// Professional Learning: the one writer of staff progress.
export { plProgressV1 } from './plProgress';
export { plPublishModuleV1 } from './plSessions';
export { plModuleReportV1, plPathReportV1 } from './plReports';
export { plDistrictReportV1 } from './plDistrict';
export { plEventCodesV1 } from './plEvents';
export { plGrantAttemptV1 } from './plAttempts';
export {
  plAssignedEmails,
  plLearningReminders,
  plRemindNotFinishedV1,
} from './plReminders';
export {
  plFoldQuizSession,
  plFoldVideoSession,
  plFoldGuidedSession,
  plFoldMiniAppSession,
  plFoldFlashcardSession,
  plStaffQuizResponse,
  plStaffVideoResponse,
  plStaffGuidedResponse,
  plStaffMiniAppResponse,
  plStaffFlashcardProgress,
} from './plStaffFold';
// Paper answer sheets: the one server-side writer of scanned responses.
export {
  importPaperResponsesV1,
  publishPaperResultsV1,
} from './importPaperResponses';
// Keeps scanned paper answers matching a teacher's reworded choices.
export { paperRewordSyncV1 } from './paperRewordSync';
export { cleanupPaperRewordLog } from './paperRewordLogCleanup';
// Paper answer sheets, delegated: printing a PLC teammate's stack while they
// are out. The context read is separate from the two writes.
export { getTeammatePrintContextV1 } from './getTeammatePrintContext';
export {
  createTeammatePaperBatchV1,
  withdrawTeammatePaperBatchV1,
} from './createTeammatePaperBatch';
export {
  cleanupQuizAssignmentPointers,
  cleanupVideoActivityAssignmentPointers,
  cleanupGuidedLearningAssignmentPointers,
  cleanupMiniAppAssignmentPointers,
  cleanupFlashcardAssignmentPointers,
  cleanupWritingAssignmentPointers,
} from './studentAssignmentCleanup';

// ── Writing assignment (docs/plans/WRITING_ASSIGNMENT.md): assign, delete and every status change ─
export {
  assignWritingV1,
  deleteWritingSessionV1,
  endWritingSessionV1,
  updateWritingSessionV1,
  cleanupWritingSessionData,
} from './writingSessions';
export {
  openWritingV1,
  turnInWritingV1,
  takeBackWritingV1,
  turnInTimedWritingV1,
  returnWritingV1,
  returnWritingForRevisionV1,
  saveWritingFeedbackV1,
  setWritingResultsV1,
} from './writingResponses';
export { purgeWritingLogs } from './writingLogPurge';
export { purgeSupportStaffYear } from './supportStaff/purge';
export {
  saveStudentVersionV1,
  removeStudentVersionV1,
  chooseStudentVersionV1,
  listStudentVersionsV1,
  getStudentVersionQuestionsV1,
  getMyStudentVersionsV1,
  markStudentVersionSessionV1,
} from './supportStaff/studentVersions';
export {
  getCaseloadV1,
  getCaseloadStudentV1,
  getCaseloadWorkV1,
  getSupportStaffStatusV1,
} from './supportStaff/caseloadCallables';
export {
  listSupportNotesV1,
  saveSupportNoteV1,
  getSupportNotesUnreadV1,
  editSupportNoteV1,
  deleteSupportNoteV1,
  getSupportNotesLatestV1,
} from './supportStaff/notesCallables';
export {
  caseloadReopenV1,
  caseloadUnlockAttemptV1,
  caseloadPauseAttemptV1,
  caseloadEndAttemptV1,
  caseloadAddTimeV1,
  getCaseloadLiveV1,
  getCaseloadNowV1,
  getCaseloadPaperCopyV1,
  saveCaseloadPaperCopyV1,
  caseloadStartAttemptV1,
  setCaseloadStartHoldV1,
  startHeldStudentV1,
  checkStartHoldV1,
} from './supportStaff/runCallables';
export {
  addSupportStaffV1,
  removeSupportStaffV1,
  listSupportStaffV1,
  suggestSupportStaffStudentsV1,
  listSupportStaffLogV1,
  supportStaffRosterDeleted,
} from './supportStaff/callables';
export {
  getSupportAccommodationsV1,
  saveSupportAccommodationsV1,
} from './supportStaff/accommodations';
export {
  setWritingPeerReviewV1,
  writingPeerReviewV1,
} from './writingPeerReview';

// ── Flashcards Check submission (server-graded; docs/plans/shipped/FLASHCARDS.md §7) ─
export {
  recordFlashcardCheckRatingsV1,
  submitFlashcardCheckV1,
  reopenFlashcardCheckV1,
} from './flashcardCheck';
export { submitMiniAppResultV1 } from './miniAppResults';
export { publishMiniAppScoresV1 } from './miniAppPublish';
export { setMiniAppStudentResultsV1 } from './miniAppStudentResults';
export { resolveFlashcardFlagV1 } from './flashcardFlags';
export { rescoreFlashcardCheckV1 } from './flashcardRescore';

// ── Flashcards Speak reference lookup (docs/multilingual-pronunciation-engine.md S3) ─
export { lookupSpeakReferencesV1 } from './pronunciation/lookup';
export { hearSpeakIpaV1 } from './pronunciation/hearIpa';
export { listSpeakWordsToCheckV1 } from './pronunciation/wordsToCheck';

// ── Video Activity answer key (server-graded; key kept off session docs) ────
export {
  checkVideoActivityAnswerV1,
  scrubVideoActivitySessionKeyV1,
} from './videoActivityKey';

// ── Quiz score on submit (server-graded against a teacher-private key) ─────
export { scoreQuizOnSubmitV1 } from './quizScoreOnSubmit';
export { getMyQuizAttemptsV1 } from './getMyQuizAttempts';
export { getMyPreviousAnswersV1 } from './getMyPreviousAnswers';
export { deleteQuizAttemptV1 } from './deleteQuizAttempt';
export { mergeQuizAssignmentsV1 } from './mergeQuizAssignments';

// ── Review self-paced game (server-graded per answer; QUIZ_REVIEW_SPLIT.md D31) ─
export { checkQuizGameAnswerV1 } from './checkQuizGameAnswer';
export { drawQuizBankQuestionsV1 } from './quizBankDraw';
export { setQuizPasswordsV1, unlockQuizWithPasswordV1 } from './quizPasswords';

// ── Organization invitations + membership write-through (Phase 4) ──────────
export {
  createOrganizationInvites,
  claimOrganizationInvite,
} from './organizationInvites';
export { resolveOrgForUser } from './resolveOrgForUser';
export { organizationMembersSync } from './organizationMembersSync';
export {
  featurePermissionsMirror,
  globalPermissionsMirror,
} from './permissionMirrors';
export { setPreviewOptInV1 } from './previewOptIn';
export { recordPreviewUseV1, getPreviewUsageV1 } from './previewUsage';
export { recordTourPromptsV1 } from './tourPromptCounts';
export { organizationMemberCounters } from './organizationMemberCounters';
export { organizationBuildingCounters } from './organizationBuildingCounters';
export { resetOrganizationUserPassword } from './organizationResetPassword';
export { deleteOrganizationUser } from './organizationUserDelete';
export { startViewAsSessionV1, updateViewAsSessionV1 } from './viewAs';
export { revertViewAsChangeV1 } from './viewAsRevert';
export { startViewAsStudentV1 } from './viewAsStudent';
export { getViewAsDriveTokenV1 } from './viewAsDrive';
export { getOrgUserActivity } from './organizationUserActivity';
export { plcInvitationEmail } from './plcInviteEmails';
export { rolloutRequestEmail } from './rolloutRequestEmail';
export { joinSyncedQuizGroup, leaveSyncedQuizGroup } from './syncedQuizGroups';
export {
  joinSyncedVideoActivityGroup,
  leaveSyncedVideoActivityGroup,
} from './syncedVideoActivityGroups';
export { joinPlcQuizSyncGroup } from './plcQuizSyncJoin';
export { joinPlcAssignmentSyncGroup } from './plcAssignmentSyncJoin';
export { joinPlcVideoActivitySyncGroup } from './plcVideoActivitySyncJoin';

// ── Clean-detach: remove the caller from a PLC synced group on unshare
// (the inverse of the sync-join handlers). PRD §5.3 / Decision 5.3. ─────────
export { detachPlcSyncLinkage } from './detachPlcSyncLinkage';

// ── Nightly PLC garbage collection: reap empty synced groups, trim activity
// > 90d, prune stale presence, hard-delete tombstones > 30d, trim version
// overflow. PRD §5.3 / §3.4 / §3.1 / §3.3, Decisions 5.3 / 3.4 / 3.1 / 2.1. ──
export { gcPlcOrphans } from './gcPlcOrphans';

// ── Group meeting recording: finalize, early delete, stale finalizer, 30-day audio sweep, late segments. ──
export {
  finalizePlcRecordingV1,
  deletePlcRecordingAudioV1,
  finalizeStalePlcRecordings,
  sweepPlcRecordingAudio,
  onPlcMeetingSegmentUploaded,
} from './plcMeetingRecording';

// ── Opt-in weekly PLC activity digest: one shared /mail doc per opted-in PLC
// off the activity log, gated by a separate kill switch (default OFF) and a
// per-PLC `digestOptIn` flag. NO per-member fan-out. PRD §5 / §8 / §2.3,
// Decision 2.3. ─────────────────────────────────────────────────────────────
export { plcWeeklyDigest } from './plcWeeklyDigest';
export { groupReminderEmails } from './groupReminderEmails';

// ── PII-safe PLC results pipeline: session/response writes mark assessments
// dirty; the 5-minute schedule recomputes /aggregates/{assessmentId}. ───────
export {
  markPlcAssessmentDirtyOnSession,
  markPlcAssessmentDirtyOnResponse,
  markPlcAssessmentDirtyOnVideoSession,
  markPlcAssessmentDirtyOnVideoResponse,
  markPlcAssessmentDirtyOnFlashcardSession,
  markPlcAssessmentDirtyOnFlashcardProgress,
  markPlcAssessmentDirtyOnFlashcardSet,
} from './markPlcAssessmentDirty';
export { recomputePlcAssessments } from './recomputePlcAssessments';

// Poll join codes resolve through server-written poll_codes pointers.
export { pollCodePointer } from './pollCodePointer';
export { syncedBankOwnerRegistry } from './syncedBankOwners';
export {
  resolvePollCodeV1,
  mintPollCodeV1,
  claimPollCodeV1,
} from './pollCodeResolve';
export { guidedLearningLateRevealKey } from './guidedLearningRevealKey';

// Gradebook grade index and student projection (docs/plans/shipped/GRADEBOOK.md D10, D37); off until admin_settings/gradebook_index.enabled.
// gradeIndexQuizResponse also keeps quiz attempt history, which is always on (docs/plans/shipped/QUIZ_ATTEMPT_HISTORY.md).
export {
  gradeIndexQuizResponse,
  gradeIndexVideoResponse,
  gradeIndexGuidedLearningResponse,
  gradeIndexFlashcardProgress,
  gradeIndexProjectGrade,
  gradeIndexMiniAppSubmission,
  gradeIndexWallSubmission,
  gradeIndexWritingResponse,
  gradeIndexQuizKey,
  gradeIndexQuizAssignment,
  gradeIndexVideoKey,
  gradeIndexGuidedLearningAssignment,
  gradeIndexProjectGroup,
  gradeIndexStudentPointer,
  gradeIndexProjection,
  gradeIndexMark,
  gradeIndexColumn,
  gradeIndexClassSettings,
  gradeIndexConfig,
  gradeIndexPlcConfig,
  gradeIndexDistrictConfig,
  gradeIndexRecompute,
  quizAttemptGradeWrite,
} from './gradebook/gradeIndexTriggers';
export {
  gradeIndexQuizSession,
  gradeIndexVideoSession,
  gradeIndexGuidedLearningSession,
  gradeIndexFlashcardSession,
  gradeIndexProjectRun,
  gradeIndexMiniAppSession,
  gradeIndexWallSession,
  gradeIndexWritingSession,
} from './gradebook/gradeSessionTriggers';

// ── Slim, PII-free discovery mirror (onWrite of a PLC root keeps
// /plcIndex/{plcId} in sync) so the org "PLCs in my building" directory never
// exposes teacher emails/displayNames. Decision 1.1 hardening. ──────────────
export { mirrorPlcIndex } from './mirrorPlcIndex';
export { cascadePlcDeleteV1 } from './plcDeleteCascade';
export {
  stampPlcSeatsOnQuizHeaderDelete,
  stampPlcSeatsOnAssignmentHeaderDelete,
  stampPlcSeatsOnVideoHeaderDelete,
} from './plcHeaderSeatStamp';

// My Groups: admin-made building groups and their auto-roster (docs/plans/shipped/MY_GROUPS.md).
export {
  createBuildingGroupV1,
  syncBuildingGroupV1,
  onUserProfileBuildingsChangedV1,
} from './plcBuildingGroups';

// PLC membership changes (accept, leave, remove, roles, lead) run server-side so rules stay small.
export { plcMembershipV1 } from './plcMembership';
// Shared PLC content writes (library headers, assignments, docs) checked server-side.
export { plcContentWriteV1 } from './plcContentWrites';
// PLC meeting, note, recording, note-doc and comment writes, checked server-side so rules stay small.
export { plcNotesWriteV1 } from './plcNotesWrite';
export { plcSettingsV1 } from './plcSettings';
// PLC updates, goals, links, mentoring tasks, to-do archive and activity log writes.
export { plcTeamItemsV1 } from './plcTeamItems';
export { orgAdminV1 } from './orgAdmin';
export { shareMembershipV1 } from './shareMembership';

// PLC norming flags: anonymized answer copies for norming (docs/plans/shipped/PLC_NORMING_FLAGS.md).
export {
  setPlcNormingFlagV1,
  cleanupPlcNormingOnMembership,
  cleanupPlcNormingOnResponseDelete,
  cleanupPlcNormingOnSessionDelete,
} from './plcNorming';

// PLC meeting notes: transcript and drafted notes from a recording (docs/plans/shipped/PLC_MEETING_RECORDING.md).
export {
  requestPlcMeetingNotesV1,
  resolvePlcMeetingNotesDraftV1,
  runPlcMeetingNotesJob,
} from './plcMeetingNotes';

// PLC goal coach: checks a draft team goal against the district rubric (docs/plans/shipped/TEAMS_REDESIGN.md T22).
export { plcGoalCoachV1 } from './plcGoalCoach';
export { importConvertV1 } from './importConversion';

// Web tours: Claude writes step titles and tips (docs/plans/shipped/WEB_TOURS_CLAUDE.md C9).
export { writeWebTourTextV1 } from './webTourWriting';
export { generateHelpDetailsV1 } from './helpCenterDetails';

// FreshService help articles from web tours, off until an admin saves the site, folder and key.
export { freshserviceV1 } from './freshservice';

// Web tours: the extension lists, loads and records tours with a Google token (docs/plans/shipped/WEB_TOURS_HELP_PANEL.md H7).
export {
  webToursListV1,
  webTourLoadV1,
  webTourRunV1,
} from './webTourExtension';

// Public tour links: the Steps view for anyone with the link, and auto-off on a picture change (docs/plans/shipped/TOURS_10X.md S6).
export {
  tourPublicStepsV1,
  tourPublicLinkGuard,
  tourPublicLinkStartV1,
} from './tourPublicLink';

// Tour play counts: plays, finishes and public link views for the Web tours list.
export { tourRunCounter } from './tourCounts';

// Schoology quiz import: the extension posts read quizzes to the teacher's review inbox (docs/plans/shipped/SCHOOLOGY_QUIZ_IMPORT.md Q8).
export {
  schoologyImportStatusV1,
  schoologyImportInboxV1,
  schoologyImportInboxCleanup,
} from './schoologyQuizImport';

// Import: the extension's Send to SpartBoard posts a read page to the teacher's inbox (docs/plans/IMPORT.md D14).
export { importStatusV1, importInboxV1 } from './importInbox';

// Focus sessions: the student's extension checks its session and reports status (docs/plans/CHROME_EXTENSION.md F3).
export { focusStatusV1, focusReportV1 } from './focus/studentEndpoints';

// ── One-shot PLC migration (arrays→members map, orgId inference, aggregates
// skeleton). Admin-only callable; see functions/src/migratePlcs.ts. ─────────
export { migratePlcs } from './migratePlcs';

// Dev-only: copy the caller's own prod materials into spartboard-dev.
export {
  syncConfigFromProdV1,
  syncMyMaterialsFromProdV1,
} from './devSyncFromProd';
export { devSyncExportV1 } from './devSyncExport';
export { gradebookDemoV1 } from './devGradebookDemo';
export { recomputeAdminAnalytics } from './adminAnalyticsSnapshot';
export { expireSubShares } from './expireSubShares';
export { launchSubAssignmentV1 } from './subLaunchAssignment';
export { controlSubAssignmentV1 } from './subControlAssignment';
export { loadSubShareFilesV1 } from './subShareFiles';
export {
  focusStartV1,
  focusExtendV1,
  focusReleaseV1,
  focusAddSiteV1,
  focusEndV1,
  focusOpenV1,
  focusPanelV1,
  focusSweepSessions,
} from './focus/sessionCallables';
// Course and Agenda: the only writer of Courses and their Class page and family copies (docs/plans/COURSE_AND_AGENDA.md D21).
export { saveCourseV1 } from './course/callable';
export { courseRosterDeleted } from './course/rosterDeleted';
export { expireActivityWallShares } from './expireActivityWallShares';
export { saveSharedActivityWallV1 } from './sharedActivityWallEdit';
export { finalizeIdleQuizAttempts } from './finalizeIdleQuizAttempts';
export { finalizeExpiredQuizAttempts } from './finalizeExpiredQuizAttempts';
export {
  queueVideoClassTurnIns,
  queueQuizTurnIns,
  queueGuidedLearningTurnIns,
  queueVideoRunTurnIns,
  sweepVideoClassTurnIns,
} from './turnInQueue';
export {
  exchangeGoogleAuthCode,
  refreshGoogleAccessToken,
  revokeGoogleRefreshToken,
} from './googleOAuth';
export {
  syncGoogleTasksOnNoteWrite,
  syncGoogleTasksOnDocWrite,
  setGoogleTasksSyncV1,
  getGoogleTasksSyncStatusV1,
  pullGoogleTasksStatusV1,
} from './googleTasks';
export {
  exchangeSpotifyAuthCode,
  refreshSpotifyAccessToken,
  revokeSpotifyAuth,
} from './spotifyOAuth';

// SPIKE — Google Classroom Add-on de-risk slice (student handshake + teacher
// discovery attachment-create). Defined in their own module to keep this file
// from growing; re-exported here so Firebase deploys them. See
// functions/src/classroomAddonAuth.ts.
export {
  classroomAddonLoginV1,
  createClassroomAttachment,
  verifyClassroomTeacherV1,
  assignToClassroomV1,
  linkClassroomCourse,
  unlinkClassroomCourse,
  pushClassroomGradesForAssignment,
  pushClassroomFinalGradesForAssignment,
} from './classroomAddonAuth';

// Schoology LTI 1.3 — see functions/src/lti/.
export { ltiJwks } from './lti/endpoints';
export { ltiLogin, ltiLaunch, ltiExchange } from './lti/launchEndpoints';
export {
  ltiSignDeepLinkResponseV1,
  ltiPushGradesForAssignmentV1,
  ltiResolveNamesForAssignmentV1,
} from './lti/serviceEndpoints';
export {
  linkLtiCourseV1,
  ltiSuggestClassLinkMatchV1,
  ltiUnlinkSectionV1,
} from './lti/courseLinkEndpoints';
export { ltiLinkSectionByUrlV1 } from './lti/linkSectionByUrl';
export { ltiFindSchoologySectionsV1 } from './lti/findSchoologySections';
export {
  ltiToolColumnCategoriesV1,
  ltiCreateToolColumnCategoriesV1,
  ltiPushToolColumnV1,
  ltiDeleteToolColumnsV1,
} from './lti/toolColumnEndpoints';

// Claude connector (remote MCP server) — see docs/plans/shipped/CLAUDE_CONNECTOR.md.
export { mcpServer } from './mcp/mcpEndpoint';
export { mcpOAuth } from './mcp/oauthEndpoints';
export { mcpAuthorizeV1, revokeMcpGrantV1 } from './mcp/authorizeCallables';
export { claudePictureSweep } from './mcp/pictureSweep';
export {
  addSupportStaffCaseloadV1,
  findSupportStaffStudentsV1,
  suggestSupportStaffCaseloadV1,
  listSupportStaffCaseloadV1,
  listSupportStaffRequestsV1,
  removeSupportStaffCaseloadV1,
  respondSupportStaffRequestsV1,
  setSupportStaffNoticeV1,
  syncSupportStaffCaseloads,
} from './supportStaff/adminRouteCallables';
