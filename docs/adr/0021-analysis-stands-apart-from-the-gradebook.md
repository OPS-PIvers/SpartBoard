# Analysis stands apart from the gradebook

The gradebook's Data analysis tab already charted scores by class, student and standard, but it could only be reached with the gradebook switched on, and we haven't decided whether SpartBoard should have a gradebook at all. We made Analysis its own page, with its own preview flag and its own place in the sidebar, which works with the gradebook off; when the gradebook is on, its tab shows the same view rather than a second copy. We chose this over keeping analysis inside the gradebook, which would tie its future to a feature that may never open, and over building a separate analysis page beside the tab, which would leave two sets of charts to keep in step. Decided 2026-12-09; the plan is [ANALYSIS.md](../plans/shipped/ANALYSIS.md).

## Consequences

- Analysis reads the server's score index, so that index must run in prod even while the gradebook stays off.
- Gradebook-only ideas (categories, overall grade, what-if) appear in Analysis only when the gradebook is on. Nothing Analysis needs can live only in gradebook settings.
- If the gradebook is retired, Analysis keeps the cards, charts and student view; delete only the gradebook's grid and its settings.
