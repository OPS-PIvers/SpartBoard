import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { CalculatorTool } from './CalculatorTool';

function getDisplay(container: HTMLElement): HTMLElement {
  return container.querySelector('.font-bold.font-mono') as HTMLElement;
}

function getExpression(container: HTMLElement): HTMLElement {
  return container.querySelector('.text-slate-500.font-mono') as HTMLElement;
}

function clickBtn(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('CalculatorTool', () => {
  it('renders with initial display of 0', () => {
    const { container } = render(<CalculatorTool />);
    expect(getDisplay(container).textContent).toBe('0');
  });

  it('shows digits on successive button presses', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('5');
    clickBtn('3');
    expect(getDisplay(container).textContent).toBe('53');
  });

  it('evaluates basic addition', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('4');
    clickBtn('+');
    clickBtn('3');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('7');
  });

  it('evaluates basic multiplication', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('6');
    clickBtn('×');
    clickBtn('7');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('42');
  });

  it('shows Error on divide by zero', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('5');
    clickBtn('÷');
    clickBtn('0');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('Error');
  });

  it('clears state after AC', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('9');
    clickBtn('AC');
    expect(getDisplay(container).textContent).toBe('0');
  });

  it('applies percent — divides display value by 100', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('5');
    clickBtn('%');
    expect(getDisplay(container).textContent).toBe('0.05');
  });

  describe('+/− (sign toggle)', () => {
    it('renders Unicode minus glyph (−) in the display, not ASCII (-)', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('7');
      clickBtn('+/−');
      expect(getDisplay(container).textContent).toBe('−7');
    });

    it('removes the negative sign on second toggle', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('7');
      clickBtn('+/−');
      clickBtn('+/−');
      expect(getDisplay(container).textContent).toBe('7');
    });

    it('does not toggle the sign of 0', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('+/−');
      expect(getDisplay(container).textContent).toBe('0');
    });

    it('produces the correct numeric result after toggling — not NaN', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('5');
      clickBtn('+/−');
      clickBtn('+');
      clickBtn('3');
      clickBtn('=');
      expect(getDisplay(container).textContent).toBe('−2');
      expect(getDisplay(container).textContent).not.toContain('NaN');
    });

    it('does not show Error after toggling sign and multiplying', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('4');
      clickBtn('+/−');
      clickBtn('×');
      clickBtn('3');
      clickBtn('=');
      expect(getDisplay(container).textContent).toBe('−12');
    });

    it('chains multiple operations correctly after a sign toggle', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('2');
      clickBtn('+/−');
      clickBtn('×');
      clickBtn('5');
      clickBtn('=');
      expect(getDisplay(container).textContent).toBe('−10');
    });

    it('division after toggling sign produces correct result', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('1');
      clickBtn('0');
      clickBtn('+/−');
      clickBtn('÷');
      clickBtn('2');
      clickBtn('=');
      expect(getDisplay(container).textContent).toBe('−5');
    });
  });

  describe('expression preview sync', () => {
    it('expression matches display after typing digits', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('4');
      clickBtn('2');
      expect(getExpression(container).textContent).toBe('42');
    });

    it('expression updates when sign is toggled', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('7');
      clickBtn('+/−');
      expect(getExpression(container).textContent).toBe('−7');
    });

    it('expression reverts when sign is toggled back', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('7');
      clickBtn('+/−');
      clickBtn('+/−');
      expect(getExpression(container).textContent).toBe('7');
    });

    it('expression updates when percent is applied', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('5');
      clickBtn('0');
      clickBtn('%');
      expect(getExpression(container).textContent).toBe('0.5');
    });

    it('expression updates when backspace removes a digit', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('5');
      clickBtn('3');
      clickBtn('⌫');
      expect(getDisplay(container).textContent).toBe('5');
      expect(getExpression(container).textContent).toBe('5');
    });

    it('expression shows correct second operand after an operator', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('3');
      clickBtn('+');
      clickBtn('4');
      expect(getExpression(container).textContent).toBe('3 + 4');
    });

    it('expression correctly reflects negated second operand', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('3');
      clickBtn('+');
      clickBtn('4');
      clickBtn('+/−');
      expect(getExpression(container).textContent).toBe('3 + −4');
    });

    it('expression shows stale-free result history after equals', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('5');
      clickBtn('+/−');
      clickBtn('+');
      clickBtn('3');
      clickBtn('=');
      expect(getExpression(container).textContent).toBe('−5 + 3 =');
    });

    it('expression matches display immediately after pressing decimal on a fresh calculator', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('.');
      expect(getDisplay(container).textContent).toBe('0.');
      expect(getExpression(container).textContent).toBe('0.');
    });

    it('expression matches display after typing a digit then pressing decimal', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('5');
      clickBtn('.');
      expect(getDisplay(container).textContent).toBe('5.');
      expect(getExpression(container).textContent).toBe('5.');
    });

    it('expression stays in sync after decimal then more digits', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('.');
      clickBtn('7');
      expect(getDisplay(container).textContent).toBe('0.7');
      expect(getExpression(container).textContent).toBe('0.7');
    });

    it('expression stays in sync for second operand decimal entry', () => {
      const { container } = render(<CalculatorTool />);
      clickBtn('3');
      clickBtn('+');
      clickBtn('.');
      expect(getDisplay(container).textContent).toBe('0.');
      expect(getExpression(container).textContent).toBe('3 + 0.');
    });
  });

  it('keeps trailing integer zeros when a chained result is rounded to 10 digits', () => {
    const { container } = render(<CalculatorTool />);
    '1234567899'.split('').forEach(clickBtn);
    clickBtn('+');
    clickBtn('0');
    clickBtn('.');
    clickBtn('9');
    clickBtn('+');
    expect(getDisplay(container).textContent).toBe('1234567900');
  });

  it('backspace on a lone negative digit resets to 0 instead of a bare minus', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('5');
    clickBtn('+/−');
    clickBtn('⌫');
    expect(getDisplay(container).textContent).toBe('0');
    clickBtn('+');
    clickBtn('2');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('2');
  });

  it('starts a fresh expression when a digit or decimal follows equals', () => {
    const { container } = render(<CalculatorTool />);
    ['2', '+', '3', '='].forEach(clickBtn);
    clickBtn('4');
    expect(getDisplay(container).textContent).toBe('4');
    expect(getExpression(container).textContent).toBe('4');
    ['=', '.'].forEach(clickBtn);
    ['+', '1', '='].forEach(clickBtn);
    clickBtn('.');
    expect(getExpression(container).textContent).toBe('0.');
  });

  it('percent rounds floating-point noise like other results', () => {
    const { container } = render(<CalculatorTool />);
    ['1', '.', '1', '%'].forEach(clickBtn);
    expect(getDisplay(container).textContent).toBe('0.011');
    expect(getExpression(container).textContent).toBe('0.011');
  });

  it('keeps the expression in sync when percent or sign toggle follows equals', () => {
    const { container } = render(<CalculatorTool />);
    ['2', '+', '3', '=', '%'].forEach(clickBtn);
    expect(getDisplay(container).textContent).toBe('0.05');
    expect(getExpression(container).textContent).toBe('0.05');
    clickBtn('+/−');
    expect(getExpression(container).textContent).toBe('−0.05');
  });

  it('keeps percent and sign toggle as the second operand after a pending operator', () => {
    const { container } = render(<CalculatorTool />);
    clickBtn('5');
    clickBtn('×');
    clickBtn('+/−');
    expect(getExpression(container).textContent).toBe('5 × −5');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('−25');
    clickBtn('AC');
    clickBtn('5');
    clickBtn('×');
    clickBtn('%');
    expect(getExpression(container).textContent).toBe('5 × 0.05');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('0.25');
  });

  it('replaces the % result with the next digit, with or without a typed operand', () => {
    const { container } = render(<CalculatorTool />);
    ['5', '+', '3', '%', '2'].forEach(clickBtn);
    expect(getExpression(container).textContent).toBe('5 + 2');
    clickBtn('AC');
    ['5', '+', '%', '2'].forEach(clickBtn);
    expect(getExpression(container).textContent).toBe('5 + 2');
    clickBtn('AC');
    ['3', '%', '2'].forEach(clickBtn);
    expect(getDisplay(container).textContent).toBe('2');
  });

  it('keeps the sign through +/− after a % with no operator', () => {
    const { container } = render(<CalculatorTool />);
    ['3', '%', '+/−', '2'].forEach(clickBtn);
    expect(getDisplay(container).textContent).toBe('−2');
  });

  it('replaces a % or +/− operand 2 with the next digit, keeping the sign', () => {
    const { container } = render(<CalculatorTool />);
    ['5', '+', '+/−', '3'].forEach(clickBtn);
    expect(getExpression(container).textContent).toBe('5 + −3');
    clickBtn('=');
    expect(getDisplay(container).textContent).toBe('2');
    clickBtn('AC');
    ['5', '×', '%', '2', '='].forEach(clickBtn);
    expect(getDisplay(container).textContent).toBe('10');
  });
});
