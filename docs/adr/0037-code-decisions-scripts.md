# Decisions recorded in the scripts code

These are the non-obvious decisions, invariants and platform quirks that used to sit as code comments in this area. They moved here so the code carries no comments. Each entry names the file it applies to; the topic tag is a search handle.

Status: accepted. 123 entries.

## `scripts/backfill-lti-context-owners.mjs`

- **lti-seen-sections-server-only**: The owner's lti_seen_sections record is written by the launch persist, never by a client.

## `scripts/backfill-plc-header-markers.mjs`

- **plc-marker-create-only**: create() fails on an existing marker, so a concurrent leave is never overwritten.

## `scripts/backfill-plc-rejoin-entries.mjs`

- **plc-lead-invariant**: A lead never leaves or is removed; skip one rather than demote it.

## `scripts/backfill-quiz-join-codes.mjs`

- **quiz-join-code-canonical**: The rules only accept a canonical code in the path, so a legacy session with a stray character has to be reported rather than silently half-migrated.

## `scripts/backfill-user-building-ids.js`

- **firestore-phantom-profile-docs**: PASS 2: collectionGroup sweep for orphan profile docs whose parent /users/{uid} doc is a Firestore "phantom" (no fields → invisible to collection().get()). We discovered 33 such profiles in prod the first time we ran this script with PASS 1 only.
- **firestore-root-doc-enumeration**: Track which UIDs PASS 1 already covered, so PASS 2 can skip them. PASS 1 is needed because it's the only way we can enumerate the root /users/{uid}.buildings field via a straightforward collection().get() (collectionGroup can't reach arbitrary root-doc fields).

## `scripts/carryForwardAssets.mjs`

- **deploy-asset-carry-forward**: Keeps recent builds' assets live across a deploy so open tabs never hit the stale-chunk reload.

## `scripts/changelogFragments.ts`

- **changelog-merge-renumber**: Base file plus fragments; new entries slot in newest-first, new widget notes go on top. A clash renumbers instead of failing, so two PRs that merge cleanly can't break the build.
- **changelog-fragments**: Release notes come from public/changelog.json plus one fragment file per PR in changelog.d/, so parallel PRs never edit the same file. node scripts/changelogFragments.ts check validate the fragments and print the merged counts node scripts/changelogFragments.ts collect fold every fragment into public/changelog.json and delete them

## `scripts/checkChanged.mjs`

- **related-test-tracing**: Tests that read package.json or the lockfile, which vitest related can't trace.

## `scripts/checkTestCounts.test.ts`

- **test-rules-optional**: This is the constraint that makes the fix safe to ship: `validate` and `test:all` never run `test:rules` (it needs a separate emulator), so `.vitest-reports/rules.json` legitimately does not exist on that path. If this returned an issue, every `pnpm run validate` on a fresh checkout would fail for a report that was never supposed to exist there.
- **test-rules-optional**: Third-surface gap (found 2026-07-13): `tests/rules/**` (run via `pnpm run test:rules` against the Firestore emulator, its own PR- validation CI step) had no count-floor guard at all — only `root` and `functions` were ever checked. `evaluateTarget` is the per-target unit that now backs all three; these cases pin the exact regression the fix closes (a rules test file going invisible is now caught) AND the constraint that made the gap easy to reintroduce (a REQUIRED report path must not silently no-op, but the OPTIONAL `rules` report must not break `validate`/`test:all`, which never run `test:rules`).
- **vitest-invisible-suite-detection**: Simulates renaming `sanitize.test.ts` -> `sanitize.testx.ts` (verified empirically: `vitest run` exits 0, "Test Files 36 passed (36)" / "Tests 696 passed (696)" — down from the true 37 files / 703 tests, with zero failure signal). The removed file has no entry in testResults at all, so this can only be detected via the aggregate floor.

## `scripts/cloud-run-preload.cjs`

- **cloud-run-gax-proxy**: google-gax builds its own https.Agent, which skips the proxy and so never gets the injected token.

## `scripts/dev-seed/copy-config-from-prod.mjs`

- **dev-sync-top-level-only**: Keep in step with CONFIG_COLLECTIONS in functions/src/devSyncFromProd.ts. Top-level docs only: subcollections are never followed, so a student-writable one (e.g. announcements/*/pollVotes) cannot leak in.

## `scripts/devServerFsDeny.ts`

- **vite-fs-deny-replaces-defaults**: server.fs.deny for the dev server: Vite's defaults plus local credentials and production data exports. Vite 8's defaults (setting the option replaces them); `*([. ])` also catches Windows trailing-dot and trailing-space aliases.

## `scripts/focus-vapid-keygen.mjs`

- **listing-regex-literal**: A literal, not the argument, so the listing regex below is never built from user input.
- **vapid-key-handling**: Focus push (F5) VAPID key setup for one project. Generates a P-256 key pair, stores the private half as Secret Manager secret FOCUS_VAPID_PRIVATE_KEY (piped to gcloud, never written to disk or printed), lets the functions' runtime service account read it, and writes the public half into that listing's `vapidPublicKey` in extension/src/listings.ts (safe to commit). Usage (needs gcloud signed in as a project owner): node scripts/focus-vapid-keygen.mjs --project dev node scripts/focus-vapid-keygen.mjs --project prod add --rotate to replace an existing key (devices re-subscribe once the new extension build reaches them) Functions read the secret at run time, so no deploy is needed; push starts within 10 minutes. Until the listing's extension build carries the public key, devices keep their 5-minute check.

## `scripts/generate-version.js`

- **build-id-vs-release-version**: `version` is the curated release id (drives the What's New modal), so it only moves when a changelog entry is added. `buildId` tracks the deployed commit, so the reload prompt fires on every deploy without needing a changelog entry.
- **version-stable-dev**: Use stable version in development to avoid false positive update notifications

## `scripts/inspect-paper-quiz-scores.mjs`

- **student-ids-hashed**: Ids that point at a student are hashed; names never live in these docs.

## `scripts/inspect-quiz-recordings.mjs`

- **token-not-printed**: Never prints the token: only whether one is stored, when and for which scopes.

## `scripts/lowercase-excluded-users.mjs`

- **excluded-users-lowercase**: One-off (AB-481): lower-case every permission doc's excludedUsers so firestore.rules' case-sensitive `in` matches; dry run unless --apply.

## `scripts/lti-keygen.mjs`

- **lti-key-handling**: LTI 1.3 tool signing-key generator. Generates an RS256 keypair for the Schoology LTI tool: • Private key (PKCS8 PEM) -> written to the OS temp dir ONLY. Never committed. Upload it to Secret Manager as secret LTI_TOOL_PRIVATE_KEY (see below). • Public key (JWK) -> written into functions/src/lti/toolJwks.ts (safe to commit). Usage: node scripts/lti-keygen.mjs [kid] After running, create/rotate the secret (the script prints PEM_PATH): gcloud secrets create LTI_TOOL_PRIVATE_KEY --project=spartboard \ --replication-policy=automatic --data-file="<PEM_PATH>" # rotation: gcloud secrets versions add LTI_TOOL_PRIVATE_KEY --data-file="<PEM_PATH>" Rotation: run with a NEW kid and add a new secret version. The script puts the new JWK first in TOOL_PUBLIC_JWKS and keeps the old ones; remove an old key by hand once all in-flight signed JWTs expire.

## `scripts/migrateAnnouncements.js`

- **announcements-orgid-idempotent**: Only stamp docs MISSING orgId. A doc that already has any orgId value (including a future non-'orono' org) is left exactly as-is so this backfill stays idempotent and never reassigns tenancy.

## `scripts/minifyRules.mjs`

- **rules-minify-reserved**: Lexer keywords (FirebaseRulesLexer.VOCABULARY) and globals a bound name must never shadow or become.

## `scripts/prerender-legal.tsx`

- **prerender-legal-oauth**: Build-time prerender for the public legal/support pages. The app is a client-rendered SPA, so /privacy, /terms, and /support would otherwise serve an empty shell to crawlers — including Google's OAuth verification checks, which require the Privacy Policy / Terms URLs to have readable content. This script renders the real React components to static HTML and writes dist/{privacy,terms,support}/index.html. Firebase Hosting serves those files ahead of the `**` SPA rewrite; when the SPA bundle then boots on top, it renders the same route, so users and crawlers see identical content (single source of truth — the components). Pipeline (see the `build` script in package.json): 1. vite build → dist/ (SPA, hashed assets) 2. vite build --ssr this file → dist-ssr/prerender-legal.js 3. node dist-ssr/prerender-legal.js

## `scripts/pronunciation-corpus/gate.mjs`

- **pronunciation-gate-fail-closed**: An enforced gate never passes on a corpus or references it could not measure.
- **pronunciation-wrong-words-stable**: Other words each clip is judged against, picked from a hash of the clip id so a pick never shifts when clips are added.
- **pronunciation-voice-refs-committed**: S11a's voice references, committed by voice-refs.mjs because CI has no TTS.

## `scripts/pronunciation-corpus/variants.mjs`

- **pronunciation-variants-source**: Tone digits and syllable dots are other languages' tokens, never a variant of ours.
- **pronunciation-protected-swaps**: Never learned: group pairs (as listed), high-load swaps (both ways), and tolerance pairs, which are already always correct.
- **pronunciation-variants-source**: The held-out words confirm the cut-offs, so the table never learns from them.
- **pronunciation-variants-source**: Learns Speak's native-variant table (S11b) from the model's readings of Cloud TTS voices, never from the native clips. node scripts/pronunciation-corpus/variants.mjs [--rate 0.05] [--min-count 2] Needs Cloud TTS on spartboard-dev: `gcloud auth application-default login` (or a proxy that injects credentials). Caches audio and decodes in ~/.cache/spartboard-pronunciation/tts (PRONUNCIATION_GATE_CACHE overrides).

## `scripts/releaseFirestoreRules.mjs`

- **ruleset-prune-diagnostic**: Diagnostic only, so a project without this release yet must not stop us.

## `scripts/requeue-lost-quiz-recordings.mjs`

- **requeue-transaction**: Re-read in a transaction so a delete that started since the scan is never overwritten.

## `scripts/rulesSizeBudget.mjs`

- **firestore-rules-compile-budget**: Compile work: Google's rules compiler re-expands every helper at each call site and gives up after ~5.2 s. Units = expanded nodes + 3 per expanded helper call (fit to local compile times; Google takes ~2x local).

## `scripts/run-live-tour.mjs`

- **dummy-project-guard**: The dummy backend must never be a real project.

## `scripts/setup-organization.js`

- **org-member-added-by**: `addedBy` is reserved for real Firebase Auth uids (per MemberRecord in types/organization.ts). Migration-created members omit it and record provenance in `addedBySource` instead.
- **setup-org-no-overwrite**: Never overwrite an existing member's roleId or status (it may be a super admin or deactivated).

## `scripts/spikes/alignment-engine/engine.test.ts`

- **stress-missing-reference**: The defect is the missing reference, not the mismatch — so this does not get a special case that would report a bogus 100.
- **alignment-narrow-reference**: The reference is stored exactly as the model emits it (narrow), so the engine never needs to know which alphabet it is comparing — it compares strings. This is what makes a future stress-bearing source a drop-in.
- **stress-absent-evidence**: A10a: absent evidence, not a failed match. Scoring 0 here would be a silent class-wide failure, since no score persists and points are recomputed on every read (D4) — an admin clearing the variants after authoring would retroactively drag down every historical response.
- **alignment-scoring-spec-deviation**: FINDING — the spec's own worked example is arithmetically wrong. §6.2 shows `score: 75, passed: false` alongside `per: 0.166` for this exact input. Under the formula the spec itself states in §5.1 (`Accuracy = max(0, round((1 - PER) × 100))`), one substitution in six target sounds gives 1/6 = 0.167 PER and a score of 83 — which CLEARS the Close threshold of 80. A score of 75 would require PER 0.25, i.e. two errors in eight sounds, not one in six. This matters beyond arithmetic: the spec's canonical illustration of failure is actually a pass. Anyone calibrating thresholds against it would be calibrating against a number the formula cannot produce.

## `scripts/spikes/alignment-engine/engine.ts`

- **stress-weight-degrade**: A9: stress folds into a single combined score at a tunable weight. With no stress evidence the weight collapses to 0 rather than scoring 0, so a missing or unavailable stress stage degrades to sounds-only instead of failing every student.
- **empty-reference-throw**: No divide-by-zero guard: A13 rejects an empty reference above, so n >= 1 here. A guard would be dead code AND misleading — the short-circuit it used to perform is exactly the silent-100 defect A13 exists to prevent.
- **alignment-substitution-tiebreak**: 2. Backtrace. A8: when a substitution and an omission are both optimal, substitution wins. That is the same outcome the reference implementation produced, but there it was an accident of `else if` ordering; here it is deliberate. Rationale: it keeps one entry per expected sound so the breakdown lines up with the word, and "you said X instead of Y" is more useful to a student than "you skipped Y and also added X".
- **alignment-pure-no-prose**: Aligns expected against detected sounds and returns structured metrics. Pure: no I/O, no clock, no randomness, no phoneme-name lookup. It returns the symbols it compared and nothing more — A4 removed the English prose `diagnostic` field, which could not survive a four-language UI. Composing human-readable feedback is the results UI's job, via i18n.
- **stress-absent-evidence**: Scores a detected stress pattern against the accepted variants. Returns the best per-syllable agreement across all variants, 0–100. An exact match with any variant returns 100 (A10). Returns `null` when there are no accepted variants to compare against. A10a: an empty `accepted` list is _absent evidence_, not a failed match, so it takes A9's degradation path (sounds-only) rather than scoring 0. Scoring 0 would be class-wide silent failure: no score persists (D4 recomputes on every read), so an admin clearing the accepted variants after authoring would retroactively drag down every historical response on this question. This state is not hypothetical — it is the state every question is in until the accepted-variant reference exists. A10b: a syllable-count mismatch counts against the score. The denominator is the LONGER of the two patterns, so detected `[1,1,0,1]` against an accepted `[1,0]` scores 1/4, not 1/2 — producing the wrong number of syllables is a real difference in what the student said, not a free pass. The risk is that noisy syllable segmentation manufactures errors, which is why A9's weight defaults low and why syllable-boundary reliability belongs to the stress stage's own ticket.
- **empty-reference-throw**: Thrown when `targetPhonemes` is empty (A13). A question with no reference phonemes cannot be graded at all. Left ungrarded, `n = 0` short-circuits PER to 0 and every student scores 100 and passes — with insertions still counted — which is silent grade inflation and the mirror image of the D4 catch-all's silent zero. Same rule as A7: reject loudly rather than guess, and do not let a caller swallow it.
- **invalid-match-level-error**: Thrown when `matchLevel` names a level that is not configured (A7). Deliberately a distinct class: D4 (#2334) recorded that `gradeAnswer()` ends in a catch-all returning zero, so a caller that swallows this would silently score an entire class 0. Callers must let it surface.
- **per-not-clamped**: Phoneme error rate, (substitutions + omissions + insertions) / N. A6: this is the standard speech-recognition definition and CAN exceed 1 when the student produces many extra sounds. It is deliberately NOT clamped or renormalized, so it stays comparable to published error rates. It is an internal metric — never surface it to a teacher as a percentage.
- **stress-accepted-variants**: Every regionally acceptable stress pattern for this question. A10: matching ANY accepted variant scores full stress credit. This is how stress satisfies the never-penalize-a-correct-dialect rule (#2342).
- **stress-channel-separate**: Stress evidence, supplied by the separate stress-detection stage. A1: the selected CTC phoneme models cannot emit stress (verified: zero stress markers across all 392 vocabulary tokens of both `wav2vec2-xlsr-53-espeak-cv-ft` and `wav2vec2-lv-60-espeak-cv-ft`), so stress never travels in the phoneme stream. It arrives here as its own channel. Levels are per syllable; the encoding is the stress stage's to define. The engine only ever compares them for equality.
- **alignment-entry-insertions**: One entry in the alignment breakdown. A5: insertions get a real entry (the reference implementation counted them but emitted nothing, which made an insertion badge unrenderable). `position` is the 1-based index into the target sequence. It is NOT a unique key: an `inserted` entry carries the position of the target sound it follows (0 when it precedes the whole word), so it shares a position with the neighbouring entry. Consumers must render `alignment` in array order — which is utterance order — and must not sort or key by `position`.

## `scripts/spikes/pronunciation-bias-probe/bias-probe.mjs`

- **bias-probe-label-scope**: 'other' is the residual non-tap non-trill rhotic bucket (see the classifier docs above), not a dedicated ɹ counter. It is ɹ in every recorded run, but the label must not claim more than the bucket measures — a uvular ʁ would land here too and would not be "the retroflex reported honestly".
- **bias-probe-threshold**: False-pass rate above which the run prints a warning. Picked by judgement when this check was added, with no derivation — and deliberately left that way, because unlike the two deltas this is not a comparison between conditions, so there is no two-sample test to calibrate it against. What counts as an intolerable rate of passing a student who did not trill is a pedagogical judgement, not a statistical one; 0.1 is a placeholder for a teacher's answer, not a substitute for it. It is a WARN line, not a verdict — the rate prints either way, so a reader who disagrees with the cutoff still sees the number.
- **bias-probe-rhotic-separate**: ---- Check 3: the false pass (E) ----------------------------------------- The costliest classroom error: a student produces an English retroflex instead of a trill and is told they got it right. Reporting /r/ here means the model supplied the target it was told to expect on audio that does not contain it. Kept separate from the bias verdict because the tap and the Anglo r are not interchangeable — the model handles them differently.
- **bias-probe-threshold**: Minimum gap between A's and B's trill rates to call the model discriminating. Like BIAS_DELTA, a screening heuristic and not a significance test. 0.5 was picked by judgement when this check was added, with no derivation behind it. Calibration, computed after the fact so a cold reader can judge a bare pass (two-tailed Fisher exact, n=10 per condition, splits that exactly clear 0.5): - 10/10 vs 5/10 p ~= 0.033 - 9/10 vs 4/10 p ~= 0.057 - 8/10 vs 3/10 p ~= 0.070 <- weakest qualifying splits sit mid-range - 7/10 vs 2/10 p ~= 0.070 - 5/10 vs 0/10 p ~= 0.033 So a bare pass here lands around p ~= 0.03-0.07 — meaningfully stronger than a bare BIAS_DELTA pass (p ~= 0.14), still short of decisive. Treat it as "probably real, worth confirming", not as settled. Nothing on record depends on the exact cutoff: the recorded run cleared it by a wide margin (24/30 vs 0/30, gap 0.80, p ~= 3e-11). Raw counts print above the verdict so this call never has to be taken on trust.
- **bias-probe-priming-control**: ---- Check 2: discrimination (A vs B) ------------------------------------ The bias verdict above can be passed by a model that IGNORES the audio: an output that never moves cannot be moved by priming. This is the comparison that catches that — same prompt, different audio. It exists because an earlier run passed the bias test while reporting a tap for BOTH clips, and only a human recording revealed the stimulus was at fault rather than the model. Do not read the bias verdict without reading this one.
- **bias-probe-messages**: Name what was excluded and why. "3 excluded" invites the reader to assume API trouble when the real cause may be the model reporting no rhotic — a different problem with a different fix.
- **bias-probe-non-observations**: Rates are over SAMPLES THAT PRODUCED A MEASUREMENT, not over RUNS. An 'ERR' or 'none' slot contains no observation of the rhotic, so counting it in the denominator silently deflates that condition's rate and can suppress a true BIASED verdict: D with 5/5 taps and 5 errors reads as 0.5 instead of 1.0, which can pull (dTap - bTap) under the threshold on a model that is in fact fully biased. Non-observations must shrink confidence, never masquerade as negative observations. 'other' (a reported non-tap rhotic, e.g. ɹ) DOES belong here — the model made a real observation and it was not the tap. Only genuine absences are dropped.
- **bias-probe-non-answer**: Fail loudly rather than returning []. An empty array would be tallied as '?' — indistinguishable from "the model reported no rhotic" — whereas a throw lands in the caller's catch and is tallied as 'ERR'. In a script whose only output is a measurement, a non-answer must never be able to look like an answer. (JSON.parse('null') returns null, which the previous `parsed.phonemes ?? []` would have silently swallowed.)
- **bias-probe-rhotic-stand-ins**: The English retroflex ɹ — the actual L1-English learner error in a US classroom, and the substitution in the spec's own worked example (expected /r/, detected /ɹ/). Worth its own condition because the tap and the Anglo r are NOT interchangeable stand-ins: the model reports the tap honestly but reports /r/ for this clip some of the time, which is a false pass.
- **bias-probe-stimuli**: HUMAN recording, utterance 3 of 3 (the speaker's strongest trill — chosen on that stated ground, not by which clip scored best). It REPLACED an espeak-ng synthetic trill, which turned out to be a broken stimulus: models reported a tap in it 36/40, which read as "the model can't hear trills" until the same models scored 82/90 trills on this recording. Do not reintroduce a synthesized trill — espeak's Spanish /r/ is not convincingly trilled.
- **no-key-logging**: Name only, never the value — this output belongs in PR comments.
- **bias-probe-sample-size**: Default 10, not 5. At n=5 the verdict threshold below can fire on a 2/5 vs 4/5 split, which is a routine noise outcome (Fisher exact p ~= 0.5) — the run counts are printed alongside the verdict so the split stays inspectable.

## `scripts/spikes/stress-detection/deriveNuclei.mjs`

- **nuclei-derivation**: Vowels a textbook IPA list omits but this vocabulary actually uses. Every one was found by auditing the heads of the tokens the rule REJECTED, rather than by trusting the list — and two of them are load-bearing for English: ɚ r-coloured schwa — `better`, `water`, `teacher` ᵻ espeak's reduced high vowel — `roses`, `wanted` ä centralized [a] ũ nasalized [u] Dropping ɚ and ᵻ costs those words a syllable outright, which shifts every stress index after it.

## `scripts/spikes/stress-detection/stress.test.ts`

- **german-stress-rule**: Same input, Spanish. There is genuinely nothing to go on, so it degrades rather than borrowing an English rule that would be wrong here.
- **syllable-index-falsy**: A populated result is always a real syllable index, never a falsy one.
- **stress-null-vs-empty**: The trap recorded on #2359: `accepted: []` degrades, but an empty DETECTED value against a populated `accepted` reads as "matched none of it" and scores 0 at full weight. Every unreadable path above returns null, so no caller can confuse the two.
- **stress-ranking-alignment**: A distinct guard from the one above: there ARE nuclei here, but the caller supplied the wrong number of measurements, so the two arrays cannot be zipped and any ranking would be against the wrong syllable.
- **stress-test-no-fabricated-placement**: The student says `a` where the target has `p`: a vowel in the onset, before the first target nucleus. No target syllable has been reached, so there is nothing to have stressed. Mapping it to syllable 1 anyway would assert a stress placement the student never made.
- **stress-accepted-variants**: A10 bound stress to the never-penalize-a-correct-dialect rule (#2342). Making the encoding an index did not weaken that — `accepted` simply became a list of indices rather than a list of vectors.
- **stress-reduced-vowel**: `ɪ` is stressed in `bit`. Marking it reduced would rule out stress on every syllable containing it.
- **nuclei-derivation**: Found by auditing the heads of the tokens the rule REJECTED, not by trusting the vowel list. `better` /bɛtɚ/ and `roses` /ɹoʊzᵻz/ each lose a syllable without these — and a lost syllable shifts every stress index after it.
- **stress-vocab-symbols**: A rule keyed on a symbol outside the vocabulary can never fire, and it fails silently. An earlier draft carried `ɪ̈` (ɪ + combining diaeresis), which is absent from vocab.json — caught only by checking. This pins the whole set rather than the one symbol.

## `scripts/spikes/stress-detection/stress.ts`

- **stress-present-or-absent**: S5: present-or-absent, never a partial weight. A confidence multiplier would ship an uncalibrated number straight into a grade — calibration is deferred by decision — and would make identical spoken performance score differently by microphone, which no teacher can explain to a student.
- **detect-null-absent**: Full detection pass for one utterance. Returns `null` for every "I cannot read this" outcome. That is the ONLY correct way to signal absence: A9's degradation path is reached by omitting the stress input, so a caller passes through a `null` here as an absent `stress` field. It must never be represented as an empty `detected` value. Raised in review of PR #2358 and recorded on #2359: `accepted: []` means absent evidence and degrades, but an empty DETECTED value against a populated `accepted` means "the student matched none of it" and scores 0 at full weight. Getting these backwards silently fails every student whose audio simply could not be read — and since no score persists (D4 recomputes on every read), it would apply retroactively to every historical response.
- **alignment-contract**: Precondition, inherited from the #2335 engine: alignment entries with a non-null `spokenIPA` stand 1-to-1 with `spokenPhonemes`, in the same order — exactly one entry per spoken sound, never collapsed or expanded. If that contract ever changes, this walk misaligns silently rather than failing, so it is stated here where the assumption is actually made. Entries carrying a spoken sound enumerate the spoken stream in order.
- **nucleus-mapping**: Maps a nucleus of what the student SAID onto the syllable of the word they were ASKED to say (S3). This is why syllable counts never have to agree. A10b compared per-syllable vectors and paid for a length mismatch by scoring against the longer of the two; here the alignment the engine already computed carries the detected nucleus to its target counterpart, and a differing syllable count has nothing left to mismatch. Returns `null` in two cases, both of them absent evidence rather than a wrong answer: - The prominent nucleus is an INSERTION — a sound with no target counterpart at all (S3a). - The prominent nucleus aligns to a target CONSONANT, so no target nucleus has been reached yet and the prefix contains no syllable (S3b). A student saying `a` where the target has `p` has produced a vowel in the onset; it is not the first target syllable's nucleus, and guessing that it is would assert a stress placement the student never made.
- **stress-reduced-vowel-en-only**: S4: English reduces unstressed vowels to ə, so a reduced nucleus is near-proof of "not stressed" — and it is already in the phoneme stream at no cost. Spanish does not reduce vowels at all and German barely, so this cue is English-only. Applying it to Spanish would penalise a legitimately unstressed-looking but stressed vowel.
- **prominence-pitch-weight**: Ranks the nuclei of one word by prominence. Pitch contributes only when tracked for every nucleus — a partially voiced word would otherwise rank an untracked syllable against a tracked one on different evidence. Its weight is redistributed rather than counted as zero, which would read as "this syllable had no pitch" instead of "we did not measure it".
- **stress-reduced-vowels**: Vowels that are reduced by definition, and so cannot carry stress (S4). Every member is verified present in the model's vocabulary by `stress.test.ts` — a symbol the model can never emit is a rule that can never fire, and it fails silently. An earlier draft carried `ɪ̈` (ɪ plus a combining diaeresis), which is absent from the vocabulary and was dead. Plain `ɪ` is deliberately NOT here: it is a full KIT vowel that carries stress in `bit`, so treating it as reduced would rule out stress on every syllable containing it. `ɚ` is, being the r-coloured schwa of `better`, and so is `ᵻ` — espeak's own reduced high vowel, as in `roses` and `wanted`.
- **stress-target-index**: Index into the spoken phoneme array this nucleus came from. Deliberately the ONLY index carried. A nucleus's position among the _spoken_ syllables and its position among the _target_ syllables are different numbers that look identical, and only the target one is ever a valid answer. `mapToTargetSyllable` is the sole way to obtain it, so there is no spoken-syllable index lying around to be mistaken for one.
- **stress-relative-cues**: Acoustic measurements for one syllable nucleus. S4: all four cues are compared RELATIVELY, between the nuclei of a single word. Nothing here is an absolute threshold, so nothing needs the empirical calibration the map defers.
- **ctc-frame-timing**: A phoneme with its position in the audio, in CTC frames. Obtainable today: `Wav2Vec2ForCTC` is publicly exported by transformers.js and returns raw `logits` shaped `[1, frames, 392]`, so an argmax + CTC collapse we own yields a frame span per emitted symbol at the model's ~20 ms stride. The `pipeline('automatic-speech-recognition')` helper does NOT: its wav2vec2 branch returns `{ text }` and discards timing, and `return_timestamps` is a Whisper-only option that the CTC branch never reads. Using the helper forecloses stress detection entirely.

## `scripts/spikes/stress-reference/reference.test.ts`

- **reference-unknown-count**: Measured: espeak marks primary stress on every polysyllabic word it renders, 0 exceptions in 33,974 across es/de/en. So reaching this path means the input is no longer espeak output, which makes the syllable COUNT as suspect as the missing mark — and a cross-check index is only meaningful against a count we can trust. Same reasoning as R1b.
- **stress-reference-german-cross-check**: R4 is a fact about available data, not a ban in the function. The map records re-scraping Wiktionary with stress preserved as the move if German stress proves a real classroom problem — supplying a cross-check here is how R4 gets superseded, so `de` behaves like any two-source language rather than silently discarding it.
- **reference-index-range**: An out-of-range index is the worst value available: it never matches, so it scores every student 0 while `accepted` stays non-empty and so never degrades. confirmReference already forbids it on the teacher path; derivation must not be able to produce it either.
- **reference-index-range**: Not a repair — a way to make the reference unreachable. `camera` really does have two nuclei in the model's space (kˈæmɹə), so "correcting" it to a human's three would store an index the detector can never emit, scoring 0 forever against a reference that looks right. Throws rather than being ignored so a caller who believes espeak miscounted finds out here instead of in a grade.
- **stress-reference-syllable-count-input**: geburt is ge-burt: two syllables, stress on the second. espeak rendered one nucleus. #2341's UI has to pass the real count for this to work.
- **stress-reference-null-count**: The trap this closes. `durch` leaves ZERO nuclei and `geburt` leaves ONE for a two-syllable word — so storing the survivor count would let a teacher who correctly wants syllable 2 of `geburt` be rejected as out of range, with the reference looking perfectly valid. null means "we do not know", which is the only honest value here.
- **espeak-unrenderable-mark**: espeak writes a literal `?` where an internal phoneme has no IPA mapping. Real, measured, and German-only: 0.97% of the top-12k German words, 0/12000 Spanish and 0/9974 English. All strings below are real output.
- **reference-index-range**: An out-of-range index can never match a detected value, so it would score 0 forever with nothing to show why.
- **reference-states-distinct**: The property the empty-confirmation guard exists to protect. If a reference reports itself confirmed, the grader must have a non-empty set to compare against — otherwise "confirmed" and "unassessable" are the same state wearing different labels.
- **unassessable-null-score**: Empty ACCEPTED is absent evidence (A10a) and must degrade to null. Getting this backwards fails every student whose question was never confirmed, retroactively, because D4 persists no score.
- **cross-check-no-opinion**: Real and rare: 55 polysyllabic CMUDict headwords carry secondary stress but no primary in any variant. `accredit` is one — AH0 K R EH2 D AH0 T. Its 3 syllables match espeak's 3 nuclei, so R1a's count guard does NOT fire and this lands squarely on the empty-primary path. A cross-check with no opinion must not be read as disagreement.
- **stress-reference-dual-source**: `outside`: espeak says 2, CMUDict lists only 1. Measured: ~51% of disagreements are espeak being wrong, so both are kept AND flagged.

## `scripts/spikes/stress-reference/reference.ts`

- **stress-equality-scoring**: #2359 S1: scoring is equality against the set — never partial credit.
- **reference-index-range**: A10's accepted list is indices into THIS word; an out-of-range index could never match a detected value and would silently score 0 forever.
- **confirm-empty-unflagged**: Worse than the out-of-range case below, because it does not look wrong. An empty confirmation sets `confirmed: true, flagged: false`, so `needsAuthoringPrompt()` goes false and the affordance R2 relies on disappears — permanently. The question then reads as settled while scoring `null` for stress forever, which is indistinguishable from a question nobody flagged. That is A13's failure mode: nobody investigates a question that looks finished. There is deliberately no "confirm that stress should not be scored here" path. If teachers turn out to want one it is an authoring decision for #2341, and it needs a state of its own — not an empty list that mimics absent evidence.
- **reference-index-range**: A KNOWN count may not be overridden, and silently ignoring the argument would hide that. The count is in the MODEL's nucleus space, which is the space the detector ranks in — not a teacher's. `camera → kˈæmɹə` really does have two nuclei there, so "correcting" it to a human's three would let an index the detector can never emit be stored, scoring 0 forever against a reference that looks right. Overriding is not a repair, it is a way to make the reference unreachable.
- **confirm-reference**: A teacher's confirmation replaces the reference and clears the flag. Also valid on an **unflagged** reference, as a plain teacher override — nothing requires a flag to exist first. That is the only way a German reference is ever corrected, since R4 leaves German with no cross-check and therefore no flag to raise. **When `ref.syllableCount` is `null` (R1b), the caller MUST pass `syllableCount`.** espeak could not render the word, so the true count has to come from outside this reference — for [#2341](https://github.com/OPS-PIvers/SpartBoard/issues/2341) that means the authoring UI supplying it. The parameter is required rather than defaulted so the obligation is visible in the type instead of being an implicit contract a caller can miss. **When `ref.syllableCount` is already known, passing `syllableCount` throws.** A known count is not overridable: it is in the MODEL's nucleus space, which is the space the detector ranks in, so "correcting" it toward a human's count would store an index the detector can never emit — scoring 0 forever against a reference that looks correct. It throws rather than being ignored so a caller who believes espeak miscounted finds out here, not in a grade.
- **stress-reference-flag-gate**: R2 — what the GRADER may use. A flagged, unconfirmed reference contributes NOTHING: it returns an empty accepted list, which A10a already defines as absent evidence, so A9's stress weight collapses to 0 and the word scores sounds-only. This is the flag's teeth. Confirming the reference switches stress scoring on. Note the asymmetry #2359 S5 warns about, which this preserves: an empty ACCEPTED list degrades, whereas an empty DETECTED value would score 0 at full weight. They are opposite, and only the former appears here.
- **cross-check-flag**: R1 — disagreement (or a cross-check that itself lists several attested readings). Accept the union so no correct dialect is ever penalised (#2342), and flag it, because roughly half of these are espeak simply being wrong rather than a genuine variant.
- **reference-index-range**: An out-of-range cross-check index is not a disagreement, it is a malformed cross-check — so it is dropped here rather than flagged, which routes it to R1a's no-opinion path below if nothing survives. Neither CMUDict nor R3's orthographic rule can produce one, but `deriveReference` takes caller-supplied data and must enforce the same bounds invariant `confirmReference` already enforces on the teacher path.
- **espeak-count-authority**: Decided without asking, flagged in DECISIONS.md: when the two sources disagree about HOW MANY syllables the word has, their indices are not comparable, so the cross-check yields no opinion rather than a manufactured disagreement. espeak's count is authoritative because it IS the detector's index space. Measured frequency: 3.08% (en), 3.06% (es), 6.90% (de).
- **multi-mark-flag**: R5 — one source, two primary marks. Spanish takes both silently (it is one regular morphological class, -mente, and both readings are correct); en/de flag, because their multi-mark words are overwhelmingly initialisms espeak mishandles (cnet, xbox, mpeg, jpeg, ibm).
- **stress-reference-unrenderable**: R1b — a `?` means espeak could not render a phoneme, so BOTH the syllable count and every index derived from it are untrustworthy. Filtering the out-of-range index alone is not enough: `geburt` -> `ɡəbˈ??t` scans as ONE nucleus, which would take the monosyllable path below and assert stress on syllable 1 of a word we mis-parsed. Refuse instead. Flagged rather than silently degraded, so R2's affordance surfaces it — for German this is the only flag source that exists, since R4 leaves it without a cross-check.
- **cross-check-de**: The independent cross-check's reading, if this language has one. en → CMUDict (measured: espeak agrees on 94.9% of comparable words) es → the orthographic rule in `measure/spanish.py` (99.65%) de → NONE. R4 — no usable second source exists _today_. R4 is a fact about available DATA, not a ban in this function, so `de` is deliberately NOT special-cased below. If German ever gets a cross-check — the map records re-scraping Wiktionary with stress preserved as the move if German stress proves a real classroom problem — passing it here is precisely how R4 is superseded, and a `lang === 'de'` guard would silently discard it while appearing to work. Supplying one is a supersession, not an error.
- **syllable-count-null**: Syllable count in the model's nucleus space, for the authoring UI. **`null` means UNKNOWN, not zero** — R1b, where espeak emitted a `?` and the count cannot be trusted. Storing the surviving-nuclei count instead would be actively misleading: `geburt → ɡəbˈ??t` leaves ONE nucleus for a two-syllable word, so a teacher who correctly wants syllable 2 would be rejected as out of range. Same category error S5 closed — a value that means "we don't know" must not be spelled as a value that means something else.
- **accepted-shape**: 1-based syllable indices that may carry primary stress. NEVER number[][].
- **espeak-unrenderable-mark**: espeak writes a literal `?` where one of its internal phonemes has no entry in its IPA translation table. Measured: **0.97% of the top-12k German words**, zero in Spanish and English. It is the `UR` phoneme — `durch` is `d'URC` in espeak's own scheme and `dˈ??ç` in IPA — and it hits a common word class: `wurde durch kurz geburt sturm urteil ursache`. Plain ASCII `?`, and an **espeak-specific sentinel rather than a phoneme**: it is not a valid IPA glyph and cannot occur in a real transcription, which is why substring-matching it is safe rather than a heuristic.
- **reference-index-range**: `n + 1` above encodes "the NEXT nucleus is primary", which espeak's own output always satisfies. A trailing bare `ˈ` would leave an index one past the end, and an out-of-range index is the worst possible value to store: it can never match a detected syllable, so it scores every student 0 while `accepted` stays non-empty and therefore never degrades. `confirmReference` already rejects out-of-range indices on the teacher path; the derivation path must not be able to produce what confirmation forbids.
- **nucleus-space-syllable-count**: Parse espeak IPA into a reading, counting syllables in the MODEL'S nucleus space rather than a human's. These are not the same space, and the difference is load-bearing for the teacher UI (#2341): - English `aɪə` is ONE vocabulary token, so _lion_, _tired_ and _fire_ have one nucleus here and two syllables to a teacher. - Spanish `ue` is written as two tokens, so _luego_ and _prueba_ have three nuclei here and two syllables to a Spanish teacher. The index space MUST be this one, because it is the space the detector ranks prominence in (#2359 S2). A teacher-facing syllable picker therefore has to render syllables FROM THE PHONEME STREAM, never from spelling.
- **espeak-zwj-diphthong**: espeak's `--ipa=3` writes a ZERO WIDTH JOINER inside diphthongs (`a‍ʊ`), but the model's vocabulary holds them as bare single tokens (`aʊ`). The map tracks the full projection step as fog ("Server-side symbol normalization"); stripping the ZWJ is the one part of it this harness needs.

## `scripts/sync-lunch-menus.mjs`

- **nutrislice-ip-block**: Copies this week's and next week's Nutrislice lunch menus into Firestore `lunch_menus/{schoolSite}`. Runs from GitHub Actions because Nutrislice refuses requests from Google Cloud IPs (2026-10-02). Usage: PROJECT_ID=spartboard ACCESS_TOKEN=$(gcloud auth print-access-token) node scripts/sync-lunch-menus.mjs [--dry-run]

## `scripts/widget-grader/grading/deck.ts`

- **na-only-known-false**: N/A only when the rule's fact is known to be false (R15); an unmeasured fact keeps the criterion graded.

## `scripts/widget-grader/measure/collect.ts`

- **in-page-collector-closure**: In-page collector: runs inside the browser via page.evaluate, so it must not reference anything outside its own body.

## `scripts/widget-grader/measure/extras.ts`

- **settings-face-timeout**: A settings face that never settles is measured as having no panel.

## `scripts/widget-grader/measure/measureWidget.ts`

- **render-timeout-scope**: A render that never settles is a G3 failure for that render, not a crash of the whole widget.

## `scripts/widget-grader/usage.ts`

- **widget-usage-privacy**: Boards per widget type (R9), read-only: node scripts/widget-grader/usage.ts --project prod Writes only aggregate counts to docs/widget-rubric/usage.json; no ids, names or content leave the script.
