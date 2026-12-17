import React, { lazy, Suspense } from 'react';
import type { LinkDialogProps } from './LinkDialog';

const LinkDialogImpl = lazy(() =>
  import('./LinkDialog').then((m) => ({ default: m.LinkDialog }))
);

/** The Add link dialog, loaded the first time a widget opens it. */
export const LazyLinkDialog: React.FC<LinkDialogProps> = (props) =>
  props.isOpen ? (
    <Suspense fallback={null}>
      <LinkDialogImpl {...props} />
    </Suspense>
  ) : null;
