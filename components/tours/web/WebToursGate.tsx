import React, { lazy, Suspense } from 'react';

import { useAuth } from '@/context/useAuth';
import { WebTourEditorRosters } from './WebTourEditorRosters';
import { useTourAuthor } from './useTourAuthor';
import { PageLoading } from '@/components/layout/PageLoading';

const SignInPage = lazy(() =>
  import('@/components/auth/SignInPage').then((m) => ({
    default: m.SignInPage,
  }))
);
const WebToursPage = lazy(() =>
  import('./WebToursPage').then((m) => ({ default: m.WebToursPage }))
);

export const WebToursGate: React.FC = () => {
  const { user, loading, globalPermissionsLoaded, isAdmin } = useAuth();
  const access = useTourAuthor();
  if (loading) return <PageLoading />;
  if (!user)
    return (
      <Suspense fallback={<PageLoading />}>
        <SignInPage />
      </Suspense>
    );
  if (!globalPermissionsLoaded || isAdmin === null || !access.ready)
    return <PageLoading />;
  if (!access.author || !access.passes('web-tours'))
    return (
      <main className="flex h-screen h-dvh items-center justify-center bg-white px-4">
        <p role="status" className="text-sm font-semibold text-slate-700">
          {access.author
            ? 'Web tours are turned off.'
            : 'Web tours are for tour authors. Ask an admin to add you.'}
        </p>
      </main>
    );
  return (
    <WebTourEditorRosters>
      <Suspense fallback={<PageLoading />}>
        <WebToursPage />
      </Suspense>
    </WebTourEditorRosters>
  );
};
