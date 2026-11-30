import React, { useMemo, useState } from 'react';
import { ImagePlus, Loader2, TextQuote, Trash2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { LIBRARY_HEADER_ACCENTS } from './libraryAccents';
import type { OverrideEditorQuestion } from './OverrideEditorRow';
import { tourAttr } from '@/config/tourAnchors';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import type { StudentVersionsApi } from '@/hooks/useStudentVersions';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';
import {
  STUDENT_VERSION_MAX_STIMULI,
  STUDENT_VERSION_MAX_TEXT,
  studentVersionImageUrl,
  type StudentVersionContent,
  type StudentVersionRow,
  type StudentVersionStimulus,
} from '@/utils/supportStaff/contract';

export interface StudentVersionEditorProps {
  isOpen: boolean;
  onClose: () => void;
  /** "Last, First". */
  studentName: string;
  questions: OverrideEditorQuestion[];
  /** This student's versions, every author. */
  versions: StudentVersionRow[];
  /** Lowercased email of the signed-in author. */
  myEmail: string;
  /** S17: the teacher may remove anyone's version; staff only their own. */
  canRemoveAny: boolean;
  /** S20: a student on paper gets the printed copy. */
  onPaper?: boolean;
  onSave: (questionId: string, content: StudentVersionContent) => Promise<void>;
  onRemove: (versionId: string) => Promise<void>;
  /** Teacher only (S17): puts an older saved version back in use. */
  onChoose?: (versionId: string) => Promise<void>;
  /** Puts the picture in the author's own Drive, shared by link, and returns its file id. */
  uploadPicture: (file: File) => Promise<string>;
}

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

const newId = () =>
  `v${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

/** S16: write a student's own wording, pictures and passages for one quiz question. */
export const StudentVersionEditor: React.FC<StudentVersionEditorProps> = ({
  isOpen,
  onClose,
  studentName,
  questions,
  versions,
  myEmail,
  canRemoveAny,
  onPaper,
  onSave,
  onRemove,
  onChoose,
  uploadPicture,
}) => {
  const withVersion = useMemo(
    () => new Set(versions.map((v) => v.questionId)),
    [versions]
  );
  const [questionId, setQuestionId] = useState(
    () =>
      questions.find((q) => withVersion.has(q.id))?.id ?? questions[0]?.id ?? ''
  );
  const forQuestion = versions
    .filter((v) => v.questionId === questionId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const mine = forQuestion.find((v) => v.authorEmail === myEmail);
  const [draft, setDraft] = useState<{
    questionId: string;
    text: string;
    stimuli: StudentVersionStimulus[];
  }>(() => ({
    questionId,
    text: mine?.text ?? '',
    stimuli: mine?.stimuli ?? [],
  }));
  // Adjust while rendering: a new question (or a fresh save) loads that question's own version.
  const mineKey = `${questionId}|${mine?.updatedAt ?? 0}`;
  const [loadedKey, setLoadedKey] = useState(mineKey);
  if (loadedKey !== mineKey) {
    setLoadedKey(mineKey);
    setDraft({
      questionId,
      text: mine?.text ?? '',
      stimuli: mine?.stimuli ?? [],
    });
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const question = questions.find((q) => q.id === questionId);
  const canAdd = draft.stimuli.length < STUDENT_VERSION_MAX_STIMULI;
  const empty =
    !draft.text.trim() &&
    !draft.stimuli.some((s) => s.type === 'image' || s.text?.trim());

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      await onSave(questionId, {
        text: draft.text.trim() || null,
        stimuli: draft.stimuli.filter(
          (s) => s.type === 'image' || s.text?.trim()
        ),
      });
    } catch {
      setError('Student version not saved. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await onRemove(id);
    } catch {
      setError('Student version not removed. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const choose = async (id: string) => {
    if (!onChoose) return;
    setBusy(`use:${id}`);
    setError(null);
    try {
      await onChoose(id);
    } catch {
      setError('Student version not put in use. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const footer = (
    <div className="flex justify-center gap-2">
      <button
        type="button"
        onClick={onClose}
        className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
        {...tourAttr('student-version.cancel')}
      >
        Close
      </button>
      <button
        type="button"
        onClick={() => void save()}
        disabled={busy !== null || empty || !question}
        className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60"
        {...tourAttr('student-version.save')}
      >
        {busy === 'save' && (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        )}
        Save
      </button>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Student version"
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      maxWidth="max-w-xl"
      contentClassName="px-5 pt-3 pb-4 space-y-4"
      footer={footer}
      footerClassName="px-5 pb-5 pt-3"
      fullBleedOnPhone
      captureEscape
    >
      <div>
        <p className="text-base font-bold text-slate-800 break-words">
          {studentName}
        </p>
        {onPaper && (
          <p className="text-sm text-slate-600">
            On paper. This student gets the printed copy.
          </p>
        )}
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-semibold text-slate-700">Question</span>
        <select
          value={questionId}
          onChange={(e) => setQuestionId(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          {...tourAttr('student-version.question')}
        >
          {questions.map((q, i) => (
            <option key={q.id} value={q.id}>
              {`${i + 1}. ${q.label}${withVersion.has(q.id) ? ' (has a version)' : ''}`}
            </option>
          ))}
        </select>
      </label>

      {question && (
        <div className="space-y-1">
          <span className="text-sm font-semibold text-slate-700">
            Class wording
          </span>
          <p className="max-h-32 overflow-y-auto rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700 whitespace-pre-wrap break-words">
            {question.label}
          </p>
        </div>
      )}

      {forQuestion.length > 0 && (
        <div className="space-y-1">
          <span className="text-sm font-semibold text-slate-700">
            Saved versions
          </span>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {forQuestion.map((v) => (
              <li key={v.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-800 break-words">
                    {v.text ??
                      `${v.stimuli.length} ${v.stimuli.length === 1 ? 'picture or passage' : 'pictures or passages'}`}
                  </p>
                  <p className="text-xs text-slate-500 break-all">
                    {v.authorEmail === myEmail ? 'You' : v.authorEmail} ·{' '}
                    {when(v.updatedAt)}
                    {v.inUse && (
                      <span className="ml-1 font-semibold text-emerald-700">
                        · In use
                      </span>
                    )}
                  </p>
                </div>
                {onChoose && !v.inUse && (
                  <button
                    type="button"
                    onClick={() => void choose(v.id)}
                    disabled={busy !== null}
                    className="flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                    {...tourAttr('student-version.use')}
                  >
                    {busy === `use:${v.id}` && (
                      <Loader2
                        className="w-4 h-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    Use this
                  </button>
                )}
                {(canRemoveAny || v.authorEmail === myEmail) && (
                  <button
                    type="button"
                    onClick={() => void remove(v.id)}
                    disabled={busy !== null}
                    className="flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    {...tourAttr('student-version.remove')}
                  >
                    {busy === v.id ? (
                      <Loader2
                        className="w-4 h-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <label className="block space-y-1">
        <span className="text-sm font-semibold text-slate-700">
          {mine ? 'Your version' : 'New version'}
        </span>
        <textarea
          value={draft.text}
          maxLength={STUDENT_VERSION_MAX_TEXT}
          onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
          rows={4}
          placeholder="Leave blank to keep the class wording."
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800"
          {...tourAttr('student-version.text')}
        />
      </label>

      <div className="space-y-2">
        <span className="text-sm font-semibold text-slate-700">
          Pictures and passages
        </span>
        {draft.stimuli.length > 0 && (
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {draft.stimuli.map((s) => (
              <li key={s.id} className="flex items-start gap-3 py-2">
                {s.type === 'image' ? (
                  <img
                    src={studentVersionImageUrl(s.driveFileId ?? '')}
                    alt=""
                    className="h-16 w-24 shrink-0 rounded-lg bg-slate-100 object-cover"
                  />
                ) : (
                  <textarea
                    value={s.text ?? ''}
                    aria-label="Passage"
                    rows={3}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        stimuli: d.stimuli.map((x) =>
                          x.id === s.id ? { ...x, text: e.target.value } : x
                        ),
                      }))
                    }
                    placeholder="Passage"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  />
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      stimuli: d.stimuli.filter((x) => x.id !== s.id),
                    }))
                  }
                  className="ml-auto flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  {...tourAttr('student-version.remove-stimulus')}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <ImagePicker
            layout="button"
            label="Add picture"
            disabled={!canAdd || busy !== null}
            tourScope={{ type: 'student-version', field: 'picture' }}
            upload={async (file) => {
              setBusy('upload');
              setError(null);
              try {
                return studentVersionImageUrl(await uploadPicture(file));
              } catch {
                setError('Picture not added. Try again.');
                return null;
              } finally {
                setBusy(null);
              }
            }}
            onChange={(url) => {
              const driveFileId = /\/d\/([\w-]+)$/.exec(url)?.[1];
              if (!driveFileId) return;
              setDraft((d) => ({
                ...d,
                stimuli: [
                  ...d.stimuli,
                  { id: newId(), type: 'image', driveFileId },
                ],
              }));
            }}
            buttonClassName="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            buttonContent={(uploading) => (
              <>
                {uploading ? (
                  <Loader2
                    className="w-4 h-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ImagePlus className="w-4 h-4" aria-hidden="true" />
                )}
                Add picture
              </>
            )}
          />
          <button
            type="button"
            disabled={!canAdd || busy !== null}
            onClick={() =>
              setDraft((d) => ({
                ...d,
                stimuli: [
                  ...d.stimuli,
                  { id: newId(), type: 'text', text: '' },
                ],
              }))
            }
            className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            {...tourAttr('student-version.add-passage')}
          >
            <TextQuote className="w-4 h-4" aria-hidden="true" />
            Add passage
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
    </Modal>
  );
};

/** The editor wired to the callables and the author's own Drive; the teacher's Modifications view and the Caseload page mount this. */
export const StudentVersionDialog: React.FC<{
  onClose: () => void;
  api: StudentVersionsApi;
  studentName: string;
  studentSourcedId: string;
  classlinkClassId: string;
  questions: OverrideEditorQuestion[];
  myEmail: string;
  canRemoveAny: boolean;
  onPaper?: boolean;
}> = ({
  onClose,
  api,
  studentName,
  studentSourcedId,
  classlinkClassId,
  questions,
  myEmail,
  canRemoveAny,
  onPaper,
}) => {
  const { driveService } = useGoogleDrive();
  return (
    <StudentVersionEditor
      isOpen
      onClose={onClose}
      studentName={studentName}
      questions={questions}
      versions={api.versions.filter(
        (v) => v.studentSourcedId === studentSourcedId
      )}
      myEmail={myEmail}
      canRemoveAny={canRemoveAny}
      onPaper={onPaper}
      onSave={(questionId, content) =>
        api.save({
          classlinkClassId,
          questionId,
          studentSourcedIds: [studentSourcedId],
          content,
        })
      }
      onRemove={api.remove}
      onChoose={canRemoveAny ? api.choose : undefined}
      uploadPicture={async (file) => {
        if (!driveService) throw new Error('Drive not connected');
        // Anyone with the link, as quiz stimuli are: the student opens it without Drive access.
        const driveFile = await uploadDriveAsset(driveService, {
          blob: file,
          name: `student-version-${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`,
          folder: 'Assets/QuizStimuli',
          audience: 'anyone',
        });
        return driveFile.id;
      }}
    />
  );
};
