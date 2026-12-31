import React, { Suspense } from 'react';
import { useAuth } from '@/context/useAuth';
import { useComputerScreen } from './useComputerScreen';
import { PlaygroundMessage } from './PlaygroundMessage';
import { sketchIdFromPath } from './sketchPerson';
import { PageLoading } from '@/components/layout/PageLoading';
import { lazyNamed } from '@/utils/lazyNamed';

const SignInPage = lazyNamed(
  () => import('@/components/auth/SignInPage'),
  'SignInPage'
);
const PlaygroundPage = lazyNamed(
  () => import('./PlaygroundPage'),
  'PlaygroundPage'
);

export const PlaygroundGate: React.FC = () => {
  const { user, loading, isAdmin } = useAuth();
  const wide = useComputerScreen();
  const id = sketchIdFromPath(window.location.pathname);
  if (loading) return <PageLoading />;
  if (!user)
    return (
      <Suspense fallback={<PageLoading />}>
        <SignInPage />
      </Suspense>
    );
  if (isAdmin === null) return <PageLoading />;
  if (!isAdmin)
    return <PlaygroundMessage text="The Playground is for admins." />;
  if (!wide)
    return <PlaygroundMessage text="Open the Playground on a computer." />;
  if (!id)
    return <PlaygroundMessage text="Open a sketch from Admin Settings." />;
  return (
    <Suspense fallback={<PageLoading />}>
      <PlaygroundPage sketchId={id} user={user} />
    </Suspense>
  );
};
