import { useRef, useState } from 'react';
import { logError } from '@/utils/logError';
import {
  uploadDriveAsset,
  type DriveAssetDrive,
} from '@/utils/driveAssetUpload';
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_NAME,
  type PartUpload,
} from '@/config/professionalLearningDelivery';
import { completePart } from '../data/learningDelivery';

const UPLOAD_FOLDER = 'Assets/ProfessionalLearning';
const UPLOAD_FAILED = "That file couldn't be uploaded. Try again.";

export const failText = (err: unknown): string => {
  const code =
    err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String(err.message)
      : '';
  return ['functions/failed-precondition', 'functions/not-found'].includes(
    code
  ) && message
    ? message
    : "That part couldn't be saved. Try again.";
};

export interface PartUploadState {
  busy: boolean;
  error: string | null;
  file: PartUpload | null;
  failed?: boolean;
  saved?: boolean;
}

export interface PartUploads {
  states: Record<string, PartUploadState | undefined>;
  pick: (
    partId: string,
    drive: DriveAssetDrive<{ id: string }>,
    file: File
  ) => Promise<void>;
  retry: (partId: string) => Promise<void>;
}

export function usePartUploads(
  moduleId: string,
  doneIds: readonly string[]
): PartUploads {
  const [states, setStates] = useState<PartUploads['states']>({});
  const running = useRef(new Set<string>());
  if (doneIds.some((id) => states[id])) {
    setStates(
      Object.fromEntries(
        Object.entries(states).filter(([id]) => !doneIds.includes(id))
      )
    );
  }

  const set = (partId: string, next: PartUploadState) =>
    setStates((all) => ({ ...all, [partId]: next }));

  const save = async (partId: string, file: PartUpload, failed = false) => {
    set(partId, { busy: true, error: null, file, failed });
    try {
      await completePart(moduleId, partId, { file });
      set(partId, { busy: false, error: null, file, saved: true });
    } catch (err) {
      logError('ProfessionalLearning save upload part', err, {
        moduleId,
        partId,
      });
      set(partId, { busy: false, error: failText(err), file, failed: true });
    }
  };

  const once = async (partId: string, work: () => Promise<void>) => {
    if (running.current.has(partId)) return;
    running.current.add(partId);
    try {
      await work();
    } finally {
      running.current.delete(partId);
    }
  };

  const pick: PartUploads['pick'] = (partId, drive, file) =>
    once(partId, async () => {
      const fail = (error: string) =>
        set(partId, { busy: false, error, file: null });
      if (file.size === 0) return fail(UPLOAD_FAILED);
      if (file.size > MAX_UPLOAD_BYTES) {
        return fail('That file is too large. The limit is 200 MB.');
      }
      set(partId, { busy: true, error: null, file: null });
      const name = file.name.trim().slice(0, MAX_UPLOAD_NAME) || 'Upload';
      let id: string;
      try {
        const saved = await uploadDriveAsset(drive, {
          blob: file,
          name,
          folder: UPLOAD_FOLDER,
          audience: 'private',
        });
        id = saved.id;
      } catch (err) {
        logError('ProfessionalLearning upload part', err, {
          moduleId,
          partId,
        });
        return fail(UPLOAD_FAILED);
      }
      await save(partId, { id, name, size: file.size });
    });

  const retry = (partId: string) =>
    once(partId, async () => {
      const file = states[partId]?.file;
      if (file) await save(partId, file, true);
    });

  return { states, pick, retry };
}
