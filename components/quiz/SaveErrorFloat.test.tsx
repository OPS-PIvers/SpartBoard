import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SaveErrorFloat } from './SaveErrorFloat';

describe('SaveErrorFloat', () => {
  it('floats above its anchor without taking space or taps', () => {
    const { container } = render(<SaveErrorFloat message="Not saved" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved');
    expect(container.firstElementChild).toHaveClass(
      'absolute',
      'bottom-full',
      'pointer-events-none'
    );
  });

  it('renders nothing without a message', () => {
    const { container } = render(<SaveErrorFloat message={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
