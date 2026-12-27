import { storage } from '@/config/firebase';
import { ref as storageRef, uploadBytes } from 'firebase/storage';

export async function uploadPaperCrop(path: string, blob: Blob): Promise<void> {
  await uploadBytes(storageRef(storage, path), blob, {
    contentType: blob.type || 'image/webp',
  });
}
