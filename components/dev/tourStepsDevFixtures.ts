// Seeded web and Live tour steps with drawn pictures, shared by the dev harnesses. Dev builds only.
import type {
  GuidedLearningSet,
  GuidedLearningStep,
  WebTourMessageStep,
} from '@/types';
import type { WebTourStep } from '@/components/widgets/GuidedLearning/utils/liveTour';

type Box = { x: number; y: number; w: number; h: number };

export interface Fixture {
  title: string;
  text: string;
  action: 'click' | 'observe' | 'type';
  name: string;
  box: Box;
  /** Shown only on some boards or pages. */
  only?: boolean;
  /** No picture at all. */
  bare?: boolean;
  /** The picture fails to load. */
  broken?: boolean;
  /** Picture with no place for the target (older recordings). */
  unplaced?: boolean;
  /** A Message step: words only. */
  message?: boolean;
  /** The site this step is on; defaults to the first tour's. */
  host?: string;
}

export const WEB: Fixture[] = [
  {
    title: 'Open Add Materials',
    text: 'Every handout, link and quiz for this course starts here.',
    action: 'click',
    name: 'Add Materials',
    box: { x: 0.43, y: 0.2, w: 0.1, h: 0.045 },
  },
  {
    title: 'Choose Add File',
    text: 'Pick a file from your computer or Google Drive.',
    action: 'click',
    name: 'Add File',
    box: { x: 0.43, y: 0.27, w: 0.12, h: 0.04 },
  },
  {
    title:
      'Allow pop-ups for this site, then pick the file you want students to open first in a course that already has many materials',
    text: 'If a banner asks you to allow pop-ups, choose Allow. Chrome remembers this for the site, so you only do it once. Long tips wrap onto as many lines as they need and never push the picture off the page. Paste this address into the box: https://learning.example.org/course/123456789/materials/upload?session=abcdefghijklmnopqrstuvwxyz0123456789',
    action: 'observe',
    name: 'Banner',
    box: { x: 0.2, y: 0.12, w: 0.55, h: 0.07 },
    only: true,
  },
  {
    title: 'Name the material',
    text: 'Students see this name in the course list.',
    action: 'type',
    name: 'Title',
    box: { x: 0.38, y: 0.42, w: 0.28, h: 0.045 },
    unplaced: true,
  },
  {
    title: 'Add a due date',
    text: 'Optional. Skip it for reference material.',
    action: 'click',
    name: 'Due date',
    box: { x: 0.38, y: 0.5, w: 0.2, h: 0.045 },
    bare: true,
  },
  {
    title: 'Check the preview',
    text: 'The preview matches what students see.',
    action: 'click',
    name: 'Preview',
    box: { x: 0.2, y: 0.6, w: 0.3, h: 0.2 },
    broken: true,
  },
  {
    title: 'Find it in the list',
    text: 'New materials appear at the top.',
    action: 'observe',
    name: 'Materials',
    box: { x: 0.2, y: 0.55, w: 0.55, h: 0.3 },
  },
];

const NOBOX = { x: 0.4, y: 0.4, w: 0.1, h: 0.05 };
const GEMINI = 'gemini.google.com';
const CLAUDE = 'claude.ai';

export const CROSS: Fixture[] = [
  {
    title: 'Welcome',
    text: 'In this tour you build a skill in Gemini and add it to Claude.',
    action: 'observe',
    name: '',
    box: NOBOX,
    message: true,
  },
  {
    title: 'Ask Gemini to write the skill',
    text: 'Describe what the skill should do, then send it.',
    action: 'type',
    name: 'Ask Gemini',
    box: { x: 0.3, y: 0.78, w: 0.4, h: 0.07 },
    host: GEMINI,
  },
  {
    title: 'Download the file',
    text: 'Choose the download button under the reply.',
    action: 'click',
    name: 'Download',
    box: { x: 0.62, y: 0.55, w: 0.1, h: 0.045 },
    host: GEMINI,
  },
  {
    title: 'Now we move over to Claude',
    text: 'Keep the file you just downloaded handy.',
    action: 'observe',
    name: '',
    box: NOBOX,
    message: true,
  },
  {
    title: 'Open Skills',
    text: 'It is in the Customize menu.',
    action: 'click',
    name: 'Skills',
    box: { x: 0.43, y: 0.27, w: 0.12, h: 0.04 },
    host: CLAUDE,
  },
  {
    title: 'Upload the skill',
    text: 'Pick the file from your Downloads folder.',
    action: 'click',
    name: 'Upload',
    box: { x: 0.43, y: 0.42, w: 0.12, h: 0.04 },
    host: CLAUDE,
  },
  {
    title: 'You are done',
    text: 'The skill now shows in your list. Turn it on to use it.',
    action: 'observe',
    name: '',
    box: NOBOX,
    message: true,
  },
];

export const LIVE: Fixture[] = [
  {
    title: 'Open the Dock',
    text: 'Every tool lives here. **Tap the arrow** to open it.',
    action: 'click',
    name: 'Dock',
    box: { x: 0.35, y: 0.88, w: 0.3, h: 0.1 },
  },
  {
    title: 'Pick the Timer',
    text: 'It opens on your board right away.',
    action: 'click',
    name: 'Timer',
    box: { x: 0.45, y: 0.5, w: 0.1, h: 0.12 },
  },
  {
    title: 'Set the minutes',
    text: 'Type a number or use the arrows.',
    action: 'type',
    name: 'Minutes',
    box: { x: 0.3, y: 0.3, w: 0.2, h: 0.1 },
    only: true,
    unplaced: true,
  },
  {
    title: 'Start the timer',
    text: 'Students see the countdown from across the room.',
    action: 'click',
    name: 'Start',
    box: { x: 0.55, y: 0.6, w: 0.12, h: 0.08 },
    bare: true,
  },
];

const VW = 1440;
const VH = 900;

const cropOf = (box: Box) => {
  const tw = box.w * VW;
  const th = box.h * VH;
  const w = Math.min(Math.max(tw + 400, 640), VW);
  const h = Math.min(Math.max(th + 400, 360), VH);
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  return {
    x: clamp(box.x * VW + tw / 2 - w / 2, VW - w),
    y: clamp(box.y * VH + th / 2 - h / 2, VH - h),
    w,
    h,
  };
};

const placedIn = (box: Box) => {
  const c = cropOf(box);
  return {
    target: {
      x: (box.x * VW - c.x) / c.w,
      y: (box.y * VH - c.y) / c.h,
      w: (box.w * VW) / c.w,
      h: (box.h * VH) / c.h,
    },
    cssW: c.w,
    w: 1280,
    h: Math.round((1280 * c.h) / c.w),
  };
};

export const draw = (kind: 'web' | 'live', f: Fixture): Promise<Blob> => {
  const crop = cropOf(f.box);
  const out = document.createElement('canvas');
  out.width = 1280;
  out.height = Math.round((1280 * crop.h) / crop.w);
  const ctx = out.getContext('2d');
  if (!ctx) return Promise.reject(new Error('No canvas'));
  ctx.scale(out.width / crop.w, out.width / crop.w);
  ctx.translate(-crop.x, -crop.y);
  if (kind === 'web') {
    ctx.fillStyle = '#f4f6f9';
    ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = '#1f3a5f';
    ctx.fillRect(0, 0, VW, 56);
    ctx.fillStyle = '#e7ebf1';
    ctx.fillRect(0, 56, 240, VH - 56);
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 28px sans-serif';
    ctx.fillText('Biology 7: Materials', 280, 120);
  } else {
    const g = ctx.createLinearGradient(0, 0, VW, VH);
    g.addColorStop(0, '#312e81');
    g.addColorStop(1, '#0f766e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(120, 120, 420, 300);
    ctx.fillRect(900, 160, 360, 260);
  }
  ctx.fillStyle = kind === 'web' ? '#2563eb' : '#ffffff';
  ctx.beginPath();
  ctx.roundRect(f.box.x * VW, f.box.y * VH, f.box.w * VW, f.box.h * VH, 8);
  ctx.fill();
  ctx.fillStyle = kind === 'web' ? '#ffffff' : '#1e1b4b';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(
    f.name,
    f.box.x * VW + 14,
    f.box.y * VH + (f.box.h * VH) / 2 + 6
  );
  return new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('No blob'))))
  );
};

export const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
    r.onerror = () => reject(r.error ?? new Error('Could not read'));
    r.readAsDataURL(blob);
  });

export const many = (list: Fixture[]): Fixture[] =>
  Array.from({ length: 14 }, (_, i) => {
    const base = list[i % list.length];
    return {
      ...base,
      title: `${i + 1}. ${base.title}`,
      only: i === 5,
      bare: false,
      broken: false,
    };
  });

export const stepId = (kind: string, i: number) => `${kind}-${i}`;

export const webTour = (
  list: Fixture[]
): (WebTourStep | WebTourMessageStep)[] =>
  list.map(
    (f, i) =>
      ({
        id: stepId('web', i),
        xPct: 50,
        yPct: 50,
        imageIndex: 0,
        interactionType: 'tooltip',
        label: f.title,
        text: f.text,
        ...(f.message ? { message: true } : {}),
        ...(f.message
          ? {}
          : {
              web: {
                urlPattern: `https://${f.host ?? 'learning.example.org'}/course/*/materials`,
                action: f.action,
                locator: {
                  role: 'button',
                  name: f.name,
                  ...(f.unplaced ? {} : { box: f.box }),
                },
                ...(f.only ? { showWhen: [{ kind: 'present' }] } : {}),
                ...(f.bare
                  ? {}
                  : {
                      picture: {
                        path: `p/${i}`,
                        ...placedIn(f.box),
                        ...(f.unplaced
                          ? { target: undefined, cssW: undefined }
                          : {}),
                      },
                    }),
              },
            }),
      }) as unknown as WebTourStep
  );

export const liveSet = (
  list: Fixture[],
  urls: Record<string, string>
): GuidedLearningSet => ({
  id: 'live-dev',
  title: 'Run a timer',
  imageUrls: [],
  mode: 'tour',
  createdAt: 1,
  updatedAt: 1,
  steps: list.map((f, i): GuidedLearningStep => {
    const id = stepId('live', i);
    const p = placedIn(f.box);
    return {
      id,
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'tooltip',
      label: f.title,
      text: f.text,
      tour: {
        anchor: `dock.step-${i}`,
        action: f.action === 'observe' ? 'observe' : 'click',
        ...(f.only
          ? { showWhen: [{ kind: 'widget-open', type: 'timer' }] }
          : {}),
        ...(f.bare || !urls[id]
          ? {}
          : {
              thumbnail: {
                url: urls[id],
                anchor: `dock.step-${i}`,
                w: p.w,
                h: p.h,
                ...(f.unplaced ? {} : { target: p.target }),
              },
            }),
      },
    } as unknown as GuidedLearningStep;
  }),
});
