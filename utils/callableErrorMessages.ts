import * as firebaseFunctions from 'firebase/functions';
import type { HttpsCallable } from 'firebase/functions';

export * from 'firebase/functions';

const SDK_STATUS_SUFFIX = / \[\d{1,3}\]$/;

function withServerMessage(err: unknown): unknown {
  if (err instanceof firebaseFunctions.FunctionsError)
    err.message = err.message.replace(SDK_STATUS_SUFFIX, '');
  return err;
}

function withServerMessages<Req, Res, Chunk>(
  call: HttpsCallable<Req, Res, Chunk>
): HttpsCallable<Req, Res, Chunk> {
  return Object.assign(
    (data?: Req | null) =>
      call(data).catch((err: unknown) => {
        throw withServerMessage(err);
      }),
    { stream: call.stream }
  );
}

export const httpsCallable = ((...args) =>
  withServerMessages(
    firebaseFunctions.httpsCallable(...args)
  )) as typeof firebaseFunctions.httpsCallable;

export const httpsCallableFromURL = ((...args) =>
  withServerMessages(
    firebaseFunctions.httpsCallableFromURL(...args)
  )) as typeof firebaseFunctions.httpsCallableFromURL;
