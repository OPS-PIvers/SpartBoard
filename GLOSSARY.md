# Spartboard

A classroom dashboard where teachers keep a library of materials and place widgets on boards.

## Importing

**Source**:
Anything a teacher brings content from: a file, a web page, a photo, a Schoology item, a Google Drive file.
_Avoid_: input, origin

**Import**:
The one place a teacher hands Spartboard a Source and picks what it becomes: a Library item by Conversion, or Reference material on a board. A widget's own import button is a shortcut into it.
_Avoid_: upload, import wizard (for the whole flow)

**Send to Spartboard**:
The extension button that hands the page the teacher is viewing to Import as a Source.
_Avoid_: clip, capture, share

**Platform reader**:
An exact, no-AI reader for one site's content (Schoology, Google Forms, Quizlet, Edpuzzle…). When it can't read a page, the generic read with AI Conversion takes over.
_Avoid_: scraper, integration

**Send block list**:
The admin-curated URL patterns where Send to Spartboard is refused and its button hidden, such as the SIS and gradebook pages.
_Avoid_: blacklist, denylist

**Library item**:
A teacher-owned thing in Spartboard (quiz, question bank, Guided Learning activity, notebook, flashcard set, rubric, video activity, Activity Wall, mini app, board).
_Avoid_: asset, resource, material (when meaning the Spartboard object)

**Conversion**:
Turning a Source into a new Library item. A parser reads it when the Source has structure, AI otherwise, and the teacher always reviews the result before it saves.
_Avoid_: transform, migration

**Reference material**:
A Source kept as a link or embed on a board rather than copied in.
_Avoid_: attachment

**Attribution**:
The Source URL or file name recorded on a Library item made by Conversion.
_Avoid_: citation, provenance

## Teachers working together

**Team**:
A group of teachers who work together, listed under My Teams. A PLC is one kind of Team, alongside department, mentoring and building groups.
_Avoid_: PLC (for Teams in general), Group (that means joined widgets), My PLCs

**Student team**:
A set of students split up for class work, as in the Randomizer or a roster's saved groups. Always say "student team" when it could be mistaken for a Team.
_Avoid_: Team (unqualified, when talking about students)

**Support staff**:
A staff member added to chosen students in another teacher's Class, such as a case manager, EL teacher or para. They see those students' assigned work and results, can set their accommodations and Student versions, and can run an assignment for one of those students (Reopen it, unlock an attempt, pause or end it, add time, print a paper copy). They never grade, and they see and change nothing about the Class's other students.
_Avoid_: co-teacher (that is a second ClassLink teacher of the section, who sees the whole Class), case manager (too narrow), aide, collaborator

**Caseload**:
The page where a Support staff member picks one of their students and sees that student's assigned work, accommodations, Support notes and activity log across every Class.
_Avoid_: My students, roster (that is a Class's student list)

**Student supports**:
The classroom teacher's page listing the students in their Classes who have Support staff, with each student's Support staff, accommodations, Support notes and activity log.
_Avoid_: Caseload (that is the Support staff member's page), Supported students, Accommodations (one part of the page)

**Support note**:
A message about one student, written by a Support staff member or one of the student's teachers to readers the writer picks from that student's teachers and Support staff.
_Avoid_: message, comment (that is a PLC comment), email

**Student version**:
A Support staff member's rewrite of a question's text or stimuli for one or more of their students. It sits over the Modified version the student gets and never changes the original question.
_Avoid_: Modified version (that is the teacher's, shared by every student at its Modification level), modification, alternate question

**District library**:
Quizzes and question banks that admins publish to chosen buildings, grades or teachers. A teacher's copy stays linked to it, so an admin's correction reaches every copy.
_Avoid_: assessment library, shared library, admin library

## Quizzes

**Blank type**:
How students fill the blanks of a fill-in-the-blank question: Typed, Dropdown (pick from a list on each blank) or Drag (pull words from a shared word bank).
_Avoid_: choice blank, cloze, inline choice, gap match

**Stimulus tab**:
One named source (a reading, picture, PDF or calculator) in the panel beside a question or a Writing assignment, shown as a tab when there are two or more.
_Avoid_: source tab, passage tab

**Explanation**:
A teacher's text saying why an answer is right, or why one choice is right or wrong. Students see it only with published results, when the teacher switches it on.
_Avoid_: rationale, feedback (which means a teacher's comments on a student's written answer)

**Mark for review**:
A student's own marker on a question they want to come back to before submitting. Teachers never see it.
_Avoid_: flag (which means a feature flag or a flagged answer)

**Student view**:
A teacher trying a quiz themselves as a student would see it. Nothing they do is saved, and no student is involved.
_Avoid_: preview (alone), test mode

**Live view**:
A teacher looking at one student's in-progress quiz attempt or Writing assignment as it happens, redrawn from what the student has saved rather than a picture of their screen. The teacher can't change anything, and the student isn't told unless the teacher or the district chooses.
_Avoid_: watch, observe, screen share, mirror, View as student (that is the admin tool)

**Nudge**:
A brief colored border on a student's quiz or Writing assignment, sent by the teacher from Live view to get their attention, with an optional short note from a fixed list.
_Avoid_: ping, alert, message, buzz

**Modified version**:
A teacher's rewrite of a question's wording, stimuli, recording or rubric for students who need it, written at a Modification level. It never changes the original question or what it is worth.
_Avoid_: modified question (alone), alternate version, accommodated version, Student version (that is Support staff's per-student rewrite)

**Modification level**:
Which Modified version a student gets: Level 1 or Level 2, shown as "Modified: Level 1" and "Modified: Level 2". A question with no Level 2 gives Level 2 students its Level 1, and one with neither gives them the original. Teachers and Support staff see the level; students never see it or the word "Modified".
_Avoid_: M1/M2 (in anything a teacher reads), tier, modification group (that is the students who share rules at assign), Levels (that is a Rubric template)

**Package file**:
One file holding quizzes or question banks with their pictures, which an admin uploads to the District library.
_Avoid_: bundle, export

## Classes

**Course**:
Sections a teacher has chosen to link because they are taught the same thing, so the Agenda and Class page are set once. Linking is optional: an unlinked section stands as its own Course. Rosters, periods, due dates and grades stay with each section.
_Avoid_: class (for the group), merged class, course (alone, for a Classroom course or a Schoology course: always name the LMS)

**Class**:
One section a teacher teaches, with its own roster and period: a ClassLink section or a roster made by hand. It keeps this meaning whether or not it is linked into a Course.
_Avoid_: course (that is the linked group), section (in anything a teacher or student reads)

**Agenda**:
A Course's daily plan: the Google Slides deck the teacher already keeps, newest day first, shown on the board, on the Class page and to families.
_Avoid_: announcement (that is an admin's message to staff), schedule (that is the bell-schedule widget)

**Class page**:
The page a student sees for one class inside My Assignments: the Agenda, a few pinned links and their assigned work.
_Avoid_: course page, portal, student home (that is My Assignments, the list across all classes)

**Family link**:
A Course's public page for families, with no sign-in: the Agenda and pinned links only. Spartboard adds no student's name or work to it. The teacher switches it on, and its address never changes.
_Avoid_: parent portal, public Class page, share link

## Student work

**Writing assignment**:
A piece of writing a teacher assigns that students write in Spartboard, over one sitting or many, where how it was written is kept as a Writing record.
_Avoid_: writing task, essay, Google assignment (that is a Drive file copied per student)

**Writing record**:
What Spartboard keeps about how a piece was written: every edit, so it can be played back, and a summary of time spent, Writing sessions, pastes, text added without typing and time away from the tab. It states facts and never judges the student.
_Avoid_: keystroke log, input signals, integrity report, surveillance

**AI writing check**:
One turned-in piece of a student's writing sent to an outside AI-writing detector by one of a named few people, with a typed reason. Its check result is one datapoint beside the Writing record, never proof, and no teacher or student sees it.
_Avoid_: AI detection, flag, integrity report, plagiarism check, scan

**Writing session**:
One stretch of writing on a piece with no gap longer than 15 minutes. A Writing record counts them.
_Avoid_: sitting, session (alone; that is a student activity)

**Turn in**:
A student handing a Writing assignment to the teacher, which locks it. Quizzes and Projects are submitted, not turned in.
_Avoid_: submit (for writing), hand in

**Take back**:
A student unlocking their own turned-in Writing assignment to keep writing, allowed until the due date passes or the teacher has left feedback.
_Avoid_: unsubmit, withdraw

**Return**:
A teacher giving turned-in writing back with its feedback and grade. Return keeps it locked; Return for revision unlocks it for another draft.
_Avoid_: reopen (that is Projects and quizzes), send back

**Focus mode**:
The protections a teacher can switch on for an assigned activity: blocking copy and paste, and counting time away from the tab. It never means the Writing record.
_Avoid_: lockdown, Focus session (that is the extension limiting a student's tabs)

**Speech to text**:
An accommodation that lets a student speak a written answer instead of typing it. The student's control for it is called Dictate. Only the words are kept, never the recording, and the teacher can see that an answer was dictated.
_Avoid_: voice typing, dictation (as the accommodation's name), voice input, STT

## Rubrics and scores

**Rubric**:
A Library item a teacher grades written, spoken or project work against. It has two templates: Levels, where each criterion has described levels, and Scoring guide. "Rubric" covers both unless a sentence says otherwise.
_Avoid_: scoring rubric, grading scale

**Scoring guide**:
A Rubric made of parts, each worth a small whole number of points with guidelines and example responses, as on an AP exam. Only a Scoring guide can carry a Scale.
_Avoid_: checklist, guide rubric

**Rubric score**:
The points a student earned on the Rubric as graded, out of the sum of its criteria or parts ("5 of 6"). It is what the teacher picks, before any conversion.
_Avoid_: raw score, rubric points

**Total points**:
What a Rubric is worth when graded. It equals the sum of the criteria until the teacher types another number, and then stays as typed. The Rubric score is converted to a Score out of it.
_Avoid_: points possible, max points, weight

**Scale**:
An optional table on a Scoring guide that says what percent each possible Rubric score is worth ("5 = 95%"). Without one, a Rubric score is worth its plain percent.
_Avoid_: curve, grading scale (that is Schoology's), conversion table, weighting

**Score**:
The points that count for a question or an assignment, shown in results, the gradebook and the LMS. On rubric-graded work it is the Rubric score's percent, from the Scale when there is one, applied to Total points. A number the teacher types is the Score itself.
_Avoid_: final score (that is a course grade in the gradebook), scaled score, grade (for the number)

## Assigned work

**Assignment**:
A Library item given to one or more Classes for students to do. It is one thing however many Classes get it, and it has no status of its own: each Class is Open, Paused or Closed.
_Avoid_: session (that is a student activity), instance, run, finished, ended

**Open**:
A Class's students can do the assignment now, whether the teacher opened it or a schedule did. A Class not opened yet has no status word; teachers see when it opens instead.
_Avoid_: live (that is Live view and Live tours), active, started, in progress, ready, scheduled

**Paused**:
A short freeze for one Class during a lesson; work is saved and the teacher is expected to Resume. Never the way to finish a Class.
_Avoid_: stopped, locked

**Closed**:
A Class is finished with the assignment and its students can no longer work on it. The teacher can Reopen it. An assignment whose Classes are all Closed is simply closed, whatever is left to grade or publish.
_Avoid_: ended, archived, completed, inactive, finished, done

**Reopen**:
Letting a Closed Class, or chosen students in it, back into an assignment at once. Students who have used every attempt stay out.
_Avoid_: reactivate, restart, return (that is giving writing back)

**Assignment page**:
Where one assignment lives, in every state, opened by clicking its row. It has a Class picker and two views, Students (who is working and how far along) and Results. On screen it shows only the assignment's title; "assignment page" is the word for help, tours and release notes.
_Avoid_: Monitor (as the page's name: it is the verb for watching student progress there, as on the Monitor button), status page, in progress, dashboard

**Monitor**:
The verb for watching students' progress on an Open Class's Assignment page. It labels the outlined button on every Open Class row and its menu item. Never a name for the page itself.
_Avoid_: View, Live (that is Live view), Track

**Bell reminder**:
The card on the board when a Class's bell rings and assignments are still Open for it, listing each one with Keep open and Close. Without a bell schedule it comes the next time a board opens. It replaces any status for "left open by mistake".
_Avoid_: alert, flag, notification, nag

**Make-up**:
Giving chosen students of a Closed Class their own later Opens and Closes for the same assignment, offered right after closing. Students who didn't start are picked by default; Spartboard has no attendance, so "absent" means "didn't start".
_Avoid_: retake (that is a second attempt), late work, extension

**Upcoming**:
What a student sees on My Assignments for work given to their Class that the teacher has not opened yet and that has no opening time. With an opening time, they see the time instead ("Opens Fri 8:05 AM"). Students only: teachers see no status word for it.
_Avoid_: not open yet, scheduled, ready, locked

## Analysis

**Analysis**:
The teacher's private page of charts showing how students are doing across assignments, by Course, Class, student and standard or learning target. It works whether or not the gradebook is on, and when it is on, the gradebook shows the same view.
_Avoid_: Data analysis, Insights, Reports, Progress, dashboard (that is the board)

**Reteach group**:
The students in a Class who are below the top level on one standard or learning target, listed beside it in Analysis. Saved, it becomes a Student team on the roster.
_Avoid_: intervention group, small group, flag list

## Professional Learning

**Professional Learning**:
The staff page where district staff take PD modules, see what is required of them and keep a record of what they finished. Teachers reach it from the sidebar; staff who don't use boards open it by link.
_Avoid_: PD (in anything staff read), My Learning, training portal, LMS

**Module**:
A short, ordered set of Parts that a staff member takes from start to finish, with set hours, a PELSB category and topics.
_Avoid_: course, lesson, unit, training (for the object)

**Part**:
One piece of a Module: an activity from the Library (Guided Learning, Video Activity, Quiz, Writing, Mini App), an Event, a link, an upload, a reflection or a Feedback form.
_Avoid_: step (that is a Sequence or tour step), item, task (that is Mentoring's), lesson

**Event**:
A Part that happens live, in person or on a video call, where staff enter a check-in code at the start and a check-out code at the end.
_Avoid_: session (that is avoided for assigned work), meeting, workshop, class

**Feedback form**:
A Part where staff rate statements from 1 (Strongly disagree) to 5 (Strongly agree). Reports show averages only.
_Avoid_: survey, evaluation, questionnaire

**Requirement**:
What a Part asks before the staff member moves on: must view, must submit, or must score at least a set percent. Missing one means doing that Part again.
_Avoid_: gate (in anything staff read), prerequisite, rule, criteria

**Path**:
A map of Modules taken in order, where a Route can send people to different Modules.
_Avoid_: learning path (in labels; fine in prose), track, sequence (that is a Connection), course

**Route**:
An arrow in a Path that sends a staff member to one Module or another by their score on a Part or by their position or building. A Route never fails anyone.
_Avoid_: branch, rule, condition, gate

**Required**:
Professional Learning assigned to a staff member with a due date. Also the tab that lists it.
_Avoid_: mandatory, compliance, assigned (for the tab)

**Catalog**:
The Modules and Paths staff can start whenever they like. Also the tab that lists them.
_Avoid_: library (that is the Library), course list, offerings

**Overdue**:
Required Professional Learning past its due date that the staff member can still finish.
_Avoid_: late, missing (that is the student word for the same idea)

**Position**:
A staff member's job group, such as Teacher or Para, set by admins on their member record and used to target Required work and Routes. It also picks the boards a staff member starts with (planned, `docs/plans/STAFF_BOARDS.md`). It never grants access.
_Avoid_: role (that is the admin role), job title, staff type

**Author** / **Manager**:
The two Professional Learning roles a site admin grants. An Author builds Modules and Paths and sees results for their own. A Manager does this for every Module and also keeps the tags and district reports.
_Avoid_: PD admin, facilitator, instructor, owner

**Certificate**:
The printable proof that a staff member finished a Module or Path, with its hours, category and topics, and a code anyone can check.
_Avoid_: badge, transcript, award

**Licensure profile**:
A staff member's own, private note of their license tier, renewal date, approved hours and finished topics, used to filter the Catalog. On screen it is "license details".
_Avoid_: license record (that is PELSB's), relicensure file

## Getting Started

**Help Center**:
Where teachers find help inside Spartboard, and the only home of every Live tour. An admin manages it from Admin Settings; nothing in it reaches teachers until an admin publishes it.
_Avoid_: help library, help resources

**Hidden**:
A Help Center item teachers can't see yet. Everything arrives Hidden, whether recorded or moved in.
_Avoid_: draft, unpublished

**Published**:
A Help Center item teachers can find and open. It is the only other state besides Hidden: publishing an item also publishes its tour.
_Avoid_: live, visible (for the state)

**Unfiled**:
A Help Center item with no category yet. It can't be published until it has one.
_Avoid_: uncategorized, inbox

**Live tour**:
A walkthrough that runs on the real app, pointing at real controls while the teacher uses them. It lives in the Help Center, never in anyone's library.
_Avoid_: walkthrough (for the object), guide (Sparty is the guide), Guided Learning (the tour's authoring format, not what a teacher sees)

**Picture guide**:
A Help Center item made of pictures of the app with spots to click, read step by step. Unlike a Live tour it never touches the real app.
_Avoid_: walkthrough, screenshot guide, Guided Learning activity (in the Help Center)

**Web tour**:
A walkthrough that runs on another website through the Spartboard Chrome extension, pointing at that site's real controls while the teacher uses them.
_Avoid_: extension tour, site guide

**Message step**:
A Web tour step with no Target: words in the middle of the page with Back and Next, shown on whatever page the learner is on. Used to open or close a tour, or to say what comes next.
_Avoid_: info step, popover, intro card

**Site switch**:
The moment a Web tour's next step is on a different website. The tip offers a button that opens that site in a new tab, and the tour carries on there; the tab left behind stays open.
_Avoid_: redirect, hop, handoff

**Target**:
The control a tour step points at, in a Live tour or a Web tour.
_Avoid_: anchor (in anything an author reads; it is the developer word for a Live tour's registered control), element, hotspot

**Page bar**:
The Spartboard bar an author sees on the website while fixing a step, recording into a tour or checking one. It says what is happening and what to do next. A learner never sees it.
_Avoid_: toolbar, overlay, author panel

**Check**:
A run of a Web tour on its real site that reports, step by step, whether each Target was found. An author's Check presses the site's real controls; a learner's tour never does.
_Avoid_: test, validate, dry run (that is the connector's word for a Live tour)

**Check value**:
What a Check types or chooses on a Type or Choose step, set by the author and never shown to a learner. Never a password.
_Avoid_: sample text, test data, default value

**Steps view**:
The read-only version of a Live tour or Web tour: every step with its picture and words, opened with "View steps" and readable without running the tour.
_Avoid_: reader, guide, article

**Getting Started**:
The set of Live tours that sets up a new teacher, plus the page in the sidebar that lists them with that teacher's progress. It can always be reopened.
_Avoid_: onboarding (in anything a teacher reads), setup wizard

**Essentials**:
The first Getting Started tours, offered one after another on a teacher's first day.
_Avoid_: required steps, basics

**Next steps**:
The remaining Getting Started tours, taken in any order whenever the teacher likes.
_Avoid_: advanced, optional tours

**Sparty**:
Spartboard's mascot, who appears on every step of a Live tour as the visible guide. Turning him off removes him and nothing else, so no tour's words depend on him.
_Avoid_: assistant, helper, avatar

## Boards and widgets

**Group**:
Widgets joined so they move together on the board. Started from the chain (link) button on a widget's toolbar. Grouping never changes what a widget does.
_Avoid_: link (for a Connection), bundle

**Connection**:
A teacher-made relationship between widgets on one board that makes one widget act when another does something. Started from the connect button on a widget's toolbar, never from a widget's settings.
_Avoid_: link, nexus, trigger (for the whole relationship)

**Connect mode**:
What the board enters after the Connect button is pressed: widgets that can join glow, and each one the teacher clicks gets the next number until Done.
_Avoid_: link mode, group mode (that is for Groups)

**Sequence**:
A Connection that runs steps in order, where each step waits for the one before it to finish and the whole list can repeat. "Next name, then Shareout timer, then Transition timer, repeat" is one Sequence.
_Avoid_: chain, routine (Instructional Routines is a widget), automation

**Step**:
One numbered card in a Sequence: a widget action, plus any side cards that happen at the same moment. The arrow under it says what moves the Sequence on: the step's widget finishing (a timer ends), right away, the Next button, or a few seconds later.
_Avoid_: event, stage

**Wait step**:
The pause behind an arrow set to "After a few seconds". It is saved as a step with no widget, and the editor shows it on the arrow, not as a card.
_Avoid_: delay, timer step

**Follow**:
A Connection where one widget keeps matching another the whole time, not at a moment: Music plays while a Timer runs, a QR code shows what a Text widget says. In the editor it is a side card beside the step that starts its leader.
_Avoid_: sync, live link, mirror

**Current name**:
In the Randomizer's shuffle list, the highlighted first name that isn't done. "Next name" marks it done and highlights the one after it; locked names are skipped.
_Avoid_: active name, selected student

**Run**:
One pass of a Sequence from the moment a teacher starts any of its steps by hand until it stops. A Run belongs to the device it started on; other open copies of the board only show it.
_Avoid_: session (that is a student activity), playback

## Designing widgets

**Playground**:
The admin-only canvas where an admin lays out how a widget should look. Nothing done there changes a real widget, board or teacher's data.
_Avoid_: sandbox, editor, design board

**Sketch**:
A saved Playground layout that an agent reads to build the real change: which real components sit where, with what words, plus a picture of it.
_Avoid_: mockup, design, prototype

**Unpack**:
Turning a working widget on the Playground into an editable copy, where each of its buttons, labels and boxes can be moved, restyled or deleted on its own. The working widget is not changed.
_Avoid_: explode, decompose, flatten

**Frame**:
One widget-sized window on the Playground, holding a working widget, an Unpacked copy or a blank shell. A Sketch can hold several Frames side by side to compare layouts, and marks one as the chosen one.
_Avoid_: artboard, widget (for the Frame itself), canvas

**Shell**:
The empty structure every widget of one kind shares, put in a Frame to design from scratch: Standard (header, content, footer), Library, Assignment views (monitor, Live view, results, grader) or Fill (edge to edge).
_Avoid_: template, blank widget, skeleton

**Piece**:
One thing placed inside a Frame: a real Spartboard component, a line, a shape or a run of text.
_Avoid_: element (that is avoided for Live tour Targets), layer, block, node

**Instruction for Claude**:
A sticky note or arrow on a Sketch telling the agent who builds it what to do ("this collapses below 300px"). Added with the "Tell Claude" button. It is never part of the layout.
_Avoid_: note (that is a Support note or PLC notes), comment, callout (that is GL Studio's)
