import React, { RefObject } from 'react';
import {
  Upload,
  Book,
  Trash2,
  FileText,
  Share2,
  Pencil,
  LayoutGrid,
  List,
} from 'lucide-react';
import { NotebookItem } from '@/types';
import { getButtonAccessibilityProps } from '@/utils/accessibility';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { PAGE_SOURCE_ACCEPT } from '@/utils/import/pageImages';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface LibraryProps {
  notebooks: NotebookItem[];
  isImporting: boolean;
  handleImport: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleSelect: (id: string) => void;
  handleDelete: (e: React.MouseEvent, id: string) => Promise<void>;
  handleRename: (e: React.MouseEvent, id: string) => void;
  handleShare: (e: React.MouseEvent, id: string) => void;
  displayMode: 'cards' | 'list';
  onChangeDisplayMode: (mode: 'cards' | 'list') => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  /** True when PDFs and PowerPoint decks can be imported too. */
  acceptsSlides?: boolean;
}

export const Library: React.FC<LibraryProps> = ({
  notebooks,
  isImporting,
  handleImport,
  handleSelect,
  handleDelete,
  handleRename,
  handleShare,
  displayMode,
  onChangeDisplayMode,
  fileInputRef,
  acceptsSlides = false,
}) => {
  return (
    <WidgetLayout
      padding="p-0"
      header={
        <div
          className="flex items-center justify-between shrink-0"
          style={{ padding: 'min(20px, 4cqmin)' }}
        >
          <SectionLabel
            as="h2"
            size="inherit"
            weight="black"
            tone="strong"
            block={false}
            className="flex items-center"
            style={{
              fontSize:
                'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
              gap: 'min(8px, 2cqmin)',
            }}
          >
            <Book
              className="text-indigo-500"
              style={{
                width: 'min(20px, 5cqmin)',
                height: 'min(20px, 5cqmin)',
              }}
            />{' '}
            Notebooks
          </SectionLabel>
          <div
            className="flex items-center"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            {notebooks.length > 0 && (
              <div
                className="flex items-center bg-slate-100 rounded-xl"
                style={{
                  padding: 'min(2px, 0.5cqmin)',
                  gap: 'min(2px, 0.5cqmin)',
                }}
                role="group"
                aria-label="Library view"
              >
                <button
                  onClick={() => onChangeDisplayMode('cards')}
                  {...tourFieldAttr(
                    'smart-notebook.view-mode',
                    'smartNotebook',
                    'cards'
                  )}
                  aria-pressed={displayMode === 'cards'}
                  aria-label="Card view"
                  title="Card view"
                  className={`rounded-lg transition-all ${
                    displayMode === 'cards'
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-400 hover:text-slate-600'
                  }`}
                  style={{ padding: 'min(6px, 1.5cqmin)' }}
                >
                  <LayoutGrid
                    style={{
                      width: 'min(16px, 4cqmin)',
                      height: 'min(16px, 4cqmin)',
                    }}
                  />
                </button>
                <button
                  onClick={() => onChangeDisplayMode('list')}
                  {...tourFieldAttr(
                    'smart-notebook.view-mode',
                    'smartNotebook',
                    'list'
                  )}
                  aria-pressed={displayMode === 'list'}
                  aria-label="List view"
                  title="List view"
                  className={`rounded-lg transition-all ${
                    displayMode === 'list'
                      ? 'bg-white text-indigo-600 shadow-xs'
                      : 'text-slate-400 hover:text-slate-600'
                  }`}
                  style={{ padding: 'min(6px, 1.5cqmin)' }}
                >
                  <List
                    style={{
                      width: 'min(16px, 4cqmin)',
                      height: 'min(16px, 4cqmin)',
                    }}
                  />
                </button>
              </div>
            )}
            <button
              onClick={() => fileInputRef.current?.click()}
              {...tourTypeAttr('smart-notebook.import', 'smartNotebook')}
              disabled={isImporting}
              className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-black uppercase tracking-widest flex items-center shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50 active:scale-95"
              style={{
                padding: 'min(8px, 2cqmin) min(16px, 3.5cqmin)',
                fontSize:
                  'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                gap: 'min(8px, 2cqmin)',
              }}
            >
              {isImporting ? (
                <Spinner
                  size="ml"
                  style={{
                    width: 'min(16px, 4cqmin)',
                    height: 'min(16px, 4cqmin)',
                  }}
                />
              ) : (
                <Upload
                  style={{
                    width: 'min(16px, 4cqmin)',
                    height: 'min(16px, 4cqmin)',
                  }}
                />
              )}
              Import
            </button>
            {/* no-tour-anchor: hidden file input; the Import button opens it */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImport}
              accept={
                acceptsSlides
                  ? `.notebook,.spartnb,.olf,${PAGE_SOURCE_ACCEPT}`
                  : '.notebook,.spartnb,.olf'
              }
              className="hidden"
            />
          </div>
        </div>
      }
      content={
        <div
          className="flex-1 w-full h-full overflow-y-auto custom-scrollbar bg-slate-50/30"
          style={{ padding: 'min(20px, 4cqmin)' }}
        >
          {notebooks.length === 0 ? (
            <div
              className="h-full flex flex-col items-center justify-center text-slate-400"
              style={{
                gap: 'min(16px, 3.5cqmin)',
                paddingTop: 'min(48px, 10cqmin)',
                paddingBottom: 'min(48px, 10cqmin)',
              }}
            >
              <div
                className="bg-white rounded-3xl border border-slate-200 shadow-xs"
                style={{ padding: 'min(24px, 5cqmin)' }}
              >
                <FileText
                  className="opacity-30"
                  style={{
                    width: 'min(40px, 10cqmin)',
                    height: 'min(40px, 10cqmin)',
                  }}
                />
              </div>
              <div className="text-center">
                <SectionLabel
                  as="p"
                  size="inherit"
                  weight="black"
                  tone="inherit"
                  space="none"
                  style={{
                    fontSize:
                      'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(4px, 1cqmin)',
                  }}
                >
                  Library is empty
                </SectionLabel>
                <p
                  className="font-bold uppercase tracking-tighter opacity-60"
                  style={{
                    fontSize:
                      'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {acceptsSlides
                    ? 'Import a .notebook or .spartnb file, a PDF or a PowerPoint to begin.'
                    : 'Import a .notebook or .spartnb file to begin.'}
                </p>
              </div>
            </div>
          ) : displayMode === 'list' ? (
            <div className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
              {notebooks.map((notebook) => {
                const firstPageUrl = notebook.pageUrls?.[0];

                return (
                  <div
                    key={notebook.id}
                    {...getButtonAccessibilityProps(() =>
                      handleSelect(notebook.id)
                    )}
                    {...tourTypeAttr('smart-notebook.open', 'smartNotebook')}
                    className="group flex items-center bg-white rounded-xl overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-500 transition-all border border-slate-200 shadow-xs"
                    style={{
                      gap: 'min(12px, 3cqmin)',
                      padding: 'min(8px, 2cqmin)',
                    }}
                  >
                    <div
                      className="shrink-0 rounded-lg overflow-hidden bg-slate-50"
                      style={{
                        width: 'min(56px, 14cqmin)',
                        height: 'min(42px, 10.5cqmin)',
                      }}
                    >
                      {firstPageUrl ? (
                        <img
                          src={firstPageUrl}
                          className="w-full h-full object-cover"
                          alt={notebook.title}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-300">
                          <FileText
                            style={{
                              width: 'min(20px, 5cqmin)',
                              height: 'min(20px, 5cqmin)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p
                        className="font-black text-slate-700 uppercase tracking-tight truncate"
                        style={{
                          fontSize:
                            'calc(min(13px, 3.2cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {notebook.title}
                      </p>
                      <SectionLabel
                        as="p"
                        size="inherit"
                        tone="faint"
                        space="none"
                        style={{
                          fontSize:
                            'calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {notebook.pageUrls.length} pages
                      </SectionLabel>
                    </div>
                    <div
                      className="flex items-center shrink-0"
                      style={{ gap: 'min(4px, 1cqmin)' }}
                    >
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.rename-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleRename(e, notebook.id)}
                        aria-label="Rename notebook"
                        title="Rename notebook"
                        className="text-slate-400 rounded-lg hover:bg-slate-100 hover:text-slate-700 transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Pencil
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.share-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleShare(e, notebook.id)}
                        aria-label="Share notebook"
                        title="Share notebook"
                        className="text-slate-400 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Share2
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.delete-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleDelete(e, notebook.id)}
                        aria-label="Delete notebook"
                        title="Delete notebook"
                        className="text-slate-400 rounded-lg hover:bg-red-50 hover:text-red-500 transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Trash2
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="grid grid-cols-2"
              style={{ gap: 'min(16px, 3.5cqmin)' }}
            >
              {notebooks.map((notebook) => {
                const firstPageUrl = notebook.pageUrls?.[0];

                return (
                  <div
                    key={notebook.id}
                    {...getButtonAccessibilityProps(() =>
                      handleSelect(notebook.id)
                    )}
                    {...tourTypeAttr('smart-notebook.open', 'smartNotebook')}
                    className="group relative aspect-4/3 bg-white rounded-2xl overflow-hidden cursor-pointer hover:ring-2 hover:ring-indigo-500 transition-all border border-slate-200 shadow-xs"
                  >
                    {firstPageUrl ? (
                      <img
                        src={firstPageUrl}
                        className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                        alt={notebook.title}
                      />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center bg-slate-50 text-slate-300 font-black uppercase tracking-widest"
                        style={{
                          fontSize:
                            'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        No Preview
                      </div>
                    )}
                    <div
                      className="absolute inset-x-0 bottom-0 bg-linear-to-t from-slate-900/90 to-transparent"
                      style={{
                        padding:
                          'min(40px, 8cqmin) min(16px, 4cqmin) min(16px, 4cqmin)',
                      }}
                    >
                      <p
                        className="text-white font-black uppercase tracking-tight truncate"
                        style={{
                          fontSize:
                            'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {notebook.title}
                      </p>
                      <SectionLabel
                        as="p"
                        size="inherit"
                        tone="onDark"
                        space="none"
                        style={{
                          fontSize:
                            'calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1))',
                          marginTop: 'min(2px, 0.5cqmin)',
                        }}
                      >
                        {notebook.pageUrls.length} pages
                      </SectionLabel>
                    </div>
                    <div
                      className="absolute flex items-center opacity-0 group-hover:opacity-100 transition-all scale-75 group-hover:scale-100"
                      style={{
                        top: 'min(8px, 2cqmin)',
                        right: 'min(8px, 2cqmin)',
                        gap: 'min(6px, 1.5cqmin)',
                      }}
                    >
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.rename-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleRename(e, notebook.id)}
                        aria-label="Rename notebook"
                        title="Rename notebook"
                        className="bg-white/90 text-slate-600 rounded-xl hover:bg-slate-700 hover:text-white shadow-xl transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Pencil
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.share-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleShare(e, notebook.id)}
                        aria-label="Share notebook"
                        title="Share notebook"
                        className="bg-white/90 text-indigo-600 rounded-xl hover:bg-indigo-600 hover:text-white shadow-xl transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Share2
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                      <button
                        {...tourTypeAttr(
                          'smart-notebook.delete-notebook',
                          'smartNotebook'
                        )}
                        onClick={(e) => handleDelete(e, notebook.id)}
                        aria-label="Delete notebook"
                        title="Delete notebook"
                        className="bg-white/90 text-red-500 rounded-xl hover:bg-red-500 hover:text-white shadow-xl transition-all"
                        style={{ padding: 'min(8px, 2cqmin)' }}
                      >
                        <Trash2
                          style={{
                            width: 'min(16px, 4cqmin)',
                            height: 'min(16px, 4cqmin)',
                          }}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      }
    />
  );
};
