import React from 'react';
import { Check, X } from 'lucide-react';
import { TextField } from '@/components/common/TextField';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { PresetCardProps } from './types';

export const PresetNameEditor: React.FC<
  Pick<
    PresetCardProps,
    'preset' | 'editName' | 'setEditName' | 'setEditingId' | 'updatePreset'
  > & { className: string }
> = ({
  preset,
  editName,
  setEditName,
  setEditingId,
  updatePreset,
  className,
}) => (
  <div className={`flex items-center ${className}`}>
    <TextField
      value={editName}
      anchor={tourFieldAttr(
        'admin.backgrounds.rename-input',
        'admin',
        preset.id
      )}
      onChange={setEditName}
      autoFocus
      size="xs"
      className="flex-1"
    />
    <button
      aria-label="Save"
      {...tourFieldAttr('admin.backgrounds.rename-save', 'admin', preset.id)}
      onClick={() => {
        if (editName.trim()) {
          void updatePreset(preset.id, { label: editName.trim() });
        }
        setEditingId(null);
      }}
      className="p-1 text-green-600 hover:bg-green-50 rounded-sm"
    >
      <Check className="w-3.5 h-3.5" />
    </button>
    <button
      aria-label="Cancel"
      {...tourFieldAttr('admin.backgrounds.rename-cancel', 'admin', preset.id)}
      onClick={() => setEditingId(null)}
      className="p-1 text-red-500 hover:bg-red-50 rounded-sm"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);

export const PresetCategoryEditor: React.FC<
  Pick<
    PresetCardProps,
    | 'preset'
    | 'allCategories'
    | 'editingCategoryValue'
    | 'setEditingCategoryValue'
    | 'setEditingCategoryPresetId'
    | 'updatePreset'
    | 'clearPresetCategory'
  > & { listId: string; iconClassName: string; className?: string }
> = ({
  preset,
  allCategories,
  editingCategoryValue,
  setEditingCategoryValue,
  setEditingCategoryPresetId,
  updatePreset,
  clearPresetCategory,
  listId,
  iconClassName,
  className = '',
}) => {
  const close = () => {
    setEditingCategoryPresetId(null);
    setEditingCategoryValue('');
  };
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <TextField
        value={editingCategoryValue}
        anchor={tourFieldAttr(
          'admin.backgrounds.category-input',
          'admin',
          preset.id
        )}
        onChange={setEditingCategoryValue}
        list={listId}
        placeholder="Category..."
        autoFocus
        size="xs"
        className="flex-1 min-w-0"
      />
      <datalist id={listId}>
        {allCategories.map((cat) => (
          <option key={cat} value={cat} />
        ))}
      </datalist>
      <button
        aria-label="Save"
        {...tourFieldAttr(
          'admin.backgrounds.category-save',
          'admin',
          preset.id
        )}
        onClick={() => {
          const trimmed = editingCategoryValue.trim();
          if (trimmed) {
            void updatePreset(preset.id, { category: trimmed });
          } else {
            void clearPresetCategory(preset.id);
          }
          close();
        }}
        className="p-1 text-green-600 hover:bg-green-50 rounded-sm shrink-0"
      >
        <Check className={iconClassName} />
      </button>
      <button
        aria-label="Cancel"
        {...tourFieldAttr(
          'admin.backgrounds.category-cancel',
          'admin',
          preset.id
        )}
        onClick={close}
        className="p-1 text-red-500 hover:bg-red-50 rounded-sm shrink-0"
      >
        <X className={iconClassName} />
      </button>
    </div>
  );
};
