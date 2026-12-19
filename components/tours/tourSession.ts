import {
  freshTourPictureUrl,
  freshTourThumbnail,
  isLiveTourSet,
  isWebTourSet,
} from '@/components/widgets/GuidedLearning/utils/liveTour';
import {
  isDestructiveAnchor,
  isPersistsAnchor,
  isRowWildcardRef,
  isSandboxedAnchor,
  isTourAnchorId,
  parseTourAnchorRef,
  WHOLE_BOARD_ANCHOR,
} from '@/config/tourAnchors';
import type { TourLayoutOverride } from '@/context/dashboardCanvasStore';
import {
  tourConditionsHold,
  type TourConditionCheck,
} from '@/config/tourConditions';
import type {
  FeaturePermission,
  GuidedLearningSet,
  GuidedLearningTourBinding,
  GuidedLearningStep,
  TourAutopilotPolicy,
  TourWidgetLayout,
  WidgetData,
  WidgetType,
} from '@/types';

export type TourStep = GuidedLearningStep & {
  tour: NonNullable<GuidedLearningStep['tour']>;
};

export const tourStepsOf = (set: GuidedLearningSet): TourStep[] =>
  isWebTourSet(set) ? [] : set.steps.filter((s): s is TourStep => !!s.tour);

const runStep = (s: GuidedLearningStep): GuidedLearningStep =>
  s.tour?.anchor === WHOLE_BOARD_ANCHOR ? { ...s, tour: undefined } : s;

export const liveTourStepsOf = (
  set: Pick<GuidedLearningSet, 'mode' | 'steps' | 'surface'>,
  check?: TourConditionCheck
): GuidedLearningStep[] =>
  isLiveTourSet(set) && !isWebTourSet(set)
    ? set.steps
        .filter(
          (s) =>
            !s.web && (!check || tourConditionsHold(s.tour?.showWhen, check))
        )
        .map(runStep)
    : [];

export const tourWelcome = (
  set: Pick<GuidedLearningSet, 'welcomeEnabled' | 'welcomeMessage'>
): string | null => {
  const message = set.welcomeMessage?.trim();
  return set.welcomeEnabled && message ? message : null;
};

export const tourClickedTypes = (
  steps: readonly Pick<GuidedLearningStep, 'tour'>[],
  anchor: 'dock.item' | 'library.item'
): WidgetType[] => [
  ...new Set(
    steps.flatMap((s) => {
      const ref = s.tour ? parseTourAnchorRef(s.tour.anchor) : null;
      if (ref?.id !== anchor || !ref.widgetType) return [];
      const type: WidgetType = ref.widgetType as WidgetType;
      return [type];
    })
  ),
];

export const tourWidgetTypes = (
  set: Pick<GuidedLearningSet, 'tourSetup' | 'steps'>
): WidgetType[] => [
  ...new Set([
    ...(set.tourSetup?.widgets ?? []),
    ...(set.tourSetup?.layouts ?? []).map((l) => l.type),
    ...set.steps.flatMap(
      (s) => s.tour?.start?.layouts.map((l) => l.type) ?? []
    ),
    ...tourClickedTypes(set.steps, 'dock.item'),
    ...tourClickedTypes(set.steps, 'library.item'),
  ]),
];

export const tourQuickAccess = (
  steps: readonly Pick<GuidedLearningStep, 'tour'>[]
): [boolean, boolean] => {
  const ids = new Set(
    steps.map((s) => (s.tour ? parseTourAnchorRef(s.tour.anchor).id : ''))
  );
  return [ids.has('dock.quick-access-1'), ids.has('dock.quick-access-2')];
};

export const missingSetupWidgets = (
  set: Pick<GuidedLearningSet, 'tourSetup'>,
  widgets: readonly Pick<WidgetData, 'type'>[]
): WidgetType[] => {
  const present = new Set(widgets.map((w) => w.type));
  return [...new Set(set.tourSetup?.widgets ?? [])].filter(
    (type) => !present.has(type)
  );
};

export type TourWidgetClaims = Partial<Record<WidgetType, string>>;

export const claimTourWidgets = (
  widgets: readonly Pick<WidgetData, 'id' | 'type'>[],
  beforeIds: ReadonlySet<string>,
  addedTypes: readonly WidgetType[],
  claims: TourWidgetClaims = {}
): TourWidgetClaims => {
  let next = claims;
  for (const type of addedTypes) {
    if (next[type]) continue;
    const w = widgets.find((x) => x.type === type && !beforeIds.has(x.id));
    if (w) next = { ...next, [type]: w.id };
  }
  return next;
};

export const tourWidgetIds = (
  widgets: readonly Pick<WidgetData, 'id'>[],
  claims: TourWidgetClaims
): string[] => {
  const ids = new Set(Object.values(claims));
  return widgets.filter((w) => ids.has(w.id)).map((w) => w.id);
};

export type TourSlots = Readonly<Record<number, string>>;

export interface TourSetupPlan {
  bind: { layout: TourWidgetLayout; widgetId: string }[];
  add: TourWidgetLayout[];
  addTypes: WidgetType[];
}

const slotsUsedBy = (steps: readonly GuidedLearningStep[]) =>
  new Set(
    steps.flatMap((s) => (s.tour?.slot === undefined ? [] : [s.tour.slot]))
  );

export function planTourSetup(
  set: Pick<GuidedLearningSet, 'tourSetup'>,
  steps: readonly GuidedLearningStep[],
  widgets: readonly Pick<WidgetData, 'id' | 'type' | 'z'>[]
): TourSetupPlan {
  const layouts = set.tourSetup?.layouts ?? [];
  const setupTypes = new Set(set.tourSetup?.widgets ?? []);
  const used = slotsUsedBy(steps);
  const needed = layouts
    .filter((l) => setupTypes.has(l.type) || used.has(l.slot))
    .sort((a, b) => a.slot - b.slot);
  const byZ = [...widgets].sort((a, b) => a.z - b.z);
  const taken = new Set<string>();
  const plan: TourSetupPlan = { bind: [], add: [], addTypes: [] };
  for (const layout of needed) {
    const w = byZ.find((x) => x.type === layout.type && !taken.has(x.id));
    if (w) {
      taken.add(w.id);
      plan.bind.push({ layout, widgetId: w.id });
    } else plan.add.push(layout);
  }
  const laidOut = new Set(layouts.map((l) => l.type));
  const present = new Set(widgets.map((w) => w.type));
  plan.addTypes = [...setupTypes].filter(
    (t) => !laidOut.has(t) && !present.has(t)
  );
  return plan;
}

const overrideOf = (
  l: Pick<TourWidgetLayout, 'xProp' | 'yProp' | 'wProp' | 'hProp'> & {
    aspectRatio?: number;
  }
): TourLayoutOverride => ({
  xProp: l.xProp,
  yProp: l.yProp,
  wProp: l.wProp,
  hProp: l.hProp,
  ...(l.aspectRatio === undefined ? {} : { aspectRatio: l.aspectRatio }),
});

export function tourLayoutOverridesAt(
  steps: readonly GuidedLearningStep[],
  index: number,
  slots: TourSlots,
  moved: Readonly<Record<number, TourWidgetLayout>>
): Map<string, TourLayoutOverride> {
  const out = new Map<string, TourLayoutOverride>();
  for (const layout of Object.values(moved)) {
    const id = slots[layout.slot];
    if (id) out.set(id, overrideOf(layout));
  }
  for (let i = 0; i <= index && i < steps.length; i++) {
    for (const layout of steps[i].tour?.start?.layouts ?? []) {
      const id = slots[layout.slot];
      if (id) out.set(id, overrideOf(layout));
    }
    for (const kf of steps[i].tour?.layoutKeyframes ?? []) {
      const id = slots[kf.slot];
      if (!id) continue;
      out.set(id, overrideOf({ ...out.get(id), ...kf }));
    }
  }
  return out;
}

export interface SpawnWatch {
  layout: TourWidgetLayout;
  seen: readonly string[];
}

export function claimSpawns(
  widgets: readonly Pick<WidgetData, 'id' | 'type'>[],
  watches: readonly SpawnWatch[],
  slots: TourSlots
): { slots: TourSlots; bound: TourWidgetLayout[]; watches: SpawnWatch[] } {
  if (watches.length === 0) return { slots, bound: [], watches: [] };
  const next: Record<number, string> = { ...slots };
  const boundIds = new Set(Object.values(slots));
  const bound: TourWidgetLayout[] = [];
  const waiting: SpawnWatch[] = [];
  for (const watch of watches) {
    const w = widgets.find(
      (x) =>
        x.type === watch.layout.type &&
        !watch.seen.includes(x.id) &&
        !boundIds.has(x.id)
    );
    if (w) {
      boundIds.add(w.id);
      next[watch.layout.slot] = w.id;
      bound.push(watch.layout);
    } else waiting.push(watch);
  }
  return { slots: next, bound, watches: waiting };
}

export const hasStepSlide = (
  step: Pick<GuidedLearningStep, 'tour' | 'imageIndex'>,
  set?: Pick<GuidedLearningSet, 'imageUrls' | 'imageKinds'>
): boolean =>
  set ? !!freshTourPictureUrl(step, set) : !!freshTourThumbnail(step);

export const isActedStep = (
  binding: Pick<GuidedLearningTourBinding, 'action'> | undefined
): boolean => !!binding && binding.action !== 'observe';

export const DEFAULT_TOUR_AUTOPILOT_POLICY: TourAutopilotPolicy = 'tour-safe';

const AUTOPILOT_POLICIES: readonly TourAutopilotPolicy[] = [
  'tour-safe',
  'destructive-only',
  'confirm',
];

export const resolveTourAutopilotPolicy = (
  permissions: readonly Pick<FeaturePermission, 'widgetType' | 'config'>[] = []
): TourAutopilotPolicy => {
  const value = permissions.find((p) => p.widgetType === 'guided-learning')
    ?.config?.tourAutopilotPolicy;
  return AUTOPILOT_POLICIES.find((p) => p === value) ?? 'tour-safe';
};

const isRisky = (anchor: string, inSandbox: boolean): boolean =>
  isDestructiveAnchor(anchor) ||
  (isPersistsAnchor(anchor) && !(inSandbox && isSandboxedAnchor(anchor)));

export const autopilotGate = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy,
  inSandbox = false
): 'perform' | 'confirm' | 'teacher' => {
  const fallbackOnly = !isTourAnchorId(parseTourAnchorRef(binding.anchor).id);
  if (isRowWildcardRef(binding.anchor) && isPersistsAnchor(binding.anchor))
    return 'teacher';
  const risky = isRisky(binding.anchor, inSandbox);
  if (policy === 'tour-safe')
    return fallbackOnly || risky || binding.teacherMustClick === true
      ? 'teacher'
      : 'perform';
  if (policy === 'destructive-only') {
    const leave =
      binding.teacherMustClick ??
      (fallbackOnly || isDestructiveAnchor(binding.anchor));
    return leave ? 'teacher' : 'perform';
  }
  if (fallbackOnly || binding.teacherMustClick === true) return 'teacher';
  return risky ? 'confirm' : 'perform';
};

export const replayGate = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy,
  inSandbox = false
): 'perform' | 'confirm' | 'teacher' => {
  if (!isRisky(binding.anchor, inSandbox)) return 'perform';
  const gate = autopilotGate(binding, policy, inSandbox);
  return gate === 'perform' ? 'confirm' : gate;
};

export const teacherMustClick = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy
): boolean => autopilotGate(binding, policy) === 'teacher';
