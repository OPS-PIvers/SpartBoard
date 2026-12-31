import React, { Suspense } from 'react';
import type { LinkDialogProps } from './LinkDialog';
import { lazyNamed } from '@/utils/lazyNamed';

const LinkDialogImpl = lazyNamed(() => import('./LinkDialog'), 'LinkDialog');

export const LazyLinkDialog: React.FC<LinkDialogProps> = (props) =>
  props.isOpen ? (
    <Suspense fallback={null}>
      <LinkDialogImpl {...props} />
    </Suspense>
  ) : null;
