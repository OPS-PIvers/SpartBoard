// The one Import for rubrics, in the rubric editor and on the Library page: CSV, a share link, or a file the AI reads.
import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import type { Rubric } from '@/types';
import { ImportWizard } from '@/components/common/library/importer';
import type { ImportAdapter } from '@/components/common/library/types';
import {
  RUBRIC_TEMPLATE_CSV,
  RUBRIC_TEMPLATE_SHEET_URL,
} from '@/config/rubricTemplate';
import { readSharedRubric } from '@/hooks/readSharedRubric';
import type { RubricAiImport } from '@/hooks/useRubricAiImport';
import { parseRubricCsv } from '@/utils/rubricCsv';
import { parseLibraryShareLink } from '@/utils/shareRoutes';
import {
  RUBRIC_FILE_ACCEPT,
  readRubricWithAi,
} from '@/utils/import/rubricRead';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';

/** A bare share id, or the id from a pasted rubric share link. */
const rubricShareIdFrom = (input: string): string => {
  const trimmed = input.trim();
  const link = parseLibraryShareLink(trimmed);
  if (link) return link.shareId;
  const segments = trimmed.split(/[?#]/)[0].split('/').filter(Boolean);
  return segments[segments.length - 1] ?? '';
};

const AI_NOTE =
  'Reading a PDF, Word file or picture with AI counts toward your daily AI limit.';
const AI_OFF_NOTE =
  'Importing a PDF, Word file or picture is off. Turn on Rubric with AI in Admin Settings under Import anything.';

const downloadTemplate = () => {
  const url = URL.createObjectURL(
    new Blob([RUBRIC_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'rubric-template.csv';
  a.click();
  URL.revokeObjectURL(url);
};

const withoutStamps = (r: Rubric): RubricFromSend['rubric'] => {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = r;
  return rest;
};

interface RubricImportWizardProps {
  isOpen: boolean;
  onClose: () => void;
  ai: RubricAiImport;
  /** The read rubric, for the host's own rubric review. */
  onRead: (read: RubricFromSend) => void;
  /** Replaces the shared-rubric read, for the dev page. */
  readShared?: (shareId: string) => Promise<Rubric>;
}

export const RubricImportWizard: React.FC<RubricImportWizardProps> = ({
  isOpen,
  onClose,
  ai,
  onRead,
  readShared = readSharedRubric,
}) => {
  const adapter = useMemo<ImportAdapter<RubricFromSend>>(
    () => ({
      widgetLabel: 'Rubric',
      supportedSources: ['csv', 'link'],
      ...(ai.available
        ? {
            extraUpload: {
              accept: RUBRIC_FILE_ACCEPT,
              hint: 'PDF, Word or picture',
            },
            sourceNote: AI_NOTE,
          }
        : ai.switchOff
          ? { sourceNote: AI_OFF_NOTE }
          : {}),
      linkSource: {
        label: 'Share link',
        placeholder: 'Paste a rubric share link or code',
      },
      templateHelper: {
        createTemplate: () =>
          Promise.resolve({ url: RUBRIC_TEMPLATE_SHEET_URL }),
        instructions: (
          <div className="space-y-2">
            <p>One row per category, with 2 to 6 levels.</p>
            {/* no-tour-anchor: a download inside the format help, next to the anchored template buttons */}
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-blue-primary hover:text-brand-blue-primary"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Download template CSV
            </button>
          </div>
        ),
      },
      parse: async (source) => {
        if (source.kind === 'csv') {
          const result = parseRubricCsv(source.text);
          if (!result.rubric) {
            const first = result.errors[0];
            throw new Error(
              first
                ? `Line ${first.line}: ${first.reason}`
                : 'Couldn’t read that file.'
            );
          }
          const rubric = result.rubric;
          return {
            data: {
              rubric: { ...rubric, title: rubric.title?.trim() ?? '' },
              warnings: result.warnings.map(
                (w) => `Line ${w.line}: ${w.reason}`
              ),
            },
            warnings: [],
          };
        }
        if (source.kind === 'link') {
          const shareId = rubricShareIdFrom(source.text);
          try {
            if (!shareId) throw new Error('No share id');
            const rubric = await readShared(shareId);
            return {
              data: { rubric: withoutStamps(rubric), warnings: [] },
              warnings: [],
            };
          } catch {
            throw new Error('Couldn’t import that rubric. Check the link.');
          }
        }
        if (source.kind === 'file' && ai.available) {
          // An empty message closes nothing and shows no error.
          if (!(await ai.confirm())) throw new Error('');
          return {
            data: await readRubricWithAi({ file: source.file }),
            warnings: [],
          };
        }
        throw new Error('That file can’t be imported here.');
      },
      validate: () => ({ ok: true, errors: [] }),
      renderPreview: () => null,
      save: () => Promise.resolve(),
      handOff: (read) => onRead(read),
    }),
    [ai, onRead, readShared]
  );

  return (
    <ImportWizard<RubricFromSend>
      isOpen={isOpen}
      onClose={onClose}
      adapter={adapter}
    />
  );
};
