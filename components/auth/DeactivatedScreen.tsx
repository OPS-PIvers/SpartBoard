import React from 'react';
import { ShieldOff } from 'lucide-react';
import { APP_NAME } from '@/config/constants';
import { useAuth } from '@/context/useAuth';
import { AuthShell } from './AuthShell';

export const DeactivatedScreen: React.FC = () => {
  const { signInWithGoogle } = useAuth();

  return (
    <AuthShell>
      <div className="mx-auto mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-red-primary">
        <ShieldOff className="h-5 w-5 text-white" />
      </div>

      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        Access deactivated
      </h1>
      <p className="mt-1.5 text-sm text-slate-600">
        Your access to {APP_NAME} has been deactivated.
      </p>
      <p className="mt-1 text-xs text-slate-500">
        Contact your administrator if you believe this is a mistake.
      </p>

      <button /* no-tour-anchor: sign-in and setup screen, never on the board */
        onClick={() => {
          void signInWithGoogle().catch(() => undefined);
        }}
        className="mt-7 w-full rounded-xl border border-slate-300 bg-white py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 active:scale-[0.99]"
      >
        Sign in with a different account
      </button>
    </AuthShell>
  );
};
