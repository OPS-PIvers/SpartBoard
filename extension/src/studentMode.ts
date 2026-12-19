export const AUDIENCE_POLICY_KEY = 'audience';
export const STUDENT_AUDIENCE = 'students';

export const STUDENT_POPUP = 'student/index.html';

export const isStudentPolicy = (values: unknown): boolean =>
  typeof values === 'object' &&
  values !== null &&
  (values as Record<string, unknown>)[AUDIENCE_POLICY_KEY] === STUDENT_AUDIENCE;

export interface StudentModeDeps {
  readPolicy(): Promise<unknown>;
  applyUi(student: boolean): Promise<void>;
}

export function createStudentMode(deps: StudentModeDeps) {
  let known = false;
  let reads = 0;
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
  let queue: Promise<void> = Promise.resolve();
  const apply = () =>
    (queue = queue.then(() =>
      current.then((on) => deps.applyUi(on)).catch(() => undefined)
    ));
  return {
    get: () => current,
    now: () => known,
    apply,
    async changed() {
      current = read();
      await apply();
    },
  };
}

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
