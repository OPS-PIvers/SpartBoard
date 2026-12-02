import type JSZip from 'jszip';
import { DocumentTooLargeError } from './limits';

/** Unpacked bytes still allowed for this import, shared across every entry. */
export interface UnzipBudget {
  remaining: number;
}

/** JSZip's `internalStream`, which its type definitions leave out. */
interface ZipStream {
  on(event: 'data', cb: (chunk: Uint8Array<ArrayBuffer>) => void): ZipStream;
  on(event: 'error', cb: (err: Error) => void): ZipStream;
  on(event: 'end', cb: () => void): ZipStream;
  pause(): ZipStream;
  resume(): ZipStream;
}

/** Streams an entry out of the zip and stops once the budget runs out. */
export function unzipCapped(
  entry: JSZip.JSZipObject,
  budget: UnzipBudget,
  tooLargeMessage: string
): Promise<Uint8Array<ArrayBuffer>[]> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const stream = (
      entry as unknown as {
        internalStream: (type: 'uint8array') => ZipStream;
      }
    ).internalStream('uint8array');
    stream
      .on('data', (chunk: Uint8Array<ArrayBuffer>) => {
        budget.remaining -= chunk.length;
        if (budget.remaining < 0) {
          stream.pause();
          reject(new DocumentTooLargeError(tooLargeMessage));
          return;
        }
        chunks.push(chunk);
      })
      .on('error', reject)
      .on('end', () => resolve(chunks))
      .resume();
  });
}

export async function unzipText(
  entry: JSZip.JSZipObject,
  budget: UnzipBudget,
  tooLargeMessage: string
): Promise<string> {
  const decoder = new TextDecoder();
  const chunks = await unzipCapped(entry, budget, tooLargeMessage);
  return (
    chunks.map((c) => decoder.decode(c, { stream: true })).join('') +
    decoder.decode()
  );
}
