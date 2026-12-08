import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, X, GripVertical, Trash2, AlertTriangle } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GuidedLearningSet } from '@/types';
import { requiredSchemaVersion } from '../utils/setMigration';
import {
  generateGuidedLearning,
  buildPromptWithFileContext,
  GuidedLearningImageInput,
} from '@/utils/ai';
import { useStorage, type GuidedLearningMediaHome } from '@/hooks/useStorage';
import { useAuth } from '@/context/useAuth';
import { DriveFileAttachment } from '@/components/common/DriveFileAttachment';
import { blobToBase64 } from '@/utils/fileEncoding';
import { prepareImageForUpload } from '@/utils/guidedLearningMedia';
import { Z_INDEX } from '@/config/zIndex';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { tourAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { SectionLabel } from '@/components/common/SectionLabel';

interface Props {
  onClose: () => void;
  onGenerated: (set: GuidedLearningSet) => void;
  /** Where uploaded images go; matches the set they will join. */
  mediaHome: GuidedLearningMediaHome;
}

interface GeneratorImage {
  id: string;
  url: string;
  thumbnailUrl?: string;
  base64: string;
  mimeType: string;
  fileName: string;
  caption: string;
}

const MAX_IMAGES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (matches HotspotImageSettings)

interface SortableImageRowProps {
  image: GeneratorImage;
  index: number;
  onCaptionChange: (id: string, caption: string) => void;
  onRemove: (id: string) => void;
  disabled: boolean;
}

const SortableImageRow: React.FC<SortableImageRowProps> = ({
  image,
  index,
  onCaptionChange,
  onRemove,
  disabled,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: image.id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? Z_INDEX.itemDragging : undefined,
    gap: 'min(12px, 3cqmin)',
    padding: 'min(10px, 2.5cqmin)',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`grid grid-cols-[auto_1fr] bg-slate-50 border rounded-xl ${
        isDragging
          ? 'border-brand-blue-light shadow-lg opacity-80'
          : 'border-slate-200'
      }`}
    >
      <div className="flex items-center" style={{ gap: 'min(8px, 2cqmin)' }}>
        <button
          type="button"
          {...(disabled ? {} : attributes)}
          {...(disabled ? {} : listeners)}
          disabled={disabled}
          className="cursor-grab active:cursor-grabbing p-1 text-slate-400 hover:text-slate-600 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          {...tourAttr('gl-ai.image-reorder')}
          aria-label="Drag to reorder"
        >
          <GripVertical
            style={{ width: 'min(16px, 4cqmin)', height: 'min(16px, 4cqmin)' }}
          />
        </button>
        <div
          className="relative rounded-lg overflow-hidden bg-slate-100 shrink-0"
          style={{ width: 'min(64px, 16cqmin)', height: 'min(64px, 16cqmin)' }}
        >
          <img
            src={image.url}
            alt={image.fileName}
            className="w-full h-full object-cover"
          />
          <span
            className="absolute top-1 left-1 font-bold bg-black/60 text-white rounded-sm"
            style={{
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(2px, 0.5cqmin) min(6px, 1.5cqmin)',
            }}
          >
            {index + 1}
          </span>
        </div>
      </div>
      <div
        className="flex flex-col min-w-0"
        style={{ gap: 'min(4px, 1cqmin)' }}
      >
        <div className="flex items-start" style={{ gap: 'min(8px, 2cqmin)' }}>
          <span
            className="text-slate-700 font-medium truncate flex-1"
            style={{
              fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
            title={image.fileName}
          >
            {image.fileName}
          </span>
          <button
            type="button"
            onClick={() => onRemove(image.id)}
            disabled={disabled}
            className="p-1 text-slate-400 hover:text-brand-red-primary transition-colors disabled:opacity-50"
            {...tourAttr('gl-ai.image-remove')}
            aria-label="Remove image"
          >
            <Trash2
              style={{
                width: 'min(14px, 4.5cqmin)',
                height: 'min(14px, 4.5cqmin)',
              }}
            />
          </button>
        </div>
        <textarea
          value={image.caption}
          onChange={(e) => onCaptionChange(image.id, e.target.value)}
          {...tourAttr('gl-ai.image-notes')}
          placeholder="Optional notes for this image…"
          rows={2}
          disabled={disabled}
          className="w-full bg-white border border-slate-200 rounded-md text-slate-700 placeholder:text-slate-400 focus:border-brand-blue-primary focus:outline-hidden resize-none disabled:opacity-50"
          style={{
            padding: 'min(6px, 1.5cqmin) min(8px, 2cqmin)',
            // Editable text a teacher types into, not display text — floor
            // it at 10px instead of letting cqmin shrink it unbounded on a
            // narrowed widget.
            fontSize:
              'calc(clamp(10px, 4cqmin, 11px) * var(--widget-text-scale, 1))',
          }}
        />
      </div>
    </div>
  );
};

export const GuidedLearningAIGenerator: React.FC<Props> = ({
  onClose,
  onGenerated,
  mediaHome,
}) => {
  const outward = useViewAsOutward();
  const { user, canAccessFeature } = useAuth();
  const { uploading, uploadGuidedLearningImage } = useStorage();
  const [images, setImages] = useState<GeneratorImage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [error, setError] = useState('');
  const [fileContext, setFileContext] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Focus starts inside so Ctrl+V reaches this dialog's image picker.
  useEffect(() => {
    overlayRef.current?.focus();
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || !user) return;

      const oversized = files.find((f) => f.size > MAX_FILE_BYTES);
      if (oversized) {
        setError(
          `"${oversized.name}" is larger than 10 MB. Please choose a smaller image.`
        );
        return;
      }

      const remaining = MAX_IMAGES - images.length;
      if (remaining <= 0) {
        setError(
          `You can attach at most ${MAX_IMAGES} images. Remove one before adding more.`
        );
        return;
      }

      const accepted = files.slice(0, remaining);
      if (files.length > remaining) {
        setError(
          `Only the first ${remaining} of ${files.length} images were added (max ${MAX_IMAGES} per request).`
        );
      } else {
        setError('');
      }

      setUploadingImages(true);
      try {
        const uploads = await Promise.all(
          accepted.map(async (file) => {
            const [{ url, thumbnailUrl }, base64] = await Promise.all([
              prepareImageForUpload(file).then((prepared) =>
                uploadGuidedLearningImage(
                  user.uid,
                  prepared,
                  prepared.name.replace(/[^\w.-]+/g, '_'),
                  mediaHome
                )
              ),
              blobToBase64(file),
            ]);
            return {
              id: crypto.randomUUID(),
              url,
              thumbnailUrl,
              base64,
              mimeType: file.type || 'image/png',
              fileName: file.name || 'pasted-image',
              caption: '',
            };
          })
        );
        setImages((prev) => [...prev, ...uploads]);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Image upload failed. Please check your connection and try again.';
        setError(msg);
      } finally {
        setUploadingImages(false);
      }
    },
    [user, uploadGuidedLearningImage, images.length, mediaHome]
  );

  const takeImages = useCallback(
    async (files: File[]) => {
      await addFiles(files);
      return true;
    },
    [addFiles]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      // The image picker already took a drop on it.
      if (e.defaultPrevented) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files).filter((f) =>
        f.type.startsWith('image/')
      );
      if (files.length > 0) void addFiles(files);
    },
    [addFiles]
  );

  const handleCaptionChange = useCallback((id: string, caption: string) => {
    setImages((prev) =>
      prev.map((img) => (img.id === id ? { ...img, caption } : img))
    );
  }, []);

  const handleRemove = useCallback((id: string) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
  }, []);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setImages((prev) => {
      const oldIndex = prev.findIndex((img) => img.id === active.id);
      const newIndex = prev.findIndex((img) => img.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  }, []);

  const handleGenerate = async () => {
    if (images.length === 0 || outward.locked) return;
    if (outward.active && !(await outward.confirm('Generate with AI'))) return;
    // Snapshot the image order at kickoff so a late reorder or remove can't
    // desync the `imageIndex` values Gemini sees from the final `imageUrls`.
    const snapshot = images;
    setGenerating(true);
    setError('');
    try {
      const fullPrompt =
        buildPromptWithFileContext(prompt, fileContext, fileName) || undefined;
      const aiImages: GuidedLearningImageInput[] = snapshot.map((img) => ({
        base64: img.base64,
        mimeType: img.mimeType,
        caption: img.caption.trim() || undefined,
      }));
      const result = await generateGuidedLearning(aiImages, fullPrompt);
      const thumbs = snapshot.flatMap((img) =>
        img.thumbnailUrl ? [[img.url, img.thumbnailUrl] as const] : []
      );
      const set: GuidedLearningSet = {
        id: crypto.randomUUID(),
        schemaVersion: requiredSchemaVersion(result),
        title: result.suggestedTitle,
        imageUrls: snapshot.map((img) => img.url),
        ...(thumbs.length > 0
          ? { slideThumbnails: Object.fromEntries(thumbs) }
          : {}),
        steps: result.steps,
        mode: result.suggestedMode,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...(mediaHome === 'storage' ? { isBuilding: true } : {}),
        authorUid: user?.uid,
      };
      onGenerated(set);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation failed';
      setError(msg);
    } finally {
      setGenerating(false);
    }
  };

  const busy = generating || uploading || uploadingImages;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Draft with AI"
      ref={overlayRef}
      tabIndex={-1}
      className="absolute inset-0 z-widget-internal-overlay bg-white/95 backdrop-blur-xs flex flex-col focus:outline-hidden"
      style={{ padding: 'min(24px, 5cqmin)' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <div
        className="flex items-center justify-between"
        style={{ marginBottom: 'min(16px, 3.5cqmin)' }}
      >
        <h4
          className="font-black text-slate-800"
          style={{
            fontSize: 'calc(min(18px, 6.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          Draft with AI
        </h4>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors"
          {...tourAttr('modal.close')}
          aria-label="Close generator"
        >
          <X
            style={{ width: 'min(20px, 5cqmin)', height: 'min(20px, 5cqmin)' }}
          />
        </button>
      </div>

      <div
        className="flex flex-col flex-1 overflow-y-auto"
        style={{ gap: 'min(12px, 3cqmin)' }}
      >
        <div className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
          <ImagePicker
            takeFiles={takeImages}
            multiple
            maxBytes={MAX_FILE_BYTES}
            disabled={busy}
            tourScope={{ type: 'guided-learning', field: 'ai-images' }}
            tourOverrides={{ upload: tourAttr('gl-ai.add-images') }}
          />

          <div className="flex flex-wrap" style={{ gap: 'min(8px, 2cqmin)' }}>
            {canAccessFeature('ai-file-context') && (
              <DriveFileAttachment
                onFileContent={(content, name) => {
                  setFileContext(content);
                  setFileName(name);
                }}
                disabled={busy}
                label="Attach context doc"
                anchor={tourAttr('gl-ai.attach-doc')}
              />
            )}
          </div>
        </div>

        {uploadingImages && (
          <div
            className="flex items-center text-slate-500"
            style={{
              gap: 'min(8px, 2cqmin)',
              fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <Loader2
              className="animate-spin"
              style={{
                width: 'min(14px, 4.5cqmin)',
                height: 'min(14px, 4.5cqmin)',
              }}
            />
            Uploading images…
          </div>
        )}

        {images.length > 0 && (
          <div className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
            <div className="flex items-center justify-between">
              <SectionLabel
                size="inherit"
                block={false}
                style={{
                  fontSize:
                    'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {images.length} image{images.length === 1 ? '' : 's'}
              </SectionLabel>
            </div>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={images.map((img) => img.id)}
                strategy={verticalListSortingStrategy}
              >
                <div
                  className="flex flex-col"
                  style={{ gap: 'min(8px, 2cqmin)' }}
                >
                  {images.map((image, index) => (
                    <SortableImageRow
                      key={image.id}
                      image={image}
                      index={index}
                      onCaptionChange={handleCaptionChange}
                      onRemove={handleRemove}
                      disabled={busy}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        )}

        <div>
          <SectionLabel
            size="inherit"
            space="none"
            style={{
              fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
              marginBottom: 'min(4px, 1cqmin)',
            }}
          >
            Additional instructions (optional)
          </SectionLabel>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            {...tourAttr('gl-ai.prompt')}
            placeholder="e.g. Focus on vocabulary, include 3 questions, make it for 5th grade…"
            className="w-full bg-white border border-slate-200 rounded-lg text-slate-800 resize-none focus:border-brand-blue-primary focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/20 placeholder:text-slate-400"
            style={{
              padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          />
        </div>

        {error && (
          <div
            className="bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-xl flex items-start text-brand-red-dark font-bold"
            style={{
              padding: 'min(12px, 3cqmin)',
              gap: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <AlertTriangle
              className="shrink-0"
              style={{
                width: 'min(16px, 4.5cqmin)',
                height: 'min(16px, 4.5cqmin)',
                marginTop: 'min(2px, 0.5cqmin)',
              }}
            />
            <span className="whitespace-pre-wrap">{error}</span>
          </div>
        )}
      </div>

      <div
        className="flex justify-center"
        style={{ marginTop: 'min(16px, 3.5cqmin)' }}
      >
        <button
          {...tourAttr('gl-ai.generate')}
          onClick={handleGenerate}
          disabled={images.length === 0 || busy || outward.locked}
          title={outward.lockedTitle}
          className="bg-brand-blue-primary hover:bg-brand-blue-dark disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold shadow-xs transition-colors flex items-center justify-center"
          style={{
            padding: 'min(8px, 2cqmin) min(20px, 5cqmin)',
            fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
            gap: 'min(6px, 1.5cqmin)',
          }}
        >
          {generating ? (
            <>
              <Loader2
                style={{
                  width: 'min(16px, 4.5cqmin)',
                  height: 'min(16px, 4.5cqmin)',
                }}
                className="animate-spin"
              />
              Generating…
            </>
          ) : (
            'Draft with AI'
          )}
        </button>
      </div>
    </div>
  );
};
