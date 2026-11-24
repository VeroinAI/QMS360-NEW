import { useRef, useState, type ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Keep file selection, asynchronous reading and retry behavior in one control. */
export function WorkbookImportButton({ disabled, onImport, onError }: {
  disabled?: boolean;
  onImport: (file: File) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [loading, setLoading] = useState(false);
  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // The same corrected workbook can be selected again.
    if (!file || disabled || running.current) return;
    running.current = true;
    setLoading(true);
    try {
      if (!/\.xlsx$/i.test(file.name)) throw new Error('Select an Excel workbook (.xlsx).');
      if (!file.size) throw new Error('This workbook is empty. Select the completed Excel file.');
      await onImport(file);
    } catch (error) {
      onError(error);
    } finally {
      running.current = false;
      setLoading(false);
    }
  };
  return <>
    <Button type="button" variant="outline" size="sm" disabled={disabled || loading}
      aria-busy={loading} onClick={() => input.current?.click()}>
      <Upload className="mr-2 size-4" />{loading ? 'Importing workbook...' : 'Import workbook'}
    </Button>
    <input ref={input} aria-label="Select workbook to import" type="file"
      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      className="hidden" disabled={disabled || loading} onChange={select} />
  </>;
}
