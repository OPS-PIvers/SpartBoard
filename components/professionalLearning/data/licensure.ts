import { deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  LICENSURE_DOC_ID,
  parseLicensure,
  type LicensureProfile,
} from '@/config/professionalLearningLicensure';

const licensureRef = (uid: string) =>
  doc(db, 'users', uid, 'userProfile', LICENSURE_DOC_ID);

export function watchMyLicensure(
  uid: string,
  onChange: (profile: LicensureProfile | null) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    licensureRef(uid),
    (snap) => onChange(snap.exists() ? parseLicensure(snap.data()) : null),
    onError
  );
}

export async function saveMyLicensure(
  uid: string,
  email: string,
  profile: LicensureProfile
): Promise<void> {
  await setDoc(licensureRef(uid), {
    ...profile,
    email: email.toLowerCase(),
    plLicensure: true,
    updatedAt: Date.now(),
  });
}

export async function removeMyLicensure(uid: string): Promise<void> {
  await deleteDoc(licensureRef(uid));
}
