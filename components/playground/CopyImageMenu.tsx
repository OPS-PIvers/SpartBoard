// Copy image with three choices on an unpacked widget: the picture alone, with a list of changes, or with the changes labeled on it.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Image,
  ListOrdered,
  MessageSquareText,
} from 'lucide-react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { Sketch, SketchFrame } from '@/types/sketch';
import {
  copyElementImage,
  type CopyImageOptions,
} from '@/utils/copyElementImage';
import {
  MAX_LISTED_CHANGES,
  frameChangeState,
  frameChangesText,
  type PieceChange,
} from '@/utils/sketchChanges';
import {
  placeChanges,
  renderChangeImage,
  type ChangeImageStyle,
} from '@/utils/changeImage';
import { CopyImageButton } from './CopyImageButton';

type CopyState = 'idle' | 'copying' | 'copied' | 'failed';

interface Props {
  sketch: Sketch;
  frame: SketchFrame | undefined;
  getElement: () => HTMLElement | null;
  /** Only these Pieces' changes, for a copied layer; their top-left in the Frame. */
  part?: {
    ids: ReadonlySet<string>;
    origin: { x: number; y: number };
    baseOrigin: { x: number; y: number };
  };
  options?: CopyImageOptions;
  anchor: TourAnchorAttrs;
  className?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

const STATE_LABEL: Record<CopyState, string> = {
  idle: 'Copy image',
  copying: 'Copying',
  copied: 'Copied',
  failed: "Couldn't copy. Try again.",
};

/** Image and text in one clipboard entry; the image alone where a browser takes only one kind. */
async function writeImage(png: Promise<Blob>, text: string): Promise<boolean> {
  if (
    typeof ClipboardItem === 'undefined' ||
    typeof navigator.clipboard?.write !== 'function'
  )
    return false;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': png,
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ]);
    return true;
  } catch {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': png }),
      ]);
      return true;
    } catch {
      return false;
    }
  }
}

export const CopyImageMenu: React.FC<Props> = ({
  sketch,
  frame,
  getElement,
  part,
  options,
  anchor,
  className,
  icon: Glyph = Copy,
}) => {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const { pieces } = sketch;
  const changeState = useMemo(
    () => (frame ? frameChangeState({ pieces }, frame) : null),
    [pieces, frame]
  );
  // Any Frame or layer that isn't part of an unpacked widget has nothing to compare.
  if (!frame || !changeState)
    return (
      <CopyImageButton
        compact
        icon={Glyph}
        className={className}
        anchor={anchor}
        options={options}
        getElement={getElement}
      />
    );

  const changes: PieceChange[] =
    changeState.kind === 'changes'
      ? changeState.changes
          .filter((c) => !part || part.ids.has(c.id))
          .slice(0, MAX_LISTED_CHANGES)
      : [];
  const reason =
    changeState.kind === 'unknown'
      ? "Changes can't be listed for this frame. Reset it to the live widget and select Edit again."
      : 'Nothing was changed from the live widget';

  const finish = (ok: boolean) => {
    setState(ok ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  };

  const copy = async (style: ChangeImageStyle | 'image') => {
    const el = getElement();
    if (!el || state === 'copying') return;
    setState('copying');
    if (style === 'image') {
      finish(await copyElementImage(el, options));
      return;
    }
    const text = frameChangesText(sketch, frame, part?.ids) ?? '';
    const placed = placeChanges(
      el,
      changes,
      part?.origin ?? { x: 0, y: 0 },
      part?.baseOrigin
    );
    finish(
      await writeImage(renderChangeImage(el, placed, style, options), text)
    );
  };

  const none = changes.length === 0;
  const icon =
    state === 'copied' ? (
      <Check className="h-4 w-4" aria-hidden />
    ) : (
      <Glyph className="h-4 w-4" aria-hidden />
    );
  return (
    // The canvas under the bar must not start a drag from this button or its menu.
    <span className="contents" onPointerDown={(e) => e.stopPropagation()}>
      <OverflowMenu
        ariaLabel={STATE_LABEL[state]}
        triggerTitle={STATE_LABEL[state]}
        triggerAnchor={anchor}
        triggerClassName={className}
        triggerContent={icon}
        tourId="playground.copy-image-option"
        tourScope="playground"
        items={[
          {
            id: 'image',
            label: 'Image only',
            icon: Image,
            onClick: () => void copy('image'),
          },
          {
            id: 'list',
            label: 'Image with list of changes',
            icon: ListOrdered,
            disabled: none,
            disabledReason: reason,
            onClick: () => void copy('list'),
          },
          {
            id: 'callouts',
            label: 'Image with labeled changes',
            icon: MessageSquareText,
            disabled: none,
            disabledReason: reason,
            onClick: () => void copy('callouts'),
          },
        ]}
      />
    </span>
  );
};
