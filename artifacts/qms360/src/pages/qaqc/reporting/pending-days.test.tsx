// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PendingDays } from './pending-days';
import { FormCtx, setIn } from './form-kit';
import { calcDaily, dailyValidationIssues, zeroFill, type Obj } from './reporting-types';

afterEach(cleanup);
const initial = { pending: {
  Client: { underReview: { upTo7: 1, days8To30: 2, over30: 3 }, A: { upTo7: 900 } },
  Algihaz: { A: { upTo7: 4, days8To30: 5, over30: 6 }, underReview: { upTo7: 800 } },
  Supplier: { A: { upTo7: 7 }, E: { over30: 8 }, underReview: { upTo7: 700 } },
} };
function Harness({ readOnly = false, locked = false }) {
  const [data, set] = useState<Obj>(initial);
  return <FormCtx.Provider value={{ data, readOnly, fc: () => ({ required: true, disabled: locked }),
    set: (path, value) => set(d => setIn(d, path, value)) }}><PendingDays /></FormCtx.Provider>;
}
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
describe('Pending Days entity rows and summaries', () => {
  it('shows only Client Under Review and Algihaz/Supplier A–E, preserving stored excluded values', () => {
    const before = JSON.stringify(initial);
    render(<Harness />);
    expect(screen.queryByLabelText('Client A Up to 7 days current')).toBeNull();
    expect(screen.queryByLabelText('Algihaz Under review Up to 7 days current')).toBeNull();
    expect(screen.queryByLabelText('Supplier Under review Up to 7 days current')).toBeNull();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(33);
    expect(JSON.stringify(initial)).toBe(before);
    expect(calcDaily(initial).pending).toEqual({ Client: 6, Algihaz: 15, Supplier: 15 });
  });
  it('aggregates visible data by status and entity, keeps all summaries read-only and right aligned, and recalculates live', () => {
    render(<Harness />);
    expect(value('Overall Under review total')).toBe('6');
    expect(value('Overall A total')).toBe('22');
    expect(value('Overall A upTo7 total')).toBe('11');
    expect(value('Overall E total')).toBe('8');
    expect(value('Overall B total')).toBe('0');
    expect(value('Client total')).toBe('6');
    expect(value('Algihaz total')).toBe('15');
    expect(value('Supplier total')).toBe('15');
    screen.getAllByRole('textbox').forEach(input => {
      expect((input as HTMLInputElement).readOnly).toBe(true);
      expect(input.className).toContain('text-right');
    });
    fireEvent.change(screen.getByLabelText('Supplier A Up to 7 days current'), { target: { value: '10' } });
    expect(value('Overall A total')).toBe('25');
    expect(value('Supplier total')).toBe('18');
    expect(value('Supplier A total')).toBe('10');
    expect(value('Client total')).toBe('6');
    fireEvent.change(screen.getByLabelText('Supplier A Up to 7 days current'), { target: { value: '' } });
    expect(value('Supplier total')).toBe('8');
    expect(value('Overall A total')).toBe('15');
  });
  it.each([{ readOnly: true }, { locked: true }])('preserves entry restrictions %o', props => {
    render(<Harness {...props} />);
    screen.getAllByRole('spinbutton').forEach(input => expect((input as HTMLInputElement).disabled).toBe(true));
  });
  it('does not require removed rows for validation or zero filling', () => {
    const data = zeroFill('daily', {});
    expect(data.pending.Client.A).toBeUndefined();
    expect(data.pending.Algihaz.underReview).toBeUndefined();
    expect(data.pending.Supplier.underReview).toBeUndefined();
    expect(dailyValidationIssues(data)).toEqual([]);
    delete data.pending.Supplier.E.over30;
    expect(dailyValidationIssues(data)).toMatchObject([{ path: 'pending.Supplier.E.over30' }]);
  });
});
