// Written box controls (page count, paper type, image) shared by Assign on paper and the assign stepper.
import React from 'react';
import type { PaperBoxSize, PaperBoxStyle, PaperSheetStimulus } from '@/types';
import {
  PAPER_BOX_LINES,
  PAPER_CUSTOM_MAX_LINES,
  PAPER_CUSTOM_MIN_LINES,
  paperBoxLines,
  paperBoxPages,
  paperBoxSizeForPages,
} from '@/utils/paperWritten';
import { Select } from '@/components/common/Select';

/** Tour tags for each control; the caller names the ids so each dialog keeps its own surface. */
export type BoxTourAttrs = (
  part: 'size' | 'style' | 'image' | 'pages' | 'lines'
) => Record<string, string>;

const BOX_SIZE_OPTIONS = [
  { value: 'S', label: `Short answer (${PAPER_BOX_LINES.S} lines)` },
  { value: 'M', label: `1 paragraph (${PAPER_BOX_LINES.M} lines)` },
  { value: 'full', label: 'Pages' },
  { value: 'custom', label: 'Set lines' },
] as const;

/** A box size as the menu shows it: a named size, Pages for whole pages, or Set lines for a line count (and the older Large). */
const boxSizeOption = (size: PaperBoxSize): string => {
  if (size === 'S' || size === 'M') return size;
  return size === 'full' || paperBoxPages(size) > 1 ? 'full' : 'custom';
};

const BOX_STYLE_OPTIONS: readonly { value: PaperBoxStyle; label: string }[] = [
  { value: 'lines', label: 'Lines' },
  { value: 'blank', label: 'Blank' },
  { value: 'graph', label: 'Graph paper' },
  { value: 'coordinate', label: 'Coordinate grid' },
  { value: 'image', label: 'Custom image' },
];

const UPLOAD_BOX_IMAGE = '__upload';

const NUMBER_CLASS =
  'h-8 w-14 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-700';

/** Which image a custom image box prints: one of the quiz's images, or an upload. */
export const BoxImageSelect: React.FC<{
  image: PaperSheetStimulus | undefined;
  quizImages: readonly PaperSheetStimulus[];
  onPick: (image: PaperSheetStimulus) => void;
  /** Omit to offer only the quiz's own images. */
  onUpload?: () => void;
  ariaLabel: string;
  tour: BoxTourAttrs;
}> = ({ image, quizImages, onPick, onUpload, ariaLabel, tour }) => {
  const options =
    image && !quizImages.some((q) => q.id === image.id)
      ? [image, ...quizImages]
      : quizImages;
  return (
    <Select
      aria-label={ariaLabel}
      anchor={tour('image')}
      value={image?.id ?? ''}
      onChange={(value) => {
        if (value === UPLOAD_BOX_IMAGE) return onUpload?.();
        const next = options.find((o) => o.id === value);
        if (next) onPick(next);
      }}
      className="w-auto min-w-0 max-w-[12rem] shrink"
    >
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
      {onUpload && <option value={UPLOAD_BOX_IMAGE}>Upload an image</option>}
    </Select>
  );
};

/** What prints inside a written box. */
export const BoxStyleSelect: React.FC<{
  style: PaperBoxStyle;
  onChange: (style: PaperBoxStyle) => void;
  /** False leaves out Custom image. */
  allowImage?: boolean;
  ariaLabel: string;
  tour: BoxTourAttrs;
}> = ({ style, onChange, allowImage = true, ariaLabel, tour }) => (
  <Select
    aria-label={ariaLabel}
    anchor={tour('style')}
    value={style}
    onChange={(value) => {
      const next = BOX_STYLE_OPTIONS.find((o) => o.value === value);
      if (next) onChange(next.value);
    }}
    className="w-auto shrink-0"
  >
    {BOX_STYLE_OPTIONS.filter((o) => allowImage || o.value !== 'image').map(
      (o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      )
    )}
  </Select>
);

/** Box size menu, with a line count beside it once Custom is picked. */
export const BoxSizeSelect: React.FC<{
  size: PaperBoxSize;
  onChange: (size: PaperBoxSize) => void;
  ariaLabel: string;
  tour: BoxTourAttrs;
  /** Most pages a box can take; 1 hides the page count. */
  maxPages?: number;
}> = ({ size, onChange, ariaLabel, tour, maxPages = 1 }) => {
  const option = boxSizeOption(size);
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <Select
        aria-label={ariaLabel}
        anchor={tour('size')}
        value={option}
        onChange={(value) => {
          const next = value;
          onChange(
            next === 'custom'
              ? Math.min(paperBoxLines(size), PAPER_CUSTOM_MAX_LINES)
              : (next as PaperBoxSize)
          );
        }}
        className="w-auto shrink-0"
      >
        {BOX_SIZE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      {option === 'full' && (maxPages > 1 || paperBoxPages(size) > 1) && (
        <>
          <input
            type="number"
            aria-label={`${ariaLabel}, pages`}
            {...tour('pages')}
            min={1}
            max={Math.max(maxPages, paperBoxPages(size))}
            value={paperBoxPages(size)}
            onChange={(e) =>
              onChange(
                paperBoxSizeForPages(
                  Math.min(
                    Math.max(maxPages, paperBoxPages(size)),
                    Number(e.target.value) || 1
                  )
                )
              )
            }
            className={NUMBER_CLASS}
          />
          <span className="text-xs text-slate-500">pages</span>
        </>
      )}
      {option === 'custom' && (
        <>
          <input
            type="number"
            aria-label={`${ariaLabel}, lines`}
            {...tour('lines')}
            min={PAPER_CUSTOM_MIN_LINES}
            max={PAPER_CUSTOM_MAX_LINES}
            value={paperBoxLines(size)}
            onChange={(e) =>
              onChange(
                Math.max(
                  PAPER_CUSTOM_MIN_LINES,
                  Math.min(
                    PAPER_CUSTOM_MAX_LINES,
                    Math.round(Number(e.target.value)) || PAPER_CUSTOM_MIN_LINES
                  )
                )
              )
            }
            className={NUMBER_CLASS}
          />
          <span className="text-xs text-slate-500">lines</span>
        </>
      )}
    </div>
  );
};

/** One written question: its text on its own line, its box controls under it. */
export const WrittenBoxRow: React.FC<{
  label: string | null;
  text: string;
  children: React.ReactNode;
}> = ({ label, text, children }) => (
  <li className="space-y-1.5 py-2">
    <p className="flex min-w-0 gap-1.5 text-sm text-slate-700">
      {label && <span className="shrink-0 font-semibold">{label}.</span>}
      <span className="line-clamp-2 min-w-0 flex-1" title={text}>
        {text}
      </span>
    </p>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </li>
);
