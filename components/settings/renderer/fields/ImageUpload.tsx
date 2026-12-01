import React from 'react';
import type { FieldProps } from '../FieldProps';
import type { ImageUploadField as ImageUploadFieldSchema } from '@/components/settings/schema/types';
import { useStorage } from '@/hooks/useStorage';
import { useAuth } from '@/context/useAuth';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';

const MAX_BYTES = 5 * 1024 * 1024;

// Image URL field on the shared image picker (5 MB cap).
export const ImageUpload: React.FC<
  FieldProps<ImageUploadFieldSchema<string>>
> = ({ field, value, onChange, id, describedBy, labelId, disabled, ctx }) => {
  const { user } = useAuth();
  const { deleteFile, uploadDisplayImage } = useStorage();
  const url = typeof value === 'string' ? value : '';

  const replaceUrl = (nextUrl: string) => {
    const previousUrl = url;
    onChange(nextUrl);
    if (previousUrl && previousUrl !== nextUrl) {
      void deleteFile(previousUrl).catch((err) => {
        console.warn('[ImageUpload] Failed to delete replaced image.', err);
      });
    }
  };

  return (
    <div
      id={id}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      <fieldset disabled={disabled} className="contents">
        <ImagePicker
          value={url}
          accept={field.accept}
          maxBytes={MAX_BYTES}
          disabled={disabled}
          pasteScope="element"
          tourScope={{ type: ctx.widget.type, field: field.key }}
          upload={(file) => {
            if (!user) throw new Error('Sign in to upload images.');
            return uploadDisplayImage(user.uid, file);
          }}
          onChange={replaceUrl}
          onRemove={() => replaceUrl('')}
        />
      </fieldset>
    </div>
  );
};
