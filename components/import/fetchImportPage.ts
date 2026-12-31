import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  ImportInboxItem,
  ImportSendRequest,
} from '@/functions/src/shared/import/contract';

export type ImportPageFetchResult =
  | { status: 'ok'; page: ImportSendRequest }
  | { status: 'blocked' }
  | { status: 'not-a-page'; contentType: string }
  | {
      status: 'use-extension';
      reason: 'sign-in' | 'refused' | 'unreachable' | 'no-content';
    };

export type DroppedPage =
  | { status: 'reading' }
  | { status: 'read'; item: ImportInboxItem }
  | { status: 'blocked' }
  | { status: 'use-extension' }
  | { status: 'plain' };

export async function readDroppedPage(url: string): Promise<DroppedPage> {
  try {
    const call = httpsCallable<{ url: string }, ImportPageFetchResult>(
      functions,
      'fetchImportPageV1'
    );
    const { data } = await call({ url });
    if (data.status === 'ok')
      return {
        status: 'read',
        item: {
          ...data.page,
          id: `page:${data.page.url}`,
          receivedAt: Date.now(),
        },
      };
    if (data.status === 'blocked') return { status: 'blocked' };
    if (data.status === 'use-extension') return { status: 'use-extension' };
    return { status: 'plain' };
  } catch (err) {
    console.error('[Import] could not read the dropped page', err);
    return { status: 'plain' };
  }
}
