#!/usr/bin/env bash
#
# Deploy the Firebase backend (functions, Firestore indexes, storage) with
# automatic retry on transient Google API failures, then release
# firestore.rules through scripts/releaseFirestoreRules.mjs.
#
# Background: `firebase deploy` makes many googleapis calls while it
# reconciles Firestore fields/indexes, uploads functions, and enables
# APIs. Those calls occasionally return transient errors from the GitHub
# runner — HTTP 5xx ("The service is currently unavailable"), 429 rate
# limits, or socket resets ("premature close", ECONNRESET). A single
# transient blip (e.g. a 503 on the field-reconciliation read that runs
# early in `--only firestore`) fails the whole deploy even though nothing
# is wrong with the code being shipped.
#
# This wrapper retries the deploy a few times with exponential backoff
# when the output matches a known transient signature, mirroring the
# retry-on-blip philosophy already used in wait-for-firestore-indexes.sh.
# A `firebase deploy` of these targets is idempotent (indexes/storage
# reconcile to the committed manifest; functions redeploy the same source),
# so re-running after a partial transient failure is safe.
#
# Non-transient failures (e.g. a rules compile error, a bad function
# signature) don't match the transient signatures and fail immediately
# without burning the retry budget.
#
# Usage: ./firebase-deploy-with-retry.sh <project-id>
# Required env: GOOGLE_APPLICATION_CREDENTIALS pointing at a service
# account JSON file with deploy permissions.
# Optional env: FIREBASE_DEPLOY_MAX_ATTEMPTS (default 10, about 30 minutes of backoff).
# Optional env: FIREBASE_DEPLOY_ONLY (default functions,firestore:indexes,storage;
# empty skips the CLI deploy) and RELEASE_FIRESTORE_RULES (default true).
# Every deploy naming functions first runs function-delete-check.mjs (never delete a function some
# codebase still exports) and, once it succeeds, the label check. A violation fails at once; an
# outage listing live functions (exit 3) retries with the deploy's backoff.

set -uo pipefail

PROJECT_ID="${1:?usage: $0 <project-id>}"
MAX_ATTEMPTS="${FIREBASE_DEPLOY_MAX_ATTEMPTS:-10}"
MAX_BACKOFF=300
DEPLOY_ONLY="${FIREBASE_DEPLOY_ONLY-functions,firestore:indexes,storage}"
RELEASE_RULES="${RELEASE_FIRESTORE_RULES:-true}"

# Rules never ride the CLI deploy (see release_firestore_rules below).
if [[ ",$DEPLOY_ONLY," =~ ,firestore(:rules)?, ]]; then
  echo "ERROR: FIREBASE_DEPLOY_ONLY must not include firestore rules (got '$DEPLOY_ONLY')." >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOG_FILE="$(mktemp)"
FUNCTION_SNAPSHOT_FILE="$(mktemp -u)"
export FUNCTION_SNAPSHOT_FILE
RULES_LOG="$(mktemp)"
RULES_OUT="$(mktemp)"
rules_pid=""
# The rules release runs beside the CLI deploy, after the first delete check; the script's exit waits for it and fails if either failed.
# Cloud Functions allows 60 changes a minute per region; the CLI waits out each 429 itself, so the log shows one total.
quota_waits=0
quota_functions=""
quota_summary() {
  (( quota_waits > 0 )) || return 0
  local count outcome="all retried by the Firebase CLI"
  count="$(tr ',' '\n' <<<"$quota_functions" | grep -c . || true)"
  if (( $1 != 0 )); then outcome="the deploy still failed; see the error above"; fi
  local line="Cloud Functions rate limit: ${quota_waits} quota waits across ${count} functions, ${outcome}."
  echo "::notice::${line}"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "$line" >>"$GITHUB_STEP_SUMMARY"; fi
}
on_exit() {
  local code=$?
  if [[ -n "$rules_pid" ]]; then
    wait "$rules_pid"
    local rules_code=$?
    cat "$RULES_OUT"
    if (( code == 0 )); then code=$rules_code; fi
  fi
  quota_summary "$code"
  rm -f "$LOG_FILE" "$RULES_LOG" "$RULES_OUT" "$FUNCTION_SNAPSHOT_FILE"
  exit "$code"
}
trap on_exit EXIT
# A cancelled deploy stops the rules release too, as when it ran after the CLI deploy.
trap 'if [[ -n "$rules_pid" ]]; then pkill -TERM -P "$rules_pid"; kill "$rules_pid"; fi 2>/dev/null; rules_pid=""; exit 143' INT TERM

# Case-insensitive substrings that mark a transient, retryable failure
# rather than a real deploy error. `HTTP Error: 5[0-9][0-9]` covers every
# 5xx server error (503 is the one seen in the wild); the rest cover
# rate limiting and socket-level resets from the runner. The `.?` in
# `code.?UNAVAILABLE` matches the gRPC UNAVAILABLE status whether the
# Firebase SDK logs it as "code: UNAVAILABLE" or "code=UNAVAILABLE".
#
# A 409 on the firebaserules `/releases` endpoint is an echo rather than a
# conflict. firebase-tools releases a ruleset with `updateOrCreateRelease`,
# which PATCHes the existing release and, on any thrown error, POSTs a new
# one; the POST then 409s precisely because the release does exist. The
# real error is whatever the PATCH returned, and it is discarded. Firestore
# rules no longer take that path (see the release step below), but the
# storage rules release still does, so keep retrying it. Scoped to that one
# endpoint: a 409 anywhere else (e.g. functions) is left non-retryable.
RULES_RELEASE_409='firebaserules\.googleapis\.com[^ ]*/releases had HTTP Error: 409'
# Cloud Run's getIamPolicy flakes on existing services mid-deploy ("Failed to
# set invoker function"); the same functions deploy cleanly on a re-run.
INVOKER_IAM='Failed to get the IAM Policy on the Service'
# Cloud Run's regional CPU quota fills while ~200 functions roll out at once;
# it frees within minutes, so a quota retry waits at least QUOTA_BACKOFF.
CPU_QUOTA='Quota exceeded for total allowable CPU'
# A quota retry can come back as "Container import failed"; retried only after a quota failure.
CONTAINER_IMPORT='Container import failed'
QUOTA_BACKOFF=90
# During a firebaserules outage the CLI's storage check misreports Storage as not set up (prod run 40568413333).
TRANSIENT_PATTERN="HTTP Error: 5[0-9][0-9]|Firebase Storage has not been set up|HTTP Error: 429|service is currently unavailable|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|premature close|Client network socket disconnected|Deadline exceeded|code.?UNAVAILABLE|${RULES_RELEASE_409}|${INVOKER_IAM}|${CPU_QUOTA}"

# Comments count toward the 256 KiB ruleset cap, so deploy a comment-stripped
# copy. Every surviving line is byte-identical to the source; tests still run
# against the commented file. Idempotent, so retries are unaffected.
node scripts/stripRulesComments.mjs firestore.rules --write

# firestore:rules is deployed here rather than by the CLI: since 2026-09-21
# the API rejects the CLI's release call with 400 INVALID_ARGUMENT, and the
# CLI hides that behind a 409. The script makes the same calls, prints the real
# status, tries the release request shapes the API might accept, and has its own
# retry for transient statuses. It runs beside the CLI deploy, which never touches the
# Firestore rules, so a firebaserules outage no longer adds to the functions rollout.
release_firestore_rules() {
  if [[ "$RELEASE_RULES" != "true" ]]; then
    echo "Skipping firestore.rules release (RELEASE_FIRESTORE_RULES=$RELEASE_RULES)."
    return 0
  fi
  local code wait
  # firebaserules outages have lasted over 20 minutes (prod runs 44238939254, 44314799654), so wait out 30.
  for wait in 60 120 180 240 300 300 300 300 0; do
    echo "::group::release firestore.rules"
    node scripts/releaseFirestoreRules.mjs "$PROJECT_ID" 2>&1 | tee "$RULES_LOG"
    code=${PIPESTATUS[0]}
    echo "::endgroup::"
    if [[ "$code" -eq 0 ]]; then
      return 0
    fi
    # Only the final ERROR counts; earlier lines can show blips the script recovered from.
    if [[ "$wait" -eq 0 ]] || ! sed -n '/^ERROR: /,$p' "$RULES_LOG" | grep -qE ' -> (429|5[0-9][0-9]|fetch failed)( |$)'; then
      break
    fi
    echo "::warning::firebaserules API unavailable; retrying the firestore.rules release in ${wait}s."
    sleep "$wait"
  done
  echo "ERROR: firestore.rules release failed (exit ${code})." >&2
  return "$code"
}

if [[ -z "$DEPLOY_ONLY" ]]; then
  release_firestore_rules
  exit $?
fi

# The rules release starts once the first delete check passes, so a failed check leaves the old rules live.
rules_started=false

# Function ids whose Cloud Run rollout failed (CPU quota, container import). The CLI can record
# their new source hash anyway and skip them as unchanged on a plain re-run, so
# the next attempt names them in --only, which the CLI never skips.
forced_functions=""
# Non-function targets from DEPLOY_ONLY, kept on a targeted retry.
other_targets="$(tr ',' '\n' <<<"$DEPLOY_ONLY" | grep -vE '^functions(:|$)' | paste -sd, -)"

names_functions() { [[ ",$1," =~ ,functions(:|,) ]]; }
deploys_functions=false
if names_functions "$DEPLOY_ONLY"; then deploys_functions=true; fi

attempt=1
backoff=10
while true; do
  only="$DEPLOY_ONLY"
  if [[ -n "$forced_functions" ]]; then
    # A bare functions:<name> means the default codebase, which would delete a function that moved out of it.
    if ! qualified="$(node "$SCRIPT_DIR/codebases.mjs" qualify "$forced_functions")" || [[ -z "$qualified" ]]; then
      echo "ERROR: could not qualify the functions to retry (${forced_functions}) with their codebases." >&2
      exit 1
    fi
    only="${qualified}${other_targets:+,$other_targets}"
  fi
  # Live labels against the manifest, before every attempt: a half-finished attempt can leave labels in between.
  if names_functions "$only"; then
    node "$SCRIPT_DIR/function-delete-check.mjs" pre "$PROJECT_ID" "$only"
    check=$?
    if (( check == 3 && attempt < MAX_ATTEMPTS )); then
      echo "::warning::Could not list live functions for the delete check; retrying in ${backoff}s (attempt ${attempt}/${MAX_ATTEMPTS})."
      sleep "$backoff"
      attempt=$((attempt + 1))
      backoff=$(( backoff * 2 > MAX_BACKOFF ? MAX_BACKOFF : backoff * 2 ))
      continue
    elif (( check != 0 )); then
      echo "ERROR: the pre-deploy delete check failed; nothing was deployed by this attempt." >&2
      exit 1
    fi
  fi
  if [[ "$rules_started" == false ]]; then
    release_firestore_rules >"$RULES_OUT" 2>&1 &
    rules_pid=$!
    rules_started=true
  fi
  echo "::group::firebase deploy (attempt ${attempt}/${MAX_ATTEMPTS})"
  # `tee` keeps the deploy output streaming in the CI log while also
  # capturing it for the transient-error check. PIPESTATUS[0] is the
  # firebase exit code (tee always succeeds).
  pnpm exec firebase deploy --only "$only" --project "$PROJECT_ID" --force 2>&1 | tee "$LOG_FILE"
  code=${PIPESTATUS[0]}
  echo "::endgroup::"
  quota_waits=$(( quota_waits + $(grep -c 'Got "Quota Exceeded" error' "$LOG_FILE" || true) ))
  quota_functions="$(printf '%s\n%s\n' "$(tr ',' '\n' <<<"$quota_functions")" "$(grep -oE 'Got "Quota Exceeded" error while trying to [a-z]+ [^ ]*/functions/[A-Za-z0-9_-]+' "$LOG_FILE" | sed 's|.*/||')" | grep -v '^$' | sort -u | paste -sd, -)"

  if [[ "$code" -eq 0 && -n "$forced_functions" ]] && ! whole="$(node "$SCRIPT_DIR/codebases.mjs" whole "$DEPLOY_ONLY")"; then
    echo "ERROR: could not tell whether the retried deploy needs a full pass for deletes." >&2
    exit 1
  fi
  if [[ "$code" -eq 0 && -n "$forced_functions" && "${whole:-}" == true ]]; then
    # The quota-failed attempt skipped deletes; one full pass does them and
    # skips everything already current. A named-functions deploy never deletes.
    echo "Rollout-failed functions deployed (${forced_functions}); running a full pass for deletes."
    forced_functions=""
    attempt=$((attempt + 1))
    continue
  fi

  if [[ "$code" -eq 0 ]]; then
    if [[ "$deploys_functions" == true ]]; then
      for wait in 30 60 120 0; do
        node "$SCRIPT_DIR/function-delete-check.mjs" post "$PROJECT_ID" "$DEPLOY_ONLY"
        check=$?
        (( check == 3 && wait > 0 )) || break
        sleep "$wait"
      done
      if (( check == 3 )); then
        # The functions are already live; an API outage must not also hold back the hosting release.
        echo "::warning::Could not list live functions, so the post-deploy label check did not run."
      elif (( check != 0 )); then
        echo "ERROR: the deploy finished but the post-deploy label check failed." >&2
        exit 1
      fi
    fi
    exit 0
  fi

  if (( attempt >= MAX_ATTEMPTS )); then
    echo "ERROR: firebase deploy failed after ${attempt} attempt(s) (exit ${code})." >&2
    exit "$code"
  fi

  rollout_failed=false
  if grep -qiE "$CPU_QUOTA" "$LOG_FILE" || { [[ -n "$forced_functions" ]] && grep -qiE "$CONTAINER_IMPORT" "$LOG_FILE"; }; then
    rollout_failed=true
  fi

  if [[ "$rollout_failed" == true ]] || grep -qiE "$TRANSIENT_PATTERN" "$LOG_FILE"; then
    if [[ "$rollout_failed" == true ]]; then
      # The summary block lists every failed function (codebase:id outside default), including a lone one the CLI reports only in debug output.
      failed="$( { grep -oE 'Failed to (create|update) function [A-Za-z0-9_-]+' "$LOG_FILE" | awk '{print $NF}'; awk '/Functions deploy had errors with the following functions:/{f=1; next} f && /^[[:space:]]+([a-z][a-z0-9_-]*:)?[A-Za-z0-9_-]+\(/{sub(/^[[:space:]]+/, ""); sub(/^[^:(]*:/, ""); sub(/\(.*/, ""); print; next} {f=0}' "$LOG_FILE"; } | sort -u)"
      if [[ -z "$failed" ]]; then
        echo "ERROR: Cloud Run rollout error but no failed function names in the log; not retrying blind (exit ${code})." >&2
        exit "$code"
      fi
      forced_functions="$(printf '%s\n%s\n' "$(tr ',' '\n' <<<"$forced_functions")" "$failed" | grep -v '^$' | sort -u | paste -sd, -)"
      if (( backoff < QUOTA_BACKOFF )); then
        backoff=$QUOTA_BACKOFF
      fi
    fi
    echo "::warning::Transient Google API error during firebase deploy; retrying in ${backoff}s (attempt ${attempt}/${MAX_ATTEMPTS})."
    sleep "$backoff"
    attempt=$((attempt + 1))
    backoff=$(( backoff * 2 > MAX_BACKOFF ? MAX_BACKOFF : backoff * 2 ))
    continue
  fi

  echo "ERROR: firebase deploy failed with a non-transient error (exit ${code}); not retrying." >&2
  exit "$code"
done
