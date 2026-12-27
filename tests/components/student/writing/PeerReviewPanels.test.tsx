import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PartnerFeedbackPanel,
  PartnerReviewPanel,
} from '@/components/student/writing/peerReview/PeerReviewPanels';
import type { WritingPeerMark } from '@/types';

const edit: WritingPeerMark = {
  id: 'm1',
  by: 'p',
  kind: 'edit',
  start: 4,
  end: 7,
  quote: 'pup',
  insert: 'crap',
  status: 'open',
  createdAt: 1,
};

afterEach(() => vi.restoreAllMocks());

describe('PartnerFeedbackPanel', () => {
  const show = (canAccept: boolean) =>
    render(
      <PartnerFeedbackPanel
        html="<p>the pup sat</p>"
        notes={[edit]}
        nameOf={() => 'Ben Baker'}
        canAccept={canAccept}
        onAccept={() => true}
        onClose={() => Promise.resolve(true)}
      />
    );

  it('offers Accept and Reject together while the student is writing', () => {
    show(true);
    expect(screen.getByText('Change "pup" to "crap"')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });

  it('keeps a space between the struck words and the new ones', () => {
    const { container } = show(true);
    expect(container).toHaveTextContent('the pup crap sat');
    expect(container.querySelector('del')?.nextElementSibling).toHaveAttribute(
      'data-peer-skip'
    );
  });

  it('offers neither after submitting, and says why', () => {
    show(false);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(
      screen.getByText('You can accept edits only while you are writing.')
    ).toBeInTheDocument();
  });
});

describe('PartnerReviewPanel', () => {
  it.each([
    ['above', 200, 220, 148],
    ['below when the first line is picked', 20, 40, 48],
  ])('puts Comment %s the picked text', (_name, top, bottom, expected) => {
    render(
      <PartnerReviewPanel
        partner={{ html: '<p>the pup sat</p>', started: true, marks: [] }}
        failed={false}
        access="comment"
        onAdd={() => Promise.resolve(true)}
        onDelete={() => Promise.resolve(true)}
      />
    );
    const text = screen.getByText('the pup sat');
    const range = document.createRange();
    range.setStart(text.firstChild as Text, 4);
    range.setEnd(text.firstChild as Text, 7);
    range.getBoundingClientRect = () =>
      ({ top, bottom, left: 30, right: 60 }) as DOMRect;
    vi.spyOn(document, 'getSelection').mockReturnValue({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
    } as unknown as Selection);
    fireEvent.pointerUp(text);
    expect(
      screen.getByRole('button', { name: 'Comment' }).parentElement
    ).toHaveStyle({ top: `${expected}px` });
  });
});
