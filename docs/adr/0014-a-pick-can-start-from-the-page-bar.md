# A pick can start from the Page bar

Fix on site and Retake no longer need the side panel. The extension opens the step's page in the tour's one site tab and shows the Page bar there; pressing **Pick the control** on the bar makes the next click on that tab the pick, and its picture and clues go straight to the editor. Until now recording and screen capture started only from a button in the side panel and stopped when the panel closed ([CHROME_EXTENSION.md](../plans/CHROME_EXTENSION.md)), which left the author on the site with a status line that said "click the right control" and nothing that worked until they found and opened the panel. Paul chose on 2026-11-29 to put these controls on the page.

The rule's purpose is kept: a web page, SpartBoard included, still can't start a capture. `recorder/fix` only opens a tab and shows the bar. The capture starts from a real press on the bar, which the extension draws in a closed shadow root in the fix's own tab, on a staff profile, while the tour is open in an editor.

## Consequences

- One click is captured, then recording stops, as a side-panel fix already did. Closing the site tab, pressing Cancel, or closing the tour ends it.
- The picture is not reviewed in the side panel before it leaves the extension. The saved blur settings still blur the page before the picture is taken, and a page that can't be blurred still gets no picture. Blur boxes are drawn afterwards in SpartBoard.
- A SpartBoard page can now make the extension open and focus an `https:` tab of its choosing with the bar on it. It could already open any `https:` tab by starting a tour.
- A recording started from the side panel takes over from a bar on the same tab; the fix stays pending in the panel.
- Amendment (2026-11-30, protocol 18): Record from here uses the same bar. **Start recording** starts it, every click until **Done** is sent to the open tour as it is made, and closing the tab or the tour ends it.
- Amendment (2026-11-30, protocol 20): **Pick the right control** on a check's tip is a third such press. It is drawn by the extension's own overlay in the check's tab, starts a one-click pick there, and is offered only in an author's check that runs itself.
- Plan: [WEB_TOUR_EDITING.md](../plans/shipped/WEB_TOUR_EDITING.md) S5a and S5b.
