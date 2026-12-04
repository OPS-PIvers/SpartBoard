import React, { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useSketchEditor } from './useSketchEditor';
import { sketchPerson } from './sketchPerson';
import { PlaygroundEditor } from './PlaygroundEditor';
import { PlaygroundMessage } from './PlaygroundMessage';

export const PlaygroundPage: React.FC<{ sketchId: string; user: User }> = ({
  sketchId,
  user,
}) => {
  const person = useMemo(() => sketchPerson(user), [user]);
  const editor = useSketchEditor(sketchId, person);
  if (editor.load === 'missing')
    return <PlaygroundMessage text="This sketch doesn't exist." />;
  if (editor.load === 'deleted')
    return <PlaygroundMessage text="This sketch was deleted." />;
  if (editor.load === 'error')
    return (
      <PlaygroundMessage text="Couldn't load this sketch. Reload the page." />
    );
  if (!editor.sketch)
    return (
      <main className="flex h-screen h-dvh items-center justify-center bg-white">
        <Loader2
          className="h-6 w-6 animate-spin text-slate-400"
          aria-label="Loading"
        />
      </main>
    );
  return <PlaygroundEditor editor={editor} sketch={editor.sketch} />;
};
