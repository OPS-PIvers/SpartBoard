import type React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { tourAttr } from '@/config/tourAnchors';
import type { TourPublishStatus } from '@/components/tours/tourSnapshot';
import type { TourKind, TourMainAction, TourMainState } from './tourMainAction';
import type { TourEditorSaveState } from '@/components/tours/editor/useTourEditorSession';

export type TourShellSaveState = TourEditorSaveState;

export interface TourShellStep {
  id: string;
  title: string;
  titleIsFallback?: boolean;
  status?: string;
  subtitle?: {
    text: string;
    tone: 'muted' | 'warn' | 'error' | 'busy' | 'action';
  } | null;
}

export type TourShellMenuId =
  | 'rewrite-all'
  | 'copy-link'
  | 'duplicate'
  | 'delete'
  | 'copy-for-claude'
  | 'read-aloud'
  | 'swap-side';

export type TourAnchorAttrs = ReturnType<typeof tourAttr>;

export type TourShellAnchorSlot =
  | 'main'
  | 'play'
  | 'menu'
  | 'add-step'
  | 'add-message'
  | 'record'
  | 'check'
  | 'step-more';

export interface TourShellMenuItem {
  id: TourShellMenuId;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  pressed?: boolean;
  anchor?: TourAnchorAttrs;
}

export interface TourShellStepMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export interface TourShellNotice {
  key: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}

export interface TourShellAdapter {
  kind: TourKind;
  title: string;
  saveState: TourShellSaveState;
  publish: TourPublishStatus | null;
  main: TourMainAction;
  publishing?: boolean;
  onMain: (state: TourMainState) => void;
  onPlay?: () => void;
  playDisabled?: boolean;
  playHint?: string;
  onCheck?: () => void;
  checkDisabled?: boolean;
  checkHint?: string;
  menu: readonly TourShellMenuItem[];
  menuFooter?: React.ReactNode;
  statusNote?: { text: string; tone: 'public' | 'warn' } | null;
  steps: readonly TourShellStep[];
  selected: number;
  highlighted?: ReadonlySet<string>;
  onSelect: (index: number) => void;
  onMove?: (stepId: string, toIndex: number) => void;
  renderCard: (stepId: string, index: number) => React.ReactNode;
  stepMenu?: (
    stepId: string,
    index: number
  ) => readonly TourShellStepMenuItem[];
  notice?: TourShellNotice | null;
  rowAction?: (stepId: string) => React.ReactNode;
  onAddStep?: () => void;
  onAddMessage?: (index: number) => void;
  addMessageLabel?: string;
  onRecord?: () => void;
  recordLabel?: string;
  recording?: boolean;
  anchors?: Partial<Record<TourShellAnchorSlot, TourAnchorAttrs>>;
  undo?: {
    onUndo: () => void;
    onRedo: () => void;
    canUndo: boolean;
    canRedo: boolean;
  };
}
