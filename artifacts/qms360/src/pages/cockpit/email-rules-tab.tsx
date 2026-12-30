import { AUDIT_PLAN_OVERDUE_EVENT, isAuditPlanReminderEvent, AUDIT_PLAN_REMINDER_DAYS, AUDIT_PLAN_REMINDER_EVENT, isAuditPlanReminderCustomMode, validAuditPlanReminderDays, emailReportOptions, requiredEmailReportSelections, selectedEmailReports } from '@workspace/field-controls';
import { EmailRuleAttachmentEditor } from './email-rule-attachment-editor';
import { NativeSelection } from '@/components/ui/native-selection';
import { SearchableSelectionList } from '@/components/ui/selection-search';
import { useState, useRef, useEffect, useCallback } from 'react';
import { EmailRuleCcEditor, initialCcDraft, ccRecipientFromDraft, ccModeError, ccRoleSelectionError, recipientModeForDraft } from './email-rule-cc-editor';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListEmailRulesQueryKey,
  useListEmailRules, useCreateEmailRule, useUpdateEmailRule, useDeleteEmailRule, useEmailRuleRoleOptions,
  useReorderEmailRules, useEmailRuleEventCatalog, useEmailRuleUserOptions,
  useListPlatformProjects,
  useSimulateEmailRule,
  useCreateIntegrationConnector,
  useSendConnectorTestEmail,
  useListEmailPlaceholders, getListEmailPlaceholdersQueryKey, useGetCurrentUser
} from '@workspace/api-client-react';
import type { IntegrationConnector, EmailEventRule, EmailRuleSimulationResult } from '@workspace/api-client-react';
import { Plus, Settings2, Mail, Save, Trash2, MoveUp, MoveDown, Search, ArrowRight, Bot, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { unknownEmailTemplateFields, type EmailRichDocument } from '@workspace/field-controls';
import { EmailRuleTemplateEditor, compatibleDefinitions } from './email-rule-template-editor';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'An error occurred';
}

function StatusBadge({ value }: { value: string }) {
  const variant = value === 'Connected' ? 'default' : value === 'Disabled' ? 'secondary' : 'destructive';
  return <Badge variant={variant}>{value}</Badge>;
}

function isAuditSendBackEvent(eventType: string) {
  return /^audit\.audit_(programme|schedule)\.send_back$/.test(eventType);
}

function isAuditApprovalEvent(eventType: string) {
  return /^audit\.audit_(programme|schedule)\.(submit|approve|approved_final)$/.test(eventType)
    || isAuditSendBackEvent(eventType);
}

const FINAL_AUDIT_SCHEDULE_EVENT = 'audit.audit_programme.approved_final';
const INTERMEDIATE_AUDIT_SCHEDULE_EVENT = 'audit.audit_programme.approve';
const AUDIT_COMPLETE_EVENT = 'audit.audit.complete';

function emailRuleEventLabel(event: { value: string; label: string }) {
  if (event.value === FINAL_AUDIT_SCHEDULE_EVENT) {
    return 'Audit Programme / Schedule · Final approval (memo + Gantt PDF)';
  }
  if (event.value === INTERMEDIATE_AUDIT_SCHEDULE_EVENT) {
    return 'Audit Programme / Schedule · Intermediate approval (next approver)';
  }
  if (event.value === 'audit.audit_schedule.approved_final') {
    return 'Individual Audit · Final approval (workflow participants)';
  }
  return event.label;
}

export function EmailRulesTab({ connectors, onEditConnector }: { connectors: IntegrationConnector[], onEditConnector: (c: IntegrationConnector) => void }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const createConnector = useCreateIntegrationConnector();
  
  const emailConnector = connectors.find((c) => c.family === 'email');

  const handleCreateSMTP = () => {
    createConnector.mutate({
      data: {
        name: 'Email SMTP',
        family: 'email',
        enabled: true,
        config: {
          host: '',
          port: '587',
          secure: false,
          username: '',
          fromAddress: '',
          fromName: 'QMS360',
        }
      }
    }, {
      onSuccess: (c) => {
        toast({ title: 'SMTP Connector created' });
        client.invalidateQueries();
        onEditConnector(c);
      },
      onError: (err) => {
        toast({ title: 'Failed to create connector', description: message(err), variant: 'destructive' });
      }
    });
  };

  const testEmail = useSendConnectorTestEmail();

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle>SMTP Configuration</CardTitle>
            <CardDescription>Configure the outbound email server for all system notifications and escalations. Every QMS360 email uses its From Address as the sender.</CardDescription>
          </div>
          {emailConnector ? (
            <div className="flex gap-2">
              <Button variant="secondary" disabled={testEmail.isPending} onClick={() => testEmail.mutate({ id: emailConnector.id }, { onSuccess: (r) => toast({ title: r.message || 'Test email sent' }), onError: (err) => toast({ title: 'Test email failed', description: message(err), variant: 'destructive' }) })}>
                <Mail className="mr-2 h-4 w-4" />
                Test connection
              </Button>
              <Button variant="outline" onClick={() => onEditConnector(emailConnector)}>
                <Settings2 className="mr-2 h-4 w-4" />
                Settings
              </Button>
            </div>
          ) : (
            <Button onClick={handleCreateSMTP} disabled={createConnector.isPending}>
              <Plus className="mr-2 h-4 w-4" />
              Configure SMTP
            </Button>
          )}
        </CardHeader>
        {emailConnector && (
          <CardContent>
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div className="space-y-1">
                <span className="text-muted-foreground">Status</span>
                <div className="flex items-center"><StatusBadge value={emailConnector.status} /></div>
              </div>
              <div className="space-y-1">
                <span className="text-muted-foreground">From address</span>
                <div className="font-medium">{String(emailConnector.config?.fromAddress || '—')}</div>
              </div>
              <div className="space-y-1">
                <span className="text-muted-foreground">Host</span>
                <div className="font-medium">{String(emailConnector.config?.host || '—')}:{String(emailConnector.config?.port || '')}</div>
              </div>
              <div className="space-y-1">
                <span className="text-muted-foreground">Enabled</span>
                <div className="font-medium">{emailConnector.enabled ? 'Yes' : 'No'}</div>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      <EmailRulesList />
      <EmailSimulator />
    </div>
  );
}

function EmailRulesList() {
  const { toast } = useToast();
  const client = useQueryClient();
  const query = useListEmailRules();
  const rules = query.data ?? [];
  const reorder = useReorderEmailRules();
  const update = useUpdateEmailRule();
  const remove = useDeleteEmailRule();
  
  const [editingRule, setEditingRule] = useState<EmailEventRule | null | 'new'>(null);

  const refresh = () => client.invalidateQueries({ queryKey: getListEmailRulesQueryKey() });

  const move = (index: number, dir: -1 | 1) => {
    const next = index + dir;
    if (next < 0 || next >= rules.length) return;
    const ids = rules.map(r => r.id);
    const temp = ids[index];
    ids[index] = ids[next];
    ids[next] = temp;
    reorder.mutate({ data: { ids } }, {
      onSuccess: () => refresh(),
      onError: (err) => toast({ title: 'Could not reorder', description: message(err), variant: 'destructive' })
    });
  };

  const toggleStatus = (rule: EmailEventRule) => {
    update.mutate({ id: rule.id, data: { ...rule, enabled: !rule.enabled } }, {
      onSuccess: () => refresh(),
      onError: (err) => toast({ title: 'Could not toggle rule', description: message(err), variant: 'destructive' })
    });
  };

  const deleteRule = (id: string) => {
    remove.mutate({ id }, {
      onSuccess: () => { toast({ title: 'Rule deleted' }); refresh(); },
      onError: (err) => toast({ title: 'Could not delete rule', description: message(err), variant: 'destructive' })
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div>
          <CardTitle>Email Event Rules</CardTitle>
          <CardDescription>For most events, the first matching enabled rule determines recipients. Audit approval and schedule send-back emails are sent by default; for these events, the highest-priority matching rule controls whether email is sent, even if disabled. Recipients follow the approval workflow.</CardDescription>
        </div>
        <Button variant="outline" onClick={() => setEditingRule('new')}>
          <Plus className="mr-2 h-4 w-4" />
          New rule
        </Button>
      </CardHeader>
      <CardContent>
        {query.isLoading && <p className="text-sm text-muted-foreground">Loading rules...</p>}
        {query.error && <p className="text-sm text-destructive">{message(query.error)}</p>}
        {rules.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">#</TableHead>
                <TableHead>Rule name &amp; Event</TableHead>
                <TableHead>Condition</TableHead>
                <TableHead>Action</TableHead>
                <TableHead className="w-24">Enabled</TableHead>
                <TableHead className="w-32"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((rule, i) => (
                <TableRow key={rule.id}>
                  <TableCell className="text-center font-medium text-muted-foreground">{i + 1}</TableCell>
                  <TableCell>
                    <p className="font-medium">{rule.name}</p>
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">{rule.eventType}</p>
                  </TableCell>
                  <TableCell>
                    {rule.eventType === AUDIT_PLAN_OVERDUE_EVENT ? (
                      <span className="text-sm">Once, on the planned start date, if no plan exists</span>
                    ) : rule.eventType === AUDIT_PLAN_REMINDER_EVENT ? (
                      <span className="text-sm">Daily until a plan is created, starting {rule.recipientConfig?.reminderDays ?? AUDIT_PLAN_REMINDER_DAYS} days before planned start</span>
                    ) : rule.createdByUserId ? (
                      <span className="text-sm">If created by specific user</span>
                    ) : (
                      <span className="text-sm text-muted-foreground italic">Any creator</span>
                    )}
                  </TableCell>
                  <TableCell>
                     {rule.eventType === AUDIT_PLAN_REMINDER_EVENT && rule.recipientMode === 'audit_reminder_participants' ? (
                      <span className="text-sm">Scoped Audit Program Managers and Programme Team Leads</span>
                    ) : rule.eventType === FINAL_AUDIT_SCHEDULE_EVENT && rule.recipientMode === 'workspace_role' ? (
                      <span className="text-sm">Final approval email to selected workspace roles: {(rule.recipientConfig?.roleNames ?? (rule.recipientConfig?.roleName ? [rule.recipientConfig.roleName] : [])).join(', ')}</span>
                    ) : isAuditApprovalEvent(rule.eventType) ? (
                      <span className="text-sm">{isAuditSendBackEvent(rule.eventType) ? 'Schedule creator; CC: approvers who acted in this submission (including sender)' : 'Approval workflow participants'} (recipient mode ignored)</span>
                    ) : rule.recipientMode === 'linked_approver' ? (
                      <span className="text-sm">Send from form creator to linked approver</span>
                    ) : rule.recipientMode === 'linked_creator' ? (
                      <span className="text-sm">Send from approving user to form creator</span>
                     ) : rule.recipientMode === 'workspace_role' ? (
                       <span className="text-sm">{rule.eventType.startsWith('audit.')
                         ? 'Send to selected Audit roles scoped to linked project(s) or department: '
                         : 'Send to roles: '}{(rule.recipientConfig?.roleNames ?? (rule.recipientConfig?.roleName ? [rule.recipientConfig.roleName] : [])).join(', ')}</span>
                    ) : rule.recipientMode === 'project_members' ? (
                      <span className="text-sm">Send to project members</span>
                    ) : rule.recipientMode === 'project_role' ? (
                      <span className="text-sm">Send to project role: {rule.recipientConfig?.roleName}</span>
                    ) : rule.receiverEmail ? (
                      <span className="text-sm">Send to: {rule.receiverName} &lt;{rule.receiverEmail}&gt;</span>
                    ) : rule.receiverUserId ? (
                      <span className="text-sm">Send to specific user</span>
                    ) : (
                      <span className="text-sm text-muted-foreground italic">Send to all active users</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Switch checked={rule.enabled} onCheckedChange={() => toggleStatus(rule)} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <div className="flex flex-col mr-2">
                        <Button variant="ghost" size="icon" className="h-6 w-6" disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><MoveUp className="h-3 w-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6" disabled={i === rules.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><MoveDown className="h-3 w-3" /></Button>
                      </div>
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditingRule(rule)}><Settings2 className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => deleteRule(rule.id)}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {rules.length === 0 && !query.isLoading && (
          <p className="text-center text-sm text-muted-foreground py-10">No rules configured. All events will use default system behavior.</p>
        )}
      </CardContent>
      {editingRule && <RuleEditor rule={editingRule === 'new' ? null : editingRule} onClose={() => setEditingRule(null)} />}
    </Card>
  );
}

function RuleEditor({ rule, onClose }: { rule: EmailEventRule | null, onClose: () => void }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const create = useCreateEmailRule();
  const update = useUpdateEmailRule();
  const eventsQuery = useEmailRuleEventCatalog();
  const usersQuery = useEmailRuleUserOptions();
  const projectsQuery = useListPlatformProjects({ page: 1, limit: 200 });
  const placeholderIdentity = useGetCurrentUser();
  const placeholdersQuery = useListEmailPlaceholders({ query: { queryKey: [...getListEmailPlaceholdersQueryKey(), placeholderIdentity.data?.id], enabled: !!placeholderIdentity.data?.id, refetchOnMount: 'always', refetchInterval: 30_000 } });
  
  const [draft, setDraft] = useState({
    name: rule?.name ?? '',
    enabled: rule?.enabled ?? true,
    eventType: rule?.eventType ?? '',
    reminderDays: String(rule?.recipientConfig?.reminderDays ?? AUDIT_PLAN_REMINDER_DAYS),
    createdByUserId: rule?.createdByUserId ?? '',
    receiverMode: rule && isAuditPlanReminderEvent(rule.eventType) && !isAuditPlanReminderCustomMode(rule.recipientMode) ? ''
      : rule?.recipientMode === 'audit_finding_action_takers' ? 'finding_action_takers'
      : rule?.recipientMode === 'linked_approver' ? 'linked_approver'
      : rule?.recipientMode === 'linked_creator' ? 'linked_creator'
      : rule?.recipientMode === 'workspace_role' ? 'role'
      : rule?.recipientMode === 'project_members' ? 'project'
        : rule?.recipientMode === 'project_role' ? 'project_role'
          : rule?.receiverEmail ? 'external' : (rule?.receiverUserId ? 'user' : 'default'),
    receiverUserId: rule?.receiverUserId ?? '',
    receiverName: rule?.receiverName ?? '',
    receiverEmail: rule?.receiverEmail ?? '',
    roleName: rule?.recipientConfig?.roleName ?? '',
    roleNames: [...new Set([...(rule?.recipientConfig?.roleNames ?? []), ...(rule?.recipientConfig?.roleName ? [rule.recipientConfig.roleName] : [])])],
    cc: initialCcDraft(rule?.recipientConfig),
    projectId: rule?.recipientConfig?.projectIds?.[0] ?? '',
    subjectTemplate: rule?.recipientConfig?.subjectTemplate ?? '',
    bodyTemplate: rule?.recipientConfig?.bodyTemplate ?? '',
    reportAttachments: selectedEmailReports(rule?.recipientConfig),
    bodyRichText: (rule?.recipientConfig?.bodyRichText ?? null) as EmailRichDocument | null,
    includeAuditFindingTable: rule?.recipientConfig?.includeAuditFindingTable ?? false,
    templateMode: (rule?.recipientConfig?.templateMode === 'lesson_learned_visual' && rule?.eventType === 'lessons.lesson_form.approve'
      ? 'lesson_learned_visual' : 'standard') as 'standard' | 'lesson_learned_visual',
  });

  const set = (patch: Partial<typeof draft>) => setDraft(d => ({ ...d, ...patch }));
  const eventApp = draft.eventType.split('.')[0] ?? '';
  const isPlanReminder = isAuditPlanReminderEvent(draft.eventType);
  const isPlanOverdue = draft.eventType === AUDIT_PLAN_OVERDUE_EVENT;
  const reminderDaysValid = validAuditPlanReminderDays(Number(draft.reminderDays));
  const hasRoleApplication = ['audit', 'lessons', 'qaqc'].includes(eventApp);
  const roleOptionsQuery = useEmailRuleRoleOptions(
    { app: (hasRoleApplication ? eventApp : 'qaqc') as 'audit' | 'lessons' | 'qaqc' },
    { query: { enabled: hasRoleApplication, queryKey: ['email-rules-role-options', eventApp] } },
  );
  const toMode = recipientModeForDraft(draft.receiverMode);
  const ccRolesError = ccRoleSelectionError(
    draft.cc, roleOptionsQuery.data ?? [], roleOptionsQuery.isLoading, !!roleOptionsQuery.error,
  );
  const ccSelectionError = ccModeError(draft.cc.mode, toMode, draft.eventType);
  const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const reminderToError = !isPlanReminder ? undefined
    : !isAuditPlanReminderCustomMode(toMode) ? 'Choose a specific user, email address, or Audit workspace role for To.'
    : draft.receiverMode === 'external' && !validEmail(draft.receiverEmail) ? 'Enter a valid To email address.'
    : draft.receiverMode === 'user' && !draft.receiverUserId ? 'Select a To user.' : undefined;
  const reminderCcError = !isPlanReminder ? undefined
    : draft.cc.mode === 'external_email' && !validEmail(draft.cc.email) ? 'Enter a valid CC email address.'
    : draft.cc.mode === 'internal_user' && !draft.cc.userId ? 'Select a CC user.' : undefined;

  const save = () => {
    if (ccSelectionError || (isPlanReminder && ((!isPlanOverdue && !reminderDaysValid) || reminderToError || reminderCcError))) return;
    if (ccRolesError) {
      toast({ title: 'Review CC roles', description: ccRolesError, variant: 'destructive' });
      return;
    }
    const payload = {
      name: draft.name.trim(),
      enabled: draft.enabled,
      priority: rule?.priority ?? 999,
      eventType: draft.eventType,
      createdByUserId: isPlanReminder ? null : draft.createdByUserId || null,
      recipientMode: toMode,
      receiverUserId: draft.receiverMode === 'user' && draft.receiverUserId ? draft.receiverUserId : null,
      receiverName: draft.receiverMode === 'external' ? draft.receiverName.trim() : null,
      receiverEmail: draft.receiverMode === 'external' ? draft.receiverEmail.trim() : null,
      recipientConfig: {
        ccRoleNames: [],
        ccRecipient: ccRecipientFromDraft(draft.cc),
        ...(isPlanReminder && !isPlanOverdue ? { reminderDays: Number(draft.reminderDays) } : {}),
        subjectTemplate: draft.subjectTemplate,
        bodyTemplate: draft.bodyTemplate,
        reportAttachment: null,
        reportAttachments: [...new Set([
          ...requiredEmailReportSelections(draft.eventType),
          ...emailReportOptions(draft.eventType).filter(option => draft.reportAttachments.includes(option.value)).map(option => option.value),
        ])],
        bodyRichText: draft.bodyRichText,
        includeAuditFindingTable: draft.eventType === AUDIT_COMPLETE_EVENT && draft.includeAuditFindingTable,
        templateMode: draft.eventType === 'lessons.lesson_form.approve' ? draft.templateMode : 'standard',
        ...(draft.receiverMode === 'linked_approver' ? { senderMode: 'form_creator' as const } : {}),
        ...(draft.receiverMode === 'linked_creator' ? { senderMode: 'approving_user' as const } : {}),
        ...(draft.receiverMode === 'role' ? { roleNames: [...new Set(draft.roleNames)] } : {}),
        ...(draft.receiverMode === 'project_role' ? { roleName: draft.roleName.trim() } : {}),
        ...(draft.receiverMode === 'project' || draft.receiverMode === 'project_role' ? { projectIds: draft.projectId
          ? draft.projectId === rule?.recipientConfig?.projectIds?.[0] ? rule.recipientConfig.projectIds : [draft.projectId] : [] } : {}),
      },
    };
    
    if (!isPlanReminder && draft.receiverMode === 'external' && (!payload.receiverEmail || !payload.receiverName)) {
      toast({ title: 'Validation error', description: 'External recipient requires both name and email.', variant: 'destructive' });
      return;
    }
    if (draft.receiverMode === 'role' && !draft.roleNames.length) {
      toast({ title: 'Validation error', description: 'Select at least one application workspace role.', variant: 'destructive' });
      return;
    }
    if (draft.receiverMode === 'project_role' && !draft.roleName.trim()) {
      toast({ title: 'Validation error', description: 'Enter a workspace role name.', variant: 'destructive' });
      return;
    }
    if ((draft.receiverMode === 'project' || draft.receiverMode === 'project_role') && !draft.projectId) {
      toast({ title: 'Validation error', description: 'Select a project.', variant: 'destructive' });
      return;
    }

    if (placeholdersQuery.isLoading) {
      toast({ title: 'Custom placeholders still loading', description: 'Try again in a moment.', variant: 'destructive' });
      return;
    }
    // Active and inactive compatible names are both valid; inactive ones resolve to their fallback.
    const allowedNames = compatibleDefinitions(placeholdersQuery.data ?? [], draft.eventType).map(d => d.name);
    const unknown = unknownEmailTemplateFields(`${draft.subjectTemplate}\n${draft.bodyTemplate}`, allowedNames);
    if (unknown.length) {
      toast({ title: 'Unsupported placeholders', description: unknown.join(', '), variant: 'destructive' });
      return;
    }
    const action = rule 
      ? update.mutateAsync({ id: rule.id, data: payload })
      : create.mutateAsync({ data: payload });

    action.then(() => {
      client.invalidateQueries({ queryKey: getListEmailRulesQueryKey() });
      toast({ title: rule ? 'Rule updated' : 'Rule created' });
      onClose();
    }).catch(err => {
      toast({ title: 'Failed to save rule', description: message(err), variant: 'destructive' });
    });
  };

  const events = eventsQuery.data ?? [];
  const users = usersQuery.data ?? [];
  const projects = projectsQuery.data?.items ?? [];
  
  const busy = create.isPending || update.isPending;
  const isNew = !rule;
  const isApprovalEvent = isAuditApprovalEvent(draft.eventType);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? 'New Email Rule' : 'Edit Rule'}</DialogTitle>
          <DialogDescription>Configure email recipients and save the subject and body template for this rule.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-1">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Rule name</Label>
              <Input value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Finance team escalations" />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <Switch checked={draft.enabled} onCheckedChange={enabled => set({ enabled })} />
                <span className="text-sm font-medium">Enabled</span>
              </label>
            </div>
          </div>
          
          <div className="space-y-4 rounded-lg border p-4 bg-muted/20">
            <h4 className="font-semibold text-sm">Condition (If)</h4>
            <div className="space-y-3">
              <div>
                <Label>Event type</Label>
                <NativeSelection
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                  value={draft.eventType}
                  onChange={event => {
                    const eventType = event.target.value;
                    const linkedModeSelected = draft.receiverMode === 'linked_approver' || draft.receiverMode === 'linked_creator';
                    set({
                      eventType,
                      reportAttachments: draft.reportAttachments.filter(value => emailReportOptions(eventType).some(option => option.value === value)),
                      ...(eventType.split('.')[0] !== eventApp ? { roleNames: [], roleName: '', cc: {...draft.cc, roleNames: [], roleName: ''} } : {}),
                      ...(isAuditPlanReminderEvent(eventType)
                        ? { receiverMode: '' as const, createdByUserId: '', cc: initialCcDraft(undefined) }
                        : eventType === FINAL_AUDIT_SCHEDULE_EVENT
                        ? { receiverMode: 'role' as const }
                        : eventType !== AUDIT_COMPLETE_EVENT && draft.receiverMode === 'finding_action_takers'
                          ? { receiverMode: 'default' as const }
                        : (isPlanReminder || isAuditApprovalEvent(eventType) || (linkedModeSelected && !eventType.startsWith('lessons.lesson_form.')))
                          ? { receiverMode: 'default' as const } : {}),
                    });
                  }}
                >
                  <option value="">Select an event...</option>
                  {events.map(ev => <option key={ev.value} value={ev.value}>{emailRuleEventLabel(ev)} ({ev.value})</option>)}
                </NativeSelection>
                {draft.eventType === AUDIT_COMPLETE_EVENT && (
                  <div className="mt-3 rounded-md border p-3">
                    <label className="flex cursor-pointer items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={draft.includeAuditFindingTable}
                        onChange={event => set({ includeAuditFindingTable: event.target.checked })}
                      />
                      <span>
                        <span className="font-medium">Include complete findings table in the email body</span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          The system inserts the Audit Findings table before a complimentary close such as “Regards”. If no close is detected, it adds the table after your message.
                        </span>
                      </span>
                    </label>
                  </div>
                )}
                {/^qaqc\.(monthly_report|daily_report)\./.test(draft.eventType) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Applies only to {draft.eventType.startsWith('qaqc.monthly_report.') ? 'Monthly QA/QC reports' : 'Daily Submissions'}.
                    {' '}A matching report-specific rule takes precedence over shared legacy rules. Disabling it also blocks the shared fallback.
                  </p>
                )}
                {draft.eventType.startsWith('qaqc.qaqc_report.') && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Shared legacy event for Monthly, Daily and CSAT reports where applicable. Use a Monthly or Daily event to configure separate content and recipients; matching report-specific rules take precedence.
                  </p>
                )}
                <EmailRuleAttachmentEditor eventType={draft.eventType} value={draft.reportAttachments} onChange={reportAttachments => set({ reportAttachments })} />
                {(!draft.eventType || draft.eventType === INTERMEDIATE_AUDIT_SCHEDULE_EVENT) && (
                  <div className="mt-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                    {draft.eventType === INTERMEDIATE_AUDIT_SCHEDULE_EVENT ? (
                      <p className="mb-2">This event notifies the <strong>next approver</strong>, not recipients of the final approved Schedule. The rule name does not change which event runs.</p>
                    ) : (
                      <p className="mb-2">To email selected roles when the Audit Programme / Schedule receives final approval:</p>
                    )}
                    <Button type="button" variant="outline" size="sm" onClick={() => set({ eventType: FINAL_AUDIT_SCHEDULE_EVENT, receiverMode: 'role' })}>
                      Select final Schedule approval and roles
                    </Button>
                  </div>
                )}
              </div>
              {isPlanOverdue ? <p className="text-sm text-muted-foreground">Sent once, from 9 AM on the planned start date, when no Audit Plan exists. A rescheduled audit can send it again for its new date.</p> : isPlanReminder ? <div>
                <Label htmlFor="audit-plan-reminder-days">Calendar days before planned start</Label>
                <Input id="audit-plan-reminder-days" type="number" min={1} max={365} step={1} value={draft.reminderDays}
                  aria-invalid={!reminderDaysValid} onChange={event => set({ reminderDays: event.target.value })} />
                <p className="mt-1 text-xs text-muted-foreground">Sends once a day from 9:00 AM in your organization’s time zone for approved individual audits without a plan, including after the planned start. Creating a plan, even a draft, stops reminders.</p>
                {!reminderDaysValid && <p className="text-xs text-destructive">Enter a whole number from 1 to 365.</p>}
              </div> : <div>
                <Label>Triggered by user (Optional)</Label>
                <Select value={draft.createdByUserId || 'any'} onValueChange={v => set({ createdByUserId: v === 'any' ? '' : v })}>
                  <SelectTrigger><SelectValue placeholder="Any user" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Any user (Ignore condition)</SelectItem>
                    {users.map(u => (
                      <SelectItem key={u.id} value={u.id}>{u.fullName} ({u.email})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">Only match this rule if the event was triggered by this specific person.</p>
              </div>}
            </div>
          </div>

          <div className="space-y-4 rounded-lg border p-4 bg-muted/20">
            <h4 className="font-semibold text-sm">{isApprovalEvent ? 'Approval email behavior' : 'Action (Then send to)'}</h4>
            <div className="space-y-3">
               {isApprovalEvent && draft.eventType !== FINAL_AUDIT_SCHEDULE_EVENT ? (
                <p className="text-sm text-muted-foreground">
                   {isAuditSendBackEvent(draft.eventType)
                     ? 'Send-back email goes to the schedule creator with reviewer comments. Only people who already approved this submission and the approver sending it back are CC’d; pending approvers are excluded.'
                     : 'Current approvers receive submit/next-step notices, and actual participants plus the submitter receive final-approval notices.'} Rule enablement controls whether the email is sent; recipient settings cannot override these workflow participants. With no matching rule, the email is sent by default.
                </p>
              ) : (
                <>
               {draft.eventType === FINAL_AUDIT_SCHEDULE_EVENT && (
                <p className="text-sm text-muted-foreground">With no matching rule or any recipient mode other than workspace roles, the final approval email keeps its workflow participant audience. Selecting workspace roles replaces that audience for this event only; submit, approve, and send-back recipients are unchanged.</p>
              )}
              <div>
                <Label>{isPlanReminder ? 'To recipient mode' : 'Recipient mode'}</Label>
                <Select value={draft.receiverMode} onValueChange={v => set({ receiverMode: v as typeof draft.receiverMode })}>
                  <SelectTrigger aria-label={isPlanReminder ? 'To recipient mode' : 'Recipient mode'}><SelectValue placeholder="Select recipient mode" /></SelectTrigger>
                  <SelectContent>
                    {!isPlanReminder && <SelectItem value="default">{draft.eventType === FINAL_AUDIT_SCHEDULE_EVENT ? 'Workflow participants (default)' : 'All active users'}</SelectItem>}
                    <SelectItem value="user">Specific internal user</SelectItem>
                     <SelectItem value="role">Application workspace roles (select multiple)</SelectItem>
                    {!isPlanReminder && <>
                    <SelectItem value="project">All members of a project</SelectItem>
                    <SelectItem value="project_role">Role members in a project</SelectItem>
                    {draft.eventType === AUDIT_COMPLETE_EVENT && (
                      <SelectItem value="finding_action_takers">Findings Action Takers</SelectItem>
                    )}
                    <SelectItem value="linked_approver" disabled={!draft.eventType.startsWith('lessons.lesson_form.')}>Linked Lessons approver</SelectItem>
                    <SelectItem value="linked_creator" disabled={!draft.eventType.startsWith('lessons.lesson_form.')}>Linked Lessons creator</SelectItem>
                    </>}
                    <SelectItem value="external">{isPlanReminder ? 'Specific email address' : 'Specific external address'}</SelectItem>
                  </SelectContent>
                </Select>
                {!isPlanReminder && draft.receiverMode === 'default' && (
                   <p className="mt-1 text-xs text-muted-foreground">{draft.eventType === FINAL_AUDIT_SCHEDULE_EVENT
                     ? 'Sends the final approval email to the submitter and people who actually approved.'
                     : 'Leaves recipient fields blank. The system will send this email to every active user in your organization.'}</p>
                )}
                {draft.receiverMode === 'linked_approver' && <p className="mt-1 text-xs text-muted-foreground">Uses the approver linked to this Lessons Learned form. The form creator is used as the Reply-To address; From is the configured SMTP address.</p>}
                {draft.receiverMode === 'linked_creator' && <p className="mt-1 text-xs text-muted-foreground">Uses the creator of this Lessons Learned form as recipient. The approving user is used as the Reply-To address; From is the configured SMTP address.</p>}
                {draft.receiverMode === 'finding_action_takers' && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    One email is addressed to the distinct active users assigned as Action Takers to findings in the Audit being marked Complete. If no active Action Takers have email addresses, no message is sent.
                  </p>
                )}
              </div>
              {isPlanReminder && rule?.recipientMode === 'audit_reminder_participants' && <p className="text-xs text-muted-foreground">This saved rule uses automatic recipients. Choose a new To option to replace them when you save.</p>}
              {reminderToError && <p role="alert" className="text-sm text-destructive">{reminderToError}</p>}
              
              {draft.receiverMode === 'user' && (
                <div>
                  <Label>Internal user</Label>
                  <Select value={draft.receiverUserId} onValueChange={v => set({ receiverUserId: v })}>
                    <SelectTrigger><SelectValue placeholder="Select user..." /></SelectTrigger>
                    <SelectContent>
                      {users.map(u => (
                        <SelectItem key={u.id} value={u.id}>{u.fullName}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              
              {draft.receiverMode === 'external' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Receiver name{isPlanReminder ? ' (optional)' : ''}</Label>
                    <Input value={draft.receiverName} onChange={e => set({ receiverName: e.target.value })} placeholder="John Doe" />
                  </div>
                  <div>
                    <Label>Receiver email</Label>
                    <Input value={draft.receiverEmail} type="email" onChange={e => set({ receiverEmail: e.target.value })} placeholder="john@example.com" />
                  </div>
                </div>
              )}
              {draft.receiverMode === 'role' && (
                <div className="space-y-2">
                  <Label>Application workspace roles</Label>
                  {!hasRoleApplication && <p className="text-sm text-destructive">Select an event with a supported application before choosing roles.</p>}
                  {roleOptionsQuery.isLoading && <p className="text-sm text-muted-foreground">Loading {eventApp.toUpperCase()} roles...</p>}
                  {roleOptionsQuery.error && <p className="text-sm text-destructive">{message(roleOptionsQuery.error)}</p>}
                  {!roleOptionsQuery.isLoading && !roleOptionsQuery.error && roleOptionsQuery.data?.length === 0 && hasRoleApplication && <p className="text-sm text-muted-foreground">No active workspace roles are available for this application.</p>}
                  <SearchableSelectionList label="Search receiver roles">
                    {roleOptionsQuery.data?.map(role => (
                      <label key={role.id} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          checked={draft.roleNames.includes(role.name)}
                          onChange={event => set({ roleNames: event.target.checked
                            ? [...new Set([...draft.roleNames, role.name])]
                            : draft.roleNames.filter(name => name !== role.name) })}
                        />
                        {role.name}
                      </label>
                    ))}
                  </SearchableSelectionList>
                   <p className="text-xs text-muted-foreground">{isPlanReminder
                     ? 'Only role members whose assignment covers the audit’s project or department receive the email.'
                     : eventApp === 'audit'
                       ? 'Only Audit role members whose assignment covers the linked project(s) or department receive the email. Organization-wide assignments remain eligible.'
                       : 'Users assigned any selected active role in the event’s application will receive the email.'}</p>
                </div>
              )}
              {draft.receiverMode === 'project_role' && (
                <div><Label>Workspace role name</Label><Input className="mt-2" value={draft.roleName} onChange={e => set({ roleName: e.target.value })} placeholder="e.g. Auditor, QA/QC Manager" /><p className="mt-1 text-xs text-muted-foreground">The role is resolved in the application selected by the event type.</p></div>
              )}
              {(draft.receiverMode === 'project' || draft.receiverMode === 'project_role') && (
                <div><Label>Project</Label><Select value={draft.projectId} onValueChange={projectId => set({ projectId })}><SelectTrigger className="mt-2"><SelectValue placeholder="Select project..." /></SelectTrigger><SelectContent>{projects.map(project => <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>)}</SelectContent></Select></div>
              )}
                </>
              )}
            </div>
          </div>
          <EmailRuleCcEditor value={draft.cc} onChange={patch=>set({cc:{...draft.cc,...patch}})}
            toMode={toMode} eventType={draft.eventType} users={users} projects={projects}
            roles={roleOptionsQuery.data??[]} rolesLoading={roleOptionsQuery.isLoading} rolesError={roleOptionsQuery.error?message(roleOptionsQuery.error):undefined}/>
          {reminderCcError && <p role="alert" className="text-sm text-destructive">{reminderCcError}</p>}
          <EmailRuleTemplateEditor template={draft} onChange={set} eventType={draft.eventType} definitions={placeholdersQuery.data ?? []} definitionsLoading={placeholdersQuery.isLoading} definitionsError={!!placeholdersQuery.error} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!draft.name.trim() || !draft.eventType || busy || !!ccRolesError || !!ccSelectionError || (isPlanReminder && ((!isPlanOverdue && !reminderDaysValid) || !!reminderToError || !!reminderCcError))} onClick={save}>
            <Save className="mr-2 h-4 w-4" />
            {draft.subjectTemplate.trim() || draft.bodyTemplate.trim() ? 'Save rule & template' : isNew ? 'Create rule' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmailSimulator() {
  const eventsQuery = useEmailRuleEventCatalog();
  const usersQuery = useEmailRuleUserOptions();
  const simulate = useSimulateEmailRule();
  
  const [eventType, setEventType] = useState('');
  const [createdByUserId, setCreatedByUserId] = useState('');
  
  const events = eventsQuery.data ?? [];
  const users = usersQuery.data ?? [];
  
  const result = simulate.data;
  const isScheduleSendBack = isAuditSendBackEvent(eventType);
  const isScheduledReminder = isAuditPlanReminderEvent(eventType);

  const runSimulation = () => {
    simulate.mutate({
      data: {
        eventType,
        createdByUserId: createdByUserId || undefined
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Rule Simulator</CardTitle>
        <CardDescription>Test the routing logic to see which rule matches and who will receive the email.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-[2fr_2fr_auto] items-end">
          <div>
            <Label>Event</Label>
            <NativeSelection
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
              value={eventType}
              onChange={event => setEventType(event.target.value)}
            >
              <option value="">Select event...</option>
              {events.map(ev => <option key={ev.value} value={ev.value}>{ev.label}</option>)}
            </NativeSelection>
          </div>
          <div>
            <Label>Created by</Label>
            <Select value={createdByUserId || 'none'} onValueChange={v => setCreatedByUserId(v === 'none' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="System (No user)" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">System (No user)</SelectItem>
                {users.map(u => <SelectItem key={u.id} value={u.id}>{u.fullName}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
           <Button onClick={runSimulation} disabled={!eventType || isScheduleSendBack || isScheduledReminder || simulate.isPending}>
            <Search className="mr-2 h-4 w-4" />
            Simulate
          </Button>
        </div>

         {isScheduleSendBack && <p className="text-sm text-muted-foreground">Schedule send-back recipients depend on the actual schedule and its approval history. The email goes to its creator and CCs only approvers who acted on the current submission, including the reviewer who sent it back. This event cannot be previewed without a schedule.</p>}
         {isScheduledReminder && <p className="text-sm text-muted-foreground">This scheduled event checks the audit’s date, linked plan and scoped recipients. It cannot be simulated without an individual audit.</p>}

        {!isScheduledReminder && simulate.isError && (
          <div className="mt-4 rounded-lg border border-destructive/50 bg-destructive/5 p-4 text-sm text-destructive">
            <p className="font-semibold">Simulation failed</p>
            <p className="mt-1">{message(simulate.error)}</p>
          </div>
        )}

         {!isScheduleSendBack && !isScheduledReminder && simulate.isSuccess && result && (
          <div className={`mt-4 rounded-lg border p-5 ${result.matched ? 'bg-primary/5 border-primary/20' : 'bg-muted/30 border-muted'}`}>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h4 className="text-sm font-semibold flex items-center gap-2 mb-3">
                  <Settings2 className="h-4 w-4" /> Rule matched
                </h4>
                {result.matched && result.rule ? (
                  <div className="space-y-1 text-sm">
                    <p><span className="text-muted-foreground mr-2">Rule name:</span> <span className="font-medium">{result.rule.name}</span></p>
                    <p><span className="text-muted-foreground mr-2">Priority:</span> <span>{result.rule.priority}</span></p>
                    {result.rule.createdByUserId && <p><span className="text-muted-foreground mr-2">Condition:</span> <span>Restricted to specific creator</span></p>}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground italic">No custom rule matched. System default will apply.</p>
                )}
              </div>
              <div>
                <h4 className="text-sm font-semibold flex items-center gap-2 mb-3">
                  <MailCheck className="h-4 w-4" /> Resolved recipients ({result.recipients.length})
                </h4>
                {result.recipients.length > 0 ? (
                  <ul className="space-y-2">
                    {result.recipients.map((r, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                        <div>
                          {r.name && <span className="font-medium mr-1">{r.name}</span>}
                          <span className="text-muted-foreground">&lt;{r.email}&gt;</span>
                          {r.userId && <Badge variant="outline" className="ml-2 h-5 text-[10px]">Internal</Badge>}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground italic">No active recipients found.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
