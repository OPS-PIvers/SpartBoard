import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { fetched, loaderMounts } = vi.hoisted(() => ({
  fetched: [] as string[],
  loaderMounts: vi.fn(),
}));

vi.mock('@/components/common/PageLoader', () => ({
  PageLoader: () => {
    React.useLayoutEffect(() => {
      loaderMounts();
    }, []);
    return <p>loader</p>;
  },
}));
vi.mock('@/context/StudentAuthContext', () => ({
  StudentAuthProvider: ({ children }: { children: React.ReactNode }) =>
    children,
  RequireStudentAuth: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/student/StudentIdleTimeoutGuard', () => ({
  StudentIdleTimeoutGuard: () => null,
}));
vi.mock('@/components/student/tours/StudentTours', () => ({
  StudentTours: () => null,
}));
vi.mock('@/components/layout/ForceReloadWatcher', () => ({
  ForceReloadWatcher: () => null,
}));
const studentPage = (name: string, exported: string) => () => {
  fetched.push(name);
  return { [exported]: () => <p>{name} page</p> };
};

const openAt = async (path: string) => {
  window.history.replaceState(null, '', path);
  const { default: App } = await import('@/App');
  await vi.dynamicImportSettled();
  return App;
};

beforeEach(() => {
  vi.resetModules();
  vi.doMock(
    '@/components/quiz/QuizStudentApp',
    studentPage('quiz', 'QuizStudentApp')
  );
  vi.doMock(
    '@/components/student/MyAssignmentsPage',
    studentPage('my-assignments', 'MyAssignmentsPage')
  );
  vi.doMock(
    '@/components/student/StudentLoginPage',
    studentPage('login', 'StudentLoginPage')
  );
  vi.doMock(
    '@/components/student/writing/WritingAssignmentPage',
    studentPage('writing', 'WritingAssignmentPage')
  );
  fetched.length = 0;
  loaderMounts.mockClear();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it.each([
  ['/quiz', 'quiz'],
  ['/quiz/ABC123', 'quiz'],
  ['/my-assignments', 'my-assignments'],
  ['/student/login', 'login'],
  ['/writing/assignment-1', 'writing'],
])(
  'fetches the page for %s before the first render and shows no loader',
  async (path, page) => {
    const App = await openAt(path);
    expect(fetched).toEqual([page]);

    render(<App />);

    expect(screen.getByText(`${page} page`)).toBeInTheDocument();
    expect(loaderMounts).not.toHaveBeenCalled();
  }
);

it.each(['/', '/quizzes', '/join'])(
  'fetches no student page early for %s',
  async (path) => {
    await openAt(path);
    expect(fetched).toEqual([]);
  }
);
