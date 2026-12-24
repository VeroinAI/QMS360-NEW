import { ChevronDown } from 'lucide-react';
import { formatDate } from '@workspace/spreadsheet-dates';
import { Input } from '@/components/ui/input';
import { NumField, getIn, useForm } from './form-kit';
import { usesDailySupplementAdditions } from '@workspace/field-controls';
import type { Obj } from './reporting-types';

export function DailyCountTile({ title, field, rows, baseline, index, period }: {
  title: string; field: string; rows: readonly (readonly [string, string])[]; baseline: Obj; index?: number; period?: string;
}) {
  const form = useForm();
  return <details open className="group rounded-xl border bg-card text-card-foreground shadow-sm">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-6 text-base font-semibold [&::-webkit-details-marker]:hidden">
      {index ? `${index}. ${title}` : title}<ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
    </summary>
    <div className="overflow-x-auto px-6 pb-6">
      <p className="mb-3 text-xs text-muted-foreground">{usesDailySupplementAdditions(form.data)
        ? 'Current Date contains additions for this day only. Next day’s Yesterday = Yesterday + Current Date; enter 0 for no additions.'
        : 'Enter cumulative figures through the selected date. Till Yesterday is the previous day’s submitted balance and is not added again.'}</p>
      <table className="w-full min-w-[360px] table-fixed text-sm" aria-label={title}>
      <thead><tr>
        <th scope="col" className="w-1/6 px-2 py-2 text-left text-xs font-medium text-muted-foreground">Type</th>
        <th scope="col" className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">Till Yesterday</th>
        <th scope="col" className="px-2 py-2 text-left text-xs font-medium text-muted-foreground">{period ? `Till Current Date (${formatDate(period)})` : 'Till Current Date'} <span aria-hidden="true">*</span></th>
      </tr></thead>
      <tbody>{rows.map(([key, label], i) => <tr key={key} className={`border-t ${i % 2 ? 'bg-muted/20' : ''}`}>
        <th scope="row" className="px-2 py-2 text-left font-normal">{label}</th>
        <td className="px-2 py-2"><Input aria-label={`${title} ${label} yesterday`} readOnly className="bg-muted/50 text-right text-muted-foreground" value={getIn(baseline, [field, key]) ?? 0} /></td>
        <td className="px-2 py-2 [&_input]:h-9 [&_input]:w-full"><NumField bare path={[field, key]} label={`${title} ${label} current`} /></td>
      </tr>)}</tbody>
    </table></div>
  </details>;
}
