import {
  PAPER_PRIVATE_SUBCOLLECTION,
  PAPER_TRANSCRIPTION_JOBS,
} from './paperWrittenTypes';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';

export function jobsCollection(db: Firestore, uid: string) {
  return db.collection('users').doc(uid).collection(PAPER_TRANSCRIPTION_JOBS);
}

export function privateRefFor(
  responseRef: DocumentReference,
  questionId: string
) {
  return responseRef.collection(PAPER_PRIVATE_SUBCOLLECTION).doc(questionId);
}
