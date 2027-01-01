import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiResponsibleUseCardWidget } from './CardWidget';
import type { AiResponsibleUseCardConfig, WidgetData } from '@/types';

const auth = vi.hoisted(() => ({
  featurePermissions: [] as unknown[],
  selectedBuildings: ['schumann'],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => auth,
}));

const renderCard = (config: AiResponsibleUseCardConfig) => {
  const widget: WidgetData = {
    id: 'card-1',
    type: 'ai-responsible-use-card',
    x: 0,
    y: 0,
    w: 420,
    h: 300,
    z: 1,
    flipped: false,
    config,
  };
  return render(<AiResponsibleUseCardWidget widget={widget} />);
};

describe('AiResponsibleUseCardWidget', () => {
  beforeEach(() => {
    auth.featurePermissions = [];
  });

  it("shows the building's current wording over the pinned copy", () => {
    auth.featurePermissions = [
      {
        widgetType: 'ai-responsible-use',
        config: {
          buildingDefaults: {
            schumann: {
              terms: [{ id: 'prompt', term: 'Prompt', definition: 'New text' }],
            },
          },
        },
      },
    ];
    renderCard({
      kind: 'term',
      refId: 'prompt',
      snapshot: { title: 'Prompt', body: 'Old text', color: '#ffffff' },
    });
    expect(screen.getByText('New text')).toBeInTheDocument();
    expect(screen.queryByText('Old text')).not.toBeInTheDocument();
  });

  it('shows the pinned copy of a teacher question', () => {
    renderCard({
      kind: 'question',
      refId: 'mine',
      snapshot: { title: 'Post-Task', body: 'My question?', color: '#A8C2C4' },
    });
    expect(screen.getByText('My question?')).toBeInTheDocument();
  });

  it('shows an empty state with nothing pinned', () => {
    renderCard({ kind: 'term', refId: '' });
    expect(screen.getByText('Nothing pinned')).toBeInTheDocument();
  });
});
