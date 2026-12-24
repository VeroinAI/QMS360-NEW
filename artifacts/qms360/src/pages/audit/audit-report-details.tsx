import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAuditQueryKey, getGetAuditReportNumberingQueryKey,
  useGenerateAuditConclusionSummary, useSaveAuditReportDetails,
} from "@workspace/api-client-react";
import type { Audit } from "@workspace/api-client-react";
import { auditReportDetailGroups, auditReportDetailsErrors, type AuditReportDetailsData } from "@workspace/field-controls";
import { LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useAuditEditAccess } from "./audit-complete";

type FieldDef = { key: string; label: string; type?: "date" | "textarea" | "select"; options?: string[] };

// Limit the editor only; retain the shared report schema and all saved values.
const editorGroups = auditReportDetailGroups
  .filter(group => !["document", "profile", "scope", "progress", "photographs", "actions"].includes(group.key))
  .map(group => group.key === "conclusion" ? {
    ...group,
    fields: group.fields.filter(field => !["reportIssueDate", "distribution"].includes(field.key)),
    collections: group.collections?.filter(collection => collection.key !== "signOff"),
  } : group);

function Control({ id, field, value, disabled, onChange }: { id: string; field: FieldDef; value: string; disabled: boolean; onChange: (v: string) => void }) {
  if (field.type === "textarea") return <Textarea id={id} rows={3} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />;
  if (field.type === "select") return <><Select value={value} disabled={disabled} onValueChange={onChange}><SelectTrigger id={id}><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{field.options?.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select>{value && !disabled && <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={() => onChange("")} data-testid={`button-clear-${id}`}>Clear selection</Button>}</>;
  return <Input id={id} type={field.type === "date" ? "date" : "text"} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />;
}

export function AuditReportDetailsEditor({ audit }: { audit: Audit }) {
  const [data, setData] = useState<AuditReportDetailsData>({ values: audit.reportDetails?.values ?? {}, rows: audit.reportDetails?.rows ?? {} });
  const dirty = useRef(false);
  const serverKey = JSON.stringify(audit.reportDetails ?? null);
  useEffect(() => { // refresh from server only when there are no unsaved edits
    if (!dirty.current) setData({ values: audit.reportDetails?.values ?? {}, rows: audit.reportDetails?.rows ?? {} });
  }, [serverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const canEdit = useAuditEditAccess(audit, "reportDetails");
  const save = useSaveAuditReportDetails();
  const generateConclusion = useGenerateAuditConclusionSummary();
  const qc = useQueryClient(); const { toast } = useToast();
  const setValue = (k: string, v: string) => { dirty.current = true; setData(d => ({ ...d, values: { ...d.values, [k]: v } })); };
  const setRows = (k: string, fn: (rows: Array<Record<string, string>>) => Array<Record<string, string>>) => { dirty.current = true; setData(d => ({ ...d, rows: { ...d.rows, [k]: fn(d.rows[k] ?? []) } })); };
  const submit = () => {
    const errors = auditReportDetailsErrors(data);
    if (errors.length) { toast({ title: "Check report details", description: errors.join("; "), variant: "destructive" }); return; }
    save.mutate({ id: audit.id, data }, {
      onSuccess: (result: unknown) => {
        dirty.current = false;
        const issued = (result as { reportNumber?: string | null } | undefined)?.reportNumber ?? audit.reportNumber;
        if (result) qc.setQueryData(getGetAuditQueryKey(audit.id), result);
        void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${audit.id}`] });
        void qc.invalidateQueries({ queryKey: ["/api/audit/audits"] });
        void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${audit.id}/report`] });
        void qc.invalidateQueries({ queryKey: getGetAuditReportNumberingQueryKey() });
        toast({ title: "Report details saved", description: issued ? `Report Number: ${issued}` : undefined });
      },
      onError: e => toast({ title: "Unable to save report details", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
    });
  };
  const generateAiSummary = () => generateConclusion.mutate({
    id: audit.id,
    data: { existingConclusion: data.values.overallConclusion ?? "" },
  }, {
    onSuccess: result => {
      setValue("overallConclusion", result.summary);
      toast({ title: "AI summary added", description: "Review and edit the conclusion before saving report details." });
    },
    onError: error => toast({
      title: "Unable to generate an AI summary",
      description: error instanceof Error ? error.message : "Please try again or enter the conclusion manually.",
      variant: "destructive",
    }),
  });
  const disabled = !canEdit || save.isPending || generateConclusion.isPending;
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">These fields appear only in the consolidated audit report. They can be completed before or after the audit is marked Complete.</p>
    <Card><CardContent className="space-y-1.5 pt-6">
      <Label htmlFor="rd-report-number">Report Number</Label>
      <Input id="rd-report-number" readOnly disabled className="font-mono" value={audit.reportNumber ?? ""} placeholder="Not yet issued" data-testid="text-report-number" />
      <p className="text-xs text-muted-foreground">{audit.reportNumber ? "Issued from the Audit Report number range and retained on later saves." : "Issued automatically from the Audit Report number range on the first successful Save report details. Required before the audit can be marked Complete."}</p>
    </CardContent></Card>
    {editorGroups.map(group => <Card key={group.key}>
      <CardHeader><CardTitle className="text-base">{group.label}</CardTitle></CardHeader>
      <CardContent className="space-y-6">
        {group.fields.length > 0 && <div className="grid gap-4 md:grid-cols-2">{group.fields.filter(f => f.key !== "notRepresented").map(f => {
          const id = `rd-${group.key}-${f.key}`;
          return <div key={f.key} className={`space-y-1.5 ${f.type === "textarea" ? "md:col-span-2" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor={id}>{f.label}</Label>
              {f.key === "overallConclusion" && canEdit && (
                <Button type="button" size="sm" variant="outline" onClick={generateAiSummary} disabled={disabled} data-testid="button-generate-audit-conclusion">
                  {generateConclusion.isPending ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Sparkles className="mr-2 size-4" />}
                  {generateConclusion.isPending ? "Generating…" : "Generate AI summary"}
                </Button>
              )}
            </div>
            <Control id={id} field={f} value={data.values[f.key] ?? ""} disabled={disabled} onChange={v => setValue(f.key, v)} />
          </div>;
        })}</div>}
        {group.collections?.map(col => {
          const rows = data.rows[col.key] ?? [];
          return <div key={col.key} className="space-y-3">
            <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">{col.label}</h4>
              <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setRows(col.key, r => [...r, {}])} data-testid={`button-add-${col.key}`}><Plus className="mr-1 size-4" />Add row</Button></div>
            {rows.length === 0 && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">No rows added.</p>}
            {rows.map((row, i) => <div key={i} className="rounded-md border p-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{col.columns.map(c => {
                const id = `rd-${col.key}-${i}-${c.key}`;
                return <div key={c.key} className="space-y-1.5"><Label htmlFor={id}>{c.label}</Label><Control id={id} field={c} value={row[c.key] ?? ""} disabled={disabled} onChange={v => setRows(col.key, r => r.map((x, j) => j === i ? { ...x, [c.key]: v } : x))} /></div>;
              })}</div>
              <div className="mt-2 flex justify-end"><Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={`Remove ${col.label} row ${i + 1}`} onClick={() => setRows(col.key, r => r.filter((_, j) => j !== i))}><Trash2 className="mr-1 size-4" />Remove</Button></div>
            </div>)}
          </div>;
        })}
      </CardContent></Card>)}
    <div className="flex justify-end"><Button onClick={submit} disabled={disabled} data-testid="button-save-report-details">{save.isPending ? "Saving…" : "Save report details"}</Button></div>
  </div>;
}
