#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NEEDED = 25;

/** The major version in `java -version` output, or 0 when Java is missing. */
export const javaMajor = (output) =>
  Number(/version "(?:1\.)?(\d+)/.exec(output ?? '')?.[1] ?? 0);

/** The environment to run the Firebase emulators in: the current one, or one on the JDK scripts/setup.sh downloads. */
export function javaEnv(env, major, jdk = join(homedir(), '.cache/jdk-25')) {
  if (major >= NEEDED || !existsSync(join(jdk, 'bin/java'))) return env;
  return {
    ...env,
    JAVA_HOME: jdk,
    PATH: `${join(jdk, 'bin')}${delimiter}${env.PATH ?? ''}`,
  };
}

export function emulatorEnv(env = process.env) {
  const probe = spawnSync('java', ['-version'], { encoding: 'utf8', env });
  return javaEnv(env, javaMajor(probe.stderr));
}

/** Quotes an argument for cmd.exe, which Node joins with bare spaces when it runs through a shell. */
export const forShell = (arg, platform = process.platform) =>
  platform === 'win32' && /[\s"]/.test(arg)
    ? `"${arg.replaceAll('"', '\\"')}"`
    : arg;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...args] = process.argv.slice(2);
  const result = spawnSync(
    cmd,
    args.map((arg) => forShell(arg)),
    {
      stdio: 'inherit',
      env: emulatorEnv(),
      shell: process.platform === 'win32',
    }
  );
  process.exitCode = result.status ?? 1;
}
