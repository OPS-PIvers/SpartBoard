import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Palette } from 'lucide-react';
import { useStorage } from '@/hooks/useStorage';
import { useAuth } from '@/context/useAuth';
import { tourFieldAttr } from '@/config/tourAnchors';
import { URL_COLORS } from './icons';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';

const MAX_BYTES = 5 * 1024 * 1024;

interface LinkBackgroundInputProps {
  color?: string;
  imageUrl?: string;
  onChange: (next: { color?: string; imageUrl?: string }) => void;
}

export const LinkBackgroundInput: React.FC<LinkBackgroundInputProps> = ({
  color,
  imageUrl,
  onChange,
}) => {
  const [tab, setTab] = useState<'color' | 'image'>(
    imageUrl ? 'image' : 'color'
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { uploadSticker, deleteFile } = useStorage();

  const handlePickColor = async (next: string) => {
    const previousImage = imageUrl;
    onChange({ color: next, imageUrl: undefined });
    if (previousImage) {
      try {
        await deleteFile(previousImage);
      } catch (deleteErr) {
        console.warn(
          '[LinkBackgroundInput] Failed to delete previous image when switching to color.',
          deleteErr
        );
      }
    }
  };

  const handleClearImage = async () => {
    const previousImage = imageUrl;
    onChange({ color, imageUrl: undefined });
    if (previousImage) {
      try {
        await deleteFile(previousImage);
      } catch (deleteErr) {
        console.warn(
          '[LinkBackgroundInput] Failed to delete cleared image.',
          deleteErr
        );
      }
    }
  };

  return (
    <div ref={containerRef} className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          {...tourFieldAttr('url.background-tab', 'url', 'color')}
          onClick={() => setTab('color')}
          aria-pressed={tab === 'color'}
          className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xxs font-black uppercase tracking-widest transition-all border-2 ${
            tab === 'color'
              ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
              : 'bg-white border-slate-200 text-slate-600'
          }`}
        >
          <Palette size={12} />
          Color
        </button>
        <button
          type="button"
          {...tourFieldAttr('url.background-tab', 'url', 'image')}
          onClick={() => setTab('image')}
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

      {tab === 'color' && (
        <div className="flex flex-wrap gap-2">
          {URL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              {...tourFieldAttr('url.color', 'url', c)}
              onClick={() => void handlePickColor(c)}
              className={`w-8 h-8 rounded-full border-2 transition-all ${
                color === c && !imageUrl
                  ? 'border-slate-800 scale-110 shadow-xs'
                  : 'border-transparent hover:scale-105'
              }`}
              style={{ backgroundColor: c }}
              aria-label={`Pick ${c}`}
              aria-pressed={color === c && !imageUrl}
            />
          ))}
        </div>
      )}

      {tab === 'image' && (
        <ImagePicker
          value={imageUrl}
          maxBytes={MAX_BYTES}
          tourScope={{ type: 'url', field: 'background' }}
          tourOverrides={{
            upload: tourFieldAttr('url.upload-image', 'url', 'new'),
            remove: tourFieldAttr('url.remove-image', 'url', 'image'),
          }}
          upload={(file) => {
            if (!user) throw new Error('Sign in to upload images.');
            return uploadSticker(user.uid, file);
          }}
          onChange={(url) => {
            const previous = imageUrl;
            onChange({ color, imageUrl: url });
            if (previous && previous !== url) {
              void deleteFile(previous).catch((err: unknown) => {
                console.warn(
                  '[LinkBackgroundInput] Failed to delete replaced image.',
                  err
                );
              });
            }
          }}
          onRemove={() => void handleClearImage()}
        />
      )}
    </div>
  );
};
