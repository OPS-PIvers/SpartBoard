import i18n from '@/i18n';

export const MINI_APPS_TOO_LARGE_TOAST_KEY = 'mini-apps-too-large';

export const miniAppsTooLargeMessage = (): string =>
  i18n.t('miniAppNotices.tooLargeToShare', {
    defaultValue:
      'Some Mini Apps are too large to share. They will appear empty for others.',
  });
