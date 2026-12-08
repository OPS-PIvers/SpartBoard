import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, hintClass, inputClass } from './panelControls';
import type { GuidedLearningEditorController } from '../useGuidedLearningEditorState';
import { tourAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { GL_MAX_IMAGE_BYTES } from '@/utils/guidedLearningMedia';
import { Checkbox } from '@/components/common/Checkbox';

type WelcomeState = Pick<
  GuidedLearningEditorController,
  | 'welcomeEnabled'
  | 'setWelcomeEnabled'
  | 'welcomeMessage'
  | 'setWelcomeMessage'
  | 'welcomeImageUrl'
  | 'welcomeImageAlt'
  | 'setWelcomeImageAlt'
  | 'setWelcomeImageFromFile'
  | 'removeWelcomeImage'
  | 'welcomeImageUploading'
  | 'imageError'
>;

/** Right column while the pinned Welcome card is selected. */
export const StudioWelcomePanel: React.FC<{ state: WelcomeState }> = ({
  state,
}) => {
  const { t } = useTranslation();
  const {
    welcomeEnabled,
    setWelcomeEnabled,
    welcomeMessage,
    setWelcomeMessage,
    welcomeImageUrl,
    welcomeImageAlt,
    setWelcomeImageAlt,
    setWelcomeImageFromFile,
    removeWelcomeImage,
    welcomeImageUploading,
    imageError,
  } = state;
  const takeImage = useCallback(
    ([file]: File[]) => setWelcomeImageFromFile(file),
    [setWelcomeImageFromFile]
  );
  return (
    <section
      aria-labelledby="gl-studio-welcome-heading"
      data-testid="gl-studio-welcome-section"
      className="flex flex-col gap-6 p-4"
    >
      <h2
        id="gl-studio-welcome-heading"
        className="text-lg font-bold text-slate-900"
      >
        {t('glStudio.welcomeScreen')}
      </h2>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <Checkbox
          anchor={tourAttr('studio.props-welcome-enabled')}
          checked={welcomeEnabled}
          onChange={(checked) => setWelcomeEnabled(checked)}
          className="mt-0.5"
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-xs font-bold">
            {t('glStudio.welcomeToggle')}
          </span>
          <span className={hintClass}>{t('glStudio.welcomeHint')}</span>
        </span>
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold text-slate-600">
          {t('glStudio.welcomeImage')}
        </span>
        <ImagePicker
          value={welcomeImageUrl}
          takeFiles={takeImage}
          onRemove={removeWelcomeImage}
          maxBytes={GL_MAX_IMAGE_BYTES}
          disabled={welcomeImageUploading}
          tourScope={{ type: 'guided-learning', field: 'welcomeImage' }}
          tourOverrides={{
            upload: tourAttr('studio.props-welcome-image'),
            remove: tourAttr('studio.props-welcome-image-remove'),
          }}
        />
        {imageError && (
          <p role="alert" className="text-xs text-red-700">
            {imageError}
          </p>
        )}
      </div>
      {welcomeImageUrl && (
        <Field label={t('glStudio.welcomeImageAlt')}>
          <input
            type="text"
            value={welcomeImageAlt}
            maxLength={200}
            onChange={(e) => setWelcomeImageAlt(e.target.value)}
            {...tourAttr('studio.props-welcome-image-alt')}
            placeholder={t('glStudio.welcomeImageAltPlaceholder')}
            className={inputClass}
          />
        </Field>
      )}
      <Field label={t('glStudio.welcomeMessage')}>
        <textarea
          value={welcomeMessage}
          onChange={(e) => setWelcomeMessage(e.target.value)}
          rows={4}
          {...tourAttr('studio.props-welcome-message')}
          placeholder={t('glStudio.welcomePlaceholder')}
          className={`${inputClass} resize-none`}
        />
      </Field>
    </section>
  );
};
