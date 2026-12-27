import {
  runTransaction,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase/firestore';

export const getDocOnServer = (
  ref: DocumentReference
): Promise<DocumentSnapshot> =>
  runTransaction(ref.firestore, (tx) => tx.get(ref));
