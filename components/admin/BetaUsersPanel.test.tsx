import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { BetaUsersPanel } from './BetaUsersPanel';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { primeStaffDirectory } from '@/hooks/useStaffDirectory';

vi.mock('@/config/firebase', () => ({ db: {} }));

primeStaffDirectory('org-a', [
  { email: 'bart.johnson@orono.k12.mn.us', name: 'Bart Johnson' },
  { email: 'rachel.gustafson@orono.k12.mn.us', name: 'Rachel Gustafson' },
  { email: 'rachel.lee@orono.k12.mn.us', name: 'Rachel Lee' },
]);

const withOrg = (ui: React.ReactElement) => (
  <AuthContext.Provider value={{ orgId: 'org-a' } as AuthContextType}>
    {ui}
  </AuthContext.Provider>
);

describe('BetaUsersPanel', () => {
  afterEach(() => {
    cleanup();
  });

  // Every other "add beta user" call site in the app (GlobalPermissionsManager,
  // BackgroundManager) lowercases the email before persisting it, because
  // downstream consumers (Firestore array-contains queries in
  // CustomWidgetsContext/useBackgrounds, case-sensitive `.includes()` checks in
  // Cloud Functions) rely on betaUsers arrays being stored lowercase. This
  // panel was the one outlier that stored whatever case the admin typed.
  it('stores beta user emails lowercased, matching the rest of the app', () => {
    const onChange = vi.fn();
    render(
      <BetaUsersPanel
        betaUsers={[]}
        onChange={onChange}
        showMessage={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText('user@example.com');
    fireEvent.change(input, { target: { value: 'Teacher@School.ORG' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(['teacher@school.org']);
  });

  it('keeps an invalid email in the field so the admin can fix the typo', () => {
    const onChange = vi.fn();
    const showMessage = vi.fn();
    render(
      <BetaUsersPanel
        betaUsers={[]}
        onChange={onChange}
        showMessage={showMessage}
      />
    );

    const input =
      screen.getByPlaceholderText<HTMLInputElement>('user@example.com');
    fireEvent.change(input, { target: { value: 'teacher@school' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(showMessage).toHaveBeenCalledWith('error', expect.any(String));
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('teacher@school');

    fireEvent.click(screen.getByLabelText('Add beta user'));
    expect(input.value).toBe('teacher@school');
  });

  it('suggests users as you type and adds the one picked', async () => {
    const onChange = vi.fn();
    render(
      withOrg(
        <BetaUsersPanel
          betaUsers={['rachel.lee@orono.k12.mn.us']}
          onChange={onChange}
          showMessage={vi.fn()}
          kind="excluded"
        />
      )
    );

    const input =
      screen.getByPlaceholderText<HTMLInputElement>('user@example.com');
    fireEvent.focus(input);
    await Promise.resolve();
    fireEvent.change(input, { target: { value: 'rach' } });

    const options = await screen.findAllByRole('option');
    // Someone already on the list is not suggested again.
    expect(options.map((o) => o.textContent)).toEqual([
      'Rachel Gustafsonrachel.gustafson@orono.k12.mn.us',
    ]);
    fireEvent.mouseDown(options[0]);

    expect(onChange).toHaveBeenCalledWith([
      'rachel.lee@orono.k12.mn.us',
      'rachel.gustafson@orono.k12.mn.us',
    ]);
    expect(input.value).toBe('');
  });
});
