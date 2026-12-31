import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useComputerScreen } from './useComputerScreen';
import { PlaygroundMessage } from './PlaygroundMessage';
import { sketchIdFromPath } from './sketchPerson';
import { lazyNamed } from '@/utils/lazyNamed';

const SignInPage = lazyNamed(
  () => import('@/components/auth/SignInPage'),
  'SignInPage'
);
const PlaygroundPage = lazyNamed(
  () => import('./PlaygroundPage'),
  'PlaygroundPage'
);

const Spinner: React.FC = () => (
  <main className="flex h-screen h-dvh items-center justify-center bg-white">
    <Loader2
      className="h-6 w-6 animate-spin text-slate-400"
      aria-label="Loading"
    />
  </main>
);

export const PlaygroundGate: React.FC = () => {
  const { user, loading, isAdmin } = useAuth();
  const wide = useComputerScreen();
  const id = sketchIdFromPath(window.location.pathname);
  if (loading) return <Spinner />;
  if (!user)
    return (
      <Suspense fallback={<Spinner />}>
        <SignInPage />
      </Suspense>
    );
  if (isAdmin === null) return <Spinner />;
  if (!isAdmin)
    return <PlaygroundMessage text="The Playground is for admins." />;
  if (!wide)
    return <PlaygroundMessage text="Open the Playground on a computer." />;
  if (!id)
    return <PlaygroundMessage text="Open a sketch from Admin Settings." />;
  return (
    <Suspense fallback={<Spinner />}>
      <PlaygroundPage sketchId={id} user={user} />
    </Suspense>
  );
};
