import React, {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useSubShareHost } from '@/context/SubShareHostContextValue';
import {
  WidgetData,
  LunchCountConfig,
  LunchCountGlobalConfig,
  LunchMenuItem,
  DEFAULT_GLOBAL_STYLE,
} from '@/types';
import { Button } from '@/components/common/Button';
import { ActiveClassChip } from '@/components/common/ActiveClassChip';
import { useRosterGroupsGate } from '@/hooks/useRosterGroupsGate';
import { useWidgetRoster } from '@/components/common/useWidgetRoster';
import { rosterGroupMemberIds } from '@/utils/rosterGroups';
import { Modal } from '@/components/common/Modal';
import { RefreshCw, Undo2, CheckCircle2, Box, Users, X } from 'lucide-react';
import { SubmitReportModal } from './SubmitReportModal';
import { MissingInfoModal } from './MissingInfoModal';
import type { LunchInfo } from './MissingInfoModal';
import { useNutrislice } from './useNutrislice';
import { DragChip } from './components/DragChip';
import { useMultiDrag } from './useMultiDrag';
import {
  getCentralDayKey,
  hasSubmittedToday,
  reportClassKey,
  submittedClassKey,
  sentDetailsToday,
  submittedMarker,
  sheetRowKey,
} from './redesign/lunchCountFormat';
import { useSentDetails } from './useSentDetails';
import { logError } from '@/utils/logError';
import { toLunchCountSchoolSite } from '@/config/buildings';

import { WidgetLayout } from '../WidgetLayout';
import { hexToRgba } from '@/utils/styles';
import { tourAttr } from '@/config/tourAnchors';
import { applyAssignment } from './applyAssignment';

const PEEK_AUTO_DISMISS_MS = 4000;

/**
 * Format a grade value into the spreadsheet label used in column B.
 *   Schumann: K → K, 1 → GR1, 2 → GR2, MAC → MAC
 *   Intermediate: 3 → GR3, 4 → GR4, 5 → GR5
 */
function formatGradeLabel(grade: string): string {
  if (!grade) return '';
  if (grade === 'K' || grade === 'MAC') return grade;
  return `GR${grade}`;
}

/**
 * Format a display name to "F. Last" (first initial + last name).
 * e.g. "Jane Smith" → "J. Smith". Returns the cleaned name as-is for single-word names.
 */
function formatTeacherName(displayName: string): string {
  if (!displayName) return 'Staff';
  const name = displayName.trim();
  if (!name) return 'Staff';

  // Handle "Last, First" (e.g. "Smith, Jane")
  if (name.includes(',')) {
    const parts = name.split(',').map((s) => s.trim());
    if (parts.length >= 2) {
      const last = parts[0];
      const first = parts[1];
      if (first.length > 0) {
        return `${first[0].toUpperCase()}. ${last}`;
      }
    }
  }

  // Handle "First Last" or "First Middle Last"
  const parts = name.split(/\s+/);
  if (parts.length >= 2) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (first.length > 0) {
      return `${first[0].toUpperCase()}. ${last}`;
    }
  }

  return name;
}

/**
 * Format hour/minute strings into "H:MM" for display and submission.
 * Returns an empty string if hour is not set or falls outside 1-12.
 * Invalid minute values are silently clamped to 0.
 */
function formatLunchTime(hour: string, minute: string): string {
  if (!hour) return '';
  const parsedHour = Number(hour);
  if (!Number.isFinite(parsedHour) || parsedHour < 1 || parsedHour > 12) {
    return '';
  }
  const parsedMinute = Number(minute || '0');
  const safeMinute =
    Number.isFinite(parsedMinute) && parsedMinute >= 0 && parsedMinute < 60
      ? parsedMinute
      : 0;
  return `${String(parsedHour)}:${String(safeMinute).padStart(2, '0')}`;
}

/**
 * Build a Central Time (America/Chicago) timestamp string.
 * Falls back to the user's local time if the Intl API isn't available.
 */
function getCentralTimestamp(): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch (error) {
    console.warn(
      '[LunchCountWidget] Failed to format timestamp in America/Chicago timezone; falling back to local time. Timestamps may not be in Central Time.',
      error
    );
    return new Date().toLocaleString();
  }
}

interface MenuItemBlockProps {
  item: LunchMenuItem | undefined | null;
  sides?: LunchMenuItem[];
  onPeekItem: (item: LunchMenuItem) => void;
  nameTextClass: string;
  sidesTextClass: string;
  fallback: string;
}

/**
 * Renders the food header inside an elementary drop zone: optional thumbnail,
 * bold main name, and a dot-separated sides line. Each thumbnail and named side
 * is tappable to open a transient image overlay.
 */
const MenuItemBlock: React.FC<MenuItemBlockProps> = ({
  item,
  sides = [],
  onPeekItem,
  nameTextClass,
  sidesTextClass,
  fallback,
}) => {
  const name = item?.name ?? fallback;
  const imageUrl = item?.imageUrl;

  return (
    <div
      className="flex items-start"
      style={{ gap: 'min(8px, 2cqmin)', marginBottom: 'min(10px, 2cqmin)' }}
    >
      {imageUrl ? (
        // no-tour-anchor: one photo button per menu item row
        <button
          type="button"
          onClick={() => item && onPeekItem(item)}
          className="shrink-0 rounded-lg overflow-hidden bg-white/40 border border-white/60 shadow-xs transition-transform hover:scale-105 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
          style={{
            width: 'min(40px, 14cqmin)',
            height: 'min(40px, 14cqmin)',
          }}
          aria-label={`Show photo of ${name}`}
        >
          <img
            src={imageUrl}
            alt=""
            className="w-full h-full object-cover"
            loading="lazy"
          />
        </button>
      ) : null}
      <div className="flex-1 min-w-0">
        <div
          className={`font-black ${nameTextClass} leading-tight line-clamp-2`}
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {name}
        </div>
        {sides.length > 0 ? (
          <div
            className={`font-medium ${sidesTextClass} opacity-70 leading-tight line-clamp-2`}
            style={{
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
              marginTop: 'min(2px, 0.5cqmin)',
            }}
          >
            {sides.map((s, i) => (
              <React.Fragment key={`${s.name}-${i}`}>
                {i > 0 ? (
                  <span aria-hidden="true" style={{ margin: '0 0.4em' }}>
                    ·
                  </span>
                ) : null}
                {s.imageUrl ? (
                  // no-tour-anchor: one photo button per menu item row
                  <button
                    type="button"
                    onClick={() => onPeekItem(s)}
                    className="hover:underline focus:outline-hidden focus:underline cursor-pointer"
                    aria-label={`Show photo of ${s.name}`}
                  >
                    {s.name}
                  </button>
                ) : (
                  <span>{s.name}</span>
                )}
              </React.Fragment>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const LunchCountWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { t, i18n } = useTranslation();
  const { updateWidget, addToast, activeDashboard } = useDashboard();
  const widgetRoster = useWidgetRoster(widget, { stamp: true });
  const widgetClass = widgetRoster.roster ?? undefined;
  const { user, featurePermissions, selectedBuildings } = useAuth();
  // A substitute reports for the teacher whose board this is, not under their own name.
  const subShareHost = useSubShareHost();
  const reportName = subShareHost
    ? (subShareHost.teacherName ?? 'Staff')
    : (user?.displayName ?? 'Staff');
  const { config, loadSentDetails, isLoadingSentDetails } = useSentDetails(
    widget.id,
    widget.config as LunchCountConfig
  );
  const {
    cachedMenu = null,
    assignments = {},
    roster = [],
    rosterMode = 'class',
    schoolSite: savedSchoolSite = 'schumann-elementary',
    lunchTimeHour: savedLunchTimeHour = '',
    lunchTimeMinute: savedLunchTimeMinute = '',
    gradeLevel: savedGradeLevel = '',
    rosterPoolGroupId = null,
  } = config;
  // A sub's board can't save the prompt's values back to the widget, so the report reads them from here.
  const [pickedInfo, setPickedInfo] = useState<LunchInfo | null>(null);
  const lunchTimeHour = pickedInfo?.hour ?? savedLunchTimeHour;
  const lunchTimeMinute = pickedInfo?.minute ?? savedLunchTimeMinute;
  const gradeLevel = pickedInfo?.grade ?? savedGradeLevel;
  const schoolSite = pickedInfo?.schoolSite ?? savedSchoolSite;
  // With no profile building the school may be the Schumann fallback, so the missing-info prompt also asks for it (never on a sub's board).
  const askSchool =
    !subShareHost &&
    !selectedBuildings.some((id) => toLunchCountSchoolSite(id) !== null);
  const [isMissingInfoOpen, setIsMissingInfoOpen] = useState(false);
  const needsTime = !formatLunchTime(lunchTimeHour, lunchTimeMinute);
  const needsGrade = !formatGradeLabel(gradeLevel);
  const rosterGroupsEnabled = useRosterGroupsGate();

  // Resolve global lunch count settings from feature permissions
  const lunchGlobalConfig = useMemo((): LunchCountGlobalConfig => {
    const perm = featurePermissions.find((p) => p.widgetType === 'lunchCount');
    return perm?.config ?? {};
  }, [featurePermissions]);

  const { isSyncing, fetchNutrislice } = useNutrislice({
    widgetId: widget.id,
    config,
    updateWidget,
    addToast,
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [peekedItem, setPeekedItem] = useState<LunchMenuItem | null>(null);
  const peekTriggerRef = useRef<HTMLElement | null>(null);
  const peekCloseButtonRef = useRef<HTMLButtonElement | null>(null);

  const closePeek = useCallback(() => {
    setPeekedItem(null);
    // Restore focus to the element that opened the peek, on the next frame so
    // the Modal has unmounted from the portal first.
    const trigger = peekTriggerRef.current;
    peekTriggerRef.current = null;
    if (trigger) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }, []);

  // Auto-dismiss the food-image peek after a short timeout. Outside-click and
  // Esc are handled by the underlying Modal. The peek is local state only —
  // never written to widget.config, so nothing persists in Firestore or Drive.
  useEffect(() => {
    if (!peekedItem) return undefined;
    const timer = window.setTimeout(closePeek, PEEK_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [peekedItem, closePeek]);

  // When the peek opens, move focus to the close button so keyboard users
  // land inside the dialog rather than on the (now-covered) trigger.
  useEffect(() => {
    if (!peekedItem) return;
    const id = window.requestAnimationFrame(() => {
      peekCloseButtonRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [peekedItem]);

  const peekItem = useCallback((item: LunchMenuItem | undefined | null) => {
    if (!item?.imageUrl) return;
    const active = document.activeElement;
    peekTriggerRef.current = active instanceof HTMLElement ? active : null;
    setPeekedItem(item);
  }, []);

  // Tab-key trap for the peek modal. The modal exposes a single focusable
  // element (the close button); keep focus on it so Tab/Shift-Tab don't
  // escape behind the dialog.
  const handlePeekKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== 'Tab') return;
      event.preventDefault();
      peekCloseButtonRef.current?.focus();
    },
    []
  );

  // Each entry pairs a stable identity (`id`) with the display `name`.
  // `assignments` is keyed by `id` — class-roster students use their roster
  // `id` so two students who share a display name (e.g. two "Emma Smith"s)
  // get independent assignments instead of colliding on the same key.
  // Custom-list mode has no backing student record, so the typed name is the
  // only identity available there — meaning two identical custom-list entries
  // (e.g. two hand-typed "Emma"s) still collide on the same `id`, exactly as
  // they did before this fix. This is intentional: the legacy name-keyed
  // fallback in `groupedStudents` below therefore also stays load-bearing for
  // custom-list mode, not just for pre-fix roster dashboards — don't remove it
  // assuming every entry now has a unique id.
  const allRosterStudents = useMemo((): { id: string; name: string }[] => {
    if (rosterMode === 'custom') {
      return roster.map((name) => ({ id: name, name }));
    }
    const currentRoster = widgetClass;
    return (
      currentRoster?.students.map((s) => ({
        id: s.id,
        name: `${s.firstName} ${s.lastName}`.trim(),
      })) ?? []
    );
  }, [rosterMode, roster, widgetClass]);

  // Pool: a saved class group narrows who is shown and draggable. Assignments
  // for students it hides stay in `config.assignments` and return when the
  // pool widens. The cafeteria report deliberately keeps counting the WHOLE
  // class below — it is an external submission, not a view.
  const activeRoster = useMemo(() => {
    const currentRoster = rosterMode === 'custom' ? undefined : widgetClass;
    const inPool = rosterGroupMemberIds(
      currentRoster,
      rosterPoolGroupId,
      rosterGroupsEnabled
    );
    return inPool
      ? allRosterStudents.filter((s) => inPool.has(s.id))
      : allRosterStudents;
  }, [
    allRosterStudents,
    rosterMode,
    widgetClass,
    rosterPoolGroupId,
    rosterGroupsEnabled,
  ]);
  const sentClass = submittedClassKey(
    formatLunchTime(lunchTimeHour, lunchTimeMinute),
    formatGradeLabel(gradeLevel),
    rosterMode === 'custom' ? null : (widgetClass?.id ?? null)
  );

  const groupedStudents = useMemo(() => {
    const hot: { id: string; name: string }[] = [];
    const bento: { id: string; name: string }[] = [];
    const home: { id: string; name: string }[] = [];
    const unassigned: { id: string; name: string }[] = [];

    activeRoster.forEach((student) => {
      // Falls back to a legacy name-keyed entry when no id-keyed one exists,
      // so dashboards saved before this fix don't lose their assignments.
      const assignment = assignments[student.id] ?? assignments[student.name];
      if (assignment === 'hot') hot.push(student);
      else if (assignment === 'bento') bento.push(student);
      else if (assignment === 'home') home.push(student);
      else unassigned.push(student);
    });

    return { hot, bento, home, unassigned };
  }, [activeRoster, assignments]);

  const stats = useMemo(() => {
    const hotLunch = groupedStudents.hot.length;
    const bentoBox = groupedStudents.bento.length;
    const homeLunch = groupedStudents.home.length;
    const remaining = groupedStudents.unassigned.length;
    const total = hotLunch + bentoBox + homeLunch + remaining;

    return { total, hotLunch, bentoBox, homeLunch, remaining };
  }, [groupedStudents]);

  // What the cafeteria actually gets. Counted over the whole class, never the
  // pool: a teacher who narrowed the widget to one group and hit Submit would
  // otherwise silently under-report the meal counts kitchen staff cook to.
  const reportStats = useMemo(() => {
    let hotLunch = 0;
    let bentoBox = 0;
    let homeLunch = 0;
    let remaining = 0;
    for (const student of allRosterStudents) {
      const assignment = assignments[student.id] ?? assignments[student.name];
      if (assignment === 'hot') hotLunch++;
      else if (assignment === 'bento') bentoBox++;
      else if (assignment === 'home') homeLunch++;
      else remaining++;
    }
    return {
      total: hotLunch + bentoBox + homeLunch + remaining,
      hotLunch,
      bentoBox,
      homeLunch,
      remaining,
    };
  }, [allRosterStudents, assignments]);

  // Unassigned students the pool is hiding. Submit counts the whole class, so
  // without naming this the grid can read "Unassigned (0)" next to a disabled
  // button asking for someone who is nowhere on screen.
  const hiddenRemaining = reportStats.remaining - stats.remaining;

  const handleSelectPoolGroup = useCallback(
    (groupId: string | null) => {
      updateWidget(widget.id, {
        config: { ...config, rosterPoolGroupId: groupId },
      });
    },
    [widget.id, config, updateWidget]
  );

  // Several drops can land before a re-render, so each builds on the last write.
  const assignmentsRef = useRef(assignments);
  useLayoutEffect(() => {
    assignmentsRef.current = assignments;
  }, [assignments]);

  const updateAssignment = useCallback(
    (student: string, type: 'hot' | 'bento' | 'home' | null) => {
      const newAssignments = applyAssignment(
        assignmentsRef.current,
        allRosterStudents,
        student,
        type
      );
      assignmentsRef.current = newAssignments;
      updateWidget(widget.id, { config: { assignments: newAssignments } });
    },
    [widget.id, updateWidget, allRosterStudents]
  );

  const handleDrop = useCallback(
    (student: string, zone: string | null) => {
      const current = assignmentsRef.current;
      const legacyName = activeRoster.find((s) => s.id === student)?.name;
      const isCurrentlyAssigned =
        !!current[student] || (!!legacyName && !!current[legacyName]);

      if (zone === 'hot' || zone === 'bento' || zone === 'home') {
        updateAssignment(student, zone);
      } else if (isCurrentlyAssigned) {
        // Dropped in 'unassigned' zone or outside all zones — only write if currently assigned
        updateAssignment(student, null);
      }
    },
    [activeRoster, updateAssignment]
  );

  const handleTap = useCallback(
    (student: string) => {
      const current = assignmentsRef.current;
      const legacyName = activeRoster.find((s) => s.id === student)?.name;
      if (current[student] || (legacyName && current[legacyName])) {
        updateAssignment(student, null);
      }
    },
    [activeRoster, updateAssignment]
  );

  const { drags, handlers: dragHandlers } = useMultiDrag(handleDrop, handleTap);
  const overZones = new Set(drags.map((d) => d.over));
  const draggingIds = new Set(drags.map((d) => d.id));

  const handleSubmitReport = async (notes: string, extraPizza?: number) => {
    const { submissionUrl, schumannSheetId, intermediateSheetId } =
      lunchGlobalConfig;

    if (!submissionUrl) {
      addToast(
        'No submission URL configured. Contact your administrator.',
        'error'
      );
      return;
    }

    const sheetId =
      schoolSite === 'orono-intermediate-school'
        ? intermediateSheetId
        : schumannSheetId;

    if (!sheetId) {
      addToast(
        'No Google Sheet ID configured for this school site. Contact your administrator.',
        'error'
      );
      return;
    }

    const teacherName = formatTeacherName(reportName);
    const gradeLabel = formatGradeLabel(gradeLevel);
    const lunchTime = formatLunchTime(lunchTimeHour, lunchTimeMinute);

    const timestamp = getCentralTimestamp();
    // Column B: [Lunch Time] - [Grade] - [Teacher]
    // We use placeholders if some data is missing to ensure the format is consistent
    const label = `${reportClassKey(lunchTime, gradeLabel)} - ${teacherName}`;
    const dayKey = getCentralDayKey();

    // Columns C-F mapped for each school:
    //   Schumann:     C=hotLunch, D=bentoBox, E=(blank), F=notes
    //   Intermediate: C=hotLunch, D=bentoBox, E=extraPizza, F=notes
    const isIntermediate = schoolSite === 'orono-intermediate-school';

    setIsSubmitting(true);
    try {
      const payload = {
        timestamp,
        label,
        hotLunch: reportStats.hotLunch,
        bentoBox: reportStats.bentoBox,
        extraPizza: isIntermediate ? (extraPizza ?? 0) : 0,
        notes,
        spreadsheetId: sheetId,
        classKey: sheetRowKey(sentClass, user?.uid ?? 'anon'),
      };

      const response = await fetch(submissionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`Submission failed with status ${response.status}`);
      }

      const result = await response.text();
      if (result.startsWith('Error')) {
        throw new Error(result);
      }

      updateWidget(widget.id, {
        config: submittedMarker(config, widget.id, dayKey, sentClass, {
          notes,
          extraPizza: payload.extraPizza,
        }),
      });
      addToast('Lunch report submitted successfully!', 'success');
      setIsModalOpen(false);
    } catch (err) {
      logError('LunchCountWidget.handleSubmitReport', err, {
        widgetId: widget.id,
      });
      addToast(
        err instanceof Error
          ? err.message
          : 'Failed to submit report. Check your connection and try again.',
        'error'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Opens at once; notes another device sent today load behind it for Review and Resend.
  const openReportModal = () => {
    setIsModalOpen(true);
    loadSentDetails();
  };

  const handleOpenReport = () => {
    if (needsTime || needsGrade) {
      setIsMissingInfoOpen(true);
      return;
    }
    openReportModal();
  };

  const handleSaveMissingInfo = (info: LunchInfo) => {
    if (subShareHost) setPickedInfo(info);
    updateWidget(widget.id, {
      config: {
        ...config,
        lunchTimeHour: info.hour,
        lunchTimeMinute: info.minute,
        gradeLevel: info.grade,
        ...(info.schoolSite !== savedSchoolSite
          ? {
              schoolSite: info.schoolSite,
              cachedMenu: null,
              lastSyncDate: null,
            }
          : {}),
      },
    });
    setIsMissingInfoOpen(false);
    openReportModal();
  };

  const studentItemClass =
    'bg-white border-b-2 border-slate-200 rounded-xl font-black text-slate-700 shadow-xs hover:border-brand-blue-primary hover:-translate-y-0.5 transition-all active:scale-90';

  const studentItemStyle: React.CSSProperties = {
    fontSize: 'calc(min(16px, 6cqmin) * var(--widget-text-scale, 1))',
    padding: 'min(8px, 2cqmin) min(14px, 3.5cqmin)',
  };

  if (
    schoolSite === 'orono-middle-school' ||
    schoolSite === 'orono-high-school'
  ) {
    const hotLunchItem = config.isManualMode
      ? config.manualHotLunch || t('widgets.lunchCount.noHotLunch')
      : (cachedMenu?.hotLunch?.name ?? t('common.loading'));

    const globalStyle = activeDashboard?.globalStyle ?? DEFAULT_GLOBAL_STYLE;
    const fontClass =
      globalStyle.fontFamily === 'sans'
        ? 'font-sans'
        : `font-${globalStyle.fontFamily}`;
    const mhsCardColor = config.cardColor ?? '#f8fafc';
    const mhsCardOpacity = config.cardOpacity ?? 0.3;

    return (
      <WidgetLayout
        padding="p-0"
        content={
          <div className="flex flex-col items-center justify-center h-full w-full relative group transition-colors duration-500 overflow-hidden">
            {/* Subtle background — respects cardColor/cardOpacity settings */}
            <div
              className="absolute inset-0 -z-10"
              style={{
                backgroundColor: hexToRgba(mhsCardColor, mhsCardOpacity),
              }}
            />

            {/* Subtle Refresh Button - only visible on hover */}
            <Button
              {...tourAttr('lunch-count.refresh-menu', widget.id, widget.type)}
              onClick={() => void fetchNutrislice()}
              variant="ghost"
              size="sm"
              className="absolute top-2 right-2 rounded-xl bg-white/40 hover:bg-white border border-slate-200 opacity-0 group-hover:opacity-100 transition-opacity"
              style={{
                width: 'min(32px, 8cqmin)',
                height: 'min(32px, 8cqmin)',
                padding: 0,
              }}
              disabled={isSyncing}
              aria-label="Refresh menu"
            >
              <RefreshCw
                style={{
                  width: 'min(16px, 4.5cqmin)',
                  height: 'min(16px, 4.5cqmin)',
                }}
                className={isSyncing ? 'animate-spin' : ''}
              />
            </Button>

            <div
              className={`flex flex-col items-center justify-center w-full h-full gap-[0.5cqh] px-[4cqw] ${fontClass}`}
            >
              <span
                className="font-black uppercase text-brand-red-primary tracking-[0.2em] opacity-60"
                style={{
                  fontSize:
                    'min(min(14cqh, 4cqw), calc(min(14cqh, 4cqw) * var(--widget-text-scale, 1)))',
                }}
              >
                {t('widgets.lunchCount.hotLunch')}
              </span>

              <div
                className="font-black text-slate-900 leading-[1.1] tracking-tighter text-center line-clamp-3"
                style={{
                  fontSize:
                    hotLunchItem.length > 20
                      ? 'min(min(45cqh, 10cqw), calc(min(45cqh, 10cqw) * var(--widget-text-scale, 1)))'
                      : 'min(min(55cqh, 12cqw), calc(min(55cqh, 12cqw) * var(--widget-text-scale, 1)))',
                  color: 'var(--spart-primary, #2d3f89)', // Brand Blue Primary
                }}
              >
                {hotLunchItem}
              </div>

              <div
                className="opacity-40 uppercase tracking-[0.2em] text-slate-900 font-black mt-[1.5cqh]"
                style={{
                  fontSize:
                    'min(min(10cqh, 3.5cqw), calc(min(10cqh, 3.5cqw) * var(--widget-text-scale, 1)))',
                }}
              >
                {new Date().toLocaleDateString(i18n.language, {
                  weekday: 'long',
                  month: 'short',
                  day: 'numeric',
                })}
              </div>
            </div>
          </div>
        }
      />
    );
  }

  const cardColor = config.cardColor ?? '#f8fafc';
  const cardOpacity = config.cardOpacity ?? 0.5;

  return (
    <>
      <WidgetLayout
        padding="p-0"
        header={
          <div
            className="flex flex-wrap justify-between items-center border-b border-slate-100"
            style={{
              backgroundColor: hexToRgba(cardColor, cardOpacity),
              padding: 'min(10px, 2cqmin)',
              gap: 'min(12px, 2.5cqmin)',
            }}
          >
            <div
              className="flex items-center min-w-0 max-w-full"
              style={{ gap: 'min(10px, 2cqmin)' }}
            >
              <div className="flex flex-col min-w-0">
                <h3
                  style={{
                    fontSize:
                      'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                  className="font-black text-slate-700 uppercase tracking-widest"
                >
                  Daily Lunch Count
                </h3>
                <p
                  style={{
                    fontSize:
                      'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                  className="font-bold text-slate-500 uppercase tracking-tighter"
                >
                  {new Date().toLocaleDateString('en-US', {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  })}
                </p>
              </div>
              {rosterMode === 'class' && (
                <ActiveClassChip
                  compact
                  className="min-w-0"
                  anchor={tourAttr(
                    'lunch-count.class-chip',
                    widget.id,
                    widget.type
                  )}
                  rosterId={widgetRoster.rosterId}
                  onSelectRoster={(id: string) => widgetRoster.selectRoster(id)}
                  selectAnchor={tourAttr(
                    'lunch-count.select-class',
                    widget.id,
                    widget.type
                  )}
                  {...(rosterGroupsEnabled
                    ? {
                        groupSelection: {
                          selectedGroupId: rosterPoolGroupId,
                          onSelectGroup: handleSelectPoolGroup,
                        },
                      }
                    : {})}
                />
              )}
            </div>

            <div
              className="flex flex-1 items-center min-w-0"
              style={{
                gap: 'min(12px, 2.5cqmin)',
                minWidth: 'min(220px, 70cqmin)',
              }}
            >
              <Button
                {...tourAttr('lunch-count.open-report', widget.id, widget.type)}
                onClick={handleOpenReport}
                disabled={reportStats.remaining > 0 || reportStats.total === 0}
                variant={
                  reportStats.remaining === 0 && reportStats.total > 0
                    ? 'primary'
                    : 'secondary'
                }
                className="flex-1 min-w-0 mx-auto rounded-xl font-black uppercase tracking-widest leading-tight text-center transition-all shadow-xs"
                style={{
                  padding: 'min(6px, 1.5cqmin) min(16px, 4cqmin)',
                  fontSize:
                    'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                  minHeight: 'min(36px, 9cqmin)',
                  minWidth: 'min(150px, 45cqmin)',
                  maxWidth: 'min(280px, 100%)',
                }}
              >
                {reportStats.remaining === 0 && reportStats.total > 0 ? (
                  <div
                    className="flex items-center justify-center"
                    style={{ gap: 'min(8px, 2cqmin)' }}
                  >
                    <CheckCircle2
                      style={{
                        width: 'min(18px, 4.5cqmin)',
                        height: 'min(18px, 4.5cqmin)',
                      }}
                    />
                    Submit Report
                  </div>
                ) : (
                  <div
                    className="flex items-center justify-center opacity-60"
                    style={{ gap: 'min(8px, 2cqmin)' }}
                  >
                    <Users
                      style={{
                        width: 'min(18px, 4.5cqmin)',
                        height: 'min(18px, 4.5cqmin)',
                      }}
                    />
                    {hiddenRemaining > 0
                      ? `Assign ${reportStats.remaining} more — ${hiddenRemaining} outside this group`
                      : `Assign ${reportStats.remaining} More Students`}
                  </div>
                )}
              </Button>

              <div
                className="flex shrink-0"
                style={{ gap: 'min(6px, 1.5cqmin)' }}
              >
                <Button
                  {...tourAttr(
                    'lunch-count.refresh-menu',
                    widget.id,
                    widget.type
                  )}
                  onClick={() => void fetchNutrislice()}
                  variant="ghost"
                  size="sm"
                  className="rounded-xl bg-white border border-slate-200"
                  style={{
                    padding: 'min(6px, 1.5cqmin)',
                    width: 'min(32px, 8cqmin)',
                    height: 'min(32px, 8cqmin)',
                  }}
                  disabled={isSyncing}
                >
                  <RefreshCw
                    style={{
                      width: 'min(16px, 4.5cqmin)',
                      height: 'min(16px, 4.5cqmin)',
                    }}
                    className={isSyncing ? 'animate-spin' : ''}
                  />
                </Button>
                <Button
                  {...tourAttr(
                    'lunch-count.reset-assignments',
                    widget.id,
                    widget.type
                  )}
                  onClick={() =>
                    updateWidget(widget.id, {
                      config: { ...config, assignments: {} },
                    })
                  }
                  variant="ghost"
                  size="sm"
                  className="rounded-xl text-slate-400 hover:text-brand-red-primary bg-white border border-slate-200"
                  style={{
                    padding: 'min(6px, 1.5cqmin)',
                    width: 'min(32px, 8cqmin)',
                    height: 'min(32px, 8cqmin)',
                  }}
                >
                  <Undo2
                    style={{
                      width: 'min(16px, 4.5cqmin)',
                      height: 'min(16px, 4.5cqmin)',
                    }}
                  />
                </Button>
              </div>
            </div>
          </div>
        }
        content={
          <div
            className="flex flex-col h-full w-full overflow-hidden animate-in fade-in duration-300"
            style={{ padding: 'min(10px, 2cqmin)', gap: 'min(10px, 2cqmin)' }}
          >
            {/* Top Grid: 3 Zones */}
            <div
              className="grid grid-cols-3 flex-1"
              style={{ gap: 'min(10px, 2cqmin)', minHeight: 0 }}
            >
              {/* Hot Lunch Drop Zone */}
              <div
                data-drop-zone="hot"
                data-testid="hot-zone"
                className={`min-h-0 bg-brand-red-lighter/10 border-2 border-dashed border-brand-red-lighter rounded-2xl flex flex-col transition-all group ${overZones.has('hot') ? 'border-solid border-brand-red-primary bg-brand-red-lighter/30 scale-[1.02]' : ''}`}
                style={{ padding: 'min(10px, 2cqmin)' }}
              >
                <div
                  className="flex justify-between items-start"
                  style={{ marginBottom: 'min(6px, 1.5cqmin)' }}
                >
                  <div className="flex flex-col">
                    <span
                      style={{
                        fontSize:
                          'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                      className="font-black uppercase text-brand-red-primary tracking-tighter"
                    >
                      Hot Lunch
                    </span>
                    <span
                      style={{
                        fontSize:
                          'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
                        padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
                      }}
                      className="bg-brand-red-primary text-white rounded-full font-black w-max"
                    >
                      {stats.hotLunch}
                    </span>
                  </div>
                  <Box
                    style={{
                      width: 'min(14px, 4cqmin)',
                      height: 'min(14px, 4cqmin)',
                    }}
                    className="text-brand-red-primary opacity-40 group-hover:scale-110 transition-transform"
                  />
                </div>
                <MenuItemBlock
                  item={cachedMenu?.hotLunch}
                  sides={cachedMenu?.hotLunchSides ?? []}
                  onPeekItem={peekItem}
                  nameTextClass="text-brand-red-dark"
                  sidesTextClass="text-brand-red-dark"
                  fallback={t('common.loading')}
                />
                <div
                  className="flex-1 flex flex-wrap content-start overflow-y-auto custom-scrollbar"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    paddingRight: 'min(4px, 1cqmin)',
                  }}
                >
                  {groupedStudents.hot.map((student) => (
                    <DragChip
                      key={student.id}
                      name={student.name}
                      isDragging={draggingIds.has(student.id)}
                      data-student-id={student.id}
                      data-student-name={student.name}
                      {...dragHandlers}
                      className={studentItemClass}
                      style={studentItemStyle}
                    />
                  ))}
                </div>
              </div>

              {/* Bento Box Drop Zone */}
              <div
                data-drop-zone="bento"
                data-testid="bento-zone"
                className={`min-h-0 bg-emerald-50 border-2 border-dashed border-emerald-300 rounded-2xl flex flex-col transition-all group ${overZones.has('bento') ? 'border-solid border-emerald-500 bg-emerald-100/50 scale-[1.02]' : ''}`}
                style={{ padding: 'min(10px, 2cqmin)' }}
              >
                <div
                  className="flex justify-between items-start"
                  style={{ marginBottom: 'min(6px, 1.5cqmin)' }}
                >
                  <div className="flex flex-col">
                    <span
                      style={{
                        fontSize:
                          'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                      className="font-black uppercase text-emerald-600 tracking-tighter"
                    >
                      Bento Box
                    </span>
                    <span
                      style={{
                        fontSize:
                          'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
                        padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
                      }}
                      className="bg-emerald-500 text-white rounded-full font-black w-max"
                    >
                      {stats.bentoBox}
                    </span>
                  </div>
                  <Box
                    style={{
                      width: 'min(14px, 4cqmin)',
                      height: 'min(14px, 4cqmin)',
                    }}
                    className="text-emerald-400 group-hover:scale-110 transition-transform"
                  />
                </div>
                <MenuItemBlock
                  item={cachedMenu?.bentoBox}
                  onPeekItem={peekItem}
                  nameTextClass="text-emerald-800"
                  sidesTextClass="text-emerald-800"
                  fallback={t('common.loading')}
                />
                <div
                  className="flex-1 flex flex-wrap content-start overflow-y-auto custom-scrollbar"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    paddingRight: 'min(4px, 1cqmin)',
                  }}
                >
                  {groupedStudents.bento.map((student) => (
                    <DragChip
                      key={student.id}
                      name={student.name}
                      isDragging={draggingIds.has(student.id)}
                      data-student-id={student.id}
                      data-student-name={student.name}
                      {...dragHandlers}
                      className={studentItemClass}
                      style={studentItemStyle}
                    />
                  ))}
                </div>
              </div>

              {/* Home Lunch Drop Zone */}
              <div
                data-drop-zone="home"
                data-testid="home-zone"
                className={`min-h-0 bg-brand-blue-lighter/20 border-2 border-dashed border-brand-blue-lighter rounded-2xl flex flex-col transition-all group ${overZones.has('home') ? 'border-solid border-brand-blue-primary bg-brand-blue-lighter/40 scale-[1.02]' : ''}`}
                style={{ padding: 'min(10px, 2cqmin)' }}
              >
                <div
                  className="flex justify-between items-start"
                  style={{ marginBottom: 'min(6px, 1.5cqmin)' }}
                >
                  <div className="flex flex-col">
                    <span
                      style={{
                        fontSize:
                          'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                      }}
                      className="font-black uppercase text-brand-blue-primary tracking-tighter"
                    >
                      Home / Other
                    </span>
                    <span
                      style={{
                        fontSize:
                          'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
                        padding: 'min(3px, 0.8cqmin) min(8px, 2cqmin)',
                      }}
                      className="bg-brand-blue-primary text-white rounded-full font-black w-max"
                    >
                      {stats.homeLunch}
                    </span>
                  </div>
                  <Box
                    style={{
                      width: 'min(14px, 4cqmin)',
                      height: 'min(14px, 4cqmin)',
                    }}
                    className="text-brand-blue-primary opacity-40 group-hover:scale-110 transition-transform"
                  />
                </div>
                <div
                  style={{
                    fontSize:
                      'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(10px, 2cqmin)',
                  }}
                  className="font-bold text-brand-blue-dark leading-tight italic opacity-60"
                >
                  Field Trips / Absent
                </div>
                <div
                  className="flex-1 flex flex-wrap content-start overflow-y-auto custom-scrollbar"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    paddingRight: 'min(4px, 1cqmin)',
                  }}
                >
                  {groupedStudents.home.map((student) => (
                    <DragChip
                      key={student.id}
                      name={student.name}
                      isDragging={draggingIds.has(student.id)}
                      data-student-id={student.id}
                      data-student-name={student.name}
                      {...dragHandlers}
                      className={studentItemClass}
                      style={studentItemStyle}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom Area: All Unassigned Students */}
            <div
              className="flex flex-col transition-all duration-300"
              style={{ maxHeight: '45cqh' }}
            >
              <div
                data-drop-zone="unassigned"
                className={`${stats.remaining > 0 ? 'flex-1' : 'flex-none'} border-2 border-dashed border-slate-200 rounded-3xl overflow-y-auto custom-scrollbar shadow-inner ${overZones.has('unassigned') ? 'bg-slate-100 border-brand-blue-primary ring-4 ring-brand-blue-lighter/20' : ''}`}
                style={{
                  backgroundColor: hexToRgba(cardColor, cardOpacity),
                  padding: 'min(12px, 2.5cqmin)',
                  minHeight: 'min(56px, 10cqmin)',
                }}
              >
                <div
                  className={`flex flex-col items-center ${stats.remaining > 0 ? 'min-h-full' : ''}`}
                >
                  <div
                    className="flex items-center"
                    style={{
                      gap: 'min(6px, 1.5cqmin)',
                      marginBottom:
                        stats.remaining > 0 ? 'min(12px, 2.5cqmin)' : '0',
                    }}
                  >
                    <Users
                      style={{
                        width: 'min(16px, 4.5cqmin)',
                        height: 'min(16px, 4.5cqmin)',
                      }}
                      className="text-slate-300"
                    />
                    <span
                      style={{
                        fontSize:
                          'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
                      }}
                      className="font-black uppercase text-slate-400 tracking-widest"
                    >
                      Unassigned ({stats.remaining})
                      {hiddenRemaining > 0 &&
                        ` · ${hiddenRemaining} outside this group`}
                    </span>
                  </div>

                  <div
                    className="flex flex-wrap justify-center w-full"
                    style={{ gap: 'min(6px, 1.5cqmin)' }}
                  >
                    {groupedStudents.unassigned.map((student) => (
                      <DragChip
                        key={student.id}
                        name={student.name}
                        isDragging={draggingIds.has(student.id)}
                        data-student-id={student.id}
                        data-student-name={student.name}
                        {...dragHandlers}
                        className={studentItemClass}
                        style={studentItemStyle}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        }
      />

      {/* Modal */}
      <MissingInfoModal
        isOpen={isMissingInfoOpen}
        needsTime={needsTime}
        needsGrade={needsGrade}
        askSchool={askSchool}
        current={{
          hour: lunchTimeHour,
          minute: lunchTimeMinute,
          grade: gradeLevel,
          schoolSite,
        }}
        onClose={() => setIsMissingInfoOpen(false)}
        onSave={handleSaveMissingInfo}
      />
      <SubmitReportModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleSubmitReport}
        data={{
          date: new Date().toLocaleDateString(),
          staffName: formatTeacherName(reportName),
          hotLunch: reportStats.hotLunch,
          bentoBox: reportStats.bentoBox,
          hotLunchName: cachedMenu?.hotLunch?.name ?? 'Hot Lunch',
          bentoBoxName: cachedMenu?.bentoBox?.name ?? 'Bento Box',
          schoolSite,
          lunchTime: formatLunchTime(lunchTimeHour, lunchTimeMinute),
          gradeLabel: formatGradeLabel(gradeLevel),
          submissionLabel: [
            formatLunchTime(lunchTimeHour, lunchTimeMinute),
            formatGradeLabel(gradeLevel),
            formatTeacherName(reportName),
          ]
            .filter(Boolean)
            .join(' - '),
        }}
        isSubmitting={isSubmitting}
        alreadySubmitted={hasSubmittedToday(config, widget.id, sentClass)}
        sentDetails={sentDetailsToday(config, widget.id, sentClass)}
        sentDetailsLoading={isLoadingSentDetails(sentClass)}
      />
      <Modal
        isOpen={!!peekedItem}
        onClose={closePeek}
        variant="bare"
        maxWidth="max-w-[min(60vmin,560px)]"
        ariaLabel={peekedItem ? `Photo of ${peekedItem.name}` : undefined}
      >
        {/* The peek overlay renders into document.body via portal, outside any
            container query context — cqmin would resolve to 0 here. We use
            vmin instead so the photo scales legibly on classroom projectors
            while still looking right on a teacher's laptop. */}
        <div
          className="relative bg-white shadow-2xl overflow-hidden border border-slate-200 motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-200"
          style={{ borderRadius: 'min(28px, 3vmin)' }}
          onKeyDown={handlePeekKeyDown}
        >
          <button
            ref={peekCloseButtonRef}
            type="button"
            {...tourAttr('lunch-count.photo-close', widget.id, widget.type)}
            onClick={closePeek}
            className="absolute z-10 rounded-full bg-white/80 hover:bg-white text-slate-600 shadow-md focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
            style={{
              top: 'min(12px, 1.5vmin)',
              right: 'min(12px, 1.5vmin)',
              padding: 'min(8px, 1vmin)',
            }}
            aria-label="Close photo"
          >
            <X
              style={{
                width: 'min(20px, 2.5vmin)',
                height: 'min(20px, 2.5vmin)',
              }}
            />
          </button>
          {peekedItem?.imageUrl ? (
            // alt="" — the surrounding aria-label and visible <p> already
            // announce the food name; double-announcing is noisy for screen
            // readers.
            <img
              src={peekedItem.imageUrl}
              alt=""
              className="w-full bg-slate-100 object-contain"
              style={{ maxHeight: '60vmin' }}
            />
          ) : null}
          <div className="bg-white" style={{ padding: 'min(20px, 2.5vmin)' }}>
            <p
              className="font-black text-slate-900 text-center leading-tight"
              style={{ fontSize: 'min(24px, 3vmin)' }}
            >
              {peekedItem?.name}
            </p>
          </div>
        </div>
      </Modal>
      {drags.length > 0 &&
        createPortal(
          drags.map((drag) => (
            <div
              key={drag.pointerId}
              data-no-drag="true"
              className="fixed z-10000 bg-brand-blue-primary border-b-4 border-brand-blue-dark rounded-2xl font-black text-white shadow-2xl opacity-95 cursor-grabbing pointer-events-none whitespace-nowrap"
              style={{
                left: drag.x,
                top: drag.y,
                transform: 'translate(-50%, -50%) scale(1.1)',
                padding: '8px 16px',
                fontSize: '14px',
              }}
            >
              {drag.name}
            </div>
          )),
          document.body
        )}
    </>
  );
};
