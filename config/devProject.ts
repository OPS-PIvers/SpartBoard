export const IS_DEV_PROJECT =
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard-dev';

export const DRIVE_APP_FOLDER = IS_DEV_PROJECT
  ? 'SpartBoard Dev'
  : 'SpartBoard';
