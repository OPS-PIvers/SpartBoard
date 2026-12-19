import React, { useEffect, useRef, useState } from 'react';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import {
  ArrowLeft,
  ChevronDown,
  Clock,
  Info,
  LogOut,
  Menu,
  RotateCcw,
  School,
} from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { formatExpiresAt } from './subsView';
import { tourAttr } from '@/config/tourAnchors';

interface SubProfileToolbarProps {
  teacherName: string;
  teacherInitials: string;
  accentColor: string;
  boardName: string;
  expiresAt: number;
  onReset: () => void;
  onBackToDirectory: () => void;
  onChangeBuilding: () => void;
}

export const SubProfileToolbar: React.FC<SubProfileToolbarProps> = ({
  teacherName,
  teacherInitials,
  accentColor,
  boardName,
  expiresAt,
  onReset,
  onBackToDirectory,
  onChangeBuilding,
}) => {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="fixed top-4 left-4 z-50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        {...tourAttr('subs.board-menu')}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Board menu — ${teacherName}, ${boardName}`}
        className="flex items-center gap-3 rounded-full bg-white/85 hover:bg-white backdrop-blur-xl border border-slate-200/70 shadow-lg shadow-slate-900/15 px-3 py-2 transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
      >
        <div className="w-8 h-8 rounded-full bg-brand-blue-primary/10 flex items-center justify-center text-brand-blue-primary">
          <Menu className="w-4 h-4" />
        </div>
        <div
          className={`w-7 h-7 rounded-full ${accentColor} flex items-center justify-center text-white font-bold text-[11px]`}
        >
          {teacherInitials}
        </div>
        <div className="text-left pr-1 hidden sm:block">
          <div className="text-xs font-bold text-slate-800 leading-tight">
            {teacherName}
          </div>
          <div className="text-[10px] text-slate-500 leading-tight truncate max-w-48">
            {boardName}
          </div>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <MenuPanel look="help" className="mt-2 w-72 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100">
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400 font-medium">
              <Info className="w-3 h-3" />
              About this share
            </div>
            <div className="mt-1.5 text-sm font-bold text-slate-900">
              {teacherName}
            </div>
            <div className="text-xs text-slate-500">{boardName}</div>
            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-amber-700">
              <Clock className="w-3 h-3" />
              {formatExpiresAt(expiresAt)}
            </div>
          </div>

          <div className="py-1">
            <MenuRow
              roomy
              icon={RotateCcw}
              label="Reset board"
              description="Return widgets to their starting state"
              {...tourAttr('subs.board-menu-reset')}
              onClick={() => {
                onReset();
                setOpen(false);
              }}
            />
            <MenuRow
              roomy
              icon={ArrowLeft}
              label="Back to teacher list"
              description="Pick a different board in this building"
              {...tourAttr('subs.board-menu-directory')}
              onClick={() => {
                onBackToDirectory();
                setOpen(false);
              }}
            />
            <MenuRow
              roomy
              icon={School}
              label="Change building"
              description="Switch to a different building"
              {...tourAttr('subs.board-menu-building')}
              onClick={() => {
                onChangeBuilding();
                setOpen(false);
              }}
            />
          </div>

          <div className="border-t border-slate-100 py-1">
            <MenuRow
              roomy
              icon={LogOut}
              label="Sign out"
              description={user?.email ?? ''}
              {...tourAttr('subs.board-menu-sign-out')}
              destructive
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
            />
          </div>
        </MenuPanel>
      )}
    </div>
  );
};
