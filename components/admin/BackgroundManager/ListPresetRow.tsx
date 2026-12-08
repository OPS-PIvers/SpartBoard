import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import React, { useContext, useMemo, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { StaffEmailInput } from '@/components/common/StaffEmailInput';
import {
  Video,
  Pencil,
  Check,
  X,
  Tag,
  Plus,
  Trash2,
  Building2,
  Star,
} from 'lucide-react';
import { Toggle } from '@/components/common/Toggle';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { extractYouTubeId } from '@/utils/youtube';
import { PresetCardProps } from './types';
import { AccessLevel } from '@/types';

interface TagInputProps {
  id?: string;
  tags: string[];
  onChange: (next: string[]) => void;
  suggestions: string[];
}

const TagInput: React.FC<TagInputProps> = ({
  id,
  tags,
  onChange,
  suggestions,
}) => {
  const [draft, setDraft] = React.useState('');

  // Keep a ref that always holds the latest tag list so rapid additions
  // (e.g. clicking several suggestion chips before the parent's Firestore
  // write completes) each start from the current list rather than the same
  // stale `tags` prop snapshot. Per the project styleguide, refs that mirror
  // a value should be assigned in the render body rather than via useEffect.
  // The react-hooks/refs rule's strict reading flags this; the local disable
  // is intentional and matches the same pattern used in
  // context/AuthContext.tsx for `favoritesRef` / `recentsRef`.
  const tagsRef = React.useRef<string[]>([]);
  // eslint-disable-next-line react-hooks/refs
  tagsRef.current = tags;

  const addTag = (raw: string) => {
    const t = raw.trim().toLowerCase();
    if (!t) return;
    if (tagsRef.current.includes(t)) return;
    const next = [...tagsRef.current, t];
    tagsRef.current = next; // optimistic — next addTag sees the updated list
    onChange(next);
    setDraft('');
  };

  const removeTag = (t: string) => {
    const next = tagsRef.current.filter((x) => x !== t);
    tagsRef.current = next;
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5 p-2 border border-slate-200 rounded-lg bg-white min-h-[40px]">
        {tags.map((tag, tagIndex) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 px-2 py-0.5 bg-brand-blue-lighter text-brand-blue-dark text-xs font-bold rounded-full"
          >
            {tag}
            <button
              type="button"
              {...tourFieldAttr(
                'admin.backgrounds.tag-remove',
                'admin',
                `${id}:${tagIndex}`
              )}
              onClick={() => removeTag(tag)}
              className="text-brand-blue-dark/60 hover:text-brand-blue-dark"
              aria-label={`Remove tag ${tag}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          {...tourFieldAttr(
            'admin.backgrounds.tag-input',
            'admin',
            id ?? 'tags'
          )}
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTag(draft);
            } else if (
              e.key === 'Backspace' &&
              draft === '' &&
              tags.length > 0
            ) {
              removeTag(tags[tags.length - 1]);
            }
          }}
          onBlur={() => addTag(draft)}
          placeholder="Add tag…"
          className="flex-1 min-w-[80px] text-xs bg-transparent outline-hidden"
        />
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {suggestions
            .filter((s) => !tags.includes(s))
            .slice(0, 8)
            .map((s, suggestionIndex) => (
              <Button
                key={s}
                type="button"
                {...tourFieldAttr(
                  'admin.backgrounds.tag-suggestion',
                  'admin',
                  `${id}:${suggestionIndex}`
                )}
                onClick={() => addTag(s)}
                variant="secondary"
                textCase="sentence"
                size="xs"
                shape="pill"
              >
                + {s}
              </Button>
            ))}
        </div>
      )}
    </div>
  );
};

export const ListPresetRow: React.FC<PresetCardProps> = ({
  preset,
  editingId,
  editName,
  editingCategoryPresetId,
  editingCategoryValue,
  allCategories,
  allTags,
  setEditingId,
  setEditName,
  setEditingCategoryPresetId,
  setEditingCategoryValue,
  updatePreset,
  clearPresetCategory,
  deletePreset,
  addBetaUser,
  removeBetaUser,
  toggleBuildingId,
  toggleFeatured,
  getAccessLevelIcon,
  getAccessLevelColor,
}) => {
  const BUILDINGS = useAdminBuildings();
  const isVideo = Boolean(extractYouTubeId(preset.url));
  const orgId = useContext(AuthContext)?.orgId ?? null;
  const [betaDraft, setBetaDraft] = useState('');
  const listedBeta = useMemo(
    () => new Set(preset.betaUsers.map((e) => e.toLowerCase())),
    [preset.betaUsers]
  );
  const submitBeta = (email: string) => {
    void addBetaUser(preset.id, email);
    setBetaDraft('');
  };

  return (
    <div className="bg-white border-2 border-slate-200 rounded-xl hover:border-brand-blue-light transition-colors overflow-hidden">
      <div className="flex items-center gap-2 lg:gap-3 p-3">
        {/* Thumbnail */}
        <div className="relative w-16 lg:w-20 h-12 lg:h-14 rounded-lg overflow-hidden bg-slate-100 shrink-0">
          <img
            src={preset.thumbnailUrl ?? preset.url}
            alt={preset.label}
            className="w-full h-full object-cover"
          />
          {isVideo && (
            <div className="absolute top-0.5 left-0.5 flex items-center gap-0.5 bg-red-600 text-white rounded-sm px-1 py-0.5">
              <Video className="w-2.5 h-2.5" />
            </div>
          )}
        </div>

        {/* Label */}
        <div className="w-32 xl:w-44 shrink-0 min-w-0">
          {editingId === preset.id ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={editName}
                {...tourFieldAttr(
                  'admin.backgrounds.rename-input',
                  'admin',
                  preset.id
                )}
                onChange={(e) => setEditName(e.target.value)}
                className="flex-1 px-2 py-1 text-xs border border-brand-blue-light rounded-sm focus:outline-hidden focus:ring-1 focus:ring-brand-blue-primary"
                autoFocus
              />
              <button
                {...tourFieldAttr(
                  'admin.backgrounds.rename-save',
                  'admin',
                  preset.id
                )}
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
                {...tourFieldAttr(
                  'admin.backgrounds.rename-cancel',
                  'admin',
                  preset.id
                )}
                onClick={() => setEditingId(null)}
                className="p-1 text-red-500 hover:bg-red-50 rounded-sm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <span
                className="text-sm font-bold text-slate-800 truncate"
                title={preset.label}
              >
                {preset.label}
              </span>
              <button
                {...tourFieldAttr(
                  'admin.backgrounds.rename-edit',
                  'admin',
                  preset.id
                )}
                onClick={() => {
                  setEditingId(preset.id);
                  setEditName(preset.label);
                }}
                className="p-1 text-slate-400 hover:text-brand-blue-primary rounded-sm shrink-0"
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="w-px h-8 bg-slate-100" />

        {/* Active Toggle */}
        <div className="flex flex-col items-center gap-0.5 shrink-0">
          <span className="text-xxs font-bold text-slate-400 uppercase">
            Active
          </span>
          <Toggle
            checked={preset.active}
            onChange={(checked) =>
              void updatePreset(preset.id, { active: checked })
            }
            anchor={tourFieldAttr(
              'admin.backgrounds.active-toggle',
              'admin',
              preset.id
            )}
            size="sm"
            activeColor="bg-green-500"
            label={`${preset.label} active`}
          />
        </div>

        <div className="w-px h-8 bg-slate-100" />

        {/* Access Level */}
        <div className="flex items-center gap-1 shrink-0">
          {(['admin', 'beta', 'public'] as AccessLevel[]).map((level) => (
            <button
              {...tourFieldAttr(
                'admin.backgrounds.access-level',
                'admin',
                `${preset.id}:${level}`
              )}
              key={level}
              onClick={() =>
                void updatePreset(preset.id, { accessLevel: level })
              }
              className={`px-2 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1 transition-all ${
                preset.accessLevel === level
                  ? getAccessLevelColor(level)
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
              title={`Set to ${level}`}
            >
              {getAccessLevelIcon(level)}
              <span className="capitalize">{level}</span>
            </button>
          ))}
        </div>

        <div className="w-px h-8 bg-slate-100" />

        {/* Category */}
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          {editingCategoryPresetId === preset.id ? (
            <div className="flex items-center gap-1 flex-1">
              <input
                type="text"
                value={editingCategoryValue}
                {...tourFieldAttr(
                  'admin.backgrounds.category-input',
                  'admin',
                  preset.id
                )}
                onChange={(e) => setEditingCategoryValue(e.target.value)}
                list={`cats-${preset.id}`}
                placeholder="Category..."
                className="flex-1 px-2 py-1 text-xs border border-brand-blue-light rounded-sm focus:outline-hidden focus:ring-1 focus:ring-brand-blue-primary min-w-0"
                autoFocus
              />
              <datalist id={`cats-${preset.id}`}>
                {allCategories.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
              <button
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
                  setEditingCategoryPresetId(null);
                  setEditingCategoryValue('');
                }}
                className="p-1 text-green-600 hover:bg-green-50 rounded-sm shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                {...tourFieldAttr(
                  'admin.backgrounds.category-cancel',
                  'admin',
                  preset.id
                )}
                onClick={() => {
                  setEditingCategoryPresetId(null);
                  setEditingCategoryValue('');
                }}
                className="p-1 text-red-500 hover:bg-red-50 rounded-sm shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              {...tourFieldAttr(
                'admin.backgrounds.category-edit',
                'admin',
                preset.id
              )}
              onClick={() => {
                setEditingCategoryPresetId(preset.id);
                setEditingCategoryValue(preset.category ?? '');
              }}
              className="text-xs text-slate-500 hover:text-brand-blue-primary truncate"
            >
              {preset.category ?? (
                <span className="italic text-slate-300">No category</span>
              )}
            </button>
          )}
        </div>

        <div className="w-px h-8 bg-slate-100" />

        {/* Building Assignment */}
        <div className="flex items-center gap-1 shrink-0">
          <Building2 className="w-3.5 h-3.5 text-slate-400" />
          {BUILDINGS.map((b) => {
            const assigned = (preset.buildingIds ?? []).includes(b.id);
            return (
              <button
                key={b.id}
                {...tourFieldAttr(
                  'admin.backgrounds.building-toggle',
                  'admin',
                  `${preset.id}:${b.id}`
                )}
                onClick={() => void toggleBuildingId(preset.id, b.id)}
                className={`px-2 py-1 rounded-md text-xxs font-bold border transition-all ${
                  assigned
                    ? 'bg-brand-blue-primary text-white border-brand-blue-primary'
                    : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                }`}
                title={`${assigned ? 'Remove from' : 'Assign to'} ${b.name}`}
              >
                {b.gradeLabel}
              </button>
            );
          })}
          {(preset.buildingIds ?? []).length === 0 && (
            <span className="text-xxs text-slate-400 italic">All</span>
          )}
        </div>

        {/* Featured */}
        <button
          type="button"
          {...tourFieldAttr(
            'admin.backgrounds.featured-toggle',
            'admin',
            preset.id
          )}
          onClick={() => void toggleFeatured(preset.id)}
          className={`p-1.5 rounded-lg transition-colors shrink-0 ${
            preset.featured
              ? 'text-amber-500 hover:bg-amber-50'
              : 'text-slate-300 hover:text-amber-500 hover:bg-amber-50'
          }`}
          title={preset.featured ? 'Remove from featured' : 'Mark as featured'}
          aria-label={
            preset.featured ? 'Remove from featured' : 'Mark as featured'
          }
        >
          <Star
            className="w-4 h-4"
            fill={preset.featured ? 'currentColor' : 'none'}
          />
        </button>

        {/* Delete */}
        <button
          {...tourFieldAttr(
            'admin.backgrounds.delete-preset',
            'admin',
            preset.id
          )}
          onClick={() => void deletePreset(preset)}
          className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0 ml-1"
          title="Delete background"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Tags expanded row */}
      <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
        <SettingsLabel htmlFor={`tags-input-${preset.id}`}>Tags</SettingsLabel>
        <TagInput
          id={`tags-input-${preset.id}`}
          tags={preset.tags ?? []}
          onChange={(next) => void updatePreset(preset.id, { tags: next })}
          suggestions={allTags}
        />
      </div>

      {/* Beta Users expanded row */}
      {preset.accessLevel === 'beta' && (
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
          <SettingsLabel>Beta Users</SettingsLabel>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {preset.betaUsers.map((email, emailIndex) => (
              <div
                key={email}
                className="flex items-center gap-1.5 px-2 py-0.5 bg-white border border-blue-100 rounded-full text-xs text-slate-700"
              >
                {email}
                <button
                  {...tourFieldAttr(
                    'admin.backgrounds.beta-user-remove',
                    'admin',
                    `${preset.id}:${emailIndex}`
                  )}
                  onClick={() => void removeBetaUser(preset.id, email)}
                  className="text-red-500 hover:text-red-700"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
          <form
            className="flex gap-2 max-w-sm"
            onSubmit={(e) => {
              e.preventDefault();
              submitBeta(betaDraft);
            }}
          >
            <StaffEmailInput
              {...tourFieldAttr(
                'admin.backgrounds.beta-user-input',
                'admin',
                preset.id
              )}
              wrapperClassName="flex-1 min-w-0 relative"
              orgId={orgId}
              exclude={listedBeta}
              value={betaDraft}
              onValueChange={setBetaDraft}
              onPick={submitBeta}
              name="betaEmail"
              placeholder="Add email"
              aria-label="Add beta user email"
              className="w-full px-2 py-1 border border-slate-200 rounded-sm text-xs focus:outline-hidden focus:ring-1 focus:ring-brand-blue-primary"
            />
            <button
              {...tourFieldAttr(
                'admin.backgrounds.beta-user-add',
                'admin',
                preset.id
              )}
              type="submit"
              className="px-3 py-1 bg-blue-600 text-white rounded-sm hover:bg-blue-700 transition-colors text-xs"
            >
              <Plus className="w-3 h-3" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
