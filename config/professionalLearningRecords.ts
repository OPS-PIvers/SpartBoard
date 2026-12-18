// Professional Learning completion records and certificates (docs/plans/PROFESSIONAL_LEARNING.md L22, L24, L25).
import { escapeHtml } from '@/utils/printHtmlDocument';
import {
  MANDATORY_TOPICS,
  PELSB_CATEGORIES,
} from '@/config/professionalLearningModules';
import { dateText } from '@/config/professionalLearningDelivery';
import {
  CERTIFICATE_CHECK_PATH,
  certificateCheckUrl,
  qrImageUrl,
} from '@/config/professionalLearning';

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
  /** A finished path's record lists the modules on the route (B18). */
  kind: 'module' | 'path';
  moduleTitles: string[];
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
    kind: d.kind === 'path' ? 'path' : 'module',
    moduleTitles: Array.isArray(d.moduleTitles)
      ? d.moduleTitles.filter((t): t is string => typeof t === 'string')
      : [],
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
    ['Clock hours', r.hours > 0 ? String(r.hours) : ''],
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
  @import url('https://fonts.googleapis.com/css2?family=Lexend:wght@400;500;600;700&family=Roboto:wght@400;500&display=swap');
  @page { size: letter landscape; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; }
  body { font-family: Roboto, Arial, sans-serif; color: #333333; }
  .page { width: 11in; height: 8.5in; padding: 0.35in; }
  .frame { height: 100%; border: 6px solid #1d2a5d; padding: 7px; }
  .inner { position: relative; height: 100%; border: 1.5px solid #ad2122; padding: 0.42in 0.7in 0.36in; display: flex; flex-direction: column; align-items: center; text-align: center; overflow: hidden;
    background: radial-gradient(circle at 0 0, #eaecf5 0, transparent 2.4in), radial-gradient(circle at 100% 100%, #eaecf5 0, transparent 2.4in); }
  .eyebrow { font-family: Lexend, Arial, sans-serif; font-size: 12px; font-weight: 600; letter-spacing: 0.32em; text-transform: uppercase; color: #2d3f89; }
  h1 { font-family: Lexend, Arial, sans-serif; font-size: 46px; font-weight: 700; color: #1d2a5d; margin: 12px 0 0; letter-spacing: 0.01em; }
  .bar { width: 72px; height: 4px; border-radius: 2px; background: #ad2122; margin: 14px 0 22px; }
  .small { font-size: 13px; letter-spacing: 0.18em; text-transform: uppercase; color: #666666; }
  .participant { font-family: Lexend, Arial, sans-serif; font-size: 40px; font-weight: 600; color: #1d2a5d; margin: 8px 0 0; padding: 0 0.4in 8px; border-bottom: 1.5px solid #cccccc; min-width: 5.2in; }
  .title { font-family: Lexend, Arial, sans-serif; font-size: 25px; font-weight: 600; color: #2d3f89; margin: 8px 0 0; max-width: 8.2in; line-height: 1.25; }
  .facts { display: flex; gap: 14px; margin-top: 22px; }
  .fact { background: #eaecf5; border-radius: 8px; padding: 9px 22px; min-width: 1.55in; }
  .fact span { display: block; font-size: 10.5px; letter-spacing: 0.14em; text-transform: uppercase; color: #666666; }
  .fact strong { display: block; font-family: Lexend, Arial, sans-serif; font-size: 17px; font-weight: 600; color: #1d2a5d; margin-top: 2px; }
  .detail { margin-top: 14px; font-size: 13px; line-height: 1.5; color: #333333; max-width: 8in; }
  .detail b { font-weight: 500; color: #666666; }
  .foot { margin-top: auto; width: 100%; display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; gap: 24px; }
  .sign { justify-self: start; text-align: left; min-width: 2.7in; border-top: 1.5px solid #1d2a5d; padding-top: 6px; }
  .sign strong { display: block; font-family: Lexend, Arial, sans-serif; font-size: 16px; font-weight: 600; color: #1d2a5d; }
  .sign span, .code span { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #666666; }
  .code { justify-self: end; text-align: right; }
  .code strong { display: block; font-family: 'Roboto Mono', ui-monospace, Menlo, monospace; font-size: 16px; font-weight: 500; letter-spacing: 0.12em; color: #1d2a5d; margin-top: 2px; }
  .code img { display: block; width: 0.8in; height: 0.8in; margin: 0 0 6px auto; }
  .code em { display: block; font-style: normal; font-size: 10.5px; color: #666666; margin-top: 2px; }
  .seal { width: 1.25in; height: 1.25in; }
`;

/** A district seal: the provider around the ring and the completion year in the middle. */
const sealSvg = (
  provider: string,
  year: number
): string => `<svg class="seal" viewBox="0 0 120 120" aria-hidden="true">
  <defs><path id="ring" d="M60,60 m-41,0 a41,41 0 1,1 82,0 a41,41 0 1,1 -82,0" /></defs>
  <circle cx="60" cy="60" r="58" fill="#2d3f89" />
  <circle cx="60" cy="60" r="53" fill="none" stroke="#ffffff" stroke-width="1" />
  <circle cx="60" cy="60" r="31" fill="#1d2a5d" stroke="#ad2122" stroke-width="3" />
  <text font-family="Lexend, Arial, sans-serif" font-size="8" font-weight="600" fill="#ffffff"><textPath href="#ring" textLength="250" lengthAdjust="spacing">${escapeHtml(provider.toUpperCase())} · PROFESSIONAL LEARNING ·</textPath></text>
  <text x="60" y="58" text-anchor="middle" font-family="Lexend, Arial, sans-serif" font-size="6.5" font-weight="600" letter-spacing="1" fill="#e5c7c7">COMPLETED</text>
  <text x="60" y="75" text-anchor="middle" font-family="Lexend, Arial, sans-serif" font-size="17" font-weight="700" fill="#ffffff">${year}</text>
</svg>`;

/** The printable certificate for one record (L24): the snapshot fields only, never answers or a score. */
export function certificateDocument(
  r: LearningRecord,
  /** The site's origin, for the QR code and check link; none leaves them off. */
  origin = ''
): {
  title: string;
  styles: string;
  body: string;
} {
  const e = escapeHtml;
  const check =
    origin && r.certificateCode
      ? `<img src="${e(qrImageUrl(certificateCheckUrl(origin, r.certificateCode)))}" alt="" />`
      : '';
  const checkAt = origin
    ? `<em>Check at ${e(origin.replace(/^https?:\/\//, ''))}${CERTIFICATE_CHECK_PATH}</em>`
    : '';
  const facts: [string, string][] = [
    ['Date completed', dateText(r.completedAt)],
    ['Clock hours', r.hours > 0 ? String(r.hours) : ''],
    ['Category', categoryText(r.category)],
  ];
  const factHtml = facts
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<div class="fact"><span>${e(k)}</span><strong>${e(v)}</strong></div>`
    )
    .join('');
  const details: [string, string][] = [
    ['Includes', r.moduleTitles.join(', ')],
    ['Topics', topicsText(r.topics)],
    ['Objective', r.objective],
  ];
  const detailHtml = details
    .filter(([, v]) => v)
    .map(([k, v]) => `<div><b>${e(k)}:</b> ${e(v)}</div>`)
    .join('');
  return {
    title: `Certificate - ${r.title}`,
    styles: CERTIFICATE_STYLES,
    body: `<div class="page"><div class="frame"><div class="inner">
  <div class="eyebrow">${e(r.provider)} · Professional Learning</div>
  <h1>Certificate of Completion</h1>
  <div class="bar"></div>
  <div class="small">Presented to</div>
  <div class="participant">${e(r.participant)}</div>
  <div class="small" style="margin-top:16px">for completing</div>
  <div class="title">${e(r.title)}</div>
  <div class="facts">${factHtml}</div>
  <div class="detail">${detailHtml}</div>
  <div class="foot">
    <div class="sign"><strong>${e(r.sponsor)}</strong><span>Sponsor</span></div>
    ${sealSvg(r.provider, new Date(r.completedAt).getFullYear())}
    <div class="code">${check}<span>Certificate code</span><strong>${e(r.certificateCode)}</strong>${checkAt}</div>
  </div>
</div></div></div>`,
  };
}

/** The public fields of a certificate, as its check page shows them (L24). */
export type CheckedCertificate = Omit<
  LearningRecord,
  'id' | 'email' | 'moduleId' | 'startedAt' | 'score' | 'certificateCode'
>;

export function parseCertificate(data: unknown): CheckedCertificate | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.completedAt !== 'number') return null;
  const r = parseRecord('', { ...d, moduleId: '' });
  if (!r) return null;
  return {
    participant: r.participant,
    title: r.title,
    provider: r.provider,
    hours: r.hours,
    category: r.category,
    topics: r.topics,
    objective: r.objective,
    sponsor: r.sponsor,
    completedAt: r.completedAt,
    kind: r.kind,
    moduleTitles: r.moduleTitles,
  };
}

/** A checked certificate's fields in the order the printed one shows them, empty ones left out. */
export function certificateFields(c: CheckedCertificate): [string, string][] {
  const fields: [string, string][] = [
    ['Participant', c.participant],
    ['Title', c.title],
    ['Provider', c.provider],
    ['Date completed', dateText(c.completedAt)],
    ['Clock hours', c.hours > 0 ? String(c.hours) : ''],
    ['Category', categoryText(c.category)],
    ['Topics', topicsText(c.topics)],
    ['Includes', c.moduleTitles.join(', ')],
    ['Objective', c.objective],
    ['Sponsor', c.sponsor],
  ];
  return fields.filter(([, v]) => v);
}
