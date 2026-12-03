// Student devices (Admin console policy `audience: "students"`): only the managed-profile ping answers.

/** The managed-storage key an admin sets for the student OU, and the value that turns student mode on. */
export const AUDIENCE_POLICY_KEY = 'audience';
export const STUDENT_AUDIENCE = 'students';

/** The popup a student sees in place of the side panel. */
export const STUDENT_POPUP = 'student/index.html';

/** Whether a managed-storage read puts this install in student mode. */
export const isStudentPolicy = (values: unknown): boolean =>
  typeof values === 'object' &&
  values !== null &&
  (values as Record<string, unknown>)[AUDIENCE_POLICY_KEY] === STUDENT_AUDIENCE;

export interface StudentModeDeps {
  readPolicy(): Promise<unknown>;
  /** Shows the student popup and hides the side panel, or the reverse. */
  applyUi(student: boolean): Promise<void>;
}

/** Reads the policy once per worker start and again when the admin changes it; a failed read is not student mode. */
export function createStudentMode(deps: StudentModeDeps) {
  let known = false;
  let reads = 0;
  // Only the newest read sets `known`, so a slow startup read can't undo a later change.
  const read = () => {
    const mine = ++reads;
    return deps
      .readPolicy()
      .then(isStudentPolicy, () => false)
      .then((on) => {
        if (mine === reads) known = on;
        return on;
      });
  };
  let current = read();
  // One redraw at a time, each from the latest read, so a startup read and a policy change never interleave.
  let queue: Promise<void> = Promise.resolve();
  const apply = () =>
    (queue = queue.then(() =>
      current.then((on) => deps.applyUi(on)).catch(() => undefined)
    ));
  return {
    get: () => current,
    /** The last answer read, for listeners that must decide at once; false until the first read lands. */
    now: () => known,
    apply,
    /** The policy changed: read it again and redraw. */
    async changed() {
      current = read();
      await apply();
    },
  };
}

/** The real Chrome calls behind student mode. */
export const chromeStudentModeDeps: StudentModeDeps = {
  readPolicy: () => chrome.storage.managed.get(AUDIENCE_POLICY_KEY),
  applyUi: async (student) => {
    await chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: !student })
      .catch(() => undefined);
    await chrome.sidePanel
      .setOptions({ enabled: !student })
      .catch(() => undefined);
    await chrome.action
      .setPopup({ popup: student ? STUDENT_POPUP : '' })
      .catch(() => undefined);
    await chrome.action
      .setTitle({ title: student ? 'SpartBoard' : 'SpartBoard tours' })
      .catch(() => undefined);
    if (student) {
      await chrome.contextMenus.removeAll().catch(() => undefined);
      await chrome.action.setBadgeText({ text: '' }).catch(() => undefined);
    }
  },
};
