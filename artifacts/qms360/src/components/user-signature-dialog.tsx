import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetCurrentUserQueryKey, useUpdateMySignature } from '@workspace/api-client-react';
import { FileSignature, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';

const MAX_BYTES = 512 * 1024;
const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function UserSignatureDialog({
  open,
  onOpenChange,
  hasSignature,
  onUploaded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasSignature: boolean;
  onUploaded?: () => void;
}) {
  const { toast } = useToast();
  const client = useQueryClient();
  const updateSignature = useUpdateMySignature();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedDataUrl, setSelectedDataUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [fileError, setFileError] = useState<string>('');
  const [existingPreviewUrl, setExistingPreviewUrl] = useState<string | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);

  useEffect(() => {
    if (!open) {
      setSelectedDataUrl(null);
      setSelectedFileName('');
      setFileError('');
      return;
    }
    if (!hasSignature) {
      setExistingPreviewUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    setLoadingExisting(true);
    const token = localStorage.getItem('qms360_token');
    fetch(`${import.meta.env.BASE_URL}api/platform/me/signature`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const blob = await response.blob();
        return URL.createObjectURL(blob);
      })
      .then((url) => {
        if (!active) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setExistingPreviewUrl(url);
      })
      .catch(() => {
        if (active) setExistingPreviewUrl(null);
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, hasSignature]);

  const handleFileChange = (file: File | undefined) => {
    setFileError('');
    if (!file) return;
    if (!ACCEPTED_TYPES.has(file.type)) {
      setFileError('Please select a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileError('Signature image must be 512 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedDataUrl(reader.result);
        setSelectedFileName(file.name);
      }
    };
    reader.onerror = () => setFileError('Could not read the selected image.');
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (!selectedDataUrl) return;
    updateSignature.mutate(
      { data: { signatureDataUrl: selectedDataUrl } },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: getGetCurrentUserQueryKey() });
          toast({
            title: 'Signature uploaded',
            description: 'Your signature has been saved and updated in User Master.',
          });
          onOpenChange(false);
          onUploaded?.();
        },
        onError: (error) => {
          toast({
            title: 'Could not upload signature',
            description: error instanceof Error ? error.message : 'Please try another signature image.',
            variant: 'destructive',
          });
        },
      },
    );
  };

  const previewUrl = selectedDataUrl ?? existingPreviewUrl;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!updateSignature.isPending) onOpenChange(next); }}>
      <DialogContent className="max-w-md" data-testid="dialog-upload-user-signature">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSignature className="h-5 w-5 text-primary" />
            {hasSignature ? 'Update your signature' : 'Upload your signature'}
          </DialogTitle>
          <DialogDescription>
            Upload a PNG, JPEG, or WebP image (up to 512 KB). It will be saved directly to your User Master profile and used on generated documents.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-4 text-center">
            {loadingExisting && !selectedDataUrl ? (
              <p className="text-xs text-muted-foreground">Loading current signature…</p>
            ) : previewUrl ? (
              <div className="space-y-2">
                <img
                  src={previewUrl}
                  alt="Signature preview"
                  className="mx-auto max-h-24 max-w-full rounded bg-white p-1.5 object-contain shadow-sm"
                  data-testid="img-user-signature-preview"
                />
                <p className="text-xs text-muted-foreground">
                  {selectedFileName ? `Selected: ${selectedFileName}` : 'Current signature on file'}
                </p>
              </div>
            ) : (
              <div className="space-y-1 text-muted-foreground">
                <FileSignature className="mx-auto h-7 w-7 opacity-60" />
                <p className="text-xs">No signature uploaded yet</p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(event) => {
                handleFileChange(event.target.files?.[0]);
                event.target.value = '';
              }}
              data-testid="input-user-signature-file"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={updateSignature.isPending}
              data-testid="button-choose-signature-file"
            >
              <Upload className="mr-2 h-4 w-4" />
              {selectedDataUrl ? 'Choose another image' : 'Choose signature image'}
            </Button>
            {fileError && <p className="text-xs text-destructive" role="alert">{fileError}</p>}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updateSignature.isPending}
            data-testid="button-cancel-upload-signature"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!selectedDataUrl || updateSignature.isPending}
            data-testid="button-save-user-signature"
          >
            {updateSignature.isPending ? 'Uploading…' : 'Save signature'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
