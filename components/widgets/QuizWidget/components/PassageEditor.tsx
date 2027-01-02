import React, { useLayoutEffect, useRef } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Heading,
  ImagePlus,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';
import { TextField } from '@/components/common/TextField';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useDialog } from '@/context/useDialog';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import type { QuizPassage, QuizPassageBlock, QuizStimulus } from '@/types';
import { driveViewUrl, uploadDriveAsset } from '@/utils/driveAssetUpload';
import { useImageCompression } from '@/hooks/useImageCompression';
import { blobImageSize } from '@/utils/imageSize';
import { driveImageUrl } from '@/utils/quizStimuli';
import { passageUpdates } from '@/utils/quizPassage';
import { PromptRichEditor } from './PromptRichEditor';
import type { SharedEditorTourType } from './stimulusTourType';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const keepTypingFocus = (e: React.MouseEvent) => {
  if (e.currentTarget.contains(e.target as Node)) e.preventDefault();
};

export const PassageEditor: React.FC<{
  passage: QuizPassage;
  onChange: (updates: Partial<QuizStimulus>) => void;
  onRemoveStructure: () => void;
  tourType?: SharedEditorTourType;
}> = ({ passage, onChange, onRemoveStructure, tourType = 'quiz' }) => {
  const { driveService } = useGoogleDrive();
  const compressImage = useImageCompression();
  const { showAlert, showConfirm } = useDialog();

  const latest = useRef({ passage, onChange });
  useLayoutEffect(() => {
    latest.current = { passage, onChange };
  });

  const save = (patch: Partial<QuizPassage>) =>
    onChange(passageUpdates({ ...passage, ...patch }));
  const setBlocks = (blocks: QuizPassageBlock[]) => save({ blocks });
  const replaceAt = (index: number, ...next: QuizPassageBlock[]) =>
    setBlocks([
      ...passage.blocks.slice(0, index),
      ...next,
      ...passage.blocks.slice(index + 1),
    ]);
  const move = (index: number, by: number) => {
    const blocks = [...passage.blocks];
    const [block] = blocks.splice(index, 1);
    if (!block) return;
    blocks.splice(index + by, 0, block);
    setBlocks(blocks);
  };
  const add = (kind: 'paragraph' | 'heading') =>
    setBlocks([...passage.blocks, { id: crypto.randomUUID(), kind, text: '' }]);

  const addImage = async (file: File): Promise<boolean> => {
    if (!driveService) {
      await showAlert('Connect Google Drive to upload images.', {
        variant: 'warning',
      });
      return false;
    }
    const image = await compressImage(file);
    const uploaded = await uploadDriveAsset(driveService, {
      blob: image,
      name: `passage-${Date.now()}-${image.name.replace(/[^\w.-]+/g, '_')}`,
      folder: 'Assets/QuizStimuli',
      audience: 'anyone',
    });
    const size = await blobImageSize(image);
    const now = latest.current;
    now.onChange(
      passageUpdates({
        ...now.passage,
        blocks: [
          ...now.passage.blocks,
          {
            id: crypto.randomUUID(),
            kind: 'image',
            url: driveViewUrl(uploaded.id),
            driveFileId: uploaded.id,
            ...size,
          },
        ],
      })
    );
    return true;
  };

  const removeStructure = async () => {
    const ok = await showConfirm(
      'This change will remove the paragraph numbers, subheadings and images. The text will stay.',
      { title: 'Switch to plain text', confirmLabel: 'Switch' }
    );
    if (ok) onRemoveStructure();
  };

  const counts = { paragraph: 0 };
  const rows = passage.blocks.map((block) => ({
    block,
    label:
      block.kind === 'paragraph'
        ? `Paragraph ${++counts.paragraph}`
        : block.kind === 'heading'
          ? 'Subheading'
          : 'Image',
  }));

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <TextField
          label="Title"
          value={passage.title ?? ''}
          onChange={(title) => save({ title: title || undefined })}
          anchor={tourFieldAttr(
            'quiz-stimuli.passage-title',
            tourType,
            'title'
          )}
          className="flex-1 min-w-0"
        />
        <TextField
          label="Byline"
          value={passage.byline ?? ''}
          onChange={(byline) => save({ byline: byline || undefined })}
          anchor={tourFieldAttr(
            'quiz-stimuli.passage-byline',
            tourType,
            'byline'
          )}
          className="flex-1 min-w-0"
        />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <Checkbox
          size="sm"
          label="Number paragraphs"
          checked={passage.numbered !== false}
          onChange={(numbered) => save({ numbered })}
          anchor={tourFieldAttr(
            'quiz-stimuli.passage-numbered',
            tourType,
            'numbered'
          )}
        />
        <Checkbox
          size="sm"
          label="Include in read aloud"
          checked={passage.readAloud === true}
          onChange={(readAloud) => save({ readAloud: readAloud || undefined })}
          anchor={tourFieldAttr(
            'quiz-stimuli.passage-read-aloud',
            tourType,
            'read-aloud'
          )}
        />
      </div>
      <ul className="space-y-2">
        {rows.map(({ block, label }, index) => (
          <li key={block.id}>
            <div
              className="mb-1 flex items-center gap-1"
              onMouseDown={keepTypingFocus}
            >
              <span className="flex-1 text-xs font-bold text-slate-500">
                {label}
              </span>
              <IconButton
                icon={<ArrowUp className="h-3.5 w-3.5" />}
                label={`Move ${label.toLowerCase()} up`}
                size="xs"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                {...tourFieldAttr(
                  'quiz-stimuli.passage-move-up',
                  tourType,
                  String(index + 1)
                )}
              />
              <IconButton
                icon={<ArrowDown className="h-3.5 w-3.5" />}
                label={`Move ${label.toLowerCase()} down`}
                size="xs"
                disabled={index === rows.length - 1}
                onClick={() => move(index, 1)}
                {...tourFieldAttr(
                  'quiz-stimuli.passage-move-down',
                  tourType,
                  String(index + 1)
                )}
              />
              <IconButton
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label={`Delete ${label.toLowerCase()}`}
                variant="danger-hover"
                size="xs"
                onClick={() => replaceAt(index)}
                {...tourFieldAttr(
                  'quiz-stimuli.passage-delete-block',
                  tourType,
                  String(index + 1)
                )}
              />
            </div>
            {block.kind === 'image' ? (
              <div className="flex items-center gap-3">
                <img
                  src={
                    block.driveFileId
                      ? driveImageUrl(block.driveFileId)
                      : block.url
                  }
                  alt=""
                  className="h-16 w-24 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
                <TextField
                  label="Image description"
                  value={block.alt ?? ''}
                  onChange={(alt) =>
                    replaceAt(index, { ...block, alt: alt || undefined })
                  }
                  anchor={tourFieldAttr(
                    'quiz-stimuli.passage-image-alt',
                    tourType,
                    String(index + 1)
                  )}
                  className="flex-1 min-w-0"
                />
              </div>
            ) : (
              <PromptRichEditor
                inlineOnly
                value={block.text}
                onChange={(text) => replaceAt(index, { ...block, text })}
                ariaLabel={label}
                anchor={tourFieldAttr(
                  'quiz-stimuli.passage-block',
                  tourType,
                  String(index + 1)
                )}
                tourWidgetType={tourType}
                onPasteParagraphs={
                  block.kind === 'paragraph'
                    ? (parts) =>
                        replaceAt(
                          index,
                          ...parts.map((text, i) => ({
                            id: i === 0 ? block.id : crypto.randomUUID(),
                            kind: 'paragraph' as const,
                            text,
                          }))
                        )
                    : undefined
                }
              />
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2" onMouseDown={keepTypingFocus}>
        <Button
          type="button"
          variant="outline"
          textCase="sentence"
          size="sm"
          onClick={() => add('paragraph')}
          {...tourFieldAttr(
            'quiz-stimuli.passage-add-paragraph',
            tourType,
            'paragraph'
          )}
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add paragraph
        </Button>
        <Button
          type="button"
          variant="outline"
          textCase="sentence"
          size="sm"
          onClick={() => add('heading')}
          {...tourFieldAttr(
            'quiz-stimuli.passage-add-heading',
            tourType,
            'heading'
          )}
        >
          <Heading className="h-4 w-4" aria-hidden />
          Add subheading
        </Button>
        <ImagePicker
          layout="button"
          label="Add image"
          pasteScope="off"
          maxBytes={MAX_IMAGE_BYTES}
          takeFiles={(files) => addImage(files[0])}
          tourScope={{ type: tourType, field: 'passage-image' }}
          tourOverrides={{
            open: tourFieldAttr(
              'quiz-stimuli.passage-add-image',
              tourType,
              'image'
            ),
          }}
          buttonContent={(busy) => (
            <>
              {busy ? (
                <Spinner size="xs" />
              ) : (
                <ImagePlus className="h-4 w-4" aria-hidden />
              )}
              Add image
            </>
          )}
        />
        <Button
          type="button"
          variant="ghost"
          textCase="sentence"
          size="sm"
          className="ml-auto"
          onClick={() => void removeStructure()}
          {...tourFieldAttr('quiz-stimuli.passage-plain', tourType, 'plain')}
        >
          Switch to plain text
        </Button>
      </div>
    </div>
  );
};
