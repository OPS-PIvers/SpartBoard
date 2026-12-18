import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from '../secrets';
import { sweepOldPictures } from './pictureUploads';

export const claudePictureSweep = onSchedule(
  {
    schedule: '45 2 * * *',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async () => {
    const result = await sweepOldPictures(admin.firestore());
    logger.info('[claudePictureSweep] done', result);
  }
);
