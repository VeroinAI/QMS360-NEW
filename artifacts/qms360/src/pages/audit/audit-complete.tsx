import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { customFetch, downloadAuditAttendanceRegister, useCompleteAudit, type AuditReportApproval } from "@workspace/api-client-react";
import { AuditReportApprovalControls } from "./audit-report-approval";
import { CheckCircle2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useFieldAccess } from "@/lib/use-field-access";
import { useFieldControls } from "@/lib/field-controls";
import { useAuditCapabilities } from "@/lib/use-audit-capabilities";

export const isAuditReportEligible = (status?: string) => status === "Complete" || status === "Closed";

export function AttendanceRegisterButton({ auditId }: { auditId: string }) {
  const permissions = useAuditCapabilities();
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const canExport = permissions.canExport("audits");
  const download = async () => {
    if (!canExport || busy) return;
    setBusy(true);
    try {
      const blob = await downloadAuditAttendanceRegister(auditId, { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-attendance-register-${auditId}.docx`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast({ title: "Unable to download attendance register", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  return <Button variant="outline" disabled={!canExport || busy} onClick={() => void download()}
    aria-busy={busy} title={canExport ? undefined : "Audit export permission is required"}>
    <Download className="mr-2 size-4"/>{busy ? "Preparing…" : "Download Attendance Register"}
  </Button>;
}

// Record-level capability from the backend plus platform field access for the given execution field.
export function useAuditEditAccess(audit: { canEdit?: boolean }, fieldKey?: "status" | "reportDetails") {
  const fa = useFieldAccess("audit");
  const fc = useFieldControls("audit", "audit-execution");
  return audit.canEdit === true && !(fieldKey && (fa.readOnly("audit-execution", fieldKey) || fc.fieldProps(fieldKey).disabled));
}

export function ReportButton({ audit, size }: { audit: { id: string; status: string }; size?: "sm" }) {
  const permissions = useAuditCapabilities();
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const ok = isAuditReportEligible(audit.status) && permissions.canExport("audits");
  const download = async () => {
    if (busy || !ok) return;
    setBusy(true);
    try {
      const blob = await customFetch<Blob>(`/api/audit/audits/${encodeURIComponent(audit.id)}/report/pptx`, { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `audit-report-${audit.id}.pptx`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast({ title: "Unable to download PowerPoint report", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  return <Button variant="outline" size={size} disabled={!ok || busy} onClick={() => void download()}
    title={ok ? "Download PowerPoint report" : "Report is available once the audit is marked Complete"}
    data-testid={`button-report-${audit.id}`}><Download className="mr-2 size-4"/>{busy ? "Preparing…" : "Report"}</Button>;
}

export function MarkCompleteButton({ audit, size }: { audit: { id: string; title: string; status: string; canEdit?: boolean; reportNumber?: string | null; reportApproval?: AuditReportApproval }; size?: "sm" }) {
  const [open, setOpen] = useState(false);
  const canEdit = useAuditEditAccess(audit, "status");
  const qc = useQueryClient(); const { toast } = useToast();
  const complete = useCompleteAudit();
  if (!canEdit) return <AuditReportApprovalControls audit={audit}/>;
  const label = audit.reportApproval?.status === "Sent back" ? "Resubmit for approval" : isAuditReportEligible(audit.status) ? "Submit for approval" : "Mark Complete";
  const confirm = () => complete.mutate({ id: audit.id }, {
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${audit.id}`] });
      void qc.invalidateQueries({ queryKey: ["/api/audit/audits"] });
      void qc.invalidateQueries({ queryKey: [`/api/audit/audits/${audit.id}/report`] });
      void qc.invalidateQueries({ queryKey: ["/api/audit/my-actions"] });
      setOpen(false); toast({ title: "Audit completed and report submitted for approval" });
    },
    onError: e => toast({ title: "Unable to mark audit Complete", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" }),
  });
  const missingNumber = !audit.reportNumber;
  const hint = "Save report details first to issue the Report Number, then mark the audit Complete.";
  return <>
    <AuditReportApprovalControls audit={audit}/>
    <Button size={size} disabled={missingNumber} title={missingNumber ? hint : undefined} aria-description={missingNumber ? hint : undefined} onClick={() => setOpen(true)} data-testid={`button-complete-${audit.id}`}><CheckCircle2 className="mr-2 size-4"/>{label}</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent>
      <DialogHeader><DialogTitle>{label === "Mark Complete" ? "Mark Complete and submit the report for approval?" : "Submit this Audit Report for approval?"}</DialogTitle>
        <DialogDescription>{audit.title}. The report will follow its configured approval levels and become read-only while pending or approved. Completing the audit enables its consolidated report download. Corrective Action Reports remain tracked separately.</DialogDescription></DialogHeader>
      {missingNumber && <p role="alert" className="text-sm text-destructive">{hint}</p>}
      <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
        <Button disabled={complete.isPending || missingNumber} onClick={confirm} data-testid="button-confirm-complete">{complete.isPending ? "Submitting…" : label}</Button></DialogFooter>
    </DialogContent></Dialog>
  </>;
}
