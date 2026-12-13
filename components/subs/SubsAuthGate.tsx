/**
 * SubsAuthGate — gates the `/subs` portal on Google sign-in restricted to
 * the @orono.k12.mn.us domain.
 *
 * The teacher app's AuthProvider doesn't enforce a domain at sign-in
 * (parents/admins may use personal accounts in edge cases), so we layer
 * an additional check here:
 *   - Not signed in → show the sign-in panel.
 *   - Signed in with non-orono email → sign out, show "Not allowed" panel.
 *   - Signed in with orono email → render the portal.
 */

import { Button } from '@/components/common/Button';
import React, { useEffect } from 'react';
import {
  GraduationCap,
  Loader2,
  LogOut,
  ShieldAlert,
  UserX,
} from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { isViewAsTab } from '@/utils/viewAsTab';
import { OPERATOR_ORG_ID } from '@/config/organization';
import { DISTRICT_SETTINGS_FEATURE } from '@/config/districtSettings';
import { UnlicensedScreen } from '@/components/auth/UnlicensedScreen';

const ALLOWED_DOMAIN = '@orono.k12.mn.us';

function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.toLowerCase().endsWith(ALLOWED_DOMAIN);
}

interface Props {
  children: React.ReactNode;
}

export const SubsAuthGate: React.FC<Props> = ({ children }) => {
  const {
    user,
    loading,
    roleResolved,
    globalPermissionsLoaded,
    canAccessFeature,
    signInWithGoogle,
    signOut,
    orgId,
    signInUnlicensed,
  } = useAuth();
  const email = user?.email ?? null;
  const oronoEmail = isAllowedEmail(email);
  // Another licensed district's staff once its District admins preview is open to them.
  const otherDistrict = !oronoEmail && !!orgId && orgId !== OPERATOR_ORG_ID;
  const deciding =
    !!user && !oronoEmail && (!roleResolved || !globalPermissionsLoaded);
  const allowed =
    oronoEmail ||
    (otherDistrict &&
      roleResolved &&
      globalPermissionsLoaded &&
      canAccessFeature(DISTRICT_SETTINGS_FEATURE));

  // If a teacher signed in with a non-orono account elsewhere and lands
  // on /subs, sign them out so the next sign-in attempt enforces the
  // domain. Fire-and-forget — the auth subscription will re-render us
  // into the sign-in panel.
  useEffect(() => {
    // A View as tab keeps its session: the banner's Exit ends it.
    if (
      !loading &&
      user &&
      !deciding &&
      !allowed &&
      !signInUnlicensed &&
      !isViewAsTab
    ) {
      void signOut();
    }
  }, [loading, user, deciding, allowed, signInUnlicensed, signOut]);

  // The same not-licensed screen as the teacher app; its Sign out is the only action.
  if (user && signInUnlicensed) return <UnlicensedScreen />;

  // Rules admit subs by their org member doc, which the first sign-in creates; wait for it.
  if (loading || deciding || (user && allowed && !roleResolved)) {
    return (
      <PortalShell>
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-sm">Checking sign-in…</span>
        </div>
      </PortalShell>
    );
  }

  if (!user) {
    return (
      <PortalShell>
        <div className="max-w-md w-full mx-auto text-center">
          <h1 className="text-3xl font-bold tracking-tight">
            Substitute Portal
          </h1>
          <p className="mt-3 text-sm text-slate-600">
            Sign in with your @orono.k12.mn.us account.
          </p>
          <Button /* no-tour-anchor: before sign-in, where no tour can run */
            type="button"
            onClick={() => void signInWithGoogle()}
            variant="outline"
            textCase="sentence"
            className="mt-8"
          >
            <GoogleGlyph />
            Sign in with Google
          </Button>
        </div>
      </PortalShell>
    );
  }

  if (!allowed) {
    return (
      <PortalShell>
        <div className="max-w-md w-full mx-auto text-center">
          <div className="mx-auto w-12 h-12 rounded-full bg-red-50 border border-red-200 flex items-center justify-center">
            <ShieldAlert className="w-6 h-6 text-red-600" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight">
            District account required
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            The Substitute Portal is restricted to{' '}
            <span className="font-mono text-slate-800">@orono.k12.mn.us</span>{' '}
            accounts. Signing you out — try again with your district account.
          </p>
          <Button /* no-tour-anchor: before sign-in, where no tour can run */
            type="button"
            onClick={() => void signOut()}
            variant="outline"
            textCase="sentence"
            size="sm"
            className="mt-6"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </Button>
        </div>
      </PortalShell>
    );
  }

  if (!globalPermissionsLoaded) {
    return (
      <PortalShell>
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin" />
          <span className="text-sm">Checking sign-in…</span>
        </div>
      </PortalShell>
    );
  }

  // Admin kill switch: Admin Settings > Access > Features > Substitute sharing.
  if (!canAccessFeature('substitute-sharing')) {
    return <PortalOffPanel />;
  }

  return <>{children}</>;
};

/** The not-open screen, also shown when the rules refuse the sub directory read. */
export const PortalOffPanel: React.FC<{ variant?: 'off' | 'notOpen' }> = ({
  variant = 'off',
}) => {
  const { signOut } = useAuth();
  return (
    <PortalShell>
      <div className="max-w-md w-full mx-auto text-center">
        <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center">
          <UserX className="w-6 h-6 text-slate-500" />
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight">
          {variant === 'notOpen'
            ? "The Substitute Portal isn't open to you"
            : 'The Substitute Portal is off'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {variant === 'notOpen'
            ? "Your district hasn't opened the Substitute Portal to your account yet."
            : 'Your district turned off the Substitute Portal.'}
        </p>
        <Button /* no-tour-anchor: a closed-portal screen, where no tour can run */
          type="button"
          onClick={() => void signOut()}
          variant="outline"
          textCase="sentence"
          size="sm"
          className="mt-6"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </Button>
      </div>
    </PortalShell>
  );
};

const PortalShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-screen h-dvh overflow-y-auto bg-slate-50 text-slate-900 flex flex-col">
    <header className="flex items-center gap-3 px-8 py-5">
      <div className="w-9 h-9 rounded-lg bg-brand-blue-primary flex items-center justify-center">
        <GraduationCap className="w-5 h-5 text-white" />
      </div>
      <div>
        <div className="text-sm font-bold tracking-tight">SpartBoard</div>
        <div className="text-[11px] text-slate-500 -mt-0.5">
          Substitute Portal
        </div>
      </div>
    </header>
    <main className="flex-1 flex items-center justify-center px-8 pb-16">
      {children}
    </main>
  </div>
);

const GoogleGlyph: React.FC = () => (
  <svg viewBox="0 0 18 18" className="w-4 h-4" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.255h2.908c1.702-1.567 2.684-3.874 2.684-6.612z"
    />
    <path
      fill="#34A853"
      d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.255c-.806.54-1.836.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z"
    />
    <path
      fill="#FBBC05"
      d="M3.964 10.713A5.41 5.41 0 013.682 9c0-.595.102-1.17.282-1.713V4.955H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.045l3.007-2.332z"
    />
    <path
      fill="#EA4335"
      d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.581C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.955L3.964 7.287C4.672 5.16 6.656 3.58 9 3.58z"
    />
  </svg>
);
