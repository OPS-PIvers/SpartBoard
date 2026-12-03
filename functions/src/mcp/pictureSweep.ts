// Daily trash of week-old pictures teachers shared with Claude, before the doc TTL drops the only pointer to them.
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
    // Daily 02:45 America/Chicago, outside classroom hours.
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
