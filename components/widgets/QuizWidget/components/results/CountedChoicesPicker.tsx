import React, { useCallback, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { CellPopover } from '@/components/admin/Organization/components/primitives';
import { tourFieldAttr } from '@/config/tourAnchors';
import { plainPromptText } from '@/utils/promptMath';
import { questionRef } from '@/utils/quizPartGroups';

const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const MENU_ROW = '[role^="menuitem"]:not(:disabled)';
const SMALL_ICON = {
  width: 'min(12px, 3.8cqmin)',
  height: 'min(12px, 3.8cqmin)',
} as const;

export interface CountedChoiceOption {
  questionId: string;
  number: number;
  partLabel?: string;
  text: string;
}

export const CountedChoicesPicker: React.FC<{
  sectionId: string;
  sectionTitle: string;
  count: number;
  options: CountedChoiceOption[];
  counted: readonly string[];
  teacherPicked: boolean;
  onSave: (picked: string[] | null) => Promise<void>;
}> = ({
  sectionId,
  sectionTitle,
  count,
  options,
  counted,
  teacherPicked,
  onSave,
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const focusOnOpen = useCallback((node: HTMLDivElement | null) => {
    menuRef.current = node;
    node?.querySelector<HTMLElement>(MENU_ROW)?.focus();
  }, []);
  const picked = draft ?? [...counted];
  const label = `${sectionTitle || 'Section'}: answered ${options.length}, ${count} count`;
  const numbers = options
    .filter((o) => counted.includes(o.questionId))
    .map((o) => questionRef(o.number, o.partLabel))
    .join(', ');

  const save = async (next: string[] | null) => {
    setSaving(true);
    try {
      await onSave(next);
      setDraft(null);
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (menuRef.current?.contains(document.activeElement)) ref.current?.focus();
    setOpen(false);
    setDraft(null);
  };

  const moveFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      close();
      return;
    }
    const rows = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(MENU_ROW)
    );
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = {
      ArrowDown: (at + 1) % rows.length,
      ArrowUp: at <= 0 ? rows.length - 1 : at - 1,
      Home: 0,
      End: rows.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    rows[to]?.focus();
  };

  const toggle = (id: string) => {
    if (saving) return;
    const on = picked.includes(id);
    if (!on && picked.length >= count) return;
    const next = on ? picked.filter((x) => x !== id) : [...picked, id];
    setDraft(next);
    const same =
      next.length === counted.length && next.every((x) => counted.includes(x));
    if (next.length === count && !same) void save(next);
    else if (same) setDraft(null);
  };

  return (
    <div
      className="flex flex-wrap items-center font-sans text-brand-gray-dark"
      style={{ ...SMALL_TEXT, gap: 'min(6px, 1.5cqmin)' }}
    >
      <span className="font-semibold">{label}</span>
      <button
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Answers that count in ${sectionTitle || 'this section'}`}
        aria-disabled={saving || undefined}
        onClick={() => {
          if (!saving) setOpen((o) => !o);
        }}
        {...tourFieldAttr('quiz-results.counted-answers', 'quiz', sectionId)}
        className="touch-target-expand relative inline-flex items-center rounded-md border border-brand-gray-lighter bg-white font-semibold text-brand-gray-darkest hover:border-brand-blue-light aria-disabled:opacity-60"
        style={{
          ...SMALL_TEXT,
          gap: 'min(4px, 1cqmin)',
          padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
        }}
      >
        {numbers}
        <ChevronDown aria-hidden style={SMALL_ICON} />
      </button>
      <CellPopover
        open={open}
        onClose={close}
        anchorRef={ref}
        className="max-h-[300px] overflow-y-auto"
      >
        <div
          ref={focusOnOpen}
          role="menu"
          tabIndex={-1}
          onKeyDown={moveFocus}
          aria-label={`Pick ${count} to count`}
        >
          <p className="px-2.5 pt-1 pb-1.5 text-xs font-semibold text-slate-500">
            Pick {count} to count
          </p>
          {options.map((o) => {
            const on = picked.includes(o.questionId);
            const full = !on && picked.length >= count;
            return (
              <button /* no-tour-anchor: per-student menu row, depends on live answers */
                key={o.questionId}
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                disabled={full}
                aria-disabled={saving || undefined}
                onClick={() => toggle(o.questionId)}
                className={`flex w-full max-w-[320px] items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-slate-50 focus:bg-slate-50 focus:outline-hidden focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-blue-primary disabled:opacity-50 aria-disabled:opacity-50 ${on ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
              >
                <span className="w-4 shrink-0 text-brand-blue-primary">
                  {on && <Check size={16} aria-hidden />}
                </span>
                <span className="shrink-0 tabular-nums">
                  {questionRef(o.number, o.partLabel)}
                </span>
                <span className="flex-1 truncate font-normal text-slate-600">
                  {plainPromptText(o.text)}
                </span>
              </button>
            );
          })}
          {teacherPicked && (
            <button /* no-tour-anchor: only after a teacher has changed the pick */
              type="button"
              role="menuitem"
              disabled={saving}
              onClick={() => {
                close();
                void save(null);
              }}
              className="mt-1 w-full border-t border-slate-100 px-2.5 pt-2 pb-1 text-left text-sm font-semibold text-brand-blue-primary hover:underline"
            >
              Use the first {count}
            </button>
          )}
        </div>
      </CellPopover>
    </div>
  );
};
