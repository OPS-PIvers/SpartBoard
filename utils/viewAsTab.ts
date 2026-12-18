import type { StudentPreviewHandoff } from '@/types/viewAs';

export const VIEW_AS_PARAM = 'viewAs';
export const VIEW_AS_READY = 'spart-view-as-ready';
export const VIEW_AS_HANDOFF = 'spart-view-as-handoff';
export const VIEW_AS_ENDED = 'spart-view-as-ended';
export const VIEW_AS_STUDENT = 'student';
export const VIEW_AS_STUDENT_HANDOFF = 'spart-view-as-student-handoff';

export const isViewAsTab: boolean =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has(VIEW_AS_PARAM);

export const isStudentPreviewTab: boolean =
  isViewAsTab &&
  new URLSearchParams(window.location.search).get(VIEW_AS_PARAM) ===
    VIEW_AS_STUDENT;

export interface ViewAsHandoff {
  sid: string;
  token: string;
  targetUid: string;
  targetEmail: string;
  adminTarget: boolean;
  expiresAt: number;
  canUnlock?: boolean;
}

export interface ViewAsTabState {
  session: ViewAsHandoff | null;
  student: StudentPreviewHandoff | null;
  studentPage: 'activity' | 'my-assignments';
  unlocked: boolean;
  ended: boolean;
  blockedNotice: number;
  savedNotice: number;
}

let state: ViewAsTabState = {
  session: null,
  student: null,
  studentPage: 'activity',
  unlocked: false,
  ended: false,
  blockedNotice: 0,
  savedNotice: 0,
};
const listeners = new Set<() => void>();

export function getViewAsTabState(): ViewAsTabState {
  return state;
}

export function subscribeViewAsTab(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateViewAsTabState(patch: Partial<ViewAsTabState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function viewAsSuppressesBackgroundWrites(): boolean {
  return isViewAsTab;
}

export function viewAsBlocksWrite(): boolean {
  if (!isViewAsTab || (state.unlocked && !state.ended)) return false;
  if (state.blockedNotice === 0) updateViewAsTabState({ blockedNotice: 1 });
  return true;
}

export function getStudentPreview(): StudentPreviewHandoff | null {
  return state.student;
}

export function studentPreviewBlocksWrite(): boolean {
  return isStudentPreviewTab || state.student !== null;
}

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

export function isolateViewAsStorage(target: Window = window): boolean {
  try {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      Object.defineProperty(target, name, {
        value: new MemoryStorage(),
        configurable: true,
        enumerable: true,
      });
    }
    return (
      target.localStorage instanceof MemoryStorage &&
      target.sessionStorage instanceof MemoryStorage
    );
  } catch {
    return false;
  }
}

export const viewAsStorageIsolated: boolean = isViewAsTab
  ? isolateViewAsStorage()
  : false;

export class ViewAsReadOnlyError extends Error {
  constructor() {
    super('View-only');
    this.name = 'ViewAsReadOnlyError';
  }
}

export function assertViewAsCanWrite(): void {
  if (viewAsBlocksWrite()) throw new ViewAsReadOnlyError();
}

export function viewAsAuditsWrite(): boolean {
  return isViewAsTab && state.unlocked && !state.ended;
}

let auditedWriteDepth = 0;
const OUTWARD_WINDOW_MS = 60_000;
let outwardWindows: { collections: readonly string[]; endsAt: number }[] = [];

export function runAuditedWrite<T>(fn: () => T): T {
  auditedWriteDepth += 1;
  try {
    return fn();
  } finally {
    auditedWriteDepth -= 1;
  }
}

export function viewAsWriteIsAudited(): boolean {
  return auditedWriteDepth > 0;
}

export function openViewAsOutwardWindow(collections: readonly string[]): void {
  if (collections.length === 0) return;
  const now = Date.now();
  outwardWindows = [
    ...outwardWindows.filter((w) => w.endsAt > now),
    { collections, endsAt: now + OUTWARD_WINDOW_MS },
  ];
}

function inOutwardWindow(path: string, now: number): boolean {
  const ids = path.split('/').filter((_, i) => i % 2 === 0);
  return outwardWindows.some(
    (w) => w.endsAt > now && w.collections.some((c) => ids.includes(c))
  );
}

const VIEW_AS_LOCAL_ONLY = [
  /^users\/[^/]+\/dashboards(\/|$)/,
  /^users\/[^/]+\/plc_state(\/|$)/,
  /^plcs\/[^/]+\/presence(\/|$)/,
];

function isLocalOnlyPath(path: string): boolean {
  return VIEW_AS_LOCAL_ONLY.some((re) => re.test(path));
}

const USER_ACTION_WINDOW_MS = 30_000;
let lastUserActionAt = Number.NEGATIVE_INFINITY;

export function noteViewAsUserAction(now: number = Date.now()): void {
  lastUserActionAt = now;
}

if (isViewAsTab && typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(type, () => noteViewAsUserAction(), {
      capture: true,
      passive: true,
    });
  }
}

export function viewAsBlocksRawWrite(paths: readonly string[]): boolean {
  if (!isViewAsTab) return false;
  if (!state.unlocked || state.ended) {
    viewAsBlocksWrite();
    return true;
  }
  if (auditedWriteDepth > 0) return false;
  if (paths.length === 0 || paths.some(isLocalOnlyPath)) return true;
  const now = Date.now();
  if (paths.every((p) => inOutwardWindow(p, now))) return false;
  return now - lastUserActionAt > USER_ACTION_WINDOW_MS;
}

export function viewAsRawWriteNeedsAudit(paths: readonly string[]): boolean {
  if (!isViewAsTab || !state.unlocked || state.ended) return false;
  if (auditedWriteDepth > 0) return false;
  const now = Date.now();
  return !paths.every((p) => inOutwardWindow(p, now));
}
