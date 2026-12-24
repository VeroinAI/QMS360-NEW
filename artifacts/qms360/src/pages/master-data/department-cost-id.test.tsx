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

describe('Audit Checklist Group Master', () => {
  const checklistGroupRecord: MasterDataValue = {
    id: 'cg-row', groupId: 'cg-group', value: 'GRP-01', label: 'Civil Quality Checks',
    active: true, sortOrder: 0,
    metadata: { auditTypeValues: ['Process Audit', 'Product Audit'] },
  };
  const showChecklistGroup = (value: MasterDataValue | null = checklistGroupRecord, questionCount = 0) =>
    renderToStaticMarkup(<ValueDialog groupId="cg-group" groupCode="audit_checklist_groups"
      groupScope="audit" auditTypes={[
        { value: 'Process Audit', label: 'Process Audit' },
        { value: 'Product Audit', label: 'Product Audit' },
      ]} questionCount={questionCount} value={value} close={() => {}} />);

  it('renders Group Code, Checklist Group, multi-select Audit Type, Status, and calculated question count', () => {
    const htmlWithQuestions = showChecklistGroup(checklistGroupRecord, 45);
    expect(htmlWithQuestions).toContain('Group Code');
    expect(htmlWithQuestions).toContain('Checklist Group');
    expect(htmlWithQuestions).not.toContain('Checklist Group Description');
    expect(htmlWithQuestions).toContain('Audit Type');
    expect(htmlWithQuestions).toContain('Process Audit');
    expect(htmlWithQuestions).toContain('Product Audit');
    expect(htmlWithQuestions).toContain('No of Questions in the group');
    expect(htmlWithQuestions).toContain('>45<');
    expect(htmlWithQuestions).not.toContain('To be developed');
    expect(htmlWithQuestions).toContain('Status: Active');
    expect(htmlWithQuestions).not.toContain('Assigned Roles');

    const htmlEmpty = showChecklistGroup(checklistGroupRecord, 0);
    expect(htmlEmpty).toContain('No of Questions in the group');
    expect(htmlEmpty).not.toContain('>0<');
  });

  it('saves multiple Audit Types along with Group Code, Checklist Group, and Status', () => {
    showChecklistGroup();
    mocks.save!();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      id: 'cg-row',
      data: expect.objectContaining({
        value: 'GRP-01',
        label: 'Civil Quality Checks',
        active: true,
        metadata: expect.objectContaining({
          auditTypeValues: ['Process Audit', 'Product Audit'],
        }),
      }),
    }), expect.any(Object));
  });

  it('blocks saving a new Checklist Group when Group Code, Description, or Audit Type is missing', () => {
    showChecklistGroup(null);
    mocks.save!();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe('Audit Checklist Question Master', () => {
  beforeEach(() => { mocks.create.mockReset(); mocks.update.mockReset(); mocks.save = undefined; });

  const questionRecord: MasterDataValue = {
    id: 'cq-row', groupId: 'cq-group', value: 'Q-001', label: 'Verify approved drawings on site',
    active: true, sortOrder: 10,
    metadata: {
      checklistGroupCode: 'GRP-01',
      auditArea: 'design_engg',
      section: 'Document Control',
      clauseRef: 'ISO 9001 7.5',
      questionText: 'Verify approved drawings on site',
    },
  };
  const showChecklistQuestion = (value: MasterDataValue | null = questionRecord) =>
    renderToStaticMarkup(<ValueDialog groupId="cq-group" groupCode="audit_checklist_questions"
      groupScope="audit" auditTypes={[]}
      checklistGroups={[{ value: 'GRP-01', label: 'GRP-01 — Process Audit' }]}
      auditAreas={[{ value: 'design_engg', label: 'Design and engineering' }]}
      value={value} close={() => {}} />);

  it('renders Question No., Checklist Group, Audit Area, Section, Clause_Ref, Question text, Sequence, and Status with limits', () => {
    const html = showChecklistQuestion();
    expect(html).toContain('Question No.');
    expect(html).toContain('Checklist Group');
    expect(html).toContain('Audit Area');
    expect(html).toContain('Section');
    expect(html).toContain('maxLength="100"');
    expect(html).toContain('Clause_Ref');
    expect(html).toContain('maxLength="50"');
    expect(html).toContain('Question text');
    expect(html).toContain('maxLength="1500"');
    expect(html).toContain('Sequence');
    expect(html).toContain('Status: Active');
    expect(html).not.toContain('Assigned Roles');
  });

  it('saves Checklist Question fields and Sequence into sortOrder and metadata', () => {
    showChecklistQuestion();
    mocks.save!();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      id: 'cq-row',
      data: expect.objectContaining({
        value: 'Q-001',
        label: 'Verify approved drawings on site',
        sortOrder: 10,
        active: true,
        metadata: expect.objectContaining({
          checklistGroupCode: 'GRP-01',
          auditArea: 'design_engg',
          section: 'Document Control',
          clauseRef: 'ISO 9001 7.5',
          questionText: 'Verify approved drawings on site',
        }),
      }),
    }), expect.any(Object));
  });

  it('blocks saving a new Checklist Question when mandatory fields are missing', () => {
    showChecklistQuestion(null);
    mocks.save!();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
