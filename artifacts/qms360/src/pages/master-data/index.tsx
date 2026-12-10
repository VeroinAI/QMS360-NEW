import { SearchableSelectionList } from '@/components/ui/selection-search';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, Route, Switch } from 'wouter';
import {
  customFetch,
  useCreateMasterDataGroup, useCreateMasterDataValue, useDeleteMasterDataGroup,
  useDeleteMasterDataValue, useListMasterData, useUpdateMasterDataGroup,
  useUpdateMasterDataValue,
} from '@workspace/api-client-react';
import type { MasterDataGroup, MasterDataValue } from '@workspace/api-client-react';
import { AlertCircle, ArrowLeft, Database, Download, Lock, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch as Toggle } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { downloadChecklistQuestionWorkbook, parseChecklistQuestionWorkbook } from './checklist-question-workbook';
import { MasterDataRolePicker } from './role-picker';

const scopes = ['global', 'qaqc', 'lessons', 'audit'] as const;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';
const isDepartmentGroup = (code: string) => ['departments', 'department', 'department master'].includes(code.trim().toLowerCase());
const isActivitiesGroup = (code: string) => code.trim().toLowerCase() === 'activities';
const isAuditCategoryGroup = (code: string) => code.trim().toLowerCase() === 'audit_categories';
const isAuditChecklistGroup = (code: string) => ['audit_checklist_groups', 'audit checklist group master'].includes(code.trim().toLowerCase());
const isAuditChecklistQuestion = (code: string) => ['audit_checklist_questions', 'audit checklist question master'].includes(code.trim().toLowerCase());
const isAuditAreaGroup = (code: string) => ['audit area', 'audit_areas', 'audit_area'].includes(code.trim().toLowerCase());
const costIdText = (value: MasterDataValue) => typeof value.metadata?.costId === 'string' ? value.metadata.costId : '';
const metaText = (value: MasterDataValue | null | undefined, key: string) =>
  typeof value?.metadata?.[key] === 'string' ? value.metadata[key] : '';
const naturalCodeCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function MasterDataPage() {
  const query = useListMasterData();
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [groupEditor, setGroupEditor] = useState<MasterDataGroup | null>();
  const [valueEditor, setValueEditor] = useState<MasterDataValue | null>();
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'group' | 'value'; id: string; name: string }>();
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const updateValue = useUpdateMasterDataValue();
  const client = useQueryClient();
  const { toast } = useToast();
  const groups = (query.data?.items ?? []).filter(group =>
    (scope === 'all' || group.appScope === scope) &&
    `${group.name} ${group.code}`.toLowerCase().includes(search.toLowerCase()));
  const selected = query.data?.items.find(group => group.id === selectedId) ?? groups[0];
  const auditTypeOptions = query.data?.items.find(group => group.code.toLowerCase() === 'audit_types')
    ?.values.filter(value => value.active).map(({ value, label }) => ({ value, label })) ?? [];
  const auditTypeLabels = new Map(auditTypeOptions.map(type => [type.value, type.label]));
  const checklistGroupOptions = (query.data?.items.find(group => isAuditChecklistGroup(group.code))?.values ?? [])
    .filter(value => value.active)
    .sort((a, b) => naturalCodeCompare(a.value, b.value))
    .map(({ value, label }) => ({ value, label: `${value} — ${label}` }));
  const checklistGroupLabels = new Map(
    (query.data?.items.find(group => isAuditChecklistGroup(group.code))?.values ?? [])
      .map(({ value, label }) => [value, `${value} — ${label}`]),
  );
  const auditAreaOptions = (query.data?.items.find(group => isAuditAreaGroup(group.code))?.values ?? [])
    .filter(value => value.active)
    .map(({ value, label }) => ({ value, label }));
  const auditAreaLabels = new Map(
    (query.data?.items.find(group => isAuditAreaGroup(group.code))?.values ?? [])
      .map(({ value, label }) => [value, label]),
  );
  const questionCountByGroupCode = new Map<string, number>();
  for (const question of query.data?.items.find(group => isAuditChecklistQuestion(group.code))?.values ?? []) {
    if (!question.active) continue;
    const code = metaText(question, 'checklistGroupCode').trim().toLowerCase();
    if (!code) continue;
    questionCountByGroupCode.set(code, (questionCountByGroupCode.get(code) ?? 0) + 1);
  }
  const handleDownloadQuestionsExcel = async () => {
    if (!selected || !isAuditChecklistQuestion(selected.code)) return;
    setDownloadingExcel(true);
    try {
      await downloadChecklistQuestionWorkbook(checklistGroupOptions, auditAreaOptions, selected.values);
    } catch (error) {
      toast({ title: 'Could not download Excel file', description: errorText(error), variant: 'destructive' });
    } finally {
      setDownloadingExcel(false);
    }
  };
  const handleUploadQuestionsExcel = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingExcel(true);
    try {
      const bytes = await file.arrayBuffer();
      const rows = parseChecklistQuestionWorkbook(bytes, checklistGroupOptions, auditAreaOptions);
      const payload = await customFetch<{ created?: number; updated?: number }>('/api/platform/master-data/checklist-questions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      await client.invalidateQueries();
      const created = payload?.created ?? 0;
      const updated = payload?.updated ?? 0;
      toast({
        title: 'Checklist questions uploaded',
        description: `${created} created, ${updated} updated.`,
      });
    } catch (error) {
      toast({ title: 'Could not upload Excel file', description: errorText(error), variant: 'destructive' });
    } finally {
      setUploadingExcel(false);
    }
  };
  useEffect(() => { if (!selectedId && groups[0]) setSelectedId(groups[0].id); }, [groups, selectedId]);

  if (query.isLoading) return <Card><CardContent className="space-y-3 py-12"><div className="h-6 w-1/3 animate-pulse rounded bg-muted" /><div className="h-40 animate-pulse rounded bg-muted" /><p className="text-sm text-muted-foreground">Loading global master data…</p></CardContent></Card>;
  if (query.error && /403|forbidden/i.test(errorText(query.error))) return <Card><CardContent className="py-14 text-center"><Lock className="mx-auto mb-3 text-muted-foreground" /><p className="font-semibold">Administrator access required</p><p className="mt-1 text-sm text-muted-foreground">Only platform administrators can manage global master data.</p></CardContent></Card>;
  if (query.error) return <Card className="border-destructive"><CardContent className="flex items-center gap-3 py-8"><AlertCircle className="text-destructive" /><div className="flex-1"><p className="font-semibold">Master data unavailable</p><p className="text-sm text-muted-foreground">{errorText(query.error)}</p></div><Button variant="outline" onClick={() => query.refetch()}>Retry</Button></CardContent></Card>;

  return <div className="space-y-6">
    <header className="rounded-xl bg-primary p-6 text-primary-foreground">
      <Link href="/" className="mb-4 inline-flex items-center gap-2 text-sm opacity-80"><ArrowLeft className="size-4" />System overview</Link>
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest opacity-70">Global QMS360 configuration</p><h1 className="mt-2 text-3xl font-bold">Master Data</h1><p className="mt-2 opacity-80">Master Data — global lists of values used across all three applications.</p></div><Button variant="secondary" onClick={() => setGroupEditor(null)}><Plus className="mr-2 size-4" />Add group</Button></div>
    </header>
    {!query.data?.items.length ? <Card><CardContent className="py-14 text-center"><Database className="mx-auto mb-3 text-muted-foreground" /><p className="font-semibold">No master-data groups</p><Button className="mt-4" onClick={() => setGroupEditor(null)}>Add the first group</Button></CardContent></Card> :
    <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
      <Card><CardHeader><CardTitle>Value groups</CardTitle><CardDescription>{query.data.total} lists available</CardDescription></CardHeader><CardContent><div className="mb-4 grid gap-2"><div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search name or code" value={search} onChange={e => setSearch(e.target.value)} /></div><Select value={scope} onValueChange={setScope}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All applications</SelectItem>{scopes.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2">{groups.map(group => <button key={group.id} onClick={() => setSelectedId(group.id)} className={`w-full rounded-lg border p-3 text-left ${selected?.id === group.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'}`}><div className="flex items-center justify-between"><span className="font-medium">{group.name}</span><span className="flex gap-1">{group.isSystem && <Badge variant="outline"><Lock className="mr-1 size-3" />System</Badge>}<Badge variant="secondary">{group.values.length}</Badge></span></div><div className="mt-2 flex items-center justify-between text-xs text-muted-foreground"><code>{group.code}</code><Badge variant="outline">{group.appScope}</Badge></div></button>)}</div>
        {!groups.length && <p className="py-8 text-center text-sm text-muted-foreground">No groups match these filters.</p>}
      </CardContent></Card>
      {selected && <Card><CardHeader className="flex-row flex-wrap items-start justify-between gap-3"><div><CardTitle>{selected.name}</CardTitle><CardDescription>{selected.description || selected.code}</CardDescription></div><div className="flex flex-wrap gap-2">{isAuditChecklistQuestion(selected.code) && <><input ref={excelInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleUploadQuestionsExcel} /><Button size="sm" variant="outline" disabled={downloadingExcel} onClick={() => void handleDownloadQuestionsExcel()}><Download className="mr-2 size-4" />{downloadingExcel ? 'Downloading…' : 'Download Excel'}</Button><Button size="sm" variant="outline" disabled={uploadingExcel} onClick={() => excelInputRef.current?.click()}><Upload className="mr-2 size-4" />{uploadingExcel ? 'Uploading…' : 'Upload Excel'}</Button></>}<Button size="sm" variant="outline" onClick={() => setGroupEditor(selected)}><Pencil className="mr-2 size-4" />Edit group</Button>{!selected.isSystem && <Button size="icon" variant="outline" onClick={() => setDeleteTarget({ kind: 'group', id: selected.id, name: selected.name })}><Trash2 className="size-4 text-destructive" /></Button>}<Button size="sm" onClick={() => setValueEditor(null)}><Plus className="mr-2 size-4" />Add value</Button></div></CardHeader><CardContent>
          {selected.values.length ? (isAuditChecklistQuestion(selected.code) ? <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Sequence</TableHead><TableHead>Question No.</TableHead><TableHead>Checklist Group</TableHead><TableHead>Audit Area</TableHead><TableHead>Section</TableHead><TableHead>Clause_Ref</TableHead><TableHead>Question text</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{[...selected.values].sort((a, b) => naturalCodeCompare(metaText(a, 'checklistGroupCode'), metaText(b, 'checklistGroupCode')) || naturalCodeCompare(a.value, b.value) || (a.sortOrder - b.sortOrder)).map(value => {
            const checklistGroupCode = metaText(value, 'checklistGroupCode');
            const auditArea = metaText(value, 'auditArea');
            const section = metaText(value, 'section');
            const clauseRef = metaText(value, 'clauseRef');
            const questionText = metaText(value, 'questionText') || (value.label !== value.value ? value.label : '');
            return <TableRow key={value.id}><TableCell className="whitespace-nowrap">{value.sortOrder}</TableCell><TableCell className="font-medium whitespace-nowrap">{value.value}</TableCell><TableCell className="text-xs">{checklistGroupLabels.get(checklistGroupCode) ?? (checklistGroupCode || '—')}</TableCell><TableCell className="text-xs">{auditAreaLabels.get(auditArea) ?? (auditArea || '—')}</TableCell><TableCell className="text-xs">{section || '—'}</TableCell><TableCell className="text-xs whitespace-nowrap">{clauseRef || '—'}</TableCell><TableCell className="max-w-xs text-xs"><span className="line-clamp-2 whitespace-pre-wrap" title={questionText}>{questionText || '—'}</span></TableCell><TableCell><div className="flex items-center gap-2"><Toggle checked={value.active} disabled={updateValue.isPending} onCheckedChange={active => updateValue.mutate({ id: value.id, data: { active } }, { onSuccess: () => { client.invalidateQueries(); toast({ title: active ? 'Value activated' : 'Value deactivated' }); }, onError: e => toast({ title: 'Could not update value', description: errorText(e), variant: 'destructive' }) })} aria-label={`Toggle ${value.value}`} /><Badge variant={value.active ? 'secondary' : 'outline'}>{value.active ? 'Active' : 'Inactive'}</Badge></div></TableCell><TableCell><div className="flex justify-end gap-1"><Button size="icon" variant="ghost" onClick={() => setValueEditor(value)}><Pencil className="size-4" /></Button><Button size="icon" variant="ghost" onClick={() => setDeleteTarget({ kind: 'value', id: value.id, name: value.value })}><Trash2 className="size-4 text-destructive" /></Button></div></TableCell></TableRow>;
          })}</TableBody></Table></div> : <Table><TableHeader><TableRow><TableHead>{isAuditChecklistGroup(selected.code) ? 'Group Code' : 'Value'}</TableHead><TableHead>{isAuditChecklistGroup(selected.code) ? 'Checklist Group' : 'Label'}</TableHead>{isDepartmentGroup(selected.code) && <TableHead>Cost ID</TableHead>}{isAuditCategoryGroup(selected.code) && <TableHead>Linked Audit Types</TableHead>}{isActivitiesGroup(selected.code) && <TableHead>Applicable Audit Types</TableHead>}{isAuditChecklistGroup(selected.code) && <TableHead>Audit Type</TableHead>}{isAuditChecklistGroup(selected.code) && <TableHead>No of Questions in the group</TableHead>}{!isAuditChecklistGroup(selected.code) && <TableHead>Sort order</TableHead>}<TableHead>{isAuditChecklistGroup(selected.code) ? 'Status' : 'Active'}</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{(isAuditChecklistGroup(selected.code) ? [...selected.values].sort((a, b) => naturalCodeCompare(a.value, b.value)) : selected.values).map(value => {
            const auditTypeValues = Array.isArray(value.metadata?.auditTypeValues)
              ? value.metadata.auditTypeValues.filter((item): item is string => typeof item === 'string') : [];
            const checklistGroup = isAuditChecklistGroup(selected.code);
            const questionCount = checklistGroup ? (questionCountByGroupCode.get(value.value.trim().toLowerCase()) ?? 0) : 0;
            return <TableRow key={value.id}><TableCell className={checklistGroup ? 'font-medium whitespace-nowrap' : 'font-medium'}>{value.value}</TableCell><TableCell>{value.label}</TableCell>{isDepartmentGroup(selected.code) && <TableCell>{costIdText(value) || '—'}</TableCell>}{isAuditCategoryGroup(selected.code) && <TableCell className="text-xs text-muted-foreground">{auditTypeValues.length ? auditTypeValues.join(', ') : 'Not linked'}</TableCell>}{isActivitiesGroup(selected.code) && <TableCell className="text-xs text-muted-foreground">{auditTypeValues.length ? auditTypeValues.map(item => auditTypeLabels.get(item) ?? item).join(', ') : 'Not linked'}</TableCell>}{checklistGroup && <TableCell className="text-xs text-muted-foreground">{auditTypeValues.length ? auditTypeValues.map(item => auditTypeLabels.get(item) ?? item).join(', ') : 'Not linked'}</TableCell>}{checklistGroup && <TableCell className="text-sm">{questionCount > 0 ? questionCount : ''}</TableCell>}{!checklistGroup && <TableCell>{value.sortOrder}</TableCell>}<TableCell><div className="flex items-center gap-2"><Toggle checked={value.active} disabled={updateValue.isPending} onCheckedChange={active => updateValue.mutate({ id: value.id, data: { active } }, { onSuccess: () => { client.invalidateQueries(); toast({ title: active ? 'Value activated' : 'Value deactivated' }); }, onError: e => toast({ title: 'Could not update value', description: errorText(e), variant: 'destructive' }) })} aria-label={`Toggle ${value.label}`} />{checklistGroup && <Badge variant={value.active ? 'secondary' : 'outline'}>{value.active ? 'Active' : 'Inactive'}</Badge>}</div></TableCell><TableCell><div className="flex justify-end gap-1"><Button size="icon" variant="ghost" onClick={() => setValueEditor(value)}><Pencil className="size-4" /></Button><Button size="icon" variant="ghost" onClick={() => setDeleteTarget({ kind: 'value', id: value.id, name: value.label })}><Trash2 className="size-4 text-destructive" /></Button></div></TableCell></TableRow>;
          })}</TableBody></Table>) : <div className="py-14 text-center"><p className="font-semibold">No values in this group</p><p className="text-sm text-muted-foreground">Add the first selectable value.</p></div>}
      </CardContent></Card>}
    </div>}
    {groupEditor !== undefined && <GroupDialog group={groupEditor} close={() => setGroupEditor(undefined)} />}
     {valueEditor !== undefined && selected && <ValueDialog groupId={selected.id} groupCode={selected.code} groupScope={selected.appScope} auditTypes={auditTypeOptions} checklistGroups={checklistGroupOptions} auditAreas={auditAreaOptions} questionCount={valueEditor ? (questionCountByGroupCode.get(valueEditor.value.trim().toLowerCase()) ?? 0) : 0} value={valueEditor} close={() => setValueEditor(undefined)} />}
    {deleteTarget && <DeleteDialog target={deleteTarget} close={() => setDeleteTarget(undefined)} />}
  </div>;
}

function GroupDialog({ group, close }: { group: MasterDataGroup | null; close: () => void }) {
  const [form, setForm] = useState({ code: group?.code ?? '', name: group?.name ?? '', description: group?.description ?? '', appScope: group?.appScope ?? 'global', sortOrder: group?.sortOrder ?? 0 });
  const create = useCreateMasterDataGroup(); const update = useUpdateMasterDataGroup(); const client = useQueryClient(); const { toast } = useToast();
  const save = () => { const done = () => { client.invalidateQueries(); toast({ title: group ? 'Group updated' : 'Group created' }); close(); }; const fail = (e: unknown) => toast({ title: 'Could not save group', description: errorText(e), variant: 'destructive' }); if (group) update.mutate({ id: group.id, data: { name: form.name, description: form.description, appScope: form.appScope as typeof group.appScope, sortOrder: form.sortOrder } }, { onSuccess: done, onError: fail }); else create.mutate({ data: { ...form, appScope: form.appScope as 'global' } }, { onSuccess: done, onError: fail }); };
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent><DialogHeader><DialogTitle>{group ? 'Edit group' : 'Add master-data group'}</DialogTitle><DialogDescription>Define a reusable list and its application scope.</DialogDescription></DialogHeader><div className="space-y-4"><div><Label>Code</Label><Input disabled={!!group} value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></div><div><Label>Name</Label><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div><div><Label>Description</Label><Textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div><div><Label>Application scope</Label><Select value={form.appScope} onValueChange={appScope => setForm({ ...form, appScope: appScope as typeof form.appScope })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{scopes.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div><div><Label>Sort order</Label><Input type="number" value={form.sortOrder} onChange={e => setForm({ ...form, sortOrder: Number(e.target.value) })} /></div></div><DialogFooter><Button variant="outline" onClick={close}>Cancel</Button><Button disabled={!form.name.trim() || !form.code.trim() || create.isPending || update.isPending} onClick={save}>Save group</Button></DialogFooter></DialogContent></Dialog>;
}

export function ValueDialog({
  groupId, groupCode, groupScope, auditTypes, checklistGroups = [], auditAreas = [], questionCount = 0, value, close,
}: {
  groupId: string; groupCode: string; groupScope: string;
  auditTypes: { value: string; label: string }[];
  checklistGroups?: { value: string; label: string }[];
  auditAreas?: { value: string; label: string }[];
  questionCount?: number;
  value: MasterDataValue | null; close: () => void;
}) {
  const isActivities = isActivitiesGroup(groupCode);
  const isAuditCategory = isAuditCategoryGroup(groupCode);
  const isChecklistGroup = isAuditChecklistGroup(groupCode);
  const isChecklistQuestion = isAuditChecklistQuestion(groupCode);
  const isDepartment = isDepartmentGroup(groupCode);
  const requiresAuditTypes = isActivities || isChecklistGroup;
  const hidesAssignedRoles = requiresAuditTypes || isChecklistQuestion;
  const existingMetadata = value?.metadata ?? {};
  const [auditTypeError, setAuditTypeError] = useState('');
  const [questionError, setQuestionError] = useState('');
  const [form, setForm] = useState({
    value: value?.value ?? '', label: value?.label ?? '', sortOrder: value?.sortOrder ?? 0, active: value?.active ?? true,
    costId: value ? costIdText(value) : '',
    defaultRemarks: isActivities && typeof existingMetadata.activityDefaultRemarks === 'string'
      ? existingMetadata.activityDefaultRemarks : '',
    auditTypeValues: (requiresAuditTypes || isAuditCategory) && Array.isArray(existingMetadata.auditTypeValues)
      ? existingMetadata.auditTypeValues.filter((item): item is string => typeof item === 'string') : [],
    assignedRoles: existingMetadata.assignedRoles ?? [],
    checklistGroupCode: isChecklistQuestion ? metaText(value, 'checklistGroupCode') : '',
    auditArea: isChecklistQuestion ? metaText(value, 'auditArea') : '',
    section: isChecklistQuestion ? metaText(value, 'section') : '',
    clauseRef: isChecklistQuestion ? metaText(value, 'clauseRef') : '',
    questionText: isChecklistQuestion ? (metaText(value, 'questionText') || (value && value.label !== value.value ? value.label : '')) : '',
    sequenceText: isChecklistQuestion ? (value ? String(value.sortOrder) : '') : '',
  });
  const create = useCreateMasterDataValue(); const update = useUpdateMasterDataValue(); const client = useQueryClient(); const { toast } = useToast();
  const toggleAuditType = (typeValue: string, checked: boolean) => setForm(current => ({
    ...current,
    auditTypeValues: checked
      ? current.auditTypeValues.includes(typeValue) ? current.auditTypeValues : [...current.auditTypeValues, typeValue]
      : current.auditTypeValues.filter(item => item !== typeValue),
  }));
  const save = () => {
    if (isChecklistGroup && (!form.value.trim() || !form.label.trim())) return;
    if (isChecklistQuestion) {
      const parsedSeq = form.sequenceText.trim() === '' ? 0 : Number(form.sequenceText);
      if (!form.value.trim()) { setQuestionError('Question No. is required.'); return; }
      if (!form.checklistGroupCode.trim()) { setQuestionError('Select a Checklist Group.'); return; }
      if (!checklistGroups.some(item => item.value === form.checklistGroupCode)) {
        setQuestionError('Select an active Checklist Group from Audit Checklist Group Master.');
        return;
      }
      if (!form.auditArea.trim()) { setQuestionError('Select an Audit Area.'); return; }
      if (!auditAreas.some(item => item.value === form.auditArea)) {
        setQuestionError('Select an active Audit Area from Audit Area master data.');
        return;
      }
      if (!Number.isInteger(parsedSeq)) { setQuestionError('Sequence must be a whole number.'); return; }
      setQuestionError('');
    }
    if (requiresAuditTypes) {
      const activeTypeValues = new Set(auditTypes.map(type => type.value));
      const selectedActiveTypes = form.auditTypeValues.filter(type => activeTypeValues.has(type));
      if (!selectedActiveTypes.length) {
        setAuditTypeError(auditTypes.length
          ? 'Select at least one active Audit Type.'
          : 'Add an active Audit Type in Audit Type Master before saving.');
        return;
      }
      if (selectedActiveTypes.length !== form.auditTypeValues.length) {
        setAuditTypeError('Remove inactive Audit Types and select at least one active type.');
        return;
      }
    }
    const done = () => { client.invalidateQueries(); toast({ title: value ? 'Value updated' : 'Value added' }); close(); };
    const fail = (e: unknown) => toast({ title: 'Could not save value', description: errorText(e), variant: 'destructive' });
    const metadataForSave = { ...existingMetadata };
    if (hidesAssignedRoles) delete metadataForSave.assignedRoles;
    const questionSequence = isChecklistQuestion
      ? (form.sequenceText.trim() === '' ? 0 : Number(form.sequenceText))
      : form.sortOrder;
    const data = {
      value: (isChecklistGroup || isChecklistQuestion) ? form.value.trim() : form.value,
      label: isChecklistQuestion
        ? (form.questionText.trim() || form.value.trim())
        : (isChecklistGroup ? form.label.trim() : form.label),
      sortOrder: questionSequence,
      active: form.active,
      metadata: {
        ...metadataForSave,
        ...(!hidesAssignedRoles ? { assignedRoles: form.assignedRoles } : {}),
        ...(isDepartment ? { costId: form.costId.trim() } : {}),
        ...(isActivities ? { activityDefaultRemarks: form.defaultRemarks, auditTypeValues: form.auditTypeValues } : {}),
        ...(isChecklistGroup ? { auditTypeValues: form.auditTypeValues } : {}),
        ...(isChecklistQuestion ? {
          checklistGroupCode: form.checklistGroupCode.trim(),
          auditArea: form.auditArea.trim(),
          section: form.section.trim(),
          clauseRef: form.clauseRef.trim(),
          questionText: form.questionText.trim(),
        } : {}),
        ...(isAuditCategory ? { auditTypeValues: form.auditTypeValues } : {}),
      },
    };
    value ? update.mutate({ id: value.id, data }, { onSuccess: done, onError: fail }) : create.mutate({ groupId, data }, { onSuccess: done, onError: fail });
  };
  return <Dialog open onOpenChange={open => !open && close()}>
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{isChecklistQuestion ? (value ? 'Edit checklist question' : 'Add checklist question') : isChecklistGroup ? (value ? 'Edit checklist group' : 'Add checklist group') : (value ? 'Edit value' : 'Add value')}</DialogTitle>
        <DialogDescription>{isChecklistQuestion ? 'Define an Audit Checklist Question mapped to a Checklist Group and Audit Area.' : isChecklistGroup ? 'Define an Audit Checklist Group and map it to one or more Audit Types.' : 'Values are immediately available in application dropdowns.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div>
          <Label htmlFor="master-value-input">{isChecklistQuestion ? <>Question No. <span className="text-destructive">*</span></> : isChecklistGroup ? <>Group Code <span className="text-destructive">*</span></> : 'Value'}</Label>
          <Input id="master-value-input" required={isChecklistGroup || isChecklistQuestion} value={form.value} onChange={e => { setForm({ ...form, value: e.target.value }); setQuestionError(''); }} />
        </div>
        {!isChecklistQuestion && <div>
          <Label htmlFor="master-label-input">{isChecklistGroup ? <>Checklist Group <span className="text-destructive">*</span></> : 'Label'}</Label>
          <Input id="master-label-input" required={isChecklistGroup} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} />
        </div>}
        {isChecklistQuestion && <>
          <div>
            <Label htmlFor="question-checklist-group">Checklist Group <span className="text-destructive">*</span></Label>
            <Select value={form.checklistGroupCode || undefined} onValueChange={checklistGroupCode => { setForm({ ...form, checklistGroupCode }); setQuestionError(''); }}>
              <SelectTrigger id="question-checklist-group"><SelectValue placeholder="Select Checklist Group" /></SelectTrigger>
              <SelectContent>{checklistGroups.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            {!checklistGroups.length && <p className="mt-1 text-xs text-muted-foreground">Add an active Checklist Group in Audit Checklist Group Master first.</p>}
            {form.checklistGroupCode && !checklistGroups.some(item => item.value === form.checklistGroupCode) && <p className="mt-1 text-xs text-destructive">Saved Checklist Group ({form.checklistGroupCode}) is inactive. Select an active Checklist Group.</p>}
          </div>
          <div>
            <Label htmlFor="question-audit-area">Audit Area <span className="text-destructive">*</span></Label>
            <Select value={form.auditArea || undefined} onValueChange={auditArea => { setForm({ ...form, auditArea }); setQuestionError(''); }}>
              <SelectTrigger id="question-audit-area"><SelectValue placeholder="Select Audit Area" /></SelectTrigger>
              <SelectContent>{auditAreas.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            {!auditAreas.length && <p className="mt-1 text-xs text-muted-foreground">Add an active Audit Area in Audit Area master data first.</p>}
            {form.auditArea && !auditAreas.some(item => item.value === form.auditArea) && <p className="mt-1 text-xs text-destructive">Saved Audit Area ({form.auditArea}) is inactive. Select an active Audit Area.</p>}
          </div>
          <div>
            <div className="flex items-center justify-between"><Label htmlFor="question-section-input">Section</Label><span className="text-xs text-muted-foreground">{form.section.length} / 100</span></div>
            <Input id="question-section-input" maxLength={100} value={form.section} onChange={e => setForm({ ...form, section: e.target.value.slice(0, 100) })} />
          </div>
          <div>
            <div className="flex items-center justify-between"><Label htmlFor="question-clause-ref-input">Clause_Ref</Label><span className="text-xs text-muted-foreground">{form.clauseRef.length} / 50</span></div>
            <Input id="question-clause-ref-input" maxLength={50} value={form.clauseRef} onChange={e => setForm({ ...form, clauseRef: e.target.value.slice(0, 50) })} />
          </div>
          <div>
            <div className="flex items-center justify-between"><Label htmlFor="question-text-input">Question text</Label><span className="text-xs text-muted-foreground">{form.questionText.length} / 1500</span></div>
            <Textarea id="question-text-input" rows={4} maxLength={1500} value={form.questionText} onChange={e => setForm({ ...form, questionText: e.target.value.slice(0, 1500) })} />
          </div>
          <div>
            <Label htmlFor="question-sequence-input">Sequence</Label>
            <Input id="question-sequence-input" type="number" step={1} value={form.sequenceText} onChange={e => { setForm({ ...form, sequenceText: e.target.value }); setQuestionError(''); }} />
          </div>
          {questionError && <p className="text-sm text-destructive" role="alert">{questionError}</p>}
        </>}
        {isDepartment && <div><Label htmlFor="department-cost-id">Cost ID</Label><Input id="department-cost-id" type="text" value={form.costId} onChange={e => setForm({ ...form, costId: e.target.value })} /></div>}
        {!hidesAssignedRoles && <MasterDataRolePicker scope={groupScope} value={form.assignedRoles}
          onChange={assignedRoles => setForm(current => ({ ...current, assignedRoles }))} />}
        {requiresAuditTypes && <fieldset className="space-y-2 rounded-md border p-3" aria-required="true" aria-describedby={auditTypeError ? 'activity-audit-types-error' : undefined}>
          <legend className="px-1 text-sm font-medium">{isChecklistGroup ? 'Audit Type' : 'Applicable Audit Types'} <span className="text-destructive">*</span></legend>
          <p className="text-xs text-muted-foreground">{isChecklistGroup ? 'Select one or more Audit Types from Audit Type Master.' : 'Select one or more Audit Types that use this activity.'}</p>
          <SearchableSelectionList label="Search Audit Types">
            {auditTypes.map(type => <label key={type.value} className="flex items-center gap-2 text-sm">
              <Checkbox checked={form.auditTypeValues.includes(type.value)}
                onCheckedChange={checked => { toggleAuditType(type.value, checked === true); setAuditTypeError(''); }} />
              {type.label}
            </label>)}
          </SearchableSelectionList>
          {!auditTypes.length && <p className="text-sm text-muted-foreground">Add an active Audit Type in Audit Type Master first.</p>}
          {form.auditTypeValues.filter(item => !auditTypes.some(type => type.value === item)).map(item => <label key={item} className="flex items-center gap-2 text-sm text-destructive">
            <Checkbox checked onCheckedChange={() => toggleAuditType(item, false)} />
            Unavailable Audit Type: {item} (remove this selection)
          </label>)}
          <p className="text-xs text-muted-foreground">{form.auditTypeValues.length} {form.auditTypeValues.length === 1 ? 'type' : 'types'} selected</p>
          {auditTypeError && <p id="activity-audit-types-error" className="text-sm text-destructive" role="alert">{auditTypeError}</p>}
        </fieldset>}
        {isActivities && <div>
          <Label>Activities / Section Remarks</Label>
          <Textarea rows={6} value={form.defaultRemarks} onChange={e => setForm({ ...form, defaultRemarks: e.target.value })}
            placeholder="Enter the default multiline remarks copied into a new Audit Plan activity row" />
          <p className="mt-1 text-xs text-muted-foreground">When this activity is selected in a new Audit Plan, these remarks are copied into the row and can still be edited for that plan.</p>
        </div>}
        {isAuditCategory && <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">Linked Audit Types</legend>
          <SearchableSelectionList label="Search linked Audit types">
          {auditTypes.map(type => <label key={type.value} className="flex items-center gap-2 text-sm">
            <Checkbox checked={form.auditTypeValues.includes(type.value)} onCheckedChange={checked => setForm(current => ({
              ...current, auditTypeValues: checked === true ? [...current.auditTypeValues, type.value] : current.auditTypeValues.filter(item => item !== type.value),
            }))} />{type.label}
          </label>)}
          </SearchableSelectionList>
          {!auditTypes.length && <p className="text-sm text-muted-foreground">Add an active Audit Type in master data first.</p>}
          <p className="text-xs text-muted-foreground">Until any category is linked, existing categories remain available for all Audit Types. Once links exist, only linked categories appear for each type.</p>
        </fieldset>}
        {isChecklistGroup && <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="font-medium">No of Questions in the group</span>
          <span className="text-muted-foreground">{questionCount > 0 ? questionCount : ''}</span>
        </div>}
        {!isChecklistGroup && !isChecklistQuestion && <div><Label>Sort order</Label><Input type="number" value={form.sortOrder} onChange={e => setForm({ ...form, sortOrder: Number(e.target.value) })} /></div>}
        {(value || isChecklistGroup || isChecklistQuestion) && <label className="flex items-center gap-3"><Toggle checked={form.active} onCheckedChange={active => setForm({ ...form, active })} />{(isChecklistGroup || isChecklistQuestion) ? `Status: ${form.active ? 'Active' : 'Inactive'}` : 'Active'}</label>}
      </div>
      <DialogFooter><Button variant="outline" onClick={close}>Cancel</Button>
        <Button disabled={!form.value.trim() || (isChecklistGroup && !form.label.trim()) || (isChecklistQuestion && (!form.checklistGroupCode.trim() || !form.auditArea.trim())) || create.isPending || update.isPending} onClick={save}>Save value</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function DeleteDialog({ target, close }: { target: { kind: 'group' | 'value'; id: string; name: string }; close: () => void }) {
  const group = useDeleteMasterDataGroup(); const value = useDeleteMasterDataValue(); const client = useQueryClient(); const { toast } = useToast();
  const remove = () => { const mutation = target.kind === 'group' ? group : value; mutation.mutate({ id: target.id }, { onSuccess: () => { client.invalidateQueries(); toast({ title: `${target.kind === 'group' ? 'Group' : 'Value'} deleted` }); close(); }, onError: e => toast({ title: 'Delete failed', description: errorText(e), variant: 'destructive' }) }); };
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent><DialogHeader><DialogTitle>Delete {target.name}?</DialogTitle><DialogDescription>This action permanently removes the {target.kind}. Existing records retain their stored raw values.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={close}>Cancel</Button><Button variant="destructive" onClick={remove}>Delete</Button></DialogFooter></DialogContent></Dialog>;
}

export function MasterDataRoutes() {
  return <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8"><Switch><Route path="/master-data" component={MasterDataPage} /></Switch></main>;
}