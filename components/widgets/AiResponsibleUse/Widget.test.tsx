import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiResponsibleUseWidget } from './Widget';
import type { AiResponsibleUseConfig, WidgetData } from '@/types';

const mockUpdateWidget = vi.fn();

const auth = vi.hoisted(() => ({
  featurePermissions: [] as unknown[],
  selectedBuildings: ['schumann'],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => auth,
}));

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget: mockUpdateWidget }),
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
});
