// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DailyForm } from './daily-form';
import { FormCtx, setIn } from './form-kit';
import { calcDaily, DISCIPLINES, DISC_STATUSES, type Obj } from './reporting-types';
import { DAILY_ADDITIONS } from '@workspace/field-controls';

afterEach(cleanup);
const disciplines = Object.fromEntries(['drawings', 'submittals'].map((category, c) => [
  category, Object.fromEntries(DISCIPLINES.map((discipline, d) => [
    discipline, Object.fromEntries(DISC_STATUSES.map(([key], s) => [key, (c + 1) * (d + 1) * (s + 1)])),
  ])),
]));
const initial = { disciplines };
function Harness({ data = initial, baseline = initial, readOnly = false, locked = false }: {
  data?: Obj; baseline?: Obj; readOnly?: boolean; locked?: boolean;
}) {
  const [current, setCurrent] = useState(data);
  return <FormCtx.Provider value={{ data: current, readOnly,
    fc: () => ({ disabled: locked, required: false }), set: (path, value) => setCurrent(d => setIn(d, path, value)) }}>
    <DailyForm calc={calcDaily(current)} baseline={baseline} period="2026-11-24" />
  </FormCtx.Provider>;
}
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe('Daily Drawings and Submittals total tiles', () => {
  it('shows a distinct, read-only combined total above Drawings with combined status counts', () => {
    render(<Harness />);
    const overall = screen.getByRole('region', { name: 'Overall totals' });
    expect(overall.className).toContain('bg-teal-50');
    expect(overall.compareDocumentPosition(screen.getByRole('heading', { name: 'Drawings' }))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const when of ['yesterday', 'current']) {
      expect(value(`Overall totals total ${when}`)).toBe('450');
      DISC_STATUSES.forEach(([key], index) =>
        expect(value(`Overall totals ${key} ${when}`)).toBe(String(45 * (index + 1))));
    }
    within(overall).getAllByRole('textbox').forEach(input => {
      expect((input as HTMLInputElement).readOnly).toBe(true);
      expect(input.className).toContain('text-right');
    });
  });
  it('aggregates all five disciplines and every status independently for both groups', () => {
    render(<Harness />);
    for (const [label, multiplier] of [['Drawings', 1], ['Submittals', 2]] as const) {
      for (const when of ['yesterday', 'current']) {
        expect(value(`${label} totals total ${when}`)).toBe(String(150 * multiplier));
        DISC_STATUSES.forEach(([key], index) =>
          expect(value(`${label} totals ${key} ${when}`)).toBe(String(15 * multiplier * (index + 1))));
      }
      const tile = screen.getByRole('region', { name: `${label} totals` });
      expect(tile.className).toContain('bg-primary/10');
      expect(within(tile).getAllByRole('textbox')).toHaveLength(10);
      within(tile).getAllByRole('textbox').forEach(input => expect((input as HTMLInputElement).readOnly).toBe(true));
      const firstDiscipline = screen.getByRole('table', { name: `Civil ${label}` });
      expect(tile.compareDocumentPosition(firstDiscipline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
  it('recalculates immediately when a discipline changes or clears without altering Yesterday or the other group', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Civil drawings Approved current'), { target: { value: '11' } });
    expect(value('Drawings totals approved current')).toBe('25');
    expect(value('Drawings totals total current')).toBe('160');
    expect(value('Overall totals total current')).toBe('460');
    expect(value('Overall totals total yesterday')).toBe('450');
    expect(value('Drawings totals total yesterday')).toBe('150');
    expect(value('Submittals totals total current')).toBe('300');
    fireEvent.change(screen.getByLabelText('Civil drawings Approved current'), { target: { value: '' } });
    expect(value('Drawings totals total current')).toBe('149');
    fireEvent.change(screen.getByLabelText('Instrumentation submittals Under review current'), { target: { value: '50' } });
    expect(value('Submittals totals total current')).toBe('310');
    expect(value('Overall totals total current')).toBe('459');
    expect(value('Submittals totals total yesterday')).toBe('300');
  });
  it.each([{ readOnly: true }, { locked: true }])('keeps summary values read-only for restricted forms %o', props => {
    render(<Harness {...props} />);
    expect((screen.getByLabelText('Drawings totals total current') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Overall totals total current') as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByLabelText('Civil drawings Approved current') as HTMLInputElement).disabled).toBe(true);
  });
  it('uses zero for empty data and does not add Yesterday to legacy Current Date counts', () => {
    const { unmount } = render(<Harness data={{}} baseline={{}} />);
    expect(value('Drawings totals total current')).toBe('0');
    expect(value('Overall totals total current')).toBe('0');
    expect(value('Submittals totals total yesterday')).toBe('0');
    unmount();
    render(<Harness data={{ ...initial, dailyDisciplineInputMode: DAILY_ADDITIONS }} />);
    expect(value('Drawings totals total current')).toBe('150');
    expect(value('Drawings totals total yesterday')).toBe('150');
    expect(value('Overall totals total current')).toBe('450');
  });
});
