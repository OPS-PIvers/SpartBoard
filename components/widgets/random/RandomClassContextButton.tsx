import React, { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Target, ChevronDown, UserX, Filter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { Z_INDEX } from '@/config/zIndex';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import type { ClassRoster } from '@/types';
import { getLocalIsoDate } from '@/utils/localDate';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import { RosterGroupMenuItems } from '@/components/common/RosterGroupMenuItems';
import {
  anyRosterHasGroups,
  countRosterGroupMembers,
} from '@/utils/rosterGroups';
import { SectionLabel } from '@/components/common/SectionLabel';

interface RandomClassContextButtonProps {
  roster: ClassRoster | null | undefined;
  rosterMode: 'class' | 'custom' | undefined;
  onOpenAbsentModal: () => void;
  widgetId?: string;
  poolGroupId?: string | null;
  onSelectPoolGroup?: (groupId: string | null) => void;
  onSelectClass: (rosterId: string, groupId: string | null) => void;
}

export const RandomClassContextButton: React.FC<
  RandomClassContextButtonProps
> = ({
  roster,
  rosterMode,
  onOpenAbsentModal,
  widgetId,
  poolGroupId = null,
  onSelectPoolGroup,
  onSelectClass,
}) => {
  const { t } = useTranslation();
  const { rosters } = useDashboard();
  const pickClass = onSelectClass;

  const anchorRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  const today = getLocalIsoDate();
  const absentCount =
    rosterMode === 'class' && roster?.absent?.date === today
      ? (roster.absent.studentIds?.length ?? 0)
      : 0;

  const canSwitchClass = rosters.length > 1;
  const canMarkAbsent =
    rosterMode === 'class' && !!roster && roster.students.length > 0;
  const groupSelectable =
    onSelectPoolGroup !== undefined &&
    rosterMode === 'class' &&
    anyRosterHasGroups(rosters);
  const poolSize =
    groupSelectable && poolGroupId && roster
      ? countRosterGroupMembers(roster, poolGroupId)
      : null;
  const interactive = canSwitchClass || canMarkAbsent || groupSelectable;

  const openMenu = useCallback(() => {
    if (!anchorRef.current) return;
    setAnchorRect(anchorRef.current.getBoundingClientRect());
    setOpen(true);
  }, []);

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      closeMenu();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isEscapeFromWidgetInput(event)) return;
      event.stopPropagation();
      closeMenu();
    };
    let animationFrameId = 0;
    const handleReposition = () => {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = requestAnimationFrame(() => {
        if (anchorRef.current) {
          setAnchorRect(anchorRef.current.getBoundingClientRect());
        }
      });
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      cancelAnimationFrame(animationFrameId);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, closeMenu]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      const items = popoverRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitemradio"], [role="menuitem"]'
      );
      if (items && items.length > 0) {
        const list = Array.from(items);
        const activeIdx = list.findIndex(
          (item) => item.getAttribute('aria-checked') === 'true'
        );
        list[activeIdx >= 0 ? activeIdx : 0].focus();
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      anchorRef.current?.focus();
    }
  }, [open]);

  const handleMenuKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const items = popoverRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"], [role="menuitem"]'
      );
      if (!items || items.length === 0) return;
      const list = Array.from(items);
      const currentIdx = list.indexOf(
        document.activeElement as HTMLButtonElement
      );
      let nextIdx = -1;
      if (event.key === 'ArrowDown') {
        nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % list.length;
      } else if (event.key === 'ArrowUp') {
        nextIdx = currentIdx <= 0 ? list.length - 1 : currentIdx - 1;
      } else if (event.key === 'Home') {
        nextIdx = 0;
      } else if (event.key === 'End') {
        nextIdx = list.length - 1;
      }
      if (nextIdx >= 0) {
        event.preventDefault();
        list[nextIdx].focus();
      }
    },
    []
  );

  if (open && (!roster || !interactive)) {
    setOpen(false);
  }

  if (!roster) return null;

  const poolLabel =
    poolSize === null
      ? ''
      : ` ${t('widgets.random.classContext.poolAria', {
          defaultValue: 'Drawing from a group of {{count}}.',
          count: poolSize,
        })}`;
  const triggerLabel =
    rosterMode === 'class'
      ? t('widgets.random.classContext.triggerAriaWithAbsent', {
          defaultValue:
            'Active class: {{name}}. {{count}} students marked absent today.',
          name: roster.name,
          count: absentCount,
        }) + poolLabel
      : t('widgets.random.classContext.triggerAria', {
          defaultValue: 'Active class: {{name}}',
          name: roster.name,
        });

  const buttonClass =
    'relative flex items-center justify-center rounded-xl bg-white border border-slate-200 transition-colors';
  const buttonStyle: React.CSSProperties = {
    gap: 'clamp(6px, 1.5cqmin, 10px)',
    padding:
      'clamp(min(6px, 3cqmin), 1.5cqmin, 10px) clamp(min(10px, 5cqmin), 2.5cqmin, 18px)',
    minHeight: 'clamp(32px, 8cqmin, 48px)',
    minWidth: 'clamp(32px, 8cqmin, 48px)',
  };
  const iconStyle: React.CSSProperties = {
    width: 'clamp(14px, 4cqmin, 22px)',
    height: 'clamp(14px, 4cqmin, 22px)',
  };

  const chipBody = (
    <>
      {poolSize === null ? (
        <Target
          className="text-brand-blue-primary shrink-0"
          style={iconStyle}
        />
      ) : (
        <Filter
          className="text-brand-blue-primary shrink-0"
          style={iconStyle}
        />
      )}
      <SectionLabel
        as="span"
        size="inherit"
        weight="black"
        tone="brand"
        block={false}
        className="hidden @min-[280px]:inline whitespace-nowrap"
        style={{
          fontSize:
            'calc(clamp(min(13px, 10cqmin), 3.5cqmin, 18px) * var(--widget-text-scale, 1))',
        }}
        aria-hidden="true"
      >
        {t('widgets.random.classContext.label', { defaultValue: 'Classes' })}
      </SectionLabel>
      {canMarkAbsent && absentCount > 0 && (
        <span
          className="absolute font-black bg-red-500 text-white rounded-full leading-none tabular-nums shrink-0 pointer-events-none"
          style={{
            top: 'clamp(-3px, -0.6cqmin, -2px)',
            right: 'clamp(-3px, -0.6cqmin, -2px)',
            fontSize:
              'calc(clamp(9px, 3cqmin, 12px) * var(--widget-text-scale, 1))',
            padding: 'clamp(2px, 0.6cqmin, 3px) clamp(5px, 1.6cqmin, 8px)',
          }}
          aria-hidden="true"
        >
          {absentCount}
        </span>
      )}
    </>
  );

  if (!interactive) {
    return (
      <div
        className={buttonClass}
        style={buttonStyle}
        role="img"
        aria-label={triggerLabel}
      >
        {chipBody}
        <span className="sr-only">{triggerLabel}</span>
      </div>
    );
  }

  const POPOVER_MAX_WIDTH = 280;
  const POPOVER_VIEWPORT_MARGIN = 8;
  const popoverStyle: React.CSSProperties | null = anchorRect
    ? {
        position: 'fixed',
        top: anchorRect.bottom + 6,
        left: Math.max(
          POPOVER_VIEWPORT_MARGIN,
          Math.min(
            anchorRect.left,
            window.innerWidth - POPOVER_MAX_WIDTH - POPOVER_VIEWPORT_MARGIN
          )
        ),
        zIndex: Z_INDEX.popover,
      }
    : null;

  return (
    <>
      <button
        ref={anchorRef}
        {...tourAttr('random.class-context', widgetId)}
        type="button"
        onClick={() => (open ? closeMenu() : openMenu())}
        className={`${buttonClass} hover:bg-slate-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-blue-primary focus-visible:outline-offset-2`}
        style={buttonStyle}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
      >
        {chipBody}
      </button>

      {open &&
        popoverStyle &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            aria-label={t('widgets.random.classContext.menuAria', {
              defaultValue: 'Class context for Randomizer',
            })}
            onKeyDown={handleMenuKeyDown}
            style={popoverStyle}
            className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-150 min-w-[220px] max-w-[280px] bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden"
          >
            <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
              <Target className="w-4 h-4 text-brand-blue-primary shrink-0" />
              <span className="text-sm font-black text-brand-blue-primary tracking-wide truncate">
                {roster.name}
              </span>
              {canSwitchClass && (
                <ChevronDown
                  className="ml-auto w-3.5 h-3.5 text-slate-400 shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>
            {(canSwitchClass || groupSelectable) && (
              <div className="border-b border-slate-200">
                <div className="px-3 pt-2 pb-1">
                  <SectionLabel
                    as="span"
                    size="micro"
                    weight="black"
                    tone="faint"
                    block={false}
                  >
                    {groupSelectable
                      ? t('widgets.random.classContext.poolHeading', {
                          defaultValue: 'Draw from',
                        })
                      : t('widgets.random.classContext.switchHeading', {
                          defaultValue: 'Switch class',
                        })}
                  </SectionLabel>
                </div>
                <div className="max-h-48 overflow-y-auto pb-1">
                  {rosters.map((r) => {
                    const isActive = r.id === roster.id;
                    const isWholeClass =
                      isActive && (!groupSelectable || poolGroupId === null);
                    return (
                      <React.Fragment key={r.id}>
                        <button
                          type="button"
                          role="menuitemradio"
                          {...tourTypeAttr('random.class-option', 'random')}
                          aria-checked={isWholeClass}
                          onClick={() => {
                            pickClass(r.id, null);
                            closeMenu();
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-left transition-colors ${
                            isWholeClass
                              ? 'bg-brand-blue-lighter text-brand-blue-primary'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span
                            className={`text-sm truncate ${isWholeClass ? 'font-black' : 'font-semibold'}`}
                          >
                            {r.name}
                          </span>
                          <span
                            className={`text-[10px] font-bold tabular-nums ml-2 px-2 py-0.5 rounded-full shrink-0 ${
                              isWholeClass
                                ? 'bg-white text-brand-blue-primary border border-brand-blue-light'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {r.studentCount}
                          </span>
                        </button>
                        {groupSelectable && (
                          <RosterGroupMenuItems
                            roster={r}
                            anchor={(groupId) =>
                              tourFieldAttr(
                                'random.class-group',
                                'random',
                                groupId
                              )
                            }
                            selectedGroupId={isActive ? poolGroupId : null}
                            onSelect={(groupId) => {
                              pickClass(r.id, groupId);
                              closeMenu();
                            }}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            )}
            {canMarkAbsent && (
              <button
                type="button"
                role="menuitem"
                {...tourAttr('random.mark-absent')}
                onClick={() => {
                  closeMenu();
                  onOpenAbsentModal();
                }}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <UserX className="w-4 h-4 text-slate-500 shrink-0" />
                  <span className="text-sm font-semibold truncate">
                    {t('widgets.random.classContext.markAbsentAction', {
                      defaultValue: 'Mark absent students',
                    })}
                  </span>
                </span>
                {absentCount > 0 && (
                  <span className="text-[10px] font-black bg-red-500 text-white rounded-full leading-none tabular-nums shrink-0 px-2 py-0.5">
                    {absentCount}
                  </span>
                )}
              </button>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
