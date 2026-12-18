import React from 'react';
import { pastedImage } from '@/utils/quizAnswerImages';

export type UploadAnswerImage = (file: File) => Promise<string | null>;

export function useAnswerImagePicker(
  upload: UploadAnswerImage | undefined,
  onUploaded: (key: string, url: string) => void
) {
  const [uploadingKey, setUploadingKey] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const pickKeyRef = React.useRef<string | null>(null);
  const onUploadedRef = React.useRef(onUploaded);
  const mountedRef = React.useRef(true);
  const queueRef = React.useRef<Promise<void>>(Promise.resolve());
  React.useLayoutEffect(() => {
    onUploadedRef.current = onUploaded;
  });
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const send = (key: string, file: File): Promise<string | null> => {
    if (!upload) return Promise.resolve(null);
    const done = queueRef.current.then(async () => {
      if (!mountedRef.current) return null;
      setUploadingKey(key);
      try {
        const url = await upload(file);
        if (url && mountedRef.current) onUploadedRef.current(key, url);
        return url;
      } finally {
        setUploadingKey(null);
      }
    });
    queueRef.current = done.then(
      () => undefined,
      () => undefined
    );
    return done;
  };

  const uploadFor = upload
    ? (key: string) => (file: File) => send(key, file)
    : undefined;

  const pick = (key: string) => {
    pickKeyRef.current = key;
    inputRef.current?.click();
  };

  const pasteInto =
    (key: string) => (e: React.ClipboardEvent<HTMLInputElement>) => {
      if (!upload) return;
      const file = pastedImage(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      void send(key, file);
    };

  const fileInput = upload ? (
    <input
      // no-tour-anchor: hidden file input opened by the Add image button
      ref={inputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        const key = pickKeyRef.current;
        e.target.value = '';
        pickKeyRef.current = null;
        if (file && key) void send(key, file);
      }}
    />
  ) : null;

  return { uploadingKey, pick, pasteInto, fileInput, uploadFor };
}
