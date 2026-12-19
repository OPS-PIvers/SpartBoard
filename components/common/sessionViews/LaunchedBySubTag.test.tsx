import '@testing-library/jest-dom';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LaunchedBySubTag } from './LaunchedBySubTag';

const STAMP = {
  uid: 'sub-1',
  email: 'sub@orono.k12.mn.us',
  shareId: 'share-1',
};
const AT = Date.UTC(2026, 8, 23, 14, 0, 0);

describe('LaunchedBySubTag', () => {
  it('renders nothing on the teacher’s own run', () => {
    const { container } = render(<LaunchedBySubTag launchedBy={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows who started it', () => {
    render(<LaunchedBySubTag launchedBy={STAMP} at={AT} />);
    expect(screen.getByTestId('launched-by-sub')).toHaveTextContent(
      /Launched by sub@orono\.k12\.mn\.us/
    );
  });

  it('lightens the text on a dark surface', () => {
    render(<LaunchedBySubTag launchedBy={STAMP} at={AT} onDark />);
    expect(screen.getByTestId('launched-by-sub')).toHaveClass('text-slate-300');
  });
});
