- [ ] **PT-484 🤖 How student tokens outside Orono fit their class ids.** Blocks AB-573 and AB-574. A student's sign-in token can hold only 1000 bytes of claims. Outside Orono each class id gains a district prefix (`lakeview:`). Measured for 20 classes with 36-character ClassLink ids in Lakeview:
  - Raw ids only, as today: 865 bytes. Fits.
  - Raw plus prefixed, as AB-572 mints: 961 bytes, but only 2 of the 20 classes get their prefixed id.
  - Prefixed only, the goal of AB-574: 1045 bytes. Over the cap.

  So once sessions store prefixed ids (AB-573), a student with many classes would miss work in some of them, and dropping the raw ids (AB-574) doesn't fix it. Pick one: fewer class ids per token (for example 15 instead of 20), a shorter district prefix (a short code instead of the org id), or class ids kept outside the token (rules read them from a per-student doc, which costs a read per check).

  > Show me the three options for fitting class ids in student tokens outside Orono, with what each costs, ask which one I want, then add the answer to AB-573 and AB-574.
