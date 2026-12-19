import { httpsCallableFromURL } from 'firebase/functions';
import { functions } from '@/config/firebase';

export function ltiExchangeCallable<T>() {
  return httpsCallableFromURL<{ code: string }, T>(
    functions,
    `${window.location.origin}/lti/exchange`
  );
}
