import { Input } from '@/components/ui/input';
import { DISCIPLINES, DISC_STATUSES, num, type Obj } from './reporting-types';

type Category = 'drawings' | 'submittals' | 'overall';
function totals(data: Obj, category: Category): Record<string, number> {
  const categories = category === 'overall' ? ['drawings', 'submittals'] : [category];
  const statuses = Object.fromEntries(DISC_STATUSES.map(([key]) => [
    key, categories.reduce((combined, cat) => combined
      + DISCIPLINES.reduce((sum, discipline) => sum + num(data.disciplines?.[cat]?.[discipline]?.[key]), 0), 0),
  ]));
  return { ...statuses, total: DISC_STATUSES.reduce((sum, [key]) => sum + statuses[key], 0) };
}

/** Display-only aggregates: never persist a second, editable copy of the totals. */
export function DailyDisciplineTotals({ category, current, baseline, currentLabel }: {
  category: Category; current: Obj; baseline: Obj; currentLabel: string;
}) {
  const label = category === 'overall' ? 'Overall' : category === 'drawings' ? 'Drawings' : 'Submittals';
  const previous = totals(baseline, category);
  const today = totals(current, category);
  const rows = [['total', 'Total (auto)'], ...DISC_STATUSES] as [string, string][];
  return <section aria-label={`${label} totals`} className={`rounded-lg border-2 p-3 ${category === 'overall'
    ? 'border-teal-400/60 bg-teal-50 dark:bg-teal-950/40' : 'border-primary/30 bg-primary/10'}`}>
    <h4 className={`mb-1 text-sm font-semibold ${category === 'overall' ? 'text-teal-900 dark:text-teal-200' : 'text-primary'}`}>
      {label} — Total{category === 'overall' ? ' (Drawings + Submittals)' : ''}
    </h4>
    <p className="mb-3 text-xs text-muted-foreground">Automatically calculated across all disciplines. Read only.</p>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[360px] table-fixed text-sm" aria-label={`${label} totals by status`}>
        <thead><tr>
          <th scope="col" className="w-2/5 px-2 py-2 text-left text-xs font-medium">Metric</th>
          <th scope="col" className="px-2 py-2 text-left text-xs font-medium">Till Yesterday</th>
          <th scope="col" className="px-2 py-2 text-left text-xs font-medium">{currentLabel}</th>
        </tr></thead>
        <tbody>{rows.map(([key, title]) => <tr key={key} className={`border-t border-primary/15 ${key === 'total' ? 'bg-primary/10 font-semibold' : ''}`}>
          <th scope="row" className="px-2 py-2 text-left">{key === 'underReview' ? 'Under Review' : title}</th>
          <td className="px-2 py-2"><Input aria-label={`${label} totals ${key} yesterday`} readOnly className="bg-background/70 text-right" value={previous[key]} /></td>
          <td className="px-2 py-2"><Input aria-label={`${label} totals ${key} current`} readOnly className="bg-background/70 text-right font-semibold" value={today[key]} /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
