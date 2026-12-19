import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  parseCertificate,
  type CheckedCertificate,
} from '@/config/professionalLearningRecords';

export async function readCertificate(
  code: string
): Promise<CheckedCertificate | null> {
  const snap = await getDoc(doc(db, 'pl_certificates', code));
  return snap.exists() ? parseCertificate(snap.data()) : null;
}
