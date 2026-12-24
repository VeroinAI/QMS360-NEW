import { useQuery } from "@tanstack/react-query";
import { customFetch, listAuditEvidence, type ChecklistItem } from "@workspace/api-client-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useLov } from "@/lib/use-lov";

type Evidence = { id: string; fileName: string; storageUrl?: string | null };

export function ChecklistGoodPractices({ auditId, checklist }: { auditId: string; checklist: ChecklistItem[] }) {
  const rows = checklist.filter(item => item.source !== "finding" && item.auditFinding === "Good Practices");
  const { options } = useLov("Audit Area");
  const { toast } = useToast();
  const hasEvidence = rows.some(item => item.evidenceIds?.length);
  const evidence = useQuery({
    queryKey: ["/api/audit/evidence", "good-practices", auditId],
    enabled: hasEvidence,
    queryFn: async ({ signal }) => {
      const files: Evidence[] = [];
      const limit = 200;
      for (let page = 1; ; page++) {
        const { items, total } = await listAuditEvidence({ recordType: "audit", recordId: auditId, page, limit }, { signal });
        files.push(...items);
        if (!items.length || page * limit >= total) return files;
      }
    },
  });
  const download = async (file: Evidence) => {
    if (!file.storageUrl) return;
    try {
      const blob = await customFetch<Blob>(file.storageUrl, { responseType: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast({ title: "Unable to download evidence", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    }
  };
  return <div className="space-y-3">
    <p className="text-sm text-muted-foreground">New entries are saved to the Checklist. To update an existing entry, edit it in the Checklist tab.</p>
    {hasEvidence && evidence.isError && <div className="flex items-center gap-2 text-sm text-destructive">
      Could not load checklist evidence. <Button type="button" variant="outline" size="sm" onClick={() => void evidence.refetch()}>Retry</Button>
    </div>}
    <GoodPracticesTable rows={rows} areas={options} files={evidence.data ?? []} evidenceLoading={evidence.isPending && hasEvidence} onDownload={file => void download(file)}/>
  </div>;
}

export function GoodPracticesTable({ rows, areas, files, evidenceLoading = false, onDownload }: {
  rows: ChecklistItem[];
  areas: { value: string; label: string }[];
  files: Evidence[];
  evidenceLoading?: boolean;
  onDownload: (file: Evidence) => void;
}) {
  const areaLabels = new Map(areas.map(area => [area.value, area.label]));
  const filesById = new Map(files.map(file => [file.id, file]));
  const cell = "border-r align-top whitespace-pre-wrap break-words last:border-r-0";
  return <div className="overflow-hidden rounded-md border">
    <Table aria-label="Checklist good practices" className="min-w-[600px] table-fixed">
      <TableHeader><TableRow className="bg-primary hover:bg-primary">
        {["Clause Reference", "Audit Area", "Description", "Evidence"].map((label, index) =>
          <TableHead key={label} scope="col" className={`border-r border-primary-foreground/25 text-primary-foreground last:border-r-0 ${index === 2 ? "w-[35%]" : index === 0 ? "w-[18%]" : ""}`}>{label}</TableHead>)}
      </TableRow></TableHeader>
      <TableBody>
        {rows.length ? rows.map(item => <TableRow key={item.id}>
          <TableCell className={cell}>{item.clause || "—"}</TableCell>
          <TableCell className={cell}>{(item.auditArea && (areaLabels.get(item.auditArea) ?? item.auditArea)) || "—"}</TableCell>
          <TableCell className={cell}>{item.description || item.notes || "—"}</TableCell>
          <TableCell className={cell}>{item.evidenceIds?.length ? evidenceLoading ? "Loading evidence…" : item.evidenceIds.map(id => {
            const file = filesById.get(id);
            return file?.storageUrl
              ? <button key={id} type="button" className="block max-w-full break-words text-left text-primary underline" onClick={() => onDownload(file)}>{file.fileName}</button>
              : <span key={id} className="block text-muted-foreground">{file?.fileName ? `${file.fileName} (unavailable)` : "File unavailable"}</span>;
          }) : "—"}</TableCell>
        </TableRow>) : <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No checklist items marked Good Practices.</TableCell></TableRow>}
      </TableBody>
    </Table>
  </div>;
}
