import React, { useContext } from 'react';
import { ImagePlus } from 'lucide-react';
import {
  StudentPhotoPickerContext,
  useStudentPhotoPicker,
  type StudentPhotoNotify,
  type StudentPhotoTarget,
} from './useStudentPhotoPicker';

/** One shared photo picker for a list of student rows, such as the Edit Class table. */
export const StudentPhotoPickerProvider: React.FC<{
  tourScope: { type: string; field: string };
  notify?: StudentPhotoNotify;
  children: React.ReactNode;
}> = ({ tourScope, notify, children }) => {
  const api = useStudentPhotoPicker({ tourScope, notify });
  return (
    <StudentPhotoPickerContext.Provider value={api}>
      {api.picker}
      {children}
    </StudentPhotoPickerContext.Provider>
  );
};

/** A student's photo, or an add-photo icon when there is none; tapping it opens the shared picker. */
export const StudentPhotoButton: React.FC<{
  target: StudentPhotoTarget;
  size?: number;
  anchor?: Record<string, string>;
}> = ({ target, size = 32, anchor }) => {
  const api = useContext(StudentPhotoPickerContext);
  if (!api || api.photos.status === 'off') return null;
  const url = api.photos.urlFor(target.key);
  const label = url
    ? `Change photo for ${target.first}`
    : `Add photo for ${target.first}`;
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => api.open(target, e.currentTarget)}
      {...anchor}
      className="shrink-0 flex items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50 text-slate-400 hover:border-brand-blue-primary hover:text-brand-blue-primary transition-colors touch-target-expand"
      style={{ width: size, height: size }}
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <ImagePlus className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );
};
