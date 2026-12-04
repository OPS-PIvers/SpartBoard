# Sketches are real components, not drawings

A Playground Sketch is saved as a tree of real SpartBoard pieces: Shells, shared components from `components/common` with their props, basic boxes, lines, dividers, text and icons, all styled only with our design tokens, plus Instructions for Claude. It is not a freeform drawing with any colour, font or pixel value. We chose this because a Sketch exists to be built by an agent: every Piece maps one-to-one to a component or class, so nothing has to be guessed from pixels, and Claude can draft Sketches through the connector from the same parts. The cost is that the Playground cannot show a colour, size or component we don't have yet. Adding a token or a component comes first, then the Sketch.

## Consequences

- Each shared component needs a Piece manifest entry (editable props and a default), and a static test fails when a new one has none or no written exemption.
- Pieces nest and lay out in rows or columns with a gap, so the tree maps to real flex and grid code, not absolute positions.
- The connector's Sketch tools read and write this tree. Changing its shape means migrating saved Sketches and updating those tools together.
- Revisit only if the Playground becomes a general design tool for things we don't build in SpartBoard.
