import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FieldShell } from '@/components/common/FieldShell';

describe('FieldShell', () => {
  it('ties its label to a single control', () => {
    render(
      <FieldShell label="Short name" required>
        <input />
      </FieldShell>
    );
    expect(screen.getByLabelText(/Short name/).tagName).toBe('INPUT');
  });

  it("keeps the control's own id", () => {
    render(
      <FieldShell label="Short name">
        <input id="mine" />
      </FieldShell>
    );
    expect(screen.getByLabelText('Short name')).toHaveAttribute('id', 'mine');
  });

  it('uses htmlFor when the caller gives one', () => {
    render(
      <FieldShell label="Subject" htmlFor="subject">
        <div>
          <input id="subject" />
        </div>
      </FieldShell>
    );
    expect(screen.getByLabelText('Subject')).toHaveAttribute('id', 'subject');
  });

  it('does not point its label at a wrapper', () => {
    const { container } = render(
      <FieldShell label="Buildings">
        <div role="group" aria-label="Buildings" />
      </FieldShell>
    );
    expect(container.querySelector('label')).toBeNull();
  });
});
