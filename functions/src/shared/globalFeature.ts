export type GlobalFeature =
  | 'live-session'
  | 'gemini-functions'
  | 'dashboard-sharing'
  | 'dashboard-import'
  | 'substitute-sharing'
  | 'sharp-video-backgrounds'
  | 'magic-layout'
  | 'note-auto-text'
  | 'board-arranging'
  | 'smart-paste'
  | 'smart-poll'
  | 'screen-recording'
  | 'remote-control'
  | 'video-activity-audio-transcription'
  | 'ai-file-context'
  | 'org-admin-writes'
  | 'assignment-modes'
  | 'share-link-tracking'
  | 'personal-spotify'
  | 'google-classroom'
  | 'anonymous-join'
  /** Fail-closed: read it through `canAccessQuizMediaResponse`, never `canAccessFeature`. */
  | 'quiz-media-response'
  /** Fail-closed; read it through `canAccessQuizWhiteboardResponse`, which also needs `quiz-media-response`. */
  | 'quiz-whiteboard-response'
  | 'quiz-read-aloud'
  | 'speech-to-text'
  | 'speech-to-text-ai-transcription'
  | 'speech-to-text-tidy-up'
  /** Teacher-authored AI quiz translations for multilingual learners. */
  | 'quiz-translation'
  /** "Draft with AI" inside the question-bank editor; AND-ed with `gemini-functions`. */
  | 'question-bank-ai'
  /** Import Schoology Tests/Quizzes, Assessments and question banks (docs/plans/shipped/SCHOOLOGY_QUIZ_IMPORT.md Q14). */
  | 'schoology-quiz-import'
  /** Paper answer sheets; only meaningful while the district switch is on. */
  | 'paper-answer-sheets'
  /** Saved class groups inside board widgets; AND-ed with the district switch. */
  | 'roster-groups'
  /** Importing a quiz from a test document; AND-ed with the district switch. */
  | 'quiz-document-import'
  /** The AI reader for that import; AND-ed with `quiz-document-import` and `gemini-functions`. */
  | 'quiz-document-ai-reader'
  /** Splits a typed PDF with version headings without AI. */
  | 'quiz-import-versions-plain'
  /** Live tours on other websites, played by the Chrome extension (docs/plans/CHROME_EXTENSION.md T12). */
  | 'web-tours'
  | 'image-upload-compression'
  /** Library Mini Apps are written to a board as id, title and date, without the html. */
  | 'mini-app-slim-copies'
  | 'freshservice-sync'
  | 'live-tour-freshservice'
  /** Tab-away clock, auto-submit when away too long, and the teacher's exit log. */
  | 'tab-away-timer'
  /** Clock widget analog and combined faces. */
  | 'clock-analog-face'
  /** Talking Tool shows a building's own starters and signal pictures. */
  | 'student-discourse'
  /** Students add selected passage or PDF text to a written answer as a tracked quote. */
  | 'quiz-stimulus-quotes'
  /** Students highlight and annotate passages, and read with a guide bar. */
  | 'quiz-passage-tools'
  /** Desmos calculator stimulus on quiz questions. */
  | 'quiz-calculator-stimulus'
  | 'quiz-word-bank'
  /** Live tour editing v2: pick and pause clear the stage, checkpoints, sandboxed replays, tour materials. */
  | 'live-tour-editing-v2'
  /** Handwritten free-response boxes on paper answer sheets, transcribed for grading. */
  | 'paper-handwritten-responses'
  /** Device quiz whose written questions students answer on a printed sheet that is scanned back in. */
  | 'paper-written-hybrid'
  | 'paper-reword-sync'
  /** AI transcription of scanned handwritten answers; off means teachers grade the crop. */
  | 'paper-handwriting-ai'
  /** Each student's scanned pages kept at import and printed with marks (docs/plans/shipped/QUIZ_PAPER_KEPT_PAGES.md). */
  | 'paper-kept-pages'
  | 'paper-pages-student-view'
  /** Highlights, shapes, stamps and pinned comments on handwritten answers, printed on the work. */
  | 'paper-image-markup'
  /** Score bubbles under written boxes on printed sheets, read on scan import as the grade. */
  | 'paper-score-bubbles'
  | 'paper-rubric-pages'
  | 'paper-teammate-copy-bubbles'
  /** Lunch Count reports sent by the server instead of the browser. */
  | 'lunch-count-server-send'
  /** Total points on a rubric and a Scale on a scoring guide (docs/plans/shipped/QUIZ_RUBRIC_SCORE_SCALING.md). */
  | 'rubric-score-scaling'
  /** Read a rubric from a PDF, Word file, picture or page with AI (Library page Rubrics, Import, rubric builder). */
  | 'rubric-ai-import'
  /** Claude connector: teachers connect Claude to their library (docs/plans/shipped/CLAUDE_CONNECTOR.md). */
  | 'claude-connector'
  /** Teacher-paced (live) Video Activity sessions, chosen at assign time (docs/plans/shipped/VA_TEACHER_PACED.md). */
  | 'video-activity-live'
  | 'video-activity-live-launch'
  /** Quiz Student view: teachers take a quiz as students see it, with focus-mode toggles; nothing is saved. */
  | 'quiz-student-view'
  /** Quiz Monitor Live view: a teacher watches one student's in-progress attempt, redrawn from saved data. */
  | 'quiz-live-view'
  /** Live view's Nudge button. */
  | 'quiz-live-view-nudge'
  /** The note a teacher can add to a Live view Nudge. */
  | 'quiz-live-view-nudge-note'
  /** Live view's Screenshot button. */
  | 'quiz-live-view-screenshot'
  /** Quiz setting that shows students their score as soon as they submit. */
  | 'quiz-score-on-submit'
  /** Teacher gradebook route (docs/plans/shipped/GRADEBOOK.md). */
  | 'gradebook'
  /** Teacher Analysis page, apart from the gradebook (docs/plans/shipped/ANALYSIS.md). */
  | 'analysis'
  /** Student Grades tab in My Assignments (docs/plans/shipped/GRADEBOOK.md D35). */
  | 'student-gradebook'
  /** Quiz assign/edit: an overall time limit per attempt with a student countdown. */
  | 'quiz-time-limit'
  /** Routine Guide widget, the instructional routines redesign. */
  | 'routine-guide'
  /** Class groups with a weekly schedule that pop a reminder on the open board. */
  | 'group-reminders'
  /** Group reminders: the Symbol step of the class group editor. */
  | 'group-symbols'
  /** Group reminders: the Schedule step and the reminders it pops on the board. */
  | 'group-schedules'
  /** Group reminders: the Additional settings step of the class group editor. */
  | 'group-settings'
  /** Sub shares bundle only the calendars the host ticks; board-share item picks are never seeded from share widgets. */
  | 'share-content-safeguards'
  /** My Classes "View Student Page": a class's student page, read from the teacher's own sessions. */
  | 'class-student-page'
  /** Course and Agenda: link classes into a Course and set its daily Agenda in My Classes (docs/plans/COURSE_AND_AGENDA.md). */
  | 'course-agenda'
  /** Per-widget AI switches; ids match the server's `global_permissions` quota docs. */
  | 'quiz'
  | 'video-activity-ai'
  | 'guided-learning-ai'
  | 'mini-app-ai'
  | 'drawing-ai'
  | 'webcam-ai'
  | 'flashcards-ai'
  | 'dashboard-layout'
  | 'instructional-routine'
  | 'ocr'
  /** Transcript and drafted notes from a meeting recording; AND-ed with `gemini-functions`. */
  | 'plc-meeting-ai-notes'
  /** Group Notes & Docs: embedded Google Docs keep Google's menus and toolbar. */
  | 'plc-docs-toolbar'
  | 'plc-tag-questions'
  /** Team action items sync to the assignee's Google Tasks (docs/plans/shipped/GOOGLE_TASKS_ACTION_ITEMS.md). */
  | 'google-tasks-sync'
  /** AI coach that checks a draft team goal against the district rubric (docs/plans/shipped/TEAMS_REDESIGN.md T22). */
  | 'plc-goal-coach'
  | 'plc-video-results'
  /** Generate with AI on a Help Center tour: fills its title, description, category, audience and widgets. */
  | 'help-center-ai'
  /** Embed: a Reload button on the floating toolbar that reloads just the embedded page. */
  | 'embed-reload'
  /** Mini Apps: AI builds graded apps, with questions and an answer key, for teachers with Mini App submissions. */
  | 'mini-app-ai-graded'
  /** Fill in the blank: Dropdown and Drag blank types beside Typed (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M6). */
  | 'quiz-blank-types'
  /** Need Do Put Then redesign: toggled columns, inline editing, Materials sync. */
  | 'need-do-put-then-redesign'
  /** Weather: a details panel (dew point, humidity, wind and more) in buildings the admin allows. */
  | 'weather-details'
  /** Sound widget target level, Too loud alert, calibration, quiet time goal and summary (pro-grade-2/NOISE_METER_PLAN.md). */
  | 'noise-meter-pro'
  /** Camera as a document camera: zoom, pan, rotate, freeze, draw, compare, resolution. */
  | 'document-camera-pro'
  /** Drawing zoom and pan, highlighter, laser pointer, sticky notes, shape polish and copy/paste (pro-grade-2/WHITEBOARD_PLAN.md). */
  | 'whiteboard-pro'
  | 'drawing-shared-canvas'
  /** Flashcards Speak study mode (docs/multilingual-pronunciation-engine.md F15). Fail-closed for admins too. */
  | 'flashcards-speak'
  /** Teachers add their own YouTube songs to the Music widget's station list. */
  | 'music-my-songs'
  /** Copy, paste and print blocking and fullscreen on quiz and video activity pages (CHROME_EXTENSION.md F14). */
  | 'focus-sessions'
  | 'input-signals'
  /** Shows a sign on quiz attempts that ran outside a school-managed Chrome profile; needs the extension pushed to students. */
  | 'managed-profile-check'
  /** Focus mode assignments open only in a school-account Chrome profile with the Spartboard extension. */
  | 'require-school-profile'
  /** "Require fullscreen" on published results. */
  | 'results-fullscreen'
  /** Assign to Staff: district Google sign-in links with named results (any assignment type). */
  | 'staff-audience'
  /** Professional Learning: staff PD modules, records and certificates (docs/plans/PROFESSIONAL_LEARNING.md L31). */
  | 'professional-learning'
  /** Professional Learning emails: assigned, due soon, Monday digest and Email a reminder (L29). */
  | 'pl-reminder-emails'
  /** District library: admin-published quizzes and banks teachers add as linked copies (docs/plans/shipped/QUIZ_MCA_PRACTICE.md M26-M31). */
  | 'district-library'
  /** One Import from any file, URL, page Send or paste into Spartboard (docs/plans/IMPORT.md D29). */
  | 'universal-import'
  /** Per-type Import rollout, each ANDed with universal-import (docs/plans/IMPORT.md). */
  | 'import-extension-send'
  | 'import-board-drop'
  | 'import-flashcards'
  | 'import-google-forms'
  | 'import-activity-wall'
  | 'import-new-board'
  | 'import-guided-learning'
  | 'import-notebook'
  | 'import-video-activity'
  | 'import-mini-app'
  | 'mini-app-delete-attempt'
  | 'import-pdf'
  | 'import-sticker'
  | 'import-embed'
  | 'import-link'
  | 'import-schoology-course'
  | 'import-straight-to-board'
  /** AI questions on a YouTube import (docs/plans/IMPORT.md D35). */
  | 'video-import-ai'
  /** Library and Assigned tabs with a status per class (docs/plans/shipped/ASSIGNED_TAB.md D19). */
  | 'assigned-tab'
  /** One dated Assigned list and one page per assignment (docs/plans/ASSIGNED_LIST_AND_PAGE.md F1). */
  | 'assignment-page'
  /** Writing peer review: teachers pair students to read, comment on or suggest edits to each other's writing. */
  | 'writing-peer-review'
  /** The sidebar Assignments hub; on for everyone until an admin narrows it. */
  | 'assignments-hub'
  /** Teachers record their voice for a quiz question prompt. */
  | 'quiz-question-audio'
  | 'quiz-random-numbers'
  | 'quiz-keep-option-order'
  | 'quiz-multi-part-items'
  | 'quiz-categorize'
  | 'quiz-structured-passages'
  | 'quiz-section-scoring'
  | 'quiz-teacher-scored-items'
  | 'quiz-import-structure'
  | 'student-live-tours'
  /** Student Overview shows published results, and Up next rows say View results. */
  | 'student-results-overview'
  /** Support staff attached to chosen students, and their Caseload page (docs/plans/shipped/SUPPORT_STAFF.md). */
  | 'support-staff'
  /** Support notes between Support staff and a student's teachers; also needs `support-staff` (docs/plans/shipped/CASELOAD_REDESIGN.md C24). */
  | 'support-notes'
  /** Support staff run an assignment for one of their students (docs/plans/shipped/CASELOAD_REDESIGN.md C7). */
  | 'support-staff-run'
  /** Sidebar Library page; Rubrics first, then Assigned and every library. */
  | 'library-page'
  /** Another district's admins get their own District settings and Substitute Portal. */
  | 'district-admins'
  /** Writing results: show or hide one student's score and feedback apart from Return. */
  | 'writing-student-results'
  | 'writing-rubric-edit'
  | 'writing-doc-export'
  /** Dice widget: coin flip, spinner, random number, tally and add/remove on the face. */
  | 'dice-modes'
  /** Scoreboard: click a team name on the widget to rename it. */
  | 'widget-face-edit'
  /** Quiz passwords: one for the class and one for any student, checked on the server before the quiz opens. */
  | 'assignment-passwords'
  /** Quiz monitor: one Let in now that also reopens or unlocks, past any close. */
  | 'student-let-in'
  /** To-Dos and Text: link words to a web address, a widget or a library item. */
  | 'widget-links'
  | 'page-frame'
  | 'prompt-live-italic'
  | 'excluded-student-count'
  | 'schoology-unopened-scores'
  | 'quiz-skip-students'
  | 'flashcard-matching'
  | 'library-copy-links'
  | 'question-bank-links'
  | 'starter-board'
  | 'toolbar-auto-fade';
