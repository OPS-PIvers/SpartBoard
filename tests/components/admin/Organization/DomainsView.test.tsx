import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { DomainsView } from '@/components/admin/Organization/views/DomainsView';
import type { DomainRecord } from '@/components/admin/Organization/types';

const submitButton = () =>
  within(screen.getByRole('dialog')).getByRole('button', {
    name: /add domain/i,
  });

describe('DomainsView — Add sign-in domain', () => {
  it('lowercases the domain before handing it to onAdd', () => {
    const onAdd = vi.fn();
    render(<DomainsView domains={[]} onAdd={onAdd} onRemove={vi.fn()} />);

    fireEvent.click(screen.getAllByRole('button', { name: /add domain/i })[0]);

    const input = screen.getByPlaceholderText('orono.k12.mn.us');
    fireEvent.change(input, { target: { value: 'Orono.K12.MN.US' } });

    fireEvent.click(submitButton());

    expect(onAdd).toHaveBeenCalledTimes(1);
    const record = onAdd.mock.calls[0][0] as Partial<DomainRecord>;
    expect(record.domain).toBe('@orono.k12.mn.us');
  });

  it.each(['localhost', 'orono.', 'orono k12.mn.us', 'orono.k12.mn.1'])(
    'blocks submit and explains why for %j',
    (typed) => {
      const onAdd = vi.fn();
      render(<DomainsView domains={[]} onAdd={onAdd} onRemove={vi.fn()} />);

      fireEvent.click(
        screen.getAllByRole('button', { name: /add domain/i })[0]
      );
      fireEvent.change(screen.getByPlaceholderText('orono.k12.mn.us'), {
        target: { value: typed },
      });

      const submit = submitButton();
      expect(submit).toBeDisabled();
      expect(screen.getByText(/use a full domain with a dot/i)).toBeTruthy();

      fireEvent.click(submit);
      expect(onAdd).not.toHaveBeenCalled();
    }
  );

  it('shows no error before anything is typed', () => {
    render(<DomainsView domains={[]} onAdd={vi.fn()} onRemove={vi.fn()} />);

    fireEvent.click(screen.getAllByRole('button', { name: /add domain/i })[0]);

    expect(screen.queryByText(/use a full domain with a dot/i)).toBeNull();
    expect(screen.getByText(/example: orono\.k12\.mn\.us/i)).toBeTruthy();
    expect(submitButton()).toBeDisabled();
  });

  it('accepts a domain the rule allows, with or without the @ typed', () => {
    const onAdd = vi.fn();
    render(<DomainsView domains={[]} onAdd={onAdd} onRemove={vi.fn()} />);

    fireEvent.click(screen.getAllByRole('button', { name: /add domain/i })[0]);
    fireEvent.change(screen.getByPlaceholderText('orono.k12.mn.us'), {
      target: { value: '@orono.k12.mn.us' },
    });

    expect(screen.queryByText(/use a full domain with a dot/i)).toBeNull();
    fireEvent.click(submitButton());

    const record = onAdd.mock.calls[0][0] as Partial<DomainRecord>;
    expect(record.domain).toBe('@orono.k12.mn.us');
  });
});

describe('DomainsView — domain rows and SAML', () => {
  it('passes the SAML metadata URL to onAdd', () => {
    const onAdd = vi.fn();
    render(<DomainsView domains={[]} onAdd={onAdd} onRemove={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: /add domain/i })[0]);
    fireEvent.change(screen.getByPlaceholderText('orono.k12.mn.us'), {
      target: { value: 'orono.k12.mn.us' },
    });
    fireEvent.change(screen.getByDisplayValue('Google SSO'), {
      target: { value: 'saml' },
    });
    fireEvent.change(
      screen.getByPlaceholderText('https://idp.district.org/metadata.xml'),
      { target: { value: ' https://idp.example.org/meta.xml ' } }
    );
    fireEvent.click(submitButton());
    expect(onAdd.mock.calls[0][0]).toMatchObject({
      authMethod: 'saml',
      samlMetadataUrl: 'https://idp.example.org/meta.xml',
    });
  });

  it('offers only actions that do something on a domain row', () => {
    const domain: DomainRecord = {
      id: 'd1',
      orgId: 'orono',
      domain: '@orono.k12.mn.us',
      authMethod: 'google',
      status: 'pending',
      role: 'staff',
      users: 0,
      addedAt: '2026-01-01',
    };
    render(
      <DomainsView domains={[domain]} onAdd={vi.fn()} onRemove={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
    expect(screen.getByText('Remove')).toBeTruthy();
    for (const label of ['Edit', 'Set as primary', 'Resend verification']) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });
});

describe('DomainsView — SAML URL check', () => {
  it('blocks a metadata URL that is not https', () => {
    render(<DomainsView domains={[]} onAdd={vi.fn()} onRemove={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: /add domain/i })[0]);
    fireEvent.change(screen.getByPlaceholderText('orono.k12.mn.us'), {
      target: { value: 'orono.k12.mn.us' },
    });
    fireEvent.change(screen.getByDisplayValue('Google SSO'), {
      target: { value: 'saml' },
    });
    fireEvent.change(
      screen.getByPlaceholderText('https://idp.district.org/metadata.xml'),
      { target: { value: 'idp.example.org/meta.xml' } }
    );
    expect(screen.getByText('Enter an https:// URL.')).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });
});
