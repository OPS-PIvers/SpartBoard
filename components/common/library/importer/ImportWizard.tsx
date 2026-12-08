/**
 * ImportWizard — shared, adapter-driven three-step (Source → Preview → Confirm)
 * import flow for Quiz, Video Activity, Guided Learning, and MiniApp widgets.
 *
 * The wizard itself has no knowledge of column layouts, Google Sheets APIs,
 * Drive, or AI models — all widget-specific logic flows through `ImportAdapter`.
 *
 * Modal base: we use the plain `Modal` primitive (not `EditorModalShell`)
 * because this flow has per-step footers (Back / Next / Save) rather than a
 * single persistent Save button, and the discard-prompt guard in
 * `EditorModalShell` doesn't map cleanly onto a parse-preview-confirm flow.
 * The wizard is self-contained: parse/save errors surface inline here as
 * red banners, not toasts.
 */

import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AiRetryLink } from './AiRetryLink';
import {
  TestAndKeyUploader,
  type TestAndKeySelection,
} from './TestAndKeyUploader';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileUp,
  Info,
  Loader2,
  Wand2,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { AI_PROMPT_TEXTAREA_CLASS } from '@/components/common/aiPanelStyles';
import { useFileDrop } from '@/hooks/useFileDrop';
import { tourAttr } from '@/config/tourAnchors';
import type {
  ImportAdapter,
  ImportSourceKind,
  ImportSourcePayload,
  ImportWizardProps,
} from '../types';
import { copyText } from '@/utils/copyText';
import { UrlAddRow } from '@/components/common/fileAdd/FileAddSources';

type Step = 'source' | 'preview' | 'confirm';

const STEPS: ReadonlyArray<{ key: Step; label: string }> = [
  { key: 'source', label: 'Source' },
  { key: 'preview', label: 'Preview' },
  { key: 'confirm', label: 'Confirm' },
];

const GOOGLE_SHEET_URL_PATTERN = /docs\.google\.com\/spreadsheets/i;

function acceptExtensionsForSources(sources: ImportSourceKind[]): string {
  const exts = new Set<string>();
  if (sources.includes('csv')) exts.add('.csv');
  if (sources.includes('json')) exts.add('.json');
  if (sources.includes('html')) {
    exts.add('.html');
    exts.add('.htm');
  }
  if (sources.includes('file')) {
    exts.add('.csv');
    exts.add('.json');
    exts.add('.txt');
  }
  // Not the test-document extensions: the dedicated tile owns those, and
  // offering them here too would put them behind a button labelled "CSV".
  return Array.from(exts).join(',');
}

/** True when `fileName` ends with one of the comma-separated extensions in `accept`. */
function matchesAccept(fileName: string, accept: string): boolean {
  const lower = fileName.toLowerCase();
  return accept
    .split(',')
    .map((ext) => ext.trim().toLowerCase())
    .some((ext) => ext && lower.endsWith(ext));
}

const DOCUMENT_EXTENSIONS = '.pdf,.docx,.odt,.tst,.rtf,.imscc';

function inferKindFromFileName(
  fileName: string,
  supported: ImportSourceKind[]
): Exclude<
  ImportSourceKind,
  'sheet' | 'cards' | 'form' | 'discussion' | 'link'
> {
  const lower = fileName.toLowerCase();
  if (
    matchesAccept(lower, DOCUMENT_EXTENSIONS) &&
    supported.includes('document')
  )
    return 'document';
  if (
    (lower.endsWith('.html') || lower.endsWith('.htm')) &&
    supported.includes('html')
  )
    return 'html';
  if (lower.endsWith('.json') && supported.includes('json')) return 'json';
  if (lower.endsWith('.csv') && supported.includes('csv')) return 'csv';
  if (supported.includes('file')) return 'file';
  if (supported.includes('html')) return 'html';
  if (supported.includes('csv')) return 'csv';
  if (supported.includes('json')) return 'json';
  return 'file';
}

export function ImportWizard<TData>({
  isOpen,
  onClose,
  adapter,
  defaultTitle,
  onSaved,
  initialParse,
  initialSource,
}: ImportWizardProps<TData>): React.ReactElement | null {
  const [step, setStep] = useState<Step>(initialParse ? 'preview' : 'source');
  const [sheetUrl, setSheetUrl] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [parsed, setParsed] = useState<TData | null>(
    initialParse?.data ?? null
  );
  const [warnings, setWarnings] = useState<string[]>(
    initialParse?.warnings ?? []
  );
  // True when what is under review came from the Source Import handed over.
  const [parsedFromInitial, setParsedFromInitial] = useState(false);
  const [note, setNote] = useState(initialParse?.note ?? '');
  // The plain read that can be redone with AI from the preview step.
  const [aiRetrySource, setAiRetrySource] =
    useState<ImportSourcePayload | null>(null);
  const [title, setTitle] = useState(
    () =>
      defaultTitle ??
      (initialParse && adapter.suggestTitle?.(initialParse.data)?.trim()) ??
      initialSource?.title ??
      ''
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('Importing…');
  const [saving, setSaving] = useState(false);
  // True while the Google Picker dialog is open (sheet import via pickSheet).
  const [picking, setPicking] = useState(false);

  // AI-assist overlay state.
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

  // Template helper UI state.
  const [showFormat, setShowFormat] = useState(false);
  // The document uploader renders its Import button into the footer.
  const [submitSlot, setSubmitSlot] = useState<HTMLDivElement | null>(null);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied'>(
    'idle'
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bulkInputRef = useRef<HTMLInputElement>(null);

  // Bumped on every open/close transition; in-flight handlers check it to drop results from a cancelled session.
  const sessionRef = useRef(0);

  // Adjust-state-while-rendering: reset on open without useEffect.
  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen);
    // eslint-disable-next-line react-hooks/refs -- session counter bumped with the open/close reset
    sessionRef.current += 1;
    if (isOpen) {
      setStep(initialParse ? 'preview' : 'source');
      setSheetUrl('');
      setPasteText('');
      setParsed(initialParse?.data ?? null);
      setParsedFromInitial(false);
      setWarnings(initialParse?.warnings ?? []);
      setNote(initialParse?.note ?? '');
      setAiRetrySource(null);
      setTitle(
        defaultTitle ??
          (initialParse && adapter.suggestTitle?.(initialParse.data)?.trim()) ??
          initialSource?.title ??
          ''
      );
      setParseError(null);
      setValidationErrors([]);
      setSaveError(null);
      setLoading(false);
      setLoadingLabel('Importing…');
      setSaving(false);
      setPicking(false);
      setAiOpen(false);
      setAiPrompt('');
      setAiGenerating(false);
      setShowFormat(false);
      setCreatingTemplate(false);
      setCopyState('idle');
    }
  }

  const supportsSheet = adapter.supportedSources.includes('sheet');
  const supportsCsv = adapter.supportedSources.includes('csv');
  const supportsJson = adapter.supportedSources.includes('json');
  const supportsHtml = adapter.supportedSources.includes('html');
  const supportsFile = adapter.supportedSources.includes('file');
  const supportsDocument = adapter.supportedSources.includes('document');
  const supportsKeyFile = supportsDocument && adapter.supportsKeyFile === true;
  const supportsAiReader =
    supportsDocument && adapter.supportsAiReader === true;
  const extraUpload = adapter.extraUpload;
  const supportsAnyUpload =
    supportsCsv ||
    supportsJson ||
    supportsHtml ||
    supportsFile ||
    !!extraUpload;
  const supportsJsonPaste = supportsJson && adapter.supportsJsonPaste === true;
  const canPickSheet = supportsSheet && !!adapter.pickSheet;
  const baseUploadHint =
    supportsHtml && !supportsCsv && !supportsJson && !supportsFile
      ? '.html or .htm'
      : supportsCsv && supportsJson
        ? 'CSV or JSON'
        : supportsCsv
          ? 'CSV'
          : supportsJson
            ? 'JSON'
            : 'File';
  const uploadHint = extraUpload
    ? supportsCsv || supportsJson || supportsHtml || supportsFile
      ? `${baseUploadHint}, ${extraUpload.hint}`
      : extraUpload.hint
    : baseUploadHint;

  const runParse = async (
    payload: ImportSourcePayload,
    fromInitial = false
  ): Promise<boolean> => {
    const session = sessionRef.current;
    setLoadingLabel(
      payload.kind === 'conversion'
        ? 'Converting…'
        : payload.kind === 'document' || payload.kind === 'link'
          ? 'Importing…'
          : 'Importing your file…'
    );
    setLoading(true);
    setParseError(null);
    try {
      const result = await adapter.parse(payload);
      // Stale session — wizard closed/reopened while this parse was in flight.
      if (session !== sessionRef.current) return false;
      if (adapter.handOff) {
        adapter.handOff(result.data, result.warnings);
        onClose();
        return true;
      }
      setParsed(result.data);
      setParsedFromInitial(fromInitial);
      setWarnings(result.warnings);
      setNote(result.note ?? '');
      setAiRetrySource(result.aiRetry ? payload : null);
      // If the adapter can extract a title from the parsed data (e.g. an
      // HTML `<title>` tag) and the user hasn't typed one, prefill it so
      // the derived title isn't wasted. We only overwrite empty input —
      // any title the user has already supplied wins.
      if (adapter.suggestTitle && !title.trim()) {
        const suggestion = adapter.suggestTitle(result.data);
        if (suggestion && suggestion.trim()) {
          setTitle(suggestion.trim());
        }
      }
      setStep('preview');
      return true;
    } catch (err) {
      if (session !== sessionRef.current) return false;
      setParseError(
        err instanceof Error ? err.message : 'Failed to parse import source.'
      );
      return false;
    } finally {
      if (session === sessionRef.current) setLoading(false);
    }
  };

  const handleSheetSubmit = (): void => {
    if (!sheetUrl.trim()) {
      setParseError('Please enter a Google Sheet URL.');
      return;
    }
    void runParse({ kind: 'sheet', url: sheetUrl.trim() });
  };

  const handlePickSheet = async (): Promise<void> => {
    if (!adapter.pickSheet) return;
    const session = sessionRef.current;
    setParseError(null);
    setPicking(true);
    try {
      const picked = await adapter.pickSheet();
      if (session !== sessionRef.current) return;
      // Null = the user dismissed the Picker — stay on the source step with no
      // error. Otherwise parse the picked sheet (it's now drive.file-readable).
      if (picked) {
        await runParse({ kind: 'sheet', url: picked.url });
      }
    } catch (err) {
      if (session !== sessionRef.current) return;
      setParseError(
        err instanceof Error
          ? err.message
          : 'Failed to open the Google Drive picker.'
      );
    } finally {
      if (session === sessionRef.current) setPicking(false);
    }
  };

  const readTestAndKey = ({ test, key }: TestAndKeySelection): void => {
    if (!test) return;
    // A whole-collection export goes to the bulk import, which reads every item in it.
    const bulk = adapter.bulkSource;
    if (bulk && matchesAccept(test.fileName, bulk.accept)) {
      bulk.onFile(
        test.file instanceof File
          ? test.file
          : new File([test.file], test.fileName)
      );
      return;
    }
    void runParse({
      kind: 'document',
      file: test.file,
      fileName: test.fileName,
      ...(test.pages ? { pages: test.pages } : {}),
      ...(key && supportsKeyFile ? { keyFile: key } : {}),
      ...(supportsAiReader ? { useAi: false } : {}),
    });
  };

  const bulkSource = adapter.bulkSource;
  const groupedSources = supportsDocument || !!bulkSource;
  const pairedSources = !!bulkSource && (canPickSheet || supportsAnyUpload);
  const handBulkFile = (file: File): void => {
    if (!bulkSource) return;
    if (!matchesAccept(file.name, bulkSource.accept)) {
      setParseError(`Choose a ${bulkSource.accept} file.`);
      return;
    }
    bulkSource.onFile(file);
  };

  const importFile = async (file: File, fromInitial = false): Promise<void> => {
    const session = sessionRef.current;
    // A collection export picked or dropped on the main zone goes to the bulk import.
    if (bulkSource && matchesAccept(file.name, bulkSource.accept)) {
      bulkSource.onFile(file);
      return;
    }
    if (extraUpload && matchesAccept(file.name, extraUpload.accept)) {
      await runParse({ kind: 'file', file }, fromInitial);
      return;
    }
    const uploadAccept = acceptExtensionsForSources(adapter.supportedSources);
    const isDocument =
      supportsDocument && matchesAccept(file.name, DOCUMENT_EXTENSIONS);
    // Reading a zip or a Word file as CSV text only produces garbled questions.
    if (
      !isDocument &&
      uploadAccept &&
      !matchesAccept(file.name, uploadAccept)
    ) {
      setParseError(
        `That file can’t be imported here. Choose a ${uploadHint === 'File' ? 'supported' : uploadHint} file${bulkSource ? ` or a ${bulkSource.accept} file` : ''}.`
      );
      return;
    }
    const kind = inferKindFromFileName(file.name, adapter.supportedSources);
    if (kind === 'file') {
      await runParse({ kind: 'file', file }, fromInitial);
      return;
    }
    if (kind === 'document') {
      // A test document is bytes, never text — the reader opens it itself.
      await runParse(
        {
          kind: 'document',
          file,
          fileName: file.name,
          ...(supportsAiReader ? { useAi: false } : {}),
        },
        fromInitial
      );
      return;
    }
    try {
      const text = await file.text();
      if (session !== sessionRef.current) return;
      await runParse({ kind, text, fileName: file.name }, fromInitial);
    } catch (err) {
      if (session !== sessionRef.current) return;
      setParseError(
        err instanceof Error ? err.message : 'Failed to read the selected file.'
      );
    }
  };

  const handleFilePicked = async (
    e: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (file) await importFile(file);
  };

  const uploadDrop = useFileDrop((file) => void importFile(file), loading);

  const bulkDrop = useFileDrop(handBulkFile, loading || !bulkSource);

  // Read a Source handed over by Import once per open; the parse itself is async work.
  const readInitial = useEffectEvent((): void => {
    if (!initialSource) return;
    const { file, text, conversion } = initialSource;
    const cardSet = initialSource.inboxItem?.cards;
    const form = initialSource.inboxItem?.form;
    const discussion = initialSource.inboxItem?.discussion;
    if (
      discussion &&
      !conversion &&
      adapter.supportedSources.includes('discussion')
    ) {
      void runParse(
        {
          kind: 'discussion',
          prompt: discussion.prompt,
          title: initialSource.title ?? initialSource.inboxItem?.title ?? '',
        },
        true
      );
    } else if (form && adapter.supportedSources.includes('form')) {
      void runParse(
        {
          kind: 'form',
          form,
          title: initialSource.title ?? initialSource.inboxItem?.title ?? '',
        },
        true
      );
    } else if (conversion) {
      void runParse({ kind: 'conversion', input: conversion }, true);
    } else if (
      cardSet?.cards.length &&
      adapter.supportedSources.includes('cards')
    ) {
      void runParse({ kind: 'cards', set: cardSet }, true);
    } else if (file) {
      void importFile(file, true);
    } else if (text && supportsCsv) {
      void runParse({ kind: 'csv', text }, true);
    }
  });
  // The session the initial Source was read in; guards StrictMode's second effect run.
  const initialReadSession = useRef(-1);
  useEffect(() => {
    if (!isOpen || initialReadSession.current === sessionRef.current) return;
    initialReadSession.current = sessionRef.current;
    // Starts the async read after this commit, like a picked file would.
    void Promise.resolve().then(readInitial);
  }, [isOpen]);

  const handleCreateTemplate = async (): Promise<void> => {
    if (!adapter.templateHelper) return;
    const session = sessionRef.current;
    setCreatingTemplate(true);
    setParseError(null);
    // Open blank tab synchronously to preserve the user gesture
    // (avoids popup blockers).
    const newTab = window.open('about:blank', '_blank', 'noopener,noreferrer');
    try {
      const { url } = await adapter.templateHelper.createTemplate();
      if (session !== sessionRef.current) {
        if (newTab && !newTab.closed) newTab.close();
        return;
      }
      if (newTab && !newTab.closed) {
        newTab.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      if (newTab && !newTab.closed) newTab.close();
      if (session !== sessionRef.current) return;
      setParseError(
        err instanceof Error ? err.message : 'Failed to create template.'
      );
    } finally {
      if (session === sessionRef.current) setCreatingTemplate(false);
    }
  };

  const handleCopyTemplateUrl = async (): Promise<void> => {
    if (!adapter.templateHelper || copyState === 'copying') return;
    const session = sessionRef.current;
    setParseError(null);
    setCopyState('copying');
    try {
      const { url } = await adapter.templateHelper.createTemplate();
      if (session !== sessionRef.current) return;
      if (!(await copyText(url))) {
        if (session !== sessionRef.current) return;
        setCopyState('idle');
        setParseError(
          `Your browser blocked copying the link. Copy it from here: ${url}`
        );
        return;
      }
      if (session === sessionRef.current) setCopyState('copied');
    } catch (err) {
      if (session !== sessionRef.current) return;
      setCopyState('idle');
      setParseError(
        err instanceof Error ? err.message : 'Failed to copy template URL.'
      );
    }
  };

  const handleAiGenerate = async (): Promise<void> => {
    if (!adapter.aiAssist) return;
    if (!aiPrompt.trim()) return;
    const session = sessionRef.current;
    setAiGenerating(true);
    setParseError(null);
    try {
      const data = await adapter.aiAssist.generate({ prompt: aiPrompt.trim() });
      if (session !== sessionRef.current) return;
      setParsed(data);
      setParsedFromInitial(false);
      setWarnings([]);
      setAiOpen(false);
      setAiPrompt('');
      setStep('preview');
    } catch (err) {
      if (session !== sessionRef.current) return;
      setParseError(
        err instanceof Error
          ? err.message
          : 'Failed to generate from AI. Please try again.'
      );
    } finally {
      if (session === sessionRef.current) setAiGenerating(false);
    }
  };

  const handleConfirmSave = async (): Promise<void> => {
    if (!parsed) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setValidationErrors(['Please enter a title before saving.']);
      return;
    }
    const v = adapter.validate(parsed);
    if (!v.ok || v.errors.length > 0) {
      setValidationErrors(v.errors.length > 0 ? v.errors : ['Invalid import.']);
      return;
    }
    const session = sessionRef.current;
    setValidationErrors([]);
    setSaveError(null);
    setSaving(true);
    try {
      await adapter.save(parsed, trimmed, {
        fromInitialSource: parsedFromInitial,
      });
      // Stale session — don't close or report "saved" against a freshly-reopened wizard.
      if (session !== sessionRef.current) return;
      onSaved?.(trimmed);
      onClose();
    } catch (err) {
      if (session !== sessionRef.current) return;
      setSaveError(
        err instanceof Error ? err.message : 'Failed to save import.'
      );
    } finally {
      if (session === sessionRef.current) setSaving(false);
    }
  };

  // Ignore close attempts (Escape, backdrop click, X) while a read or a save is
  // in flight — both leave the wizard with nothing to show if they are dropped.
  const busy = loading || saving;
  const handleClose = (): void => {
    if (busy) return;
    onClose();
  };

  const stepIndicator = (
    <ol
      aria-label="Import progress"
      className="flex items-center gap-2"
      data-testid="import-wizard-steps"
    >
      {STEPS.map((s, idx) => {
        const activeIdx = STEPS.findIndex((x) => x.key === step);
        const state: 'active' | 'done' | 'upcoming' =
          idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'upcoming';
        const tone =
          state === 'active'
            ? 'bg-white text-brand-blue-primary'
            : state === 'done'
              ? 'bg-emerald-500 text-white'
              : 'bg-white/15 text-white/80';
        return (
          <li key={s.key} className="flex items-center gap-2">
            <span
              aria-current={state === 'active' ? 'step' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black uppercase tracking-widest ${tone}`}
            >
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-white/25 text-[10px]">
                {idx + 1}
              </span>
              {s.label}
            </span>
            {idx < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className="w-4 h-px bg-white/40 shrink-0"
              />
            )}
          </li>
        );
      })}
    </ol>
  );

  const customHeader = (
    <div className="flex items-center justify-between gap-4 px-6 py-3.5 shrink-0 bg-brand-blue-primary text-white rounded-t-2xl">
      <div className="flex flex-col min-w-0">
        <h3
          id="import-wizard-title"
          className="font-black text-lg text-white truncate"
        >
          Import {adapter.widgetLabel}
        </h3>
        {!adapter.handOff && <div className="mt-2">{stepIndicator}</div>}
      </div>
      <button
        type="button"
        onClick={handleClose}
        disabled={busy}
        className="p-1.5 hover:bg-white/15 rounded-full text-white/80 transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
        aria-label="Close import wizard"
        {...tourAttr('import-wizard.close')}
      >
        <X size={20} />
      </button>
    </div>
  );

  /* ─── Source step ───────────────────────────────────────────────────── */

  const sourceButtonClass =
    'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:opacity-40';

  const sourceStep = (
    <div className="space-y-4">
      {supportsDocument && (
        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-slate-500">
            Import an existing assessment
          </p>
          <TestAndKeyUploader
            zones={supportsKeyFile ? 'both' : 'test'}
            allowCartridge
            pickFromDrive={adapter.pickDocument}
            submitLabel="Import"
            busy={loading}
            busyLabel="Importing…"
            onSubmit={readTestAndKey}
            keyBehindLink
            submitContainer={submitSlot}
          />
        </div>
      )}

      {(!!bulkSource || canPickSheet || supportsAnyUpload) && (
        <div className={`grid gap-3 ${pairedSources ? 'sm:grid-cols-2' : ''}`}>
          {bulkSource && (
            <div
              {...bulkDrop.dropProps}
              data-testid="import-bulk-source"
              className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${
                bulkDrop.dragging
                  ? 'border-brand-blue-primary bg-brand-blue-lighter/70'
                  : 'border-slate-300 bg-white'
              }`}
            >
              <p className="text-sm font-bold text-slate-800">
                {bulkSource.title}
              </p>
              <p className="text-xs text-slate-500">{bulkSource.description}</p>
              {bulkSource.guide}
              <button
                type="button"
                onClick={() => bulkInputRef.current?.click()}
                {...tourAttr('import-wizard.bulk-file')}
                disabled={loading}
                className={`mt-auto ${sourceButtonClass}`}
              >
                <FileUp className="h-3.5 w-3.5" />
                Choose file
              </button>
              <input
                type="file"
                ref={bulkInputRef}
                accept={bulkSource.accept}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (bulkInputRef.current) bulkInputRef.current.value = '';
                  if (file) handBulkFile(file);
                }}
                className="hidden"
                aria-label={bulkSource.title}
              />
            </div>
          )}

          {(canPickSheet || supportsAnyUpload) && (
            // A disabled control receives no drag events, and the buttons are
            // disabled while a parse runs, so the zone carries them.
            <div
              {...(supportsAnyUpload ? uploadDrop.dropProps : {})}
              data-testid="import-source-zone"
              className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-4 text-center transition-colors ${
                uploadDrop.dragging
                  ? 'border-brand-blue-primary bg-brand-blue-lighter/70'
                  : 'border-slate-300 bg-white'
              }`}
            >
              {groupedSources && (
                <p className="text-sm font-bold text-slate-800">
                  Import from template
                </p>
              )}
              {supportsAnyUpload && (
                <p className="text-xs font-semibold text-brand-blue-primary">
                  {uploadDrop.dragging
                    ? 'Drop it here'
                    : `Drop a file here · ${uploadHint}${adapter.bulkSource ? ` or ${adapter.bulkSource.accept}` : ''}`}
                </p>
              )}
              <div className="mt-auto flex flex-wrap justify-center gap-2">
                {canPickSheet && (
                  <button
                    type="button"
                    onClick={() => void handlePickSheet()}
                    disabled={picking || loading}
                    className={sourceButtonClass}
                    aria-label="Choose a Google Sheet from Google Drive"
                    {...tourAttr('import-wizard.pick-sheet')}
                  >
                    {picking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    )}
                    Choose Google Sheet
                  </button>
                )}
                {supportsAnyUpload && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    {...tourAttr('import-wizard.choose-file')}
                    disabled={loading}
                    className={sourceButtonClass}
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    Choose file
                  </button>
                )}
              </div>
              {supportsAnyUpload && (
                <input
                  type="file"
                  ref={fileInputRef}
                  accept={[
                    acceptExtensionsForSources(adapter.supportedSources),
                    extraUpload?.accept,
                    adapter.bulkSource?.accept,
                  ]
                    .filter(Boolean)
                    .join(',')}
                  onChange={(e) => void handleFilePicked(e)}
                  className="hidden"
                  aria-label="Upload import file"
                />
              )}
            </div>
          )}

          {adapter.sourceNote && (
            <p className="text-xs font-medium text-slate-500">
              {adapter.sourceNote}
            </p>
          )}
          {adapter.templateHelper && (
            <button
              type="button"
              onClick={() => setShowFormat((v) => !v)}
              {...tourAttr('import-wizard.format-help')}
              aria-expanded={showFormat}
              className={`inline-flex items-center gap-1 justify-self-start text-xs font-bold text-brand-blue-primary hover:underline ${pairedSources ? 'sm:col-start-2' : ''}`}
            >
              <Info className="h-3.5 w-3.5 shrink-0" />
              Template &amp; format help
            </button>
          )}
        </div>
      )}

      {adapter.templateHelper && showFormat && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 text-xs">
          <div className="text-slate-700 leading-relaxed">
            {adapter.templateHelper.instructions}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCreateTemplate()}
              {...tourAttr('import-wizard.create-template')}
              disabled={creatingTemplate}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 py-2 bg-white border-2 border-brand-blue-primary/20 hover:border-brand-blue-primary/40 rounded-xl text-brand-blue-primary font-black transition-all shadow-xs active:scale-95 disabled:opacity-50 text-xs uppercase tracking-widest"
            >
              {creatingTemplate ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              Create template
              <ExternalLink className="w-3 h-3 opacity-40" />
            </button>
            <button
              type="button"
              onClick={() => void handleCopyTemplateUrl()}
              {...tourAttr('import-wizard.copy-template-url')}
              disabled={copyState === 'copying'}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 py-2 bg-white border-2 border-brand-blue-primary/20 hover:border-brand-blue-primary/40 rounded-xl text-brand-blue-primary font-black transition-all shadow-xs active:scale-95 disabled:opacity-50 text-xs uppercase tracking-widest"
            >
              {copyState === 'copying' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copyState === 'copied' ? 'Link copied' : 'Copy template URL'}
            </button>
          </div>
        </div>
      )}

      {supportsSheet && !adapter.pickSheet && (
        // Fallback paste-URL path (requires the broad `spreadsheets` scope).
        <div className="space-y-2">
          <label
            htmlFor="import-wizard-sheet-url"
            className="block text-xs font-black uppercase tracking-widest text-slate-500"
          >
            Google Sheet URL
          </label>
          <div className="flex gap-2">
            <input
              id="import-wizard-sheet-url"
              {...tourAttr('import-wizard.sheet-url')}
              type="url"
              value={sheetUrl}
              onChange={(e) => setSheetUrl(e.target.value)}
              placeholder="https://docs.google.com/spreadsheets/…"
              className="flex-1 px-4 py-2 bg-white border-2 border-slate-200 rounded-xl text-slate-800 font-medium placeholder-slate-400 focus:outline-hidden focus:border-brand-blue-primary transition-colors"
            />
            <button
              type="button"
              onClick={handleSheetSubmit}
              {...tourAttr('import-wizard.sheet-url-submit')}
              disabled={loading || !sheetUrl.trim()}
              className="px-4 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark disabled:bg-slate-300 text-white font-bold rounded-xl transition-colors shadow-xs active:scale-95 flex items-center justify-center"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
            </button>
          </div>
          {sheetUrl.trim() !== '' &&
            !GOOGLE_SHEET_URL_PATTERN.test(sheetUrl) && (
              <p className="text-[11px] text-amber-600 font-bold">
                This doesn&apos;t look like a Google Sheets URL.
              </p>
            )}
        </div>
      )}

      {adapter.linkSource && (
        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-slate-500">
            {adapter.linkSource.label}
          </p>
          <UrlAddRow
            busy={loading}
            placeholder={adapter.linkSource.placeholder}
            ariaLabel={adapter.linkSource.label}
            addLabel="Import"
            anchors={{
              input: tourAttr('import-wizard.link'),
              add: tourAttr('import-wizard.link-submit'),
            }}
            onAdd={(text) => runParse({ kind: 'link', text: text.trim() })}
          />
        </div>
      )}
      {supportsJsonPaste && (
        <div className="space-y-2">
          <label
            htmlFor="import-wizard-paste-json"
            className="block text-xs font-black uppercase tracking-widest text-slate-500"
          >
            Or paste JSON
          </label>
          <textarea
            id="import-wizard-paste-json"
            {...tourAttr('import-wizard.paste-json')}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder='{ "title": "…", "imageUrls": […], "steps": […] }'
            className="w-full h-24 px-4 py-2 bg-white border-2 border-slate-200 rounded-xl text-slate-800 font-mono text-xs placeholder-slate-400 focus:outline-hidden focus:border-brand-blue-primary transition-colors resize-none"
          />
          <button
            type="button"
            onClick={() => void runParse({ kind: 'json', text: pasteText })}
            {...tourAttr('import-wizard.paste-json-submit')}
            disabled={loading || !pasteText.trim()}
            className="w-full py-2 bg-brand-blue-primary hover:bg-brand-blue-dark disabled:bg-slate-300 text-white text-sm font-bold rounded-xl transition-colors shadow-xs active:scale-95"
          >
            Import pasted JSON
          </button>
        </div>
      )}

      {adapter.aiAssist && (
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          className={sourceButtonClass}
          aria-label={`AI-assist import for ${adapter.widgetLabel}`}
          {...tourAttr('import-wizard.ai-assist')}
        >
          <Wand2 className="h-3.5 w-3.5" />
          Draft with AI
        </button>
      )}

      {parseError && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-xl text-brand-red-dark font-medium text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{parseError}</span>
        </div>
      )}
    </div>
  );

  /* ─── Preview step ──────────────────────────────────────────────────── */

  const previewStep = (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        {parsed != null ? (
          // An adapter with a review step owns this pane and hands back the
          // teacher's corrections; everything else keeps the read-only preview.
          adapter.renderReview ? (
            adapter.renderReview(parsed, setParsed)
          ) : (
            adapter.renderPreview(parsed)
          )
        ) : (
          <p className="text-sm text-slate-500">No preview available.</p>
        )}
      </div>
      {note && <p className="text-xs font-medium text-slate-500">{note}</p>}
      {warnings.length > 0 && (
        <ul
          role="alert"
          aria-label="Import warnings"
          className="space-y-1.5 rounded-xl border border-amber-300/60 bg-amber-50 p-3"
        >
          {warnings.map((w, i) => (
            <li
              key={i}
              className="flex items-start gap-2 text-amber-800 text-xs font-medium"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  /* ─── Confirm step ──────────────────────────────────────────────────── */

  const confirmStep = (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="import-wizard-title-input"
          className="block text-xs font-black uppercase tracking-widest text-slate-500 mb-1.5"
        >
          Title
        </label>
        <input
          id="import-wizard-title-input"
          {...tourAttr('import-wizard.title')}
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={`Untitled ${adapter.widgetLabel}`}
          className="w-full px-4 py-2 bg-white border-2 border-slate-200 rounded-xl text-slate-800 font-medium placeholder-slate-400 focus:outline-hidden focus:border-brand-blue-primary transition-colors"
        />
      </div>
      {validationErrors.length > 0 && (
        <ul
          role="alert"
          aria-label="Validation errors"
          className="space-y-1.5 rounded-xl border border-brand-red-primary/30 bg-brand-red-lighter/40 p-3"
        >
          {validationErrors.map((e, i) => (
            <li
              key={i}
              className="flex items-start gap-2 text-brand-red-dark text-sm font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{e}</span>
            </li>
          ))}
        </ul>
      )}
      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-xl text-brand-red-dark font-medium text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{saveError}</span>
        </div>
      )}
    </div>
  );

  /* ─── Footer ────────────────────────────────────────────────────────── */

  const footer = (
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-white">
      {step === 'source' ? (
        <button
          type="button"
          onClick={handleClose}
          {...tourAttr('import-wizard.cancel')}
          disabled={busy}
          className="px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Cancel
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setSaveError(null);
            setValidationErrors([]);
            setStep(step === 'confirm' ? 'preview' : 'source');
          }}
          disabled={saving}
          {...tourAttr('import-wizard.back')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      )}

      {step === 'source' && supportsDocument && (
        <div ref={setSubmitSlot} className="flex-1" />
      )}

      {step === 'preview' && aiRetrySource && (
        <AiRetryLink
          anchor={tourAttr('import-wizard.retry-with-ai')}
          disabled={loading}
          className="text-sm font-bold max-sm:order-first max-sm:w-full sm:ml-auto"
          onRetry={() => {
            if (aiRetrySource.kind !== 'document') return;
            const { useAi: _plain, ...source } = aiRetrySource;
            void runParse(source);
          }}
        />
      )}
      <div className="flex items-center gap-2">
        {step === 'preview' && (
          <button
            type="button"
            onClick={() => setStep('confirm')}
            {...tourAttr('import-wizard.continue')}
            disabled={parsed == null}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Continue
          </button>
        )}
        {step === 'confirm' && (
          <button
            type="button"
            onClick={() => void handleConfirmSave()}
            {...tourAttr('import-wizard.save')}
            disabled={saving || parsed == null}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Save to library
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );

  const body =
    step === 'source'
      ? sourceStep
      : step === 'preview'
        ? previewStep
        : confirmStep;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      customHeader={customHeader}
      footer={footer}
      footerClassName=""
      maxWidth={pairedSources ? 'max-w-3xl' : 'max-w-2xl'}
      className="font-sans"
      contentClassName="px-6 py-5 bg-slate-50"
      ariaLabelledby="import-wizard-title"
      // Every host widget can be opened maximized; the default z-modal
      // (10000) sits below a maximized widget (z-maximized, 10500), so the
      // wizard would render invisibly behind it. Same fix as
      // SpotifyPremiumDialog.tsx.
      zIndex="z-dialog"
      overlay={
        loading ? (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-20 rounded-2xl bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center gap-3 animate-in fade-in duration-150"
          >
            <Loader2 className="w-8 h-8 text-brand-blue-primary animate-spin" />
            <p className="font-bold text-slate-700 text-sm">{loadingLabel}</p>
            <p className="text-xs text-slate-500 font-medium">
              This can take a moment. Please keep this window open.
            </p>
          </div>
        ) : null
      }
    >
      <div className="relative">
        {body}

        {aiOpen && adapter.aiAssist && (
          <AiAssistOverlay
            widgetLabel={adapter.widgetLabel}
            placeholder={adapter.aiAssist.promptPlaceholder}
            prompt={aiPrompt}
            onPromptChange={setAiPrompt}
            isGenerating={aiGenerating}
            onCancel={() => {
              setAiOpen(false);
              setAiPrompt('');
            }}
            onGenerate={() => void handleAiGenerate()}
          />
        )}
      </div>
    </Modal>
  );
}

/* ─── AI-assist overlay ──────────────────────────────────────────────── */

interface AiAssistOverlayProps {
  widgetLabel: string;
  placeholder: string;
  prompt: string;
  onPromptChange: (next: string) => void;
  isGenerating: boolean;
  onCancel: () => void;
  onGenerate: () => void;
}

const AiAssistOverlay: React.FC<AiAssistOverlayProps> = ({
  widgetLabel,
  placeholder,
  prompt,
  onPromptChange,
  isGenerating,
  onCancel,
  onGenerate,
}) => {
  // onCancel is read via a ref so the listener isn't torn down/re-added on every keystroke (onCancel is an inline arrow function at the call site).
  const onCancelRef = useRef(onCancel);
  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync to avoid stale-closure without re-subscribing the effect (CLAUDE.md pattern)
  onCancelRef.current = onCancel;

  // Escape must be caught here regardless of focus — nothing moves focus into
  // this overlay on open, so a div-level onKeyDown never fires for it.
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancelRef.current();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, []);

  return (
    <div
      role="dialog"
      aria-label={`AI-assist for ${widgetLabel}`}
      className="absolute inset-0 z-10 bg-white/95 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200 -mx-6 -my-5"
    >
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="font-black text-lg text-slate-800">Draft with AI</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Describe the {widgetLabel.toLowerCase()} you want to create.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors shrink-0"
            aria-label="Close AI-assist"
            {...tourAttr('import-wizard.ai-close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder={placeholder}
          className={AI_PROMPT_TEXTAREA_CLASS}
          aria-label={`AI-assist prompt for ${widgetLabel}`}
          {...tourAttr('import-wizard.ai-prompt')}
        />
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onGenerate}
            {...tourAttr('import-wizard.ai-generate')}
            disabled={isGenerating || !prompt.trim()}
            className="flex items-center gap-1.5 px-5 py-2 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-xl transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Generating…
              </>
            ) : (
              'Generate'
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

// Re-export the adapter/type contract at the import point for consumer
// convenience — this keeps Wave 2 migration imports tidy.
export type { ImportAdapter, ImportWizardProps };
