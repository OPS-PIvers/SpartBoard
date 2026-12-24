import React, { lazy, Suspense, useEffect } from 'react';
import { useAuth } from '@/context/useAuth';
import { PageLoader } from '@/components/common/PageLoader';

const SignInPage = lazy(() =>
  import('@/components/auth/SignInPage').then((m) => ({
    default: m.SignInPage,
  }))
);
const ProfessionalLearningPage = lazy(() =>
  import('./ProfessionalLearningPage').then((m) => ({
    default: m.ProfessionalLearningPage,
  }))
);

const PageLoading: React.FC = () => (
  <main>
    <PageLoader className="bg-white" />
  </main>
);

const ToBoard: React.FC = () => {
  useEffect(() => {
    window.location.replace('/');
  }, []);
  return <PageLoading />;
};

export const ProfessionalLearningGate: React.FC = () => {
  const { user, loading, globalPermissionsLoaded, isAdmin, canAccessFeature } =
    useAuth();
  if (loading) return <PageLoading />;
  if (!user)
    return (
      <Suspense fallback={<PageLoading />}>
        <SignInPage />
      </Suspense>
    );
  if (!globalPermissionsLoaded || isAdmin === null) return <PageLoading />;
  if (!canAccessFeature('professional-learning')) {
    if (!window.location.search) return <ToBoard />;
    return (
      <main className="flex h-screen h-dvh items-center justify-center bg-white px-4">
        <p role="status" className="text-sm font-semibold text-slate-700">
          Professional Learning isn&apos;t available for your account yet.
        </p>
      </main>
    );
  }
  return (
    <Suspense fallback={<PageLoading />}>
      <ProfessionalLearningPage />
    </Suspense>
  );
};
