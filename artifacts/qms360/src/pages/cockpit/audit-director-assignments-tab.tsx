import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListAuditDirectorAssignmentsQueryKey,
  useCreateAuditDirectorAssignmentsBulk,
  useEndAuditDirectorAssignment,
  useListAuditDirectorAssignments,
  type AuditDirectorAssignment,
} from '@workspace/api-client-react';
import {
  AlertCircle,
  Archive,
  BadgeCheck,
  CalendarDays,
  Check,
  CircleHelp,
  FileSignature,
  History,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatDate, type DateFormat } from '@workspace/spreadsheet-dates';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';

type ScopeType = 'project' | 'department';
type ViewFilter = 'active' | 'scheduled' | 'history' | 'all';

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const dateLabel = (value: string | null, format: DateFormat) => value ? formatDate(value, format) : 'Open-ended';
const assignmentEndLabel = (assignment: AuditDirectorAssignment, format: DateFormat) =>
  assignment.state === 'cancelled' ? `Cancelled ${dateLabel(assignment.cancelledAt, format)}` : dateLabel(assignment.effectiveTo, format);
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed. Please try again.';

function AssignmentSkeleton() {
  return <div aria-label="Loading director assignments" className="space-y-3 p-4" data-testid="loading-director-assignments">
    {[0, 1, 2].map((row) => <div key={row} className="grid animate-pulse grid-cols-4 gap-4 rounded-xl border border-[#e6e2d8] bg-[#fbfaf7] p-4">
      <div className="h-4 rounded bg-[#e8e5dc]" /><div className="h-4 rounded bg-[#e8e5dc]" />
      <div className="h-4 rounded bg-[#e8e5dc]" /><div className="h-4 rounded bg-[#e8e5dc]" />
    </div>)}
  </div>;
}

function PersonMark({ name }: { name: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e9e5f1] font-mono text-xs font-semibold text-[#51466c]">{initials || '—'}</span>;
}

function Readiness({ hasSignature }: { hasSignature: boolean }) {
  return <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${hasSignature ? 'text-[#286b59]' : 'text-[#9a6931]'}`}>
    {hasSignature ? <BadgeCheck className="h-3.5 w-3.5" /> : <CircleHelp className="h-3.5 w-3.5" />}
    {hasSignature ? 'Signature ready' : 'Signature not set'}
  </span>;
}

export function AuditDirectorAssignmentsTab() {
  const client = useQueryClient();
  const { toast } = useToast();
  const listQuery = useListAuditDirectorAssignments({
    query: { queryKey: getListAuditDirectorAssignmentsQueryKey() },
  });
  const bulkCreateAssignment = useCreateAuditDirectorAssignmentsBulk();
  const endAssignment = useEndAuditDirectorAssignment();
  const [scopeType, setScopeType] = useState<ScopeType>('project');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [selectedDepartmentIds, setSelectedDepartmentIds] = useState<string[]>([]);
  const [scopeSearch, setScopeSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [view, setView] = useState<ViewFilter>('active');
  const [search, setSearch] = useState('');
  const [ending, setEnding] = useState<AuditDirectorAssignment | null>(null);
  const [effectiveTo, setEffectiveTo] = useState(today());
  const [savedMessage, setSavedMessage] = useState('');

  const payload = listQuery.data;
  const dateFormat = (payload?.dateFormat || 'DD/MM/YYYY') as DateFormat;

  useEffect(() => {
    if (payload?.today) {
      setEffectiveFrom(payload.today);
      setEffectiveTo(payload.today);
    }
  }, [payload?.today]);

  const scopes = scopeType === 'project' ? payload?.projects ?? [] : payload?.departments ?? [];
  const filteredScopes = useMemo(() => {
    const query = scopeSearch.trim().toLocaleLowerCase();
    if (!query) return scopes;
    return scopes.filter((scope) =>
      scope.name.toLocaleLowerCase().includes(query) || (scope.code ?? '').toLocaleLowerCase().includes(query),
    );
  }, [scopes, scopeSearch]);

  const activeScopeSelection = scopeType === 'project' ? selectedProjectIds : selectedDepartmentIds;
  const activeScopeSet = useMemo(() => new Set(activeScopeSelection), [activeScopeSelection]);
  const totalSelected = selectedProjectIds.length + selectedDepartmentIds.length;

  const currentOrScheduledByScope = useMemo(() => {
    const map = new Map<string, { active?: AuditDirectorAssignment; scheduled?: AuditDirectorAssignment }>();
    for (const item of payload?.items ?? []) {
      const key = `${item.scopeType}:${item.scopeId}`;
      const existing = map.get(key) ?? {};
      if (item.state === 'active' && !existing.active) existing.active = item;
      if (item.state === 'scheduled' && !existing.scheduled) existing.scheduled = item;
      map.set(key, existing);
    }
    return map;
  }, [payload?.items]);

  const toggleScope = (id: string) => {
    const updater = (prev: string[]) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]);
    if (scopeType === 'project') {
      setSelectedProjectIds(updater);
    } else {
      setSelectedDepartmentIds(updater);
    }
  };

  const selectAllVisible = () => {
    const visibleIds = filteredScopes.map((scope) => scope.id);
    const updater = (prev: string[]) => Array.from(new Set([...prev, ...visibleIds]));
    if (scopeType === 'project') {
      setSelectedProjectIds(updater);
    } else {
      setSelectedDepartmentIds(updater);
    }
  };

  const clearCurrentScopeType = () => {
    if (scopeType === 'project') {
      setSelectedProjectIds([]);
    } else {
      setSelectedDepartmentIds([]);
    }
  };

  const clearAllScopes = () => {
    setSelectedProjectIds([]);
    setSelectedDepartmentIds([]);
  };

  const selectedUser = payload?.users.find((user) => user.id === userId);
  const activeCount = payload?.items.filter((item) => item.active).length ?? 0;
  const scheduledCount = payload?.items.filter((item) => item.state === 'scheduled').length ?? 0;
  const historicalCount = payload?.items.filter((item) => item.state === 'ended' || item.state === 'cancelled').length ?? 0;
  const filteredAssignments = useMemo(() => {
    const items = payload?.items ?? [];
    const normalized = search.trim().toLocaleLowerCase();
    return items
      .filter((item) => view === 'all' || (view === 'history' ? item.state === 'ended' || item.state === 'cancelled' : item.state === view))
      .filter((item) => !normalized || [item.scopeName, item.userName, item.userEmail, item.scopeType].some((value) => (value ?? '').toLocaleLowerCase().includes(normalized)))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.scopeName.localeCompare(b.scopeName) || a.userName.localeCompare(b.userName));
  }, [payload?.items, search, view]);

  const invalidate = () => client.invalidateQueries({ queryKey: getListAuditDirectorAssignmentsQueryKey() });
  const submitAssignment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const targetScopes = [
      ...selectedProjectIds.map((scopeId) => ({ scopeType: 'project' as const, scopeId })),
      ...selectedDepartmentIds.map((scopeId) => ({ scopeType: 'department' as const, scopeId })),
    ];
    if (targetScopes.length === 0 || !userId || !effectiveFrom) return;
    setSavedMessage('');
    bulkCreateAssignment.mutate({ data: { scopes: targetScopes, userId, effectiveFrom } }, {
      onSuccess: (result) => {
        void invalidate();
        const count = result.createdCount;
        const message = count === 1
          ? 'Director assignment saved.'
          : `Director assigned to ${count} scopes.`;
        setSavedMessage(message);
        toast({
          title: count === 1 ? 'Assignment saved' : `${count} assignments saved`,
          description: count === 1
            ? 'The effective responsibility is now recorded.'
            : 'All selected project and department responsibilities are now recorded.',
        });
        setSelectedProjectIds([]);
        setSelectedDepartmentIds([]);
        setScopeSearch('');
        setUserId('');
      },
      onError: (error) => toast({ title: 'Could not save assignment', description: errorText(error), variant: 'destructive' }),
    });
  };
  const confirmEnd = () => {
    if (!ending || !effectiveTo) return;
    endAssignment.mutate({ id: ending.id, data: { effectiveTo } }, {
      onSuccess: () => {
        void invalidate();
        setSavedMessage('Assignment end date saved. The historical record has been retained.');
        toast({ title: 'Assignment ended', description: 'The assignment remains available in history.' });
        setEnding(null);
      },
      onError: (error) => toast({ title: 'Could not end assignment', description: errorText(error), variant: 'destructive' }),
    });
  };

  const allVisibleSelected = filteredScopes.length > 0 && filteredScopes.every((scope) => activeScopeSet.has(scope.id));
  const selectionSummaryParts = [
    selectedProjectIds.length > 0 ? `${selectedProjectIds.length} ${selectedProjectIds.length === 1 ? 'project' : 'projects'}` : null,
    selectedDepartmentIds.length > 0 ? `${selectedDepartmentIds.length} ${selectedDepartmentIds.length === 1 ? 'department' : 'departments'}` : null,
  ].filter(Boolean);

  if (listQuery.isLoading) return <div className="space-y-5">
    <div className="grid gap-4 md:grid-cols-[1fr_320px]">
      <div className="h-28 animate-pulse rounded-2xl bg-[#e9e5dc]" />
      <div className="h-28 animate-pulse rounded-2xl bg-[#e9e5dc]" />
    </div>
    <div className="rounded-2xl border border-[#e6e2d8] bg-[#fffefa]"><AssignmentSkeleton /></div>
  </div>;

  if (listQuery.isError || !payload) return <section className="rounded-2xl border border-[#e6d9d1] bg-[#fffaf7] p-8 text-center" data-testid="error-director-assignments" role="alert">
    <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f4e6df] text-[#a24c37]"><AlertCircle className="h-5 w-5" /></span>
    <h2 className="mt-4 font-display text-xl font-semibold text-[#302b3b]">Assignments could not be loaded</h2>
    <p className="mx-auto mt-2 max-w-md text-sm text-[#77717b]">{listQuery.error ? errorText(listQuery.error) : 'The director assignment register is unavailable right now.'}</p>
    <Button className="mt-5 bg-[#51466c] text-white hover:bg-[#403654]" onClick={() => void listQuery.refetch()} data-testid="button-retry-director-assignments"><RefreshCw className="mr-2 h-4 w-4" />Try again</Button>
  </section>;

  return <div className="space-y-5 text-[#302b3b]">
    <header className="relative overflow-hidden rounded-2xl border border-[#dad4c8] bg-[#f2efe6] p-5 sm:p-7">
      <div className="pointer-events-none absolute -right-8 -top-16 h-56 w-56 rounded-full border-[30px] border-[#e6dfcc] opacity-70" />
      <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#d9d1bf] bg-[#faf8f1] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[.18em] text-[#6b604e]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#79673f]" /> Governance register
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-[-.035em] sm:text-[2.2rem]">Director assignments</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#706a70]">Maintain the accountable director for each project or Department Master scope. Every change keeps its effective dates and audit history.</p>
        </div>
        <div className="flex gap-2">
          <div className="min-w-[116px] rounded-xl border border-[#ded8cb] bg-[#faf8f1] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#81796d]">Current</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#51466c]" data-testid="text-active-assignment-count">{activeCount.toString().padStart(2, '0')}</p>
          </div>
          <div className="min-w-[116px] rounded-xl border border-[#ded8cb] bg-[#faf8f1] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#81796d]">Scheduled</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#79673f]" data-testid="text-scheduled-assignment-count">{scheduledCount.toString().padStart(2, '0')}</p>
          </div>
          <div className="min-w-[116px] rounded-xl border border-[#ded8cb] bg-[#faf8f1] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[.16em] text-[#81796d]">In history</p>
            <p className="mt-1 font-display text-2xl font-semibold text-[#706a70]" data-testid="text-historical-assignment-count">{historicalCount.toString().padStart(2, '0')}</p>
          </div>
        </div>
      </div>
    </header>

    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_370px]">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e1ddd3] bg-[#fffefa] shadow-[0_8px_28px_rgba(50,43,59,.045)]">
        <div className="flex flex-col gap-4 border-b border-[#ece8df] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2"><History className="h-4 w-4 text-[#76688f]" /><h2 className="font-display text-lg font-semibold">Responsibility register</h2></div>
            <p className="mt-1 text-xs text-[#817b80]">Historical rows are retained; ending an assignment never deletes it.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8f8990]" />
              <Input aria-label="Search assignments" className="h-9 w-full border-[#e2ddd2] bg-[#fbfaf7] pl-9 sm:w-48" placeholder="Find a scope or person" value={search} onChange={(event) => setSearch(event.target.value)} data-testid="input-search-assignments" />
            </div>
            <div className="flex rounded-lg border border-[#e2ddd2] bg-[#f7f5ef] p-1" role="group" aria-label="Assignment period filter">
              {([
                ['active', `Current ${activeCount}`],
                ['scheduled', `Scheduled ${scheduledCount}`],
                ['history', `History ${historicalCount}`],
                ['all', 'All'],
              ] as [ViewFilter, string][]).map(([key, label]) => <button key={key} type="button" onClick={() => setView(key)} className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${view === key ? 'bg-[#51466c] text-white shadow-sm' : 'text-[#716a72] hover:text-[#302b3b]'}`} aria-pressed={view === key} data-testid={`button-filter-${key}`}>{label}</button>)}
            </div>
          </div>
        </div>
        {savedMessage && <div className="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-[#cfe0d7] bg-[#f0f7f2] px-3 py-2 text-xs font-medium text-[#286b59]" role="status" data-testid="status-assignment-saved"><Check className="h-4 w-4 shrink-0" />{savedMessage}<button type="button" className="ml-auto rounded p-1 hover:bg-[#e1efe5]" aria-label="Dismiss save message" onClick={() => setSavedMessage('')} data-testid="button-dismiss-save-message"><X className="h-3.5 w-3.5" /></button></div>}
        {filteredAssignments.length === 0 ? <div className="px-6 py-14 text-center" data-testid="empty-director-assignments">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-[#d6d0c4] bg-[#f8f6f0] text-[#796f85]"><FileSignature className="h-6 w-6" /></div>
          <h3 className="mt-4 font-display text-lg font-semibold">{payload.items.length === 0 ? 'No directors assigned yet' : 'No matching assignments'}</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[#817b80]">{payload.items.length === 0 ? 'Start by assigning an existing QMS360 user to one or more projects or Department Master scopes.' : 'Try another search or switch the register filter.'}</p>
          {payload.items.length > 0 && <Button variant="outline" size="sm" className="mt-4 border-[#d9d3c8]" onClick={() => { setSearch(''); setView('all'); }} data-testid="button-clear-assignment-filters">Show all records</Button>}
        </div> : <>
          <div className="hidden grid-cols-[minmax(190px,1.15fr)_minmax(190px,1.1fr)_minmax(150px,.8fr)_minmax(130px,.75fr)_100px] gap-4 bg-[#f8f6f0] px-5 py-2.5 font-mono text-[9px] font-semibold uppercase tracking-[.16em] text-[#8a8378] lg:grid">
            <span>Scope</span><span>Responsible user</span><span>Designation / signature</span><span>Effective period</span><span className="text-right">Status</span>
          </div>
          <div className="divide-y divide-[#eeeae2]">
            {filteredAssignments.map((assignment) => <AssignmentRow key={assignment.id} assignment={assignment} dateFormat={dateFormat} onEnd={(item) => { setEnding(item); setEffectiveTo(payload.today); }} />)}
          </div>
        </>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ece8df] bg-[#fbfaf7] px-5 py-3 text-[11px] text-[#837d82]">
          <span data-testid="text-assignment-result-count">Showing {filteredAssignments.length} of {payload.items.length} records</span>
          <span className="inline-flex items-center gap-1.5"><Archive className="h-3.5 w-3.5" />Records are preserved for audit</span>
        </div>
      </section>

      <aside className="overflow-hidden rounded-2xl border border-[#d9d3c8] bg-[#f4f1e9] xl:sticky xl:top-5">
        <div className="border-b border-[#e1dbcf] px-5 py-4">
          <div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#51466c] text-white"><Plus className="h-4 w-4" /></span><div><h2 className="font-display text-lg font-semibold">Assign a director</h2><p className="text-xs text-[#7f7871]">Assign to one or multiple scopes</p></div></div>
        </div>
        <form onSubmit={submitAssignment} className="space-y-4 p-5">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-xs font-semibold text-[#615b62]">Scopes (select projects and/or departments)</legend>
            <div className="grid grid-cols-2 rounded-lg border border-[#dfd9ce] bg-[#fbfaf7] p-1">
              {(['project', 'department'] as ScopeType[]).map((kind) => {
                const count = kind === 'project' ? selectedProjectIds.length : selectedDepartmentIds.length;
                return <button key={kind} type="button" onClick={() => { setScopeType(kind); setScopeSearch(''); }} className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-medium transition-colors ${scopeType === kind ? 'bg-[#51466c] text-white' : 'text-[#736d73] hover:bg-[#f0ede5]'}`} aria-pressed={scopeType === kind} data-testid={`button-scope-${kind}`}>
                  <span>{kind === 'department' ? 'Department Master' : 'Project'}</span>
                  {count > 0 && <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none ${scopeType === kind ? 'bg-white/20 text-white' : 'bg-[#e9e5f1] text-[#51466c]'}`} data-testid={`badge-selected-${kind}-count`}>{count}</span>}
                </button>;
              })}
            </div>
          </fieldset>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="director-scope-search" className="text-xs font-semibold text-[#615b62]">
                {scopeType === 'project' ? 'Projects' : 'Department Master scopes'}
              </Label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={selectAllVisible}
                  disabled={filteredScopes.length === 0 || allVisibleSelected}
                  className="font-medium text-[#51466c] hover:underline disabled:cursor-not-allowed disabled:text-[#a69fa8] disabled:no-underline"
                  data-testid="button-select-all-scopes"
                >
                  Select all{scopeSearch.trim() ? ' shown' : ''}
                </button>
                <span className="text-[#c9c2b6]">·</span>
                <button
                  type="button"
                  onClick={clearCurrentScopeType}
                  disabled={activeScopeSelection.length === 0}
                  className="font-medium text-[#7c747e] hover:underline disabled:cursor-not-allowed disabled:text-[#b7b0a5] disabled:no-underline"
                  data-testid="button-clear-tab-scopes"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8f8990]" />
              <Input
                id="director-scope-search"
                aria-label={`Filter ${scopeType === 'project' ? 'projects' : 'departments'}`}
                className="h-8 border-[#ddd7cc] bg-[#fffefa] pl-8 text-xs"
                placeholder={scopeType === 'project' ? 'Search projects…' : 'Search departments…'}
                value={scopeSearch}
                onChange={(event) => setScopeSearch(event.target.value)}
                data-testid="input-search-scopes"
              />
            </div>

            <div className="max-h-52 overflow-y-auto rounded-xl border border-[#ddd7cc] bg-[#fffefa] divide-y divide-[#f0ece3]" data-testid="list-assignment-scopes">
              {filteredScopes.length === 0 ? (
                <p className="px-3 py-5 text-center text-xs text-[#8a8178]">
                  {scopes.length === 0
                    ? `No ${scopeType === 'project' ? 'projects' : 'departments'} are available.`
                    : `No ${scopeType === 'project' ? 'projects' : 'departments'} match "${scopeSearch.trim()}".`}
                </p>
              ) : filteredScopes.map((scope) => {
                const checked = activeScopeSet.has(scope.id);
                const existing = currentOrScheduledByScope.get(`${scopeType}:${scope.id}`);
                return (
                  <label
                    key={scope.id}
                    className={`flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-xs transition-colors hover:bg-[#faf8f3] ${checked ? 'bg-[#f4f1f8]' : ''}`}
                    data-testid={`option-scope-${scopeType}-${scope.id}`}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleScope(scope.id)}
                      className="mt-0.5 border-[#b8b0c4] data-[state=checked]:border-[#51466c] data-[state=checked]:bg-[#51466c]"
                      data-testid={`checkbox-scope-${scopeType}-${scope.id}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-[#302b3b]">
                        {scope.name}{scope.code ? <span className="font-normal text-[#857e86]"> · {scope.code}</span> : null}
                      </span>
                      {existing?.scheduled ? (
                        <span className="mt-0.5 block truncate text-[10px] text-[#8a6a2e]">
                          Scheduled {dateLabel(existing.scheduled.effectiveFrom, dateFormat)}: {existing.scheduled.userName}
                        </span>
                      ) : existing?.active ? (
                        <span className="mt-0.5 block truncate text-[10px] text-[#7c757e]">
                          Current: {existing.active.userName}
                        </span>
                      ) : (
                        <span className="mt-0.5 block text-[10px] text-[#9b948b]">Unassigned</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>

            {totalSelected > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#dcd6e6] bg-[#efecf5] px-3 py-2 text-[11px] text-[#4c4166]" data-testid="status-selected-scopes">
                <span className="font-medium">
                  Selected: {selectionSummaryParts.join(' and ')}
                </span>
                <button
                  type="button"
                  onClick={clearAllScopes}
                  className="shrink-0 font-semibold text-[#51466c] hover:underline"
                  data-testid="button-clear-all-scopes"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="director-user" className="text-xs font-semibold text-[#615b62]">Existing QMS360 user</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger id="director-user" className="border-[#ddd7cc] bg-[#fffefa]" data-testid="select-assignment-user"><SelectValue placeholder="Choose a user profile" /></SelectTrigger>
              <SelectContent>{payload.users.map((user) => <SelectItem key={user.id} value={user.id} disabled={!user.hasSignature || !user.designation?.trim()}>
                <span className="flex flex-col"><span>{user.name}{!user.hasSignature || !user.designation?.trim() ? ' · profile incomplete' : ''}</span><span className="text-[11px] text-[#837d82]">{user.email}</span></span>
              </SelectItem>)}</SelectContent>
            </Select>
            <p className="text-[11px] leading-4 text-[#817b80]">The user's QMS360 profile must have a designation and signature before assignment.</p>
          </div>
          {selectedUser && <div className="rounded-xl border border-[#ded8cb] bg-[#fbfaf7] p-3" data-testid={`card-selected-user-${selectedUser.id}`}>
            <div className="flex items-center gap-3"><PersonMark name={selectedUser.name} /><div className="min-w-0"><p className="truncate text-sm font-semibold">{selectedUser.name}</p><p className="truncate text-[11px] text-[#817b80]">{selectedUser.email}</p></div></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#eae6de] pt-2.5">
              <span className="text-xs text-[#756e75]">{selectedUser.designation || 'Designation not set'}</span><Readiness hasSignature={selectedUser.hasSignature} />
            </div>
          </div>}
          <div className="space-y-1.5">
            <Label htmlFor="effective-from" className="text-xs font-semibold text-[#615b62]">Effective from</Label>
            <div className="relative"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8b8193]" /><Input id="effective-from" type="date" required value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className="border-[#ddd7cc] bg-[#fffefa] pl-9" data-testid="input-effective-from" /></div>
          </div>
          <p className="flex gap-2 rounded-lg bg-[#ebe7de] px-3 py-2.5 text-[11px] leading-4 text-[#706961]"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#70618a]" />Select one or multiple projects and departments. Existing active assignments end the day before the new start date; conflicts block the batch.</p>
          <Button type="submit" className="w-full bg-[#51466c] text-white hover:bg-[#403654]" disabled={totalSelected === 0 || !userId || !effectiveFrom || !selectedUser?.hasSignature || !selectedUser.designation?.trim() || bulkCreateAssignment.isPending} data-testid="button-save-director-assignment">
            {bulkCreateAssignment.isPending
              ? <><RefreshCw className="mr-2 h-4 w-4 animate-spin" />{totalSelected > 1 ? `Assigning ${totalSelected} scopes…` : 'Saving assignment…'}</>
              : <><Check className="mr-2 h-4 w-4" />{totalSelected > 1 ? `Assign to ${totalSelected} scopes` : 'Save assignment'}</>}
          </Button>
          <p className="text-center font-mono text-[9px] uppercase tracking-[.12em] text-[#91897e]">One director · one or many scopes · dated record</p>
        </form>
      </aside>
    </div>

    <Dialog open={Boolean(ending)} onOpenChange={(open) => { if (!open && !endAssignment.isPending) setEnding(null); }}>
      <DialogContent className="max-w-md border-[#ded8cb] bg-[#fffefa]">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">End this responsibility</DialogTitle>
          <DialogDescription className="text-sm leading-5">Set the final effective date. This record will remain in the history register.</DialogDescription>
        </DialogHeader>
        {ending && <div className="space-y-4">
          <div className="rounded-xl border border-[#e6e1d7] bg-[#f8f6f0] p-3">
            <p className="font-mono text-[9px] uppercase tracking-[.16em] text-[#898174]">{ending.scopeType === 'department' ? 'Department Master' : 'Project'}</p>
            <p className="mt-1 text-sm font-semibold">{ending.scopeName}</p>
            <p className="mt-1 text-xs text-[#7b747b]">{ending.userName} · begins {dateLabel(ending.effectiveFrom, dateFormat)}</p>
          </div>
          <div className="space-y-1.5"><Label htmlFor="effective-to" className="text-xs font-semibold">{ending.state === 'scheduled' ? 'Cancel before start' : 'Effective through'}</Label><Input id="effective-to" type="date" required min={ending.state === 'scheduled' ? payload.today : ending.effectiveFrom} max={ending.state === 'scheduled' ? dayBefore(ending.effectiveFrom) : undefined} value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} data-testid="input-effective-to" /></div>
        </div>}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setEnding(null)} disabled={endAssignment.isPending} data-testid="button-cancel-end-assignment">Keep active</Button>
          <Button onClick={confirmEnd} disabled={!ending || !effectiveTo || (ending.state === 'scheduled' ? effectiveTo >= ending.effectiveFrom : effectiveTo < ending.effectiveFrom) || endAssignment.isPending} className="bg-[#51466c] text-white hover:bg-[#403654]" data-testid="button-confirm-end-assignment">{endAssignment.isPending ? 'Saving date…' : ending?.state === 'scheduled' ? 'Cancel scheduled assignment' : 'Save end date'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

function dayBefore(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function AssignmentRow({ assignment, dateFormat, onEnd }: { assignment: AuditDirectorAssignment; dateFormat: DateFormat; onEnd: (assignment: AuditDirectorAssignment) => void }) {
  return <article className="grid gap-3 px-4 py-4 transition-colors hover:bg-[#fcfbf8] sm:px-5 lg:grid-cols-[minmax(190px,1.15fr)_minmax(190px,1.1fr)_minmax(150px,.8fr)_minmax(130px,.75fr)_100px] lg:items-center lg:gap-4" data-testid={`row-director-assignment-${assignment.id}`}>
    <div className="min-w-0">
      <div className="flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[.08em] ${assignment.scopeType === 'project' ? 'bg-[#eee9f4] text-[#65577e]' : 'bg-[#e8eee7] text-[#45664f]'}`}>{assignment.scopeType === 'project' ? 'Project' : 'Department'}</span></div>
      <p className="mt-1.5 truncate text-sm font-semibold" data-testid={`text-assignment-scope-${assignment.id}`}>{assignment.scopeName}</p>
      <p className="mt-0.5 text-[10px] text-[#928a83] lg:hidden">{dateLabel(assignment.effectiveFrom, dateFormat)} — {assignmentEndLabel(assignment, dateFormat)}</p>
    </div>
    <div className="flex min-w-0 items-center gap-3">
      <PersonMark name={assignment.userName} />
      <div className="min-w-0"><p className="truncate text-sm font-medium" data-testid={`text-assignment-user-${assignment.id}`}>{assignment.userName}</p><p className="truncate text-xs text-[#817b80]">{assignment.userEmail}</p></div>
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="max-w-40 truncate text-xs text-[#716b71]">{assignment.designation || 'Designation not set'}</span>
      <Readiness hasSignature={assignment.hasSignature} />
    </div>
    <div className="hidden text-xs leading-5 text-[#6f6970] lg:block"><p>{dateLabel(assignment.effectiveFrom, dateFormat)}</p><p className="text-[11px] text-[#938c8a]">{assignment.state === 'cancelled' ? '' : 'to '}{assignmentEndLabel(assignment, dateFormat)}</p></div>
    <div className="flex items-center justify-between gap-3 lg:justify-end">
      <Badge className={assignment.state === 'active' ? 'border border-[#cfe1d6] bg-[#edf5ef] text-[#286b59] hover:bg-[#edf5ef]' : assignment.state === 'scheduled' ? 'border border-[#e4d9bc] bg-[#f8f1df] text-[#79673f] hover:bg-[#f8f1df]' : 'border border-[#e0ddd6] bg-[#f1efeb] text-[#77716f] hover:bg-[#f1efeb]'} data-testid={`status-assignment-${assignment.id}`}>{assignment.state === 'scheduled' ? 'Scheduled' : assignment.state === 'cancelled' ? 'Cancelled' : assignment.state === 'active' ? 'Active' : 'Ended'}</Badge>
      {assignment.state !== 'ended' && <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-[#655d67] hover:bg-[#f0ede7] hover:text-[#51466c]" onClick={() => onEnd(assignment)} data-testid={`button-end-assignment-${assignment.id}`}>{assignment.state === 'scheduled' ? 'Cancel' : 'End'}</Button>}
    </div>
  </article>;
}

export default AuditDirectorAssignmentsTab;
