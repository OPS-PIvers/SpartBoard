import React from 'react';
import { Eye } from 'lucide-react';

export const TeacherPreviewBanner: React.FC = () => (
  <div
    role="status"
    className="w-full border-b border-brand-blue-light/30 bg-brand-blue-lighter px-4 py-3 flex items-center justify-center gap-2 text-center text-brand-blue-dark text-sm font-semibold"
  >
    <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
    <span>Teacher preview — students will see this exact screen.</span>
  </div>
);
