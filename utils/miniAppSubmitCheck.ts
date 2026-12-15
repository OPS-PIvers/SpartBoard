// Whether a Mini App can collect submissions: saved on the app so the library and assign stepper never parse HTML on render.
import type { MiniAppItem } from '@/types';
import { miniAppSubmitCheck } from '@/utils/miniAppGrading';

type Checked = Pick<MiniAppItem, 'html' | 'htmlFile' | 'submitCheck'>;

// A Drive-stored app's check was taken on its full HTML before upload.
const inDrive = (app: Checked): boolean => !app.html && !!app.htmlFile;

const isCurrent = (app: Checked): boolean =>
  inDrive(app) || app.submitCheck?.len === (app.html ?? '').length;

/** Adds or refreshes `submitCheck` when it is missing or was taken on different HTML. */
export function withSubmitCheck<T extends Checked>(app: T): T {
  if (isCurrent(app)) return app;
  return { ...app, submitCheck: miniAppSubmitCheck(app.html ?? '') };
}

export function miniAppCanSubmit(app: Checked): boolean {
  return isCurrent(app)
    ? app.submitCheck?.submits === true
    : miniAppSubmitCheck(app.html ?? '').submits;
}

/** Save paths always re-check, since an edit can keep the HTML the same length. */
export function stampSubmitCheck<T extends Checked>(app: T): T {
  if (inDrive(app)) return app;
  return { ...app, submitCheck: miniAppSubmitCheck(app.html ?? '') };
}
