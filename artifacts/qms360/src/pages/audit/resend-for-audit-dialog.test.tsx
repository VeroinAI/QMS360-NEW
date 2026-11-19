// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
const mocks = vi.hoisted(()=>({mutate:vi.fn(),invalidate:vi.fn(),toast:vi.fn()}));
vi.mock('@workspace/api-client-react',()=>({
  useResendAuditPlan:()=>({mutate:mocks.mutate,isPending:false}),
}));
vi.mock('@tanstack/react-query',()=>({useQueryClient:()=>({invalidateQueries:mocks.invalidate})}));
vi.mock('@/hooks/use-toast',()=>({useToast:()=>({toast:mocks.toast})}));
import { ResendForAuditDialog, parseResendAddresses, resendAddressError } from './resend-for-audit-dialog';
const plan = {id:'plan',auditTitle:'Audit title'} as any;
afterEach(cleanup);
beforeEach(()=>vi.clearAllMocks());
function open() {return render(<ResendForAuditDialog plan={plan} open onOpenChange={()=>{}} onSent={()=>{}}/>);}
describe('Resend for Audit dialog',()=>{
  it('shows direct email fields without a circulation role selector',()=>{
    open();
    expect(screen.getByLabelText('To')).toBeTruthy();
    expect(screen.getByLabelText('CC')).toBeTruthy();
    expect(screen.getByLabelText('Subject *')).toBeTruthy();
    expect(screen.getByLabelText('Message *').tagName).toBe('TEXTAREA');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/circulation roles/i)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('validates To and CC without sending, preserving invalid text for correction',()=>{
    open();
    fireEvent.change(screen.getByLabelText('To'),{target:{value:'invalid'}});
    fireEvent.change(screen.getByLabelText('CC'),{target:{value:'also-invalid'}});
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe('invalid');
    expect(screen.getByLabelText('To').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('CC').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('button',{name:'Send'}).hasAttribute('disabled')).toBe(true);
    expect(mocks.mutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('To'),{target:{value:'valid@example.test'}});
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('CC'),{target:{value:''}});
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('To').getAttribute('aria-invalid')).toBe('false');
    expect(screen.getByRole('button',{name:'Send'}).hasAttribute('disabled')).toBe(false);
  });
  it('sends one request with explicit To, CC and multiline message, without roles',()=>{
    open();
    fireEvent.change(screen.getByLabelText('To'),{target:{value:'One@example.test; two@example.test'}});
    fireEvent.change(screen.getByLabelText('CC'),{target:{value:'copy@example.test'}});
    fireEvent.change(screen.getByLabelText('Subject *'),{target:{value:'New subject'}});
    fireEvent.change(screen.getByLabelText('Message *'),{target:{value:'Hello team,\nPlease review.'}});
    fireEvent.click(screen.getByRole('button',{name:'Send'}));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate.mock.calls[0][0]).toEqual({id:'plan',data:{
      requestId:expect.any(String),toEmails:['one@example.test','two@example.test'],ccEmails:['copy@example.test'],
      roleIds:[],subject:'New subject',message:'Hello team,\nPlease review.',
    }});
  });
  it('requires a direct To address and does not permit a CC-only message',()=>{
    open();
    fireEvent.change(screen.getByLabelText('CC'),{target:{value:'copy@example.test'}});
    fireEvent.change(screen.getByLabelText('Message *'),{target:{value:'Message'}});
    fireEvent.click(screen.getByRole('button',{name:'Send'}));
    expect(screen.getByRole('alert').textContent).toContain('To email');
    expect(mocks.mutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('To'),{target:{value:'to@example.test'}});
    fireEvent.click(screen.getByRole('button',{name:'Send'}));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
    expect(mocks.mutate.mock.calls[0][0].data.toEmails).toEqual(['to@example.test']);
  });
  it('normalizes recipients and catches invalid email syntax',()=>{
    expect(parseResendAddresses(' A@example.test, a@example.test; b@example.test\nc@example.test ')).toEqual(['a@example.test','b@example.test','c@example.test']);
    for(const email of ['a@','a@example','Name <a@example.test>','a..b@example.test']) expect(resendAddressError(email,'To')).toContain('correct');
    expect(resendAddressError('a+b@example.test','To')).toBeUndefined();
  });
});
