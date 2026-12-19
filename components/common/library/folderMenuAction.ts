import { FolderInput } from 'lucide-react';
import type { LibraryMenuAction } from './types';

export interface MoveToFolderActionOptions {
  onOpenPicker: () => void;
  disabled?: boolean;
  disabledReason?: string;
  label?: string;
}

export const buildMoveToFolderAction = (
  options: MoveToFolderActionOptions
): LibraryMenuAction => ({
  id: 'move-to-folder',
  label: options.label ?? 'Move to folder',
  icon: FolderInput,
  onClick: options.onOpenPicker,
  disabled: options.disabled,
  disabledReason: options.disabledReason,
});
