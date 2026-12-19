# The proficiency scale belongs to the Course

Whether a student "has got" a standard depends on a scale (level names and two cutoffs) and a way of combining evidence. The gradebook kept both in its settings configurations, which a teacher applies to classes. Once Analysis works without the gradebook, that home doesn't exist for most teachers, and keeping a second scale in Analysis would let the same student read Proficient in one place and Approaching in the other. We set the scale and method once per Course, edited in Analysis, and the gradebook reads them. We chose a Course over a teacher-wide setting because AP Biology and Biology 9 can grade mastery differently, and over a per-Class setting because linked sections of one Course must agree. Decided 2026-12-09; the plan is [ANALYSIS.md](../plans/shipped/ANALYSIS.md). It replaces the scale and method half of the gradebook plan's D16 and D17.

## Consequences

- Gradebook settings configurations no longer carry a scale or method; the settings modal shows the Course's setting read-only.
- Existing configurations seed each Course's first setting, falling back to the district scale when its Classes disagree.
- PLC targets still use their PLC's own cutoffs.
