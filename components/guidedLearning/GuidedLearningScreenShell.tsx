import React from 'react';
import {
  STUDENT_PRIMARY_BUTTON,
  StudentScreenLogo,
  StudentScreenShell,
} from '@/components/student/StudentScreenShell';
import { GuidedLearningWelcomeImage } from './GuidedLearningWelcomeImage';

export const GuidedLearningScreenShell = StudentScreenShell;
export const GuidedLearningLogo = StudentScreenLogo;
export const GL_PRIMARY_BUTTON = STUDENT_PRIMARY_BUTTON;

interface GuidedLearningWelcomeHeaderProps {
  title: string;
  imageUrl?: string;
  imageAlt?: string;
  children?: React.ReactNode;
  titleAs?: 'h1' | 'p';
}

export const GuidedLearningWelcomeHeader: React.FC<
  GuidedLearningWelcomeHeaderProps
> = ({ title, imageUrl, imageAlt, children, titleAs: Title = 'h1' }) => (
  <>
    {imageUrl ? (
      <GuidedLearningWelcomeImage
        url={imageUrl}
        alt={imageAlt}
        className="mb-6"
      />
    ) : (
      <GuidedLearningLogo />
    )}
    <Title className="text-2xl font-semibold tracking-tight text-slate-900 break-words">
      {title}
    </Title>
    {children}
  </>
);

export const GuidedLearningWelcomeMessage: React.FC<{ text: string }> = ({
  text,
}) => (
  <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-slate-600">
    {text}
  </p>
);
