import type { Toast } from '@/types';
import { logError } from '@/utils/logError';

export const assignmentCount = (n: number) =>
  `${n} assignment${n === 1 ? '' : 's'}`;
const plural = assignmentCount;

export function sharedVisibility<V>(
  targets: readonly { scoreVisibility?: V }[]
): V | undefined {
  const first = targets[0]?.scoreVisibility;
  return targets.every((t) => t.scoreVisibility === first) ? first : undefined;
}

export function reportBulkPublish(
  addToast: (message: string, type?: Toast['type']) => void,
  ok: number,
  failed: number,
  unpublish = false
): void {
  if (ok > 0)
    addToast(
      `Scores ${unpublish ? 'unpublished' : 'published'} for ${plural(ok)}.`,
      'success'
    );
  if (failed > 0)
    addToast(
      `Scores could not be ${unpublish ? 'unpublished' : 'published'} for ${plural(failed)}.`,
      'error'
    );
}

export async function runBulkPublish<A extends { id: string }>({
  targets,
  unpublish,
  mintToken,
  publishOne,
  addToast,
  logKey,
}: {
  targets: readonly A[];
  unpublish: boolean;
  mintToken?: () => Promise<string | null>;
  publishOne: (
    target: A,
    token: string | null,
    toast: (message: string, type?: Toast['type']) => void
  ) => Promise<boolean>;
  addToast: (message: string, type?: Toast['type']) => void;
  logKey: string;
}): Promise<number> {
  let token: string | null = null;
  if (mintToken && !unpublish) {
    try {
      token = await mintToken();
    } catch {
      token = null;
    }
  }
  const seen = new Set<string>();
  const toast = (message: string, type?: Toast['type']) => {
    const key = `${type ?? ''}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    addToast(message, type);
  };
  let ok = 0;
  let failed = 0;
  for (const t of targets) {
    try {
      if (await publishOne(t, token, toast)) ok++;
    } catch (err) {
      failed++;
      logError(logKey, err, { assignmentId: t.id });
    }
  }
  reportBulkPublish(addToast, ok, failed, unpublish);
  return ok;
}
