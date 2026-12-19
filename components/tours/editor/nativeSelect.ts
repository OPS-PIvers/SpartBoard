import type { GuidedLearningTourBinding } from '@/types';
import { findTourAnchor } from '@/components/tours/resolveTourAnchor';
import type { TourSlots } from '@/components/tours/tourSession';

export interface SelectChoice {
  value: string;
  label: string;
}

export function nativeSelectOf(
  binding: GuidedLearningTourBinding | undefined,
  slots: TourSlots = {}
): HTMLSelectElement | null {
  if (typeof document === 'undefined' || !binding?.anchor) return null;
  const el = findTourAnchor(binding, { slots });
  if (!el) return null;
  return el instanceof HTMLSelectElement ? el : el.querySelector('select');
}

export const selectChoices = (el: HTMLSelectElement): SelectChoice[] =>
  Array.from(el.options).map((o) => ({
    value: o.value,
    label: o.textContent?.replace(/\s+/g, ' ').trim() || o.value,
  }));

function isDropdownAnchor(
  binding: GuidedLearningTourBinding,
  slots: TourSlots
): boolean {
  if (typeof document === 'undefined' || !binding.anchor) return false;
  const el = findTourAnchor(binding, { slots });
  if (!el) return false;
  if (el instanceof HTMLSelectElement) return true;
  const controls = el.querySelectorAll('select, input, textarea, button');
  return controls.length === 1 && controls[0] instanceof HTMLSelectElement;
}

export function asChoiceStep(
  binding: GuidedLearningTourBinding,
  slots: TourSlots = {}
): GuidedLearningTourBinding {
  if (binding.action !== 'click' || !isDropdownAnchor(binding, slots))
    return binding;
  const next: GuidedLearningTourBinding = { ...binding, action: 'select' };
  delete next.value;
  return next;
}
