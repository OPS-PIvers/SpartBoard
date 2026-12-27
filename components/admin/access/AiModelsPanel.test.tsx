import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GlobalFeaturePermission } from '@/types';

const updatePermission = vi.fn();
let config: Record<string, unknown> = {};

vi.mock('./useGlobalPermissionsEditor', () => ({
  useGlobalPermissionsEditor: () => ({
    loading: false,
    getPermission: (): GlobalFeaturePermission => ({
      featureId: 'gemini-functions',
      accessLevel: 'public',
      betaUsers: [],
      enabled: true,
      config,
    }),
    updatePermission,
    savePermission: vi.fn(),
    unsavedChanges: new Set<string>(),
    saving: new Set<string>(),
  }),
}));

vi.mock('./useAiUsageLog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./useAiUsageLog')>();
  return {
    ...actual,
    useAiUsageLog: () => ({
      claudeConfigured: false,
      usage: {
        quiz: {
          calls: 12,
          inputTokens: 1000,
          outputTokens: 500,
          fallbacks: 2,
          errors: 0,
          byModel: { 'claude-sonnet-5-6': 12 },
          tokensByModel: {
            'claude-sonnet-5-6': { input: 1_000_000, output: 100_000 },
          },
        },
      },
    }),
  };
});

import { AiModelsPanel } from './AiModelsPanel';
import { claudeCost } from './useAiUsageLog';

const modelSelect = (label: string) =>
  screen.getByRole('combobox', { name: `Model for ${label}` });

describe('AiModelsPanel', () => {
  beforeEach(() => {
    updatePermission.mockReset();
    config = {
      allowedModels: ['gemini-3.8-flash', 'claude-sonnet-5-6'],
      integrationModels: { quiz: 'claude-sonnet-5-6' },
    };
  });

  it('lists every AI feature with its model and usage', () => {
    render(<AiModelsPanel />);
    expect(modelSelect('Quiz generation')).toHaveValue('claude-sonnet-5-6');
    expect(screen.getByText(/12 calls/)).toBeInTheDocument();
    expect(screen.getByText(/2 fell back/)).toBeInTheDocument();
    expect(
      screen.getByText('Claude API key not set, Gemini runs instead')
    ).toBeInTheDocument();
  });

  it('shows and saves picks of a retired Claude model as its replacement', () => {
    config = {
      allowedModels: ['gemini-3.8-flash', 'claude-sonnet-5-5'],
      integrationModels: { quiz: 'claude-sonnet-5-5' },
    };
    render(<AiModelsPanel />);
    expect(modelSelect('Quiz generation')).toHaveValue('claude-sonnet-5-6');
    fireEvent.change(modelSelect('PLC meeting notes'), {
      target: { value: 'claude-sonnet-5-6' },
    });
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({
        allowedModels: ['gemini-3.8-flash', 'claude-sonnet-5-6'],
        integrationModels: {
          quiz: 'claude-sonnet-5-6',
          'plc-meeting-summary': 'claude-sonnet-5-6',
        },
      }) as unknown,
    });
  });

  it('offers Claude only where it can read the input', () => {
    render(<AiModelsPanel />);
    const video = within(modelSelect('Video activity questions'));
    expect(
      video.queryByRole('option', { name: 'Claude Sonnet 5.6' })
    ).toBeNull();
    const notes = within(modelSelect('PLC meeting notes'));
    expect(
      notes.getByRole('option', { name: 'Claude Sonnet 5.6' })
    ).toBeInTheDocument();
  });

  it('saves a per-feature choice and clears it back to the default', () => {
    render(<AiModelsPanel />);
    fireEvent.change(modelSelect('PLC meeting notes'), {
      target: { value: 'claude-sonnet-5-6' },
    });
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({
        integrationModels: {
          quiz: 'claude-sonnet-5-6',
          'plc-meeting-summary': 'claude-sonnet-5-6',
        },
      }) as unknown,
    });
    fireEvent.change(modelSelect('Quiz generation'), {
      target: { value: '' },
    });
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({ integrationModels: {} }) as unknown,
    });
  });

  it('drops a model from every feature when it is no longer allowed', () => {
    render(<AiModelsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Allowed models' }));
    fireEvent.click(
      screen.getByRole('menuitemcheckbox', { name: /Claude Sonnet 5\.6/ })
    );
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({
        allowedModels: ['gemini-3.8-flash'],
        integrationModels: {},
      }) as unknown,
    });
  });

  it('shows each feature its limits and their defaults', () => {
    config = {
      ...config,
      integrationLimits: { 'mini-app': { maxOutputTokens: 48_000 } },
    };
    render(<AiModelsPanel />);
    const input = screen.getByRole('spinbutton', {
      name: 'Input limit for Mini apps',
    });
    expect(input).toHaveValue(null);
    expect(input).toHaveAttribute('placeholder', '200,000');
    expect(
      screen.getByRole('spinbutton', { name: 'Output limit for Mini apps' })
    ).toHaveValue(48_000);
    expect(
      screen.getByRole('spinbutton', {
        name: 'Output limit for Quiz generation',
      })
    ).toHaveAttribute('placeholder', '16,000');
    expect(
      screen.queryByRole('spinbutton', {
        name: 'Input limit for PLC meeting notes',
      })
    ).toBeNull();
  });

  it('saves a typed limit', () => {
    render(<AiModelsPanel />);
    fireEvent.change(
      screen.getByRole('spinbutton', {
        name: 'Input limit for Quiz generation',
      }),
      { target: { value: '80000' } }
    );
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({
        integrationLimits: { quiz: { maxInputChars: 80_000 } },
      }) as unknown,
    });
  });

  it('clamps a saved limit on blur and clears it back to the default', () => {
    config = {
      ...config,
      integrationLimits: { quiz: { maxInputChars: 2_000_000 } },
    };
    render(<AiModelsPanel />);
    const input = screen.getByRole('spinbutton', {
      name: 'Input limit for Quiz generation',
    });
    fireEvent.blur(input);
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({
        integrationLimits: { quiz: { maxInputChars: 1_000_000 } },
      }) as unknown,
    });
    fireEvent.change(input, { target: { value: '' } });
    expect(updatePermission).toHaveBeenLastCalledWith('gemini-functions', {
      config: expect.objectContaining({ integrationLimits: {} }) as unknown,
    });
  });
});

describe('AiModelsPanel limit blur', () => {
  it('does not mark a limit unsaved when blurred without a change', () => {
    config = {
      ...config,
      integrationLimits: { quiz: { maxInputChars: 80_000 } },
    };
    updatePermission.mockClear();
    render(<AiModelsPanel />);
    fireEvent.blur(
      screen.getByRole('spinbutton', {
        name: 'Input limit for Quiz generation',
      })
    );
    expect(updatePermission).not.toHaveBeenCalled();
  });
});

describe('claudeCost', () => {
  it('prices Claude tokens, retired models included, and ignores Gemini', () => {
    expect(
      claudeCost({
        calls: 2,
        inputTokens: 0,
        outputTokens: 0,
        fallbacks: 0,
        errors: 0,
        byModel: {},
        tokensByModel: {
          'claude-sonnet-5-6': { input: 1_000_000, output: 100_000 },
          'claude-opus-5-5': { input: 1_000_000, output: 100_000 },
          'gemini-3.8-flash': { input: 5_000_000, output: 5_000_000 },
        },
      })
    ).toBeCloseTo(9);
  });
});
