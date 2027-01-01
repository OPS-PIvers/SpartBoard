# Staff boards: a ready-made SpartBoard for principals and other non-teaching staff

Approved by Paul 2027-01-01 (grilling session, cloud). Nothing is built yet. Slice 1 waits on PT-704, and the pilot waits on PT-705.

## Problem

Building administrators want SpartBoard on their second screen: calendar, bell schedule, announcements, to-dos, notes. Today they get the teacher app. First sign-in gives an empty board, a Dock of classroom tools and a set of teacher tours, and they have to work out the rest. Front office staff, counselors and paras are in the same position.

The aim is plug and play. Someone in a non-teaching job signs in, answers a short setup, and has working boards for that job.

## Background facts (checked 2027-01-01)

Read from the code on `dev-paul`. Live data was not checked.

**Access**

- An Orono member with `roleId: building_admin` is mirrored into `/admins/{email}` by `functions/src/organizationMembersSync.ts` (`ADMIN_ROLES`). The client sets `isAdmin` from that doc's existence (`context/AuthContext.tsx`), and `isAdmin()` in `firestore.rules` does the same.
- So a building admin passes every admin-level preview. The rules let them write `feature_permissions`, `dashboard_templates`, `admin_backgrounds` and more for the whole district.
- `isSiteAdmin()` in the rules already leaves synced building admins out, so they don't reach other teachers' student responses. One read still uses plain `isAdmin()`: `keys/{keyId}` on a sub share, which includes `roster_supports` (each student's read-aloud and language).
- `isOrgOnlyAdmin` (`utils/superAdmin.ts`) already handles an org admin who has no `/admins` doc. Admin Settings then opens with the Organization tab only.
- Role `perms` on the Roles screen are display only. Access is written against role IDs.
- `buildingAdminScope` (`functions/src/plDistrict.ts`) and the scope check in `functions/src/supportStaff/adminRoute.ts` read the member doc, not `/admins`.
- Analytics (`functions/src/adminAnalyticsEndpoint.ts`) returns the whole district's snapshot to a building admin, including per-member emails.

**People**

- **Position** is already in the glossary: a job group set by admins as `positionId` on the member doc. The list is in `pl_config/settings`, which is Orono only. Professional Learning uses it to target Required work.
- Staff who are enrolled automatically come in as `teacher` with no buildings and no Position.
- One person has one role and can have several buildings.

**First sign-in**

- `FirstRunSetup` saves a fixed 12-tool Dock (`config/defaultDock.ts`).
- `StarterBoardGate` offers templates ranked by building and grade (`utils/starterBoard.ts`), behind the `starter-board` preview. Templates have no job field. A board made from one keeps no link to it.

**Widgets**

- **Calendar** reads the user's own Google calendars, pasted in by ID, with `calendar.readonly`. It is a list by day that loads once, with no Join link.
- **Schedule** copies the building's times once into an empty widget. Building settings already hold several named schedules and `dateOverrides`, but a copied widget never sees a later change.
- **Checklist** lives on one board, with no due dates. Google Tasks sync covers team action items only.
- **Text** notes live on one board.
- **Announcements** are written only in Admin Settings. Neither the rules nor the screen limits a building admin to their own buildings. Targeting matches the buildings a teacher selected in their profile, not their member record.
- **Lunch menus** are already in `lunch_menus/{schoolSite}`, filled by the Sync Lunch Menus workflow, but only Lunch Count shows them.
- No source of staff absences or sub coverage was found.

## Decisions

### Who it is for

- **N1. All non-teaching staff**, in four job groups plus a general one: Principals (principals, APs, deans), Front office, Counselors (with social workers), Support (paras, coaches, specialists) and Staff (everyone else).
- **N2. Position picks the experience and role decides access.** An admin matches each Position to a job group or to Teacher. A Position never grants access. Someone with the Building admin role and no Position gets the Principals group.
- **N3. With no Position on record, setup asks for the job.** The answer picks boards only. It is stored apart from the admin-set Position, so it can't change who gets Required work in Professional Learning. Admins see it on the staff list and can accept or correct it.
- **N4. Orono first, stored per district.** New data lives under `organizations/{orgId}`, so another district can turn this on later without moving anything.

### Building admin access

- **N5. Building admins are narrowed before any principal is invited**, in the security rules as well as the menus. They stop being mirrored into `/admins`.
- **N6. They keep, for their own buildings only:** building details and the staff list as now, announcements, bell schedules, the phone list, naming helpers, the Support staff tool, and Professional Learning reports.
- **N7. They lose** Analytics, district-wide settings (features, widgets, templates, backgrounds) and automatic access to previews.
- **N8. Helpers.** A building admin can name helpers for a building. A helper can post announcements (full screen included), set bell schedules and edit the phone list for that building. A helper gets no other admin access and can't name helpers.

### First sign-in

- **N9. A short setup, then the boards are ready.** Three steps, each filled in from what is on record:
  1. Job and building. Someone with several buildings picks a main one.
  2. Connect Google for Calendar and Tasks, then tick which calendars to show. It can be skipped.
  3. Tick what to show from the job's list. The boards arrange themselves to fit.
- **N10. Existing staff get one offer** at their next sign-in. Accepting adds the boards and the new Dock. Their current boards are never changed. Declining is remembered, and setup can be started later from Profile & Settings.
- **N11. Classroom tools are hidden** from the Dock, widget list and menus for these job groups. A "Show classroom tools" setting brings them back. This is a display setting, not an access rule.
- **N12. A changed job offers setup again.** It never changes boards by itself.

### Boards

- **N13. Starting boards**

| Job group    | Boards                          |
| ------------ | ------------------------------- |
| Principals   | My day, Building, Staff meeting |
| Front office | My day, Front desk              |
| Counselors   | My day, Student meeting         |
| Support      | My day, Building                |
| Staff        | My day, Building                |

| Board               | What is on it                                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **My day**          | Clock, Calendar in day view, bell schedule, To-do, Notes. Support also gets a Schedule of their own. Counselors and Support get a Caseload link if they have one. |
| **Building**        | Announcements, Lunch menu, Weather, building events, Countdown, key links.                                                                                        |
| **Front desk**      | Announcements, key links (attendance, absences, visitor sign-in), Phone list, Lunch menu, Weather, building events.                                               |
| **Staff meeting**   | Agenda text, timer, poll, QR code, links. Made for projecting, with no private widgets.                                                                           |
| **Student meeting** | Timer, Breathing, Drawing, Text. Safe to have on screen with a student, with no private widgets.                                                                  |

- **N14. They are regular boards.** People can move, add and remove anything, and the widgets are the ones teachers use.
- **N15. District admins edit the templates**, next to today's board templates in Admin Settings, with a new Job setting. Building details fill themselves in from the person's main building.
- **N16. When a template improves, people are offered the new version as an extra board.** Their own board is never changed. Each offer shows once per version.

### Widgets

- **N17. Calendar: day view.** Today as a timeline with a "now" line, the next event with the time left, and a Join button for Meet or Zoom. It refreshes every five minutes and when the tab comes back into view. Calendars come from a list to tick, not a pasted ID. The list view stays. Adding or editing events is out of scope.
- **N18. To-do: the person's own Google Tasks.** Add, check off, edit and set a due date. It starts on their main list, and they can switch lists. Without the permission it shows only a Connect button. There is no SpartBoard-only list.
- **N19. Notes: a private list of notes** that follows the person to any board. Text, checkboxes and links only. It is called Notes because "Notebook" is already a Library item.
- **N20. Notes may contain student information, so they stay private.** Only the author can read them. No AI, no sharing, no connector access, and "View as" can't open them. A short line points to Support notes or the student system for anything that belongs on record. Notes stay until the author deletes them or the account is removed.
- **N21. Bell schedule: one live source per building.** A building has day types (Regular, Late start, Assembly). Each day type holds one or more named sets, such as Grade 6 or Lunch B. Weekdays have a usual day type, dates can be set ahead, and today's can be switched at any time.
- **N22. Teachers can opt in to it.** The Schedule widget gets a "Follow building" choice. Existing Schedule widgets don't change.
- **N23. Announcements widget.** Everyone sees what is live for their buildings. Building admins and helpers can also write, schedule and end messages.
- **N24. The writer picks a small notice or full screen.** Small is the default. Full screen warns that it covers boards being shown to students. A message ends the same day unless they pick a date, and every message shows who sent it.
- **N25. Phone list.** Searchable names and extensions per building, edited by building admins and helpers.
- **N26. Lunch menu.** Today's menu for a building, from `lunch_menus`.
- **N27. More than one building.** Bell schedule, Lunch menu, Phone list and building events follow the main building. Each has a building picker, so a second copy can show another school. Announcements come from all the person's buildings.

### Privacy on screen

- **N28. One Hide button and shortcut** covers Calendar, To-do and Notes until pressed again. It stays on after a reload.
- **N29. Private widgets are left out of every share.** To-do, Notes and the Calendar day view never go into a shared, live, synced or sub copy of a board. The viewer sees an empty widget that says it is private.

### Rollout

- **N30. Principals first.** Narrow access, build the widgets and setup, pilot with one or two principals, then add the other job groups, mostly as templates.
- **N31. Off for everyone at release.** Pilot principals are added by name.

## How it works

### Narrowing building admins (N5 to N7)

- Take `building_admin` out of `ADMIN_ROLES`. Building admins then land on the `isOrgOnlyAdmin` path that other districts already use.
- **Changing the list does not remove anyone.** `computeAdminAction` deletes an `/admins` doc only when it sees someone lose an admin role. With the new list, a building admin never counts as having had one, so their doc would stay for good, even if they later changed job. So:
  - make the sync delete any doc it created whenever the member is no longer eligible, whatever the previous role was;
  - add a script that removes existing synced building admin docs, with a dry run that prints each name.
- Hand-made `/admins` docs have no `source` field and are left alone. The script lists any that belong to a building admin, because those people would keep full access.
- Add the N6 tools to the `isOrgOnlyAdmin` version of Admin Settings.
- Drop `building_admin` from the Analytics endpoint and from the `analytics` rule.
- The sub-share `roster_supports` read closes by itself, because it depends on `isAdmin()`. Add a rules test that proves it.
- Check every server read of `/admins`: `authz.ts`, `adminAiLimits.ts`, `viewAs.ts`, `plcMembership.ts`, `plcSettings.ts`, `studentEmailIdentity.ts`, `plRoles.ts`, `subShareAccess.ts`, `mcp/eligibility.ts`, `quizDriveKey.ts`, `devSyncExport.ts`. `studentEmailIdentity.ts` uses it to decide who is staff, so confirm a building admin still counts as staff by another route.

**Two tools they keep sit behind admin-level previews.** Once building admins stop being admins, `support-staff` and `professional-learning` disappear for them. Before the prod release, each flag needs the building admins on its Beta list. An entry at Admin level ignores the list, so the level has to be Beta (PT-704).

**Building calendars and weather refresh only while an admin has the app open** (`AdminCalendarFetcher`, `AdminWeatherFetcher`). With fewer admins they may refresh less often, and the Building board depends on both. Slice 1 measures this on dev. If it matters, move the refresh to a scheduled function.

### New data

| Path                                                  | Holds                                                         | Read                                               | Write           |
| ----------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------- | --------------- |
| `organizations/{orgId}/staff_boards/config`           | Position to job group                                         | district staff                                     | district admins |
| `organizations/{orgId}/members/{email}.reportedJob`   | The answer from setup (N3)                                    | as the member doc                                  | function only   |
| `organizations/{orgId}/bell_schedules/{buildingId}`   | Day types, sets, weekday defaults, dates                      | district staff                                     | function only   |
| `organizations/{orgId}/phone_lists/{buildingId}`      | Names and extensions                                          | district staff                                     | function only   |
| `organizations/{orgId}/building_helpers/{buildingId}` | Helper emails                                                 | that building's admins, and a helper for their own | function only   |
| `users/{uid}/private_notes/{noteId}`                  | One note                                                      | the author, never a view-as tab                    | the author      |
| `users/{uid}/userProfile/profile`                     | Main building, job group, setup state, "Show classroom tools" | as today                                           | as today        |

- **One function checks building access** for announcements, bell schedules and the phone list: a district admin, a building admin of that building, or a helper listed for it. Writes go through functions because `firestore.rules` is near its size and compile limits (`.claude/rules/firestore-rules.md`).
- **Announcements** stay in the `announcements` collection, so the existing overlay keeps working. Building posts use the function, which sets the building targets and sender itself and never trusts the client for either. Direct writes stay with district admins.
- **Announcement targeting** matches the buildings a teacher selected, so someone who never picked one misses building messages. Match the member record's buildings as well.
- **Bell schedules** start from the current building settings of the Schedule widget, which already hold named schedules and date overrides. A widget that follows the building stores only the building and set, never the times.
- **Private notes** never sit in the widget's config. Board copies, Drive backups, templates, the connector and shares therefore never carry them. They are added to account deletion and kept out of "Sync from prod".
- **To-do** calls Google Tasks from the browser with the existing on-demand permission flow (`ensureGoogleScope`). Nothing is stored in SpartBoard. Connecting it doesn't turn on team action item sync, which is its own choice.
- **The day view** keeps event details in memory only. Its config stores calendar IDs and display choices.
- **Config keys** for the new widgets belong to one board, as always (`.claude/rules/board-isolation.md`). None goes in `APPEARANCE_CONFIG_KEYS` except purely visual ones.

### Setup and templates

- Templates gain `jobGroups` and a version number. A board made from one stores the template ID and version, which is what N16 compares. Boards made before this have neither and get no offers.
- Template building values are placeholders filled from the main building when the board is made.
- Setup replaces `StarterBoardGate` for these job groups. Teachers keep today's path.
- Arranging uses the shared code in `functions/src/shared/boardLayout/`. PR #8493 adds a plan for how boards are arranged. Read it before slice 6.
- The teacher welcome card and Getting Started list don't show for these job groups. They get a short tour of their own boards, once the boards settle in the pilot.

## Flags

| Id or widget                                                     | Covers                                                                      | After launch |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------ |
| `staff-boards`                                                   | Setup, the offer, hidden classroom tools, job templates, new-version offers | keep         |
| `calendar-day-view`                                              | Day view, calendar picker, Join, refresh                                    | keep         |
| `building-bell-schedule`                                         | The building editor and "Follow building"                                   | keep         |
| New widgets: To-do, Notes, Announcements, Phone list, Lunch menu | `WIDGET_DEFAULT_ACCESS_LEVEL`                                               | n/a          |

All start at admin. After slice 1 principals are not admins, so the pilot needs each of these at Beta with the principals' names. The access change in slice 1 has no flag, because a security limit shouldn't be switchable. Its PR says so.

## Slices

Each slice is its own PR or small set, merged into `integration/staff-boards`, then one PR into `dev-paul`. Slice 1 is the exception. It goes straight to `dev-paul` and is released first.

1. **Narrow building admins** (N5 to N7). The sync, the cleanup script, Admin Settings for building admins, Analytics, and the check of every `/admins` read. Write the ADR for N2 and N5. It needs a second reviewer, because it changes access.
2. **Building access and helpers** (N8). The shared check, the helpers doc, and the screen to name them.
3. **Bell schedules** (N21, N22). The building doc and editor, then "Follow building" on the Schedule widget.
4. **Announcements** (N23, N24). The posting function, targeting by member buildings, and the widget.
5. **Personal widgets.** Calendar day view (N17), To-do (N18), Notes (N19, N20), then the Hide button and share exclusions (N28, N29). Notes needs a second reviewer for its rules.
6. **Setup and Principals boards** (N2, N3, N9 to N16). Position matching, Lunch menu (N26), setup, the Dock, templates with jobs and versions, and the three Principals boards.
7. **Pilot** with one or two principals.
8. **The other job groups.** Phone list (N25), then the Front office, Counselors, Support and Staff templates.

Slices 3, 4 and 5 can run at the same time once slice 2 has merged.

## How we'll know it works

- A new principal goes from sign-in to a working My day in under two minutes, without help.
- The pilot principals still have it open most school days after two weeks.
- Rules tests show that a building admin can't write district settings, post to another building, or read `roster_supports`, and that nobody but the author can read a note.

## Still open

- **Widget names.** In the widget list, Text is called Note, Checklist is Tasks, Calendar is Events and Lunch Count is Lunch. Notes, To-do and Lunch menu sit too close to those. Paul picks the final names before slice 5, and they go in `.claude/rules/ui-copy.md`. The names in this plan are working names.

## Before prod is switched on

- **PT-704:** who holds Building admin on prod, who needs to move to District admin, and the two Beta lists.
- **PT-705:** the district privacy review of Notes. Staff will write about students in them.

## Not in scope

- Staff absences and sub coverage. The boards link to the absence system. Connecting to it is its own plan, once we know what the system can export.
- Duty roster and drill log.
- Adding or editing Google Calendar events.
- Templates made by principals, and locked sections on a board.
- Emergency alerts. Announcements are not an emergency system, and nothing on screen should suggest they are.
- Other districts, beyond storing the data so they can come later.
