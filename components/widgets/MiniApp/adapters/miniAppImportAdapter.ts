import React from 'react';
import { collection, doc, writeBatch } from 'firebase/firestore';
import { stampSubmitCheck } from '@/utils/miniAppSubmitCheck';
import { db } from '@/config/firebase';
import type { MiniAppItem } from '@/types';
import type {
  ImportAdapter,
  ImportParseResult,
  ImportSourcePayload,
  ImportValidationResult,
} from '@/components/common/library/types';

export interface MiniAppImportRow {
  title: string;
  html: string;
}

export interface MiniAppImportData {
  rows: MiniAppImportRow[];
}

const MAX_TITLE_LENGTH = 100;

export function titleFromFileName(name: string | undefined): string {
  if (!name) return 'Untitled App';
  const stem = name.replace(/\.[^.]+$/, '').trim();
  return stem ? stem.slice(0, MAX_TITLE_LENGTH) : 'Untitled App';
}

export function titleFromHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const titleText = doc.querySelector('title')?.textContent;
  const normalizedTitle = titleText?.replace(/\s+/g, ' ').trim();
  if (normalizedTitle) return normalizedTitle.slice(0, MAX_TITLE_LENGTH);

  const h1Text = doc.querySelector('h1')?.textContent;
  const normalizedH1 = h1Text?.replace(/\s+/g, ' ').trim();
  if (normalizedH1) return normalizedH1.slice(0, MAX_TITLE_LENGTH);

  return '';
}

async function readSourceAsHtml(
  source: ImportSourcePayload
): Promise<{ text: string; fileName?: string }> {
  if (source.kind === 'html') {
    return { text: source.text, fileName: source.fileName };
  }
  if (source.kind === 'file') {
    const text = await source.file.text();
    return { text, fileName: source.file.name };
  }
  throw new Error(
    `MiniApp import only accepts HTML files. Got source kind: ${source.kind}.`
  );
}

export async function parseMiniAppImport(
  source: ImportSourcePayload
): Promise<ImportParseResult<MiniAppImportData>> {
  const { text, fileName } = await readSourceAsHtml(source);

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new Error('The selected file is empty.');
  }

  const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(trimmed);
  const warnings: string[] = [];
  if (!looksLikeHtml) {
    warnings.push(
      "That file doesn't look like HTML, but we'll try to run it anyway."
    );
  }

  const derivedTitle = titleFromHtml(trimmed) || titleFromFileName(fileName);

  const row: MiniAppImportRow = { title: derivedTitle, html: text };
  return { data: { rows: [row] }, warnings };
}

export function validateMiniAppImport(
  data: MiniAppImportData
): ImportValidationResult {
  if (data.rows.length === 0) {
    return {
      ok: false,
      errors: ['No importable app was found in the selected file.'],
    };
  }
  return { ok: true, errors: [] };
}

function renderMiniAppPreview(data: MiniAppImportData): React.ReactElement {
  return React.createElement(
    'div',
    { className: 'flex flex-col gap-2' },
    React.createElement(
      'p',
      { className: 'text-sm font-bold text-slate-700' },
      `${data.rows.length} ${data.rows.length === 1 ? 'app' : 'apps'} ready to import`
    ),
    React.createElement(
      'ul',
      { className: 'flex flex-col gap-1.5' },
      ...data.rows.map((row, idx) =>
        React.createElement(
          'li',
          {
            key: `miniapp-import-${idx}`,
            className:
              'flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700',
          },
          React.createElement(
            'span',
            {
              className:
                'shrink-0 rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-indigo-600 border border-indigo-100',
            },
            'HTML'
          ),
          React.createElement(
            'span',
            { className: 'truncate font-medium' },
            row.title
          ),
          React.createElement(
            'span',
            { className: 'ml-auto shrink-0 text-xs font-mono text-slate-400' },
            `${(row.html.length / 1024).toFixed(1)} KB`
          )
        )
      )
    )
  );
}

export function createMiniAppImportAdapter(
  userId: string,
  storeHtml: (app: MiniAppItem) => Promise<MiniAppItem> = (app) =>
    Promise.resolve(app)
): ImportAdapter<MiniAppImportData> {
  return {
    widgetLabel: 'Mini App',
    supportedSources: ['html'],
    parse: parseMiniAppImport,
    validate: validateMiniAppImport,
    renderPreview: renderMiniAppPreview,
    suggestTitle(data) {
      if (data.rows.length !== 1) return undefined;
      return data.rows[0]?.title;
    },
    async save(data, title) {
      if (!userId) throw new Error('Not authenticated');
      if (data.rows.length === 0) return;

      const appsRef = collection(db, 'users', userId, 'miniapps');
      const batch = writeBatch(db);
      const total = data.rows.length;
      const baseOrder = -Date.now();

      const apps: MiniAppItem[] = [];
      for (const [index, row] of data.rows.entries()) {
        const id = crypto.randomUUID();
        const resolvedTitle =
          total === 1 && title && title.trim()
            ? title.trim().slice(0, MAX_TITLE_LENGTH)
            : row.title;
        const appData: MiniAppItem = {
          id,
          title: resolvedTitle,
          html: row.html,
          createdAt: Date.now(),
          order: baseOrder - (total - 1 - index),
        };
        apps.push(await storeHtml(stampSubmitCheck(appData)));
      }
      for (const app of apps) batch.set(doc(appsRef, app.id), app);

      await batch.commit();
    },
  };
}
