import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetPlatformSignaturePolicyQueryKey,
  useGetCurrentUser,
  useGetPlatformSignaturePolicy,
  useUpdatePlatformSignaturePolicy,
  type PlatformSignaturePolicyMissingPolicy,
} from '@workspace/api-client-react';
import { AlertTriangle, FileSignature, Save, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';

export function UserSignaturePolicyTab() {
  const { toast } = useToast();
  const client = useQueryClient();
  const user = useGetCurrentUser();
  const canEdit = ['Super Admin', 'Org Admin'].includes(user.data?.platformRole ?? '');
  const query = useGetPlatformSignaturePolicy({
    query: { queryKey: getGetPlatformSignaturePolicyQueryKey() },
  });
  const update = useUpdatePlatformSignaturePolicy();
  const [enabled, setEnabled] = useState(false);
  const [missingPolicy, setMissingPolicy] = useState<PlatformSignaturePolicyMissingPolicy>('warning');

  const saved = query.data;
  useEffect(() => {
    if (saved) {
      setEnabled(saved.enabled);
      setMissingPolicy(saved.missingPolicy);
    }
  }, [saved]);

  const dirty = Boolean(saved) && (enabled !== saved!.enabled || missingPolicy !== saved!.missingPolicy);

  const save = () => {
    update.mutate(
      { data: { enabled, missingPolicy } },
      {
        onSuccess: (result) => {
          client.setQueryData(getGetPlatformSignaturePolicyQueryKey(), result);
          void client.invalidateQueries({ queryKey: getGetPlatformSignaturePolicyQueryKey() });
          toast({
            title: 'User signature settings saved',
            description: result.enabled
              ? `Self-service signature upload is ON (${result.missingPolicy === 'error' ? 'Error — block entry' : 'Warning — ask before continuing'}).`
              : 'Self-service signature upload and entry checks are now turned OFF.',
          });
        },
        onError: (error) => {
          toast({
            title: 'Could not save signature settings',
            description: error instanceof Error ? error.message : 'The platform did not accept the change.',
            variant: 'destructive',
          });
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSignature className="h-5 w-5 text-primary" />
          User signature self-service &amp; check
        </CardTitle>
        <CardDescription>
          Control whether users can upload their own signature from the profile menu (updating User Master automatically) and how QMS360 responds when a user without a signature clicks Open application.
        </CardDescription>
      </CardHeader>
      <CardContent className="max-w-2xl space-y-6">
        {query.isLoading && <div className="h-24 animate-pulse rounded bg-muted" />}
        {query.isError && (
          <p className="text-sm text-destructive" role="alert">
            Signature policy could not be loaded.{' '}
            <Button variant="link" className="h-auto p-0" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </p>
        )}
        {saved && (
          <>
            <label className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Enable user signature upload &amp; check</p>
                <p className="text-xs text-muted-foreground">
                  When switched OFF, users will not see the Upload signature option in their profile menu and no signature prompt will appear when opening applications.
                </p>
              </div>
              <Switch
                checked={enabled}
                onCheckedChange={setEnabled}
                disabled={!canEdit || update.isPending}
                data-testid="switch-user-signature-enabled"
              />
            </label>

            <div className={`space-y-3 ${!enabled ? 'opacity-50' : ''}`}>
              <Label className="text-sm font-semibold">When a user&apos;s signature is missing</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={!canEdit || !enabled || update.isPending}
                  onClick={() => setMissingPolicy('warning')}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                    missingPolicy === 'warning'
                      ? 'border-primary bg-primary/5 ring-1 ring-primary'
                      : 'border-border bg-card hover:bg-muted/40'
                  } disabled:cursor-not-allowed`}
                  aria-pressed={missingPolicy === 'warning'}
                  data-testid="button-signature-policy-warning"
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Warning
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Inform the user that their signature will remain blank on generated documents and ask whether they want to continue (Yes / No).
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!canEdit || !enabled || update.isPending}
                  onClick={() => setMissingPolicy('error')}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                    missingPolicy === 'error'
                      ? 'border-destructive bg-destructive/5 ring-1 ring-destructive'
                      : 'border-border bg-card hover:bg-muted/40'
                  } disabled:cursor-not-allowed`}
                  aria-pressed={missingPolicy === 'error'}
                  data-testid="button-signature-policy-error"
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <ShieldAlert className="h-4 w-4 text-destructive" />
                    Error (block access)
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Show an error message instructing the user to upload their signature. They cannot enter authorized applications until a signature is uploaded.
                  </p>
                </button>
              </div>
            </div>

            {!canEdit && (
              <p className="text-sm text-muted-foreground">
                Only organization administrators can change the user signature policy.
              </p>
            )}

            {canEdit && (
              <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
                {dirty && <span className="text-xs text-muted-foreground">Unsaved change</span>}
                <Button
                  variant="outline"
                  disabled={!dirty || update.isPending}
                  onClick={() => {
                    setEnabled(saved.enabled);
                    setMissingPolicy(saved.missingPolicy);
                  }}
                >
                  Reset
                </Button>
                <Button
                  data-testid="button-save-signature-policy"
                  disabled={!dirty || update.isPending}
                  onClick={save}
                >
                  <Save className="mr-2 h-4 w-4" />
                  {update.isPending ? 'Saving…' : 'Save settings'}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
