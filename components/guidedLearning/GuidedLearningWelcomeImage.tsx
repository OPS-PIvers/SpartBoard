import React, { useState } from 'react';

interface GuidedLearningWelcomeImageProps {
  url: string;
  alt?: string;
  className?: string;
}

export const GuidedLearningWelcomeImage: React.FC<
  GuidedLearningWelcomeImageProps
> = ({ url, alt, className = '' }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === url) return null;
  return (
    <img
      src={url}
      alt={alt?.trim() ?? ''}
      data-testid="gl-welcome-image"
      draggable={false}
      onError={() => setFailedUrl(url)}
      className={`block aspect-video w-full rounded-xl border border-slate-200 object-cover ${className}`}
    />
  );
};
