import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Z_INDEX } from '@/config/zIndex';
import { usePortalRoot } from './portalRoot';

interface ImageLightboxProps {
  src: string;
  alt: string;
  /** Text shown under the image, e.g. the answer the picture belongs to. */
  caption?: string;
  /** Buttons under the image, e.g. Remove. */
  actions?: React.ReactNode;
  onClose: () => void;
}

/** Full-screen image viewer over a dimmed backdrop; Escape, backdrop click, or the X closes it. */
export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  src,
  alt,
  caption,
  actions,
  onClose,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { doc } = usePortalRoot();

  // Focus the close button on open, return focus to the opener on close.
  useEffect(() => {
    const opener = doc.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, [doc]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        // The close button is the only control unless actions are passed.
        const root = closeRef.current?.parentElement;
        const items = root
          ? Array.from(
              root.querySelectorAll<HTMLElement>('button:not([disabled])')
            )
          : [];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = doc.activeElement;
        if (!root?.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    doc.addEventListener('keydown', handleKeyDown, true);
    return () => doc.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, doc]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-click-outside-ignore="true"
      className="fixed inset-0 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs animate-in fade-in duration-150"
      style={{ zIndex: Z_INDEX.dialog }}
      onClick={onClose}
    >
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label="Close image"
        className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/30 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
      >
        <X size={20} />
      </button>
      {caption || actions ? (
        <figure
          className="flex max-h-full flex-col items-center gap-3"
          onClick={(e) => e.stopPropagation()}
        >
          <img
            src={src}
            alt={alt}
            className="max-h-[82vh] max-w-[94vw] rounded-lg bg-white object-contain shadow-2xl"
          />
          {caption && (
            <figcaption className="max-w-[94vw] text-center text-lg font-bold text-white wrap-break-word">
              {caption}
            </figcaption>
          )}
          {actions}
        </figure>
      ) : (
        <img
          src={src}
          alt={alt}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[92vh] max-w-[94vw] rounded-lg object-contain shadow-2xl"
        />
      )}
    </div>,
    doc.body
  );
};
