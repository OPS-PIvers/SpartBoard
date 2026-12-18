#!/usr/bin/env node
/**
 * Guard firestore.rules against Firebase's compiled-ruleset size cap.
 *
 * BACKGROUND: the Firebase Rules API rejects a ruleset whose SOURCE TEXT
 * exceeds 256 KiB (262144 bytes) with a bare
 * `HTTP Error: 400, Request contains an invalid argument` at the
 * `firebaserules.googleapis.com/v1/projects/*:test` compile step — no mention
 * of size. Comments count toward the cap.
 *
 * Nothing else in the pipeline catches this: the Firestore emulator that backs
 * `pnpm run test:rules` does NOT enforce the cap, so the full rules suite goes
 * green on a file that the real API will refuse. The failure therefore lands in
 * the deploy job on `main`/`dev-*` AFTER merge, where it also blocks the
 * indexes, Storage rules, and Cloud Functions bundled into the same deploy.
 *
 * That is exactly how #2915 shipped: it added 569 bytes to a file already 92
 * bytes under the cap, and the dev-paul deploy failed on a green PR. It had
 * happened once before (#2089, which reclaimed headroom by slimming comments).
 *
 * Since PR 0 of docs/plans/shipped/QUIZ_QUESTION_BANKS_AND_LEARNING_TARGETS.md, the
 * deploy script strips full-line comments and blank lines first
 * (scripts/stripRulesComments.mjs), so the cap applies to the STRIPPED
 * text. This guard measures that same stripped text; the source size is
 * reported for reference only.
 *
 * This check is byte-exact and needs no emulator or network, so it runs in
 * `validate` and ahead of `test:rules`.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minifyRules, proveRenamed } from './minifyRules.mjs';
import {
  baseRulesText,
  budgetVerdict,
  compileUnits,
  COMPILE_COST_CEILING,
  COMPILE_COST_GROWTH_BUDGET,
  COMPILE_COST_TARGET,
  COST_OVERRIDE_LABEL,
  estimatedGoogleSeconds,
  OVERRIDE_LABEL,
  RULES_GROWTH_BUDGET,
} from './rulesSizeBudget.mjs';
import { findEmulatorJar } from './rulesAst/emulatorJar.mjs';
import { stripRulesComments } from './stripRulesComments.mjs';

const MAX_BYTES = 262144;
const WARN_RATIO = 0.9;

/**
 * The binding limit in practice is the OTHER one: Firestore caps the COMPILED
 * ruleset at 256,000 bytes (as Firebase counts it), separately from the 256 KiB source cap above, and enforces
 * it only when the ruleset is RELEASED — never at the `:test` compile or at
 * ruleset creation, both of which return 200. The rejection is a bare
 * `400 INVALID_ARGUMENT` naming no field, and firebase-tools hides even that
 * behind a 409, so the deploy log reads like a harmless race while nothing
 * ships.
 *
 * The Firestore emulator jar carries Firebase's own rules compiler, and
 * scripts/rulesAst/RulesAst.java measures its AST with source positions
 * removed. Firebase enforces a different number ("Total size of compiled
 * executables must be smaller than 256000 bytes"), which runs about 4% above
 * ours: on 2026-11-07 the release of 703e4ad4 was refused at 256106 bytes
 * while this script measured it at 246104 (ratio 1.0406), and b8ca4ce0
 * released at 240856. An older September pair (249350 released, 249568
 * refused) implied only about 1.026, so the ratio drifts as the rules
 * change. The cliff below is the larger ratio scaled to 256000 and rounded
 * down a further 1000 bytes for that drift. Comments and whitespace add
 * nothing; expression nodes and identifier lengths are what count.
 *
 * What ships is the minified text (scripts/minifyRules.mjs), so that is the
 * size that counts; the source's own compiled size is reported for reference.
 */
const COMPILED_CLIFF = 245000;
const COMPILED_WARN_RATIO = 0.9;

const RULES_PATH = fileURLToPath(
  new URL('../firestore.rules', import.meta.url)
);

function measureCompiled(text, mode = 'size') {
  const jar = findEmulatorJar();
  if (!jar) return null;
  const file = path.join(
    mkdtempSync(path.join(tmpdir(), 'rules-size-')),
    'firestore.rules'
  );
  writeFileSync(file, text);
  const tool = fileURLToPath(
    new URL('./rulesAst/RulesAst.java', import.meta.url)
  );
  try {
    const out = execFileSync('java', ['-cp', jar, tool, mode, file], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const last = out.trim().split('\n').pop();
    if (mode === 'cost') {
      const [nodes, calls] = last.split(' ').map(Number);
      return compileUnits({ nodes, calls });
    }
    return Number(last);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    console.error(
      `\nfirestore.rules failed to compile:\n${err.stderr ?? err}\n`
    );
    process.exit(1);
  }
}

const source = readFileSync(RULES_PATH, 'utf8');
const sourceBytes = Buffer.byteLength(source, 'utf8');
const bytes = Buffer.byteLength(stripRulesComments(source), 'utf8');
const sizes = (n) => `${n} bytes minified (source alone: ${sourceCompiled})`;
const pct = ((bytes / MAX_BYTES) * 100).toFixed(1);

if (bytes > MAX_BYTES) {
  const over = bytes - MAX_BYTES;
  const commentBytes = readFileSync(RULES_PATH, 'utf8')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('//'))
    .reduce((sum, line) => sum + Buffer.byteLength(line, 'utf8') + 1, 0);
  console.error(
    `\nfirestore.rules is ${bytes} bytes — ${over} OVER the ${MAX_BYTES}-byte ` +
      `(256 KiB) Firebase ruleset cap.\n\n` +
      `The deploy will fail with "HTTP Error: 400, Request contains an invalid ` +
      `argument" at the rules compile step. The emulator does not enforce this, ` +
      `so test:rules will still pass.\n\n` +
      `Comments count toward the cap and currently account for ${commentBytes} ` +
      `bytes. Condense comment blocks to reclaim headroom (see #2089 and #2915) ` +
      `— that is a comments-only change with no rule-logic impact.\n`
  );
  process.exit(1);
}

const stripped = stripRulesComments(source);
const minified = minifyRules(stripped);
const sourceCompiled = measureCompiled(stripped);
const compiled =
  sourceCompiled === null ? null : measureCompiled(minified.text);
if (compiled !== null) {
  try {
    console.log(
      `minified rules: ${proveRenamed(stripped, minified.text, minified.map)}`
    );
  } catch (err) {
    console.error(
      `\n${err.message}\nFix scripts/minifyRules.mjs; the release refuses rules it cannot prove.\n`
    );
    process.exit(1);
  }
}

if (compiled === null) {
  const why =
    'compiled rules size not measured: needs `java` (JDK 25) and the ' +
    'Firestore emulator jar (`pnpm exec firebase setup:emulators:firestore`).';
  if (process.env.CI) {
    console.error(`\n${why}\n`);
    process.exit(1);
  }
  console.warn(`warning: ${why}`);
} else if (compiled > COMPILED_CLIFF) {
  console.error(
    `\nfirestore.rules compiles to ${sizes(compiled)}, past the ` +
      `${COMPILED_CLIFF}-byte mark where Firestore stops accepting the ` +
      `compiled ruleset.\n\n` +
      `The rules will compile and upload fine and then be refused at release ` +
      `with "400 Request contains an invalid argument", which firebase-tools ` +
      `reports as a 409. test:rules will still pass — the emulator does not ` +
      `enforce this.\n\n` +
      `Compiled size counts expression nodes, not bytes, so comments do not ` +
      `matter: use the incoming()/existing()/unchanged()/isStr() shorthands ` +
      `(node scripts/rulesAst/applyShorthands.mjs) or factor repeated ` +
      `conditions into functions.\n`
  );
  process.exit(1);
} else if (compiled > COMPILED_CLIFF * COMPILED_WARN_RATIO) {
  console.warn(
    `warning: firestore.rules compiles to ${sizes(compiled)}, within ` +
      `${COMPILED_CLIFF - compiled} bytes of the compiled-ruleset limit that ` +
      `blocks releases. Factor conditions into functions before adding rules.`
  );
} else {
  console.log(
    `firestore.rules compiles to ${sizes(compiled)} ` +
      `(${COMPILED_CLIFF - compiled} under the ${COMPILED_CLIFF}-byte release limit)`
  );
}

const cost = compiled === null ? null : measureCompiled(minified.text, 'cost');
if (cost !== null) {
  const est = `about ${estimatedGoogleSeconds(cost)} s on Google, which gives up after ~5.2 s`;
  if (cost > COMPILE_COST_CEILING) {
    console.error(
      `\nfirestore.rules takes ${cost} compile units (${est}), over the ${COMPILE_COST_CEILING} ceiling.\n\n` +
        `Google's compiler re-expands a helper's whole body at every call, so a helper called from many rules ` +
        `costs its size times its callers. Inline small helpers inside hot ones, check once per rule rather than ` +
        `once per helper, or move rare writes to a server function. Breakdown: java -cp <emulator jar> ` +
        `scripts/rulesAst/RulesAst.java cost <rules> 15\n`
    );
    process.exit(1);
  }
  console.log(
    `firestore.rules compile work: ${cost} units (${est}; target ${COMPILE_COST_TARGET})`
  );
}

const baseRef = process.env.RULES_BASE_REF;
if (baseRef && cost !== null) {
  const baseText = baseRulesText(baseRef);
  const baseCost =
    baseText === null
      ? null
      : measureCompiled(minifyRules(stripRulesComments(baseText)).text, 'cost');
  if (baseCost !== null) {
    const verdict = budgetVerdict({
      compiled: cost,
      baseCompiled: baseCost,
      budget: COMPILE_COST_GROWTH_BUDGET,
      override: process.env.RULES_COST_OK === 'true',
    });
    const change = `${verdict.growth >= 0 ? '+' : ''}${verdict.growth} compile units vs ${baseRef} (${baseCost} -> ${cost})`;
    if (!verdict.ok) {
      console.error(
        `\nThis PR grows firestore.rules compile work by ${change}, over the ${COMPILE_COST_GROWTH_BUDGET}-unit per-PR budget.\n\n` +
          `A new call to authUid(), notDeactivated() or isAdmin() costs about 70, 50 and 140 units each; pass one authUid() into a helper taking u instead. ` +
          `If the growth is needed, add the \`${COST_OVERRIDE_LABEL}\` label to the PR and re-run this job.\n`
      );
      process.exitCode = 1;
    } else {
      console.log(
        `rules compile budget: ${change}${verdict.overridden ? ` (allowed by the ${COST_OVERRIDE_LABEL} label)` : ''}`
      );
    }
  } else {
    console.error(
      `\nCould not measure compile work on origin/${baseRef} for the per-PR budget.\n`
    );
    process.exitCode = 1;
  }
}

if (baseRef && compiled !== null) {
  const baseText = baseRulesText(baseRef);
  if (baseText === null) {
    console.error(
      `\nCould not read firestore.rules from origin/${baseRef} to check the per-PR size budget.\n`
    );
    process.exit(1);
  }
  const baseCompiled = measureCompiled(
    minifyRules(stripRulesComments(baseText)).text
  );
  const verdict = budgetVerdict({
    compiled,
    baseCompiled,
    override: process.env.RULES_SIZE_OK === 'true',
  });
  const change = `${verdict.growth >= 0 ? '+' : ''}${verdict.growth} bytes compiled vs ${baseRef} (${baseCompiled} -> ${compiled})`;
  if (!verdict.ok) {
    console.error(
      `\nThis PR grows firestore.rules by ${change}, over the ${RULES_GROWTH_BUDGET}-byte per-PR budget.\n\n` +
        `Move rare writes to a server function, reuse existing rule functions, or trim elsewhere. ` +
        `If the growth is needed, add the \`${OVERRIDE_LABEL}\` label to the PR and re-run this job.\n`
    );
    process.exit(1);
  }
  console.log(
    `rules size budget: ${change}${verdict.overridden ? ` (over budget, allowed by the ${OVERRIDE_LABEL} label)` : ''}`
  );
}

if (bytes > MAX_BYTES * WARN_RATIO) {
  console.warn(
    `warning: firestore.rules is ${bytes} bytes stripped (${pct}% of the ` +
      `${MAX_BYTES}-byte cap, ${MAX_BYTES - bytes} left). Reclaim headroom before ` +
      `it blocks a deploy.`
  );
} else {
  console.log(
    `firestore.rules: ${bytes} bytes stripped (${pct}% of cap, ` +
      `${MAX_BYTES - bytes} free; ${sourceBytes} bytes with comments)`
  );
}
