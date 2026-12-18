import { setGlobalOptions } from 'firebase-functions/v2';
import * as admin from './firebaseAdmin';
import './devDriveWriteGuard';
import './axiosErrorScrub';

setGlobalOptions({ region: 'us-central1' });

if (admin.apps.length === 0) {
  admin.initializeApp();
}
