- [ ] **PT-454 🤖 Check prod has no other district with a verified domain** (release 2026.12.12, #7704). Sign-in now stamps a district id from the first verified domain match, and a district other than Orono with no plan gets the smallest package (fewer widgets, no AI). The dev copy of prod config shows only `orono`. A prod read needs your OK:

  > Read-only on prod: list `organizations/*` and each one's `domains` docs with `status == 'verified'`. Report any org other than `orono`, and any other org that has verified `orono.k12.mn.us`. Change nothing.
