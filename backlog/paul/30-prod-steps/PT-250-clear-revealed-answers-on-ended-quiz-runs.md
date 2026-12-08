- [ ] **PT-250 🤖 Clear revealed answers on ended quiz runs** (security #1, #6186, prod write). Ending a run now clears `revealedAnswers`; runs that ended earlier still hold them.
  > On prod, count `quiz_sessions` with `status: 'ended'` that still hold `revealedAnswers`: dry run with the count, then remove the field after I say go.
