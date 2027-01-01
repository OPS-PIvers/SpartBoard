import React, { useMemo } from 'react';
import type { User } from 'firebase/auth';
import { useSketchEditor } from './useSketchEditor';
import { sketchPerson } from './sketchPerson';
import { PlaygroundEditor } from './PlaygroundEditor';
import { PlaygroundMessage } from './PlaygroundMessage';
import { PageLoading } from '@/components/layout/PageLoading';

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
  if (!editor.sketch) return <PageLoading />;
  return <PlaygroundEditor editor={editor} sketch={editor.sketch} />;
};
