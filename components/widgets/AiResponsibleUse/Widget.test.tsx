import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiResponsibleUseWidget } from './Widget';
import type { AiResponsibleUseConfig, WidgetData } from '@/types';

const mockUpdateWidget = vi.fn();
const mockAddWidget = vi.fn();

const auth = vi.hoisted(() => ({
  featurePermissions: [] as unknown[],
  selectedBuildings: ['schumann'],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => auth,
}));

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({
    updateWidget: mockUpdateWidget,
    addWidget: mockAddWidget,
  }),
}));

const makeWidget = (config: AiResponsibleUseConfig = {}): WidgetData => ({
  id: 'ai-1',
  type: 'ai-responsible-use',
  x: 0,
  y: 0,
  w: 520,
  h: 440,
  z: 1,
  flipped: false,
  config,
});

const renderWidget = (config: AiResponsibleUseConfig = {}) =>
  render(<AiResponsibleUseWidget widget={makeWidget(config)} />);

const lastConfig = () =>
  (
    mockUpdateWidget.mock.calls.at(-1)?.[1] as {
      config: AiResponsibleUseConfig;
    }
  ).config;

describe('AiResponsibleUseWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.featurePermissions = [];
    auth.selectedBuildings = ['schumann'];
  });

  it('sets a level from the empty state', () => {
    const { container } = renderWidget();
    expect(screen.getByText('No AI level set')).toBeInTheDocument();
    fireEvent.click(
      container.querySelector(
        '[data-tour="ai-responsible-use.empty-level"][data-tour-field="assisted"]'
      ) as Element
    );
    expect(lastConfig().activeLevel).toBe('assisted');
  });

  it("shows today's level with its expectation and activity", () => {
    renderWidget({ activeLevel: 'free', activityLabel: 'Essay draft' });
    expect(screen.getByText('For: Essay draft')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Student should not use AI for any steps in this activity'
      )
    ).toBeInTheDocument();
  });

  it('shows no level for a stored Empowered level on an OMS building', () => {
    auth.featurePermissions = [
      {
        widgetType: 'ai-responsible-use',
        config: { buildingDefaults: { schumann: { preset: 'oms-3' } } },
      },
    ];
    renderWidget({ activeLevel: 'empowered' });
    expect(screen.getByText('No AI level set')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /AI Empowered/ })
    ).not.toBeInTheDocument();
  });

  it('switches views from the tabs', () => {
    renderWidget();
    fireEvent.click(screen.getByRole('tab', { name: 'Full scale' }));
    expect(lastConfig().view).toBe('scale');
  });

  it('sets the level from a full scale column and shows the policy when enabled', () => {
    auth.featurePermissions = [
      {
        widgetType: 'ai-responsible-use',
        config: { buildingDefaults: { schumann: { showPolicyLine: true } } },
      },
    ];
    const { container } = renderWidget({ view: 'scale' });
    expect(screen.getByText(/Academic Dishonesty/)).toBeInTheDocument();
    const column = container.querySelector(
      '[data-tour="ai-responsible-use.scale-column"][data-tour-field="enhanced"]'
    );
    fireEvent.click(column as Element);
    expect(lastConfig().activeLevel).toBe('enhanced');
  });

  it('opens a term definition', () => {
    renderWidget({ view: 'terms' });
    fireEvent.click(screen.getByRole('button', { name: /^Prompt$/ }));
    expect(
      screen.getByText(
        'The instructions or question you type to tell AI what you want.'
      )
    ).toBeInTheDocument();
  });

  it('features and randomizes questions within the picked phase', () => {
    renderWidget({ view: 'questions', questionPhaseFilter: 'reflection' });
    fireEvent.click(screen.getByRole('button', { name: 'Random question' }));
    expect(lastConfig().featuredQuestionId).toMatch(/^reflection-/);
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Show this question large' })[0]
    );
    expect(lastConfig().featuredQuestionId).toBe('reflection-1');
  });

  it('shows the featured question large and clears it', () => {
    renderWidget({ view: 'questions', featuredQuestionId: 'ownership-3' });
    expect(
      screen.getByText('Ownership & Voice (Transforming Output)')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Stop showing this question' })
    );
    expect(lastConfig().featuredQuestionId).toBeNull();
  });

  it('shows teacher terms and questions marked as theirs', () => {
    renderWidget({
      view: 'terms',
      customTerms: [
        { id: 'mine', term: 'Hallucination', definition: 'Made up' },
        { id: 'blank', term: ' ', definition: 'Ignored' },
      ],
    });
    expect(screen.getByText('Hallucination')).toBeInTheDocument();
    expect(screen.getAllByText('Yours')).toHaveLength(1);
  });

  it('pins an opened term to the board', () => {
    renderWidget({ view: 'terms' });
    fireEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pin to board' }));
    const [type, overrides] = mockAddWidget.mock.calls[0] as [
      string,
      { config: { kind: string; refId: string } },
    ];
    expect(type).toBe('ai-responsible-use-card');
    expect(overrides.config.kind).toBe('term');
    expect(overrides.config.refId).toBe('prompt');
  });

  it('pins a teacher question with its text', () => {
    const { container } = renderWidget({
      view: 'questions',
      customQuestions: [{ id: 'mine', phaseId: 'reflection', text: 'Why AI?' }],
    });
    fireEvent.click(
      container.querySelector(
        '[data-tour="ai-responsible-use.pin-question"][data-tour-field="mine"]'
      ) as Element
    );
    const card = mockAddWidget.mock.calls[0][1] as {
      config: { snapshot: { body: string } };
    };
    expect(card.config.snapshot.body).toBe('Why AI?');
  });

  it('rotates to the next question on the interval', () => {
    vi.useFakeTimers();
    renderWidget({
      view: 'questions',
      rotateQuestions: true,
      rotateIntervalSec: 30,
      featuredQuestionId: 'intent-1',
    });
    vi.advanceTimersByTime(29_000);
    expect(mockUpdateWidget).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'ai-1',
      { config: { featuredQuestionId: 'intent-2' } },
      { skipHistory: true }
    );
    vi.useRealTimers();
  });

  it('turns rotation off when the large question is closed', () => {
    renderWidget({
      view: 'questions',
      rotateQuestions: true,
      featuredQuestionId: 'intent-1',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Stop showing this question' })
    );
    expect(lastConfig().rotateQuestions).toBe(false);
  });

  it('moves the large question into a newly picked phase', () => {
    renderWidget({ view: 'questions', featuredQuestionId: 'intent-2' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Phase' }), {
      target: { value: 'reflection' },
    });
    expect(lastConfig().questionPhaseFilter).toBe('reflection');
    expect(lastConfig().featuredQuestionId).toBe('reflection-1');
  });
});
