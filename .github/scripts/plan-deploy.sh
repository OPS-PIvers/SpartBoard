#!/usr/bin/env bash
#
# Decide what a push deploys: main to spartboard, dev-* to spartboard-dev.
#
# On dev, hosting goes to the branch owner's own site. The backend (functions, rules,
# indexes, storage) is shared by every dev branch, so it deploys only the parts
# whose files changed (on dev-paul and main, only the affected functions), and a branch other than dev-paul may deploy it only when
# it already contains origin/dev-paul (functions deploy with --force, so a stale
# branch would delete functions dev-paul added).
#
# Usage: plan-deploy.sh <branch> <last-deployed-sha> <full-backend:true|false>
# CODEBASE=<name> deploys that whole functions codebase (a full-backend dispatch still deploys every one).
# OTHER_BRANCH_DEPLOYED_LAST=true (dev-paul only) redeploys rules, indexes and Storage, which another branch may have overwritten.
# For dev-paul and main the diff base is the last successfully deployed commit, so a cancelled or
# failed run's backend changes carry into the next run instead of being dropped.
# MAY_WAIT=true (dev-paul only, from waiting-functions.mjs) deploys the functions a push changes directly and
# leaves the ones only a widely shared file reaches for the nightly deploy; functions_wait says some are waiting.
# FUNCTIONS_BASE is the last commit that left none waiting; when nothing may wait, functions deploy everything changed since it.
# Writes key=value lines to $GITHUB_OUTPUT (or stdout). CHANGED_FILES and
# CONTAINS_DEV_PAUL override the git lookups, for tests; OLD_INDEX_FILE, OLD_PACKAGE_FILE and OLD_LOCKFILE_FILE stand in for the base commit's copies.

set -euo pipefail

BRANCH="${1:?usage: $0 <branch> <last-deployed-sha> <full-backend>}"
BASE_SHA="${2:-}"
FULL="${3:-false}"
OUT="${GITHUB_OUTPUT:-/dev/stdout}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

case "$BRANCH" in
  dev-paul | dev-paul-*) SITE_SUFFIX=dev ;;
  dev-bailey | dev-bailey-*) SITE_SUFFIX=dev-bailey ;;
  main) SITE_SUFFIX=prod ;;
  *) SITE_SUFFIX= ;;
esac

contains_dev_paul() {
  if [[ -n "${CONTAINS_DEV_PAUL:-}" ]]; then
    [[ "$CONTAINS_DEV_PAUL" == "true" ]]
    return
  fi
  git merge-base --is-ancestor origin/dev-paul HEAD
}

changed_files() {
  if [[ -n "${CHANGED_FILES+set}" ]]; then
    printf '%s\n' "$CHANGED_FILES"
    return
  fi
  local base
  if [[ "$BRANCH" == "dev-paul" || "$BRANCH" == "main" ]]; then
    base="$BASE_SHA"
  else
    base="$(git merge-base origin/dev-paul HEAD)"
  fi
  if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "${base}^{commit}" 2>/dev/null; then
    echo "__ALL__"
    return
  fi
  git diff --name-only "$base" HEAD
}

FILES="$(changed_files)"
has() { grep -qE "$1" <<<"$FILES"; }

functions_moved() {
  local old moved
  old="$(mktemp -d)"
  mkdir -p "$old/functions/src"
  if [[ -n "${OLD_CODEBASES_FILE:-}" ]]; then
    cp "$OLD_CODEBASES_FILE" "$old/functions/codebases.json" && cp "$OLD_INDEX_FILE" "$old/functions/src/index.ts"
  else
    git show "${FUNCTION_BASE_SHA}:functions/codebases.json" >"$old/functions/codebases.json" 2>/dev/null &&
      git show "${FUNCTION_BASE_SHA}:functions/src/index.ts" >"$old/functions/src/index.ts" 2>/dev/null
  fi && moved="$(node "$SCRIPT_DIR/codebases.mjs" moved "$old" "$root")" || moved=true
  rm -rf "$old"
  [[ "$moved" == "true" ]]
}

# Every file touched since the functions base, even one later set back: a function may have deployed in between.
functions_files() {
  if [[ -n "${FUNCTIONS_CHANGED_FILES+set}" ]]; then
    printf '%s\n' "$FUNCTIONS_CHANGED_FILES"
  elif [[ -z "$FUNCTIONS_BASE" ]] || ! git merge-base --is-ancestor "$FUNCTIONS_BASE" HEAD 2>/dev/null; then
    echo "__ALL__"
  else
    git log --first-parent -m --name-only --format= "$FUNCTIONS_BASE..HEAD" | sort -u
  fi
}
MAY_WAIT="${MAY_WAIT:-false}"
FUNCTIONS_WAIT=false
FUNCTION_FILES="$FILES"
FUNCTION_BASE_SHA="$BASE_SHA"
if [[ "$BRANCH" != "dev-paul" ]]; then
  MAY_WAIT=false
elif [[ -n "${FUNCTIONS_BASE+set}" && "$FUNCTIONS_BASE" != "$BASE_SHA" ]]; then
  if [[ "$MAY_WAIT" == "true" ]]; then
    FUNCTIONS_WAIT=true
  else
    FUNCTION_FILES="$(functions_files)"
    FUNCTION_BASE_SHA="$FUNCTIONS_BASE"
  fi
fi
has_function_file() { grep -qE "$1" <<<"$FUNCTION_FILES"; }

# What the functions target deploys: every function, or (dev-paul and main) just the affected ones.
FUNCTION_TARGETS=functions
DEPLOY_SCRIPTS='firebase-deploy-with-retry\.sh|affected-functions\.mjs|function-targets\.mjs|codebases\.mjs|function-delete-check\.mjs'
if [[ "$FULL" == "true" ]] || has "^__ALL__\$|^\.github/scripts/(${DEPLOY_SCRIPTS})\$"; then
  FUNCTIONS=true INDEXES=true STORAGE=true RULES=true FUNCTIONS_WAIT=false
else
  FUNCTIONS=false INDEXES=false STORAGE=false RULES=false
  # Test files and docs never change what runs in the backend.
  if has_function_file '^__ALL__$' || grep -E '^functions/|^firebase\.json$' <<<"$FUNCTION_FILES" | grep -qvE '\.(test|spec)\.ts$|\.md$'; then FUNCTIONS=true; fi
  if has '^firestore\.indexes\.json$'; then INDEXES=true; fi
  if has '^storage\.rules$'; then STORAGE=true; fi
  if has '^firestore\.rules$|^scripts/(releaseFirestoreRules|stripRulesComments|minifyRules)\.mjs$|^scripts/rulesAst/(RulesAst\.java|emulatorJar\.mjs)$'; then RULES=true; fi

  # Other dev branches deploy every function; any doubt (or a failed script) keeps every function.
  # A codebase change deploys every codebase in one command, so each moved name is claimed by its new one.
  root="${AFFECTED_FUNCTIONS_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
  # On dev-paul a codebase list that only gained or lost names moves nothing, so its functions are named like any others.
  if [[ "$BRANCH" == "dev-paul" && -n "${FUNCTIONS_BASE:-}" ]] && has_function_file '^functions/codebases\.json$' && ! functions_moved; then
    FUNCTION_FILES="$(grep -vx 'functions/codebases\.json' <<<"$FUNCTION_FILES" || true)"
  fi
  every='^__ALL__$|^firebase\.json$|^functions/codebases\.json$'
  if [[ "$FUNCTIONS" == "true" ]] && has_function_file "$every"; then
    FUNCTIONS_WAIT=false
  elif [[ "$FUNCTIONS" == "true" && ( "$BRANCH" == "dev-paul" || "$BRANCH" == "main" ) ]]; then
    old_index="$(mktemp)"
    if [[ -n "${OLD_INDEX_FILE:-}" ]]; then
      cp "$OLD_INDEX_FILE" "$old_index"
    elif ! git show "${FUNCTION_BASE_SHA}:functions/src/index.ts" >"$old_index" 2>/dev/null; then
      rm -f "$old_index"
    fi
    old_flags="$(mktemp)"
    if [[ -n "${OLD_FEATURE_MISSING_DOC_FILE:-}" ]]; then
      cp "$OLD_FEATURE_MISSING_DOC_FILE" "$old_flags"
    elif ! git show "${FUNCTION_BASE_SHA}:functions/src/featureMissingDoc.ts" >"$old_flags" 2>/dev/null; then
      rm -f "$old_flags"
    fi
    old_package="$(mktemp)"
    if [[ -n "${OLD_PACKAGE_FILE:-}" ]]; then
      cp "$OLD_PACKAGE_FILE" "$old_package"
    elif ! git show "${FUNCTION_BASE_SHA}:functions/package.json" >"$old_package" 2>/dev/null; then
      rm -f "$old_package"
    fi
    old_lock="$(mktemp)"
    if [[ -n "${OLD_LOCKFILE_FILE:-}" ]]; then
      cp "$OLD_LOCKFILE_FILE" "$old_lock"
    elif ! git show "${FUNCTION_BASE_SHA}:functions/pnpm-lock.yaml" >"$old_lock" 2>/dev/null; then
      rm -f "$old_lock"
    fi
    affected() {
      AFFECTED_FUNCTIONS_OLD_INDEX="$old_index" AFFECTED_FUNCTIONS_OLD_FEATURE_MISSING_DOC="$old_flags" AFFECTED_FUNCTIONS_OLD_PACKAGE="$old_package" AFFECTED_FUNCTIONS_OLD_LOCKFILE="$old_lock" node "$SCRIPT_DIR/affected-functions.mjs" "$root" "$@"
    }
    if [[ "$MAY_WAIT" == "true" ]]; then
      if split="$(affected --split <<<"$FUNCTION_FILES")"; then
        names="$(jq -r '.now | join(",")' <<<"$split")"
        waiting="$(jq -r '.wait | if type == "array" then join(",") else . end' <<<"$split")"
        if [[ -n "$waiting" ]]; then FUNCTIONS_WAIT=true; fi
        echo "Deploying now: ${names:-none}. Waiting for tonight: ${waiting:-none new}."
      else
        names=ALL FUNCTIONS_WAIT=false
      fi
    else
      names="$(grep '^functions/' <<<"$FUNCTION_FILES" | affected)" || names=ALL
    fi
    rm -f "$old_index" "$old_flags" "$old_package" "$old_lock"
    if [[ -z "$names" ]]; then
      FUNCTIONS=false
    elif [[ "$names" != "ALL" ]]; then
      # functions:<codebase>:<name>; a plain functions:<name> means the default codebase.
      FUNCTION_TARGETS="$(cd "$root" && node "$SCRIPT_DIR/codebases.mjs" qualify "$names")" || FUNCTION_TARGETS=functions
      [[ -n "$FUNCTION_TARGETS" ]] || FUNCTION_TARGETS=functions
    fi
  fi
fi

if [[ -n "${CODEBASE:-}" && "$FULL" != "true" ]]; then
  root="${AFFECTED_FUNCTIONS_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
  if [[ ! "$CODEBASE" =~ ^[a-z][a-z0-9_-]*$ ]] || ! (cd "$root" && node "$SCRIPT_DIR/codebases.mjs" list) | grep -qxF -- "$CODEBASE"; then
    echo "::error::firebase.json has no functions codebase named '$CODEBASE'."
    exit 1
  fi
  # Added to what the diff already needs, so a dispatch never drops pending changes in other codebases.
  if [[ "$FUNCTIONS" != "true" ]]; then
    FUNCTION_TARGETS="functions:$CODEBASE"
  elif [[ "$FUNCTION_TARGETS" != "functions" ]]; then
    FUNCTION_TARGETS="functions:$CODEBASE,$FUNCTION_TARGETS"
  fi
  FUNCTIONS=true
elif [[ -n "${CODEBASE:-}" ]]; then
  echo "::notice::full_backend deploys every codebase, so the codebase input is ignored."
fi

if [[ "$BRANCH" == "dev-paul" && "${OTHER_BRANCH_DEPLOYED_LAST:-}" == "true" ]]; then
  INDEXES=true STORAGE=true RULES=true
fi

targets=()
[[ "$FUNCTIONS" == "true" ]] && targets+=("$FUNCTION_TARGETS")
[[ "$INDEXES" == "true" ]] && targets+=(firestore:indexes)
[[ "$STORAGE" == "true" ]] && targets+=(storage)
DEPLOY_ONLY="$(IFS=,; echo "${targets[*]}")"

BACKEND=false
if [[ -n "$DEPLOY_ONLY" || "$RULES" == "true" ]]; then BACKEND=true; fi

if [[ "$BACKEND" == "true" && "$BRANCH" != "dev-paul" && "$BRANCH" != "main" ]] && ! contains_dev_paul; then
  echo "::warning::Backend changes were not deployed: this branch is behind dev-paul. Rebase or merge origin/dev-paul and push again."
  BACKEND=false
fi

if [[ -z "$SITE_SUFFIX" ]]; then
  echo "::notice::No dev hosting site for '$BRANCH'; add one to .github/scripts/plan-deploy.sh."
fi

{
  # The dev site is spartboard-<suffix>; outputs containing a secret value (the prod project id) are dropped.
  echo "site_suffix=$SITE_SUFFIX"
  echo "backend=$BACKEND"
  echo "deploy_only=$DEPLOY_ONLY"
  echo "release_rules=$RULES"
  echo "indexes=$INDEXES"
  echo "functions_wait=$FUNCTIONS_WAIT"
  echo "functions=$([[ "$FUNCTIONS" == true && "$BACKEND" == true ]] && echo true || echo false)"
} >>"$OUT"
