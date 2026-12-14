import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetAuditQueryKey,
  useConfirmAuditEvidence,
  useCreateAuditEvidenceIntent,
  type Audit,
  type ChecklistItem,
} from "@workspace/api-client-react";

type EvidenceFileRef = { id: string; fileName: string; storageUrl?: string | null };
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Paperclip, Pencil, Trash2, XCircle } from "lucide-react";
import { checklistFindings } from "./checklist-workbook";

export type MasterChecklistItem = ChecklistItem & {
  masterQuestionId?: string | null;
  checklistGroupCode?: string | null;
  checklistGroupName?: string | null;
  questionNumber?: string | null;
  section?: string | null;
  questionStatus?: string | null;
  yesNoNa?: "Yes" | "No" | "NA" | null;
};

export type MatchedChecklistGroup = {
  id: string;
  code: string;
  name: string;
  auditTypes: string[];
  activeQuestionCount: number;
};

type MasterGroupsResponse = {
  auditTypes: string[];
  groups: MatchedChecklistGroup[];
};

type ImportMasterResponse = {
  audit: Audit;
  importedCount: number;
  skippedCount: number;
};

const YES_NO_NA_OPTIONS = ["Yes", "No", "NA"] as const;
const RISK_LEVEL_OPTIONS = ["Low", "Medium", "High"] as const;
const RISK_EXEMPT_FINDINGS = new Set(["Not applicable", "Good Practices"]);
const CLEAR_VALUE = "__clear__";

const compareNatural = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

export function ImportChecklistDialog({
  auditId,
  open,
  onOpenChange,
  onImported,
}: {
  auditId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (audit: Audit, firstGroupCode?: string) => void;
}) {
  const { toast } = useToast();
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const groupsQuery = useQuery<MasterGroupsResponse>({
    queryKey: ["/api/audit/audits", auditId, "checklist", "master-groups"],
    queryFn: () => customFetch<MasterGroupsResponse>(`/api/audit/audits/${auditId}/checklist/master-groups`, { method: "GET" }),
    enabled: open && Boolean(auditId),
    staleTime: 0,
  });

  useEffect(() => {
    if (!open) {
      setSelectedCodes([]);
      setSubmitting(false);
    }
  }, [open]);

  const groups = groupsQuery.data?.groups ?? [];
  const auditTypes = groupsQuery.data?.auditTypes ?? [];

  const toggleGroup = (code: string, checked: boolean) => {
    setSelectedCodes(current =>
      checked ? [...new Set([...current, code])] : current.filter(item => item !== code),
    );
  };

  const handleImport = async () => {
    if (!selectedCodes.length || submitting) return;
    setSubmitting(true);
    try {
      const result = await customFetch<ImportMasterResponse>(
        `/api/audit/audits/${auditId}/checklist/import-master`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupCodes: selectedCodes }),
        },
      );
      const summary = result.skippedCount > 0
        ? `Imported ${result.importedCount} active question(s); ${result.skippedCount} already present.`
        : `Imported ${result.importedCount} active question(s) from Audit Checklist Question Master.`;
      toast({ title: "Checklist imported", description: summary });
      onImported(result.audit, selectedCodes[0]);
      onOpenChange(false);
    } catch (error) {
      toast({ title: "Unable to import checklist", description: errorMessage(error), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={value => { if (!submitting) onOpenChange(value); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import Checklist</DialogTitle>
          <DialogDescription>
            Select one or more Audit Checklist Groups matching this audit&apos;s Audit Type. Only Active questions from Audit Checklist Question Master will be imported.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Audit Type:</span>
            {auditTypes.length > 0
              ? auditTypes.map(type => <Badge key={type} variant="secondary">{type}</Badge>)
              : <span>No Audit Type assigned to this audit.</span>}
          </div>

          {groupsQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading matching Audit Checklist Groups…</p>
          ) : groupsQuery.error ? (
            <p className="py-4 text-sm text-destructive">{errorMessage(groupsQuery.error)}</p>
          ) : !auditTypes.length ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              This audit does not have an Audit Type configured on its Audit Plan or Schedule, so no Checklist Groups can be matched.
            </p>
          ) : !groups.length ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              No active Audit Checklist Groups match this audit&apos;s Audit Type ({auditTypes.join(", ")}). Configure groups in Master Data → Audit Checklist Group Master.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{selectedCodes.length} of {groups.length} group(s) selected</span>
                <div className="flex gap-3">
                  <button
                    type="button"
                    className="underline hover:text-foreground"
                    onClick={() => setSelectedCodes(groups.map(group => group.code))}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="underline hover:text-foreground"
                    onClick={() => setSelectedCodes([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="max-h-72 divide-y overflow-y-auto rounded-md border">
                {groups.map(group => {
                  const checked = selectedCodes.includes(group.code);
                  const checkboxId = `import-checklist-group-${group.id}`;
                  return (
                    <label
                      key={group.id}
                      htmlFor={checkboxId}
                      className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/40"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        onCheckedChange={value => toggleGroup(group.code, value === true)}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium">{group.code} — {group.name}</span>
                          <Badge variant="outline">{group.activeQuestionCount} Active</Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {group.auditTypes.join(", ")}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={submitting || !selectedCodes.length || groupsQuery.isLoading}
            onClick={() => void handleImport()}
          >
            {submitting ? "Importing…" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MasterGroupRow({
  auditId,
  item,
  srNo,
  areaLabel,
  filesById,
  readOnly,
  deleteBlockReason,
  onDownloadEvidence,
  onOpenEdit,
  onRequestDelete,
}: {
  auditId: string;
  item: MasterChecklistItem;
  srNo: number;
  areaLabel: string;
  filesById: Map<string, EvidenceFileRef>;
  readOnly: boolean;
  deleteBlockReason: string | null;
  onDownloadEvidence: (storageUrl: string, fileName: string) => Promise<void>;
  onOpenEdit: (item: ChecklistItem) => void;
  onRequestDelete: (item: ChecklistItem) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [description, setDescription] = useState(item.description ?? item.notes ?? "");
  const [savingField, setSavingField] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingFindingChange, setPendingFindingChange] = useState<{
    nextFinding: string;
    previousRiskLevel: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const intent = useCreateAuditEvidenceIntent();
  const confirm = useConfirmAuditEvidence();

  useEffect(() => {
    setDescription(item.description ?? item.notes ?? "");
  }, [item.description, item.notes]);

  const isNaLocked = item.yesNoNa === "NA";
  const currentFinding = item.auditFinding || (checklistFindings.find(v => v === item.result) ?? "");
  const isRiskExempt = RISK_EXEMPT_FINDINGS.has(currentFinding);
  const displayedRiskLevel = isRiskExempt && !isNaLocked ? "" : (item.riskLevel ?? "");

  const patchInline = async (patch: Record<string, unknown>) => {
    if (readOnly) return;
    setSavingField(true);
    try {
      const updated = await customFetch<Audit>(
        `/api/audit/audits/${auditId}/checklist/items/${item.id}/inline`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
      );
      qc.setQueryData(getGetAuditQueryKey(auditId), updated);
      void qc.invalidateQueries({ queryKey: getGetAuditQueryKey(auditId) });
    } catch (error) {
      toast({ title: "Unable to save checklist change", description: errorMessage(error), variant: "destructive" });
    } finally {
      setSavingField(false);
    }
  };

  const handleFindingChange = (value: string) => {
    if (readOnly || savingField || isNaLocked) return;
    const nextFinding = value === CLEAR_VALUE ? null : value;
    if (nextFinding && RISK_EXEMPT_FINDINGS.has(nextFinding)) {
      if (item.riskLevel) {
        setPendingFindingChange({ nextFinding, previousRiskLevel: item.riskLevel });
        return;
      }
      void patchInline({ auditFinding: nextFinding, riskLevel: null });
      return;
    }
    void patchInline({ auditFinding: nextFinding });
  };

  const handleUploadEvidence = async (files: File[]) => {
    if (!files.length || readOnly || uploading || isNaLocked) return;
    setUploading(true);
    try {
      const uploadedIds: string[] = [];
      for (const file of files) {
        const type = file.type || "application/octet-stream";
        const upload = await intent.mutateAsync({
          data: {
            recordType: "audit",
            recordId: auditId,
            category: "checklist",
            fileName: file.name,
            mimeType: type,
            sizeBytes: file.size,
            clientReference: crypto.randomUUID(),
          },
        });
        await customFetch(upload.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": type } });
        await confirm.mutateAsync({ id: upload.id });
        uploadedIds.push(upload.id);
      }
      const nextIds = [...new Set([...(item.evidenceIds ?? []), ...uploadedIds])];
      await patchInline({ evidenceIds: nextIds });
      void qc.invalidateQueries({ queryKey: ["/api/audit/evidence"] });
      toast({ title: "Evidence attached" });
    } catch (error) {
      toast({ title: "Unable to attach evidence", description: errorMessage(error), variant: "destructive" });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUploading(false);
    }
  };

  const handleRemoveEvidence = async (evidenceId: string) => {
    if (readOnly || savingField || isNaLocked) return;
    const nextIds = (item.evidenceIds ?? []).filter(id => id !== evidenceId);
    await patchInline({ evidenceIds: nextIds });
  };

  return (
    <>
    <TableRow>
      <TableCell className="align-top font-medium tabular-nums">{srNo}</TableCell>
      <TableCell className="align-top whitespace-nowrap">{item.questionNumber || "—"}</TableCell>
      <TableCell className="align-top whitespace-nowrap">{item.clause || "—"}</TableCell>
      <TableCell className="align-top">{areaLabel || "—"}</TableCell>
      <TableCell className="align-top">{item.section || "—"}</TableCell>
      <TableCell className="min-w-64 whitespace-normal align-top">{item.question}</TableCell>
      <TableCell className="align-top">
        <Badge variant={(item.questionStatus || "Active").toLowerCase() === "active" ? "outline" : "secondary"}>
          {item.questionStatus || "Active"}
        </Badge>
      </TableCell>
      <TableCell className="min-w-28 align-top">
        <Select
          value={item.yesNoNa ?? ""}
          disabled={readOnly || savingField}
          onValueChange={value => void patchInline({ yesNoNa: value === CLEAR_VALUE ? null : value })}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            {item.yesNoNa && <SelectItem value={CLEAR_VALUE}>Clear</SelectItem>}
            {YES_NO_NA_OPTIONS.map(option => (
              <SelectItem key={option} value={option}>{option}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell className="min-w-52 align-top">
        <Textarea
          rows={2}
          className="min-h-[60px] text-xs"
          value={description}
          disabled={readOnly || savingField || isNaLocked}
          placeholder="Enter description"
          onChange={event => setDescription(event.target.value)}
          onBlur={() => {
            if (isNaLocked) return;
            const saved = (item.description ?? item.notes ?? "").trim();
            if (description.trim() !== saved) void patchInline({ description });
          }}
        />
      </TableCell>
      <TableCell className="min-w-40 align-top">
        <Select
          value={currentFinding}
          disabled={readOnly || savingField || isNaLocked}
          onValueChange={handleFindingChange}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="Select finding" />
          </SelectTrigger>
          <SelectContent>
            {currentFinding && <SelectItem value={CLEAR_VALUE}>Clear</SelectItem>}
            {checklistFindings.map(finding => (
              <SelectItem key={finding} value={finding}>{finding}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell className="min-w-32 align-top">
        <Select
          value={displayedRiskLevel}
          disabled={readOnly || savingField || isNaLocked || isRiskExempt}
          onValueChange={value => void patchInline({ riskLevel: value === CLEAR_VALUE ? null : value })}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={isRiskExempt && !isNaLocked ? "" : "Select risk"} />
          </SelectTrigger>
          <SelectContent>
            {displayedRiskLevel && <SelectItem value={CLEAR_VALUE}>Clear</SelectItem>}
            {RISK_LEVEL_OPTIONS.map(level => (
              <SelectItem key={level} value={level}>{level}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell className="min-w-44 align-top">
        <div className="space-y-1.5">
          {item.evidenceIds?.length ? item.evidenceIds.map(id => {
            const file = filesById.get(id);
            return (
              <div key={id} className="flex items-center justify-between gap-1 text-xs">
                {file?.storageUrl ? (
                  <button
                    type="button"
                    className="min-w-0 truncate text-left text-primary underline"
                    onClick={() => void onDownloadEvidence(file.storageUrl!, file.fileName)}
                  >
                    {file.fileName}
                  </button>
                ) : (
                  <span className="truncate text-muted-foreground">File unavailable</span>
                )}
                {!readOnly && !isNaLocked && (
                  <button
                    type="button"
                    className="shrink-0 text-destructive hover:opacity-80"
                    aria-label={`Remove evidence ${file?.fileName ?? id}`}
                    onClick={() => void handleRemoveEvidence(id)}
                  >
                    <XCircle className="size-3.5" />
                  </button>
                )}
              </div>
            );
          }) : <span className="text-xs text-muted-foreground">—</span>}
          {!readOnly && (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                disabled={isNaLocked}
                className="hidden"
                accept="image/*,.xlsx,.xls,.doc,.docx,.pdf,.ppt,.pptx"
                onChange={event => {
                  const files = Array.from(event.target.files ?? []);
                  if (files.length) void handleUploadEvidence(files);
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={uploading || savingField || isNaLocked}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="mr-1 size-3" />
                {uploading ? "Uploading…" : "Attach"}
              </Button>
            </div>
          )}
        </div>
      </TableCell>
      <TableCell className="align-top">
        <div className="flex gap-1.5">
          <Button disabled={readOnly} size="sm" variant="outline" onClick={() => onOpenEdit(item)}>
            <Pencil className="mr-1.5 size-3" />Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            aria-label={`Delete checklist item ${item.clause ?? ""}: ${item.question}`}
            title={deleteBlockReason ?? "Delete this checklist item"}
            disabled={Boolean(deleteBlockReason)}
            onClick={() => onRequestDelete(item)}
          >
            <Trash2 className="mr-1.5 size-3" />Delete
          </Button>
        </div>
      </TableCell>
    </TableRow>
    <Dialog open={Boolean(pendingFindingChange)} onOpenChange={open => { if (!open && !savingField) setPendingFindingChange(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirm Audit Findings Change</DialogTitle>
          <DialogDescription>
            Changing Audit Findings to &ldquo;{pendingFindingChange?.nextFinding}&rdquo; will clear the current Risk Level ({pendingFindingChange?.previousRiskLevel}) and disable the Risk Level field. Do you want to accept this change?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={savingField}
            onClick={() => setPendingFindingChange(null)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={savingField}
            onClick={() => {
              if (!pendingFindingChange) return;
              const { nextFinding } = pendingFindingChange;
              setPendingFindingChange(null);
              void patchInline({ auditFinding: nextFinding, riskLevel: null });
            }}
          >
            Accept
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}

export function ChecklistGroupTabs({
  auditId,
  items,
  activeGroupTab,
  onActiveGroupTabChange,
  areaLabelOf,
  filesById,
  readOnly,
  deleteBlockReasonOf,
  onDownloadEvidence,
  onOpenEdit,
  onRequestDelete,
  renderGeneralTable,
}: {
  auditId: string;
  items: MasterChecklistItem[];
  activeGroupTab: string;
  onActiveGroupTabChange: (tab: string) => void;
  areaLabelOf: (value?: string | null) => string;
  filesById: Map<string, EvidenceFileRef>;
  readOnly: boolean;
  deleteBlockReasonOf: (item: ChecklistItem) => string | null;
  onDownloadEvidence: (storageUrl: string, fileName: string) => Promise<void>;
  onOpenEdit: (item: ChecklistItem) => void;
  onRequestDelete: (item: ChecklistItem) => void;
  renderGeneralTable: (generalItems: ChecklistItem[]) => React.ReactNode;
}) {
  const { groups, generalItems } = useMemo(() => {
    const map = new Map<string, { code: string; name: string; rows: MasterChecklistItem[] }>();
    const general: ChecklistItem[] = [];
    for (const item of items) {
      const code = item.checklistGroupCode?.trim();
      if (code) {
        const existing = map.get(code) ?? {
          code,
          name: item.checklistGroupName?.trim() || code,
          rows: [],
        };
        existing.rows.push(item);
        map.set(code, existing);
      } else {
        general.push(item);
      }
    }
    const sortedGroups = [...map.values()].sort(
      (a, b) => compareNatural(a.code, b.code) || compareNatural(a.name, b.name),
    );
    return { groups: sortedGroups, generalItems: general };
  }, [items]);

  if (!groups.length) {
    return <>{renderGeneralTable(generalItems)}</>;
  }

  const validTabs = [
    ...groups.map(group => `group:${group.code}`),
    ...(generalItems.length ? ["general"] : []),
  ];
  const currentTab = validTabs.includes(activeGroupTab) ? activeGroupTab : validTabs[0]!;

  return (
    <Tabs value={currentTab} onValueChange={onActiveGroupTabChange} className="space-y-4">
      <TabsList className="h-auto flex-wrap justify-start">
        {groups.map(group => (
          <TabsTrigger key={group.code} value={`group:${group.code}`} className="gap-2">
            <span>{group.code} — {group.name}</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{group.rows.length}</Badge>
          </TabsTrigger>
        ))}
        {generalItems.length > 0 && (
          <TabsTrigger value="general" className="gap-2">
            <span>General Checklist</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{generalItems.length}</Badge>
          </TabsTrigger>
        )}
      </TabsList>

      {groups.map(group => (
        <TabsContent key={group.code} value={`group:${group.code}`}>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[1600px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Sr.No.</TableHead>
                  <TableHead>Question Number</TableHead>
                  <TableHead>Clause</TableHead>
                  <TableHead>Audit Area</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Audit Question</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Yes/No/NA</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Audit Findings</TableHead>
                  <TableHead>Risk Level</TableHead>
                  <TableHead>Evidence</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {group.rows.map((item, idx) => (
                  <MasterGroupRow
                    key={item.id}
                    auditId={auditId}
                    item={item}
                    srNo={idx + 1}
                    areaLabel={areaLabelOf(item.auditArea)}
                    filesById={filesById}
                    readOnly={readOnly}
                    deleteBlockReason={deleteBlockReasonOf(item)}
                    onDownloadEvidence={onDownloadEvidence}
                    onOpenEdit={onOpenEdit}
                    onRequestDelete={onRequestDelete}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      ))}

      {generalItems.length > 0 && (
        <TabsContent value="general">
          {renderGeneralTable(generalItems)}
        </TabsContent>
      )}
    </Tabs>
  );
}
