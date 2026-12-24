// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const auditUsers = [
  { id: 'u1', fullName: 'Asha Menon', email: 'asha.menon@example.test' },
  { id: 'u2', fullName: 'Bala Rao', email: 'bala.rao@example.test' },
  { id: 'u3', fullName: 'Chitra Nair', email: 'chitra.nair@example.test' },
];

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
  refetch: vi.fn(),
  optionsState: {
    data: { roles: [], subject: 'Audit Plan: Audit title', users: [] as typeof auditUsers },
    isLoading: false,
    isError: false,
  },
}));

vi.mock('@workspace/api-client-react', () => ({
  useResendAuditPlan: () => ({ mutate: mocks.mutate, isPending: false }),
  useGetAuditPlanResendOptions: () => ({
    ...mocks.optionsState,
    refetch: mocks.refetch,
  }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));

import {
  ResendForAuditDialog,
  availableResendUsers,
  parseResendAddresses,
  resendAddressError,
} from './resend-for-audit-dialog';

const plan = { id: 'plan', auditTitle: 'Audit title' } as any;

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.optionsState = {
    data: { roles: [], subject: 'Audit Plan: Audit title', users: auditUsers },
    isLoading: false,
    isError: false,
  };
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

function open() {
  return render(<ResendForAuditDialog plan={plan} open onOpenChange={() => {}} onSent={() => {}} />);
}

describe('Resend for Audit dialog', () => {
  it('lists QMS Audit users as Name (email) in To and CC and prevents duplicate or cross-box selection', () => {
    open();
    // Open To picker and verify Name (email) display
    fireEvent.click(screen.getByTestId('resend-to'));
    expect(screen.getByText('Asha Menon (asha.menon@example.test)')).toBeTruthy();
    expect(screen.getByText('Bala Rao (bala.rao@example.test)')).toBeTruthy();
    expect(screen.getByText('Chitra Nair (chitra.nair@example.test)')).toBeTruthy();

    // Select Asha in To
    fireEvent.click(screen.getByText('Asha Menon (asha.menon@example.test)'));
    expect(screen.getByTestId('resend-to-selected').textContent).toContain('Asha Menon (asha.menon@example.test)');

    // Reopen To picker: Asha must not be selectable a second time
    fireEvent.click(screen.getByTestId('resend-to'));
    expect(screen.queryAllByText('Asha Menon (asha.menon@example.test)')).toHaveLength(1); // chip only
    fireEvent.click(screen.getByText('Bala Rao (bala.rao@example.test)'));

    // Open CC picker: neither Asha nor Bala may appear, only Chitra
    fireEvent.click(screen.getByTestId('resend-cc'));
    expect(screen.queryAllByText('Asha Menon (asha.menon@example.test)')).toHaveLength(1);
    expect(screen.queryAllByText('Bala Rao (bala.rao@example.test)')).toHaveLength(1);
    fireEvent.click(screen.getByText('Chitra Nair (chitra.nair@example.test)'));
    expect(screen.getByTestId('resend-cc-selected').textContent).toContain('Chitra Nair (chitra.nair@example.test)');

    // Remove Asha from To and confirm she becomes selectable in CC
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha Menon (asha.menon@example.test) from To *' }));
    fireEvent.click(screen.getByTestId('resend-cc'));
    expect(screen.getByText('Asha Menon (asha.menon@example.test)')).toBeTruthy();
  });

  it('sends one request with selected To and CC user emails', () => {
    open();
    fireEvent.click(screen.getByTestId('resend-to'));
    fireEvent.click(screen.getByText('Asha Menon (asha.menon@example.test)'));
    fireEvent.click(screen.getByTestId('resend-to'));
    fireEvent.click(screen.getByText('Bala Rao (bala.rao@example.test)'));
    fireEvent.click(screen.getByTestId('resend-cc'));
    fireEvent.click(screen.getByText('Chitra Nair (chitra.nair@example.test)'));
    fireEvent.change(screen.getByLabelText('Subject *'), { target: { value: 'New subject' } });
    fireEvent.change(screen.getByLabelText('Message *'), { target: { value: 'Hello team,\nPlease review.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate.mock.calls[0][0]).toEqual({
      id: 'plan',
      data: {
        requestId: expect.any(String),
        toEmails: ['asha.menon@example.test', 'bala.rao@example.test'],
        ccEmails: ['chitra.nair@example.test'],
        roleIds: [],
        subject: 'New subject',
        message: 'Hello team,\nPlease review.',
      },
    });
  });

  it('requires at least one To user and does not permit a CC-only message', () => {
    open();
    fireEvent.click(screen.getByTestId('resend-cc'));
    fireEvent.click(screen.getByText('Chitra Nair (chitra.nair@example.test)'));
    fireEvent.change(screen.getByLabelText('Message *'), { target: { value: 'Message' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert').textContent).toContain('To user');
    expect(mocks.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('resend-to'));
    fireEvent.click(screen.getByText('Asha Menon (asha.menon@example.test)'));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate.mock.calls[0][0].data.toEmails).toEqual(['asha.menon@example.test']);
    expect(mocks.mutate.mock.calls[0][0].data.ccEmails).toEqual(['chitra.nair@example.test']);
  });

  it('excludes users selected in either To or CC by id or email', () => {
    expect(availableResendUsers(auditUsers, [auditUsers[0]], [auditUsers[2]]).map(u => u.id)).toEqual(['u2']);
    expect(availableResendUsers(auditUsers, [{ id: 'other', fullName: 'Dup', email: 'ASHA.MENON@EXAMPLE.TEST' }], []).map(u => u.id)).toEqual(['u2', 'u3']);
  });

  it('normalizes recipients and catches invalid email syntax', () => {
    expect(parseResendAddresses(' A@example.test, a@example.test; b@example.test\nc@example.test ')).toEqual(['a@example.test', 'b@example.test', 'c@example.test']);
    for (const email of ['a@', 'a@example', 'Name <a@example.test>', 'a..b@example.test']) {
      expect(resendAddressError(email, 'To')).toContain('correct');
    }
    expect(resendAddressError('a+b@example.test', 'To')).toBeUndefined();
  });
});
