import {
  isPlcRouteSection,
  resolvePlcSection,
  type PlcSectionId,
} from '@/components/plc/sections';

export interface ParsedPlcPath {
  plcId: string | null;
  section: PlcSectionId;
  meetingId: string | null;
  assessmentId: string | null;
  docId: string | null;
}

export function isPlcRoute(pathname: string): boolean {
  return pathname === '/plc' || pathname.startsWith('/plc/');
}

export function parsePlcPath(pathname: string): ParsedPlcPath {
  const fallback: ParsedPlcPath = {
    plcId: null,
    section: 'home',
    meetingId: null,
    assessmentId: null,
    docId: null,
  };
  if (!isPlcRoute(pathname)) return fallback;

  const segments = pathname
    .replace(/^\/plc/, '')
    .split('/')
    .filter((s) => s.length > 0)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });

  const plcId = segments[0] ?? null;
  if (!plcId) return fallback;

  const rawSection = segments[1];
  const section: PlcSectionId =
    rawSection !== undefined && isPlcRouteSection(rawSection)
      ? resolvePlcSection(rawSection)
      : 'home';

  const meetingId =
    rawSection === 'meeting' && segments[2] ? segments[2] : null;
  const assessmentId =
    rawSection === 'assessments' && segments[2] ? segments[2] : null;

  const docId = rawSection === 'docs' && segments[2] ? segments[2] : null;

  return { plcId, section, meetingId, assessmentId, docId };
}

export const SPA_NAVIGATE_EVENT = 'spa:navigate';

export function spaNavigate(path: string, state: unknown = null): void {
  if (typeof window === 'undefined') return;
  window.history.pushState(state, '', path);
  window.dispatchEvent(new Event(SPA_NAVIGATE_EVENT));
}

export function spaReplace(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', path);
  window.dispatchEvent(new Event(SPA_NAVIGATE_EVENT));
}

export function buildPlcPath(
  plcId: string,
  section: PlcSectionId = 'home',
  meetingId?: string | null
): string {
  const id = encodeURIComponent(plcId);
  if (section === 'home') return `/plc/${id}`;
  if (section === 'meeting' && meetingId) {
    return `/plc/${id}/meeting/${encodeURIComponent(meetingId)}`;
  }
  return `/plc/${id}/${section}`;
}

export function buildPlcAssessmentPath(
  plcId: string,
  assessmentId: string
): string {
  return `${buildPlcPath(plcId, 'assessments')}/${encodeURIComponent(assessmentId)}`;
}

export function buildPlcDocPath(plcId: string, docId: string): string {
  return `${buildPlcPath(plcId, 'docs')}/${encodeURIComponent(docId)}`;
}
