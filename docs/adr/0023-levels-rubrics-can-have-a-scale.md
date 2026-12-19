# Levels rubrics can have a Scale too

ADR 0016 kept the Scale to scoring guides because a 40-point Levels rubric needs 41 rows and Total points already rescales it evenly. Neither reason holds up: a long table is only long, and Total points can't express a curve such as a 4-level proficiency rubric where 2 of 4 is worth 75%. Nothing in grading, the Gradebook, Schoology push or Analysis looked at the rubric type; they all read the Score from the one shared conversion. So a Levels rubric now takes the same Scale, the same editor table and the same math as a scoring guide, behind the `levels-rubric-scale` preview flag. Decided 2026-12-10. It replaces the "Levels rubrics get no Scale" sentence of ADR 0016.

## Consequences

- `rubricScale`, `scaleRows` and the server's `rubricScoreToScoreOf` no longer check for scoring-guide parts; any rubric whose Scale has one row per possible Rubric score converts through it.
- The flag gates only where a Scale is added: the editor's Add scale on a Levels rubric, and the connector's `scale` on a rubric without examples. A Scale already saved on a rubric is always applied, so a shared copy scores the same for everyone.
- Switching a scoring guide to Levels keeps its Scale for accounts with the flag and removes it (with the existing warning) for the rest.
