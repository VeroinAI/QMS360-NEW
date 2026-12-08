import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MasterDataValue } from '@workspace/api-client-react';
import { ValueDialog } from './index';

const mocks = vi.hoisted(() => ({
  update: vi.fn(), create: vi.fn(), invalidate: vi.fn(),
  save: undefined as (() => void) | undefined,
}));
vi.mock('@workspace/api-client-react', () => ({
  useCreateMasterDataValue: () => ({ mutate: mocks.create, isPending: false }),
  useUpdateMasterDataValue: () => ({ mutate: mocks.update, isPending: false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('./role-picker', () => ({ MasterDataRolePicker: () => null }));
vi.mock('@/components/ui/dialog', () => {
  const Box = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return { Dialog: Box, DialogContent: Box, DialogHeader: Box, DialogTitle: Box,
    DialogDescription: Box, DialogFooter: Box };
});
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick, disabled }: { children: ReactNode; onClick?: () => void; disabled?: boolean }) => {
    if (children === 'Save value') mocks.save = onClick;
    return <button disabled={disabled}>{children}</button>;
  },
}));

const record: MasterDataValue = {
  id: 'dept-row', groupId: 'department-group', value: 'Civil', label: 'Civil',
  active: true, sortOrder: 0,
  metadata: { costId: '  001-CIV/A  ', assignedRoles: [], legacyNote: 'keep this' },
};
const activityRecord: MasterDataValue = {
  id: 'activity-row', groupId: 'activities-group', value: 'Site inspection', label: 'Site inspection',
  active: true, sortOrder: 0,
  metadata: {
    activityDefaultRemarks: 'Inspect the work area.',
    auditTypeValues: ['Process Audit'],
    assignedRoles: [{ application: 'audit', roleId: 'legacy-role' }],
  },
};
const show = (groupCode = 'departments', value: MasterDataValue | null = record) =>
  renderToStaticMarkup(<ValueDialog groupId="department-group" groupCode={groupCode}
    groupScope="global" auditTypes={[]} value={value} close={() => {}} />);
const showActivity = (value: MasterDataValue | null = activityRecord) =>
  renderToStaticMarkup(<ValueDialog groupId="activities-group" groupCode="activities"
    groupScope="audit" auditTypes={[
      { value: 'Process Audit', label: 'Process Audit' },
      { value: 'Product Audit', label: 'Product Audit' },
    ]} value={value} close={() => {}} />);

beforeEach(() => { vi.clearAllMocks(); mocks.save = undefined; });

describe('Department Master Cost ID', () => {
  it.each(['departments', 'department', 'Department Master'])('shows a text field for %s', code => {
    const html = show(code);
    expect(html).toContain('for="department-cost-id"');
    expect(html).toContain('id="department-cost-id"');
    expect(html).toContain('type="text"');
    expect(html).toContain('001-CIV/A');
  });
  it('allows new departments to leave Cost ID blank', () => {
    expect(show('departments', null)).toContain('id="department-cost-id"');
  });
  it('does not add the field to unrelated masters', () => {
    expect(show('disciplines')).not.toContain('id="department-cost-id"');
  });
  it('sends the Cost ID as text and preserves unrelated metadata when editing', () => {
    show();
    mocks.save!();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      id: record.id, data: expect.objectContaining({
        metadata: { costId: '001-CIV/A', assignedRoles: [], legacyNote: 'keep this' },
      }),
    }), expect.any(Object));
  });
  it('sends an explicit empty string when an existing Cost ID is cleared', () => {
    show('departments', { ...record, metadata: { ...record.metadata, costId: '' } });
    mocks.save!();
    expect(mocks.update.mock.calls[0][0].data.metadata.costId).toBe('');
    expect(mocks.update.mock.calls[0][0].data.metadata.legacyNote).toBe('keep this');
  });
});

describe('Activities Audit Type selection', () => {
  it('replaces Assigned Roles with a required multi-select and keeps the activity remarks field', () => {
    const html = showActivity();
    expect(html).not.toContain('Assigned Roles (optional)');
    expect(html).toContain('Applicable Audit Types');
    expect(html).toContain('Select one or more Audit Types that use this activity.');
    expect(html).toContain('Process Audit');
    expect(html).toContain('Product Audit');
    expect(html).toContain('Activities / Section Remarks');
    expect(html).toContain('Inspect the work area.');
  });

  it('saves the selected types and preserves existing role metadata without exposing it', () => {
    showActivity();
    mocks.save!();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      id: 'activity-row',
      data: expect.objectContaining({
        metadata: expect.objectContaining({
          activityDefaultRemarks: 'Inspect the work area.',
          auditTypeValues: ['Process Audit'],
        }),
      }),
    }), expect.any(Object));
    expect(mocks.update.mock.calls[0][0].data.metadata).not.toHaveProperty('assignedRoles');
  });

  it('blocks a new Activity value until at least one Audit Type is selected', () => {
    showActivity(null);
    mocks.save!();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
