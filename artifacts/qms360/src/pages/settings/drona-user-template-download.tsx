import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import templateUrl from "@/assets/drona-user-addition-template.xlsx?url";
import { buildDronaUserTemplate, DRONA_USER_TEMPLATE_MIME } from "./drona-user-template-workbook";
import type { DronaUserTemplateApplication } from "./drona-user-template-workbook";
import { loadDronaUserTemplateOptions } from "./drona-user-template-data";

export function DronaUserTemplateDownload({ application = "audit" }: { application?: DronaUserTemplateApplication }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const [response, options] = await Promise.all([fetch(templateUrl), loadDronaUserTemplateOptions(application)]);
      if (!response.ok) throw new Error("The user template could not be loaded. Please retry.");
      const bytes = await buildDronaUserTemplate(await response.arrayBuffer(), options, application);
      const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: DRONA_USER_TEMPLATE_MIME }));
      const link = document.createElement("a");
      const filenamePrefix = { audit: "QMS-Audit", lessons: "Lessons-Learned", qaqc: "QAQC-Document-Governance" }[application];
      link.href = url; link.download = `${filenamePrefix}-Drona-User-Addition-Template.xlsx`;
      document.body.appendChild(link);
      try { link.click(); } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      toast({ title: "Template download failed", description: error instanceof Error ? error.message : "Please retry.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  return <Button type="button" variant="outline" onClick={() => void download()} disabled={busy}>
    <Download className="mr-2 h-4 w-4" />{busy ? "Preparing template…" : "Download user template"}
  </Button>;
}
