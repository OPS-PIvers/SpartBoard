// The view-only Share dialog and the link shown after a Mini App is assigned.
import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import type {
  AssignmentMode,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import { copyText } from '@/utils/copyText';
import { tourTypeAttr } from '@/config/tourAnchors';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { SectionLabel } from '@/components/common/SectionLabel';

// --- M17 B3: setAssignmentTargetsV1 client caller ---
// Mirrors `functions/src/studentAssignmentTargets.ts` — kept local (not the
// shared `utils/studentTargetRef.ts`) so each B3 PR's save-wiring stays
// independent per the spec's "differ only in save-wiring" contract.
export interface SetAssignmentTargetsParams {
  assignmentId: string;
  kind: 'quiz' | 'video-activity' | 'guided-learning' | 'mini-app';
  sessionId: string;
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
  targetMode?: 'class' | 'students';
  studentTargetClassIds?: string[];
}
export interface SetAssignmentTargetsResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

// --- ASSIGN / SHARE MODAL ---
interface MiniAppAssignModalProps {
  appTitle: string;
  assignmentName: string;
  isCreating: boolean;
  createdSessionId: string | null;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
  /** Org-wide mode. Drives the modal copy (Assign vs Share). */
  mode: AssignmentMode;
  /** M17 B3 — names of students `setAssignmentTargetsV1` could not target,
   *  surfaced after creation so a skip is never silent (spec §5 B3(4)). */
  skippedStudentNames: string[];
}

export const MiniAppAssignModal: React.FC<MiniAppAssignModalProps> = ({
  appTitle,
  assignmentName,
  isCreating,
  createdSessionId,
  error,
  onConfirm,
  onClose,
  mode,
  skippedStudentNames,
}) => {
  const outward = useViewAsOutward();
  const isViewOnly = mode === 'view-only';
  const link = createdSessionId
    ? `${window.location.origin}/miniapp/${createdSessionId}`
    : null;
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!link) return;
    if (!(await copyText(link))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="absolute inset-0 z-overlay bg-brand-blue-dark/60 backdrop-blur-xs flex items-center justify-center"
      style={{ padding: 'min(16px, 4cqmin)' }}
    >
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div
          className={`flex items-center justify-between ${createdSessionId ? 'bg-emerald-600' : 'bg-brand-blue-primary'}`}
          style={{ padding: 'min(16px, 4cqmin)' }}
        >
          <div
            className="flex items-center text-white"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            {createdSessionId ? (
              <CheckCircle2
                style={{
                  width: 'min(20px, 6cqmin)',
                  height: 'min(20px, 6cqmin)',
                }}
              />
            ) : (
              <Link2
                style={{
                  width: 'min(20px, 6cqmin)',
                  height: 'min(20px, 6cqmin)',
                }}
              />
            )}
            <span className="font-black uppercase tracking-tight">
              {createdSessionId
                ? isViewOnly
                  ? 'Share Link Ready'
                  : 'Assignment Created'
                : isViewOnly
                  ? 'Share'
                  : 'Assign'}
            </span>
          </div>
          <button
            onClick={onClose}
            {...tourTypeAttr('mini-app.dialog-close', 'miniApp')}
            className="text-white/60 hover:text-white transition-colors"
          >
            <X
              style={{
                width: 'min(20px, 6cqmin)',
                height: 'min(20px, 6cqmin)',
              }}
            />
          </button>
        </div>

        <div style={{ padding: 'min(20px, 5cqmin)' }} className="space-y-4">
          {createdSessionId && link ? (
            /* Post-creation: show link */
            <>
              <div className="text-center">
                <p
                  className="font-bold text-brand-blue-dark truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
                    paddingLeft: 'min(8px, 2cqmin)',
                    paddingRight: 'min(8px, 2cqmin)',
                  }}
                >
                  {assignmentName}
                </p>
              </div>
              {skippedStudentNames.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p
                    className="font-bold text-amber-800"
                    style={{
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    Couldn&apos;t target {skippedStudentNames.length} student
                    {skippedStudentNames.length === 1 ? '' : 's'}
                  </p>
                  <ul
                    className="text-amber-700 list-disc list-inside"
                    style={{
                      marginTop: 'min(4px, 1cqmin)',
                      fontSize:
                        'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {skippedStudentNames.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div
                className="bg-slate-50 border border-slate-200 rounded-xl break-all text-slate-700 font-mono"
                style={{
                  padding: 'min(12px, 3cqmin)',
                  fontSize:
                    'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {link}
              </div>
              <div className="grid" style={{ gap: 'min(8px, 2cqmin)' }}>
                <button
                  onClick={() => void handleCopy()}
                  {...tourTypeAttr('mini-app.copy-link', 'miniApp')}
                  className="w-full flex items-center justify-center bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-xl transition-all active:scale-95 shadow-xs"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingTop: 'min(12px, 3cqmin)',
                    paddingBottom: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {copied ? (
                    <>
                      <Check
                        style={{
                          width: 'min(16px, 5cqmin)',
                          height: 'min(16px, 5cqmin)',
                        }}
                      />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy
                        style={{
                          width: 'min(16px, 5cqmin)',
                          height: 'min(16px, 5cqmin)',
                        }}
                      />
                      Copy Link
                    </>
                  )}
                </button>
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors"
                  style={{
                    gap: 'min(8px, 2cqmin)',
                    paddingTop: 'min(12px, 3cqmin)',
                    paddingBottom: 'min(12px, 3cqmin)',
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <ExternalLink
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                  />
                  Open in New Tab
                </a>
              </div>
            </>
          ) : (
            /* Pre-creation (view-only only): zero form fields. Class targeting
               has no effect (rules don't gate views by class; sessions are
               filtered out of /my-assignments anyway). The auto-generated share
               name is used behind the scenes for the Shared archive. */
            <>
              <div className="text-center">
                <p
                  className="font-bold text-brand-blue-dark truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
                    paddingLeft: 'min(8px, 2cqmin)',
                    paddingRight: 'min(8px, 2cqmin)',
                  }}
                >
                  {appTitle}
                </p>
                <SectionLabel
                  as="p"
                  size="inherit"
                  weight="black"
                  tone="brandSoft"
                  space="none"
                  style={{
                    marginTop: 'min(4px, 1cqmin)',
                    fontSize:
                      'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {isViewOnly ? 'Create Share Link' : 'Create Assignment Link'}
                </SectionLabel>
              </div>
              <p
                className="text-slate-600 text-center"
                style={{
                  fontSize:
                    'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Anyone with the link can open it.
              </p>
              {error && (
                <p
                  className="text-brand-red-primary text-center font-medium"
                  style={{
                    fontSize:
                      'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {error}
                </p>
              )}
              <button
                onClick={() =>
                  outward.run(
                    isViewOnly ? 'Create share link' : 'Assign',
                    onConfirm,
                    VIEW_AS_WRITES.assign
                  )
                }
                disabled={isCreating || outward.locked}
                {...tourTypeAttr('mini-app.assign-confirm', 'miniApp')}
                title={outward.lockedTitle}
                className="w-full flex items-center justify-center bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-xl transition-all active:scale-95 shadow-xs disabled:opacity-60"
                style={{
                  gap: 'min(8px, 2cqmin)',
                  paddingTop: 'min(12px, 3cqmin)',
                  paddingBottom: 'min(12px, 3cqmin)',
                  fontSize:
                    'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {isCreating ? (
                  <Loader2
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                    className="animate-spin"
                  />
                ) : (
                  <Link2
                    style={{
                      width: 'min(16px, 5cqmin)',
                      height: 'min(16px, 5cqmin)',
                    }}
                  />
                )}
                {isCreating
                  ? 'Creating…'
                  : isViewOnly
                    ? 'Create Share Link'
                    : 'Create Assignment Link'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
