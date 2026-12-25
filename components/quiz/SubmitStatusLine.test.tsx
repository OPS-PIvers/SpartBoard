import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SubmitStatusLine } from './SubmitStatusLine';

describe('SubmitStatusLine', () => {
  it('keeps one line in normal flow while there is nothing to say', () => {
    render(<SubmitStatusLine error={null} />);
    const line = screen.getByRole('status');
    expect(line).toBeEmptyDOMElement();
    expect(line).toHaveClass('min-h-5');
    expect(line).not.toHaveClass('absolute');
  });

  it('announces the word limit as status', () => {
    render(<SubmitStatusLine error={null} limit="Too long" />);
    expect(screen.getByRole('status')).toHaveTextContent('Too long');
  });

  it('lets a save error replace the word limit as an alert', () => {
    render(<SubmitStatusLine error="Not saved" limit="Too long" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved');
    expect(screen.queryByText('Too long')).not.toBeInTheDocument();
  });
});
