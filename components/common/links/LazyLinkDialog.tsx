import React, { lazy, Suspense } from 'react';
import type { LinkDialogProps } from './LinkDialog';

const LinkDialogImpl = lazy(() =>
  import('./LinkDialog').then((m) => ({ default: m.LinkDialog }))
);

export const LazyLinkDialog: React.FC<LinkDialogProps> = (props) =>
  props.isOpen ? (
    <Suspense fallback={null}>
      <LinkDialogImpl {...props} />
    </Suspense>
  ) : null;
