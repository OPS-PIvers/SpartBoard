import React from 'react';

export const PlaygroundMessage: React.FC<{ text: string }> = ({ text }) => (
  <main className="flex h-screen h-dvh items-center justify-center bg-white px-4">
    <p role="status" className="text-sm font-semibold text-slate-700">
      {text}
    </p>
  </main>
);
