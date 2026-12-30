import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TextConfigEditor } from '@/components/admin/Announcements/TextConfigEditor';
import type { TextConfig } from '@/types';
import { markupToPlainText, plainTextToMarkup } from '@/utils/plainTextMarkup';

const Editor = ({ initial }: { initial: string }) => {
  const [config, setConfig] = useState<Partial<TextConfig>>({
    content: initial,
  });
  return (
    <>
      <TextConfigEditor config={config} onChange={setConfig} />
      <output>{config.content}</output>
    </>
  );
};
const field = () => screen.getByLabelText('Message Content');
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });

describe('plain text markup', () => {
  it.each(['One\n\nTwo & <b>"three"</b>', '', 'a \n', '&lt;', '\n'])(
    'round-trips %j',
    (text) => {
      expect(markupToPlainText(plainTextToMarkup(text))).toBe(text);
    }
  );

  it.each(['Hello', '<b>Hi</b>', '<div><b>Hi</b></div>', ''])(
    'leaves other content alone: %j',
    (content) => {
      expect(markupToPlainText(content)).toBeNull();
    }
  );
});

describe('TextConfigEditor', () => {
  it('edits a sent message as plain lines', () => {
    render(<Editor initial={plainTextToMarkup('One\nTwo')} />);
    expect(field()).toHaveValue('One\nTwo');
    type('');
    expect(field()).toHaveValue('');
    type('New\nlines');
    expect(field()).toHaveValue('New\nlines');
    expect(screen.getByRole('status')).toHaveTextContent(
      '<div>New</div><div>lines</div>'
    );
  });

  it('keeps hand-written markup as typed', () => {
    render(<Editor initial="<b>Hi</b>" />);
    type('<b>Hello</b>');
    expect(screen.getByRole('status')).toHaveTextContent('<b>Hello</b>');
  });
});
