import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetProjectLogoQueryKey, useDeleteProjectLogo, useGetProjectLogo, useUpdateProjectLogo } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { userFacingApiError } from '@/lib/api-error';

const MAX_BYTES = 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function ProjectLogoEditor({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const queryKey = getGetProjectLogoQueryKey(projectId);
  const query = useGetProjectLogo(projectId, { query: { queryKey, refetchOnWindowFocus: false } });
  const update = useUpdateProjectLogo();
  const remove = useDeleteProjectLogo();
  const client = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const logo = query.data?.logoDataUrl;
  const busy = update.isPending || remove.isPending;
  const failed = (cause: unknown) => setError(userFacingApiError(cause, 'The logo could not be saved. Try again.').message);
  const saved = (title: string) => (data: { logoDataUrl: string | null }) => {
    client.setQueryData(queryKey, data);
    toast({ title });
  };
  const choose = (file?: File) => {
    if (!file) return;
    setError('');
    if (!TYPES.includes(file.type) || file.size > MAX_BYTES) {
      setError('Choose a PNG, JPEG or WebP image of 1 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError('The selected file could not be read.');
    reader.onload = () => update.mutate({ projectId, data: { logoDataUrl: String(reader.result) } },
      { onSuccess: saved('Project logo saved'), onError: failed });
    reader.readAsDataURL(file);
  };

  return <div className="space-y-2 rounded-lg border p-4" data-testid="tile-project-logo">
    <Label htmlFor="project-logo">Project logo</Label>
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-24 w-56 items-center justify-center rounded-md border bg-white p-2">
        {logo ? <img src={logo} alt="Project logo" className="max-h-full max-w-full object-contain" />
          : <span className="text-xs text-muted-foreground">{query.isLoading ? 'Loading…' : query.isError ? 'Logo unavailable' : 'No logo uploaded'}</span>}
      </div>
      {canEdit && <div className="flex gap-2">
        <input ref={input} id="project-logo" type="file" accept={TYPES.join(',')} className="sr-only" data-testid="input-project-logo"
          onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
        <Button type="button" variant="outline" disabled={busy || query.isLoading} onClick={() => input.current?.click()}>
          {update.isPending ? 'Uploading…' : logo ? 'Replace logo' : 'Upload logo'}
        </Button>
        {logo && <Button type="button" variant="outline" className="text-destructive" disabled={busy}
          onClick={() => { setError(''); remove.mutate({ projectId }, { onSuccess: saved('Project logo removed'), onError: failed }); }}>Remove</Button>}
      </div>}
    </div>
    <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 1 MB. The logo is saved as soon as you choose it.</p>
    {query.isError && <p role="alert" className="text-xs text-destructive">Unable to load the logo. <Button type="button" variant="link" size="sm" onClick={() => void query.refetch()}>Retry</Button></p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
