import { useState } from "react";
import { Upload } from "lucide-react";
import { importAuditDronaUsers, importLessonsDronaUsers, importQaqcDronaUsers, type AuditDronaImportError, type AuditDronaImportResult } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readDronaUserImport } from "./drona-user-import-workbook";

export function DronaUserUpload({ application = "audit", onImported }: {
  application?: "audit" | "lessons" | "qaqc"; onImported: (result: AuditDronaImportResult) => void;
}) {
  const applicationName = { audit: "Audit", lessons: "Lessons Learned", qaqc: "QA/QC & Document Governance" }[application];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<AuditDronaImportError[]>([]);
  const [message, setMessage] = useState("");
  const [filename, setFilename] = useState("");
  function changeOpen(value: boolean) {
    if (busy) return;
    setOpen(value); setErrors([]); setMessage(""); setFilename("");
  }
  async function upload(file?: File) {
    if (!file || busy) return;
    setErrors([]); setMessage(""); setFilename(file.name); setBusy(true);
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error("Choose an Excel .xlsx workbook using the downloaded template.");
      if (file.size > 5 * 1024 * 1024) throw new Error("The workbook must be 5 MB or smaller.");
      const parsed = await readDronaUserImport(await file.arrayBuffer());
      if (parsed.errors.length) { setErrors(parsed.errors); return; }
      const importUsers = { audit: importAuditDronaUsers, lessons: importLessonsDronaUsers, qaqc: importQaqcDronaUsers }[application];
      const result = await importUsers({ rows: parsed.rows });
      if (!result.imported) { setErrors(result.errors); return; }
      setOpen(false);
      onImported(result);
    } catch (cause) {
      const data = (cause as { data?: { errors?: AuditDronaImportError[] } })?.data;
      if (Array.isArray(data?.errors)) setErrors(data.errors);
      else setMessage(cause instanceof Error ? cause.message : "The upload failed. Nothing was saved.");
    } finally { setBusy(false); }
  }
  return <>
    <Button type="button" variant="outline" onClick={() => changeOpen(true)}>
      <Upload className="mr-2 h-4 w-4" />Upload User
    </Button>
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Upload {applicationName} users from Drona</DialogTitle>
          <DialogDescription>Choose your completed user template. The whole workbook is validated before saving.
            If any row fails, nothing is saved. Existing users and roles are reused; project or department selections are added, not replaced.</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">Use one Access Scope type per user and role, matching any existing assignment.
          Repeated rows can add multiple projects or departments. A nonblank Designation updates the shared user profile; blank leaves it unchanged.</p>
        <div className="space-y-2">
          <Label htmlFor={`${application}-user-workbook`}>Excel user workbook (.xlsx, up to 1,000 rows)</Label>
          <Input id={`${application}-user-workbook`} type="file" accept=".xlsx" disabled={busy}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void upload(file); }} />
        </div>
        {filename && <p className="break-all text-sm">{filename}</p>}
        {busy && <p role="status">Validating and uploading… Please keep this window open.</p>}
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
        {!!errors.length && <section aria-label="Upload errors" className="space-y-2">
          <p role="alert" className="font-medium text-destructive">Nothing saved — correct all {errors.length} errors and upload again.</p>
          <div className="max-h-72 overflow-auto rounded border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-background"><tr><th className="p-2">Excel row</th><th className="p-2">Error</th></tr></thead>
              <tbody>{errors.map((error, index) => <tr key={index} className="border-t">
                <td className="p-2 align-top">{error.row || "Workbook"}</td><td className="break-words p-2">{error.message}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => changeOpen(false)}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
