// Professional Learning completion records and certificates (docs/plans/PROFESSIONAL_LEARNING.md L22, L24, L25).
import { escapeHtml } from '@/utils/printHtmlDocument';
import {
  MANDATORY_TOPICS,
  PELSB_CATEGORIES,
} from '@/config/professionalLearningModules';
import { dateText } from '@/config/professionalLearningDelivery';

export const PL_RECORDS_COLLECTION = 'pl_records';

/** A finished module as it was when the person finished it; written only by plProgressV1. */
export interface LearningRecord {
  id: string;
  email: string;
  moduleId: string;
  participant: string;
  title: string;
  provider: string;
  hours: number;
  category: string;
  topics: string[];
  objective: string;
  sponsor: string;
  startedAt: number;
  completedAt: number;
  score: number | null;
  certificateCode: string;
}

export function parseRecord(id: string, data: unknown): LearningRecord | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  if (typeof d.completedAt !== 'number' || typeof d.moduleId !== 'string') {
    return null;
  }
  return {
    id,
    email: str(d.email),
    moduleId: d.moduleId,
    participant: str(d.participant),
    title: str(d.title),
    provider: str(d.provider),
    hours: num(d.hours),
    category: str(d.category),
    topics: Array.isArray(d.topics)
      ? d.topics.filter((t): t is string => typeof t === 'string')
      : [],
    objective: str(d.objective),
    sponsor: str(d.sponsor),
    startedAt: num(d.startedAt) || d.completedAt,
    completedAt: d.completedAt,
    score: typeof d.score === 'number' ? d.score : null,
    certificateCode: str(d.certificateCode),
  };
}

/** The PELSB category as a committee reads it, such as "Staff development (C)". */
export function categoryText(id: string): string {
  const c = PELSB_CATEGORIES.find((x) => x.id === id);
  return c ? `${c.label} (${c.id})` : '';
}

export function topicsText(ids: string[]): string {
  return MANDATORY_TOPICS.filter((t) => ids.includes(t.id))
    .map((t) => t.label)
    .join(', ');
}

/** The fields a Keep Certified upload asks for, one per line (L25). */
export function keepCertifiedText(r: LearningRecord): string {
  const lines: [string, string][] = [
    ['Title', r.title],
    ['Provider', r.provider],
    ['Start date', dateText(r.startedAt)],
    ['End date', dateText(r.completedAt)],
    ['Clock hours', String(r.hours)],
    ['Category', categoryText(r.category)],
    ['Topics', topicsText(r.topics)],
    ['Objective', r.objective],
    ['Certificate code', r.certificateCode],
  ];
  return lines
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n');
}

const CERTIFICATE_STYLES = `
  @page { size: letter landscape; margin: 0.5in; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Lexend, 'Helvetica Neue', Arial, sans-serif; color: #0f172a; }
  .frame { border: 3px solid #2d3f89; border-radius: 12px; padding: 0.55in 0.7in; min-height: 7.3in; display: flex; flex-direction: column; }
  .provider { font-size: 13px; letter-spacing: 0.14em; text-transform: uppercase; color: #2d3f89; font-weight: 600; }
  h1 { font-size: 34px; margin: 10px 0 28px; font-weight: 700; }
  .participant { font-size: 30px; font-weight: 600; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
  .line { font-size: 15px; color: #475569; margin: 14px 0 4px; }
  .title { font-size: 24px; font-weight: 600; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 20px; margin: 28px 0 0; font-size: 14px; }
  dt { color: #475569; }
  dd { margin: 0; }
  .foot { margin-top: auto; padding-top: 28px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 13px; color: #475569; }
  .sponsor { border-top: 1px solid #94a3b8; padding-top: 6px; min-width: 2.8in; }
  .sponsor strong { display: block; color: #0f172a; font-size: 15px; }
  .code { font-family: ui-monospace, Menlo, monospace; font-size: 14px; color: #0f172a; letter-spacing: 0.08em; }
`;

/** The printable certificate for one record (L24): the snapshot fields only, never answers or a score. */
export function certificateDocument(r: LearningRecord): {
  title: string;
  styles: string;
  body: string;
} {
  const e = escapeHtml;
  const facts: [string, string][] = [
    ['Date completed', dateText(r.completedAt)],
    ['Clock hours', String(r.hours)],
    ['Category', categoryText(r.category)],
    ['Topics', topicsText(r.topics)],
    ['Objective', r.objective],
  ];
  const rows = facts
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`)
    .join('');
  return {
    title: `Certificate - ${r.title}`,
    styles: CERTIFICATE_STYLES,
    body: `<div class="frame">
  <div class="provider">${e(r.provider)}</div>
  <h1>Certificate of completion</h1>
  <div class="participant">${e(r.participant)}</div>
  <div class="line">completed</div>
  <div class="title">${e(r.title)}</div>
  <dl>${rows}</dl>
  <div class="foot">
    <div class="sponsor"><strong>${e(r.sponsor)}</strong>Sponsor</div>
    <div>Certificate code <span class="code">${e(r.certificateCode)}</span></div>
  </div>
</div>`,
  };
}
