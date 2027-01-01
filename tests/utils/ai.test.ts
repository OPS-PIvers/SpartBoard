/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/require-await */
/* eslint-disable @typescript-eslint/no-unsafe-call */

import { widgetSize } from '@/functions/src/shared/boardLayout/widgetSizes';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { httpsCallable } from 'firebase/functions';
import {
  extractTextWithGemini,
  generateDashboardLayout,
  generateFlashcards,
  generateMiniAppCode,
  generatePoll,
  generateQuiz,
  generateVideoActivity,
  generateGuidedLearning,
  recommendVideoForActivity,
} from '@/utils/ai';

vi.mock('firebase/functions', () => {
  return {
    getFunctions: vi.fn(),
    httpsCallable: vi.fn().mockImplementation((_functions, name, _options) => {
      return async (data: any) => {
        if (name === 'generateGuidedLearning') {
          if (data.prompt && data.prompt.includes('invalid-response')) {
            return { data: {} };
          }
          if (data.prompt && data.prompt.includes('FAIL')) {
            throw new Error('Simulated API Failure');
          }
          if (data.prompt && data.prompt.includes('no-steps')) {
            return { data: { suggestedTitle: 'Title', steps: [] } };
          }
          if (data.prompt && data.prompt.includes('invalid-steps')) {
            return {
              data: {
                suggestedTitle: 'Title',
                steps: [{ invalidKey: 'invalidValue' }],
              },
            };
          }
          if (data.prompt && data.prompt.includes('clamp-imageindex')) {
            return {
              data: {
                suggestedTitle: 'Learning Module',
                suggestedMode: 'guided',
                steps: [
                  {
                    id: 'step-1',
                    xPct: 50,
                    yPct: 50,
                    interactionType: 'tooltip',
                    imageIndex: 5,
                    text: 'Step 1',
                  },
                ],
              },
            };
          }
          return {
            data: {
              suggestedTitle: 'Learning Module',
              suggestedMode: 'guided',
              steps: [
                {
                  id: 'step-1',
                  xPct: 50,
                  yPct: 50,
                  interactionType: 'tooltip',
                  text: 'Step 1',
                },
              ],
            },
          };
        }
        if (
          name === 'generateVideoActivity' ||
          name === 'transcribeVideoWithGemini'
        ) {
          if (data.url.includes('timeout')) {
            throw Object.assign(new Error('deadline exceeded'), {
              code: 'functions/deadline-exceeded',
            });
          }

          if (data.url.includes('invalid-response')) {
            return { data: {} };
          }

          return {
            data: {
              title: 'Video Activity',
              questions: [
                {
                  text: 'Question 1',
                  timestamp: 12,
                },
              ],
            },
          };
        }
        if (
          (data.prompt && data.prompt.includes('FAIL')) ||
          (data.image && data.image.includes('FAIL'))
        ) {
          throw new Error('Simulated API Failure');
        }

        if (data.type === 'poll') {
          if (data.prompt.includes('invalid-response')) {
            return { data: {} };
          }
          return {
            data: {
              question: 'Mock Poll Question?',
              options: ['Option 1', 'Option 2', 'Option 3', 'Option 4'],
            },
          };
        }

        if (data.type === 'dashboard-layout') {
          if (data.layoutMode === 'templates') {
            if (data.prompt.includes('old-server')) {
              return { data: { widgets: [{ type: 'clock', config: {} }] } };
            }
            if (data.prompt.includes('unknown-template')) {
              return { data: { templateId: 'nope', slots: [] } };
            }
            return {
              data: {
                templateId: 'review-game',
                slots: [
                  { zoneId: 'side', widgetType: 'clock', config: {} },
                  {
                    zoneId: 'main',
                    widgetType: 'poll',
                    config: { question: 'Test?' },
                  },
                  { zoneId: 'main', widgetType: 'clock', config: {} },
                  { zoneId: 'side', widgetType: 'scoreboard', config: {} },
                  { zoneId: 'nowhere', widgetType: 'dice', config: {} },
                  { zoneId: 'side', widgetType: 'invalid-type' },
                ],
              },
            };
          }
          if (data.prompt.includes('invalid-response')) {
            return { data: {} };
          }
          if (data.prompt.includes('stray-placement')) {
            return {
              data: {
                widgets: [
                  {
                    type: 'clock',
                    config: {},
                    placement: { xProp: 0, yProp: 0, wProp: 1, hProp: 1 },
                  },
                ],
              },
            };
          }
          if (data.prompt.includes('invalid-types')) {
            return {
              data: {
                widgets: [{ type: 'invalid-type', config: {} }],
              },
            };
          }
          if (data.prompt.includes('no-widgets')) {
            return {
              data: {
                widgets: [],
              },
            };
          }
          return {
            data: {
              widgets: [
                { type: 'clock', config: { format: '12h' } },
                { type: 'poll', config: { question: 'Test?' } },
              ],
            },
          };
        }

        if (data.type === 'quiz') {
          if (data.prompt.includes('invalid-response')) {
            return { data: {} };
          }
          return {
            data: {
              title: 'Mock Quiz',
              questions: [
                {
                  text: 'Question 1',
                  type: 'multiple-choice',
                  correctAnswer: 'A',
                  incorrectAnswers: ['B', 'C'],
                },
              ],
            },
          };
        }

        if (data.type === 'video-activity-recommend') {
          if (data.prompt.includes('refuse')) {
            return {
              data: { videoId: '', title: '', rationale: 'Topic too vague.' },
            };
          }
          if (data.prompt.includes('hallucinate')) {
            return {
              data: { videoId: 'short', title: 'Bad', rationale: 'x' },
            };
          }
          if (data.prompt.includes('garbage')) {
            return { data: {} };
          }
          return {
            data: {
              videoId: 'abcDEF12345',
              title: 'Photosynthesis Crash Course',
              rationale: 'Aligned with 6th-grade life science standards.',
            },
          };
        }

        if (data.type === 'ocr') {
          if (data.image && data.image.includes('invalid-response')) {
            return { data: {} };
          }
          return {
            data: {
              text: 'Extracted Text',
            },
          };
        }

        if (data.prompt && data.prompt.includes('invalid-response')) {
          return { data: {} };
        }

        return {
          data: {
            title: 'Mock App',
            html: '<div>Mock App HTML</div>',
          },
        };
      };
    }),
  };
});

vi.mock('@/config/firebase', () => ({
  functions: {},
}));

vi.mock('@/config/tools', () => ({
  TOOLS: [
    { type: 'clock', icon: 'mock', label: 'Clock', color: 'bg-blue-500' },
    { type: 'poll', icon: 'mock', label: 'Poll', color: 'bg-orange-500' },
  ],
}));

describe('generateMiniAppCode', () => {
  it('generates app code successfully', async () => {
    const result = await generateMiniAppCode('Make a calculator');
    expect(result).toEqual({
      title: 'Mock App',
      html: '<div>Mock App HTML</div>',
    });
  });

  it('throws formatted error on failure', async () => {
    await expect(generateMiniAppCode('FAIL')).rejects.toThrow(
      "Couldn't make this app. Check your connection and try again."
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(generateMiniAppCode('invalid-response')).rejects.toThrow(
      'Invalid response format from AI'
    );
  });
});

describe('generatePoll', () => {
  it('generates poll successfully', async () => {
    const result = await generatePoll('Photosynthesis');
    expect(result).toEqual({
      question: 'Mock Poll Question?',
      options: ['Option 1', 'Option 2', 'Option 3', 'Option 4'],
    });
  });

  it('throws formatted error on failure', async () => {
    await expect(generatePoll('FAIL')).rejects.toThrow(
      "Couldn't make this poll. Check your connection and try again."
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(generatePoll('invalid-response')).rejects.toThrow(
      'Invalid response format from AI'
    );
  });
});

describe('generateDashboardLayout with board templates', () => {
  const screen = { w: 1920, h: 1080 };

  it('asks for template mode and places each slot on its zone', async () => {
    const result = await generateDashboardLayout('Review', { screen });
    expect(httpsCallable).toHaveBeenCalled();
    expect(result.map((w) => w.type)).toEqual(['clock', 'poll']);
    for (const widget of result) {
      expect(widget.gridConfig).toBeUndefined();
      const p = widget.placement;
      expect(p).toBeDefined();
      if (!p) continue;
      expect(p.xProp).toBeGreaterThanOrEqual(0);
      expect(p.yProp).toBeGreaterThanOrEqual(0);
      expect(p.xProp + p.wProp).toBeLessThanOrEqual(1 + 1e-9);
      expect(p.yProp + p.hProp).toBeLessThanOrEqual(1 + 1e-9);
      expect(p.aspectRatio).toBeGreaterThan(0);
    }
    const [side, main] = result.map((w) => w.placement);
    expect(side && main && side.xProp < main.xProp).toBe(true);
    expect(result[1].config).toEqual({ question: 'Test?' });
  });

  it('arranges by widget size when board arranging is on', async () => {
    const result = await generateDashboardLayout('Review', {
      screen,
      arranged: true,
    });
    const [clock, poll] = result.map((w) => w.placement);
    if (!clock || !poll) throw new Error('Both widgets need a place');
    expect(clock.aspectRatio).toBeLessThan(widgetSize('clock').widest * 1.05);
    expect(poll.aspectRatio).toBeLessThan(widgetSize('poll').widest * 1.05);
    expect(poll.wProp * poll.hProp).toBeGreaterThan(clock.wProp * clock.hProp);
  });

  it('drops widgets the teacher cannot use', async () => {
    const result = await generateDashboardLayout('Review', {
      screen,
      canUseWidget: (type) => type !== 'clock',
    });
    expect(result.map((w) => w.type)).toEqual(['poll']);
  });

  it('sends only the widget types the teacher can use', async () => {
    const call = vi.fn().mockResolvedValue({
      data: {
        templateId: 'review-game',
        slots: [{ zoneId: 'main', widgetType: 'poll', config: {} }],
      },
    });
    vi.mocked(httpsCallable).mockImplementationOnce(() => call as never);
    await generateDashboardLayout('Review', {
      screen,
      canUseWidget: (type) => type !== 'clock',
    });
    expect(call).toHaveBeenCalledWith({
      type: 'dashboard-layout',
      prompt: 'Review',
      layoutMode: 'templates',
      allowedWidgets: ['poll'],
    });
  });

  it('falls back to grid cells when the server answers the old way', async () => {
    const result = await generateDashboardLayout('old-server', { screen });
    expect(result).toEqual([{ type: 'clock', config: {} }]);
  });

  it('never passes a placement through on the grid path', async () => {
    const result = await generateDashboardLayout('stray-placement');
    expect(result).toEqual([{ type: 'clock', config: {} }]);
  });

  it('rejects an unknown template', async () => {
    await expect(
      generateDashboardLayout('unknown-template', { screen })
    ).rejects.toThrow('Invalid response format from AI');
  });

  it('does not ask for template mode without options', async () => {
    const result = await generateDashboardLayout('Math lesson');
    expect(result.every((w) => w.placement === undefined)).toBe(true);
  });
});

describe('generateDashboardLayout', () => {
  it('generates layout successfully with valid widgets', async () => {
    const result = await generateDashboardLayout('Math lesson');
    expect(result).toHaveLength(2);
    expect(result[0].type).toBe('clock');
    expect(result[1].type).toBe('poll');
  });

  it('filters out invalid widget types', async () => {
    await expect(generateDashboardLayout('invalid-types')).rejects.toThrow(
      'AI generated invalid widget types.'
    );
  });

  it('throws error when no widgets generated', async () => {
    await expect(generateDashboardLayout('no-widgets')).rejects.toThrow(
      "AI couldn't generate any widgets for this description. Try a more specific lesson plan."
    );
  });

  it('throws formatted error on failure', async () => {
    await expect(generateDashboardLayout('FAIL')).rejects.toThrow(
      "Couldn't make this layout. Check your connection and try again."
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(generateDashboardLayout('invalid-response')).rejects.toThrow(
      'Invalid response format from AI'
    );
  });
});

describe('generateQuiz', () => {
  it('generates quiz successfully', async () => {
    const result = await generateQuiz('Science', { MC: 5 });
    expect(result.title).toBe('Mock Quiz');
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].text).toBe('Question 1');
  });

  it('throws formatted error on failure', async () => {
    await expect(generateQuiz('FAIL', { MC: 5 })).rejects.toThrow(
      "Couldn't draft this quiz. Check your connection and try again."
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(generateQuiz('invalid-response', { MC: 5 })).rejects.toThrow(
      'Invalid response format from AI'
    );
  });
});

describe('extractTextWithGemini', () => {
  it('extracts text successfully', async () => {
    const result = await extractTextWithGemini('base64image');
    expect(result).toBe('Extracted Text');
  });

  it('throws formatted error on failure', async () => {
    await expect(extractTextWithGemini('FAIL')).rejects.toThrow(
      "Couldn't read the text. Check your connection and try again."
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(extractTextWithGemini('invalid-response')).rejects.toThrow(
      'Invalid response format from AI'
    );
  });
});

describe('generateGuidedLearning', () => {
  const img = (caption?: string) => [
    { base64: 'base64', mimeType: 'image/jpeg', caption },
  ];

  it('generates guided learning successfully', async () => {
    const result = await generateGuidedLearning(img(), 'prompt');
    expect(result.suggestedTitle).toBe('Learning Module');
    expect(result.suggestedMode).toBe('guided');
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].interactionType).toBe('tooltip');
  });

  it('coerces an out-of-range imageIndex to 0 without dropping the step', async () => {
    const result = await generateGuidedLearning(img(), 'clamp-imageindex');
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].imageIndex).toBe(0);
  });

  it('surfaces the real server error on failure', async () => {
    await expect(generateGuidedLearning(img(), 'FAIL')).rejects.toThrow(
      'Simulated API Failure'
    );
  });

  it('throws error on invalid response format', async () => {
    await expect(
      generateGuidedLearning(img(), 'invalid-response')
    ).rejects.toThrow('Invalid response format from AI');
  });

  it('throws error when no valid steps are returned', async () => {
    await expect(generateGuidedLearning(img(), 'no-steps')).rejects.toThrow(
      'Invalid response format from AI'
    );
  });

  it('throws error when AI returns no valid guided learning steps', async () => {
    await expect(
      generateGuidedLearning(img(), 'invalid-steps')
    ).rejects.toThrow('AI returned no valid guided learning steps');
  });

  it('rejects when no images are provided', async () => {
    await expect(generateGuidedLearning([], 'prompt')).rejects.toThrow(
      'At least one image is required.'
    );
  });
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('video activity callables', () => {
  it('passes the extended timeout to generateVideoActivity', async () => {
    await generateVideoActivity('https://youtube.com/watch?v=abc12345678', {
      MC: 3,
    });

    expect(vi.mocked(httpsCallable)).toHaveBeenCalledWith(
      {},
      'generateVideoActivity',
      { timeout: 300_000 }
    );
  });

  it('maps deadline-exceeded to the friendly video activity error', async () => {
    await expect(
      generateVideoActivity('https://youtube.com/watch?v=timeout', { MC: 3 })
    ).rejects.toThrow('This video took too long. Try one under 15 minutes.');
  });

  it('strips the _modelConfigUsedFallback transport flag from the returned payload', async () => {
    vi.mocked(httpsCallable).mockImplementationOnce((() => async () => ({
      data: {
        title: 'Video Activity',
        questions: [{ text: 'Q1', timestamp: 5 }],
        _modelConfigUsedFallback: true,
      },
    })) as unknown as typeof httpsCallable);

    const result = await generateVideoActivity(
      'https://youtube.com/watch?v=fallbackflagstrip',
      { MC: 1 }
    );
    expect(result).toEqual({
      title: 'Video Activity',
      questions: [{ text: 'Q1', timestamp: 5 }],
    });
    expect(
      '_modelConfigUsedFallback' in
        (result as unknown as Record<string, unknown>)
    ).toBe(false);
  });
});

describe('recommendVideoForActivity', () => {
  it('returns a parsed recommendation on a valid response', async () => {
    const result = await recommendVideoForActivity('photosynthesis 6th grade');
    expect(result).toEqual({
      videoId: 'abcDEF12345',
      title: 'Photosynthesis Crash Course',
      rationale: 'Aligned with 6th-grade life science standards.',
    });
  });

  it('returns null when Gemini refuses with empty videoId', async () => {
    const result = await recommendVideoForActivity('refuse this topic');
    expect(result).toBeNull();
  });

  it('returns null when Gemini hallucinates an invalid id shape', async () => {
    const result = await recommendVideoForActivity('hallucinate test');
    expect(result).toBeNull();
  });

  it('returns null on garbled response (missing fields)', async () => {
    const result = await recommendVideoForActivity('garbage in');
    expect(result).toBeNull();
  });

  it('throws when topic is empty', async () => {
    await expect(recommendVideoForActivity('   ')).rejects.toThrow(
      'A topic or objective is required.'
    );
  });

  it('routes through the generic generateWithAI function', async () => {
    await recommendVideoForActivity('photosynthesis 6th grade');
    expect(vi.mocked(httpsCallable)).toHaveBeenCalledWith(
      {},
      'generateWithAI',
      {
        timeout: 310_000,
      }
    );
  });
});

describe('what a teacher reads when AI refuses', () => {
  const refuseWith = (code: string, message: string) =>
    vi
      .mocked(httpsCallable)
      .mockReturnValueOnce(
        vi.fn(() =>
          Promise.reject(Object.assign(new Error(message), { code }))
        ) as unknown as ReturnType<typeof httpsCallable>
      );
  const limit = 'Flashcards AI limit reached (3 per day). Try again tomorrow.';

  it("shows only the server's message at the daily limit", async () => {
    refuseWith('functions/resource-exhausted', limit);
    const err = await generateFlashcards('Cells', 5).catch((e: unknown) => e);
    expect((err as Error).message).toBe(limit);
  });

  it.each([
    ['functions/internal', 'internal'],
    ['functions/internal', 'INTERNAL'],
    ['functions/unavailable', 'unavailable'],
  ])('never shows a bare %s code as the message', async (code, message) => {
    refuseWith(code, message);
    const err = await generateFlashcards('Cells', 5).catch((e: unknown) => e);
    expect((err as Error).message).toBe(
      "Couldn't draft these cards. Check your connection and try again."
    );
  });

  it('keeps Guided Learning on the same rule', async () => {
    const images = [{ base64: 'AAAA', mimeType: 'image/png' }];
    refuseWith('functions/internal', 'internal');
    await expect(generateGuidedLearning(images)).rejects.toThrow(
      "Couldn't draft these steps. Check your connection and try again."
    );
    refuseWith('functions/resource-exhausted', limit);
    await expect(generateGuidedLearning(images)).rejects.toThrow(limit);
  });
});
