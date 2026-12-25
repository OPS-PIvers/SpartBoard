import React, { useRef, useState } from 'react';
import { TextField } from '@/components/common/TextField';
import { Image as ImageIcon, X, Smile } from 'lucide-react';
import { STATIC_LUCIDE_ICONS } from '@/utils/lucideStaticIcons';
import { COMMON_INSTRUCTIONAL_ICONS } from '@/config/instructionalIcons';
import { useStorage } from '@/hooks/useStorage';
import { useAuth } from '@/context/useAuth';
import { tourFieldAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';

const MAX_BYTES = 5 * 1024 * 1024;

interface IconOrImageInputProps {
  iconName?: string;
  imageUrl?: string;
  onChange: (next: { iconName?: string; imageUrl?: string }) => void;
  widgetId?: string;
  widgetType: string;
  fieldKey: string;
  protectedImageUrls?: ReadonlySet<string>;
}

const ICON_LIST: string[] = COMMON_INSTRUCTIONAL_ICONS;

export const IconOrImageInput: React.FC<IconOrImageInputProps> = ({
  iconName,
  imageUrl,
  onChange,
  widgetId,
  widgetType,
  fieldKey,
  protectedImageUrls,
}) => {
  const [tab, setTab] = useState<'icon' | 'image'>(imageUrl ? 'image' : 'icon');
  const [iconSearch, setIconSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { uploadSticker, deleteFile } = useStorage();

  const filteredIcons = iconSearch
    ? ICON_LIST.filter((name) =>
        name.toLowerCase().includes(iconSearch.toLowerCase())
      )
    : ICON_LIST;

  const discardable = (url: string | undefined): url is string =>
    !!url && !protectedImageUrls?.has(url);

  const handlePickIcon = async (name: string) => {
    const previousImage = imageUrl;
    onChange({ iconName: name, imageUrl: undefined });
    if (discardable(previousImage)) {
      try {
        await deleteFile(previousImage);
      } catch (deleteErr) {
        console.warn(
          '[StationsIconOrImageInput] Failed to delete previous image when switching to icon.',
          deleteErr
        );
      }
    }
  };

  const handleClearImage = async () => {
    const previousImage = imageUrl;
    onChange({ iconName: undefined, imageUrl: undefined });
    if (discardable(previousImage)) {
      try {
        await deleteFile(previousImage);
      } catch (deleteErr) {
        console.warn(
          '[StationsIconOrImageInput] Failed to delete cleared image.',
          deleteErr
        );
      }
    }
  };

  const clearIconButton = (
    <button
      type="button"
      onClick={() => onChange({ iconName: undefined, imageUrl: undefined })}
      className="w-full text-xxs font-bold uppercase tracking-widest text-slate-500 hover:text-brand-red-primary py-1 flex items-center justify-center gap-1.5"
      {...tourFieldAttr(
        'widget-settings.stations.clear-icon',
        widgetType,
        fieldKey
      )}
      data-tour-widget={widgetId}
    >
      <X size={11} />
      Clear icon (no preview)
    </button>
  );

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab('icon')}
          {...tourFieldAttr(
            'widget-settings.stations.icon-tab',
            widgetType,
            fieldKey
          )}
          data-tour-widget={widgetId}
          aria-pressed={tab === 'icon'}
          className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xxs font-black uppercase tracking-widest transition-all border-2 ${
            tab === 'icon'
              ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
              : 'bg-white border-slate-200 text-slate-600'
          }`}
        >
          <Smile size={12} />
          Icon
        </button>
        <button
          type="button"
          onClick={() => setTab('image')}
          {...tourFieldAttr(
            'widget-settings.stations.image-tab',
            widgetType,
            fieldKey
          )}
          data-tour-widget={widgetId}
          aria-pressed={tab === 'image'}
          className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xxs font-black uppercase tracking-widest transition-all border-2 ${
            tab === 'image'
              ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
              : 'bg-white border-slate-200 text-slate-600'
          }`}
        >
          <ImageIcon size={12} />
          Image
        </button>
      </div>

      {tab === 'icon' && (
        <div className="space-y-2">
          <TextField
            value={iconSearch}
            onChange={setIconSearch}
            placeholder="Search icons..."
            anchor={tourFieldAttr(
              'widget-settings.stations.icon-search',
              widgetType,
              fieldKey
            )}
            data-tour-widget={widgetId}
            size="sm"
          />
          <div className="grid grid-cols-8 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar p-1 border border-slate-200 rounded-lg bg-white">
            {filteredIcons.map((name) => {
              const IconComp = STATIC_LUCIDE_ICONS[name];
              if (!IconComp) return null;
              const isActive = iconName === name && !imageUrl;
              return (
                // no-tour-anchor: one button per icon, repeated
                <button
                  key={name}
                  type="button"
                  onClick={() => void handlePickIcon(name)}
                  title={name}
                  aria-pressed={isActive}
                  className={`p-1.5 rounded-md transition-all flex items-center justify-center ${
                    isActive
                      ? 'bg-brand-blue-primary text-white shadow-md scale-110'
                      : 'text-slate-500 hover:bg-blue-50 hover:text-brand-blue-primary'
                  }`}
                >
                  <IconComp size={14} />
                </button>
              );
            })}
            {filteredIcons.length === 0 && (
              <div className="col-span-8 text-center text-xs text-slate-500 py-3">
                No matching icons.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'image' && (
        <div className="space-y-2">
          <ImagePicker
            value={imageUrl}
            maxBytes={MAX_BYTES}
            pasteScope="element"
            tourScope={{ type: widgetType, field: fieldKey }}
            tourOverrides={{
              upload: {
                ...tourFieldAttr(
                  'widget-settings.stations.upload-image',
                  widgetType,
                  fieldKey
                ),
                'data-tour-widget': widgetId,
              },
              remove: {
                ...tourFieldAttr(
                  'widget-settings.stations.remove-image',
                  widgetType,
                  fieldKey
                ),
                'data-tour-widget': widgetId,
              },
            }}
            upload={(file) => {
              if (!user) throw new Error('Sign in to upload images.');
              return uploadSticker(user.uid, file);
            }}
            onChange={(url) => {
              const previous = imageUrl;
              onChange({ iconName: undefined, imageUrl: url });
              if (discardable(previous) && previous !== url) {
                void deleteFile(previous).catch((err: unknown) => {
                  console.warn(
                    '[StationsIconOrImageInput] Failed to delete replaced image.',
                    err
                  );
                });
              }
            }}
            onRemove={() => void handleClearImage()}
          />
          {iconName && imageUrl == null && clearIconButton}
        </div>
      )}
    </div>
  );
};
