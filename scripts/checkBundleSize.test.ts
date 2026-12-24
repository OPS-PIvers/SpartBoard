import { describe, expect, it } from 'vitest';
import {
  STUDENT_ENTRY_CHUNKS,
  dashboardViewChunks,
  initialScripts,
  staticImports,
  studentRegistryProblems,
} from './checkBundleSize.mjs';

describe('initialScripts', () => {
  it('lists the entry script and modulepreloads, not CSS', () => {
    const html =
      '<script type="module" src="/assets/index-A.js"></script>' +
      '<link rel="modulepreload" href="/assets/react-vendor-B.js">' +
      '<link rel="stylesheet" href="/assets/index-C.css">';
    expect(initialScripts(html)).toEqual([
      'assets/index-A.js',
      'assets/react-vendor-B.js',
    ]);
  });
});

describe('dashboardViewChunks', () => {
  it('returns every DashboardView chunk, not just the first', () => {
    expect(
      dashboardViewChunks([
        'DashboardView-A.js',
        'x.js',
        'DashboardView-B.js',
        'DashboardView-C.css',
      ])
    ).toEqual(['DashboardView-A.js', 'DashboardView-B.js']);
  });
});

describe('staticImports', () => {
  it('lists static imports and re-exports, not dynamic imports', () => {
    expect(
      staticImports(
        'import{a as b}from"./a-1.js";import "./b-2.js";\nexport { c } from "./c-3.js";const d=()=>import("./d-4.js");'
      )
    ).toEqual(['a-1.js', 'b-2.js', 'c-3.js']);
  });
});

describe('studentRegistryProblems', () => {
  const studentChunks = STUDENT_ENTRY_CHUNKS.map((name) => `${name}-x.js`);
  const files = [
    'index-1.js',
    'tourAttrs-2.js',
    'tourAnchors-3.js',
    'TeacherApp-4.js',
    ...studentChunks,
  ];
  const graph: Record<string, string[]> = {
    'index-1.js': [],
    'TeacherApp-4.js': ['tourAnchors-3.js'],
  };
  const importsOf = (f: string) => graph[f] ?? ['tourAttrs-2.js'];

  it('passes when only teacher chunks load the registry', () => {
    expect(studentRegistryProblems(files, importsOf, ['index-1.js'])).toEqual(
      []
    );
  });

  it('names a student page that loads the registry through a shared chunk', () => {
    const leaky = (f: string) =>
      f === 'tourAttrs-2.js'
        ? []
        : f === 'shared-5.js'
          ? ['tourAnchors-3.js']
          : f === 'StudentLoginPage-x.js'
            ? ['shared-5.js']
            : importsOf(f);
    const problems = studentRegistryProblems([...files, 'shared-5.js'], leaky, [
      'index-1.js',
    ]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(
      'StudentLoginPage loads the tour anchor registry'
    );
  });

  it('names the first load when a startup script loads the registry', () => {
    const startupLeak = (f: string) =>
      f === 'index-1.js' ? ['tourAnchors-3.js'] : importsOf(f);
    expect(
      studentRegistryProblems(files, startupLeak, ['index-1.js']).join('\n')
    ).toContain('first load loads the tour anchor registry');
  });

  it('fails when the registry chunk or a student entry is missing', () => {
    const problems = studentRegistryProblems(
      files.filter((f) => f !== 'tourAnchors-3.js' && f !== 'PollVoteApp-x.js'),
      importsOf,
      ['index-1.js']
    );
    expect(problems.join('\n')).toContain('No tourAnchors chunk');
    expect(problems.join('\n')).toContain('No PollVoteApp chunk');
  });
});
