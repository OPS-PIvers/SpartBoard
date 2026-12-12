import React from 'react';
import { Lock } from 'lucide-react';
import { APP_NAME } from '@/config/constants';
import { useAuth } from '@/context/useAuth';
import { Button } from '@/components/common/Button';
import { AuthShell } from './AuthShell';

interface NoticeProps {
  email?: string | null;
  onSignOut: () => void;
}

/** The one not-licensed screen, for the teacher app, the Substitute Portal and student sign-in. */
export const UnlicensedNotice: React.FC<NoticeProps> = ({
  email,
  onSignOut,
}) => (
  <AuthShell>
    <div className="mx-auto mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-blue-primary">
      <Lock className="h-5 w-5 text-white" />
    </div>

    <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
      {APP_NAME} isn’t available yet
    </h1>
    <p className="mt-1.5 text-sm text-slate-600">
      Your district doesn’t have a {APP_NAME} license.
    </p>
    {email && (
      <p className="mt-1 break-all text-xs text-slate-500">
        Signed in as {email}
      </p>
    )}

    {/* no-tour-anchor: shown only to an unlicensed district, before the app loads */}
    <Button
      onClick={onSignOut}
      type="button"
      textCase="sentence"
      size="lg"
      shape="xl"
      fullWidth
      className="mt-7"
    >
      Sign out
    </Button>
  </AuthShell>
);

/** Shown instead of the app when the sign-in list is on and this account's district holds no license. */
export const UnlicensedScreen: React.FC = () => {
  const { signOut, user } = useAuth();
  return (
    <UnlicensedNotice
      email={user?.email}
      onSignOut={() => {
        void signOut().catch(() => undefined);
      }}
    />
  );
};
