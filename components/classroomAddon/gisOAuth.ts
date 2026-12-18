import { isViewAsTab } from '@/utils/viewAsTab';

const GIS_SRC = 'https://accounts.google.com/gsi/client';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

export function ensureGis(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Not in a browser.'));
      return;
    }
    const ready = () =>
      typeof window.google !== 'undefined' && !!window.google.accounts?.oauth2;
    if (ready()) {
      resolve();
      return;
    }
    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SRC}"]`
    );
    if (!script) {
      script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    const deadline = Date.now() + 8000;
    const poll = window.setInterval(() => {
      if (ready()) {
        window.clearInterval(poll);
        resolve();
      } else if (Date.now() > deadline) {
        window.clearInterval(poll);
        reject(new Error('GIS script did not load.'));
      }
    }, 100);
  });
}

export interface RequestAccessTokenOptions {
  prompt?: '' | 'none';
}

export function requestAccessToken(
  scope: string,
  loginHint: string | undefined,
  options: RequestAccessTokenOptions = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (isViewAsTab) {
      reject(new Error('Google Classroom is not available in View as.'));
      return;
    }
    if (!CLIENT_ID) {
      reject(new Error('VITE_GOOGLE_CLIENT_ID is not set in this build.'));
      return;
    }
    const init = window.google.accounts.oauth2.initTokenClient as (config: {
      client_id: string;
      scope: string;
      hint?: string;
      callback: (resp: { access_token?: string; error?: string }) => void;
      error_callback?: (err: { type?: string; message?: string }) => void;
    }) => { requestAccessToken: (overrides?: { prompt?: string }) => void };

    const client = init({
      client_id: CLIENT_ID,
      scope,
      hint: loginHint,
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(`OAuth error: ${resp.error}`));
          return;
        }
        if (!resp.access_token) {
          reject(new Error('No access token returned.'));
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(
          new Error(
            `OAuth popup failed: ${err?.type ?? err?.message ?? 'unknown'}`
          )
        );
      },
    });
    client.requestAccessToken(
      options.prompt !== undefined ? { prompt: options.prompt } : undefined
    );
  });
}

export const CLASSROOM_ADDON_TEACHER_SCOPE =
  'https://www.googleapis.com/auth/classroom.addons.teacher';

export async function requestClassroomTeacherToken(
  loginHint?: string
): Promise<string> {
  await ensureGis();
  return requestAccessToken(CLASSROOM_ADDON_TEACHER_SCOPE, loginHint);
}

export const CLASSROOM_COURSES_READONLY_SCOPE =
  'https://www.googleapis.com/auth/classroom.courses.readonly';

export const CLASSROOM_COURSEWORK_STUDENTS_SCOPE =
  'https://www.googleapis.com/auth/classroom.coursework.students';

export async function requestClassroomAssignToken(
  loginHint?: string
): Promise<string> {
  await ensureGis();
  const scope = [
    CLASSROOM_COURSES_READONLY_SCOPE,
    CLASSROOM_ADDON_TEACHER_SCOPE,
    CLASSROOM_COURSEWORK_STUDENTS_SCOPE,
  ].join(' ');
  return requestAccessToken(scope, loginHint);
}

export async function requestClassroomFinalGradeToken(
  loginHint?: string
): Promise<string> {
  await ensureGis();
  return requestAccessToken(CLASSROOM_COURSEWORK_STUDENTS_SCOPE, loginHint);
}
