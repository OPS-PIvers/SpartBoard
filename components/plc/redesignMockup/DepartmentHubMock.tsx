import React from 'react';
import { Pin } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import { META } from './ui';

export const DocEmbed: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
    {children}
  </div>
);

export const HeroHead: React.FC<{
  title: string;
  meta: React.ReactNode;
  isLead: boolean;
  onChange?: () => void;
  eyebrow?: string;
  actions?: React.ReactNode;
}> = ({ title, meta, isLead, onChange, eyebrow, actions }) => (
  <div className="flex flex-wrap items-start gap-4">
    <div className="min-w-0 flex-1">
      {eyebrow && <p className={`${META} mb-1`}>{eyebrow}</p>}
      <h2 className="text-xl font-extrabold text-slate-800">{title}</h2>
      <p className={`${META} mt-1 flex flex-wrap items-center gap-1`}>{meta}</p>
    </div>
    <div className="flex items-center gap-2">
      {isLead && (
        <Button
          variant="ghost"
          size="sm"
          icon={<Pin className="h-3.5 w-3.5" aria-hidden="true" />}
          title="Change what the team sees first"
          onClick={onChange}
          {...tourAttr('teams.hero.change')}
        >
          Change
        </Button>
      )}
      {actions}
    </div>
  </div>
);
