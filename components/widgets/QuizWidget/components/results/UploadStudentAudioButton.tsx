import React, { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { db } from '@/config/firebase';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/useQuizSession';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';
import {
  checkTeacherAudioFile,
  measureAudioDurationMs,
  saveTeacherAudioTake,
  TEACHER_AUDIO_ACCEPT,
  TEACHER_AUDIO_TYPES,
  teacherAudioFolder,
  teacherAudioMimeType,
  type TeacherAudioExpect,
  type TeacherAudioFileProblem,
} from '@/utils/teacherAudioUpload';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { Toast } from '@/types';

const PROBLEM_MESSAGE: Record<TeacherAudioFileProblem, string> = {
  type: 'Select an MP3, M4A, WAV, WebM or OGG file.',
  size: 'Audio files can be up to 4 MB.',
  empty: 'This audio file is empty. Select another file.',
};

export interface UploadStudentAudioButtonProps {
  sessionId: string;
  quizTitle: string;
  responseKey: string;
  questionId: string;
  questionNumber: number;
  /** "Last, First"; names the Drive file. */
  studentName: string;
  addToast: (message: string, type?: Toast['type']) => void;
  /** The response's attempt count and the session state when the button rendered. */
  expect: TeacherAudioExpect;
  /** `link` sits in a student report line; `button` sits in the grader. */
  variant?: 'link' | 'button';
  style?: React.CSSProperties;
  iconStyle?: React.CSSProperties;
}

/** Renders the button for one student and question, or nothing when the upload doesn't apply. */
export type RenderUploadAudio = (args: {
  responseKey: string;
  questionId: string;
  questionNumber: number;
  variant: 'link' | 'button';
  style?: React.CSSProperties;
  iconStyle?: React.CSSProperties;
}) => React.ReactNode;

function driveFileName(name: string, questionNumber: number, ext: string) {
  const safe = Array.from(name)
    .filter((ch) => ch.charCodeAt(0) >= 0x20 && !'\\/:*?"<>|'.includes(ch))
    .join('')
    .trim()
    .slice(0, 60);
  return `${safe || 'Student'} - Q${questionNumber} - uploaded.${ext}`;
}

/** Uploads an audio file to the teacher's Drive and records it as the student's newest attempt. */
export const UploadStudentAudioButton: React.FC<
  UploadStudentAudioButtonProps
> = ({
  sessionId,
  quizTitle,
  responseKey,
  questionId,
  questionNumber,
  studentName,
  addToast,
  expect,
  variant = 'link',
  style,
  iconStyle,
}) => {
  const { driveService } = useGoogleDrive();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    const problem = checkTeacherAudioFile(file);
    const mimeType = teacherAudioMimeType(file);
    if (problem || !mimeType) {
      addToast(PROBLEM_MESSAGE[problem ?? 'type'], 'error');
      return;
    }
    if (!driveService) {
      addToast('Connect Google Drive to upload files.', 'error');
      return;
    }
    setBusy(true);
    let driveFileId: string | null = null;
    try {
      const durationMs = await measureAudioDurationMs(file);
      if (durationMs === null) {
        addToast(
          "This audio file can't be played. Select another file.",
          'error'
        );
        return;
      }
      const ext = TEACHER_AUDIO_TYPES[mimeType] ?? 'audio';
      const blob =
        file.type === mimeType ? file : new Blob([file], { type: mimeType });
      const driveFile = await uploadDriveAsset(driveService, {
        blob,
        name: driveFileName(studentName, questionNumber, ext),
        folder: teacherAudioFolder(quizTitle),
        audience: 'private',
      });
      driveFileId = driveFile.id;
      await saveTeacherAudioTake(
        db,
        {
          sessionsCollection: QUIZ_SESSIONS_COLLECTION,
          responsesCollection: RESPONSES_COLLECTION,
        },
        sessionId,
        responseKey,
        questionId,
        {
          artifactId: crypto.randomUUID(),
          driveFileId: driveFile.id,
          mimeType,
          bytes: file.size,
          ...(durationMs > 0 ? { durationMs } : {}),
          at: Date.now(),
        },
        expect
      );
      addToast('Audio uploaded.', 'success');
    } catch (err) {
      console.error('[UploadStudentAudioButton] upload failed', err);
      // A file the response never points at would sit unseen in Drive.
      if (driveFileId) {
        const orphan = driveFileId;
        void driveService.deleteFile(orphan).catch(() => undefined);
      }
      addToast("Couldn't upload this audio. Try again.", 'error');
    } finally {
      setBusy(false);
    }
  };

  const className =
    variant === 'button'
      ? 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-brand-blue-primary hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary'
      : 'touch-target-expand relative inline-flex items-center shrink-0 rounded-sm font-sans font-semibold text-brand-blue-primary hover:underline disabled:opacity-60 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary';
  const Icon = busy ? Loader2 : Upload;

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        aria-label={`Upload audio for Q${questionNumber}`}
        {...tourFieldAttr(
          'quiz-results.upload-audio',
          'quiz',
          String(questionNumber)
        )}
        className={className}
        style={{ gap: 'min(3px, 0.8cqmin)', ...style }}
      >
        <Icon
          aria-hidden
          className={`${variant === 'button' ? 'h-4 w-4' : ''} ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`}
          style={iconStyle}
        />
        {busy ? 'Uploading' : 'Upload audio'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={TEACHER_AUDIO_ACCEPT}
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
    </>
  );
};
