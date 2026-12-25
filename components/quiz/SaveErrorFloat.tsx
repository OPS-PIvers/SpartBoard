import React from 'react';
import { AlertCircle } from 'lucide-react';

export const SaveErrorFloat: React.FC<{
  message: string | null | undefined;
}> = ({ message }) =>
  message ? (
    <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 pb-2">
      <div
        role="alert"
        className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center gap-2 shadow-lg"
      >
        <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
        <span>{message}</span>
      </div>
    </div>
  ) : null;
