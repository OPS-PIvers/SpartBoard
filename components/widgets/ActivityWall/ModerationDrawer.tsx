// Teacher moderation queue: approve/reject pending posts, pin/edit/delete approved ones.

import React, { useState } from 'react';
import {
  Check,
  FileText,
  Film,
  LinkIcon,
  Pin,
  PinOff,
  Trash2,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ViewAsStudentButton } from '@/components/viewAs/ViewAsStudentButton';
import {
  linkHost,
  useMediaUrl,
} from '@/components/activityWall/render/useMediaUrl';
import type { ActivityWallSubmission } from '@/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';

interface SubmissionEdit {
  content?: string;
  title?: string;
}

interface ModerationDrawerProps {
  open: boolean;
  onClose: () => void;
  submissions: ActivityWallSubmission[];
  onApprove: (submissionId: string) => void;
  onReject: (submissionId: string) => void;
  onDelete: (submissionId: string) => void;
  onPin: (submissionId: string, pinned: boolean) => void;
  onEdit: (submissionId: string, changes: SubmissionEdit) => void;
  /** Lets a View as tab open a post author's student view. */
  sessionId?: string | null;
}

const rowClass =
  'flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2';

const iconButtonClass =
  'shrink-0 rounded-lg p-1.5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

const inputClass =
  'w-full rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

/** Short, human-readable stand-in for a post used in button labels. */
const excerpt = (submission: ActivityWallSubmission): string => {
  const type = submission.type ?? 'text';
  const source = submission.title?.trim()
    ? submission.title
    : type === 'file' || type === 'video'
      ? (submission.fileName ?? '')
      : type === 'link'
        ? (submission.linkPreview?.title ?? submission.content)
        : type === 'photo'
          ? ''
          : submission.content;
  const trimmed = source.trim();
  if (!trimmed) return type === 'photo' ? 'photo' : type;
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}…` : trimmed;
};

/** Compact per-type preview so photo/link/file/video posts never show a raw URL or storage path. */
const SubmissionPreview: React.FC<{ submission: ActivityWallSubmission }> = ({
  submission,
}) => {
  const type = submission.type ?? 'text';
  const { url, failed } = useMediaUrl(submission);
  const isPrivate = submission.drivePermission === 'private';

  if (type === 'photo') {
    if (isPrivate || failed || !url) {
      return (
        <StatusBadge tone="neutral" size="xs" uppercase={false}>
          {isPrivate
            ? 'Private photo'
            : failed
              ? 'Photo unavailable'
              : 'Photo…'}
        </StatusBadge>
      );
    }
    return (
      <img
        src={url}
        alt={submission.title ?? 'Student photo'}
        className="h-16 w-16 rounded-lg object-cover"
      />
    );
  }

  if (type === 'video') {
    return (
      <StatusBadge
        tone="neutral"
        size="xs"
        uppercase={false}
        className="max-w-full"
      >
        <Film aria-hidden="true" className="h-3 w-3 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {submission.fileName ?? 'Video'}
        </span>
      </StatusBadge>
    );
  }

  if (type === 'file') {
    return (
      <StatusBadge
        tone="neutral"
        size="xs"
        uppercase={false}
        className="max-w-full"
      >
        <FileText aria-hidden="true" className="h-3 w-3 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {submission.fileName ?? 'Attached file'}
        </span>
      </StatusBadge>
    );
  }

  if (type === 'link') {
    return (
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-semibold text-slate-800">
          {submission.linkPreview?.title ?? submission.content}
        </span>
        <span className="flex items-center gap-1 truncate text-xs text-slate-600">
          <LinkIcon aria-hidden="true" className="h-3 w-3 shrink-0" />
          {linkHost(submission.content) ?? submission.content}
        </span>
      </span>
    );
  }

  return (
    <p className="wrap-break-word text-sm text-slate-800">
      {submission.content}
    </p>
  );
};

interface RowProps {
  submission: ActivityWallSubmission;
  actions: React.ReactNode;
  onEdit: (submissionId: string, changes: SubmissionEdit) => void;
  sessionId?: string | null;
}

const SubmissionRow: React.FC<RowProps> = ({
  submission,
  actions,
  onEdit,
  sessionId,
}) => {
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(submission.title ?? '');
  const [contentDraft, setContentDraft] = useState(submission.content);
  const isText = (submission.type ?? 'text') === 'text';
  const label = excerpt(submission);
  const who = submission.participantLabel ?? 'Anonymous';

  const startEditing = () => {
    setTitleDraft(submission.title ?? '');
    setContentDraft(submission.content);
    setEditing(true);
  };

  const save = () => {
    const changes: SubmissionEdit = { title: titleDraft.trim() };
    if (isText) changes.content = contentDraft.trim() || submission.content;
    onEdit(submission.id, changes);
    setEditing(false);
  };

  return (
    <li className={rowClass}>
      <div className="min-w-0 flex-1">
        {submission.participantLabel && (
          <SectionLabel
            as="p"
            size="mini"
            tracking="wide"
            space="none"
            className="truncate"
          >
            {submission.participantLabel}
          </SectionLabel>
        )}
        {editing ? (
          <div className="space-y-1">
            <input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              placeholder="Title"
              aria-label={`Title for ${who}'s post: ${label}`}
              {...tourTypeAttr(
                'activity-wall-moderation.edit-title',
                'activity-wall'
              )}
              className={inputClass}
            />
            {isText ? (
              <input
                value={contentDraft}
                onChange={(event) => setContentDraft(event.target.value)}
                aria-label={`Text of ${who}'s post: ${label}`}
                {...tourTypeAttr(
                  'activity-wall-moderation.edit-text',
                  'activity-wall'
                )}
                className={inputClass}
              />
            ) : (
              <SubmissionPreview submission={submission} />
            )}
            <button
              type="button"
              className="rounded-lg bg-brand-blue-primary px-2 py-1 text-xs font-bold text-white transition-colors hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
              onClick={save}
              {...tourTypeAttr(
                'activity-wall-moderation.edit-save',
                'activity-wall'
              )}
            >
              Save
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={startEditing}
            {...tourTypeAttr(
              'activity-wall-moderation.edit-start',
              'activity-wall'
            )}
            className="block w-full rounded-lg text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
            aria-label={`Edit ${who}'s post: ${label}`}
          >
            {submission.title && (
              <span className="block truncate text-sm font-bold text-slate-800">
                {submission.title}
              </span>
            )}
            <SubmissionPreview submission={submission} />
          </button>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {sessionId && (
          <ViewAsStudentButton
            kind="activity-wall"
            sessionId={sessionId}
            studentKey={submission.authorUid}
          />
        )}
        {actions}
      </div>
    </li>
  );
};

export const ModerationDrawer: React.FC<ModerationDrawerProps> = ({
  open,
  onClose,
  submissions,
  onApprove,
  onReject,
  onDelete,
  onPin,
  onEdit,
  sessionId = null,
}) => {
  if (!open) return null;

  const pending = submissions.filter((s) => s.status === 'pending');
  const approved = submissions.filter((s) => s.status !== 'pending');

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS['activity-wall']}
      isOpen
      onClose={onClose}
      title="Moderate posts"
      maxWidth="max-w-lg"
      contentClassName="px-5 pb-5"
    >
      <section className="space-y-2">
        <SectionLabel
          as="h3"
          size="xs"
          weight="black"
          tracking="wider"
          space="none"
        >
          Pending ({pending.length})
        </SectionLabel>
        {pending.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing waiting for review.</p>
        ) : (
          <ul data-pii="" className="space-y-2">
            {pending.map((submission) => (
              <SubmissionRow
                key={submission.id}
                submission={submission}
                onEdit={onEdit}
                sessionId={sessionId}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => onApprove(submission.id)}
                      {...tourTypeAttr(
                        'activity-wall-moderation.approve',
                        'activity-wall'
                      )}
                      aria-label={`Approve ${submission.participantLabel ?? 'Anonymous'}'s post: ${excerpt(submission)}`}
                      className={`${iconButtonClass} bg-emerald-50 text-emerald-700 hover:bg-emerald-100`}
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onReject(submission.id)}
                      {...tourTypeAttr(
                        'activity-wall-moderation.reject',
                        'activity-wall'
                      )}
                      aria-label={`Reject ${submission.participantLabel ?? 'Anonymous'}'s post: ${excerpt(submission)}`}
                      className={`${iconButtonClass} bg-rose-50 text-rose-700 hover:bg-rose-100`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </>
                }
              />
            ))}
          </ul>
        )}
      </section>

      <section className="mt-5 space-y-2">
        <SectionLabel
          as="h3"
          size="xs"
          weight="black"
          tracking="wider"
          space="none"
        >
          Approved ({approved.length})
        </SectionLabel>
        {approved.length === 0 ? (
          <p className="text-sm text-slate-500">No approved posts yet.</p>
        ) : (
          <ul data-pii="" className="space-y-2">
            {approved.map((submission) => (
              <SubmissionRow
                key={submission.id}
                submission={submission}
                onEdit={onEdit}
                sessionId={sessionId}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => onPin(submission.id, !submission.pinned)}
                      {...tourTypeAttr(
                        'activity-wall-moderation.pin',
                        'activity-wall'
                      )}
                      aria-label={`${submission.pinned ? 'Unpin' : 'Pin'} ${submission.participantLabel ?? 'Anonymous'}'s post: ${excerpt(submission)}`}
                      className={`${iconButtonClass} ${
                        submission.pinned
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {submission.pinned ? (
                        <PinOff className="h-4 w-4" />
                      ) : (
                        <Pin className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(submission.id)}
                      {...tourTypeAttr(
                        'activity-wall-moderation.delete',
                        'activity-wall'
                      )}
                      aria-label={`Delete ${submission.participantLabel ?? 'Anonymous'}'s post: ${excerpt(submission)}`}
                      className={`${iconButtonClass} bg-rose-50 text-rose-700 hover:bg-rose-100`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                }
              />
            ))}
          </ul>
        )}
      </section>
    </Modal>
  );
};
