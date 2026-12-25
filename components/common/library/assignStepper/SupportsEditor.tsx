import { TextAreaField, TextField } from '@/components/common/TextField';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { Button } from '@/components/common/Button';
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  ChevronDown,
  FileText,
  HardDrive,
  Link2,
  Paperclip,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import type { QuizSupport } from '@/types';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useAuth } from '@/context/useAuth';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useFilesDrop } from '@/hooks/useFileDrop';
import { extractGoogleFileId } from '@/utils/urlHelpers';
import { copyDriveAsset, uploadDriveAsset } from '@/utils/driveAssetUpload';
import { useImageCompression } from '@/hooks/useImageCompression';
import {
  FileSourceButtons,
  UrlAddRow,
} from '@/components/common/fileAdd/FileAddSources';
import { usePasteFiles } from '@/components/common/fileAdd/usePasteFiles';
import { usePickMenu } from './usePickMenu';
import { MAX_SUPPORTS } from './modificationGroups';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

const TITLE_MAX = 80;
const TEXT_MAX = 1000;

type DraftKind = 'text' | 'link' | 'file';

const KIND_ICON = { text: FileText, link: Link2, drive: HardDrive } as const;

const FILE_ACCEPT = 'image/*,audio/*,video/*,application/pdf,.pdf';
const MAX_FILE_BYTES = 200 * 1024 * 1024;

const isSupportedFile = (f: File): boolean =>
  /^(image|audio|video)\//.test(f.type) ||
  f.type === 'application/pdf' ||
  /\.pdf$/i.test(f.name);

const safeName = (name: string): string => name.replace(/[^\w.-]+/g, '_');

const detailOf = (s: QuizSupport): string => {
  if (s.kind === 'text') return s.text;
  if (s.kind === 'drive') return 'Drive file';
  try {
    return new URL(s.url).host;
  } catch {
    return s.url;
  }
};

const isHttpsUrl = (raw: string): boolean => {
  try {
    return new URL(raw.trim()).protocol === 'https:';
  } catch {
    return false;
  }
};

interface SupportDraft {
  kind: DraftKind;
  title: string;
  body: string;
}

const supportFrom = (draft: SupportDraft | null): QuizSupport | null => {
  const body = draft?.body.trim() ?? '';
  if (!draft || draft.kind === 'file' || !body) return null;
  const title = draft.title.trim();
  if (draft.kind === 'text')
    return {
      kind: 'text',
      title: title || body.split('\n')[0].slice(0, TITLE_MAX).trim(),
      text: body,
    };
  return isHttpsUrl(body)
    ? {
        kind: 'link',
        title: title || new URL(body).host.slice(0, TITLE_MAX),
        url: body,
      }
    : null;
};

export const SupportsEditor: React.FC<{
  supports: QuizSupport[];
  onChange: (update: (prev: QuizSupport[]) => QuizSupport[]) => void;
  onSharingChange?: (sharing: boolean) => void;
  keepFileIds?: ReadonlySet<string>;
}> = ({ supports, onChange, onSharingChange, keepFileIds }) => {
  const { open, setOpen, rootRef, onKeyDown } = usePickMenu();
  const menuId = useId();
  const titleId = useId();
  const bodyId = useId();
  const { openPicker } = useGooglePicker();
  const { driveService } = useGoogleDrive();
  const compressImage = useImageCompression();
  const { ensureGoogleScope } = useAuth();
  const [draft, setDraft] = useState<SupportDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = supports.length >= MAX_SUPPORTS;

  const start = (kind: DraftKind) => {
    setOpen(false);
    setError(null);
    setDraft({ kind, title: '', body: '' });
  };

  const addDriveSupport = (fileId: string, title: string) =>
    onChange((prev) =>
      prev.length >= MAX_SUPPORTS
        ? prev
        : [...prev, { kind: 'drive', title: title.slice(0, TITLE_MAX), fileId }]
    );

  const runBusy = async (work: () => Promise<boolean>): Promise<boolean> => {
    setBusy(true);
    onSharingChange?.(true);
    try {
      const ok = await work();
      if (ok) setDraft(null);
      return ok;
    } finally {
      setBusy(false);
      onSharingChange?.(false);
    }
  };

  const shareCopy = async (fileId: string, name: string): Promise<boolean> => {
    if (!driveService) return false;
    try {
      const copy = await copyDriveAsset(driveService, {
        fileId,
        name,
        folder: 'Assets/QuizSupports',
        audience: 'anyone',
      });
      addDriveSupport(copy.id, name);
      return true;
    } catch {
      setError('Couldn’t share that file. Try again.');
      return false;
    }
  };

  const pickDriveFile = async () => {
    setError(null);
    let file;
    try {
      const token = await ensureGoogleScope('drive.file', {
        interactive: true,
      });
      if (!token) throw new Error('No Drive access');
      file = await openPicker({ mode: 'stimuli', token });
    } catch {
      setError('Couldn’t open Google Drive. Try again.');
      return;
    }
    if (!file || !driveService) return;
    const picked = file;
    await runBusy(() => shareCopy(picked.id, picked.name));
  };

  const uploadFiles = async (files: File[], pasted = false) => {
    setError(null);
    if (!driveService) {
      setError('Connect Google Drive to add files.');
      return;
    }
    const usable = files.filter(isSupportedFile);
    if (usable.length === 0) {
      setError('Use an image, PDF, audio or video file.');
      return;
    }
    const room = MAX_SUPPORTS - supports.length;
    await runBusy(async () => {
      let added = 0;
      let problem = false;
      for (const f of usable.slice(0, room)) {
        if (f.size > MAX_FILE_BYTES) {
          setError(`"${f.name}" is too large (max 200 MB).`);
          problem = true;
          continue;
        }
        try {
          const upload = await compressImage(f);
          const up = await uploadDriveAsset(driveService, {
            blob: upload,
            name: `support-${Date.now()}-${safeName(upload.name)}`,
            folder: 'Assets/QuizSupports',
            audience: 'anyone',
          });
          addDriveSupport(
            up.id,
            pasted && f.type.startsWith('image/') ? 'Pasted image' : f.name
          );
          added += 1;
        } catch {
          setError('Couldn’t upload that file. Try again.');
          problem = true;
        }
      }
      if (usable.length > room && !problem)
        setError(`Only ${room} more can be added.`);
      return added > 0 && !problem && usable.length <= room;
    });
  };

  const addFromUrl = async (raw: string): Promise<boolean> => {
    setError(null);
    const url = raw.trim();
    if (!isHttpsUrl(url)) {
      setError('Paste a link that starts with https://');
      return false;
    }
    const isGoogle = /^https:\/\/(drive|docs)\.google\.com\//.test(url);
    const fileId = isGoogle ? extractGoogleFileId(url) : null;
    if (!fileId) {
      const title = new URL(url).host.slice(0, TITLE_MAX);
      onChange((prev) =>
        prev.length >= MAX_SUPPORTS
          ? prev
          : [...prev, { kind: 'link', title, url }]
      );
      setDraft(null);
      return true;
    }
    if (!driveService) {
      setError('Connect Google Drive to add files.');
      return false;
    }
    return runBusy(async () => {
      const name = await driveService
        .getFileMetadata(fileId)
        .then((m) => m.name)
        .catch(() => 'Drive file');
      return shareCopy(fileId, name);
    });
  };

  const fileOpen = draft?.kind === 'file';
  const fileZoneRef = useRef<HTMLDivElement | null>(null);
  const setFileZone = useCallback((el: HTMLDivElement | null) => {
    el?.focus();
    fileZoneRef.current = el;
  }, []);
  usePasteFiles(
    (files) => void uploadFiles(files, true),
    !fileOpen || busy,
    fileZoneRef
  );
  const drop = useFilesDrop(
    (files) => void uploadFiles(files),
    busy || !fileOpen
  );

  const typed = supportFrom(draft);
  const draftValid = !!typed && !!draft?.title.trim();

  const save = () => {
    if (!typed) return;
    onChange((prev) => [...prev, typed]);
    setDraft(null);
  };

  const formRef = useRef<HTMLDivElement>(null);
  const keepTyped = useEffectEvent((e: MouseEvent) => {
    const button =
      e.target instanceof Element ? e.target.closest('button') : null;
    if (button && !formRef.current?.contains(button)) flushSync(save);
  });
  const hasTyped = !!typed;
  useEffect(() => {
    if (!hasTyped) return;
    const listener = (e: MouseEvent) => keepTyped(e);
    document.addEventListener('click', listener, true);
    return () => document.removeEventListener('click', listener, true);
  }, [hasTyped]);

  return (
    <div className="py-1.5">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm font-medium text-slate-700">Supports</span>
        {!full && !draft && (
          <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
            <Button
              type="button"
              disabled={busy}
              onClick={() => setOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-controls={open ? menuId : undefined}
              {...tourAttr('assign-mods.supports-add')}
              variant="outline"
              textCase="sentence"
              className="touch-target-expand h-8"
            >
              {busy ? (
                <Spinner size="xs" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden />
              )}
              Add
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
            </Button>
            {open && (
              <MenuPanel
                id={menuId}
                className="absolute right-0 top-full z-10 mt-1 w-40"
              >
                {(
                  [
                    ['text', 'Text', () => start('text')],
                    ['link', 'Link', () => start('link')],
                    ['drive', 'File', () => start('file')],
                  ] as const
                ).map(([kind, label, onPick]) => {
                  const Icon = kind === 'drive' ? Paperclip : KIND_ICON[kind];
                  return (
                    <MenuRow
                      key={kind}
                      icon={Icon}
                      label={label}
                      onClick={onPick}
                      {...tourFieldAttr(
                        'assign-mods.supports-kind',
                        'assign',
                        kind
                      )}
                    />
                  );
                })}
              </MenuPanel>
            )}
          </div>
        )}
      </div>
      {supports.length > 0 && (
        <ul className="divide-y divide-slate-100 border-y border-slate-100">
          {supports.map((s, i) => {
            const Icon = KIND_ICON[s.kind];
            return (
              <li
                key={`${s.kind}-${i}`}
                className="flex min-h-11 items-center gap-2 py-1"
              >
                <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-800">
                    {s.title}
                  </span>
                  <span className="block truncate text-xs text-slate-500">
                    {detailOf(s)}
                  </span>
                </span>
                <IconButton
                  icon={<X className="h-4 w-4" aria-hidden />}
                  label={`Remove ${s.title}`}
                  size="xs"
                  shape="rounded"
                  onClick={() => {
                    onChange((prev) => prev.filter((p) => p !== s));
                    if (s.kind === 'drive' && !keepFileIds?.has(s.fileId))
                      void driveService
                        ?.deleteFile(s.fileId)
                        .catch(() => undefined);
                  }}
                  {...tourFieldAttr(
                    'assign-mods.support-remove',
                    'assign',
                    `support-${i + 1}`
                  )}
                />
              </li>
            );
          })}
        </ul>
      )}
      {fileOpen && (
        <div className="space-y-2 pt-2">
          <div
            ref={setFileZone}
            tabIndex={-1}
            {...drop.dropProps}
            data-testid="support-file-drop-zone"
            className={`flex flex-col items-center gap-2.5 rounded-lg border-2 border-dashed px-4 py-4 transition-colors focus:outline-hidden ${
              drop.dragging
                ? 'border-brand-blue-primary bg-brand-blue-lighter'
                : 'border-slate-300 bg-white'
            }`}
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-600">
              {busy ? (
                <Spinner size="sm" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden />
              )}
              {drop.dragging ? 'Drop it here' : 'Drag a file or paste an image'}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <FileSourceButtons
                onFiles={(files) => void uploadFiles(files)}
                onDrive={() => void pickDriveFile()}
                busy={busy}
                accept={FILE_ACCEPT}
                inputTestId="support-file-input"
                anchors={{
                  file: tourAttr('assign-mods.support-file-choose'),
                  drive: tourAttr('assign-mods.support-file-drive'),
                }}
              />
            </div>
          </div>
          <UrlAddRow
            onAdd={addFromUrl}
            busy={busy}
            anchors={{
              input: tourAttr('assign-mods.support-file-url'),
              add: tourAttr('assign-mods.support-file-url-add'),
            }}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={busy}
              onClick={() => setDraft(null)}
              {...tourAttr('assign-mods.support-cancel')}
              variant="quiet"
              textCase="sentence"
              className="h-9"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {draft && draft.kind !== 'file' && (
        <div ref={formRef} className="space-y-2 pt-2">
          <label
            htmlFor={titleId}
            className="block text-xs font-medium text-slate-600"
          >
            Title
          </label>
          <TextField
            id={titleId}
            autoFocus
            value={draft.title}
            maxLength={TITLE_MAX}
            onChange={(v) => setDraft({ ...draft, title: v })}
            anchor={tourAttr('assign-mods.support-title')}
          />
          <label
            htmlFor={bodyId}
            className="block text-xs font-medium text-slate-600"
          >
            {draft.kind === 'text' ? 'Text' : 'Link'}
          </label>
          {draft.kind === 'text' ? (
            <TextAreaField
              id={bodyId}
              rows={4}
              value={draft.body}
              maxLength={TEXT_MAX}
              onChange={(v) => setDraft({ ...draft, body: v })}
              anchor={tourAttr('assign-mods.support-body')}
            />
          ) : (
            <TextField
              id={bodyId}
              type="url"
              inputMode="url"
              value={draft.body}
              onChange={(v) => setDraft({ ...draft, body: v })}
              anchor={tourAttr('assign-mods.support-body')}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              onClick={() => setDraft(null)}
              {...tourAttr('assign-mods.support-cancel')}
              variant="quiet"
              textCase="sentence"
              className="h-9"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!draftValid}
              onClick={save}
              {...tourAttr('assign-mods.support-save')}
              textCase="sentence"
              className="h-9"
            >
              Add
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="pt-1 text-xs text-brand-red-primary">
          {error}
        </p>
      )}
    </div>
  );
};
