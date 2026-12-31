import type { MiniAppItem } from '@/types';
import { miniAppSubmitCheck } from '@/functions/src/shared/miniAppGrading';

type Checked = Pick<MiniAppItem, 'html' | 'htmlFile' | 'submitCheck'>;

const inDrive = (app: Checked): boolean => !app.html && !!app.htmlFile;

const isCurrent = (app: Checked): boolean =>
  inDrive(app) || app.submitCheck?.len === (app.html ?? '').length;

export function withSubmitCheck<T extends Checked>(app: T): T {
  if (isCurrent(app)) return app;
  return { ...app, submitCheck: miniAppSubmitCheck(app.html ?? '') };
}

export function miniAppCanSubmit(app: Checked): boolean {
  return isCurrent(app)
    ? app.submitCheck?.submits === true
    : miniAppSubmitCheck(app.html ?? '').submits;
}

export function stampSubmitCheck<T extends Checked>(app: T): T {
  if (inDrive(app)) return app;
  return { ...app, submitCheck: miniAppSubmitCheck(app.html ?? '') };
}
