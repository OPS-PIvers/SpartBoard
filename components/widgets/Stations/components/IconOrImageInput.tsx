import React, { useRef, useState } from 'react';
import { Image as ImageIcon, X, Smile } from 'lucide-react';
import { useLucideIconMap } from '@/utils/lucideIconMap';
import { COMMON_INSTRUCTIONAL_ICONS } from '@/config/instructionalIcons';
import { useStorage } from '@/hooks/useStorage';
import { useAuth } from '@/context/useAuth';
import { tourFieldAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';

const MAX_BYTES = 5 * 1024 * 1024;

interface IconOrImageInputProps {
  iconName?: string;
  imageUrl?: string;
  /**
   * Always called with the next (iconName, imageUrl) pair. Caller is responsible
   * for persisting via updateWidget. The component asks the caller to delete the
   * old Drive file via `onRequestDeletePreviousImage` only AFTER this resolves.
   */
  onChange: (next: { iconName?: string; imageUrl?: string }) => void;
  widgetId?: string;
  widgetType: string;
  fieldKey: string;
}

const ICON_LIST: string[] = COMMON_INSTRUCTIONAL_ICONS;

export const IconOrImageInput: React.FC<IconOrImageInputProps> = ({
  iconName,
  imageUrl,
  onChange,
  widgetId,
  widgetType,
  fieldKey,
}) => {
  const [tab, setTab] = useState<'icon' | 'image'>(imageUrl ? 'image' : 'icon');
  const [iconSearch, setIconSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { uploadSticker, deleteFile } = useStorage();

  const iconMap = useLucideIconMap();
  const filteredIcons = iconSearch
    ? ICON_LIST.filter((name) =>
        name.toLowerCase().includes(iconSearch.toLowerCase())
      )
    : ICON_LIST;

  const handlePickIcon = async (name: string) => {
    const previousImage = imageUrl;
    onChange({ iconName: name, imageUrl: undefined });
    if (previousImage) {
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
    if (previousImage) {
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
      className="w-full text-xxs font-bold uppercase tracking-widest text-slate-400 hover:text-brand-red-primary py-1 flex items-center justify-center gap-1.5"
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
          <input
            type="text"
            value={iconSearch}
            onChange={(e) => setIconSearch(e.target.value)}
            placeholder="Search icons..."
            {...tourFieldAttr(
              'widget-settings.stations.icon-search',
              widgetType,
              fieldKey
            )}
            data-tour-widget={widgetId}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:ring-2 focus:ring-brand-blue-primary focus:outline-hidden"
          />
          <div className="grid grid-cols-8 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar p-1 border border-slate-200 rounded-lg bg-white">
            {filteredIcons.map((name) => {
              const IconComp = iconMap[name];
              if (!IconComp) return null;
              const isActive = iconName === name && !imageUrl;
              return (
                // no-tour-anchor: one button per icon, repeated
                <button
                  key={name}
                  type="button"
                  onClick={() => void handlePickIcon(name)}
                  title={name}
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
              <div className="col-span-8 text-center text-xs text-slate-400 py-3">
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
            // Every station editor is open in one drawer; a paste belongs to the one it lands in.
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
              if (previous && previous !== url) {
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
