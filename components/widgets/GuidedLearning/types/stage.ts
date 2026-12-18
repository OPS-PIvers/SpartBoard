import type React from 'react';
import type {
  GuidedLearningMode,
  GuidedLearningPublicStep,
  GuidedLearningSet,
  GuidedLearningStep,
} from '@/types';
import type { ImageOffset } from '../utils/imageUtils';

export type StageStep = GuidedLearningStep | GuidedLearningPublicStep;
export type Side = 'top' | 'bottom' | 'left' | 'right';
export interface PctPoint {
  xPct: number;
  yPct: number;
}
export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EffectiveRegion {
  cx: number;
  cy: number;
  w: number;
  h: number;
  shape: 'pin' | 'rect' | 'ellipse' | 'polygon';
  cornerPx?: number;
  points?: { x: number; y: number }[];
}

export interface StageGeometry {
  containerSize: { w: number; h: number };
  imgOffset: ImageOffset;
  renderedTransform: { scale: number; tx: number; ty: number };
  imagePctToContainerPx: (p: PctPoint) => { x: number; y: number };
  containerPxToImagePct: (x: number, y: number) => PctPoint;
  clientToImagePct: (clientX: number, clientY: number) => PctPoint;
  regionFor: (step: StageStep) => EffectiveRegion;
}

export interface GuidedLearningStageProps {
  set: GuidedLearningSet;
  steps: GuidedLearningPublicStep[];
  imageIndex: number;
  activeStepId: string | null;
  authorMode: GuidedLearningMode;
  answeredStepIds: ReadonlySet<string>;
  teacherMode: boolean;
  zoomScale: number;
  forceOverlay?: boolean;
  editingStepId?: string | null;
  renderCalloutEditor?: (step: StageStep, g: StageGeometry) => React.ReactNode;
  renderEditLayer?: (g: StageGeometry) => React.ReactNode;
  onGeometry?: (g: StageGeometry) => void;
  onPinClick: (stepId: string) => void;
  onAnswer?: (
    stepId: string,
    answer: string | string[],
    isCorrect: boolean | null
  ) => void;
  onAdvance: () => void;
  onDismiss: () => void;
}

export interface EditorHistoryApi {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  beginGesture: () => void;
  endGesture: () => void;
  queueMediaDeletion: (ref: {
    storagePath?: string;
    driveFileId?: string;
  }) => void;
}

export type PlaybackMode = 'watch' | 'try';
export interface StepEvent {
  stepId: string;
  type: 'enter' | 'leave' | 'misclick' | 'hint' | 'complete';
  mode: PlaybackMode | null;
  ms: number;
  xPct?: number;
  yPct?: number;
}

export interface DevicePreset {
  id: 'board' | 'help' | 'chromebook' | 'projector' | 'custom';
  w: number;
  h: number;
}
export interface DeviceFrameContextValue {
  preset: DevicePreset;
  k: number;
}
