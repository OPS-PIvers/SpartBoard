export type DocCamResolution = 'auto' | '720p' | '1080p' | 'max';

export const RESOLUTION_OPTIONS: { id: DocCamResolution; label: string }[] = [
  { id: 'auto', label: 'Automatic' },
  { id: '720p', label: '720p' },
  { id: '1080p', label: '1080p' },
  { id: 'max', label: 'Best available' },
];

const WIDTHS: Record<Exclude<DocCamResolution, 'auto'>, number> = {
  '720p': 1280,
  '1080p': 1920,
  max: 4096,
};

export const normalizeResolution = (r: unknown): DocCamResolution =>
  r === '720p' || r === '1080p' || r === 'max' ? r : 'auto';

export const resolutionConstraints = (
  r: DocCamResolution
): MediaTrackConstraints => {
  if (r === 'auto') return {};
  return { width: { ideal: WIDTHS[r] } };
};

interface CameraCapabilities {
  focusMode?: string[];
  exposureMode?: string[];
}
interface CameraSettings {
  focusMode?: string;
  exposureMode?: string;
}

export interface CameraControls {
  focus: boolean;
  exposure: boolean;
  focusAuto: boolean;
  exposureAuto: boolean;
}

export const NO_CAMERA_CONTROLS: CameraControls = {
  focus: false,
  exposure: false,
  focusAuto: true,
  exposureAuto: true,
};

const canToggle = (modes: string[] | undefined) =>
  !!modes?.includes('continuous') &&
  (modes.includes('manual') || modes.includes('single-shot'));

const isAuto = (mode: string | undefined) =>
  mode !== 'manual' && mode !== 'single-shot';

export function readCameraControls(
  track: MediaStreamTrack | undefined
): CameraControls {
  const caps = (track?.getCapabilities?.() ?? {}) as CameraCapabilities;
  const settings = (track?.getSettings?.() ?? {}) as CameraSettings;
  return {
    focus: canToggle(caps.focusMode),
    exposure: canToggle(caps.exposureMode),
    focusAuto: isAuto(settings.focusMode),
    exposureAuto: isAuto(settings.exposureMode),
  };
}

export async function setAutoMode(
  track: MediaStreamTrack,
  kind: 'focusMode' | 'exposureMode',
  auto: boolean
): Promise<boolean> {
  const caps = (track.getCapabilities?.() ?? {}) as CameraCapabilities;
  const modes = kind === 'focusMode' ? caps.focusMode : caps.exposureMode;
  const off = modes?.includes('manual') ? 'manual' : 'single-shot';
  try {
    await track.applyConstraints({
      advanced: [{ [kind]: auto ? 'continuous' : off }],
    });
    return true;
  } catch {
    return false;
  }
}
