import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const BUNDLED_KEY_PATTERN =
  /VITE_OPENWEATHER_API_KEY|VITE_PEXELS_API_KEY|api\.openweathermap\.org|api\.pexels\.com|appid=/;

const shippedFiles = (): string[] =>
  execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      '*.ts',
      '*.tsx',
      '*.yml',
      'Dockerfile',
      '.env*',
      ':!functions/',
      ':!*.test.*',
      ':!tests/',
      ':!**/node_modules/**',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean);

describe('weather and stock-photo provider keys', () => {
  it('stay out of the web bundle and its build settings', () => {
    const offenders = shippedFiles().filter((file) =>
      BUNDLED_KEY_PATTERN.test(readFileSync(resolve(repoRoot, file), 'utf8'))
    );
    expect(
      offenders,
      'OpenWeather and Pexels are called only through openWeatherCurrentV1 and pexelsPhotosV1, which hold the keys as function secrets.'
    ).toEqual([]);
  });
});
