import React from 'react';
import type { OrgRecord } from '@/types/organization';
import { Confirm } from './primitives';

interface Props {
  org: OrgRecord | null;
  onCancel: () => void;
  onConfirm: (orgId: string) => void;
}

export const ArchiveOrgConfirm: React.FC<Props> = ({
  org,
  onCancel,
  onConfirm,
}) => (
  <Confirm
    key={org?.id ?? ''}
    isOpen={org !== null}
    title="Archive organization"
    message={
      <>
        This marks <strong>{org?.name}</strong> inactive. When the sign-in
        allowlist is on, its staff can&apos;t sign in on their next visit.
        SpartBoard admins can still sign in. Boards are not changed.
      </>
    }
    requireTyping={[org?.shortCode, org?.name].find(Boolean)}
    confirmLabel="Archive"
    destructive
    onCancel={onCancel}
    onConfirm={() => {
      if (org) onConfirm(org.id);
    }}
  />
);
