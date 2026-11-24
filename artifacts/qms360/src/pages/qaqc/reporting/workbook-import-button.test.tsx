// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorkbookImportButton } from './workbook-import-button';

afterEach(cleanup);
const file = () => new File(['xlsx bytes'], 'daily-template.xlsx');
const select = (selected = file()) => fireEvent.change(screen.getByLabelText('Select workbook to import'), { target: { files: [selected] } });

describe('Import workbook control', () => {
  it('opens the file picker from an actual button and awaits import completion', async () => {
    let finish!: () => void;
    const onImport = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    render(<WorkbookImportButton onImport={onImport} onError={vi.fn()} />);
    const input = screen.getByLabelText('Select workbook to import') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', {name: 'Import workbook'}));
    expect(click).toHaveBeenCalledOnce();
    const workbook = file();
    select(workbook);
    expect(onImport).toHaveBeenCalledWith(workbook);
    expect((screen.getByRole('button', {name: 'Importing workbook...'}) as HTMLButtonElement).disabled).toBe(true);
    finish();
    await waitFor(() => expect((screen.getByRole('button', {name: 'Import workbook'}) as HTMLButtonElement).disabled).toBe(false));
  });
  it('reports failed reads or requests and allows the same file to be retried', async () => {
    const error = new Error('Workbook could not be read'), onError = vi.fn();
    const onImport = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
    render(<WorkbookImportButton onImport={onImport} onError={onError} />);
    const workbook = file();
    select(workbook);
    await waitFor(() => expect(onError).toHaveBeenCalledWith(error));
    await waitFor(() => expect(screen.getByRole('button', {name: 'Import workbook'})).toBeTruthy());
    expect((screen.getByLabelText('Select workbook to import') as HTMLInputElement).value).toBe('');
    select(workbook);
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
  });
  it('rejects empty or non-Excel files without calling the import API', async () => {
    const onImport = vi.fn(), onError = vi.fn();
    render(<WorkbookImportButton onImport={onImport} onError={onError} />);
    select(new File([], 'empty.xlsx'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    select(new File(['text'], 'not-a-workbook.csv'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
    expect(onImport).not.toHaveBeenCalled();
  });
  it('does not start an import when the report is not editable', () => {
    const onImport = vi.fn();
    render(<WorkbookImportButton disabled onImport={onImport} onError={vi.fn()} />);
    select();
    expect(onImport).not.toHaveBeenCalled();
  });
});
