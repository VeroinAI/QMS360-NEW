// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  EmailRuleCcEditor, initialCcDraft, ccRecipientFromDraft, ccRoleSelectionError, unavailableCcRoles,
} from './email-rule-cc-editor';

afterEach(cleanup);
const roles = [
  {id:'l1', name:'L1 Approver - Schedule'},
  {id:'lead', name:'Audit Team Lead / Auditor'},
];
const eventType = 'audit.audit_programme.approved_final';

describe('Unavailable saved CC roles', () => {
  it('shows hidden legacy roles and removes them only through explicit actions', () => {
    let saved: ReturnType<typeof ccRecipientFromDraft>;
    function Editor() {
      const [cc, setCc] = useState(initialCcDraft({
        ccRoleNames: ['L1 Approver', 'L2 Approver', 'Audit Team Lead / Auditor'],
      }));
      return <>
        <EmailRuleCcEditor value={cc} onChange={patch=>setCc(current=>({...current,...patch}))}
          toMode="all_users" eventType={eventType} users={[]} projects={[]} roles={roles}/>
        <button disabled={!!ccRoleSelectionError(cc, roles)} onClick={()=>{saved=ccRecipientFromDraft(cc);}}>Save test draft</button>
      </>;
    }
    render(<Editor/>);
    expect(screen.getByRole('button', {name:'Save test draft'}).hasAttribute('disabled')).toBe(true);
    expect((screen.getByRole('checkbox', {name:'Audit Team Lead / Auditor'}) as HTMLInputElement).checked).toBe(true);
    // Searching available options must not hide the separately displayed stale selections.
    fireEvent.change(screen.getByRole('searchbox', {name:'Search CC roles'}), {target:{value:'not a role'}});
    fireEvent.click(screen.getByRole('button', {name:'Remove unavailable CC role L1 Approver'}));
    expect(screen.queryByRole('button', {name:'Remove unavailable CC role L1 Approver'})).toBeNull();
    expect(screen.getByRole('button', {name:'Save test draft'}).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', {name:'Remove unavailable CC role L2 Approver'}));
    fireEvent.click(screen.getByRole('button', {name:'Save test draft'}));
    expect(saved).toEqual({mode:'workspace_role', roleNames:['Audit Team Lead / Auditor']});
    expect(initialCcDraft({ccRoleNames:[], ccRecipient:saved}).roleNames).toEqual(['Audit Team Lead / Auditor']);
  });

  it('requires a replacement selection or No CC after removing the last role', () => {
    const cc = {...initialCcDraft(undefined), mode:'workspace_role' as const};
    expect(ccRoleSelectionError(cc, roles)).toContain('or choose No CC');
    expect(ccRoleSelectionError({...cc, roleNames:['L1 Approver - Schedule']}, roles)).toBeUndefined();
    const none = {...cc, mode:'none' as const, roleNames:['L1 Approver']};
    expect(ccRoleSelectionError(none, roles, true, true)).toBeUndefined();
    const payload = JSON.parse(JSON.stringify({ccRoleNames:[], ccRecipient:ccRecipientFromDraft(none)}));
    expect(payload).toEqual({ccRoleNames:[]});
    expect(initialCcDraft(payload).mode).toBe('none');
  });

  it.each([undefined, {mode:'workspace_role' as const, roleNames:['L1 Approver']}])(
    'handles both legacy and explicit saved CC configurations: %j', ccRecipient => {
      const cc = initialCcDraft({ccRoleNames:['L1 Approver'], ccRecipient});
      expect(unavailableCcRoles(cc.roleNames, roles)).toEqual(['L1 Approver']);
      expect(ccRoleSelectionError(cc, roles)).toContain('L1 Approver');
    },
  );

  it('does not call roles unavailable or remove selections while loading or on request failure', () => {
    const cc = initialCcDraft({ccRoleNames:['L1 Approver']});
    const view = render(<EmailRuleCcEditor value={cc} onChange={()=>{throw new Error('must not clear automatically');}}
      toMode="all_users" eventType={eventType} users={[]} projects={[]} roles={[]} rolesLoading/>);
    expect(screen.queryByLabelText('Unavailable saved CC roles')).toBeNull();
    expect(ccRoleSelectionError(cc, [], true)).toContain('finish loading');
    view.rerender(<EmailRuleCcEditor value={cc} onChange={()=>{throw new Error('must not clear automatically');}}
      toMode="all_users" eventType={eventType} users={[]} projects={[]} roles={[]} rolesError="Request failed"/>);
    expect(screen.queryByLabelText('Unavailable saved CC roles')).toBeNull();
    expect(ccRoleSelectionError(cc, [], false, true)).toContain('could not be loaded');
    expect(cc.roleNames).toEqual(['L1 Approver']);
  });
});
