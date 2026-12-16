import type { FurnitureItem, SeatingChartConfig, SeatingPlan } from '@/types';
import { isSeatPiece, seatCapacity } from './roomModel';

export type Seats = Record<string, string>;

/** Student ids of each class, for splitting seats saved before per-class seats. */
export type ClassMembers = ReadonlyMap<string, ReadonlySet<string>>;

const only = (seats: Seats, ids: ReadonlySet<string> | undefined): Seats =>
  ids
    ? Object.fromEntries(Object.entries(seats).filter(([s]) => ids.has(s)))
    : seats;

/** The seats of one class; boards from before per-class seats read the shared seats of this class's students. */
export const seatsForClass = (
  config: Partial<SeatingChartConfig>,
  rosterId: string | null | undefined,
  members?: ClassMembers
): Seats => {
  if (config.rosterMode === 'custom' || !rosterId)
    return config.assignments ?? {};
  const byClass = config.assignmentsByClass;
  if (!byClass) return only(config.assignments ?? {}, members?.get(rosterId));
  return byClass[rosterId] ?? {};
};

/** Config patch that saves one class's seats. `assignments` mirrors the class on screen. */
export const seatsPatch = (
  config: Partial<SeatingChartConfig>,
  rosterId: string | null | undefined,
  seats: Seats,
  members?: ClassMembers
): Partial<SeatingChartConfig> => {
  if (config.rosterMode === 'custom' || !rosterId)
    return { assignments: seats };
  // First per-class save on an old board: every other class keeps its own students' seats.
  const base: Record<string, Seats> = config.assignmentsByClass ?? {};
  if (!config.assignmentsByClass)
    for (const [id, ids] of members ?? [])
      if (id !== rosterId) {
        const theirs = only(config.assignments ?? {}, ids);
        if (Object.keys(theirs).length > 0) base[id] = theirs;
      }
  return {
    assignments: seats,
    assignmentsByClass: { ...base, [rosterId]: seats },
  };
};

/**
 * Puts a student on a seat. A one-person seat that holds someone swaps them
 * into the mover's old seat (or off the chart if the mover had none).
 */
export const placeStudent = (
  seats: Seats,
  studentId: string,
  seatId: string | null,
  furniture: FurnitureItem[]
): Seats => {
  const next = { ...seats };
  const from = next[studentId];
  if (seatId === null) {
    delete next[studentId];
    return next;
  }
  if (from === seatId) return next;
  const seat = furniture.find((f) => f.id === seatId);
  if (!seat || !isSeatPiece(seat)) return next;
  next[studentId] = seatId;
  if (seatCapacity(seat) === 1) {
    for (const [other, s] of Object.entries(seats)) {
      if (other === studentId || s !== seatId) continue;
      if (from) next[other] = from;
      else delete next[other];
    }
  }
  return next;
};

/** Seats that still point at furniture on the board. */
export const liveSeats = (seats: Seats, furniture: FurnitureItem[]): Seats => {
  const ids = new Set(furniture.map((f) => f.id));
  return Object.fromEntries(
    Object.entries(seats).filter(([, s]) => ids.has(s))
  );
};

/** Plans saved for this class (plans from before per-class seats show for every class). */
export const plansForClass = (
  config: Partial<SeatingChartConfig>,
  rosterId: string | null | undefined
): SeatingPlan[] =>
  (config.savedPlans ?? []).filter(
    (p) => !p.rosterId || !rosterId || p.rosterId === rosterId
  );

/**
 * Runs a seating-plan change written for one shared seat list against one
 * class: the class's plans and seats go in, and the patch comes back with the
 * other classes' plans kept and the seats saved for this class.
 */
export const withClassPlans = (
  config: SeatingChartConfig,
  rosterId: string | null | undefined,
  change: (view: SeatingChartConfig) => Partial<SeatingChartConfig> | null,
  members?: ClassMembers
): Partial<SeatingChartConfig> | null => {
  const mine = plansForClass(config, rosterId);
  const mineIds = new Set(mine.map((p) => p.id));
  const view: SeatingChartConfig = {
    ...config,
    assignments: seatsForClass(config, rosterId, members),
    savedPlans: mine,
    activePlanId:
      config.activePlanId && mineIds.has(config.activePlanId)
        ? config.activePlanId
        : null,
  };
  const patch = change(view);
  if (!patch) return null;
  const out: Partial<SeatingChartConfig> = {};
  if (patch.savedPlans) {
    const others = (config.savedPlans ?? []).filter((p) => !mineIds.has(p.id));
    out.savedPlans = [
      ...others,
      ...patch.savedPlans.map((p) =>
        rosterId && !p.rosterId ? { ...p, rosterId } : p
      ),
    ];
  }
  if ('activePlanId' in patch) out.activePlanId = patch.activePlanId ?? null;
  if (patch.assignments)
    Object.assign(
      out,
      seatsPatch(config, rosterId, patch.assignments, members)
    );
  return out;
};
